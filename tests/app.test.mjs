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

test("kopia till leverantören: dold utan aktiv leverantör, skickas bara om rutan är ikryssad", async () => {
  const { page, fel, ctx } = await oppnaApp();
  const r = await page.evaluate(async () => {
    const wrap = document.getElementById("levWrap"), el = document.getElementById("certForm").elements;
    const valj = (id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); };
    const vanta = () => new Promise((r) => setTimeout(r, 50));
    const ut = { anrop: [] };
    currentProfile = { id: "p" };
    currentCertificate = { id: "cert-1", org_id: "o", client_id: "c" };
    saveDraftSilently = async () => {};
    const tabell = (rader) => { const o = { select: () => o, in: (_, v) => { o.v = v; return o; }, eq: () => o, order: () => o, then: (f) => f({ data: rader(o.v), error: null }) }; return o; };
    let aktiva = [], utskick = [];
    sb.from = (t) => tabell((v) => t === "leverantorer" ? aktiva.filter((a) => v.includes(a.fabrikat)) : utskick);
    sb.functions = { invoke: async (namn, { body }) => { ut.anrop.push([namn, body.get("fabrikat"), body.get("certificate_id")]); return { error: null }; } };
    valj("anlTyp", "mrv"); valj("anlFabrikat", "baga"); await vanta();
    ut.doldUtan = wrap.classList.contains("hidden");
    aktiva = [{ fabrikat: "baga", namn: "Leverantör <b>", epost: "test@example.com" }];
    valj("anlFabrikat", "conclean"); await vanta();
    ut.doldAnnatFabrikat = wrap.classList.contains("hidden");
    valj("anlFabrikat", "baga"); await vanta();
    ut.synlig = !wrap.classList.contains("hidden");
    ut.escapad = !document.querySelector("#levLista strong b");
    const pdf = new File(["%PDF-"], "x.pdf");
    const ruta = () => document.querySelector("#levLista input");
    ruta().checked = false; await skickaTillLeverantorer(pdf);
    ut.efterUrbockad = ut.anrop.length;
    ruta().checked = true;
    utskick = [{ fabrikat: "baga", status: "levererat", updated_at: new Date().toISOString() }];
    await skickaTillLeverantorer(pdf);
    ut.text = document.getElementById("levLista").textContent;
    ut.igenForvald = ruta().checked;
    ut.status = document.getElementById("levStatus").textContent;
    return ut;
  });
  assert.equal(r.doldUtan, true);
  assert.equal(r.doldAnnatFabrikat, true);
  assert.equal(r.synlig, true);
  assert.equal(r.escapad, true);
  assert.equal(r.efterUrbockad, 0);
  assert.deepEqual(r.anrop, [["skicka-leverantor", "baga", "cert-1"]]);
  assert.match(r.text, /Levererat/);
  assert.equal(r.igenForvald, false, "ett redan skickat intyg ska inte skickas igen av sig självt");
  assert.match(r.status, /Kopia skickad/);
  assert.deepEqual(fel, []);
  await ctx.close();
});
