-- Funktion för GitHub Actions keep-alive (.github/workflows/supabase-keepalive.yml).
-- Returnerar bara 1 och rör ingen data. anon har medvetet ingen läsrätt på tabellerna,
-- så pingen går via den här funktionen istället.
create or replace function public.keepalive()
returns int language sql stable set search_path = '' as $$ select 1 $$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

comment on function public.keepalive() is 'Används av GitHub Actions keep-alive. Rör ingen data.';
