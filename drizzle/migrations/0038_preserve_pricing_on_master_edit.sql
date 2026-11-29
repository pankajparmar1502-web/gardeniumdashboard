CREATE OR REPLACE FUNCTION public.edit_master_sku(original_code text, new_code text, new_category text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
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
 INSERT INTO public.sku_mappings(raw_sku, master_code, mapped_by) VALUES (original_code, clean_code, auth.uid()) ON CONFLICT (raw_sku) DO NOTHING;
 DELETE FROM public.master_skus WHERE code = original_code;
END;
$$;
REVOKE ALL ON FUNCTION public.edit_master_sku(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_master_sku(text,text,text) TO authenticated;