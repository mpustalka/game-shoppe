import "server-only"

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

const API_KEY = process.env.SHOPIFY_API_KEY
const API_SECRET = process.env.SHOPIFY_API_SECRET
const TOKEN_KEY = process.env.SHOPIFY_TOKEN_ENCRYPTION_KEY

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

export type ShopifyIdTokenClaims = {
  aud?: string
  dest?: string
  iss?: string
  exp?: number
  nbf?: number
}

export function verifyShopifyIdToken(token: string, shop: string, apiKey: string, secret: string) {
  const parts = token.split(".")
  if (parts.length !== 3) return null

  const [headerPart, payloadPart, signaturePart] = parts
  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as { alg?: string }
    if (header.alg !== "HS256") return null

    const expected = createHmac("sha256", secret)
      .update(`${headerPart}.${payloadPart}`)
      .digest()
    const supplied = Buffer.from(signaturePart, "base64url")
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null

    const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as ShopifyIdTokenClaims
    const now = Math.floor(Date.now() / 1000)
    const destination = `https://${shop}`

    if (
      claims.aud !== apiKey ||
      claims.dest !== destination ||
      claims.iss !== `${destination}/admin` ||
      typeof claims.exp !== "number" ||
      claims.exp <= now ||
      (typeof claims.nbf === "number" && claims.nbf > now)
    ) return null

    return claims
  } catch {
    return null
  }
}

export function encryptShopifyToken(token: string) {
  if (!TOKEN_KEY) throw new Error("SHOPIFY_TOKEN_ENCRYPTION_KEY is not configured.")
  const key = Buffer.from(TOKEN_KEY, "base64")
  if (key.length !== 32) throw new Error("SHOPIFY_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [iv, tag, ciphertext].map((part) => part.toString("base64")).join(".")
}

export function decryptShopifyToken(payload: string) {
  if (!TOKEN_KEY) throw new Error("SHOPIFY_TOKEN_ENCRYPTION_KEY is not configured.")
  const key = Buffer.from(TOKEN_KEY, "base64")
  if (key.length !== 32) throw new Error("SHOPIFY_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.")
  const [ivPart, tagPart, ciphertextPart] = payload.split(".")
  if (!ivPart || !tagPart || !ciphertextPart) throw new Error("Stored Shopify token is malformed.")
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64"))
  decipher.setAuthTag(Buffer.from(tagPart, "base64"))
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64")),
    decipher.final(),
  ]).toString("utf8")
}
