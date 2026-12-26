// Gör en backupmapp av ett databasinnehåll, för tests/db/backup.sh
import fs from "node:fs";
import { b64, kryptera, nyttNyckelpar } from "../../supabase/functions/backup/karna.js";
const [, , fran, lager, nyckelfil] = process.argv, n = await nyttNyckelpar(), tid = new Date().toISOString();
const inne = new TextEncoder().encode(`{"version":1,"tid":"${tid}","filer":[],"tabeller":${fs.readFileSync(fran, "utf8")}}`);
fs.mkdirSync(`${lager}/dagar`, { recursive: true });
fs.writeFileSync(`${lager}/dagar/2026-01-01T000000.json`, JSON.stringify({ tid, publik: n.publik, filer: [], db: b64(await kryptera(inne, n.publik, `db|${tid}`)) }));
fs.writeFileSync(nyckelfil, n.aterlasning);
