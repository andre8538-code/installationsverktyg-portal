#!/bin/sh
# Säkerhetskopierar en databas, återställer den i en ny och jämför rad för rad. Använder PG*-variablerna.
set -e
cd "$(dirname "$0")/../.."
A=backup_fran B=backup_till; T=$(mktemp -d)
kor() { d=$1; shift; psql -X -q -v ON_ERROR_STOP=1 -d "$d" "$@"; }
for d in $A $B; do
  psql -X -q -d postgres -c "drop database if exists $d" -c "create database $d" 2>/dev/null
  kor $d -o /dev/null -f tests/db/supabase-stub.sql 2>/dev/null
  for f in SQL/schema.sql SQL/0*.sql; do kor $d -o /dev/null -f "$f" 2>/dev/null; done
done
kor $A -o /dev/null <<'S'
alter table auth.users add column mejl text, add column gemener text generated always as (lower(mejl)) stored;
insert into auth.users (id, mejl) values ('00000000-0000-0000-0000-00000000000a', 'A@B.se');
insert into organizations (id, name, org_number) values ('10000000-0000-0000-0000-000000000000', 'O''Åbro & "Co" $1', '1');
insert into profiles (id, org_id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000000', 'Ä', 'owner');
insert into storage.objects (bucket_id, name, metadata) values ('certificate-photos', 'f.jpg', '{"eTag":"x","size":1}');
insert into certificates (id, org_id, status, form_data, signature_data, gps_lat) values ('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'klar', '{"text":"rad\nbryt \\ ''"}', 's', 63.699764);
insert into certificate_photos (certificate_id, org_id, category_key, storage_path) values ('c0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'k', 'f.jpg');
set test.uid = '00000000-0000-0000-0000-00000000000a'; select lock_certificate('c0000000-0000-0000-0000-000000000001'); select create_revision('c0000000-0000-0000-0000-000000000001'); select backup_klar(1);
S
kor $B -c "alter table auth.users add column mejl text, add column gemener text generated always as (lower(mejl)) stored"
kor $A -At -c "select backup_dump()" > "$T/a.json"
node tests/backup/gor-lager.mjs "$T/a.json" "$T/lager" "$T/nyckel"
NYCKEL=$(cat "$T/nyckel") node backup/aterstall.mjs "$T/lager" "$T/ut"
kor $B -o /dev/null -f "$T/ut/aterstall.sql"
kor $B -At -c "select backup_dump()" > "$T/b.json"
cmp "$T/a.json" "$T/b.json"
[ "$(kor $B -At -c "select count(*) from certificates where locked_at is not null")" = 1 ]
kor $B -At -c "set role anon; select backup_alder()" | grep -qx 0
if kor $B -c "set role authenticated; select backup_dump()" 2>/dev/null; then echo "authenticated kom åt backup_dump"; exit 1; fi
rm -rf "$T"; echo "BACKUP OCH ÅTERSTÄLLNING GRÖN"
