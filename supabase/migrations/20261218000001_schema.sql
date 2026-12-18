-- Abbild der in Supabase angewendeten Migrationen (Schema, RLS, Zeitplan).
-- Benutzer werden NICHT hier angelegt (keine Passwörter im Repo).
-- Stammdaten (Materialien, Reihen) siehe 20261218000002_seed.sql.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.settings (key text primary key, value text not null);

create table public.app_users (user_id uuid primary key references auth.users(id) on delete cascade, created_at timestamptz default now());
alter table public.app_users enable row level security;
create policy "self read" on public.app_users for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_app_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_users where user_id = (select auth.uid()));
$$;
revoke execute on function public.is_app_user() from public, anon;
grant execute on function public.is_app_user() to authenticated;

create table public.materials (id text primary key, name text not null, sort int not null default 0, color text, news_query text, data_note text);
create table public.series (
  id text primary key, material_id text references public.materials(id) on delete cascade,
  name text not null, unit text not null, currency text, frequency text not null,
  kind text not null check (kind in ('auto','manual')), is_proxy boolean not null default false,
  source text not null, source_url text, note text, sort int not null default 0, source_key text);
create table public.observations (
  series_id text not null references public.series(id) on delete cascade, obs_date date not null, value numeric not null,
  comment text, created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  primary key (series_id, obs_date));
create table public.news (
  id bigint generated always as identity primary key, material_id text not null references public.materials(id) on delete cascade,
  title text not null, url text not null, source text, published_at timestamptz, provider text,
  fetched_at timestamptz not null default now(), unique (material_id, url));
create index on public.news (material_id, published_at desc);
create table public.ingest_log (id bigint generated always as identity primary key, run_at timestamptz not null default now(),
  job text not null, ok boolean not null, rows int, message text);

alter table public.materials enable row level security;
alter table public.series enable row level security;
alter table public.observations enable row level security;
alter table public.news enable row level security;
alter table public.ingest_log enable row level security;
create policy "read" on public.materials for select to authenticated using ((select public.is_app_user()));
create policy "read" on public.series for select to authenticated using ((select public.is_app_user()));
create policy "read" on public.observations for select to authenticated using ((select public.is_app_user()));
create policy "read" on public.news for select to authenticated using ((select public.is_app_user()));
create policy "read" on public.ingest_log for select to authenticated using ((select public.is_app_user()));
create policy "manual insert" on public.observations for insert to authenticated
  with check ((select public.is_app_user()) and exists (select 1 from public.series s where s.id = series_id and s.kind = 'manual'));
create policy "manual update" on public.observations for update to authenticated
  using ((select public.is_app_user()) and exists (select 1 from public.series s where s.id = series_id and s.kind = 'manual'))
  with check ((select public.is_app_user()) and exists (select 1 from public.series s where s.id = series_id and s.kind = 'manual'));
create policy "manual delete" on public.observations for delete to authenticated
  using ((select public.is_app_user()) and exists (select 1 from public.series s where s.id = series_id and s.kind = 'manual'));
revoke all on all tables in schema public from anon;

-- Secret für die Edge Function (Wert wird zufällig erzeugt, nie im Code)
select vault.create_secret(encode(extensions.gen_random_bytes(24),'hex'), 'ingest_secret', 'Shared secret for ingest edge function');
create or replace function public.check_ingest_secret(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'ingest_secret' and decrypted_secret = s);
$$;
revoke execute on function public.check_ingest_secret(text) from public, anon, authenticated;
grant execute on function public.check_ingest_secret(text) to service_role;

create or replace function private.run_ingest(jobs text default 'fx,fred,news') returns bigint
language plpgsql security definer set search_path = '' as $$
declare rid bigint;
begin
  select net.http_post(
    url := 'https://licjjxujnnqkqaliggye.supabase.co/functions/v1/ingest?jobs=' || jobs,
    headers := jsonb_build_object('Content-Type','application/json',
      'x-ingest-secret', (select decrypted_secret from vault.decrypted_secrets where name='ingest_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000) into rid;
  return rid;
end $$;
revoke execute on function private.run_ingest(text) from public, anon, authenticated;
select cron.schedule('ingest-daily', '15 5 * * *', $$select private.run_ingest('fx,fred,news')$$);
