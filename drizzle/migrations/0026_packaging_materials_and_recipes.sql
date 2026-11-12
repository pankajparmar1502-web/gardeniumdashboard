CREATE TABLE public.packaging_materials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK (kind IN ('loose','bubble','box','meesho','flipkart')),
 size text NOT NULL CHECK (length(btrim(size)) BETWEEN 1 AND 80),
 rate numeric(20,10) NOT NULL CHECK (rate >= 0 AND rate <= 1000000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(kind,size)
);
GRANT SELECT,INSERT,UPDATE ON public.packaging_materials TO authenticated;
GRANT ALL ON public.packaging_materials TO service_role;
ALTER TABLE public.packaging_materials ENABLE ROW LEVEL SECURITY;
CREATE POLICY packaging_materials_staff ON public.packaging_materials FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE TABLE public.packaging_recipes (
 sku text PRIMARY KEY CHECK (length(btrim(sku)) BETWEEN 1 AND 300),
 items jsonb NOT NULL DEFAULT '[]'::jsonb,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,UPDATE ON public.packaging_recipes TO authenticated;
GRANT ALL ON public.packaging_recipes TO service_role;
ALTER TABLE public.packaging_recipes ENABLE ROW LEVEL SECURITY;
CREATE POLICY packaging_recipes_staff ON public.packaging_recipes FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE FUNCTION public.validate_packaging_recipe() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE item jsonb; kinds text[] := ARRAY[]::text[]; material_kind text;
BEGIN
 IF jsonb_typeof(NEW.items) <> 'array' THEN RAISE EXCEPTION 'Materials must be a list'; END IF;
 IF jsonb_array_length(NEW.items) > 5 THEN RAISE EXCEPTION 'Maximum five material types'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  IF jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR (item->>'quantity')::numeric <= 0 OR (item->>'quantity')::numeric > 1000 THEN RAISE EXCEPTION 'Material quantity must be between 0 and 1000'; END IF;
  SELECT kind INTO material_kind FROM public.packaging_materials WHERE id=(item->>'material_id')::uuid;
  IF material_kind IS NULL THEN RAISE EXCEPTION 'Unknown packaging material'; END IF;
  IF material_kind = ANY(kinds) THEN RAISE EXCEPTION 'Choose one size per material type'; END IF;
  kinds := array_append(kinds,material_kind);
 END LOOP;
 NEW.updated_at := now(); RETURN NEW;
END $$;
CREATE TRIGGER validate_packaging_recipe BEFORE INSERT OR UPDATE ON public.packaging_recipes FOR EACH ROW EXECUTE FUNCTION public.validate_packaging_recipe();
CREATE FUNCTION public.stamp_packaging_rate() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER stamp_packaging_rate BEFORE UPDATE ON public.packaging_materials FOR EACH ROW EXECUTE FUNCTION public.stamp_packaging_rate();