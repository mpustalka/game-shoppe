
BEGIN;

-- Company records are accessed only through trusted server-side code.
-- Membership is verified separately before company details are returned.
ALTER TABLE public.companies
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.companies
  FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.companies
  TO service_role;


-- Add explicit business association to Shopify installations.
-- A company cannot be deleted while a Shopify store is linked to it.
ALTER TABLE public.shopify_installations
  ADD COLUMN IF NOT EXISTS company_id UUID
    CONSTRAINT shopify_installations_company_id_fkey
    REFERENCES public.companies(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS linked_by_user_id UUID
    REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_at TIMESTAMPTZ;

-- A company cannot be deleted while membership records still exist.
-- Replace the previous CASCADE behavior with RESTRICT.
ALTER TABLE public.company_members
  DROP CONSTRAINT IF EXISTS company_members_company_id_fkey;

ALTER TABLE public.company_members
  ADD CONSTRAINT company_members_company_id_fkey
  FOREIGN KEY (company_id)
  REFERENCES public.companies(id)
  ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS shopify_installations_company_id_idx
  ON public.shopify_installations(company_id)
  WHERE company_id IS NOT NULL;


-- Temporary, single-use handoff codes for first-party authentication.
CREATE TABLE IF NOT EXISTS public.shopify_link_handoffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_domain TEXT NOT NULL
    REFERENCES public.shopify_installations(shop_domain)
    ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shopify_link_handoffs_expiry_idx
  ON public.shopify_link_handoffs(expires_at);

ALTER TABLE public.shopify_link_handoffs
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.shopify_link_handoffs
  FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.shopify_link_handoffs
  TO service_role;


-- Atomically verify authorization, consume the handoff, and link the store.
CREATE OR REPLACE FUNCTION public.link_shopify_installation_to_company(
  p_token_hash TEXT,
  p_company_id UUID,
  p_user_id UUID
)
RETURNS TABLE(result TEXT, shop_domain TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_shop TEXT;
  v_existing_company UUID;
  v_membership_id UUID;
BEGIN
  -- Lock and verify a real active owner or manager membership.
  SELECT m.id
  INTO v_membership_id
  FROM public.company_members AS m
  WHERE m.company_id = p_company_id
    AND m.user_id = p_user_id
    AND m.status = 'active'
    AND m.role IN ('owner', 'manager')
  FOR UPDATE;

  IF v_membership_id IS NULL THEN
    RETURN QUERY SELECT 'not_authorized'::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  -- Lock the handoff so it cannot be consumed concurrently.
  SELECT h.shop_domain
  INTO v_shop
  FROM public.shopify_link_handoffs AS h
  WHERE h.token_hash = p_token_hash
    AND h.consumed_at IS NULL
    AND h.expires_at > NOW()
  FOR UPDATE;

  IF v_shop IS NULL THEN
    RETURN QUERY SELECT 'invalid_handoff'::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  -- Lock the installation and verify it is still active.
  SELECT s.company_id
  INTO v_existing_company
  FROM public.shopify_installations AS s
  WHERE s.shop_domain = v_shop
    AND s.uninstalled_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'inactive_installation'::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  -- Never silently transfer a store between companies.
  IF v_existing_company IS NOT NULL
     AND v_existing_company <> p_company_id THEN
    RETURN QUERY SELECT 'already_linked'::TEXT, v_shop;
    RETURN;
  END IF;

  -- Consume the one-time handoff.
  UPDATE public.shopify_link_handoffs
  SET consumed_at = NOW()
  WHERE token_hash = p_token_hash;

  -- Preserve the original linking user and timestamp on repeat linking.
  UPDATE public.shopify_installations
  SET company_id = p_company_id,
      linked_by_user_id = COALESCE(linked_by_user_id, p_user_id),
      linked_at = COALESCE(linked_at, NOW()),
      updated_at = NOW()
  WHERE shop_domain = v_shop;

  RETURN QUERY SELECT 'linked'::TEXT, v_shop;
END;
$$;

REVOKE ALL ON FUNCTION public.link_shopify_installation_to_company(
  TEXT, UUID, UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.link_shopify_installation_to_company(
  TEXT, UUID, UUID
) TO service_role;

COMMIT;
