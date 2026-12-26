#!/usr/bin/env node
// Låser upp en backup.  Kör:  node backup/aterstall.mjs <backupmapp> <utmapp> [dag]
// Återläsningsnyckeln läses från miljövariabeln NYCKEL eller frågas efter, och skrivs aldrig ner.
// Ger databas.json, aterstall.sql (körs i en databas där SQL-filerna redan är körda) och alla filer.
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { dekryptera, franB64 } from "../supabase/functions/backup/karna.js";

const [, , fran, till, dag] = process.argv;
if (!fran || !till) { console.error("Kör: node backup/aterstall.mjs <backupmapp> <utmapp> [dag]"); process.exit(1); }
let nyckel = process.env.NYCKEL;
if (!nyckel) { const r = readline.createInterface({ input: process.stdin, output: process.stderr }); nyckel = await r.question("Återläsningsnyckel: "); r.close(); }

const dagar = (await fs.readdir(path.join(fran, "dagar"))).filter((d) => d.endsWith(".json")).sort();
const vald = dag ? dagar.find((d) => d.startsWith(dag)) : dagar.at(-1);
if (!vald) { console.error("Hittar ingen sådan dag. Finns:", dagar.join(", ")); process.exit(1); }
const b = JSON.parse(await fs.readFile(path.join(fran, "dagar", vald), "utf8"));
let inne;
try { inne = JSON.parse(new TextDecoder().decode(await dekryptera(franB64(b.db), nyckel, b.publik, `db|${b.tid}`))); }
catch { console.error("Fel återläsningsnyckel, eller skadad backup."); process.exit(1); }

await fs.mkdir(till, { recursive: true });
await fs.writeFile(path.join(till, "databas.json"), JSON.stringify(inne, null, 1), { mode: 0o600 });

const rot = path.resolve(till, "filer");
let ok = 0; const fel = [];
for (const f of inne.filer.filter((x) => b.filer.includes(x.id))) {
  const mal = path.resolve(rot, f.bucket, f.namn);
  try {
    if (!mal.startsWith(rot + path.sep)) throw new Error("otillåten sökväg");
    const data = await dekryptera(new Uint8Array(await fs.readFile(path.join(fran, "filer", f.id))), nyckel, b.publik, `fil|${f.id}`);
    const etag = (f.etag || "").replace(/"/g, "");
    if (data.length !== Number(f.storlek)) throw new Error("fel storlek");
    if (/^[0-9a-f]{32}$/.test(etag) && crypto.createHash("md5").update(data).digest("hex") !== etag) throw new Error("fel innehåll");
    await fs.mkdir(path.dirname(mal), { recursive: true });
    await fs.writeFile(mal, data, { mode: 0o600 });
    ok++;
  } catch (e) { fel.push(`${f.namn}: ${e.message}`); }
}

// Tabellerna fylls med triggrar och främmande nycklar avstängda, i en enda transaktion
const lit = (s) => `'${s.replace(/'/g, "''")}'`, idf = (s) => s.split(".").map((x) => `"${x.replace(/"/g, '""')}"`).join(".");
let sql = "begin;\nset local standard_conforming_strings = on;\nset local session_replication_role = replica;\n";
for (const [tabell, rader] of Object.entries(inne.tabeller)) {
  if (!rader.length) continue;
  // Uträknade kolumner (t.ex. auth.users.confirmed_at) får inte skrivas, så kolumnlistan hämtas från måldatabasen
  sql += `do $aterstall$ declare k text; begin
  select string_agg(quote_ident(attname), ',') into k from pg_attribute where attrelid = ${lit(idf(tabell))}::regclass and attnum > 0 and not attisdropped and attgenerated = '' ;
  execute format('insert into ${idf(tabell).replace(/'/g, "''")} (%s) overriding system value select %s from jsonb_populate_recordset(null::${idf(tabell).replace(/'/g, "''")}, $1) on conflict do nothing', k, k) using ${lit(JSON.stringify(rader))}::jsonb;
end $aterstall$;\n`;
}
await fs.writeFile(path.join(till, "aterstall.sql"), sql + "commit;\n", { mode: 0o600 });

console.log(`Backup från ${b.tid}`);
for (const [t, r] of Object.entries(inne.tabeller)) if (r.length) console.log(`  ${t}: ${r.length} rader`);
console.log(`  filer: ${ok} av ${b.filer.length}`);
if (fel.length || ok !== b.filer.length) { console.error("FEL:\n" + fel.join("\n")); process.exit(1); }
console.log("Allt är läsbart och oskadat.");
