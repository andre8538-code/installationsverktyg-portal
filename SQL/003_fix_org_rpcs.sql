-- Migration 003 — rättar "column reference ... is ambiguous" i
-- create_organization / join_organization (OUT-kolumnerna org_id och
-- invite_code krockade med tabellkolumner med samma namn).
-- Redan körd i Supabase 2026-12-10. Ligger här för att repot ska stämma.

CREATE OR REPLACE FUNCTION public.create_organization(p_name text, p_org_number text, p_full_name text)
 RETURNS TABLE(org_id uuid, invite_code text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_org_id uuid;
  v_code text;
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'Kontot är redan kopplat till en firma.';
  end if;

  insert into public.organizations as o (name, org_number)
  values (p_name, p_org_number)
  returning o.id, o.invite_code into v_org_id, v_code;

  insert into public.profiles (id, org_id, full_name, role, is_global_admin)
  values (auth.uid(), v_org_id, p_full_name, 'owner', false);

  return query select v_org_id, v_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.join_organization(p_org_number text, p_invite_code text, p_full_name text)
 RETURNS TABLE(org_id uuid)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_org_id uuid;
  v_count int;
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'Kontot är redan kopplat till en firma.';
  end if;

  select o.id into v_org_id from public.organizations o
  where o.org_number = p_org_number and o.invite_code = p_invite_code;

  if v_org_id is null then
    raise exception 'Fel organisationsnummer eller inbjudningskod.';
  end if;

  select count(*) into v_count from public.profiles p where p.org_id = v_org_id;
  if v_count >= 6 then
    raise exception 'Firman har redan max antal användare (6 st).';
  end if;

  insert into public.profiles (id, org_id, full_name, role, is_global_admin)
  values (auth.uid(), v_org_id, p_full_name, 'member', false);

  return query select v_org_id;
end;
$function$;
