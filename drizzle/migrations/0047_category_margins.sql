CREATE TABLE public.category_margins (
  category text PRIMARY KEY,
  margin_percent numeric NOT NULL DEFAULT 30,
  mapping_margin_percent numeric NOT NULL DEFAULT 10,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT category_margins_valid CHECK (margin_percent >= 0 AND margin_percent < 100 AND mapping_margin_percent >= 0 AND mapping_margin_percent < 100)
);
GRANT SELECT, INSERT, UPDATE ON public.category_margins TO authenticated;
GRANT ALL ON public.category_margins TO service_role;
ALTER TABLE public.category_margins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage category margins" ON public.category_margins FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

-- Saves one category's margins and puts the business margin on every priced SKU of that category, atomically.
-- only_default = true leaves SKUs alone whose margin differs from the category's previous margin.
CREATE FUNCTION public.apply_category_margin(_category text, _margin numeric, _mapping_margin numeric, _only_default boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE clean text := btrim(_category); previous numeric; changed integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF clean = '' OR NOT EXISTS (SELECT 1 FROM public.master_skus WHERE category = clean) THEN RAISE EXCEPTION 'Unknown category'; END IF;
  IF _margin IS NULL OR _mapping_margin IS NULL OR _margin < 0 OR _mapping_margin < 0 OR _margin >= 100 OR _mapping_margin >= 100 THEN RAISE EXCEPTION 'Margin must be between 0 and 99'; END IF;
  SELECT margin_percent INTO previous FROM public.category_margins WHERE category = clean;
  previous := COALESCE(previous, 30);
  IF EXISTS (SELECT 1 FROM public.sku_pricing p JOIN public.master_skus m ON m.code = p.sku
             WHERE m.category = clean AND p.advertisement_percent + GREATEST(_mapping_margin, CASE WHEN _only_default AND p.margin_percent <> previous THEN p.margin_percent ELSE _margin END) >= 100)
  THEN RAISE EXCEPTION 'Advertisement and margin together must stay below 100%%'; END IF;
  INSERT INTO public.category_margins (category, margin_percent, mapping_margin_percent) VALUES (clean, _margin, _mapping_margin)
  ON CONFLICT (category) DO UPDATE SET margin_percent = EXCLUDED.margin_percent, mapping_margin_percent = EXCLUDED.mapping_margin_percent, updated_at = now();
  UPDATE public.sku_pricing p SET margin_percent = _margin FROM public.master_skus m
  WHERE m.code = p.sku AND m.category = clean AND p.margin_percent <> _margin AND (NOT _only_default OR p.margin_percent = previous);
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.apply_category_margin(text,numeric,numeric,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_category_margin(text,numeric,numeric,boolean) TO authenticated, service_role;