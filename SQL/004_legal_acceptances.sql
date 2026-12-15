-- ============================================================
-- Migration 004 — godkännande av användarvillkor och PUB-avtal
-- Den som skapar en firma måste godkänna Användarvillkoren och
-- Personuppgiftsbiträdesavtalet. Godkännandet loggas med version,
-- tidsstämpel, IP och webbläsare som bevis.
-- Körd i Supabase 2026-12-15.
-- ============================================================

create table if not exists public.legal_acceptances (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  terms_version  text not null,
  dpa_version    text not null,
  accepted_at    timestamptz not null default now(),
  ip_address     text,
  user_agent     text
);

create index if not exists idx_legal_acceptances_org on public.legal_acceptances(org_id);

alter table public.legal_acceptances enable row level security;

-- Firmans användare och global admin kan läsa firmans godkännanden.
-- Inga insert/update/delete från klienten — loggen skrivs bara av RPC:n.
drop policy if exists "legal_select" on public.legal_acceptances;
create policy "legal_select" on public.legal_acceptances
  for select using (public.is_global_admin() or org_id = public.my_org_id());

-- Den gamla varianten utan godkännande tas bort så att det inte
-- går att skapa en firma utan att villkoren loggas.
drop function if exists public.create_organization(text, text, text);

create or replace function public.create_organization(
  p_name text, p_org_number text, p_full_name text,
  p_terms_version text, p_dpa_version text, p_user_agent text default null
)
returns table(org_id uuid, invite_code text)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_org_id uuid;
  v_code text;
  v_ip text;
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'Kontot är redan kopplat till en firma.';
  end if;

  if coalesce(p_terms_version, '') = '' or coalesce(p_dpa_version, '') = '' then
    raise exception 'Användarvillkoren och PUB-avtalet måste godkännas.';
  end if;

  begin
    v_ip := split_part(
      coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''),
      ',', 1);
  exception when others then
    v_ip := null;
  end;

  insert into public.organizations as o (name, org_number)
  values (p_name, p_org_number)
  returning o.id, o.invite_code into v_org_id, v_code;

  insert into public.profiles (id, org_id, full_name, role, is_global_admin)
  values (auth.uid(), v_org_id, p_full_name, 'owner', false);

  insert into public.legal_acceptances (org_id, user_id, terms_version, dpa_version, ip_address, user_agent)
  values (v_org_id, auth.uid(), p_terms_version, p_dpa_version, nullif(trim(v_ip), ''), left(p_user_agent, 300));

  return query select v_org_id, v_code;
end;
$function$;

revoke execute on function public.create_organization(text, text, text, text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text, text, text, text) to authenticated;
