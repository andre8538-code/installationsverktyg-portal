-- ============================================================
-- Migration 011 — PDF:en sparas tillsammans med det låsta intyget
-- Kör EFTER 010. Kan köras flera gånger. (Kör inte 010 igen efter 011.)
--
-- PDF:en byggs i användarens enhet, laddas upp en gång och kan sedan varken
-- bytas eller tas bort via appen. Den försvinner bara om hela intyget tas bort.
-- ============================================================

alter table public.certificates add column if not exists pdf_path text;
alter table public.certificates add column if not exists pdf_etag text;

create or replace function public.guard_certificate_lock()
returns trigger language plpgsql set search_path = public as $$
declare
  v_app boolean := current_user in ('anon', 'authenticated');
begin
  if tg_op = 'INSERT' then
    if v_app then
      new.locked_at := null; new.locked_by_name := null; new.content_hash := null;
      new.version := 1; new.replaces_id := null;
      new.pdf_path := null; new.pdf_etag := null;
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

  if v_app and (new.locked_at, new.locked_by_name, new.content_hash, new.version, new.replaces_id, new.pdf_path, new.pdf_etag)
       is distinct from (old.locked_at, old.locked_by_name, old.content_hash, old.version, old.replaces_id, old.pdf_path, old.pdf_etag) then
    raise exception 'Låsuppgifterna kan inte ändras.' using errcode = 'IL002';
  end if;

  if old.locked_at is not null then
    -- PDF:en läggs till en gång, efter låsningen, via save_certificate_pdf()
    if old.pdf_path is null and new.pdf_path is not null
       and (to_jsonb(new) - 'updated_at' - 'pdf_path' - 'pdf_etag') = (to_jsonb(old) - 'updated_at' - 'pdf_path' - 'pdf_etag') then
      return new;
    end if;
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

create or replace function public.file_is_locked(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.certificate_photos p join public.certificates c on c.id = p.certificate_id
                 where p.storage_path = p_name and c.locked_at is not null)
      or exists (select 1 from public.certificates c
                 where c.locked_at is not null and p_name in (c.form_data ->> 'beslut_path', c.pdf_path));
$$;

create or replace function public.verify_certificate(p_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare c public.certificates;
begin
  select * into c from public.certificates where id = p_id;
  if c.id is null or not (public.is_global_admin() or c.org_id is not distinct from public.my_org_id()) then
    raise exception 'Intyget finns inte.' using errcode = 'IL003';
  end if;
  return c.locked_at is not null and c.content_hash is not distinct from public.certificate_hash(c)
    and (c.pdf_path is null or exists (select 1 from storage.objects o
         where o.bucket_id = 'certificate-photos' and o.name = c.pdf_path and o.metadata ->> 'eTag' is not distinct from c.pdf_etag));
end; $$;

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
    union select nullif(c.form_data ->> 'beslut_path', '')
    union select c.pdf_path) x where f is not null;
  insert into public.certificate_deletions (certificate_id, org_id, version, locked_at, content_hash, deleted_by)
  values (c.id, c.org_id, c.version, c.locked_at, c.content_hash, auth.uid());
  delete from public.certificates where id = p_id;
  return coalesce((select array_agg(f) from unnest(v_files) f
    where not exists (select 1 from public.certificate_photos where storage_path = f)
      and not exists (select 1 from public.certificates where form_data ->> 'beslut_path' = f)), '{}');
end; $$;

-- Kopplar en uppladdad PDF till ett låst intyg. Finns det redan en gäller den första.
create or replace function public.save_certificate_pdf(p_id uuid, p_path text)
returns public.certificates language plpgsql security definer set search_path = public as $$
declare
  c public.certificates;
  v_etag text;
begin
  select * into c from public.certificates where id = p_id for update;
  if c.id is null or not (public.is_global_admin() or c.org_id is not distinct from public.my_org_id()) then
    raise exception 'Intyget finns inte.' using errcode = 'IL003';
  end if;
  if c.locked_at is null then raise exception 'Intyget är inte låst.' using errcode = 'IL003'; end if;
  if c.pdf_path is not null then return c; end if;
  if p_path !~ ('^' || c.org_id || '/' || c.id || '/intyg_[0-9]+\.pdf$') then
    raise exception 'Fel sökväg för PDF:en.' using errcode = 'IL003';
  end if;
  select o.metadata ->> 'eTag' into v_etag from storage.objects o where o.bucket_id = 'certificate-photos' and o.name = p_path;
  if v_etag is null then raise exception 'PDF:en är inte uppladdad.' using errcode = 'IL003'; end if;
  update public.certificates set pdf_path = p_path, pdf_etag = v_etag where id = p_id returning * into c;
  return c;
end; $$;

revoke execute on function public.save_certificate_pdf(uuid, text) from public, anon, authenticated;
grant execute on function public.save_certificate_pdf(uuid, text) to authenticated;
revoke execute on function public.guard_photo_lock(), public.guard_certificate_lock() from public, anon, authenticated;
