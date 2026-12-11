import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

const API_KEY = process.env.SHOPIFY_API_KEY
const API_SECRET = process.env.SHOPIFY_API_SECRET

export function getShopifyCredentials() {
  if (!API_KEY || !API_SECRET) {
    throw new Error("Shopify app credentials are not configured.")
  }
  return { apiKey: API_KEY, apiSecret: API_SECRET }
}

export function normalizeShopDomain(value: string) {
  const shop = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) {
    throw new Error("Invalid Shopify store domain.")
  }
  return shop
}

type ShopifyIdTokenClaims = {
  aud?: string
  dest?: string
  iss?: string
  exp?: number
  nbf?: number
}

export function verifyShopifyIdToken(token: string, shop: string, apiKey: string, secret: string) {
  const parts = token.split(".")
  if (parts.length !== 3) return false

  const [headerPart, payloadPart, signaturePart] = parts
  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as { alg?: string }
    if (header.alg !== "HS256") return false

    const expected = createHmac("sha256", secret)
      .update(\`\${headerPart}.\${payloadPart}\`)
      .digest()
    const supplied = Buffer.from(signaturePart, "base64url")
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false

    const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as ShopifyIdTokenClaims
    const now = Math.floor(Date.now() / 1000)
    const destination = \`https://\${shop}\`

    return (
      claims.aud === apiKey &&
      claims.dest === destination &&
      claims.iss === \`\${destination}/admin\` &&
      typeof claims.exp === "number" &&
      claims.exp > now &&
      (typeof claims.nbf !== "number" || claims.nbf <= now)
    )
  } catch {
    return false
  }
}
