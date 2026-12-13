/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: [
    "192.168.1.142",
    "localhost",
    "192.168.1.143",
    "127.0.0.1",
  ],
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // The built-in store was retired in favour of the Shopify store, so any old
  // store, cart, checkout or order links send visitors there instead.
  async redirects() {
    const shopify = "https://www.evileevee.com"

    return [
      { source: "/store", destination: shopify, permanent: false },
      { source: "/store/:path*", destination: shopify, permanent: false },
      { source: "/cart", destination: shopify, permanent: false },
      { source: "/checkout", destination: shopify, permanent: false },
      { source: "/orders", destination: shopify, permanent: false },
      { source: "/orders/:path*", destination: shopify, permanent: false },
      { source: "/admin/store", destination: "/admin", permanent: false },
      {
        source: "/admin/store/:path*",
        destination: "/admin",
        permanent: false,
      },
    ]
  },
}

export default nextConfig
