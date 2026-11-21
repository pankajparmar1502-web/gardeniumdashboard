ALTER TABLE public.support_tickets ADD COLUMN ticket_kind text NOT NULL DEFAULT 'GENERAL' CHECK (ticket_kind IN ('GENERAL','SUSPICIOUS'));
CREATE INDEX support_tickets_kind_date_idx ON public.support_tickets(ticket_kind, ticket_date DESC);
ALTER TABLE public.support_tickets ADD CONSTRAINT suspicious_ticket_issue CHECK (ticket_kind <> 'SUSPICIOUS' OR issue IN ('Fake / Incomplete Address','Suspected Buyer Abuse','Multiple Accounts / Repeat Abuse','Invalid / Wrong Contact Number','High COD Risk','Frequent / Serial Returns','Other Suspicious Activity'));
GRANT DELETE ON public.packaging_materials TO authenticated;
CREATE OR REPLACE FUNCTION public.validate_packaging_recipe() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE item jsonb; kinds text[] := ARRAY[]::text[]; ids uuid[] := ARRAY[]::uuid[]; material_kind text; mode text; mid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(726031);
 IF jsonb_typeof(NEW.items) <> 'array' THEN RAISE EXCEPTION 'Materials must be a list'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
  IF jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR (item->>'quantity')::numeric <= 0 OR (item->>'quantity')::numeric > 1000 THEN RAISE EXCEPTION 'Material quantity must be between 0 and 1000'; END IF;
  mid := (item->>'material_id')::uuid;
  SELECT kind, pricing_mode INTO material_kind, mode FROM public.packaging_materials WHERE id=mid FOR KEY SHARE;
  IF material_kind IS NULL THEN RAISE EXCEPTION 'Unknown packaging material'; END IF;
  IF mid = ANY(ids) THEN RAISE EXCEPTION 'Use quantity for repeated bags of the same size'; END IF;
  IF material_kind <> 'loose' AND material_kind = ANY(kinds) THEN RAISE EXCEPTION 'Choose one size per non-loose material type'; END IF;
  IF mode = 'roll' AND (jsonb_typeof(item->'width_cm') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'length_cm') IS DISTINCT FROM 'number' OR COALESCE((item->>'width_cm')::numeric,0) <= 0 OR COALESCE((item->>'length_cm')::numeric,0) <= 0) THEN RAISE EXCEPTION 'Enter bubble cut width and length in cm'; END IF;
  kinds := array_append(kinds,material_kind); ids := array_append(ids,mid);
 END LOOP;
 NEW.updated_at := now(); RETURN NEW;
END $$;
CREATE FUNCTION public.guard_packaging_material_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(726031);
 IF EXISTS (SELECT 1 FROM public.packaging_recipes WHERE items @> jsonb_build_array(jsonb_build_object('material_id',OLD.id::text))) THEN RAISE EXCEPTION 'Material is used in saved SKU packaging. Remove it from those SKUs first.'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER guard_packaging_material_delete BEFORE DELETE ON public.packaging_materials FOR EACH ROW EXECUTE FUNCTION public.guard_packaging_material_delete();