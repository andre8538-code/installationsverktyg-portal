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
