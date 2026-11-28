DROP INDEX IF EXISTS public.order_returns_one_active;
CREATE UNIQUE INDEX order_returns_one_active ON public.order_returns (order_id, coalesce(upper(awb), '')) WHERE restored_at IS NULL;