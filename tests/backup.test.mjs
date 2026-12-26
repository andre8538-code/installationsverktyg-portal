// Hela kedjan: servern krypterar, Pi-skriptet hämtar, återställningen låser upp.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hantera, nyttNyckelpar, kryptera, dekryptera, sha256 } from "../supabase/functions/backup/karna.js";

const ROT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const kor = (cmd, arg, env) => new Promise((k) => execFile(cmd, arg, { env: { ...process.env, ...env } }, (e, ut, fel) => k({ kod: e ? e.code : 0, ut, fel })));
const md5 = (b) => crypto.createHash("md5").update(b).digest("hex");

async function uppsattning() {
  const nycklar = await nyttNyckelpar(), token = "hemlig-token", mapp = await fs.mkdtemp(path.join(os.tmpdir(), "backup-"));
  const s = { innehall: new Map(), klara: [], anrop: [], skada: false, nere: 0 };
  const lagg = (namn, data) => s.innehall.set(crypto.createHash("sha256").update(namn + md5(data)).digest("hex"), { namn, data: Buffer.from(data) });
  lagg("org/intyg/foto å.jpg", crypto.randomBytes(300_000)); lagg("org/intyg/intyg_1.pdf", "%PDF test");
  const db = {
    dump: async () => ({ "public.certificates": [{ id: "c1", signature_data: "Lars O'Hemlig ' $1 \\" }] }),
    filer: async (id) => [...s.innehall].filter(([i]) => !id || i === id).map(([i, f]) => ({ id: i, bucket: "certificate-photos", namn: f.namn, storlek: f.data.length, etag: `"${md5(f.data)}"` })),
    hamta: async (_b, namn) => new Uint8Array([...s.innehall.values()].find((f) => f.namn === namn).data),
    klar: async (n) => { s.klara.push(n); },
  };
  const tokenHash = await sha256(token);
  const server = http.createServer(async (q, r) => {
    s.anrop.push(q.url);
    if (s.nere > 0) { s.nere--; r.writeHead(503).end(); return; }
    const svar = await hantera(new Request("http://x" + q.url, { method: q.method, headers: q.headers }), { db, publikNyckel: nycklar.publik, tokenHash });
    const b = Buffer.from(await svar.arrayBuffer());
    if (s.skada && q.url.includes("gor=fil")) b[b.length - 1] ^= 1;
    r.writeHead(svar.status, Object.fromEntries(svar.headers)).end(b);
  });
  await new Promise((k) => server.listen(0, "127.0.0.1", k));
  await fs.writeFile(path.join(mapp, "token"), token + "\n");
  const lager = path.join(mapp, "lager");
  const env = { BACKUP_URL: `http://127.0.0.1:${server.address().port}/backup`, BACKUP_MAPP: lager, BACKUP_TOKENFIL: path.join(mapp, "token"), BACKUP_VANTA: "0.01", BACKUP_MINST_LEDIGT_MB: "1" };
  return { s, lagg, nycklar, mapp, lager, env, server, hamta: (e = {}) => kor("python3", [path.join(ROT, "backup/pi/backup.py")], { ...env, ...e }),
    aterstall: (nyckel = nycklar.aterlasning) => kor(process.execPath, [path.join(ROT, "backup/aterstall.mjs"), lager, path.join(mapp, "ut")], { NYCKEL: nyckel }),
    stang: async () => { server.close(); await fs.rm(mapp, { recursive: true, force: true }); } };
}
const lista = async (p) => (await fs.readdir(p)).sort();

test("backup: hämtas krypterad, är läsbar bara med nyckeln och hämtar bara nya filer", async () => {
  const u = await uppsattning();
  let r = await u.hamta(); assert.equal(r.kod, 0, r.fel); assert.match(r.ut, /2 filer, varav 2 nya/); assert.deepEqual(u.s.klara, [2]);
  for (const f of await lista(path.join(u.lager, "filer"))) assert.equal((await fs.readFile(path.join(u.lager, "filer", f))).includes("%PDF"), false);
  const dag = await fs.readFile(path.join(u.lager, "dagar", (await lista(path.join(u.lager, "dagar")))[0]), "utf8");
  assert.ok(!dag.includes("Hemlig") && !dag.includes("foto") && !Buffer.from(JSON.parse(dag).db, "base64").includes("Hemlig"), "inget läsbart i backupen");

  r = await u.aterstall(); assert.equal(r.kod, 0, r.fel); assert.match(r.ut, /filer: 2 av 2[\s\S]*Allt är läsbart/);
  for (const { namn, data } of u.s.innehall.values()) assert.ok(data.equals(await fs.readFile(path.join(u.mapp, "ut/filer/certificate-photos", namn))));
  assert.equal(JSON.parse(await fs.readFile(path.join(u.mapp, "ut/databas.json"), "utf8")).tabeller["public.certificates"][0].id, "c1");
  assert.equal((await u.aterstall((await nyttNyckelpar()).aterlasning)).kod, 1, "fel nyckel");

  await new Promise((k) => setTimeout(k, 1100));
  u.lagg("org/ny.jpg", "ny bild"); u.s.nere = 2; // tillfälligt fel hos servern
  r = await u.hamta(); assert.equal(r.kod, 0, r.fel); assert.match(r.ut, /3 filer, varav 1 nya\. 2 dagar/);
  await u.stang();
});

