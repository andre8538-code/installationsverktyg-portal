-- Migration 006 — ägaren kan ändra firmanamn och organisationsnummer.
-- Org.nr får inte läsas direkt av klienten (se 005), så ändringen går via en funktion.
-- Redan körd i Supabase 2026-12-16. Ligger här för att repot ska stämma.

create or replace function public.update_org_identity(p_name text, p_org_number text)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_org_id uuid;
begin
  select p.org_id into v_org_id from public.profiles p
  where p.id = auth.uid() and (p.role = 'owner' or p.is_global_admin);
  if v_org_id is null then
    raise exception 'Bara firmans ägare kan ändra namn och organisationsnummer.';
  end if;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_org_number), '') = '' then
    raise exception 'Firmanamn och organisationsnummer måste fyllas i.';
  end if;
  begin
    update public.organizations
    set name = trim(p_name), org_number = trim(p_org_number)
    where id = v_org_id;
  exception when unique_violation then
    raise exception 'Organisationsnumret finns redan registrerat för en annan firma.';
  end;
end;
$function$;
revoke execute on function public.update_org_identity(text, text) from public, anon;
grant execute on function public.update_org_identity(text, text) to authenticated;
