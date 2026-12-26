-- ============================================================
-- Migration 010 — låsning av klara intyg
-- Kör EFTER 009. Kan köras flera gånger.
--
-- Ett låst intyg och dess foton kan inte ändras via appen. Databasen sätter
-- tiden och räknar ut en kontrollsumma över innehåll, underskrift och foton.
-- Rättelser görs som en ny version. Firmans ägare kan fortfarande ta bort
-- hela intyget (PUB-avtalet), men då loggas borttagningen.
-- Inga befintliga intyg låses av migrationen.
--
-- OBS: den som administrerar databasen kan alltid stänga av skyddet.
-- ============================================================

alter table public.certificates add column if not exists locked_at timestamptz;
alter table public.certificates add column if not exists locked_by_name text;
alter table public.certificates add column if not exists content_hash text;
alter table public.certificates add column if not exists version int not null default 1;
alter table public.certificates add column if not exists replaces_id uuid references public.certificates(id) on delete set null;
-- Högst en rättelse per version
create unique index if not exists idx_certificates_replaces on public.certificates(replaces_id);

create table if not exists public.certificate_deletions (
  id              uuid primary key default gen_random_uuid(),
  certificate_id  uuid not null,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  version         int not null,
  locked_at       timestamptz not null,
  content_hash    text not null,
  deleted_by      uuid,
  deleted_at      timestamptz not null default now()
);
alter table public.certificate_deletions enable row level security;
revoke all on public.certificate_deletions from anon, authenticated;
grant select on public.certificate_deletions to authenticated;
drop policy if exists "deletions_select" on public.certificate_deletions;
create policy "deletions_select" on public.certificate_deletions
  for select using (public.is_global_admin() or org_id = public.my_org_id());

-- TRUNCATE kringgår radnivåskydd och triggrar
revoke truncate, trigger on public.certificates, public.certificate_photos from anon, authenticated;

-- ---------- Skydd på intygen (körs med anroparens roll) ----------
create or replace function public.guard_certificate_lock()
returns trigger language plpgsql set search_path = public as $$
declare
  v_app boolean := current_user in ('anon', 'authenticated');
begin
  if tg_op = 'INSERT' then
    if v_app then
      new.locked_at := null; new.locked_by_name := null; new.content_hash := null;
      new.version := 1; new.replaces_id := null;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- Djup > 1 = följd av att hela firman tas bort
    if old.locked_at is not null and v_app and pg_trigger_depth() = 1 then
      raise exception 'Intyget är låst och kan inte tas bort så här.' using errcode = 'IL001';
    end if;
    return old;
  end if;

  if v_app and (new.locked_at, new.locked_by_name, new.content_hash, new.version, new.replaces_id)
       is distinct from (old.locked_at, old.locked_by_name, old.content_hash, old.version, old.replaces_id) then
    raise exception 'Låsuppgifterna kan inte ändras.' using errcode = 'IL002';
  end if;

  if old.locked_at is not null then
    -- Tillåtet: att kopplingen till en borttagen användare eller äldre version nollas
    if (to_jsonb(new) - 'created_by' - 'updated_at' - 'replaces_id') = (to_jsonb(old) - 'created_by' - 'updated_at' - 'replaces_id')
       and (new.created_by is null or new.created_by = old.created_by)
       and (new.replaces_id is null or new.replaces_id = old.replaces_id) then
      return new;
    end if;
    raise exception 'Intyget är låst och kan inte ändras. Skapa en rättelse i stället.' using errcode = 'IL001';
  end if;
  return new;
end; $$;

drop trigger if exists trg_certificates_lock on public.certificates;
create trigger trg_certificates_lock
  before insert or update or delete on public.certificates
  for each row execute function public.guard_certificate_lock();

-- ---------- Skydd på fotona ----------
create or replace function public.guard_photo_lock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_last boolean;
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if; -- följd av att intyget tas bort
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'uploaded_by') = (to_jsonb(old) - 'uploaded_by') and new.uploaded_by is null then
    return new; -- borttagen användare
  end if;
  v_ids := case tg_op when 'INSERT' then array[new.certificate_id] when 'DELETE' then array[old.certificate_id]
           else array[old.certificate_id, new.certificate_id] end;
  -- for share: väntar in en pågående låsning, så att inget foto smiter med efteråt
  for v_last in select c.locked_at is not null from public.certificates c where c.id = any(v_ids) for share loop
    if v_last then
      raise exception 'Intyget är låst. Foton kan inte läggas till eller tas bort.' using errcode = 'IL001';
    end if;
  end loop;
  return coalesce(new, old);
end; $$;

drop trigger if exists trg_photos_lock on public.certificate_photos;
create trigger trg_photos_lock
  before insert or update or delete on public.certificate_photos
  for each row execute function public.guard_photo_lock();

-- ---------- Filerna i lagringen ----------
create or replace function public.file_is_locked(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.certificate_photos p join public.certificates c on c.id = p.certificate_id
                 where p.storage_path = p_name and c.locked_at is not null)
      or exists (select 1 from public.certificates c
                 where c.locked_at is not null and c.form_data ->> 'beslut_path' = p_name);
$$;

drop policy if exists "cert_photos_delete" on storage.objects;
create policy "cert_photos_delete" on storage.objects
  for delete using (
    bucket_id = 'certificate-photos'
    and (public.is_global_admin() or (storage.foldername(name))[1] = public.my_org_id()::text)
    and not public.file_is_locked(name)
  );

