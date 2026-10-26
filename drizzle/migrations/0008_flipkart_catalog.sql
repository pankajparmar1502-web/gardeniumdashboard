CREATE TABLE public.flipkart_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_name text NOT NULL UNIQUE,
  seller_id text,
  app_id text NOT NULL,
  app_secret text NOT NULL,
  last_synced_at timestamptz,
  last_sync_status text NOT NULL DEFAULT 'IDLE',
  last_sync_error text,
  last_sync_count integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Staff may read only non-secret columns; app_id/app_secret are service-role only.
GRANT SELECT (id, firm_name, seller_id, last_synced_at, last_sync_status, last_sync_error, last_sync_count, created_at, updated_at) ON public.flipkart_accounts TO authenticated;
GRANT ALL ON public.flipkart_accounts TO service_role;
ALTER TABLE public.flipkart_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read flipkart accounts" ON public.flipkart_accounts FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE TABLE public.flipkart_catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.flipkart_accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL,
  sku text NOT NULL,
  fsn text,
  product_name text,
  selling_price numeric,
  mrp numeric,
  listing_status text,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, listing_id)
);
CREATE INDEX flipkart_catalog_items_sku_idx ON public.flipkart_catalog_items (account_id, sku);
GRANT SELECT ON public.flipkart_catalog_items TO authenticated;
GRANT ALL ON public.flipkart_catalog_items TO service_role;
ALTER TABLE public.flipkart_catalog_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read flipkart catalog" ON public.flipkart_catalog_items FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));