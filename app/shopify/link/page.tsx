import { Suspense } from "react"
import ShopifyLinkClient from "./shopify-link-client"

export default function ShopifyLinkPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#0b0b0d] p-8 text-white">
          Loading Shopify account linking…
        </main>
      }
    >
      <ShopifyLinkClient />
    </Suspense>
  )
}
