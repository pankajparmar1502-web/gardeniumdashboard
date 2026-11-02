CREATE TABLE public.settlement_files (
  drive_file_id text PRIMARY KEY,
  file_name text NOT NULL,
  drive_path text NOT NULL DEFAULT '',
  platform text NOT NULL,
  firm text NOT NULL,
  modified_time text,
  status text NOT NULL DEFAULT 'PROCESSED',
  error text,
  line_count integer NOT NULL DEFAULT 0,
  synced_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settlement_files TO authenticated;
GRANT ALL ON public.settlement_files TO service_role;
ALTER TABLE public.settlement_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage settlement files" ON public.settlement_files FOR ALL TO authenticated
  USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

CREATE TABLE public.settlement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drive_file_id text NOT NULL REFERENCES public.settlement_files(drive_file_id) ON DELETE CASCADE,
  platform text NOT NULL,
  firm text NOT NULL,
  kind text NOT NULL,
  payment_date date,
  ref text,
  sku text,
  status text,
  sale numeric NOT NULL DEFAULT 0,
  sale_return numeric NOT NULL DEFAULT 0,
  commission numeric NOT NULL DEFAULT 0,
  shipping numeric NOT NULL DEFAULT 0,
  return_charges numeric NOT NULL DEFAULT 0,
  ads numeric NOT NULL DEFAULT 0,
  tax numeric NOT NULL DEFAULT 0,
  recovery numeric NOT NULL DEFAULT 0,
  compensation numeric NOT NULL DEFAULT 0,
  other numeric NOT NULL DEFAULT 0,
  settlement numeric NOT NULL DEFAULT 0
);
CREATE INDEX settlement_lines_date_idx ON public.settlement_lines (payment_date);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settlement_lines TO authenticated;
GRANT ALL ON public.settlement_lines TO service_role;
ALTER TABLE public.settlement_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff manage settlement lines" ON public.settlement_lines FOR ALL TO authenticated
  USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));