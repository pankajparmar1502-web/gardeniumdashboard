CREATE TABLE public.order_exclusions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  order_number TEXT,
  awb TEXT,
  reason TEXT NOT NULL,
  remark TEXT,
  marked_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  restored_at TIMESTAMPTZ
);
CREATE INDEX order_exclusions_order_id_idx ON public.order_exclusions(order_id);
CREATE INDEX order_exclusions_active_idx ON public.order_exclusions(restored_at) WHERE restored_at IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_exclusions TO authenticated;
GRANT ALL ON public.order_exclusions TO service_role;
ALTER TABLE public.order_exclusions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff can read exclusions" ON public.order_exclusions FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff can insert exclusions" ON public.order_exclusions FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "Staff can update exclusions" ON public.order_exclusions FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));