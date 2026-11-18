CREATE TABLE public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  unit text NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','pcs')),
  bag_size numeric CHECK (bag_size IS NULL OR bag_size > 0),
  low_stock numeric NOT NULL DEFAULT 0 CHECK (low_stock >= 0),
  tracking_from date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.inventory_sku_links (
  sku text PRIMARY KEY REFERENCES public.master_skus(code) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  qty_per_unit numeric NOT NULL CHECK (qty_per_unit > 0)
);
CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  movement_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  qty numeric NOT NULL CHECK (qty <> 0),
  kind text NOT NULL CHECK (kind IN ('purchase','adjust','damage')),
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_items, public.inventory_sku_links, public.inventory_movements TO authenticated;
GRANT ALL ON public.inventory_items, public.inventory_sku_links, public.inventory_movements TO service_role;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_sku_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff manage inventory items" ON public.inventory_items FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "staff manage inventory links" ON public.inventory_sku_links FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "staff manage inventory movements" ON public.inventory_movements FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE INDEX inventory_movements_item_idx ON public.inventory_movements(item_id);