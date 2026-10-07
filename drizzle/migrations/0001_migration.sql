create extension if not exists pg_cron;
create extension if not exists pg_net;
create table public.cron_config (
  name text primary key,
  token text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
grant all on public.cron_config to service_role;
alter table public.cron_config enable row level security;
insert into public.cron_config(name) values ('daily-analysis');