CREATE TABLE public.order_returns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.orders(id),
 order_number text NOT NULL,
 awb text,
 return_type text NOT NULL CHECK (return_type IN ('RTO', 'CUSTOMER_RETURN')),
 reason text NOT NULL,
 remark text,
 condition text,
 returned_at timestamptz NOT NULL DEFAULT now(),
 marked_by uuid NOT NULL,
 marked_by_email text,
 restored_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON public.order_returns TO authenticated;
GRANT ALL ON public.order_returns TO service_role;
ALTER TABLE public.order_returns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read returns" ON public.order_returns FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "staff insert returns" ON public.order_returns FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()) AND marked_by = auth.uid());
CREATE POLICY "staff update returns" ON public.order_returns FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE UNIQUE INDEX order_returns_one_active ON public.order_returns(order_id) WHERE restored_at IS NULL;
CREATE INDEX order_returns_active_date ON public.order_returns(returned_at DESC) WHERE restored_at IS NULL;
CREATE FUNCTION public.guard_order_return_exclusion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NEW.restored_at IS NULL THEN
  PERFORM id FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF TG_TABLE_NAME = 'order_returns' AND EXISTS (SELECT 1 FROM public.order_exclusions WHERE order_id = NEW.order_id AND restored_at IS NULL) THEN
   RAISE EXCEPTION 'Order is already excluded. Restore the exclusion before marking a return.';
  END IF;
  IF TG_TABLE_NAME = 'order_exclusions' AND EXISTS (SELECT 1 FROM public.order_returns WHERE order_id = NEW.order_id AND restored_at IS NULL) THEN
   RAISE EXCEPTION 'Order is already returned. Undo the return before excluding it.';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER guard_return_state BEFORE INSERT OR UPDATE ON public.order_returns FOR EACH ROW EXECUTE FUNCTION public.guard_order_return_exclusion();
CREATE TRIGGER guard_exclusion_state BEFORE INSERT OR UPDATE ON public.order_exclusions FOR EACH ROW EXECUTE FUNCTION public.guard_order_return_exclusion();