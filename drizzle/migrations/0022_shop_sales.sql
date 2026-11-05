CREATE TABLE public.shop_sales (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 sale_date date NOT NULL,
 sku text NOT NULL,
 category text NOT NULL,
 qty integer NOT NULL DEFAULT 1 CHECK (qty > 0),
 amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
 note text,
 created_by uuid DEFAULT auth.uid(),
 created_by_email text,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shop_sales TO authenticated;
GRANT ALL ON public.shop_sales TO service_role;
ALTER TABLE public.shop_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff all shop_sales" ON public.shop_sales FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE INDEX shop_sales_date ON public.shop_sales(sale_date DESC);