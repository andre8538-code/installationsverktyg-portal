// Kontrollerar fabrikatskatalogen: unika nycklar, källa på varje modell och inga krav som inte går att intyga.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const kod = fs.readFileSync(new URL("../anlaggningar.js", import.meta.url), "utf8");
const { fab, typer, gem } = vm.runInNewContext(kod + ";({ fab: ANL_FABRIKAT, typer: ANL_TYPER.map(t => t.key), gem: KONTROLL_GEMENSAM.map(k => k.id) })");

test("varje fabrikat och modell är komplett och unik", () => {
  const nycklar = new Set(), modeller = new Set();
  for (const f of fab) {
    assert.ok(!nycklar.has(f.key), "dubbelt fabrikat " + f.key); nycklar.add(f.key);
    assert.ok(f.typer.length && f.typer.every((t) => typer.includes(t)), f.key);
    for (const m of f.modeller) {
      assert.ok(!modeller.has(m.key), "dubbel modell " + m.key); modeller.add(m.key);
      assert.ok(m.label && m.kalla && m.kontroll.length, m.key + " saknar uppgifter");
      const id = [...gem, ...m.kontroll.map((k) => k.id)];
      assert.equal(new Set(id).size, id.length, "dubbel punkt i " + m.key);
      assert.ok(m.kontroll.every((k) => k.text && typeof k.cond === "boolean"), m.key);
      assert.ok((m.utan || []).every((u) => gem.includes(u)), m.key + ": okänd punkt i utan");
    }
  }
});

test("ingen punkt kräver att intyget redan är skickat", () => {
  for (const f of fab) for (const m of f.modeller) for (const k of m.kontroll)
    assert.ok(!/(intyg|protokoll)[^.]*(skickat|insänt)/i.test(k.text), m.key + ": " + k.text);
});
