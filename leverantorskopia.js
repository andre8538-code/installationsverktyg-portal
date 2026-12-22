// ==================================================================
// Kopia av intyget till leverantören av anläggningen.
// Syns bara om fabrikatet i intyget finns som aktiv leverantör i databasen
// (SQL/010_leverantorskopia.sql). Annars är allt dolt och inget skickas.
// ==================================================================

const UTSKICK_TEXT = {
  koad: "Skickas…", skickat: "Skickat, väntar på leveransbesked", forsenat: "Försenat, nya försök görs automatiskt",
  levererat: "Levererat", misslyckat: "Kom inte fram",
};
let levRader = []; // { fabrikat, namn, epost, senaste }
let levOmgang = 0;

function valdaFabrikat() {
  const el = _el();
  return [...new Set([el.anl_fabrikat.value, anl2Aktiv() ? el.anl2_fabrikat.value : ""].filter(f => f && f !== "annat"))];
}

async function uppdateraLeverantorer() {
  const omgang = ++levOmgang;
  const fab = valdaFabrikat();
  const avbockade = new Set([...document.querySelectorAll("#levLista input:not(:checked)")].map(i => i.value));
  let rader = [];
  if (fab.length && navigator.onLine) {
    try {
      const { data, error } = await sb.from("leverantorer").select("fabrikat, namn, epost").in("fabrikat", fab);
      if (!error) rader = data || [];
      if (rader.length && currentCertificate?.id) {
        const { data: u } = await sb.from("utskick").select("fabrikat, status, updated_at")
          .eq("certificate_id", currentCertificate.id).order("created_at", { ascending: false });
        rader = rader.map(r => ({ ...r, senaste: (u || []).find(x => x.fabrikat === r.fabrikat) }));
      }
    } catch (e) { console.warn("Leverantörer kunde inte hämtas", e); }
  }
  if (omgang !== levOmgang) return; // ett senare val har hunnit före
  levRader = rader;
  document.getElementById("levWrap").classList.toggle("hidden", !rader.length);
  const box = document.getElementById("levLista");
  box.innerHTML = rader.map(r => {
    const s = r.senaste;
    const klar = s && s.status !== "misslyckat";
    const tid = s ? new Date(s.updated_at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }) : "";
    const status = s ? `<br><em class="${klar ? "" : "lev-fel"}">${escapeHtml(UTSKICK_TEXT[s.status] || s.status)} ${escapeHtml(tid)}${klar ? ". Kryssa i för att skicka igen." : ""}</em>` : "";
    return `<label class="lev-rad"><input type="checkbox" value="${escapeHtml(r.fabrikat)}" ${klar || avbockade.has(r.fabrikat) ? "" : "checked"}>
      <span>Skicka även en kopia till <strong>${escapeHtml(r.namn)}</strong> (${escapeHtml(r.epost)})${status}</span></label>`;
  }).join("");
}

// Körs när intyget har delats till mejlprogrammet. Rör aldrig mejlet till kommunen.
async function skickaTillLeverantorer(pdf) {
  const valda = [...document.querySelectorAll("#levLista input:checked")].map(i => i.value);
  const till = levRader.filter(r => valda.includes(r.fabrikat) && valdaFabrikat().includes(r.fabrikat));
  if (!till.length || !pdf) return;
  const ut = document.getElementById("levStatus");
  const visa = (t, fel) => { ut.textContent = t; ut.classList.toggle("lev-fel", !!fel); };
  visa("Skickar kopia till " + till.map(r => r.namn).join(" och ") + "…");
  const resultat = [];
  try {
    await saveDraftSilently(); // servern läser fabrikatet ur det sparade intyget
    for (const r of till) {
      const fd = new FormData();
      fd.append("certificate_id", currentCertificate.id);
      fd.append("fabrikat", r.fabrikat);
      fd.append("pdf", pdf);
      const { error } = await sb.functions.invoke("skicka-leverantor", { body: fd });
      let fel = "";
      if (error) {
        fel = "kopian kunde inte skickas";
        try { fel = (await error.context.json()).fel || fel; } catch { /* inget svar från servern */ }
      }
      resultat.push({ r, fel });
    }
  } catch (e) {
    console.error(e);
    visa("Kopian till leverantören kunde inte skickas. Kontrollera nätet och försök igen.", true);
    return;
  }
  await uppdateraLeverantorer();
  const fel = resultat.filter(x => x.fel);
  visa(resultat.map(({ r, fel }) => fel ? `${r.namn}: ${fel}` : `Kopia skickad till ${r.namn}.`).join(" "), fel.length);
  setTimeout(uppdateraLeverantorer, 15000); // leveransbeskedet kommer oftast inom några sekunder
}

function wireLeverantorer() {
  ["anl_fabrikat", "anl2_fabrikat", "anl_typ", "anl2_typ"].forEach(n => _el()[n].addEventListener("change", uppdateraLeverantorer));
  document.getElementById("btnLevSkicka").onclick = async (e) => {
    if (!generatedPdf) { alert("Tryck på \"Skapa PDF\" först."); return; }
    const b = e.currentTarget; b.disabled = true;
    try { await skickaTillLeverantorer(generatedPdf.file); } finally { b.disabled = false; }
  };
}
