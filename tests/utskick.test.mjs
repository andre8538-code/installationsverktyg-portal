// Tester för kopian till leverantören: logiken, signaturkontrollen och gränssnittet.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { arPdf, byggMejl, fabrikatIIntyg, giltigSignatur, statusFranHandelse, utskickId } from "../supabase/functions/_shared/logik.js";

const form = { anl_fabrikat: "baga", typ_anlaggning: "BAGA BioFicient 1", fastighetsbeteckning: "Testby 1:1", fornamn: "Test", efternamn: "Testsson" };

test("fabrikat läses ur intyget, utan Annat och borttagen delanläggning", () => {
  assert.deepEqual(fabrikatIIntyg(form), ["baga"]);
  assert.deepEqual(fabrikatIIntyg({ ...form, anl2_fabrikat: "fann" }), ["baga"]);
  assert.deepEqual(fabrikatIIntyg({ ...form, anl2_fabrikat: "fann", anl2_aktiv: "1" }), ["baga", "fann"]);
  assert.deepEqual(fabrikatIIntyg({ anl_fabrikat: "annat" }), []);
  assert.deepEqual(fabrikatIIntyg(null), []);
});

test("mejlet får fast ämnesrad och inga radbrytningar i ämnet", () => {
  const m = byggMejl(form, "baga");
  assert.equal(m.subject, "Utförandeintyg – BAGA BioFicient 1 – Testby 1:1");
  assert.equal(m.filnamn, "Utforandeintyg Testby 1-1.pdf");
  assert.ok(!/[\r\n]/.test(byggMejl({ ...form, fastighetsbeteckning: "A\r\nBcc: x@y.se" }, "baga").subject));
});

test("bara PDF-filer godtas", () => {
  assert.ok(arPdf(new TextEncoder().encode("%PDF-1.3 x")));
  assert.ok(!arPdf(new TextEncoder().encode("<html>")));
});

test("leveransbesked i fel ordning backar inte statusen", () => {
  assert.ok(!statusFranHandelse("email.sent").fran.includes("levererat"));
  assert.ok(!statusFranHandelse("email.delivered").fran.includes("misslyckat"));
  assert.equal(statusFranHandelse("email.opened"), null);
});

test("utskickets id hittas i båda formaten och skräp avvisas", () => {
  const id = crypto.randomUUID();
  assert.equal(utskickId({ tags: { utskick_id: id } }), id);
  assert.equal(utskickId({ tags: [{ name: "utskick_id", value: id }] }), id);
  assert.equal(utskickId({ tags: { utskick_id: "x" } }), null);
  assert.equal(utskickId({}), null);
});

test("webhookens signatur kontrolleras", async () => {
  const nyckel = crypto.randomBytes(24), nu = Date.now(), ts = String(Math.floor(nu / 1000)), raw = '{"type":"email.delivered"}';
  const sig = "v1," + crypto.createHmac("sha256", nyckel).update(`msg_1.${ts}.${raw}`).digest("base64");
  const h = (o = {}) => new Headers({ "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": sig, ...o });
  const hem = "whsec_" + nyckel.toString("base64");
  assert.equal(await giltigSignatur(raw, h(), hem, nu), true);
  assert.equal(await giltigSignatur(raw + " ", h(), hem, nu), false);
  assert.equal(await giltigSignatur(raw, h(), hem, nu + 6e5), false);
  assert.equal(await giltigSignatur(raw, h({ "svix-timestamp": "x" }), hem, nu), false);
  assert.equal(await giltigSignatur(raw, h(), "", nu), false);
});
