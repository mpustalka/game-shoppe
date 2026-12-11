import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import {
  decryptShopifyToken,
  encryptShopifyToken,
  getShopifyCredentials,
} from "@/lib/shopify/security"

type Installation = {
  shop_domain: string
  access_token_encrypted: string
  refresh_token_encrypted: string
  access_token_expires_at: string
  refresh_token_expires_at: string | null
  uninstalled_at: string | null
}

export async function getShopifyAccessToken(shop: string) {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("shopify_installations")
    .select("shop_domain,access_token_encrypted,refresh_token_encrypted,access_token_expires_at,refresh_token_expires_at,uninstalled_at")
    .eq("shop_domain", shop)
    .maybeSingle()

  if (error || !data) throw new Error("This Shopify store is not connected.")
  const installation = data as Installation
  if (installation.uninstalled_at) throw new Error("This Shopify store has uninstalled the app.")

  const expiresAt = new Date(installation.access_token_expires_at).getTime()
  if (expiresAt > Date.now() + 5 * 60 * 1000) {
    return decryptShopifyToken(installation.access_token_encrypted)
  }

  if (!installation.refresh_token_encrypted) {
    throw new Error("The Shopify refresh token is missing. Reopen the app in Shopify Admin to reconnect.")
  }

  const refreshToken = decryptShopifyToken(installation.refresh_token_encrypted)
  const { apiKey, apiSecret } = getShopifyCredentials()
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: apiKey,
      client_secret: apiSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    cache: "no-store",
  })

  if (!response.ok) {
    if (response.status === 401) {
      await admin.from("shopify_installations").update({
        access_token_encrypted: "",
        refresh_token_encrypted: "",
        uninstalled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("shop_domain", shop)
      throw new Error("Shopify authorization expired. Reopen the app in Shopify Admin to reconnect.")
    }
    throw new Error("Shopify token refresh failed. Please retry.")
  }

  const tokens = await response.json() as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    refresh_token_expires_in?: number
  }
  if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_in || !tokens.refresh_token_expires_in) {
    throw new Error("Shopify returned an incomplete token refresh response.")
  }

  const now = new Date()
  const { error: updateError } = await admin.from("shopify_installations").update({
    access_token_encrypted: encryptShopifyToken(tokens.access_token),
    refresh_token_encrypted: encryptShopifyToken(tokens.refresh_token),
    access_token_expires_at: new Date(now.getTime() + tokens.expires_in * 1000).toISOString(),
    refresh_token_expires_at: new Date(now.getTime() + tokens.refresh_token_expires_in * 1000).toISOString(),
    updated_at: now.toISOString(),
  }).eq("shop_domain", shop)

  if (updateError) throw new Error("Unable to save the refreshed Shopify token.")
  return tokens.access_token
}
