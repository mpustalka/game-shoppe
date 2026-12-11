-- Records only the merchant store connection. No Shopify catalog, order, or inventory data is stored.
BEGIN;

CREATE TABLE IF NOT EXISTS public.shopify_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_domain TEXT NOT NULL UNIQUE,
  installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  uninstalled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shopify_installations_domain_format
    CHECK (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$')
);

CREATE INDEX IF NOT EXISTS shopify_installations_active_idx
  ON public.shopify_installations (shop_domain)
  WHERE uninstalled_at IS NULL;

ALTER TABLE public.shopify_installations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shopify_installations FROM anon, authenticated;
GRANT ALL ON TABLE public.shopify_installations TO service_role;

COMMIT;
