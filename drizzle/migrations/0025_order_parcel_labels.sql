CREATE TABLE public.order_parcel_labels (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_file_id uuid NOT NULL REFERENCES public.source_files(id),
 order_number text NOT NULL,
 awb text NOT NULL,
 platform text NOT NULL,
 firm text,
 sku text,
 customer_name text,
 page_number integer NOT NULL,
 drive_path text,
 UNIQUE(source_file_id, order_number, awb)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_parcel_labels TO authenticated;
GRANT ALL ON public.order_parcel_labels TO service_role;
ALTER TABLE public.order_parcel_labels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff parcel labels" ON public.order_parcel_labels FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE INDEX order_parcel_labels_number_idx ON public.order_parcel_labels(order_number);
INSERT INTO public.order_parcel_labels(source_file_id,order_number,awb,platform,firm,sku,customer_name,page_number,drive_path)
SELECT source_file_id,order_number,upper(regexp_replace(awb,'\s+','','g')),coalesce(drive_platform,marketplace),firm,sku,customer_name,coalesce(page_number,1),drive_path FROM public.orders WHERE source_file_id IS NOT NULL AND awb IS NOT NULL AND trim(awb) <> '' AND coalesce(drive_platform,marketplace) IS NOT NULL ON CONFLICT DO NOTHING;