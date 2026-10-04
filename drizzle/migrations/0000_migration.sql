create type public.app_role as enum ('admin','reviewer');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  role app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
create or replace function public.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id)
$$;

create policy "own roles or admin" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));

-- first signed-in user becomes admin
create or replace function public.claim_first_admin()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.user_roles where role='admin') then
    return public.has_role(auth.uid(),'admin');
  end if;
  insert into public.user_roles(user_id, role) values (auth.uid(),'admin') on conflict do nothing;
  return true;
end $$;
grant execute on function public.claim_first_admin() to authenticated;

create table public.profiles (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "self insert" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "self update" on public.profiles for update to authenticated using (id = auth.uid());
create policy "self or admin read" on public.profiles for select to authenticated using (id = auth.uid() or public.has_role(auth.uid(),'admin'));

create table public.app_settings (
  id int primary key default 1 check (id = 1),
  gmail_label text not null default 'ECOMMERCE_ORDER_DATA',
  report_recipients text not null default '',
  risk_rules jsonb not null default '{}'::jsonb,
  gmail_last_check_at timestamptz,
  gmail_last_pdf_at timestamptz,
  gmail_last_success_at timestamptz,
  gmail_last_error text,
  gmail_last_error_at timestamptz,
  last_analysis_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.app_settings(id) values (1);
grant select, update on public.app_settings to authenticated;
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;
create policy "staff read settings" on public.app_settings for select to authenticated using (public.is_staff(auth.uid()));
create policy "admin update settings" on public.app_settings for update to authenticated using (public.has_role(auth.uid(),'admin'));

create table public.analysis_runs (
  id uuid primary key default gen_random_uuid(),
  trigger text not null,
  status text not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  files_found int not null default 0,
  files_processed int not null default 0,
  files_failed int not null default 0,
  files_duplicate int not null default 0,
  orders_new int not null default 0,
  red_count int not null default 0,
  yellow_count int not null default 0,
  green_count int not null default 0,
  error text
);
grant select on public.analysis_runs to authenticated;
grant all on public.analysis_runs to service_role;
alter table public.analysis_runs enable row level security;
create policy "staff read runs" on public.analysis_runs for select to authenticated using (public.is_staff(auth.uid()));

create table public.source_files (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  status text not null default 'NEW',
  gmail_message_id text,
  attachment_id text,
  file_hash text not null,
  filename text,
  email_from text,
  email_subject text,
  email_date timestamptz,
  page_count int,
  orders_found int not null default 0,
  error text,
  run_id uuid,
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index on public.source_files(file_hash);
create unique index source_files_gmail_uniq on public.source_files(gmail_message_id, attachment_id) where gmail_message_id is not null;
grant select on public.source_files to authenticated;
grant all on public.source_files to service_role;
alter table public.source_files enable row level security;
create policy "staff read files" on public.source_files for select to authenticated using (public.is_staff(auth.uid()));

create table public.clusters (
  id uuid primary key default gen_random_uuid(),
  cluster_key text not null unique,
  order_count int not null default 0,
  max_score int not null default 0,
  risk_level text not null default 'GREEN',
  summary text,
  updated_at timestamptz not null default now()
);
grant select on public.clusters to authenticated;
grant all on public.clusters to service_role;
alter table public.clusters enable row level security;
create policy "staff read clusters" on public.clusters for select to authenticated using (public.is_staff(auth.uid()));

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  marketplace text not null default 'Flipkart',
  invoice_number text,
  order_date timestamptz,
  invoice_date timestamptz,
  awb text,
  courier text,
  route_code text,
  payment text not null default 'UNKNOWN',
  customer_name text,
  name_norm text,
  address_raw text,
  address_norm text,
  address_key text,
  city text,
  state text,
  pincode text,
  sku text,
  product text,
  quantity int not null default 1,
  amount numeric,
  seen_count int not null default 1,
  source_file_id uuid,
  risk_score int not null default 0,
  risk_level text not null default 'GREEN',
  risk_reasons jsonb not null default '[]'::jsonb,
  cluster_id uuid,
  review_status text not null default 'PENDING',
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.orders(address_key);
create index on public.orders(name_norm, pincode);
create index on public.orders(risk_level);
create index on public.orders(created_at desc);
grant select, update on public.orders to authenticated;
grant all on public.orders to service_role;
alter table public.orders enable row level security;
create policy "staff read orders" on public.orders for select to authenticated using (public.is_staff(auth.uid()));
create policy "staff review orders" on public.orders for update to authenticated using (public.is_staff(auth.uid()));

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  user_email text,
  action text not null,
  entity text,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert on public.audit_logs to authenticated;
grant all on public.audit_logs to service_role;
alter table public.audit_logs enable row level security;
create policy "admin read audit" on public.audit_logs for select to authenticated using (public.has_role(auth.uid(),'admin'));
create policy "staff write audit" on public.audit_logs for insert to authenticated with check (public.is_staff(auth.uid()) and user_id = auth.uid());

create table public.job_locks (
  name text primary key,
  locked_until timestamptz not null
);
grant all on public.job_locks to service_role;
alter table public.job_locks enable row level security;