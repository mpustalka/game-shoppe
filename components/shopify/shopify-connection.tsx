"use client"

import { useCallback, useEffect, useState } from "react"
import Script from "next/script"

declare global {
  interface Window {
    shopify?: {
      idToken: () => Promise<string>
    }
  }
}

export function ShopifyConnection() {
  const [shop, setShop] = useState<string | null>(null)
  const [status, setStatus] = useState<"loading" | "connected" | "error">(
    "loading",
  )
  const [message, setMessage] = useState("Connecting Shopify store…")

  useEffect(() => {
    const shopParam = new URLSearchParams(window.location.search).get("shop")
    if (shopParam) setShop(shopParam)
  }, [])

  const connect = useCallback(async () => {
    if (!shop) return

    try {
      if (!window.shopify) {
        throw new Error("Shopify App Bridge did not load.")
      }

      const idToken = await window.shopify.idToken()

      const response = await fetch(
        "/api/shopify/token?shop=" + encodeURIComponent(shop),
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

      if (!response.ok) {
        throw new Error(result?.error || "Shopify authorization failed.")
      }

      setStatus("connected")
      setMessage("Connected to " + result.shop)
    } catch (error) {
      setStatus("error")
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to connect Shopify store.",
      )
    }
  }, [shop])

  if (!shop) return null

  return (
    <>
      <Script
        src="https://cdn.shopify.com/shopifycloud/app-bridge.js"
        data-api-key={process.env.NEXT_PUBLIC_SHOPIFY_API_KEY}
        onLoad={() => void connect()}
        onError={() => {
          setStatus("error")
          setMessage("Shopify App Bridge could not load.")
        }}
      />

      <div
        className="mb-5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm"
        aria-live="polite"
      >
        <div className="flex items-center gap-2">
          <span
            className={
              status === "connected"
                ? "h-2 w-2 rounded-full bg-emerald-400"
                : status === "error"
                  ? "h-2 w-2 rounded-full bg-red-400"
                  : "h-2 w-2 rounded-full bg-amber-400"
            }
          />
          <span className="text-white/80">{message}</span>
        </div>

        {status === "error" && (
          <button
            type="button"
            onClick={() => {
              setStatus("loading")
              setMessage("Retrying Shopify connection…")
              void connect()
            }}
            className="mt-2 text-rose-400 hover:text-rose-300"
          >
            Retry connection
          </button>
        )}
      </div>
    </>
  )
}
