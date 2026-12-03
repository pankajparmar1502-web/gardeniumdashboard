CREATE TABLE public.sku_listings (
  sku text PRIMARY KEY REFERENCES public.master_skus(code) ON UPDATE CASCADE ON DELETE CASCADE,
  product_title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  keywords text NOT NULL DEFAULT '',
  listing_category text NOT NULL DEFAULT '',
  length_cm numeric,
  width_cm numeric,
  height_cm numeric,
  weight_g numeric,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sku_listings_text_lengths CHECK (char_length(product_title) <= 1000 AND char_length(description) <= 10000 AND char_length(keywords) <= 3000 AND char_length(listing_category) <= 200),
  CONSTRAINT sku_listings_positive_sizes CHECK ((length_cm IS NULL OR length_cm > 0) AND (width_cm IS NULL OR width_cm > 0) AND (height_cm IS NULL OR height_cm > 0) AND (weight_g IS NULL OR weight_g > 0))
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_listings TO authenticated;
GRANT ALL ON public.sku_listings TO service_role;
ALTER TABLE public.sku_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage SKU listings" ON public.sku_listings FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

ALTER TABLE public.packaging_materials DROP CONSTRAINT packaging_bulk_rates_valid;
ALTER TABLE public.packaging_materials ADD CONSTRAINT packaging_bulk_rates_valid CHECK (((pricing_mode = 'unit'::text) OR ((pricing_mode = 'kg'::text) AND (kind = ANY (ARRAY['loose'::text, 'printing'::text])) AND (purchase_price >= (0)::numeric) AND (purchase_price IS NOT NULL) AND (pieces_per_kg > 0) AND (pieces_per_kg IS NOT NULL)) OR ((pricing_mode = 'roll'::text) AND (kind = 'bubble'::text) AND (purchase_price >= (0)::numeric) AND (purchase_price IS NOT NULL) AND (roll_width_cm > (0)::numeric) AND (roll_width_cm IS NOT NULL) AND (roll_length_m > (0)::numeric) AND (roll_length_m IS NOT NULL))));

CREATE OR REPLACE FUNCTION public.edit_master_sku(original_code text, new_code text, new_category text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE clean_code text; old_created timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Staff access required'; END IF;
 clean_code := regexp_replace(btrim(new_code), '\s+', ' ', 'g');
 IF clean_code IS NULL OR length(clean_code) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Master SKU must contain 1–300 characters'; END IF;
 IF new_category IS NULL OR new_category NOT IN ('Seeds','Plants','Chemicals','Tools','Media','Irrigation') THEN RAISE EXCEPTION 'Invalid category'; END IF;
 PERFORM pg_advisory_xact_lock(726031);
 PERFORM pg_advisory_xact_lock(726032);
 SELECT created_at INTO old_created FROM public.master_skus WHERE code = original_code FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Master SKU no longer exists; refresh and try again'; END IF;
 IF EXISTS (SELECT 1 FROM public.master_skus WHERE code <> original_code AND upper(regexp_replace(btrim(code), '\s+', ' ', 'g')) = upper(clean_code)) THEN RAISE EXCEPTION 'This Master SKU already exists'; END IF;
 IF clean_code = original_code THEN
  UPDATE public.master_skus SET category = new_category WHERE code = original_code;
  RETURN;
 END IF;
 IF EXISTS (SELECT 1 FROM public.packaging_recipes WHERE sku = clean_code) THEN RAISE EXCEPTION 'The new SKU name already has a packaging recipe'; END IF;
 INSERT INTO public.master_skus(code, category, created_at) VALUES (clean_code, new_category, old_created);
 UPDATE public.sku_mappings SET master_code = clean_code WHERE master_code = original_code;
 UPDATE public.inventory_sku_links SET sku = clean_code WHERE sku = original_code;
 UPDATE public.packaging_recipes SET sku = clean_code WHERE sku = original_code;
 UPDATE public.sku_pricing SET sku = clean_code WHERE sku = original_code;
 UPDATE public.sku_listings SET sku = clean_code WHERE sku = original_code;
 INSERT INTO public.sku_mappings(raw_sku, master_code, mapped_by) VALUES (original_code, clean_code, auth.uid()) ON CONFLICT (raw_sku) DO NOTHING;
 DELETE FROM public.master_skus WHERE code = original_code;
END;
$function$;