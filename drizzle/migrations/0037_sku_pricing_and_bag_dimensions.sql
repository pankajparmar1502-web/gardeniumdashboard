ALTER TABLE public.packaging_materials ADD COLUMN bag_size text;
COMMENT ON COLUMN public.packaging_materials.size IS 'Material identifier: bag number for Meesho/Flipkart; dimensions/variant for other materials';
COMMENT ON COLUMN public.packaging_materials.bag_size IS 'Manually supplied marketplace bag dimensions including unit';
CREATE TABLE public.sku_pricing (
 sku text PRIMARY KEY REFERENCES public.master_skus(code) ON UPDATE CASCADE ON DELETE CASCADE,
 purchase_cost numeric NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0 AND purchase_cost <= 10000000),
 hsn_code text NOT NULL DEFAULT '' CHECK (length(hsn_code) <= 20),
 gst_percent numeric NOT NULL DEFAULT 0 CHECK (gst_percent >= 0 AND gst_percent <= 100),
 fixed_cost numeric NOT NULL DEFAULT 0 CHECK (fixed_cost >= 0 AND fixed_cost <= 10000000),
 transport_cost numeric NOT NULL DEFAULT 0 CHECK (transport_cost >= 0 AND transport_cost <= 10000000)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_pricing TO authenticated;
GRANT ALL ON public.sku_pricing TO service_role;
ALTER TABLE public.sku_pricing ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage SKU pricing" ON public.sku_pricing FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));