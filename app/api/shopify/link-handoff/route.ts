import { NextRequest, NextResponse } from "next/server"

import {
  getShopifyCredentials,
  normalizeShopDomain,
  verifyShopifyIdToken,
} from "@/lib/shopify/security"

import { createShopifyHandoff } from "@/lib/shopify/link-handoff"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  try {
    const idToken = request.headers
      .get("authorization")
      ?.match(/^Bearer\s+(.+)$/i)?.[1]

    if (!idToken) {
      return NextResponse.json(
        { error: "A Shopify App Bridge ID token is required." },
        {
          status: 401,
          headers: {
            "X-Shopify-Retry-Invalid-Session-Request": "1",
            "Cache-Control": "no-store",
          },
        },
      )
    }

    const shop = normalizeShopDomain(
      request.nextUrl.searchParams.get("shop") || "",
    )

    const { apiKey, apiSecret } = getShopifyCredentials()

    if (!verifyShopifyIdToken(idToken, shop, apiKey, apiSecret)) {
      return NextResponse.json(
        { error: "The Shopify session token is invalid or expired." },
        {
          status: 401,
          headers: {
            "X-Shopify-Retry-Invalid-Session-Request": "1",
            "Cache-Control": "no-store",
          },
        },
      )
    }

    const handoff = await createShopifyHandoff(shop)

    return NextResponse.json(
      {
        ok: true,
        shop,
        handoffToken: handoff.token,
        expiresAt: handoff.expiresAt,
        path: "/shopify/link",
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    )
  } catch (error) {
    console.error("Shopify handoff error:", error)

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to start Shopify account linking.",
      },
      {
        status: 400,
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    )
  }
}
