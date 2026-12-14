import { NextResponse } from "next/server"

import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { hashShopifyHandoffToken } from "@/lib/shopify/link-handoff"

export const dynamic = "force-dynamic"

const EXCLUDED_TEST_COMPANY_IDS = [
  "70855990-edcf-4f42-bdfa-b75b0fc52082",
  "389bf915-3811-415d-9dfb-6ec828c68cda",
  "846a2dba-02fc-4c6d-a093-6680eca7c9d1",
]

export async function GET() {
  try {
    const supabase = await createClient()

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sign in to choose a business account." },
        { status: 401 },
        )
    }

    const {
      data: memberships,
      error: membershipError,
    } = await supabase
      .from("company_members")
      .select("company_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .in("role", ["owner", "manager"])

    if (membershipError) {
      console.error(
        "Unable to load Shopify linking memberships:",
        membershipError,
      )

      return NextResponse.json(
        { error: "Unable to load your business memberships." },
        { status: 500 },
      )
    }

    const companyIds = Array.from(
      new Set(
        (memberships ?? [])
          .map((membership) => membership.company_id)
          .filter(
            (id) => !EXCLUDED_TEST_COMPANY_IDS.includes(id),
          ),
      ),
    )

    if (companyIds.length === 0) {
      return NextResponse.json({ companies: [] })
    }

    const admin = createAdminClient()

    const {
      data: companies,
      error: companyError,
    } = await admin
      .from("companies")
      .select("id, name")
      .in("id", companyIds)
      .order("name", { ascending: true })

    if (companyError) {
      console.error(
        "Unable to load eligible Shopify companies:",
        companyError,
      )

      return NextResponse.json(
        { error: "Unable to load your business accounts." },
        { status: 500 },
      )
    }

    return NextResponse.json(
      { companies: companies ?? [] },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    console.error("Shopify company list error:", error)

    return NextResponse.json(
      { error: "Unable to load business accounts." },
      { status: 500 },
    )
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sign in before linking a Shopify store." },
        { status: 401 },
      )
    }

    const body = await request.json().catch(() => null)

    const handoffToken =
      typeof body?.handoffToken === "string"
        ? body.handoffToken
        : ""

    const companyId =
      typeof body?.companyId === "string"
        ? body.companyId
        : ""

    if (!/^[A-Za-z0-9_-]{43}$/.test(handoffToken)) {
      return NextResponse.json(
        { error: "The Shopify linking code is invalid." },
        { status: 400 },
      )
    }

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        companyId,
      ) ||
      EXCLUDED_TEST_COMPANY_IDS.includes(companyId)
    ) {
      return NextResponse.json(
        { error: "Choose an eligible business account." },
        { status: 400 },
      )
    }

    const admin = createAdminClient()

    const { data, error } = await admin.rpc(
      "link_shopify_installation_to_company",
      {
        p_token_hash: hashShopifyHandoffToken(handoffToken),
        p_company_id: companyId,
        p_user_id: user.id,
      },
    )

    if (error) {
      console.error("Shopify company linking RPC failed:", error)

      return NextResponse.json(
        { error: "Unable to link this Shopify store right now." },
        { status: 500 },
      )
    }

    const result = Array.isArray(data) ? data[0] : data

    switch (result?.result) {
      case "linked":
        return NextResponse.json(
          {
            ok: true,
            shop: result.shop_domain,
            companyId,
          },
          {
            headers: { "Cache-Control": "no-store" },
          },
        )

      case "not_authorized":
        return NextResponse.json(
          { error: "You must be an active company owner or manager to link this store." },
          { status: 403 },
        )

      case "invalid_handoff":
        return NextResponse.json(
          { error: "This linking code is invalid, expired, or already used. Start again from Shopify." },
          { status: 410 },
        )

      case "inactive_installation":
        return NextResponse.json(
          { error: "This Shopify app installation is no longer active." },
          { status: 409 },
        )

      case "already_linked":
        return NextResponse.json(
          { error: "This Shopify store is already linked to another business account. Contact support to change its ownership." },
          { status: 409 },
        )

      default:
        console.error("Unexpected Shopify linking result:", result)

        return NextResponse.json(
          { error: "The Shopify store could not be linked." },
          { status: 500 },
        )
    }
  } catch (error) {
    console.error("Shopify company linking error:", error)

    return NextResponse.json(
      { error: "Unable to complete Shopify account linking." },
      { status: 500 },
    )
  }
}
