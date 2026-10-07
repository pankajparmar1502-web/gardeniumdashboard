alter table public.orders
  add column purchase_order_number text,
  add column size text,
  add column color text,
  add column hsn text,
  add column gross_amount numeric,
  add column discount numeric,
  add column taxable_value numeric,
  add column tax_amount numeric,
  add column pickup_info text,
  add column shipping_codes text,
  add column raw_pdf_text text,
  add column page_number int,
  add column source_pdf text,
  add column extraction_method text not null default 'TEXT',
  add column extraction_confidence numeric not null default 1,
  add column extraction_status text not null default 'OK',
  add column missing_fields jsonb not null default '[]'::jsonb;
create index on public.orders(extraction_status);

create table public.extraction_issues (
  id uuid primary key default gen_random_uuid(),
  source_file_id uuid,
  source_pdf text,
  page_number int,
  reason text not null,
  raw_pdf_text text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, update on public.extraction_issues to authenticated;
grant all on public.extraction_issues to service_role;
alter table public.extraction_issues enable row level security;
create policy "staff read issues" on public.extraction_issues for select to authenticated using (public.is_staff(auth.uid()));
create policy "staff resolve issues" on public.extraction_issues for update to authenticated using (public.is_staff(auth.uid()));