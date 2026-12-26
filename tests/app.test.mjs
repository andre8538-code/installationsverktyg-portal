// Webbläsartest av appen: laddar sidan, läser in ett påhittat beslut och väljer anläggning.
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

test("sidan laddar utan JavaScript-fel", async () => {
  const { page, fel, ctx } = await oppnaApp();
  assert.ok(await page.locator("#certForm").count(), "intygsformuläret ska finnas");
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("beslut läses in och Conclean ger kontrollpunkter", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await page.evaluate(() => {
    currentCertificate = { org_id: "o", client_id: "c" };
    sb.storage.from = () => ({ upload: async () => ({ error: null }), remove: async () => ({}) });
  });
  await page.setInputFiles("#beslutFile", path.join(ROT, "tests/fixtures/testbeslut-umea.pdf"));
  await page.waitForFunction(() => !/Läser beslutet/.test(document.getElementById("beslutStatus").textContent), null, { timeout: 20000 });
  const f = await page.evaluate(() => {
    const e = document.getElementById("certForm").elements;
    return { fastighet: e.fastighetsbeteckning.value, arende: e.arendenr.value, beslut: e.tillstandsnr.value, agare: e.fastighetsagare.value, kommun: e.kommun.value };
  });
  assert.deepEqual(f, { fastighet: "Testby 1:1", arende: "2025-9999", beslut: "2026-999", agare: "Test Testsson", kommun: "Umeå" });

  // Formuläret visas först efter inloggning, så värdena sätts direkt i stället för med klick
  await page.evaluate(() => {
    const valj = (id, v) => { const s = document.getElementById(id); s.value = v ?? s.options[1].value; s.dispatchEvent(new Event("change", { bubbles: true })); };
    valj("toalett", "Vattentoalett (WC)");
    valj("anlTyp", "mrv");
    valj("anlFabrikat", "conclean");
    valj("anlModell");
  });
  const punkter = await page.locator("#kontrollList input[type=checkbox], #kontrollList .kontroll-item").count();
  assert.ok(punkter > 3, `Conclean ska ge kontrollpunkter (fick ${punkter})`);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("alla modeller går att välja i formuläret och får sina kontrollpunkter", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const el = document.getElementById("certForm").elements, ut = [];
    restoreAnlaggning(document.getElementById("certForm"), {});
    const valj = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("change", { bubbles: true })); };
    let antal = 0;
    for (const f of ANL_FABRIKAT) for (const m of f.modeller) {
      antal++;
      const typ = m.typ || f.typer[0];
      valj("anl_typ", typ); valj("anl_fabrikat", f.key); valj("anl_modell", m.key);
      if (el.anl_modell.value !== m.key) { ut.push("går inte att välja: " + m.key); continue; }
      const id = currentKontrollpunkter(1).map((k) => k.id);
      if (!m.kontroll.every((k) => id.includes(k.id)) && typ !== "sluten") ut.push("punkter saknas: " + m.key);
      if ((m.utan || []).some((u) => id.includes(u))) ut.push("fel gemensam punkt: " + m.key);
    }
    valj("anl_typ", "mrv");
    const namn = [...el.anl_fabrikat.options].filter((o) => o.value).map((o) => o.value);
    return { ut, antal, sist: namn.at(-1), forst: namn[0] };
  });
  assert.deepEqual(r.ut, []);
  assert.ok(r.antal > 50, "antal modeller: " + r.antal);
  assert.equal(r.sist, "annat");
  assert.equal(r.forst, "asio");
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("befintlig slamavskiljare: egna kontrollpunkter, täthetsfråga och extratank", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements, ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden"); // utan inloggning är vyn dold, och dolda fält kontrolleras inte
    restoreAnlaggning(form, {});
    const valj = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("change", { bubbles: true })); el[n].dispatchEvent?.(new Event("input", { bubbles: true })); };
    const ids = (n = 1) => currentKontrollpunkter(n).map((k) => k.id);
    const dold = (id) => document.getElementById(id).classList.contains("hidden");
    const fel = () => findMissing().problems.join("|");
    ut.nyFranStart = el.sa_ny.value;
    valj("sa_ny", "Befintlig");
    ut.typ = el.anl_typ.value;
    valj("bef_vatvolym", "2"); valj("bef_fabrikat", "Testtank"); valj("anl_efter", "Infiltration");
    ut.bef = ids(); ut.katalogDold = dold("anlKatalog"); ut.nyaTankfragorDolda = dold("saTathetWrap");
    ut.text = el.typ_anlaggning.value;
    ut.utanSvar = /täthetskontroll/.test(fel()); ut.kraverFabrikat = /Fabrikat|Modell/.test(fel());
    [...el.bef_tathet].find((x) => x.value === "Oklart").click();
    ut.oklartStoppar = /täthetskontroll/.test(fel());
    ut.pdf = collectPdfBlocks(form).filter((b) => /befintlig tank|täthetskontroll/.test(b.label || "")).map((b) => b.value);
    const sparat = collectFormData(form);
    form.reset(); restoreAnlaggning(form, {}); populateFormData(form, sparat); restoreAnlaggning(form, sparat);
    ut.efterSparning = ids();
    valj("sa_ny", "Befintlig + ny extratank i serie"); valj("anl_fabrikat", "annat"); valj("anl_modell", "annat");
    ut.extra = ids(); ut.katalogSyns = !dold("anlKatalog");
    valj("anl_typ", "sluten"); ut.sluten = ids().some((i) => /^(bs|xt)_/.test(i)); ut.slutenFraga = dold("saNyWrap");
    form.reset(); restoreAnlaggning(form, { anl_typ: "sla", anl_fabrikat: "baga", anl_modell: "baga_slamavskiljare", sa_ny: null });
    ut.gammalt = [el.sa_ny.value, ids().includes("g_skador")];
    return ut;
  });
  assert.equal(r.nyFranStart, "Ny");
  assert.equal(r.typ, "sla");
  assert.deepEqual(r.bef, ["bs_skick", "bs_anslutning", "e_enligt", "e_fall", "e_luftning"]);
  assert.deepEqual(r.efterSparning, r.bef);
  assert.ok(r.katalogDold && r.nyaTankfragorDolda);
  assert.equal(r.text, "Befintlig slamavskiljare (Testtank, 2 m³)");
  assert.ok(r.utanSvar, "frågan om täthetskontroll måste besvaras");
  assert.ok(!r.oklartStoppar, "Oklart är ett giltigt svar");
  assert.ok(!r.kraverFabrikat);
  assert.deepEqual(r.pdf, ["Testtank", "2 m3", "Oklart"]);
  for (const k of ["g_skador", "an_anvisning", "bs_skick", "xt_serie", "xt_tror"]) assert.ok(r.extra.includes(k), k);
  assert.ok(r.katalogSyns && !r.sluten && r.slutenFraga);
  assert.deepEqual(r.gammalt, ["Ny", true]);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("GPS hämtas bara när man trycker på knappen", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(async () => {
    let anrop = 0;
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok) => { anrop++; ok({ coords: { latitude: 1, longitude: 2, accuracy: 5 } }); } } });
    currentProfile = { id: "p", org_id: "o" };
    try { await openEditor(null); } catch (e) { return { fel: String(e) }; }
    const efterNytt = anrop, lat = _el().gps_lat.value;
    captureGPS();
    return { efterNytt, lat, efterKnapp: anrop, lat2: _el().gps_lat.value };
  });
  assert.deepEqual(r, { efterNytt: 0, lat: "", efterKnapp: 1, lat2: "1.000000" });
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("spridningslager krävs bara för rör, och finns inte med spridarplattor", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    restoreAnlaggning(form, {});
    const el = form.elements;
    const koll = () => [/spridningslager saknas/i.test(findMissing().problems.join("|")), collectPdfBlocks(form).some((b) => /^Höjd spridningslager/.test(b.label || "")), el.spridningslager_hojd.required];
    for (const v of ["Rör i spridningslager", "Moduler på spridarplattor", "Moduler utan spridarplattor", "Rör i spridningslager"]) {
      [...el.spridningssystem].find((x) => x.value === v).click();
      (ut[v] ||= []).push(koll());
    }
    [...el.spridningssystem].find((x) => x.value === "Moduler på spridarplattor").click();
    el.spridningslager_hojd.value = "20"; // kvarglömt värde får inte följa med i intyget
    ut.kvar = koll()[1];
    return ut;
  });
  assert.deepEqual(r["Rör i spridningslager"], [[true, true, true], [true, true, true]]);
  assert.deepEqual(r["Moduler på spridarplattor"], [[false, false, false]]);
  assert.deepEqual(r["Moduler utan spridarplattor"], [[false, false, false]]);
  assert.equal(r.kvar, false);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("svar som krockar måste rättas eller förklaras", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    restoreAnlaggning(form, {});
    const el = form.elements;
    const ids = () => findKrockar().map((k) => k.id);
    const kvar = () => findMissing().problems.filter((p) => p.startsWith("rätta eller")).length;
    el.gps_lat.value = "1"; el.gps_lng.value = "2";
    ut.tomt = ids();
    const villkor = [["fackmanna", "x"], ["ventilation", "x"], ["larm", "Pump ska ha larm"], ["gv_avstand", "uppgå till minst 1 meter"]];
    el.villkor_json.value = JSON.stringify(villkor.map(([typ, text], i) => ({ nr: i + 1, typ, text, grupp: "anlaggande", ok: true })));
    el.pump_placering.value = "Ingen pump (självfall)";
    ut.utanFakta = ids();
    el.beslut_fakta_json.value = JSON.stringify({ pump: true, wc: true, yta: 28 });
    const valj = (n, v) => { [...el[n]].find((x) => x.value === v).checked = true; };
    valj("ror_fackmannamassigt", "Nej"); valj("ventilation_verifierad", "Nej");
    el.anl1_vatten.value = "BDT"; el.badd_langd.value = "8"; el.badd_bredd.value = "2"; el.spridning_hojd.value = "60"; el.gps_lat.value = "";
    ut.alla = ids();
    ut.fore = kvar();
    document.querySelectorAll("[data-krock]").forEach((i) => { i.value = "Så blev det"; i.dispatchEvent(new Event("input")); });
    ut.efter = kvar();
    const sparat = collectFormData(form);
    ut.sparat = Object.keys(JSON.parse(sparat.krockar_json)).length;
    el.badd_langd.value = "7"; el.badd_bredd.value = "4";
    ut.rattad = ids().includes("yta");
    return ut;
  });
  assert.deepEqual(r.tomt, []);
  assert.deepEqual(r.utanFakta, [], "utan uppgift i beslutet ska inget larmas");
  assert.deepEqual(r.alla, ["ror", "ventilation", "pump", "wc", "yta", "gv", "gps"]);
  assert.equal(r.fore, 7); assert.equal(r.efter, 0); assert.equal(r.sparat, 7); assert.equal(r.rattad, false);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("krock om luftning pekar ut tanken och försvinner när svaret rättas", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements, ut = {};
    restoreAnlaggning(form, {});
    const klick = (n, v) => [...el[n]].find((x) => x.value === v).click();
    const text = () => document.getElementById("krockList").textContent;
    el.gps_lat.value = "1"; el.gps_lng.value = "2";
    klick("sa_luftning", "Över tak"); klick("t1_ventilerad", "Nej");
    krockarVisade = true; renderKrockar();
    ut.text = text();
    [...document.querySelectorAll("#krockList button")].find((b) => b.textContent === "Gå till Tank 1").click();
    ut.rod = !!el.t1_ventilerad[0].closest(".field-group.missing");
    klick("t1_ventilerad", "Ja");
    ut.efter = text(); ut.kvar = findKrockar().length;
    return ut;
  });
  assert.match(r.text, /Tank 1: "Tilloppsledning ventilerad över tak" är Nej/);
  assert.ok(r.rod); assert.equal(r.efter, ""); assert.equal(r.kvar, 0);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("bäddyta mot villkoren och motsägande kryss om utförandet", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements, ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    restoreAnlaggning(form, {});
    el.gps_lat.value = "1"; el.gps_lng.value = "2";
    const villkor = (...texter) => { el.villkor_json.value = JSON.stringify(texter.map((text, i) => ({ nr: i + 2, typ: "utformning", text, grupp: "anlaggande", ok: true }))); };
    const krock = (id) => findKrockar().find((k) => k.id === id)?.text;
    const matt = (l, b) => { el.badd_langd.value = l; el.badd_bredd.value = b; return krock("yta"); };
    villkor("Anläggningen ska bestå av: • en slamavskiljare på 3 m³ med integrerad pump • en upplyft efterföljande horisontell modulmarkbädd på minst 24 m² • en efterföljande bädd med tillhörande luftningsrör på minst 9 m²");
    ut.liten = matt("8", "2"); ut.lagom = matt("8", "3"); ut.utanMatt = matt("", "");
    villkor("Infiltrationen får belastas med högst 30 liter per m² och dygn.", "Bädden får vara högst 40 m².", "Slamavskiljaren ska ha en volym på minst 4 m³.");
    ut.ejKrav = matt("5", "2") ?? null;
    ["utf_enligt_beslut", "utf_enligt_tillverkare", "utf_placering", "utf_avviker"].forEach((n) => { el[n].checked = true; });
    ut.kryss = krock("avviker");
    ut.beskriv = /beskriv hur anläggningen avviker/.test(findMissing().problems.join());
    el.utf_enligt_tillverkare.checked = false; el.utf_avvikelser.value = "Annan pump än i anvisningen";
    ut.kryssRattat = krock("avviker") ?? null;
    ut.beskrivet = /beskriv hur/.test(findMissing().problems.join());
    return ut;
  });
  assert.equal(r.liten, "Bädden är 16 m², men villkor 2 kräver 24 och 9 m² och är markerat som uppfyllt");
  assert.equal(r.lagom, undefined); assert.equal(r.utanMatt, undefined); assert.equal(r.ejKrav, null);
  assert.match(r.kryss, /också som att den avviker/);
  assert.ok(r.beskriv); assert.equal(r.kryssRattat, null); assert.equal(r.beskrivet, false);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("bäddar: rätt frågor för varje anläggning, i vattnets ordning, och jämförda med beslutet", async () => {
  const { page, fel, ctx } = await oppnaApp();
  await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements;
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    document.getElementById("view-auth").classList.add("hidden"); document.getElementById("view-dashboard").classList.add("hidden");
    restoreAnlaggning(form, {}); el.form_version.value = "2"; updateGvBerakning();
    el.gps_lat.value = "1"; el.gps_lng.value = "2";
    window.valj = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("change", { bubbles: true })); };
    window.klick = (n, v) => [...el[n]].find((x) => x.value === v).click();
    window.skriv = (o) => Object.entries(o).forEach(([n, v]) => { el[n].value = v; el[n].dispatchEvent(new Event("input", { bubbles: true })); });
    window.syns = () => Object.fromEntries(["badd_langd", "dranering_hojd", "ub_finns", "ub_langd", "utslappspunkt", "spridning_hojd", "gv_djup_cm", "rec_infiltration", "markbadd_tatning"].map((n) => [n, !faltDolt(n)]));
    window.sektioner = () => collectPdfBlocks(form).filter((b) => b.type === "section").map((b) => b.text);
    window.krock = (id) => findKrockar().find((k) => k.id === id)?.text ?? null;
    window.villkor = (text) => { el.villkor_json.value = JSON.stringify([{ nr: 2, typ: "utformning", text, grupp: "anlaggande", ok: true }]); };
  });
  const syns = () => page.evaluate(() => syns());
  assert.deepEqual(await syns(), { badd_langd: false, dranering_hojd: false, ub_finns: false, ub_langd: false, utslappspunkt: false, spridning_hojd: false, gv_djup_cm: true, rec_infiltration: false, markbadd_tatning: false });

  await page.evaluate(() => { valj("anl_typ", "sla"); valj("anl_efter", "Infiltration"); });
  assert.deepEqual(await syns(), { badd_langd: true, dranering_hojd: false, ub_finns: false, ub_langd: false, utslappspunkt: false, spridning_hojd: true, gv_djup_cm: true, rec_infiltration: false, markbadd_tatning: false });

  // Markbädd med utsläppsbädd, som på ritningen
  const r = await page.evaluate(() => {
    const ut = {};
    villkor("Anläggningen ska bestå av: • en slamavskiljare på 3 m³ • en upplyft efterföljande horisontell modulmarkbädd på minst 24 m² • en efterföljande bädd med tillhörande luftningsrör på minst 9 m²");
    skriv({ badd_langd: "8", badd_bredd: "3" });
    ut.felTyp = krock("baddtyp");
    valj("anl_efter", "Markbädd"); ut.rattTyp = krock("baddtyp"); ut.saknasUb = findMissing().problems.some((p) => /Finns en utsläppsbädd efter/.test(p));
    klick("ub_finns", "Nej"); ut.nej = krock("ub");
    klick("ub_finns", "Ja"); ut.ja = krock("ub");
    klick("markbadd_tatning", "Otät"); klick("badd_lage", "Upphöjd");
    skriv({ ub_langd: "2", ub_bredd: "3" }); ut.ubLiten = krock("yta2"); ut.yta = krock("yta");
    skriv({ ub_langd: "3" }); ut.ubOk = krock("yta2");
    klick("spridningssystem", "Rör i spridningslager");
    skriv({ infil_uk_niva: "10", spridningslager_hojd: "30", spridning_mark: "-10" }); ut.ledUnder = krock("ledning");
    skriv({ spridning_mark: "50" }); ut.ledOver = krock("ledning");
    skriv({ spridning_mark: "30" }); ut.ledOk = krock("ledning");
    klick("spridningssystem", "Moduler på spridarplattor"); skriv({ platta_hojd: "3", modul_hojd: "28", infil_uk_niva: "-15", spridning_mark: "25" }); ut.ledModul = krock("ledning");
    skriv({ gv_hogsta_niva: "-106", gv_djup_cm: "160" }); ut.avst = _el().spridning_hojd.value; ut.djupM = _el().grundvatten_djup.value;
    klick("utslapp_till", "Trumma eller täckt dike"); skriv({ utslappspunkt: "trumma vid tomtgräns", ub_hojd: "30", ub_uk_niva: "-80" });
    ut.sektioner = sektioner().filter((x) => /bädd|Utsläpp|Grundvatten|Recipient/i.test(x));
    ut.rader = collectPdfBlocks(document.getElementById("certForm")).filter((b) => b.type === "row").map((b) => `${b.label}: ${b.value}`);
    return ut;
  });
  assert.equal(r.felTyp, "Infiltration är vald, men villkor 2 säger markbädd"); assert.equal(r.rattTyp, null);
  assert.ok(r.saknasUb); assert.match(r.nej, /kräver två bäddar \(24 och 9 m²\)/); assert.equal(r.ja, null);
  assert.equal(r.yta, null); assert.match(r.ubLiten, /^Utsläppsbädden är 6 m², men villkor 2 kräver 9 m²/); assert.equal(r.ubOk, null);
  assert.match(r.ledUnder, /under spridningslagrets underkant \(10 cm\)/); assert.match(r.ledOver, /ovanför spridningslagret \(10 till 40 cm\)/);
  assert.equal(r.ledOk, null); assert.equal(r.ledModul, null); assert.equal(r.avst, "122"); assert.equal(r.djupM, "1.6");
  assert.deepEqual(r.sektioner, ["Markbädd", "Utsläppsbädd", "Utsläppspunkt", "Grundvatten"]);
  for (const x of ["Markbäddens botten: Otät", "Mått och yta av bädd: 8 × 3 m = 24 m²", "Mått och yta av utsläppsbädd: 3 × 3 m = 9 m²", "Uppmätt grundvatten under markytan: 160 cm"]) assert.ok(r.rader.includes(x), x);
  assert.ok(!r.rader.some((x) => /^Höjd spridningslager|^Typ av recipient|^Bädd – typ/.test(x)));
  if (process.env.BILD) {
    await page.setViewportSize({ width: 420, height: 900 });
    for (const [i, id] of [["1", "badd1Rubrik"], ["2", "gvBerakning"]]) {
      await page.evaluate((id) => { const e = document.getElementById(id); window.scrollTo(0, e.getBoundingClientRect().top + scrollY - (id === "gvBerakning" ? 700 : 70)); }, id);
      await page.screenshot({ path: `${process.env.BILD}/badd${i}.png` });
    }
    await page.evaluate(() => scrollTo(0, document.querySelector('[name="ub_langd"]').getBoundingClientRect().top + scrollY - 250));
    await page.screenshot({ path: `${process.env.BILD}/badd3.png` });
  }

  // Minireningsverk med bara utsläppsbädd: avståndet räknas från dess botten
  const u = await page.evaluate(() => {
    valj("anl_typ", "mrv"); valj("anl_efter", "Utsläppsbädd"); villkor("Reningsverket ska följas av en utsläppsbädd på minst 12 m²");
    return { syns: syns(), avst: _el().spridning_hojd.value, yta: krock("yta"), ub: krock("ub"), ledning: krock("ledning") };
  });
  assert.deepEqual([u.syns.badd_langd, u.syns.ub_finns, u.syns.ub_langd, u.syns.spridning_hojd], [false, false, true, true]);
  assert.equal(u.avst, "26"); assert.match(u.yta, /^Bädden är 9 m², men villkor 2 kräver 12 m²/); assert.equal(u.ub, null); assert.equal(u.ledning, null);

  // Sluten tank för WC, infiltration för BDT i delanläggning 2
  const t = await page.evaluate(() => {
    valj("anl_typ", "sluten"); const bara = syns();
    document.getElementById("btnAnl2Add").click(); valj("anl2_typ", "sla"); valj("anl2_efter", "Infiltration");
    return { bara, med: syns(), rubrik: document.getElementById("badd1Rubrik").textContent };
  });
  assert.deepEqual([t.bara.badd_langd, t.bara.ub_langd, t.bara.utslappspunkt, t.bara.gv_djup_cm], [false, false, false, true]);
  assert.ok(t.med.badd_langd); assert.equal(t.rubrik, "Infiltration");
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("uppmätt grundvatten frågas en gång, och luftningsrör jämförs med villkoret", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements, ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    restoreAnlaggning(form, {}); el.form_version.value = "2"; updateGvBerakning();
    const valj = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("change", { bubbles: true })); };
    const matt = () => collectPdfBlocks(form).filter((b) => /^Uppmätt grundvatten/.test(b.label || "")).map((b) => `${b.label}: ${b.value}`);
    el.gv_djup_cm.value = "175"; el.gvror_niva.value = "160"; // kvarglömt från förra formuläret
    ut.utan = matt();
    [...el.gvror].find((x) => x.value === "Ja").click(); ut.med = matt();
    valj("anl_typ", "sla"); valj("anl_fabrikat", "baga"); valj("anl_modell", "baga_slamavskiljare"); valj("anl_efter", "Markbädd");
    el.villkor_json.value = JSON.stringify([{ nr: 6, typ: "ovrigt", text: "Varje spridarrör ska vara försett med ett luftningsrör och tillhörande hatt.", grupp: "anlaggande", ok: true }]);
    const krock = () => findKrockar().find((k) => k.id === "luftningsror")?.text ?? null;
    setKontrollState("e_luftning", "na", 1); ut.na = krock();
    setKontrollState("e_luftning", "ok", 1); ut.ok = krock();
    return ut;
  });
  assert.deepEqual(r.utan, ["Uppmätt grundvatten under markytan: 175 cm"]);
  assert.deepEqual(r.med, ["Uppmätt grundvatten under markytan, i grundvattenröret: 175 cm"]);
  assert.match(r.na, /ej aktuellt, men villkor 6 kräver det/); assert.equal(r.ok, null);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test("tank mot grundvattnet, förankring, datum och förklaring utan ord", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(() => {
    const form = document.getElementById("certForm"), el = form.elements, ut = {};
    for (let p = form; p; p = p.parentElement) p.classList.remove("hidden");
    restoreAnlaggning(form, {}); el.form_version.value = "2"; updateGvBerakning();
    const valj = (n, v) => { el[n].value = v; el[n].dispatchEvent(new Event("change", { bubbles: true })); };
    const skriv = (o) => Object.entries(o).forEach(([n, v]) => { el[n].value = v; el[n].dispatchEvent(new Event("input", { bubbles: true })); });
    const krockar = () => Object.fromEntries(findKrockar().map((k) => [k.id, k.text]));
    valj("anl_typ", "mrv"); valj("anl_fabrikat", "baga"); valj("anl_modell", "baga_bioficient_1"); valj("anl_efter", "Utsläppsbädd");
    skriv({ t1_inlopp_markytan: "80", gv_hogsta_niva: "0", ub_uk_niva: "0", gps_lat: "1", gps_lng: "2", beslutsdatum: "2026-12-10", anlaggningsdatum: "2026-12-01", bruksdatum: "2026-11-30" });
    setKontrollState("bf_forankring", "ok"); el.t1_textilsvepning.checked = true;
    ut.fel = krockar();
    const kvar = (svar) => { el.krockar_json.value = JSON.stringify(Object.fromEntries(Object.keys(krockar()).map((id) => [id, svar]))); return findMissing().problems.filter((p) => /^rätta eller förklara/.test(p)).length; };
    ut.fragetecken = kvar("???????"); ut.ord = kvar("Beställarens val");
    skriv({ gv_hogsta_niva: "-150", anlaggningsdatum: "2026-12-10", bruksdatum: "2026-12-10" }); el.t1_textilsvepning.checked = false;
    ut.ratt = krockar();
    return ut;
  });
  assert.deepEqual(Object.keys(r.fel).sort(), ["bruksdatum", "datum", "forankring1", "gvbadd", "gvtank1"]);
  assert.match(r.fel.gvtank1, /1\s?330 mm/); assert.match(r.fel.datum, /2026-12-01, före beslutet 2026-12-10/);
  assert.deepEqual([r.fragetecken, r.ord, r.ratt], [5, 0, {}]);
  assert.deepEqual(fel, []);
  await ctx.close();
});
