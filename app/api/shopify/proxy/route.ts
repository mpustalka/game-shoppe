import { createHmac, timingSafeEqual } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"

import { getShopifyCredentials, normalizeShopDomain } from "@/lib/shopify/security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function verifyProxySignature(params: URLSearchParams, secret: string) {
  const supplied = params.get("signature") || ""
  if (!supplied) return false
  const message = [...params.entries()]
    .filter(([key]) => key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("")
  const expected = createHmac("sha256", secret).update(message).digest()
  const actual = Buffer.from(supplied, "hex")
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams
    const { apiSecret } = getShopifyCredentials()
    if (!verifyProxySignature(params, apiSecret)) {
      return NextResponse.json({ error: "Invalid Shopify App Proxy signature." }, { status: 401 })
    }
    const shop = normalizeShopDomain(params.get("shop") || "")
    return NextResponse.json({
      ok: true,
      shop,
      message: "EvilEvee Shopify marketplace proxy is connected.",
    }, {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid App Proxy request." },
      { status: 400 },
    )
  }
}
