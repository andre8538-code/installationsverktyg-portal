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
