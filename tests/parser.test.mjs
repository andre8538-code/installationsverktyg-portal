// Tester av beslutsläsaren (beslut-parser.js). Kör: npm test
// Använder bara påhittade beslut. Riktiga beslut får aldrig ligga i repot – det är publikt.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const P = createRequire(import.meta.url)("../beslut-parser.js");
const okanda = (r) => r.villkor.filter((v) => v.typ === "okänd").map((v) => v.nr);

test("Umeå-format (påhittat beslut som PDF)", async () => {
  const data = new Uint8Array(fs.readFileSync(new URL("./fixtures/testbeslut-umea.pdf", import.meta.url)));
  const doc = await getDocument({ data, verbosity: 0 }).promise;
  const r = P.parseBeslutLines(await P.beslutLinesFromPdf(doc));
  assert.equal(r.arendenr, "2025-9999");
  assert.equal(r.beslutsnr, "2026-999");
  assert.equal(r.beslutsdatum, "2026-01-15");
  assert.equal(r.fastighet, "Testby 1:1");
  assert.equal(r.kommun, "Umeå");
  assert.equal(r.kommun_epost, "miljoochhalsoskydd@umea.se");
  assert.equal(r.agare.namn, "Test Testsson");
  assert.equal(r.agare.postnr, "90000");
  assert.equal(r.villkor.length, 9);
  assert.deepEqual(okanda(r), [], "alla villkor ska vara klassade");
  assert.equal(r.villkor.filter((v) => v.grupp === "drift").length, 3);
  assert.match(r.anlaggning, /Conclean Basic/);
});

test("Skellefteå-format (påhittade rader)", () => {
  const rader = [
    "Beslut Diarienummer", "2026-01-15 2025.9999", "Test Testsson", "Testvägen 1", "90000 Testby",
    "Tillstånd för avloppsanläggning", "Fastighet: Testby 1:1", "Bygg- och miljönämndens beslut",
    "Bygg- och miljönämnden lämnar tillstånd till avloppsanläggning med vattentoalett",
    "till sluten tank samt bekräftar anmälan om avlopp för bad-, disk- och tvättvatten för",
    "ett hushåll (5 pe) under följande villkor:",
    "1. Kontakta Samhällsbyggnad, Miljö, om någon ändring behöver göras som",
    "avviker från tillståndet.",
    "2. Anläggningen ska placeras som situationsplanen daterad 2026-01-11 visar.",
    "3. Den slutna tanken ska vara utrustad med larm.",
    "4. Läggningsanvisningar för den slutna tanken ska följas.",
    "5. Avståndet från spridarröret till befintlig markyta ska vara +1,05",
    "meter.",
    "Giltighetstid", "Om arbetet inte påbörjats inom två år upphör beslutet att gälla.",
    "Skellefteå kommun Postadress: Besöksadress: www.skelleftea.se",
    "Beslut på uppdrag av bygg- och miljönämnden", "Anna Testinspektör", "Miljöinspektör",
  ].map((text) => ({ page: 1, text }));
  const r = P.parseBeslutLines(rader);
  assert.equal(r.arendenr, "2025.9999");
  assert.equal(r.beslutsdatum, "2026-01-15");
  assert.equal(r.fastighet, "Testby 1:1");
  assert.equal(r.kommun, "Skellefteå");
  assert.equal(r.kommun_epost, "bygg-ochmiljo.namnden@skelleftea.se");
  assert.equal(r.villkor.filter((v) => /^\d+$/.test(String(v.nr))).length, 5);
  assert.deepEqual(okanda(r), []);
  assert.ok(r.forslag.slutenTank, "sluten tank ska föreslås");
  assert.ok(r.fotokrav.length >= 3, "kommunens fotokrav för sluten tank ska läggas till");
});

const umea = (nr, avser, bakgrund) => ["BESLUT", "Datum Ärendenr", "2026-01-15 2025-9999", "Beslutsnr Fastighet", `${nr} Testby 1:1`,
  `Tillståndet avser en ${avser} och en infiltrationsanläggning.`, "Tillståndet är förenat med följande villkor:",
  "1. Anläggningen ska placeras och utföras enligt inlämnade handlingar.", "Lagstöd", bakgrund].map((text) => ({ page: 1, text }));

test("befintlig slamavskiljare föreslås bara när den ska användas igen", () => {
  const b = (...a) => P.parseBeslutLines(umea(...a));
  assert.deepEqual(b("2026-999", "befintlig slamavskiljare med våtvolym 2,5 m3", "Ansökan avser en befintlig Testtank slamavskiljare med våtvolym 2,5 m3.").forslag.befintligSa,
    { fabrikat: "Testtank", vatvolym: "2.5", extratank: false });
  assert.equal(b("2026-999", "slamavskiljare med våtvolym 2 m3", "Befintlig slamavskiljare kommer att återanvändas i den nya anläggningen.").forslag.befintligSa.vatvolym, "2");
  assert.equal(b("2026-999", "slamavskiljare med våtvolym 3 m3", "Befintlig slamavskiljare ska tas ur bruk och får inte användas.").forslag.befintligSa, null);
  assert.equal(b("2026-999", "befintlig slamavskiljare med våtvolym 2 m3", "Befintlig slamavskiljare ingår och får en ny tank i serie.").forslag.befintligSa.extratank, true);
});

test("reviderat beslutsnummer läses rätt", () => {
  const r = P.parseBeslutLines(umea("2025-888rev.", "slamavskiljare", "."));
  assert.equal(r.beslutsnr, "2025-888rev");
  assert.equal(r.arendenr, "2025-9999");
  assert.equal(r.fastighet, "Testby 1:1");
});

test("uppgifter ur beslutet att jämföra intyget med", () => {
  const f = (rad) => P.parseBeslutLines(["BESLUT", rad, "Tillståndet är förenat med följande villkor:", "1. Pump i anläggningen ska vara försedd med larmanordning."].map((text) => ({ page: 1, text }))).fakta;
  assert.deepEqual(f("Nämnden beslutar om avloppsanläggning för toalettvatten och bad-, disk- och tvättvatten. Tillståndet avser en slamavskiljare, pump och en infiltration med cirka 28 m2 infiltrationsyta."),
    { pump: true, wc: true, yta: 28 });
  assert.deepEqual(f("Nämnden beslutar om avloppsanläggning för bad-, disk- och tvättvatten. Tillståndet avser en slamavskiljare och en markbädd."),
    { pump: null, wc: false, yta: null }, "standardvillkoret om pumplarm betyder inte att det finns en pump");
});
