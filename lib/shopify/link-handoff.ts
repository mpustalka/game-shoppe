import "server-only"

import { createHash, randomBytes } from "node:crypto"
import { createAdminClient } from "@/lib/supabase/admin"

const HANDOFF_LIFETIME_MS = 10 * 60 * 1000

export function hashShopifyHandoffToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

export async function createShopifyHandoff(shopDomain: string) {
  const admin = createAdminClient()

  const { data: installation, error: installationError } = await admin
    .from("shopify_installations")
    .select("shop_domain, uninstalled_at")
    .eq("shop_domain", shopDomain)
    .maybeSingle()

  if (installationError) {
    throw new Error("Unable to verify the Shopify installation.")
  }

  if (!installation || installation.uninstalled_at) {
    throw new Error("This Shopify store does not have an active app installation.")
  }

  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + HANDOFF_LIFETIME_MS).toISOString()

  const { error } = await admin
    .from("shopify_link_handoffs")
    .insert({
      shop_domain: shopDomain,
      token_hash: hashShopifyHandoffToken(token),
      expires_at: expiresAt,
    })

  if (error) {
    console.error("Unable to create Shopify handoff:", error)
    throw new Error("Unable to start Shopify account linking.")
  }

  return {
    token,
    expiresAt,
  }
}
