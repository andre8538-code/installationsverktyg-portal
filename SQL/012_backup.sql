-- ============================================================
-- Migration 012 — underlag för den krypterade nattliga backupen
-- Kör EFTER 011. Kan köras flera gånger.
--
-- Funktionerna nedan får bara anropas av edge-funktionen "backup" (service_role).
-- Undantag: backup_alder() är öppen och svarar bara med ett antal timmar.
-- ============================================================

create table if not exists public.backup_log (
  id     bigint generated always as identity primary key,
  klar   timestamptz not null default now(),
  filer  int not null
);
alter table public.backup_log enable row level security;
revoke all on public.backup_log from anon, authenticated;

-- Hela databasens innehåll i ett svar, alltså från samma ögonblick
create or replace function public.backup_dump()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t record;
  r jsonb;
  ut jsonb := '{}'::jsonb;
begin
  for t in select n.nspname s, c.relname n from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
           where c.relkind = 'r' and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
           order by 1, 2 loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from %I.%I x', t.s, t.n) into r;
    ut := ut || jsonb_build_object(t.s || '.' || t.n, r);
  end loop;
  return ut;
end; $$;

-- Filerna. id ändras om innehållet ändras, så samma fil hämtas bara en gång.
create or replace function public.backup_filer(p_id text default null)
returns table (id text, bucket text, namn text, storlek bigint, etag text, typ text)
language sql stable security definer set search_path = '' as $$
  select * from (
    select encode(sha256(convert_to(o.bucket_id || '|' || o.name || '|' || coalesce(o.metadata ->> 'eTag', ''), 'UTF8')), 'hex') id,
           o.bucket_id, o.name, (o.metadata ->> 'size')::bigint, o.metadata ->> 'eTag', o.metadata ->> 'mimetype'
    from storage.objects o where o.metadata is not null) f
  where p_id is null or f.id = p_id;
$$;

create or replace function public.backup_klar(p_filer int)
returns void language sql security definer set search_path = '' as $$
  insert into public.backup_log (filer) values (p_filer);
  delete from public.backup_log where klar < now() - interval '1 year';
$$;

-- Timmar sedan senaste lyckade backup. null = ingen har körts än.
create or replace function public.backup_alder()
returns int language sql stable security definer set search_path = '' as $$
  select floor(extract(epoch from now() - max(klar)) / 3600)::int from public.backup_log;
$$;

revoke execute on function public.backup_dump(), public.backup_filer(text), public.backup_klar(int), public.backup_alder() from public, anon, authenticated;
grant execute on function public.backup_alder() to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.backup_dump(), public.backup_filer(text), public.backup_klar(int) to service_role;
  end if;
end $$;