test("backup: fel larmar och lämnar inget halvfärdigt", async () => {
  const u = await uppsattning();
  u.s.skada = true;
  let r = await u.hamta(); assert.equal(r.kod, 1); assert.match(r.fel, /MISSLYCKADES.*skadad/);
  assert.deepEqual([await lista(path.join(u.lager, "dagar")), await lista(path.join(u.lager, "filer")), u.s.klara], [[], [], []]);
  u.s.skada = false;
  await fs.writeFile(path.join(u.mapp, "token"), "fel"); r = await u.hamta(); assert.equal(r.kod, 1); assert.match(r.fel, /401/);
  await fs.writeFile(path.join(u.mapp, "token"), "hemlig-token");
  r = await u.hamta({ BACKUP_MINST_LEDIGT_MB: "999999999" }); assert.match(r.fel, /nästan fullt/);
  assert.equal((await u.hamta()).kod, 0);
  // Fil som ändrats på Pi:n upptäcks vid återställning, och två filer kan inte byta plats
  const [a, b] = (await lista(path.join(u.lager, "filer"))).map((f) => path.join(u.lager, "filer", f));
  await fs.rename(a, a + "x"); await fs.rename(b, a); await fs.rename(a + "x", b);
  r = await u.aterstall(); assert.equal(r.kod, 1); assert.match(r.ut, /filer: 0 av 2/);
  await u.stang();
});

test("backup: gamla dagar och deras filer städas, men de tre senaste dagarna är alltid kvar", async () => {
  const u = await uppsattning();
  assert.equal((await u.hamta()).kod, 0);
  const dagar = path.join(u.lager, "dagar"), filer = path.join(u.lager, "filer"), [nu] = await lista(dagar);
  const d = JSON.parse(await fs.readFile(path.join(dagar, nu), "utf8")), gammal = "a".repeat(64), nyare = "b".repeat(64);
  const for_ = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 19).replace(/:/g, "");
  await fs.writeFile(path.join(dagar, for_(40) + ".json"), JSON.stringify({ ...d, filer: [gammal] })); await fs.writeFile(path.join(filer, gammal), "x");
  await fs.writeFile(path.join(dagar, for_(10) + ".json"), JSON.stringify({ ...d, filer: [nyare] })); await fs.writeFile(path.join(filer, nyare), "x");
  await new Promise((k) => setTimeout(k, 1100));
  assert.equal((await u.hamta()).kod, 0);
  const kvar = await lista(filer);
  assert.equal((await lista(dagar)).length, 3); assert.ok(kvar.includes(nyare)); assert.ok(!kvar.includes(gammal), "raderade kunduppgifter ska försvinna ur backupen");
  await u.stang();
});

test("backup: utan rätt inställning eller token lämnas inget ut", async () => {
  const { publik, aterlasning } = await nyttNyckelpar(), db = new Proxy({}, { get() { throw new Error("får inte anropas"); } });
  const fraga = (h = {}) => new Request("http://x/?gor=start", { headers: h });
  assert.equal((await hantera(fraga(), { db, publikNyckel: publik, tokenHash: undefined })).status, 503);
  assert.equal((await hantera(fraga(), { db, publikNyckel: publik, tokenHash: await sha256("t") })).status, 401);
  assert.equal((await hantera(fraga({ "x-backup-token": "" }), { db, publikNyckel: publik, tokenHash: await sha256("t") })).status, 401);
  assert.equal(aterlasning.length, 43);
  const p = await kryptera(new Uint8Array([1, 2, 3]), publik, "a");
  assert.deepEqual([...await dekryptera(p, aterlasning, publik, "a")], [1, 2, 3]);
  await assert.rejects(dekryptera(p, aterlasning, publik, "b"));
});
