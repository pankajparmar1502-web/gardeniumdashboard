CREATE TABLE public.listing_images (
  drive_file_id text PRIMARY KEY,
  sku text NOT NULL REFERENCES public.master_skus(code) ON UPDATE CASCADE ON DELETE CASCADE,
  firm text NOT NULL,
  catalog text NOT NULL,
  folder_id text NOT NULL,
  name text NOT NULL,
  mime_type text NOT NULL,
  modified_time timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'missing')),
  first_synced_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_images_sku_idx ON public.listing_images (sku);
GRANT SELECT, INSERT, UPDATE ON public.listing_images TO authenticated;
GRANT ALL ON public.listing_images TO service_role;
ALTER TABLE public.listing_images ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read listing images" ON public.listing_images FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff add listing images" ON public.listing_images FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "Staff update listing images" ON public.listing_images FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

CREATE TABLE public.listing_image_syncs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'failed', 'cancelled')),
  cancel_requested boolean NOT NULL DEFAULT false,
  started_by_email text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  new_count integer NOT NULL DEFAULT 0,
  updated_count integer NOT NULL DEFAULT 0,
  unchanged_count integer NOT NULL DEFAULT 0,
  missing_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  api_requests integer NOT NULL DEFAULT 0,
  duration_ms integer,
  error text
);
CREATE UNIQUE INDEX listing_image_syncs_one_running ON public.listing_image_syncs (sku) WHERE status = 'running';
CREATE INDEX listing_image_syncs_sku_started_idx ON public.listing_image_syncs (sku, started_at DESC);
GRANT SELECT, INSERT, UPDATE ON public.listing_image_syncs TO authenticated;
GRANT ALL ON public.listing_image_syncs TO service_role;
ALTER TABLE public.listing_image_syncs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read listing image syncs" ON public.listing_image_syncs FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff add listing image syncs" ON public.listing_image_syncs FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "Staff update listing image syncs" ON public.listing_image_syncs FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));