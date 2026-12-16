-- Migration 007 — adminvy: översikt över alla firmor, avstängning av firma
-- och borttagning av användare. Bara konton med is_global_admin kommer åt
-- funktionerna. Ett adminkonto har ingen firma (org_id är tomt).

-- ---------- Avstängd firma ------------------------------------------------
alter table public.organizations
  add column if not exists disabled boolean not null default false;
grant select (disabled) on public.organizations to authenticated;

-- En avstängd firmas användare kommer inte åt något: my_org_id() blir tomt.
create or replace function public.my_org_id()
returns uuid
language sql security definer stable set search_path = public
as $$
  select p.org_id from public.profiles p
  join public.organizations o on o.id = p.org_id
  where p.id = auth.uid() and not o.disabled;
$$;

-- Talar om för appen om användarens firma är avstängd
create or replace function public.my_org_disabled()
returns boolean
language sql security definer stable set search_path = public
as $$
  select coalesce((select o.disabled from public.profiles p
    join public.organizations o on o.id = p.org_id where p.id = auth.uid()), false);
$$;
revoke execute on function public.my_org_disabled() from public, anon;
grant execute on function public.my_org_disabled() to authenticated;

-- ---------- Översikt över firmor ------------------------------------------
create or replace function public.admin_orgs()
returns table(id uuid, name text, org_number text, disabled boolean, created_at timestamptz,
              users int, certs int, certs_klar int, last_activity timestamptz, owner_name text)
language plpgsql security definer stable set search_path = public
as $function$
begin
  if not public.is_global_admin() then raise exception 'Endast admin.'; end if;
  return query
  select o.id, o.name, o.org_number, o.disabled, o.created_at,
         (select count(*)::int from public.profiles p where p.org_id = o.id),
         (select count(*)::int from public.certificates c where c.org_id = o.id),
         (select count(*)::int from public.certificates c where c.org_id = o.id and c.status = 'klar'),
         (select max(c.updated_at) from public.certificates c where c.org_id = o.id),
         (select p.full_name from public.profiles p where p.org_id = o.id and p.role = 'owner' order by p.created_at limit 1)
  from public.organizations o
  order by o.name;
end;
$function$;
revoke execute on function public.admin_orgs() from public, anon;
grant execute on function public.admin_orgs() to authenticated;

-- ---------- Stäng av / aktivera firma -------------------------------------
create or replace function public.admin_set_org_disabled(p_org_id uuid, p_disabled boolean)
returns void
language plpgsql security definer set search_path = public
as $function$
begin
  if not public.is_global_admin() then raise exception 'Endast admin.'; end if;
  update public.organizations set disabled = p_disabled where id = p_org_id;
end;
$function$;
revoke execute on function public.admin_set_org_disabled(uuid, boolean) from public, anon;
grant execute on function public.admin_set_org_disabled(uuid, boolean) to authenticated;

-- ---------- Ta bort användare ur firma ------------------------------------
-- Tar bort kopplingen till firman (profilen). Intygen ligger kvar i firman.
-- Inloggningskontot finns kvar men ser ingenting förrän det går med i en firma igen.
create or replace function public.admin_remove_user(p_user_id uuid)
returns void
language plpgsql security definer set search_path = public
as $function$
begin
  if not public.is_global_admin() then raise exception 'Endast admin.'; end if;
  if exists (select 1 from public.profiles where id = p_user_id and is_global_admin) then
    raise exception 'Ett adminkonto kan inte tas bort här.';
  end if;
  update public.certificates set created_by = null where created_by = p_user_id;
  update public.certificate_photos set uploaded_by = null where uploaded_by = p_user_id;
  delete from public.profiles where id = p_user_id;
end;
$function$;
revoke execute on function public.admin_remove_user(uuid) from public, anon;
grant execute on function public.admin_remove_user(uuid) to authenticated;

-- ---------- Skapa adminkontot ---------------------------------------------
-- 1. Registrera ett nytt konto i appen med adminadressen (t.ex. admin@avloppinorr.se)
--    och bekräfta e-posten. Skapa INGEN firma.
-- 2. Kör sedan (byt adress):
-- insert into public.profiles (id, org_id, full_name, role, is_global_admin)
-- select id, null, 'Admin', 'member', true from auth.users where email = 'admin@avloppinorr.se'
-- on conflict (id) do update set org_id = null, is_global_admin = true;
