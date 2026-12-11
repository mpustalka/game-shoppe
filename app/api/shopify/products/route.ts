import { NextRequest, NextResponse } from "next/server"

import { getShopifyAccessToken } from "@/lib/shopify/tokens"
import {
  getShopifyCredentials,
  normalizeShopDomain,
  verifyShopifyIdToken,
} from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const idToken = request.headers.get("authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1]
    if (!idToken) {
      return NextResponse.json({ error: "Shopify session token required." }, { status: 401 })
    }

    const shopParam = request.nextUrl.searchParams.get("shop") || ""
    const shop = normalizeShopDomain(shopParam)
    const { apiKey, apiSecret } = getShopifyCredentials()
    if (!verifyShopifyIdToken(idToken, shop, apiKey, apiSecret)) {
      return NextResponse.json(
        { error: "Shopify session expired. Refresh and retry." },
        { status: 401, headers: { "X-Shopify-Retry-Invalid-Session-Request": "1" } },
      )
    }

    const accessToken = await getShopifyAccessToken(shop)
    const version = process.env.SHOPIFY_API_VERSION || "2026-10"
    const response = await fetch(`https://${shop}/admin/api/${version}/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({
        query: `query EvilEveeProducts {
          products(first: 12, sortKey: UPDATED_AT, reverse: true) {
            nodes {
              id
              title
              status
              totalInventory
              featuredImage { url altText }
            }
          }
        }`,
      }),
      cache: "no-store",
    })

    const payload = await response.json() as {
      data?: { products?: { nodes?: Array<{
        id: string
        title: string
        status: string
        totalInventory: number
        featuredImage?: { url: string; altText?: string | null } | null
      }> } }
      errors?: Array<{ message: string }>
    }
    if (!response.ok || payload.errors?.length) {
      console.error("Shopify products query failed", response.status, payload.errors)
      return NextResponse.json({ error: payload.errors?.[0]?.message || "Unable to load Shopify products." }, { status: 502 })
    }

    return NextResponse.json({ shop, products: payload.data?.products?.nodes || [] }, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    console.error("Shopify products endpoint error", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load Shopify products." },
      { status: 400 },
    )
  }
}
