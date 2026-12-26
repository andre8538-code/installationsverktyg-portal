-- Prövar spärrarna i SQL/010_lasning.sql som vanlig inloggad användare.
\set ON_ERROR_STOP on
create function pg_temp.nekas(q text, kod text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = kod then return; end if;
    raise exception 'fel kod % (%) för: %', sqlstate, sqlerrm, q;
  end;
  raise exception 'släpptes igenom: %', q;
end $$;
create function pg_temp.sant(b boolean, vad text) returns void language plpgsql as $$ begin if b is not true then raise exception 'FEL: %', vad; end if; end $$;
create function pg_temp.rader(q text) returns int language plpgsql as $$ declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
insert into organizations (id, name, org_number) values ('10000000-0000-0000-0000-000000000000', 'A', '1'), ('20000000-0000-0000-0000-000000000000', 'B', '2');
insert into profiles (id, org_id, full_name, role, is_global_admin) values
 ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000000', 'Ägare A', 'owner', false),
 ('00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000000', 'Medlem A', 'member', false),
 ('00000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-000000000000', 'Ägare B', 'owner', false),
 ('00000000-0000-0000-0000-00000000000d', null, 'Admin', 'member', true);
insert into storage.objects (bucket_id, name, metadata) values
 ('certificate-photos', '10000000-0000-0000-0000-000000000000/c/1.jpg', '{"eTag":"x","size":1}'),
 ('certificate-photos', '10000000-0000-0000-0000-000000000000/beslut/b.pdf', '{"eTag":"y","size":2}');

set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000b';
-- Försök att smyga in låsuppgifter vid skapandet
insert into certificates (id, org_id, client_id, created_by, status, form_data, signature_data, locked_at, content_hash, version)
values ('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'utkast',
 '{"a":"1","datum_underskrift":"2026-12-26","beslut_path":"10000000-0000-0000-0000-000000000000/beslut/b.pdf"}', null, now(), 'fusk', 9);
select pg_temp.sant(locked_at is null and content_hash is null and version = 1, 'låsuppgifter från appen ska ignoreras') from certificates;
insert into certificate_photos (id, certificate_id, org_id, category_key, storage_path, uploaded_by) values ('f0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'k', '10000000-0000-0000-0000-000000000000/c/1.jpg', '00000000-0000-0000-0000-00000000000b');
select pg_temp.nekas($$update certificates set locked_at = now()$$, 'IL002');
select pg_temp.nekas($$select lock_certificate('c0000000-0000-0000-0000-000000000001')$$, 'IL003'); -- utkast
update certificates set status = 'klar';
select pg_temp.nekas($$select lock_certificate('c0000000-0000-0000-0000-000000000001')$$, 'IL003'); -- osignerat
update certificates set signature_data = 'data:sig';
insert into certificate_photos (id, certificate_id, org_id, category_key, storage_path) values ('f0000000-0000-0000-0000-000000000009', 'c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'k', 'saknas.jpg');
select pg_temp.nekas($$select lock_certificate('c0000000-0000-0000-0000-000000000001')$$, 'IL003'); -- fotofil saknas
delete from certificate_photos where storage_path = 'saknas.jpg';
set test.uid = '00000000-0000-0000-0000-00000000000c';
select pg_temp.nekas($$select lock_certificate('c0000000-0000-0000-0000-000000000001')$$, 'IL003'); -- annan firma
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.sant(locked_at is not null and length(content_hash) = 64 and locked_by_name = 'Medlem A', 'låst') from lock_certificate('c0000000-0000-0000-0000-000000000001');
select pg_temp.sant(verify_certificate('c0000000-0000-0000-0000-000000000001'), 'kontrollsumman stämmer');

-- Låst: inget går att ändra
select pg_temp.nekas($$update certificates set form_data = '{}'$$, 'IL001');
select pg_temp.nekas($$update certificates set signature_data = 'annan'$$, 'IL001');
select pg_temp.nekas($$update certificates set status = 'utkast'$$, 'IL001');
select pg_temp.nekas($$update certificates set locked_at = null$$, 'IL002');
select pg_temp.nekas($$delete from certificates$$, 'IL001');
select pg_temp.nekas($$insert into certificates (org_id, client_id, form_data) values ('10000000-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', '{"a":"2"}') on conflict (client_id) do update set form_data = excluded.form_data$$, 'IL001');
select pg_temp.nekas($$delete from certificate_photos$$, 'IL001');
select pg_temp.nekas($$insert into certificate_photos (certificate_id, org_id, category_key, storage_path) values ('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'k', 'ny.jpg')$$, 'IL001');
select pg_temp.sant(pg_temp.rader('delete from storage.objects') = 0, 'låsta filer får inte tas bort');
select pg_temp.nekas('truncate certificates cascade', '42501');

-- Sparad PDF
select pg_temp.nekas($$update certificates set pdf_path = 'x'$$, 'IL002');
select pg_temp.nekas($$select save_certificate_pdf('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000/annat/intyg_1.pdf')$$, 'IL003');
select pg_temp.nekas($$select save_certificate_pdf('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/intyg_1.pdf')$$, 'IL003'); -- inte uppladdad
reset role;
insert into storage.objects (bucket_id, name, metadata) select 'certificate-photos', '10000000-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/intyg_' || n || '.pdf', '{"eTag":"p","size":3}' from generate_series(1, 2) n;
set role authenticated;
select pg_temp.sant(pdf_path like '%intyg_1.pdf' and pdf_etag = 'p', 'PDF kopplad') from save_certificate_pdf('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/intyg_1.pdf');
select pg_temp.sant(pdf_path like '%intyg_1.pdf', 'första PDF:en gäller') from save_certificate_pdf('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000/c0000000-0000-0000-0000-000000000001/intyg_2.pdf');
select pg_temp.sant(pg_temp.rader('delete from storage.objects') = 1, 'bara den överblivna PDF:en får tas bort');
select pg_temp.sant(verify_certificate('c0000000-0000-0000-0000-000000000001'), 'stämmer med PDF');
select pg_temp.nekas($$update certificates set form_data = '{}'$$, 'IL001');

-- Rättelse
select create_revision('c0000000-0000-0000-0000-000000000001') as ny \gset
select pg_temp.sant(create_revision('c0000000-0000-0000-0000-000000000001') = :'ny', 'bara en rättelse per version');
select pg_temp.sant(version = 2 and locked_at is null and signature_data is null and status = 'utkast' and form_data->>'datum_underskrift' = '' and pdf_path is null and form_data->>'a' = '1', 'rättelsens innehåll') from certificates where id = :'ny';
select pg_temp.sant(count(*) = 1, 'foto följer med') from certificate_photos where certificate_id = :'ny';
select pg_temp.nekas(format($$update certificates set replaces_id = null where id = %L$$, :'ny'), 'IL002');
delete from certificate_photos where certificate_id = :'ny';
select pg_temp.sant(verify_certificate('c0000000-0000-0000-0000-000000000001'), 'originalet är orört');
update certificates set form_data = '{"a":"2"}', signature_data = 's2', status = 'klar' where id = :'ny';
select pg_temp.sant(version = 2 and locked_at is not null, 'rättelsen kan låsas') from lock_certificate(:'ny');

-- Borttagning: bara ägaren, och det loggas
select pg_temp.nekas($$select delete_locked_certificate('c0000000-0000-0000-0000-000000000001')$$, 'IL003');
reset role;
-- Admin tar bort användaren: låsta intyg ska inte hindra det, och summan ska stå sig
set test.uid = '00000000-0000-0000-0000-00000000000d';
select admin_remove_user('00000000-0000-0000-0000-00000000000b');
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.sant(verify_certificate('c0000000-0000-0000-0000-000000000001'), 'summan håller när användaren tas bort');
select pg_temp.sant(cardinality(delete_locked_certificate('c0000000-0000-0000-0000-000000000001')) = 3, 'filerna att städa');
select pg_temp.sant(count(*) = 1, 'logg') from certificate_deletions;
select pg_temp.sant(verify_certificate(:'ny'), 'rättelsen håller när originalet tas bort');
select pg_temp.sant(pg_temp.rader('delete from storage.objects') = 3, 'nu får filerna städas');
reset role;
-- Någon ändrar vid sidan av appen: kontrollen upptäcker det
alter table certificates disable trigger trg_certificates_lock;
update certificates set form_data = '{"a":"3"}';
alter table certificates enable trigger trg_certificates_lock;
set role authenticated;
select pg_temp.sant(not verify_certificate(:'ny'), 'ändring upptäcks');
reset role;
delete from organizations where name = 'A';
select pg_temp.sant(count(*) = 0, 'hela firman kan tas bort') from certificates;
\echo ALLA DATABASTESTER GRÖNA
