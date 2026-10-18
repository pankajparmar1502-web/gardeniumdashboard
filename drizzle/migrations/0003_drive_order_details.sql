ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS firm text,
  ADD COLUMN IF NOT EXISTS seller_gstin text,
  ADD COLUMN IF NOT EXISTS drive_year text,
  ADD COLUMN IF NOT EXISTS drive_month text,
  ADD COLUMN IF NOT EXISTS drive_platform text,
  ADD COLUMN IF NOT EXISTS drive_path text,
  ADD COLUMN IF NOT EXISTS drive_file_id text;
ALTER TABLE public.source_files
  ADD COLUMN IF NOT EXISTS drive_file_id text,
  ADD COLUMN IF NOT EXISTS drive_path text;
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS drive_root_folder text NOT NULL DEFAULT 'ORDER DATA',
  ADD COLUMN IF NOT EXISTS drive_last_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS drive_last_error text;
CREATE INDEX IF NOT EXISTS orders_drive_idx ON public.orders (drive_year, drive_month, drive_platform, firm);
CREATE INDEX IF NOT EXISTS source_files_drive_idx ON public.source_files (drive_file_id);