// Webbläsartest av låsningen: låsa, rätta, ta bort och låsa utan täckning.
// Supabase ersätts av en låtsasversion, så inget skickas till den riktiga databasen.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PDFJS = path.join(ROT, "node_modules/pdfjs-dist/build");
const TYPER = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".json": "application/json", ".pdf": "application/pdf" };
let server, url, browser;

before(async () => {
  server = http.createServer((req, res) => {
    const fil = path.join(ROT, decodeURIComponent(req.url.split("?")[0]));
    if (!fil.startsWith(ROT) || !fs.existsSync(fil) || fs.statSync(fil).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPER[path.extname(fil)] || "application/octet-stream" });
    fs.createReadStream(fil).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  url = `http://localhost:${server.address().port}/index.html`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function oppnaApp() {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: "block" });
  await ctx.route("**/@supabase/supabase-js@2", (r) => r.fulfill({ path: path.join(ROT, "tests/stub-supabase.js"), contentType: "application/javascript" }));
  await ctx.route((u) => u.href.includes("pdfjs-dist@"), (r) => r.fulfill({ path: path.join(PDFJS, r.request().url().split("/").pop()), contentType: "application/javascript" }));
  const page = await ctx.newPage();
  const fel = [];
  page.on("pageerror", (e) => fel.push(String(e)));
  page.on("dialog", (d) => d.accept());
  await page.goto(url);
  await page.waitForTimeout(500);
  return { page, fel, ctx };
}


// Liten databas i minnet som beter sig som SQL/010_lasning.sql (själva spärrarna prövas i tests/db)
async function medDatabas(page, { migrerad = true, roll = "owner" } = {}) {
  await page.evaluate(({ migrerad, roll }) => {
    const db = window.db = { certificates: [], certificate_photos: [] };
    const ny = () => crypto.randomUUID(), lasfel = { code: "IL001", message: "Intyget är låst" };
    const q = (tab) => {
      const f = []; let op = "select", v = null, en = false, kol = "*";
      const o = {
        select(k) { if (op === "select" && k) kol = k; return o; }, order: () => o, not: () => o,
        eq(k, x) { f.push((r) => r[k] === x); return o; },
        single() { en = true; return o; }, maybeSingle() { en = true; return o; },
        upsert(x) { op = "upsert"; v = x; return o; }, update(x) { op = "update"; v = x; return o; }, delete() { op = "delete"; return o; },
        then(ok) {
          if (op === "select" && !migrerad && /locked_at/.test(kol)) return ok({ data: null, error: { code: "42703", message: "column does not exist" } });
          const t = db[tab]; if (!t) return ok({ data: en ? null : [], error: null });
          let r = t.filter((x) => f.every((g) => g(x)));
          if (op === "upsert") r = t.filter((x) => x.client_id === v.client_id);
          if (op !== "select" && r.some((x) => x.locked_at)) return ok({ data: null, error: lasfel });
          if (op === "upsert" && !r.length) { r = [{ id: ny(), version: 1, locked_at: null, ...v }]; t.push(r[0]); }
          else if (op === "upsert" || op === "update") r.forEach((x) => Object.assign(x, v));
          else if (op === "delete") db[tab] = t.filter((x) => !r.includes(x));
          const ut = structuredClone(r);
          ok({ data: en ? ut[0] ?? null : ut, error: null });
        },
      };
      return o;
    };
    sb.from = q;
    sb.storage.from = () => ({ upload: async () => ({ error: null }), remove: async () => ({}), createSignedUrls: async () => ({ data: [] }) });
    sb.rpc = async (namn, { p_id }) => {
      const c = db.certificates.find((x) => x.id === p_id);
      if (namn === "lock_certificate") { Object.assign(c, { locked_at: "2026-12-26T14:02:03Z", locked_by_name: "Test Testsson", content_hash: "abcd1234ef567890ffff" }); return { data: structuredClone(c), error: null }; }
      if (namn === "create_revision") {
        const r = { ...structuredClone(c), id: ny(), client_id: ny(), version: c.version + 1, replaces_id: c.id, locked_at: null, content_hash: null, signature_data: null, status: "utkast" };
        db.certificates.push(r); return { data: r.id, error: null };
      }
      if (namn === "verify_certificate") return { data: true, error: null };
      if (namn === "delete_locked_certificate") { db.certificates = db.certificates.filter((x) => x.id !== p_id); return { data: [], error: null }; }
    };
    currentUser = { id: "p", email: "test@example.se" };
    currentProfile = { id: "p", org_id: "o", role: roll };
    window.skrivUnder = () => { const c = document.createElement("canvas"); c.width = 300; c.height = 90; const x = c.getContext("2d"); x.moveTo(10, 60); x.bezierCurveTo(60, 0, 120, 100, 280, 30); x.stroke(); currentCertificate.signature_data = c.toDataURL(); };
    document.querySelectorAll("#view-auth").forEach((x) => x.classList.add("hidden"));
  }, { migrerad, roll });
}
const lage = (page) => page.evaluate(() => ({
  intyg: db.certificates.map((c) => [c.version, c.status, !!c.locked_at, c.form_data.fastighetsbeteckning]),
  last: arLast(), text: document.getElementById("lasText").textContent,
  oppna: [...document.querySelectorAll("#certForm input:not([type=hidden]), #certForm select, #certForm textarea")].filter((e) => !e.disabled).length,
}));

test("klart intyg låses, rättas som ny version och kan bara tas bort av ägaren", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  await page.evaluate(async () => {
    await loadCertificates();
    await openEditor(null);
    _el().fastighetsbeteckning.value = "Testby 1:1";
    await saveCertificate(true); // utan underskrift
    window.utanUnderskrift = db.certificates.length;
    skrivUnder();
    await saveCertificate(true);
  });
  assert.equal(await page.evaluate(() => utanUnderskrift), 0);
  let l = await lage(page);
  assert.deepEqual(l.intyg, [[1, "klar", true, "Testby 1:1"]]);
  assert.equal(l.oppna, 0, "alla fält ska vara spärrade");
  assert.match(l.text, /Låst 2026-12-26 15:02:03 av Test Testsson\. Version 1\. Kontrollkod ABCD-1234-EF56-7890/);
  assert.match(await page.evaluate(() => pdfStampel()), /^Låst .*Kontrollkod ABCD-1234-EF56-7890$/);
  assert.ok(await page.locator("#btnMarkDone").isHidden());
  assert.ok(await page.locator(".add-btn").first().isHidden());
  if (process.env.BILD) { await page.waitForTimeout(300); await page.screenshot({ path: process.env.BILD + "/last.png" }); }
  await page.evaluate(async () => { _el().fastighetsbeteckning.value = "Fusk"; await saveCertificate(false); });
  assert.equal((await lage(page)).intyg[0][3], "Testby 1:1");

  await page.evaluate(() => onSkapaRattelse());
  l = await lage(page);
  assert.ok(!l.last && l.oppna > 50, "rättelsen ska gå att ändra");
  assert.match(l.text, /Rättelse, version 2/);
  assert.match(await page.evaluate(() => pdfStampel()), /Ej låst$/);
  if (process.env.BILD) await page.screenshot({ path: process.env.BILD + "/rattelse.png" });
  await page.evaluate(async () => { _el().fastighetsbeteckning.value = "Testby 1:2"; await saveCertificate(false); });
  assert.deepEqual((await lage(page)).intyg, [[1, "klar", true, "Testby 1:1"], [2, "utkast", false, "Testby 1:2"]]);
  if (process.env.BILD) { await page.waitForTimeout(200); await page.screenshot({ path: process.env.BILD + "/lista.png" }); }

  await page.evaluate(async () => { currentProfile.role = "member"; await openEditor(db.certificates[0].id); });
  assert.ok(await page.locator("#btnDeleteCertificate").isHidden());
  await page.evaluate(async () => { currentProfile.role = "owner"; await openEditor(db.certificates[0].id); await onDeleteCertificate(); });
  assert.equal((await lage(page)).intyg.length, 1);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("utan täckning: låses först när foton är uppladdade", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  await page.evaluate(async () => { await loadCertificates(); await openEditor(null); skrivUnder(); _el().fastighetsbeteckning.value = "Testby 2:1"; });
  await ctx.setOffline(true);
  await page.evaluate(async () => {
    await idbPut("pending_photos", { client_id: "f1", certificate_client_id: currentCertificate.client_id, org_id: "o", category_key: "k", blob: new Blob(["x"]) });
    await saveCertificate(true);
    window.riktigLagring = sb.storage.from;
    sb.storage.from = () => ({ upload: async () => ({ error: new Error("nätet föll") }) });
  });
  await ctx.setOffline(false);
  await page.evaluate(() => syncPending());
  await page.waitForTimeout(300);
  assert.deepEqual((await lage(page)).intyg, [[1, "klar", false, "Testby 2:1"]], "får inte låsas utan fotot");
  await page.evaluate(async () => { sb.storage.from = riktigLagring; await syncPending(); });
  assert.deepEqual((await lage(page)).intyg, [[1, "klar", true, "Testby 2:1"]]);
  assert.equal(await page.evaluate(() => db.certificate_photos.length), 1);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("ändringar på en annan enhet försvinner inte om intyget hunnit låsas", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  await page.evaluate(async () => {
    await loadCertificates(); await openEditor(null); _el().fastighetsbeteckning.value = "Testby 3:1"; await saveCertificate(false);
    await openEditor(db.certificates[0].id);
    Object.assign(db.certificates[0], { status: "klar", locked_at: "2026-12-26T14:00:00Z" }); // låst någon annanstans
    _el().fastighetsbeteckning.value = "Testby 3:2";
    await saveCertificate(false);
  });
  assert.deepEqual((await lage(page)).intyg, [[1, "klar", true, "Testby 3:1"], [2, "utkast", false, "Testby 3:2"]]);
  assert.equal(await page.evaluate(async () => (await idbGetAll("pending_certificates")).length), 0);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("utan migration 010 fungerar appen som förut", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page, { migrerad: false });
  await page.evaluate(async () => { await loadCertificates(); await openEditor(null); _el().fastighetsbeteckning.value = "Testby 4:1"; await saveCertificate(true); });
  assert.deepEqual((await lage(page)).intyg, [[1, "klar", false, "Testby 4:1"]]);
  assert.doesNotMatch(await page.evaluate(() => pdfStampel()), /låst/i);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("PDF:en sparas en gång med det låsta intyget och är sedan alltid samma fil", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await ctx.route("**/npm/jspdf@2.5.2/**", (r) => r.fulfill({ path: path.join(ROT, "node_modules/jspdf/dist/jspdf.umd.min.js"), contentType: "application/javascript" }));
  await medDatabas(page);
  const vanta = () => page.waitForFunction(() => /sparad med intyget|Kunde inte/.test(document.getElementById("pdfStatus").textContent), null, { timeout: 15000 });
  const text = () => page.textContent("#pdfStatus");
  await page.evaluate(async () => {
    window.filer = {}; window.byggda = 0;
    const bygg = buildIntygPdf; buildIntygPdf = (...a) => { byggda++; return bygg(...a); };
    sb.storage.from = () => ({
      upload: async (p, b) => { filer[p] = b; return { error: null }; },
      remove: async (l) => { l.forEach((p) => delete filer[p]); return {}; },
      download: async (p) => ({ data: filer[p], error: filer[p] ? null : new Error("saknas") }),
      createSignedUrls: async () => ({ data: [] }),
    });
    const rpc = sb.rpc;
    sb.rpc = async (namn, a) => {
      const c = db.certificates.find((x) => x.id === a.p_id);
      if (namn === "save_certificate_pdf") { c.pdf_path ||= a.p_path; return { data: structuredClone(c), error: null }; }
      const r = await rpc(namn, a);
      if (namn === "lock_certificate") { c.pdf_path = null; r.data.pdf_path = null; }
      return r;
    };
    await loadCertificates(); await openEditor(null);
    _el().fastighetsbeteckning.value = "Testby 5:1"; skrivUnder();
    await saveCertificate(true);
  });
  await vanta();
  assert.match(await text(), /PDF:en är sparad med intyget/);
  const forsta = await page.evaluate(async () => ({ filer: Object.keys(filer), byggda, bytes: await Object.values(filer)[0].text() }));
  assert.equal(forsta.filer.length, 1); assert.equal(forsta.byggda, 1);
  assert.match(forsta.filer[0], /^o\/[0-9a-f-]+\/intyg_\d+\.pdf$/);
  assert.ok(forsta.bytes.startsWith("%PDF"));

  // Öppna igen och hämta: samma fil, inget byggs om
  const igen = await page.evaluate(async () => { await openEditor(db.certificates[0].id); await onCreatePdf(); return { samma: await generatedPdf.file.text() === await Object.values(filer)[0].text(), byggda, antal: Object.keys(filer).length }; });
  assert.deepEqual(igen, { samma: true, byggda: 1, antal: 1 });

  // En annan enhet hann före: dess PDF gäller, och vår städas bort
  const krock = await page.evaluate(async () => {
    const c = db.certificates[0]; filer["annan.pdf"] = new Blob(["%PDF annan"]);
    currentCertificate = { ...structuredClone(c), pdf_path: null }; c.pdf_path = "annan.pdf";
    await onCreatePdf();
    return { text: await generatedPdf.file.text(), antal: Object.keys(filer).length };
  });
  assert.deepEqual(krock, { text: "%PDF annan", antal: 2 });

  // Saknas ett foto får en ofullständig PDF inte sparas
  await page.evaluate(async () => {
    db.certificates[0].pdf_path = null;
    db.certificate_photos.push({ id: "f", certificate_id: db.certificates[0].id, category_key: "k", storage_path: "borta.jpg" });
    await openEditor(db.certificates[0].id);
  });
  await vanta();
  assert.match(await text(), /Alla foton kunde inte hämtas/);
  assert.equal(await page.evaluate(() => db.certificates[0].pdf_path), null);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("ett låst intyg visar exakt det som låstes, även om uträkningen skulle ge något annat", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  const r = await page.evaluate(async () => {
    await loadCertificates(); await openEditor(null);
    const el = _el(), ut = {}, skriv = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("input", { bubbles: true })); };
    el.anl_typ.value = "sla"; el.anl_typ.dispatchEvent(new Event("change")); el.anl_efter.value = "Markbädd"; el.anl_efter.dispatchEvent(new Event("change"));
    [...el.spridningssystem].find((x) => x.value === "Moduler på spridarplattor").click();
    skriv("infil_uk_niva", "1"); skriv("gv_hogsta_niva", "-50"); skriv("modul_hojd", "28");
    ut.saknas = /Spridarplattans höjd saknas/.test(findMissing().problems.join());
    skriv("platta_hojd", "3");
    ut.raknat = el.spridning_hojd.value; ut.spärrat = el.spridning_hojd.readOnly;
    skrivUnder(); await saveCertificate(true);
    ut.lika = lastAvvikelser();
    const c = db.certificates[0]; // låst innan spärren fanns: siffran stämmer inte med nivåerna, och ett fält är tomt
    c.form_data.spridning_hojd = "116"; c.form_data.platta_hojd = ""; c.form_data.kommun = "Umeå"; c.form_data.kommun_epost = "";
    await openEditor(c.id); await new Promise((k) => setTimeout(k, 50));
    ut.last = [_el().spridning_hojd.value, _el().kommun_epost.value]; ut.avvik = lastAvvikelser();
    _el().fastighetsbeteckning.value = "Annat";
    ut.fel = await lastPdf().then(() => "", (e) => e.message);
    return ut;
  });
  assert.ok(r.saknas); assert.equal(r.raknat, "82"); assert.ok(r["spärrat"]);
  assert.deepEqual(r.lika, []); assert.deepEqual(r.last, ["116", ""]); assert.deepEqual(r.avvik, []);
  assert.match(r.fel, /inte samma svar.*fastighetsbeteckning/);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("autosparning: det ifyllda finns kvar när sidan laddas om, tills det sparas", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  const bild = () => page.evaluate(() => ({ auto: autosparade().length, rader: document.querySelectorAll("#autosparLista .infobox").length, db: db.certificates.map((c) => c.form_data.fastighetsbeteckning), status: document.getElementById("autosparStatus").textContent }));
  await page.evaluate(async () => { await openEditor(null); });
  await page.waitForTimeout(400);
  await page.evaluate(() => autospara());
  assert.equal((await bild()).auto, 0, "ett orört intyg ska inte autosparas");
  const clientId = await page.evaluate(() => {
    _el().fastighetsbeteckning.value = "Testby 6:1"; _el().badd_langd.value = "8"; skrivUnder();
    return currentCertificate.client_id;
  });
  await page.waitForFunction(() => /^Autosparat/.test(document.getElementById("autosparStatus").textContent), null, { timeout: 5000 });
  // Senaste ändringen fångas när sidan lämnas, utan att vänta på timern
  await page.evaluate(() => { _el().badd_bredd.value = "3"; });
  await page.reload(); await page.waitForFunction(() => typeof openEditor === "function");
  await medDatabas(page);
  await page.evaluate(() => goToDashboard());
  let b = await bild();
  assert.deepEqual([b.auto, b.rader, b.db, b.status], [1, 1, [], "Avloppsanläggning"]);
  if (process.env.BILD) await page.screenshot({ path: process.env.BILD + "/autospar.png" });
  await page.evaluate(() => fortsattAutosparad(autosparade()[0]));
  assert.deepEqual(await page.evaluate(() => [currentCertificate.client_id, _el().fastighetsbeteckning.value, _el().badd_langd.value, _el().badd_bredd.value, !!currentSignatureData()]), [clientId, "Testby 6:1", "8", "3", true]);
  await page.evaluate(() => saveCertificate(false));
  b = await bild();
  assert.deepEqual([b.auto, b.rader, b.db], [0, 0, ["Testby 6:1"]]);

  // Ändring i ett sparat intyg: kortet erbjuder den, och servern är orörd tills man sparar
  await page.evaluate(() => openEditor(db.certificates[0].id));
  await page.waitForTimeout(400);
  await page.evaluate(async () => { _el().fastighetsbeteckning.value = "Testby 6:2"; await goToDashboard(); });
  b = await bild();
  assert.deepEqual([b.auto, b.db], [1, ["Testby 6:1"]]);
  await page.evaluate(() => document.querySelector("#certList [data-id]").click());
  await page.waitForFunction(() => _el().fastighetsbeteckning.value === "Testby 6:2");
  await page.waitForTimeout(400);

  // Låst under tiden: ändringen kan inte användas och skriver inte över något
  await page.evaluate(async () => { await goToDashboard(); Object.assign(db.certificates[0], { status: "klar", locked_at: "2026-12-26T14:00:00Z" }); await fortsattAutosparad(autosparade()[0]); });
  assert.deepEqual(await page.evaluate(() => [arLast(), _el().fastighetsbeteckning.value, autosparade().length]), [true, "Testby 6:1", 0]);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("gamla klara intyg behåller sina frågor, och gamla utkast förs över till de nya", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await medDatabas(page);
  const r = await page.evaluate(async () => {
    const data = { fastighetsbeteckning: "Testby 7:1", anl_typ: "sla", anl_efter: "Infiltration", rec_infiltration: true, rec_annat_text: "Upplyft", badd_infiltration: true, badd_langd: "8", badd_bredd: "2",
      matt_badd: "8 × 2 m = 16 m²", moduler_antal: "7", dranering_hojd: "20", grundvatten_djup: "1.5", gvror_niva: "150", utslappspunkt: "dike" };
    const bas = { org_id: "o", version: 1, locked_at: null, signature_data: null };
    db.certificates.push({ ...bas, id: "a", client_id: "ca", status: "klar", form_data: data }, { ...bas, id: "b", client_id: "cb", status: "utkast", form_data: data });
    const las = async (id) => {
      await openEditor(id); await new Promise((k) => setTimeout(k, 50));
      return Object.fromEntries(collectPdfBlocks(document.getElementById("certForm")).filter((b) => b.type === "row").map((b) => [b.label, b.value]));
    };
    return { klar: await las("a"), utkast: await las("b"), typ: _el().utslapp_till.value, djup: _el().grundvatten_djup.value };
  });
  assert.equal(r.klar["Typ av recipient"], "Infiltration, Upplyft");
  assert.equal(r.klar["Bädd – typ"], "Infiltration");
  assert.equal(r.klar["Grundvatten, uppmätt djup under markytan"], "1.5 m");
  assert.equal(r.klar["Höjd dräneringslager"], "20 cm");
  assert.equal(r.klar["Uppmätt grundvatten under markytan"], undefined);
  assert.equal(r.utkast["Uppmätt grundvatten under markytan"], "150 cm");
  assert.equal(r.utkast["Typ av recipient"], undefined);
  assert.equal(r.utkast["Mått och yta av bädd"], "8 × 2 m = 16 m²");
  assert.equal(r.typ, "Infiltrerar i marken"); assert.equal(r.djup, "1.5");
  assert.deepEqual(fel, []);
  await ctx.close();
});
