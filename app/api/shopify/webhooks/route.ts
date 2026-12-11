import { createHmac, timingSafeEqual } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"
import { getShopifyCredentials, normalizeShopDomain } from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const rawBody = await request.text()
  const supplied = request.headers.get("x-shopify-hmac-sha256") || ""
  const shopHeader = request.headers.get("x-shopify-shop-domain") || ""
  const topic = request.headers.get("x-shopify-topic") || ""

  try {
    const shop = normalizeShopDomain(shopHeader)
    const { apiSecret } = getShopifyCredentials()
    const expected = createHmac("sha256", apiSecret).update(rawBody, "utf8").digest()
    const actual = Buffer.from(supplied, "base64")
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return NextResponse.json({ error: "Invalid Shopify webhook signature." }, { status: 401 })
    }

    if (topic === "app/uninstalled") {
      const { error } = await createAdminClient().from("shopify_installations").update({
        access_token_encrypted: "",
        refresh_token_encrypted: "",
        uninstalled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("shop_domain", shop)
      if (error) {
        console.error("Unable to record Shopify app uninstall", error)
        return NextResponse.json({ error: "Unable to process uninstall webhook." }, { status: 500 })
      }
    }

    return new NextResponse(null, { status: 200 })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid webhook." },
      { status: 400 },
    )
  }
}
