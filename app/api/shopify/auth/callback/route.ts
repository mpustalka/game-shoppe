import { timingSafeEqual } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"
import {
  encryptShopifyToken,
  getShopifyCredentials,
  normalizeShopDomain,
  verifyShopifyHmac,
} from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const shopParam = params.get("shop") || ""
  const state = params.get("state") || ""
  const stateCookie = request.cookies.get("shopify_oauth_state")?.value || ""
  const cookieShop = request.cookies.get("shopify_oauth_shop")?.value || ""

  const clearCookies = (response: NextResponse) => {
    response.cookies.delete("shopify_oauth_state")
    response.cookies.delete("shopify_oauth_shop")
    return response
  }

  try {
    const shop = normalizeShopDomain(shopParam)
    const { apiKey, apiSecret } = getShopifyCredentials()

    if (!state || !stateCookie || state.length !== stateCookie.length ||
        !timingSafeEqual(Buffer.from(state), Buffer.from(stateCookie)) ||
        cookieShop !== shop) {
      return clearCookies(NextResponse.json({ error: "Shopify authorization state did not match. Please retry installation." }, { status: 400 }))
    }

    if (!verifyShopifyHmac(params, apiSecret)) {
      return clearCookies(NextResponse.json({ error: "Shopify callback signature could not be verified." }, { status: 401 }))
    }

    if (params.get("error")) {
      return clearCookies(NextResponse.json({ error: "Shopify authorization was declined." }, { status: 400 }))
    }

    const code = params.get("code")
    if (!code) {
      return clearCookies(NextResponse.json({ error: "Shopify did not return an authorization code." }, { status: 400 }))
    }

    const tokenResponse = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: apiKey, client_secret: apiSecret, code }),
      cache: "no-store",
    })

    if (!tokenResponse.ok) {
      console.error("Shopify token exchange failed", tokenResponse.status)
      return clearCookies(NextResponse.json({ error: "Shopify could not complete the store connection." }, { status: 502 }))
    }

    const tokenData = await tokenResponse.json() as { access_token?: string; scope?: string }
    if (!tokenData.access_token) {
      return clearCookies(NextResponse.json({ error: "Shopify returned no access token." }, { status: 502 }))
    }

    const encryptedToken = encryptShopifyToken(tokenData.access_token)
    const admin = createAdminClient()
    const { error } = await admin.from("shopify_installations").upsert({
      shop_domain: shop,
      access_token_encrypted: encryptedToken,
      scopes: (tokenData.scope || "").split(",").map((scope) => scope.trim()).filter(Boolean),
      installed_at: new Date().toISOString(),
      uninstalled_at: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "shop_domain" })

    if (error) {
      console.error("Unable to save Shopify installation", error)
      return clearCookies(NextResponse.json({ error: "Store authorization succeeded, but the connection could not be saved." }, { status: 500 }))
    }

    const success = new URL("/business/integrations", request.nextUrl.origin)
    success.searchParams.set("shopify", "connected")
    success.searchParams.set("shop", shop)
    return clearCookies(NextResponse.redirect(success))
  } catch (error) {
    console.error("Shopify OAuth callback error", error)
    return clearCookies(NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to finish Shopify authorization." },
      { status: 500 },
    ))
  }
}
