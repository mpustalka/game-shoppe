import { NextRequest, NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"
import {
  getShopifyCredentials,
  normalizeShopDomain,
  verifyShopifyIdToken,
} from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  try {
    const idToken = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (!idToken) {
      return NextResponse.json(
        { error: "A Shopify App Bridge ID token is required." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const shopParam = request.nextUrl.searchParams.get("shop") || ""
    const shop = normalizeShopDomain(shopParam)
    const { apiKey, apiSecret } = getShopifyCredentials()
    if (!verifyShopifyIdToken(idToken, shop, apiKey, apiSecret)) {
      return NextResponse.json(
        { error: "The Shopify session token is invalid or expired." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const now = new Date().toISOString()
    const { error } = await createAdminClient().from("shopify_installations").upsert({
      shop_domain: shop,
      installed_at: now,
      uninstalled_at: null,
      updated_at: now,
    }, { onConflict: "shop_domain" })

    if (error) {
      console.error("Unable to save Shopify store connection", error)
      return NextResponse.json({ error: "Shopify authenticated, but the store connection could not be saved." }, { status: 500 })
    }

    return NextResponse.json({ ok: true, shop }, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    console.error("Shopify connection error", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to connect this Shopify store." },
      { status: 400 },
    )
  }
}
