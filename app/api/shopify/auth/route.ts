import { randomBytes } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import {
  getShopifyCredentials,
  normalizeShopDomain,
} from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const shop = normalizeShopDomain(request.nextUrl.searchParams.get("shop") || "")
    const { apiKey } = getShopifyCredentials()
    const state = randomBytes(32).toString("hex")
    const callback = new URL("/api/shopify/auth/callback", request.nextUrl.origin)

    const authorize = new URL(`https://${shop}/admin/oauth/authorize`)
    authorize.searchParams.set("client_id", apiKey)
    authorize.searchParams.set("scope", process.env.SHOPIFY_SCOPES || "read_products,write_products,write_inventory,read_orders")
    authorize.searchParams.set("redirect_uri", callback.toString())
    authorize.searchParams.set("state", state)

    const response = NextResponse.redirect(authorize)
    response.cookies.set("shopify_oauth_state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/shopify/auth/callback",
      maxAge: 600,
    })
    response.cookies.set("shopify_oauth_shop", shop, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/shopify/auth/callback",
      maxAge: 600,
    })
    return response
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to start Shopify authorization." },
      { status: 400 },
    )
  }
}
