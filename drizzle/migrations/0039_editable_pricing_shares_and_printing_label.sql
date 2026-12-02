ALTER TABLE public.sku_pricing ADD COLUMN advertisement_percent numeric NOT NULL DEFAULT 10, ADD COLUMN margin_percent numeric NOT NULL DEFAULT 30;
ALTER TABLE public.sku_pricing ADD CONSTRAINT sku_pricing_shares_valid CHECK (advertisement_percent >= 0 AND margin_percent >= 0 AND advertisement_percent + margin_percent < 100);
ALTER TABLE public.packaging_materials DROP CONSTRAINT packaging_materials_kind_check;
ALTER TABLE public.packaging_materials ADD CONSTRAINT packaging_materials_kind_check CHECK (kind IN ('loose','bubble','box','meesho','flipkart','printing'));
CREATE UNIQUE INDEX packaging_single_printing_label ON public.packaging_materials (kind) WHERE kind = 'printing';