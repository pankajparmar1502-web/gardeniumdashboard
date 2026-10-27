CREATE TABLE public.meesho_catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_name text NOT NULL,
  sku text NOT NULL,
  catalog_id text,
  product_name text,
  selling_price numeric,
  catalog_status text NOT NULL DEFAULT 'Unknown' CHECK (catalog_status IN ('Live','Blocked','Pending','Inactive','Unknown')),
  data_source text NOT NULL DEFAULT 'CSV/Excel import' CHECK (data_source IN ('CSV/Excel import','API')),
  synced_at timestamptz NOT NULL DEFAULT now(),
  imported_by uuid DEFAULT auth.uid(),
  UNIQUE (firm_name, sku)
);
GRANT SELECT, INSERT, UPDATE ON public.meesho_catalog_items TO authenticated;
GRANT ALL ON public.meesho_catalog_items TO service_role;
ALTER TABLE public.meesho_catalog_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read meesho catalog" ON public.meesho_catalog_items FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "staff insert meesho catalog" ON public.meesho_catalog_items FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "staff update meesho catalog" ON public.meesho_catalog_items FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));