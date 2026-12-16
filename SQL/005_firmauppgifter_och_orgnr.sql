-- Migration 005 — firmauppgifter, kontaktuppgifter per användare och skydd
-- av organisationsnumret (för en enskild firma är det ägarens personnummer).
-- Kör hela filen i Supabase SQL Editor (New query → Run). Går att köra om.

-- ---------- 1. Firmans uppgifter ------------------------------------------
-- Adress, telefon, e-post och fakturaadress sparas samlat i details (jsonb)
-- så att fler fält kan läggas till utan nya migrationer.
alter table public.organizations
  add column if not exists details jsonb not null default '{}'::jsonb;

-- ---------- 2. Kontaktuppgifter per användare -----------------------------
alter table public.profiles
  add column if not exists phone text,
  add column if not exists email text;

-- ---------- 3. Organisationsnumret syns bara för ägaren -------------------
-- Kollegor får läsa allt i organizations utom org_number.
revoke select on public.organizations from anon, authenticated;
grant select (id, name, invite_code, created_at, details) on public.organizations to authenticated;

-- Ägaren (och global admin) hämtar numret via den här funktionen.
create or replace function public.my_org_number()
returns text
language sql security definer stable set search_path to 'public'
as $$
  select o.org_number
  from public.organizations o
  join public.profiles p on p.org_id = o.id
  where p.id = auth.uid()
    and (p.role = 'owner' or p.is_global_admin)
  limit 1;
$$;
revoke execute on function public.my_org_number() from public, anon;
grant execute on function public.my_org_number() to authenticated;

-- ---------- 4. Gå med i firma med enbart inbjudningskoden -----------------
-- Kollegor behöver inte längre känna till organisationsnumret.
create or replace function public.join_organization_by_code(p_invite_code text, p_full_name text)
returns table(org_id uuid)
language plpgsql security definer set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_org_id uuid;
  v_hits int;
  v_count int;
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'Kontot är redan kopplat till en firma.';
  end if;
  if length(coalesce(trim(p_invite_code), '')) < 8 then
    raise exception 'Fel inbjudningskod.';
  end if;

  select count(*), min(o.id::text)::uuid into v_hits, v_org_id
  from public.organizations o
  where o.invite_code = lower(trim(p_invite_code));

  if v_hits <> 1 then
    raise exception 'Fel inbjudningskod.';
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
revoke execute on function public.join_organization_by_code(text, text) from public, anon;
grant execute on function public.join_organization_by_code(text, text) to authenticated;

-- Nya koder blir 12 tecken (svårare att gissa nu när bara koden behövs).
alter table public.organizations
  alter column invite_code set default substring(md5(random()::text || clock_timestamp()::text), 1, 12);
