ALTER TABLE public.inventory_items DROP CONSTRAINT inventory_items_unit_check;
ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_unit_check CHECK (unit IN ('kg','litre','pcs','box'));