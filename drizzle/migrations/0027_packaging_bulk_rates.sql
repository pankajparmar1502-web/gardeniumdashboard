ALTER TABLE public.packaging_materials ADD COLUMN pricing_mode text NOT NULL DEFAULT 'unit', ADD COLUMN purchase_price numeric, ADD COLUMN pieces_per_kg integer, ADD COLUMN roll_width_cm numeric, ADD COLUMN roll_length_m numeric;
ALTER TABLE public.packaging_materials ADD CONSTRAINT packaging_bulk_rates_valid CHECK ((pricing_mode = 'unit') OR (pricing_mode = 'kg' AND kind = 'loose' AND purchase_price >= 0 AND purchase_price IS NOT NULL AND pieces_per_kg > 0 AND pieces_per_kg IS NOT NULL) OR (pricing_mode = 'roll' AND kind = 'bubble' AND purchase_price >= 0 AND purchase_price IS NOT NULL AND roll_width_cm > 0 AND roll_width_cm IS NOT NULL AND roll_length_m > 0 AND roll_length_m IS NOT NULL));
CREATE OR REPLACE FUNCTION public.calculate_packaging_bulk_rate() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
 IF NEW.pricing_mode = 'kg' THEN
  IF NEW.pieces_per_kg IS NULL OR NEW.pieces_per_kg <= 0 OR NEW.purchase_price IS NULL OR NEW.purchase_price < 0 THEN RAISE EXCEPTION 'Enter KG price and pieces per KG'; END IF;
  NEW.rate := NEW.purchase_price / NEW.pieces_per_kg;
 ELSIF NEW.pricing_mode = 'roll' THEN
  IF NEW.roll_width_cm IS NULL OR NEW.roll_width_cm <= 0 OR NEW.roll_length_m IS NULL OR NEW.roll_length_m <= 0 OR NEW.purchase_price IS NULL OR NEW.purchase_price < 0 THEN RAISE EXCEPTION 'Enter roll price, width and length'; END IF;
  NEW.rate := NEW.purchase_price / (NEW.roll_width_cm * NEW.roll_length_m * 100);
 END IF;
 RETURN NEW;
END $function$;
CREATE TRIGGER calculate_packaging_bulk_rate BEFORE INSERT OR UPDATE ON public.packaging_materials FOR EACH ROW EXECUTE FUNCTION public.calculate_packaging_bulk_rate();
CREATE OR REPLACE FUNCTION public.validate_packaging_recipe() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
DECLARE item jsonb; kinds text[] := ARRAY[]::text[]; material_kind text; mode text;
BEGIN
 IF jsonb_typeof(NEW.items) <> 'array' THEN RAISE EXCEPTION 'Materials must be a list'; END IF;
 IF jsonb_array_length(NEW.items) > 5 THEN RAISE EXCEPTION 'Maximum five material types'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  IF jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR (item->>'quantity')::numeric <= 0 OR (item->>'quantity')::numeric > 1000 THEN RAISE EXCEPTION 'Material quantity must be between 0 and 1000'; END IF;
  SELECT kind, pricing_mode INTO material_kind, mode FROM public.packaging_materials WHERE id=(item->>'material_id')::uuid;
  IF material_kind IS NULL THEN RAISE EXCEPTION 'Unknown packaging material'; END IF;
  IF material_kind = ANY(kinds) THEN RAISE EXCEPTION 'Choose one size per material type'; END IF;
  IF mode = 'roll' AND (jsonb_typeof(item->'width_cm') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'length_cm') IS DISTINCT FROM 'number' OR COALESCE((item->>'width_cm')::numeric,0) <= 0 OR COALESCE((item->>'length_cm')::numeric,0) <= 0) THEN RAISE EXCEPTION 'Enter bubble cut width and length in cm'; END IF;
  kinds := array_append(kinds,material_kind);
 END LOOP;
 NEW.updated_at := now(); RETURN NEW;
END $function$;