#!/bin/sh
# Kör migrationerna i en tom Postgres och prövar låsningen. Använder PG*-variablerna.
set -e
cd "$(dirname "$0")/../.."
kor() { psql -X -q -v ON_ERROR_STOP=1 -o /dev/null "$@"; }
kor -f tests/db/supabase-stub.sql
for f in SQL/schema.sql SQL/0*.sql; do kor -f "$f"; done
kor -f SQL/011_sparad_pdf.sql # ska tåla att köras två gånger
psql -X -q -t -f tests/db/lasning.sql | grep 'ALLA DATABASTESTER GRÖNA' # saknas raden har något fallerat
