"use client"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"

import { createClient } from "@/lib/supabase/client"

type Company = {
  id: string
  name: string
}

type Phase =
  | "loading"
  | "invalid"
  | "signed_out"
  | "no_business"
  | "ready"
  | "linking"
  | "linked"
  | "error"

export default function ShopifyLinkClient() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const handoffToken = searchParams.get("handoff") || ""
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(handoffToken)

  const returnPath =
    `/shopify/link?handoff=${encodeURIComponent(handoffToken)}`

  const loginPath =
    `/login?redirect=${encodeURIComponent(returnPath)}`

  const signupPath =
    `/business/signup?handoff=${encodeURIComponent(handoffToken)}`

  const [phase, setPhase] = useState<Phase>("loading")
  const [email, setEmail] = useState("")
  const [companies, setCompanies] = useState<Company[]>([])
  const [companyId, setCompanyId] = useState("")
  const [message, setMessage] = useState("Checking your account…")
  const [busy, setBusy] = useState(false)
  const [linkedShop, setLinkedShop] = useState("")

  useEffect(() => {
    let cancelled = false

    async function loadAccount() {
      if (!validToken) {
        setPhase("invalid")
        setMessage("This Shopify linking code is missing or invalid.")
        return
      }

      try {
        const supabase = createClient()
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser()

        if (cancelled) return

        if (authError || !user) {
          setPhase("signed_out")
          setMessage("Sign in with the business account that should own this Shopify store.")
          return
        }

        setEmail(user.email || "")

        const response = await fetch("/api/shopify/link-companies", {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
        })

        const result = await response.json().catch(() => null)

        if (cancelled) return

        if (response.status === 401) {
          setPhase("signed_out")
          setMessage("Your session has expired. Sign in with your business account.")
          return
        }

        if (!response.ok) {
          throw new Error(
            result?.error || "Unable to load your business accounts.",
          )
        }

        const availableCompanies: Company[] =
          Array.isArray(result?.companies)
            ? result.companies
            : []

        setCompanies(availableCompanies)

        if (availableCompanies.length === 0) {
          setPhase("no_business")
          setMessage(
            "This signed-in account does not have an eligible active business owner or manager membership.",
          )
          return
        }

        setCompanyId(availableCompanies[0].id)
        setPhase("ready")
        setMessage("Choose the business account that should own this Shopify store.")
      } catch (error) {
        if (cancelled) return
        setPhase("error")
        setMessage(
          error instanceof Error
            ? error.message
            : "Unable to check your business account.",
        )
      }
    }

    void loadAccount()

    return () => {
      cancelled = true
    }
  }, [validToken])

  async function switchAccount(destination: string) {
    setBusy(true)
    setMessage("Signing out of the current account…")

    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signOut()

      if (error) {
        throw error
      }

      router.replace(destination)
      router.refresh()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to sign out. Please try again.",
      )
      setBusy(false)
    }
  }

  async function linkStore() {
    if (!validToken || !companyId || busy) return

    setBusy(true)
    setPhase("linking")
    setMessage("Verifying your business membership and linking the store…")

    try {
      const response = await fetch("/api/shopify/link-companies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          handoffToken,
          companyId,
        }),
      })

      const result = await response.json().catch(() => null)

      if (!response.ok) {
        throw new Error(
          result?.error || "Unable to link this Shopify store.",
        )
      }

      setLinkedShop(result.shop || "")
      setPhase("linked")
      setMessage("Your Shopify store has been linked to the selected business account.")
    } catch (error) {
      setPhase("error")
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to complete Shopify account linking.",
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#0b0b0d] px-5 py-16 text-white">
      <section className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-white/[0.04] p-8 shadow-xl">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-400">
          EvilEvee · Shopify
        </p>

        <h1 className="mt-3 text-3xl font-bold">
          Link your Shopify store
        </h1>

        <p className="mt-3 text-sm leading-6 text-white/65">
          Connect this Shopify installation to a business account.
          Your personal collector account and Pokémon collection remain separate.
        </p>

        {email && (
          <p className="mt-5 text-sm text-white/50">
            Currently signed in as: <span className="text-white/80">{email}</span>
          </p>
        )}

        <div className="mt-6 rounded-xl border border-white/10 bg-black/20 p-4">
          <p className="text-sm leading-6 text-white/80">{message}</p>
        </div>

        {phase === "ready" && (
          <div className="mt-6 space-y-4">
            <label
              htmlFor="shopify-company"
              className="block text-sm font-medium text-white/80"
            >
              Business account
            </label>

            <select
              id="shopify-company"
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-white/15 bg-[#171719] px-4 py-3 text-white outline-none focus:border-rose-400"
            >
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={linkStore}
              disabled={!companyId || busy}
              className="w-full rounded-lg bg-rose-600 px-5 py-3 font-semibold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Link Shopify store to this business
            </button>

            <p className="text-xs leading-5 text-white/45">
              Only an active owner or manager can complete this action.
              The server verifies your membership before linking.
            </p>
          </div>
        )}

        {phase === "signed_out" && (
          <div className="mt-6 space-y-3">
            <Link
              href={loginPath}
              className="block w-full rounded-lg bg-rose-600 px-5 py-3 text-center font-semibold text-white hover:bg-rose-500"
            >
              Sign in to your business account
            </Link>

            <Link
              href={signupPath}
              className="block w-full rounded-lg border border-white/20 px-5 py-3 text-center font-semibold text-white hover:bg-white/10"
            >
              Register a new business account
            </Link>
          </div>
        )}

        {phase === "no_business" && (
          <div className="mt-6 space-y-3">
            <p className="text-sm leading-6 text-amber-200/90">
              Your current account is not eligible to link a business.
              Switch to your separate business account; your collector account
              and collection will not be changed.
            </p>

            <button
              type="button"
              disabled={busy}
              onClick={() => void switchAccount(loginPath)}
              className="w-full rounded-lg bg-rose-600 px-5 py-3 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              Sign out and sign in to a business account
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void switchAccount(signupPath)}
              className="w-full rounded-lg border border-white/20 px-5 py-3 font-semibold text-white hover:bg-white/10 disabled:opacity-50"
            >
              Sign out and register a business account
            </button>
          </div>
        )}

        {phase === "linked" && (
          <div className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="font-semibold text-emerald-200">
              Shopify store linked successfully.
            </p>
            {linkedShop && (
              <p className="mt-2 text-sm text-emerald-100/80">
                Store: {linkedShop}
              </p>
            )}
            <p className="mt-3 text-sm leading-6 text-emerald-100/70">
              You can return to Shopify Admin to continue.
            </p>
          </div>
        )}

        {(phase === "invalid" || phase === "error") && (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => router.refresh()}
              className="w-full rounded-lg border border-white/20 px-5 py-3 font-semibold text-white hover:bg-white/10"
            >
              Retry
            </button>
          </div>
        )}

        {phase === "loading" && (
          <p className="mt-6 text-center text-xs text-white/40">
            Please wait…
          </p>
        )}
      </section>
    </main>
  )
}