-- ---------- Kontrollsumma ----------
create or replace function public.certificate_hash(c public.certificates)
returns text language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'id', c.id, 'org_id', c.org_id, 'version', c.version,
    'locked_at', extract(epoch from c.locked_at), 'locked_by', c.locked_by_name,
    'form', c.form_data, 'signature', c.signature_data,
    'photos', coalesce((select jsonb_agg(jsonb_build_array(p.category_key, p.storage_path, o.metadata ->> 'eTag', o.metadata ->> 'size') order by p.storage_path, p.id)
                        from public.certificate_photos p
                        left join storage.objects o on o.bucket_id = 'certificate-photos' and o.name = p.storage_path
                        where p.certificate_id = c.id), '[]'::jsonb)
  )::text, 'UTF8')), 'hex');
$$;

-- ---------- Funktioner som appen anropar ----------
create or replace function public.lock_certificate(p_id uuid)
returns public.certificates language plpgsql security definer set search_path = public as $$
declare
  c public.certificates;
begin
  select * into c from public.certificates where id = p_id for update;
  if c.id is null or not (public.is_global_admin() or c.org_id is not distinct from public.my_org_id()) then
    raise exception 'Intyget finns inte.' using errcode = 'IL003';
  end if;
  if c.locked_at is not null then return c; end if;
  if c.status <> 'klar' then raise exception 'Intyget är inte markerat som klart.' using errcode = 'IL003'; end if;
  if coalesce(c.signature_data, '') = '' then raise exception 'Underskriften saknas.' using errcode = 'IL003'; end if;
  if exists (select 1 from public.certificate_photos p where p.certificate_id = p_id and not exists
             (select 1 from storage.objects o where o.bucket_id = 'certificate-photos' and o.name = p.storage_path)) then
    raise exception 'Ett foto saknas i lagringen. Ta bort det och lägg till det igen.' using errcode = 'IL003';
  end if;
  c.locked_at := clock_timestamp();
  c.locked_by_name := (select full_name from public.profiles where id = auth.uid());
  update public.certificates set locked_at = c.locked_at, locked_by_name = c.locked_by_name,
    content_hash = public.certificate_hash(c) where id = p_id returning * into c;
  return c;
end; $$;

create or replace function public.verify_certificate(p_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare c public.certificates;
begin
  select * into c from public.certificates where id = p_id;
  if c.id is null or not (public.is_global_admin() or c.org_id is not distinct from public.my_org_id()) then
    raise exception 'Intyget finns inte.' using errcode = 'IL003';
  end if;
  return c.locked_at is not null and c.content_hash is not distinct from public.certificate_hash(c);
end; $$;

create or replace function public.create_revision(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.certificates;
  v_new uuid;
begin
  select * into c from public.certificates where id = p_id for update;
  if c.id is null or not (public.is_global_admin() or c.org_id is not distinct from public.my_org_id()) then
    raise exception 'Intyget finns inte.' using errcode = 'IL003';
  end if;
  if c.locked_at is null then raise exception 'Intyget är inte låst, så det går att ändra direkt.' using errcode = 'IL003'; end if;
  select id into v_new from public.certificates where replaces_id = p_id;
  if v_new is not null then return v_new; end if; -- rättelsen finns redan
  -- Underskriften följer inte med: den nya versionen måste skrivas under på nytt
  insert into public.certificates (org_id, created_by, status, fastighetsbeteckning, kommun, installationsadress,
    anlaggningsdatum, form_data, gps_lat, gps_lng, gps_accuracy_m, client_id, version, replaces_id)
  values (c.org_id, (select id from public.profiles where id = auth.uid()), 'utkast', c.fastighetsbeteckning, c.kommun, c.installationsadress,
    c.anlaggningsdatum, c.form_data || '{"datum_underskrift": ""}'::jsonb, c.gps_lat, c.gps_lng, c.gps_accuracy_m, gen_random_uuid(), c.version + 1, c.id)
  returning id into v_new;
  insert into public.certificate_photos (certificate_id, org_id, category_key, storage_path, uploaded_by, client_id)
  select v_new, org_id, category_key, storage_path, uploaded_by, gen_random_uuid()
  from public.certificate_photos where certificate_id = p_id;
  return v_new;
end; $$;

-- Tar bort ett låst intyg. Bara firmans ägare (eller admin). Returnerar filer som ingen annan version använder.
create or replace function public.delete_locked_certificate(p_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  c public.certificates;
  v_files text[];
begin
  select * into c from public.certificates where id = p_id for update;
  if c.id is null or c.locked_at is null or not (public.is_global_admin() or (c.org_id is not distinct from public.my_org_id()
     and exists (select 1 from public.profiles where id = auth.uid() and role = 'owner'))) then
    raise exception 'Bara firmans ägare kan ta bort ett låst intyg.' using errcode = 'IL003';
  end if;
  select array_agg(distinct f) into v_files from (
    select storage_path f from public.certificate_photos where certificate_id = p_id
    union select nullif(c.form_data ->> 'beslut_path', '')) x where f is not null;
  insert into public.certificate_deletions (certificate_id, org_id, version, locked_at, content_hash, deleted_by)
  values (c.id, c.org_id, c.version, c.locked_at, c.content_hash, auth.uid());
  delete from public.certificates where id = p_id;
  return coalesce((select array_agg(f) from unnest(v_files) f
    where not exists (select 1 from public.certificate_photos where storage_path = f)
      and not exists (select 1 from public.certificates where form_data ->> 'beslut_path' = f)), '{}');
end; $$;

revoke execute on function public.certificate_hash(public.certificates), public.lock_certificate(uuid), public.verify_certificate(uuid),
  public.create_revision(uuid), public.delete_locked_certificate(uuid), public.file_is_locked(text) from public, anon, authenticated;
grant execute on function public.lock_certificate(uuid), public.verify_certificate(uuid),
  public.create_revision(uuid), public.delete_locked_certificate(uuid), public.file_is_locked(text) to authenticated;
