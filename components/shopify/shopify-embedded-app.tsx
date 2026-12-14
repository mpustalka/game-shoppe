"use client"

import { useCallback, useState } from "react"
import Script from "next/script"

declare global {
  interface Window {
    shopify?: {
      idToken: () => Promise<string>
    }
  }
}

export function ShopifyEmbeddedApp() {
  const [status, setStatus] = useState<"loading" | "connected" | "error">("loading")
  const [message, setMessage] = useState("Connecting this Shopify store…")
  const [shopDomain, setShopDomain] = useState("")
  const [linking, setLinking] = useState(false)

  const connect = useCallback(async () => {
    try {
      if (!window.shopify) throw new Error("Shopify App Bridge did not load. Open this page from Shopify Admin.")
      const shop = new URLSearchParams(window.location.search).get("shop")
      if (!shop) throw new Error("The Shopify store domain is missing from the app URL.")

      const idToken = await window.shopify.idToken()
      const response = await fetch("/api/shopify/token?shop=" + encodeURIComponent(shop), {
        method: "POST",
        headers: {
          Authorization: "Bearer " + idToken,
          Accept: "application/json",
        },
        cache: "no-store",
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || "Shopify store authorization failed.")

      setShopDomain(result.shop)
      setStatus("connected")
      setMessage("Connected to " + result.shop + ". Your Pokémon inventory remains separate from this Shopify store.")
    } catch (error) {
      setStatus("error")
      setMessage(error instanceof Error ? error.message : "Unable to connect this Shopify store.")
    }
  }, [])

  const linkBusinessAccount = useCallback(async () => {
    if (linking) return

    setLinking(true)
    setMessage("Preparing secure business account linking…")

    try {
      if (!window.shopify) {
        throw new Error("Shopify App Bridge is unavailable. Retry the connection.")
      }

      const shop = new URLSearchParams(window.location.search).get("shop")
      if (!shop) throw new Error("The Shopify store domain is missing.")

      const idToken = await window.shopify.idToken()
      const response = await fetch(
        "/api/shopify/link-handoff?shop=" + encodeURIComponent(shop),
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + idToken,
            Accept: "application/json",
          },
          cache: "no-store",
        },
      )

      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.token) {
        throw new Error(result?.error || "Unable to start secure account linking.")
      }

      const destination =
        window.location.origin +
        "/shopify/link?handoff=" +
        encodeURIComponent(result.token)

      window.open(destination, "_top")
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to start business account linking.",
      )
      setLinking(false)
    }
  }, [linking])

  return (
    <main className="min-h-screen bg-[#0b0b0d] px-5 py-16 text-white">
      <Script
        src="https://cdn.shopify.com/shopifycloud/app-bridge.js"
        data-api-key={process.env.NEXT_PUBLIC_SHOPIFY_API_KEY}
        onLoad={() => void connect()}
        onError={() => {
          setStatus("error")
          setMessage("Shopify App Bridge could not load.")
        }}
      />
      <section className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-white/[0.04] p-8">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-400">EvilEvee · Shopify</p>
        <h1 className="mt-3 text-3xl font-bold">Pokémon Inventory</h1>
        <p className="mt-3 text-white/65">{message}</p>
        {status === "loading" && <p className="mt-6 text-sm text-white/40">Waiting for Shopify authentication…</p>}
        {status === "connected" && (
          <p className="mt-6 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            Shopify store connection verified.
          </p>
        )}
        {status === "connected" && (
          <button
            type="button"
            onClick={() => void linkBusinessAccount()}
            disabled={linking}
            className="mt-6 w-full rounded-lg bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {linking ? "Preparing secure link…" : "Link business account"}
          </button>
        )}
        {status === "error" && (
          <button
            type="button"
            onClick={() => {
              setStatus("loading")
              setMessage("Retrying Shopify connection…")
              void connect()
            }}
            className="mt-6 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold hover:bg-rose-500"
          >
            Retry connection
          </button>
        )}
      </section>
    </main>
  )
}
