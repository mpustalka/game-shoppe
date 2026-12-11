import { NextRequest, NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"
import {
  encryptShopifyToken,
  getShopifyCredentials,
  normalizeShopDomain,
  verifyShopifyIdToken,
} from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  try {
    const idToken = request.headers.get("authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1]
    if (!idToken) {
      return NextResponse.json(
        { error: "A Shopify App Bridge ID token is required." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const shopFromQuery = request.nextUrl.searchParams.get("shop") || ""
    let shopCandidate = shopFromQuery
    if (!shopCandidate) {
      const payloadPart = idToken.split(".")[1]
      if (!payloadPart) throw new Error("Malformed Shopify ID token.")
      const untrustedClaims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as { dest?: string }
      if (!untrustedClaims.dest) throw new Error("Shopify ID token did not include a store destination.")
      shopCandidate = new URL(untrustedClaims.dest).hostname
    }
    const shop = normalizeShopDomain(shopCandidate)
    const { apiKey, apiSecret } = getShopifyCredentials()
    const claims = verifyShopifyIdToken(idToken, shop, apiKey, apiSecret)
    if (!claims) {
      return NextResponse.json(
        { error: "The Shopify session token is invalid or expired." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const exchange = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: apiKey,
        client_secret: apiSecret,
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        subject_token: idToken,
        subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
        requested_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
        expiring: "1",
      }),
      cache: "no-store",
    })

    if (!exchange.ok) {
      console.error("Shopify token exchange rejected the session", exchange.status)
      return NextResponse.json(
        { error: "Shopify did not authorize this store session." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const tokens = await exchange.json() as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
      refresh_token_expires_in?: number
      scope?: string
    }
    if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_in || !tokens.refresh_token_expires_in) {
      return NextResponse.json({ error: "Shopify returned an incomplete expiring offline token response." }, { status: 502 })
    }

    const now = new Date()
    const { error } = await createAdminClient().from("shopify_installations").upsert({
      shop_domain: shop,
      access_token_encrypted: encryptShopifyToken(tokens.access_token),
      refresh_token_encrypted: encryptShopifyToken(tokens.refresh_token),
      access_token_expires_at: new Date(now.getTime() + tokens.expires_in * 1000).toISOString(),
      refresh_token_expires_at: new Date(now.getTime() + tokens.refresh_token_expires_in * 1000).toISOString(),
      scopes: (tokens.scope || "").split(",").map((scope) => scope.trim()).filter(Boolean),
      installed_at: now.toISOString(),
      uninstalled_at: null,
      updated_at: now.toISOString(),
    }, { onConflict: "shop_domain" })

    if (error) {
      console.error("Unable to persist Shopify installation", error)
      return NextResponse.json({ error: "Shopify authorized the store, but saving its connection failed." }, { status: 500 })
    }

    return NextResponse.json({ ok: true, shop })
  } catch (error) {
    console.error("Shopify token exchange error", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to authenticate Shopify session." }, { status: 400 })
  }
}
