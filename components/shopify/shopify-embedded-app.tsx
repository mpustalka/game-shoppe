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
  const [products, setProducts] = useState<Array<{ id: string; title: string; status: string; totalInventory: number; featuredImage?: { url: string; altText?: string | null } | null }>>([])

  const connect = useCallback(async () => {
    try {
      if (!window.shopify) throw new Error("Shopify App Bridge did not load. Open this page from Shopify Admin.")
      const shop = new URLSearchParams(window.location.search).get("shop")
      if (!shop) throw new Error("The Shopify store domain is missing from the app URL.")

      const idToken = await window.shopify.idToken()
      const response = await fetch(`/api/shopify/token?shop=${encodeURIComponent(shop)}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || "Shopify store authorization failed.")

      const freshIdToken = await window.shopify.idToken()
      const productsResponse = await fetch(`/api/shopify/products?shop=${encodeURIComponent(shop)}`, {
        headers: { Authorization: `Bearer ${freshIdToken}` },
        cache: "no-store",
      })
      const productsResult = await productsResponse.json().catch(() => null)
      if (!productsResponse.ok) throw new Error(productsResult?.error || "Connected, but could not read store products.")
      setProducts(productsResult.products || [])
      setStatus("connected")
      setMessage(`Connected to ${result.shop}. Loaded your latest Shopify products.`)
    } catch (error) {
      setStatus("error")
      setMessage(error instanceof Error ? error.message : "Unable to connect this Shopify store.")
    }
  }, [])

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
          <>
            <p className="mt-6 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">Store connected successfully.</p>
            <div className="mt-7">
              <h2 className="text-lg font-semibold">Recent Shopify products</h2>
              {products.length === 0 ? (
                <p className="mt-3 text-sm text-white/50">No products were returned by Shopify.</p>
              ) : (
                <ul className="mt-3 divide-y divide-white/10">
                  {products.map((product) => (
                    <li key={product.id} className="flex items-center justify-between gap-4 py-3">
                      <span className="min-w-0 truncate text-sm">{product.title}</span>
                      <span className="shrink-0 text-xs text-white/50">{product.totalInventory} in stock · {product.status.toLowerCase()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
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
