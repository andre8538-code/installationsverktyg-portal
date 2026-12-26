// ==================================================================
// Bygger utförandeintyget som en riktig PDF-fil i telefonen (jsPDF),
// så att den kan delas direkt till mejlprogrammet som bilaga.
// Innehållet läses från formuläret i den ordning det står där, så nya
// fält i formuläret kommer med automatiskt.
// ==================================================================

const JSPDF_URL = "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js";
let generatedPdf = null; // { file, url, name }
let pdfAntalFoton = 0;   // foton som kom med i den senast byggda PDF:en

function loadJsPdf() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = JSPDF_URL;
    s.onload = () => resolve(window.jspdf.jsPDF);
    s.onerror = () => reject(new Error("Kunde inte ladda PDF-verktyget (kräver internet)."));
    document.head.appendChild(s);
  });
}

// ---------- Läs formuläret ----------

function fieldGroupValue(fg) {
  const parts = [];
  fg.querySelectorAll("select").forEach(sel => {
    if (sel.value) parts.push(sel.options[sel.selectedIndex].text);
  });
  const radios = fg.querySelectorAll('input[type="radio"]');
  if (radios.length) {
    const c = [...radios].find(r => r.checked);
    if (c) parts.push(c.value);
  }
  fg.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    if (cb.checked) parts.push((cb.closest("label")?.textContent || "").replace(/\s+/g, " ").trim());
  });
  fg.querySelectorAll('input:not([type]), input[type="text"], input[type="number"], input[type="date"], input[type="email"], input[type="tel"], textarea')
    .forEach(inp => {
      const v = (inp.value || "").trim();
      if (!v) return;
      const unit = inp.parentElement.classList.contains("input-unit")
        ? inp.parentElement.querySelector("span")?.textContent.trim() : "";
      parts.push(unit ? `${v} ${unit}` : v);
    });
  return parts.join(", ");
}

function fieldGroupLabel(fg) {
  const l = [...fg.children].find(c => c.tagName === "LABEL");
  return l ? l.textContent.replace(/\*/g, "").replace(/\s+/g, " ").trim() : "";
}

// Returnerar en lista med block: {type:"section"|"sub"|"row"|"villkor", ...}
function collectPdfBlocks(form) {
  const blocks = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (c.classList.contains("no-print") || c.classList.contains("hidden")) continue;
      if (c.id === "photoCategories" || c.classList.contains("infobox") || c.tagName === "BUTTON" || c.tagName === "HR") continue;
      if (c.tagName === "DETAILS" || c.id === "krockWrap") continue;
      if (c.classList.contains("section-header")) { blocks.push({ type: "section", text: c.textContent.trim() }); continue; }
      if (c.classList.contains("sub-header")) { blocks.push({ type: "sub", text: c.textContent.trim() }); continue; }
      if (c.classList.contains("anl-block")) { walk(c); continue; }
      if (c.classList.contains("tank-block")) {
        const rows = [];
        c.querySelectorAll(".field-group").forEach(fg => {
          const v = fieldGroupValue(fg);
          if (v) rows.push({ type: "row", label: fieldGroupLabel(fg), value: v });
        });
        if (rows.length) { blocks.push({ type: "sub", text: c.querySelector("h3")?.textContent.trim() || "" }, ...rows); }
        continue;
      }
      if (c.classList.contains("grid-2") || c.classList.contains("grid-3")) { walk(c); continue; }
      if (c.classList.contains("field-group")) {
        if (c.querySelector("#villkorAnlaggande")) { blocks.push({ type: "villkor" }); continue; }
        if (c.querySelector("#kontrollList")) { blocks.push({ type: "kontroll", n: 1 }); continue; }
        if (c.querySelector("#kontrollList2")) { blocks.push({ type: "kontroll", n: 2 }); continue; }
        if (c.querySelector("#sigPad, [name=datum_underskrift], [name=ovriga_kommentarer]")) continue; // kommer under Intygande
        const label = fieldGroupLabel(c);
        if (!label) continue;
        const value = fieldGroupValue(c);
        const required = !!c.querySelector(".req");
        if (value || required) blocks.push({ type: "row", label, value: value || "–" });
      }
    }
  };
  walk(form);
  // Ta bort rubriker som inte följs av något innehåll
  return blocks.filter((b, i) => b.type !== "section" || (blocks[i + 1] && blocks[i + 1].type !== "section"));
}

// ---------- Bilder ----------

async function blobToJpeg(blob, maxDim = 1200, quality = 0.75) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL("image/jpeg", quality), w: c.width, h: c.height };
}

async function collectPhotosForPdf() {
  await ensureSignedUrls(currentPhotos);
  const byCat = {};
  for (const p of currentPhotos) {
    const url = photoPublicUrl(p.storage_path);
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (res.ok) (byCat[p.category_key] ||= []).push(await blobToJpeg(await res.blob()));
    } catch (e) { console.warn("Foto kunde inte hämtas", e); }
  }
  for (const p of currentPendingPhotos) {
    try { (byCat[p.category_key] ||= []).push(await blobToJpeg(p.blob)); }
    catch (e) { console.warn("Lokalt foto kunde inte läsas", e); }
  }
  return byCat;
}

// Signaturen är en genomskinlig PNG; lägg den på vitt och gör JPEG (jsPDF:s PNG-läsare är känslig)
function signatureToJpeg(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0);
      resolve(c.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

// ---------- Själva PDF:en ----------

async function buildIntygPdf(onProgress) {
  const JsPDF = await loadJsPdf();
  const form = document.getElementById("certForm");
  const el = form.elements;
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  // PDF:ens inbyggda typsnitt saknar vissa tecken: riktigt minus blev ett citattecken
  const ren = t => Array.isArray(t) ? t.map(ren) : String(t).replace(/\u2212/g, "-").replace(/\u00ad/g, "")
    .replace(/≥\s*/g, "minst ").replace(/≤\s*/g, "högst ").replace(/\u00a0|\u202f/g, " ");
  const _text = doc.text.bind(doc), _split = doc.splitTextToSize.bind(doc);
  doc.text = (t, ...r) => _text(ren(t), ...r);
  doc.splitTextToSize = (t, ...r) => _split(ren(t), ...r);
  const W = 210, H = 297, M = 15, LW = 62, VX = M + LW + 3, VW = W - M - VX;
  const NAVY = [26, 58, 110], GOLD = [184, 147, 58], GREY = [110, 110, 110];
  let y = M;

  const ref = refString();
  const ensure = (h) => { if (y + h > H - 18) { doc.addPage(); y = M; } };

  // Rubrik
  doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.setTextColor(...NAVY);
  doc.text("Utförandeintyg", M, y + 6);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(60);
  doc.text("Enskild avloppsanläggning", M, y + 12);
  y += 17;
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.8); doc.line(M, y, W - M, y); y += 6;
  if (ref) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(0);
    doc.splitTextToSize(ref, W - 2 * M).forEach(line => { doc.text(line, M, y); y += 5.5; });
  }
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...GREY);
  doc.text(pdfStampel(), M, y); y += 6;

  // need = så mycket som måste få plats under rubriken, så att den aldrig står ensam längst ner
  const section = (t, need = 14) => {
    ensure(12 + need); y += 2;
    doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 7, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(255);
    doc.text(t.toUpperCase(), M + 3, y + 4.8); y += 10;
  };
  const sub = (t, need = 10) => {
    ensure(6 + need);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...NAVY);
    doc.text(t, M, y + 3.5); y += 6;
  };
  const row = (label, value) => {
    doc.setFontSize(9);
    const ll = doc.splitTextToSize(label, LW);
    const vl = doc.splitTextToSize(value, VW);
    const h = Math.max(ll.length, vl.length) * 4.2 + 1.6;
    ensure(h);
    doc.setFont("helvetica", "normal"); doc.setTextColor(...GREY); doc.text(ll, M, y + 3.2);
    doc.setTextColor(0); doc.text(vl, VX, y + 3.2);
    y += h;
    doc.setDrawColor(225); doc.setLineWidth(0.2); doc.line(M, y - 0.8, W - M, y - 0.8);
  };
  const villkor = () => {
    if (el.beslut_filnamn.value) {
      const d = (el.beslut_inlast.value || "").slice(0, 10);
      row("Tillståndsbeslut", `${el.beslut_filnamn.value}${d ? `, uppladdat ${d}` : ""}${el.beslut_path.value ? " (sparat i systemet)" : ""}`);
    }
    const list = getVillkor().filter(v => v.grupp === "anlaggande");
    if (!list.length) {
      row("Villkor för anläggandet", el.villkor_last_manuellt.checked
        ? "Bekräftat manuellt: villkoren i tillståndsbeslutet är lästa och uppfyllda." : "–");
      return;
    }
    sub("Villkor för anläggandet");
    list.forEach(v => {
      const info = typeof isInfoVillkor === "function" && isInfoVillkor(v);
      const done = v.ok || isInlamningsVillkor(v);
      const mark = info ? "Information ur beslutet" : isInlamningsVillkor(v) ? "Uppfylls genom detta intyg" : (v.ok ? "Uppfyllt" : "EJ AVBOCKAT");
      doc.setFontSize(9);
      const lines = doc.splitTextToSize(`${v.nr}. ${v.text}`, W - 2 * M - 8);
      const h = lines.length * 4.2 + 6;
      ensure(h);
      const okColor = info ? GREY : done ? [30, 110, 60] : [180, 40, 40];
      doc.setFont("helvetica", "bold"); doc.setTextColor(...okColor);
      doc.text(info ? "i" : done ? "OK" : "!", M, y + 3.2);
      doc.text(mark, M + 8, y + 3.2);
      doc.setFont("helvetica", "normal"); doc.setTextColor(0);
      doc.text(lines, M + 8, y + 7.4);
      y += h;
      doc.setDrawColor(225); doc.setLineWidth(0.2); doc.line(M, y - 0.8, W - M, y - 0.8);
    });
  };

  const kontroll = (n = 1) => {
    const list = currentKontrollpunkter(n);
    const st = getKontrollState(n);
    const S = ANL_SLOT[n];
    const m = anlModell(el[S.fab].value, el[S.mod].value);
    sub("Kontrollpunkter enligt installationsanvisningen");
    if (m || utanNyTank(n)) {
      const kalla = document.getElementById(S.kalla).textContent.replace(/^Källa: /, "") || m.kalla;
      doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(...GREY);
      doc.splitTextToSize(utanNyTank(n) ? kalla : `Källa: ${kalla}`, W - 2 * M).forEach(l => { ensure(4); doc.text(l, M, y + 3); y += 4; });
      y += 1;
    }
    list.forEach(k => {
      const s = st[k.id];
      const mark = s === "ok" ? "Utfört" : s === "na" ? "Ej aktuellt" : "EJ AVBOCKAT";
      const col = s === "ok" ? [30, 110, 60] : s === "na" ? GREY : [180, 40, 40];
      doc.setFontSize(9);
      const lines = doc.splitTextToSize(k.text, W - 2 * M - 26);
      const h = lines.length * 4.2 + 1.6;
      ensure(h);
      doc.setFont("helvetica", "bold"); doc.setTextColor(...col); doc.text(mark, M, y + 3.2);
      doc.setFont("helvetica", "normal"); doc.setTextColor(0); doc.text(lines, M + 26, y + 3.2);
      y += h;
      doc.setDrawColor(225); doc.setLineWidth(0.2); doc.line(M, y - 0.8, W - M, y - 0.8);
    });
  };

  // Krockar med förklaring hör till Utförande, precis före fotona
  const krockar = () => {
    const lista = findKrockar(), svar = _json(el.krockar_json.value);
    if (!lista.length) return;
    sub("Avvikelser med entreprenörens förklaring");
    lista.forEach(k => row(k.text, (svar[k.id] || "").trim() || "EJ FÖRKLARAT"));
  };

  for (const b of collectPdfBlocks(form)) {
    if (b.type === "section") section(b.text);
    else if (b.type === "sub") sub(b.text);
    else if (b.type === "row") row(b.label, b.value);
    else if (b.type === "villkor") villkor();
    else if (b.type === "kontroll") kontroll(b.n || 1);
  }

  krockar();

  // Foton
  onProgress && onProgress("Hämtar foton…");
  const photos = await collectPhotosForPdf();
  const cats = PHOTO_CATEGORIES.flatMap(g => g.items.map(i => ({ ...i, group: g.group })))
    .filter(i => photos[i.key] && photos[i.key].length);
  pdfAntalFoton = cats.reduce((n, c) => n + photos[c.key].length, 0);
  if (cats.length) {
    const colW = (W - 2 * M - 6) / 2;
    const bildH = i => Math.min(95, colW * i.h / i.w);
    section("Fotodokumentation", 12 + bildH(photos[cats[0].key][0]));
    for (const cat of cats) {
      sub(cat.label, 5 + bildH(photos[cat.key][0]));
      let col = 0, rowH = 0;
      for (const img of photos[cat.key]) {
        let w = colW, h = colW * img.h / img.w;
        if (h > 95) { h = 95; w = h * img.w / img.h; }
        if (col === 0) ensure(h + 4);
        doc.addImage(img.data, "JPEG", M + col * (colW + 6), y, w, h);
        rowH = Math.max(rowH, h);
        col++;
        if (col === 2) { y += rowH + 4; col = 0; rowH = 0; }
      }
      if (col) y += rowH + 4;
    }
  }

  // Övrigt och underskrift
  const sigNeed = 52;
  section("Intygande");
  row("Övriga kommentarer / avvikelser", (el.ovriga_kommentarer.value || "").trim() || "–");
  ensure(sigNeed); // namn, datum och underskrift hålls ihop på samma sida
  const namn = [el.fornamn.value, el.efternamn.value].filter(Boolean).join(" ");
  row("Intygas av", [namn, el.firma.value].filter(Boolean).join(", ") || "–");
  row("Datum", el.datum_underskrift.value || "–");
  const sigSrc = currentSignatureData();
  const sig = sigSrc ? await signatureToJpeg(sigSrc) : null;
  if (sigSrc && !sig) throw new Error("Underskriften kunde inte läsas.");
  if (sig) {
    ensure(32);
    doc.setFontSize(9); doc.setTextColor(...GREY); doc.text("Underskrift", M, y + 4);
    const bild = doc.getImageProperties(sig), r = bild.height / bild.width;
    const sh = Math.min(28, 70 * r), sw = sh / r; // bildens egna proportioner, inte rutans på den här skärmen
    doc.addImage(sig, "JPEG", VX, y, sw, sh);
    y += sh + 2; doc.setDrawColor(150); doc.line(VX, y, VX + sw, y); y += 4;
  }

  // Sidfot på alla sidor
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...GREY);
    doc.text((ref ? `Utförandeintyg – ${ref}` : "Utförandeintyg") + (arLast() ? ` · ${kontrollkod(currentCertificate.content_hash)}` : ""), M, H - 8);
    doc.text(`Sida ${i} av ${n}`, W - M, H - 8, { align: "right" });
  }
  return doc.output("blob");
}

// Låst intyg: serverns tid och kontrollkod. Annars enhetens klocka, och då ska det synas att intyget inte är låst.
function pdfStampel() {
  const c = currentCertificate;
  if (arLast()) return `Låst ${lasTid(c.locked_at)} · Version ${c.version} · Kontrollkod ${kontrollkod(c.content_hash)}`;
  return `Skapat ${new Date().toLocaleString("sv-SE").slice(0, 16)}${lasningFinns ? " · Ej låst" : ""}`;
}

function pdfFileName() {
  const ref = refString().replace(/:/g, "-").replace(/[\\/?%*|"<>]/g, "").replace(/\s*–\s*/g, " ");
  return (ref ? `Utförandeintyg ${ref}` : "Utförandeintyg").replace(/\s+/g, " ").trim() + ".pdf";
}

// ---------- Knappar ----------

function setPdfStatus(msg, isError) {
  const s = document.getElementById("pdfStatus");
  s.textContent = msg;
  s.style.color = isError ? "var(--danger)" : "";
}

function resetGeneratedPdf() {
  if (generatedPdf) URL.revokeObjectURL(generatedPdf.url);
  generatedPdf = null;
  const share = document.getElementById("btnSharePdf");
  if (share) share.classList.add("disabled");
  const dl = document.getElementById("pdfDownload");
  if (dl) dl.classList.add("hidden");
  if (document.getElementById("pdfStatus")) setPdfStatus("");
}

function visaPdf(blob, status) {
  resetGeneratedPdf();
  const name = pdfFileName();
  generatedPdf = { file: new File([blob], name, { type: "application/pdf" }), url: URL.createObjectURL(blob), name };
  const dl = document.getElementById("pdfDownload");
  dl.href = generatedPdf.url; dl.download = name; dl.classList.remove("hidden");
  document.getElementById("btnSharePdf").classList.remove("disabled");
  setPdfStatus(`${status}: ${name} (${(blob.size / 1024 / 1024).toFixed(1)} MB). Tryck på "Dela till mejl".`);
}

// Låst intyg: hämta den sparade PDF:en, eller bygg och spara den första gången.
// Den som en gång är sparad byggs aldrig om, så det är alltid exakt samma fil.
async function lastPdf() {
  const c = currentCertificate;
  const kvar = () => { if (!currentCertificate || currentCertificate.id !== c.id) throw new Error("avbruten"); };
  const hamta = async (path) => {
    const { data, error } = await sb.storage.from(PHOTO_BUCKET).download(path);
    if (error) throw new Error("Den sparade PDF:en kunde inte hämtas. Försök igen när du har nät.");
    return data;
  };
  if (c.pdf_path) { const b = await hamta(c.pdf_path); kvar(); return b; }

  const avvik = lastAvvikelser();
  if (avvik.length) throw new Error(`Formuläret visar inte samma svar som det låsta intyget (${avvik.join(", ")}). Kontakta info@avloppinorr.se.`);
  const antal = currentPhotos.length;
  const blob = await buildIntygPdf(setPdfStatus);
  kvar();
  if (!("pdf_path" in c)) return blob; // databasen saknar migration 011
  if (pdfAntalFoton !== antal) throw new Error("Alla foton kunde inte hämtas, så PDF:en sparades inte. Försök igen.");
  setPdfStatus("Sparar PDF:en…");
  const path = `${c.org_id}/${c.id}/intyg_${Date.now()}.pdf`;
  const { error: e1 } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "application/pdf" });
  if (e1) throw new Error("PDF:en kunde inte sparas: " + e1.message);
  const { data, error: e2 } = await sb.rpc("save_certificate_pdf", { p_id: c.id, p_path: path });
  if (e2) {
    await sb.storage.from(PHOTO_BUCKET).remove([path]).catch(() => {});
    throw new Error("PDF:en kunde inte sparas: " + e2.message);
  }
  kvar();
  currentCertificate = data;
  if (data.pdf_path === path) return blob;
  // En annan enhet hann före: använd den sparade och städa bort vår
  await sb.storage.from(PHOTO_BUCKET).remove([path]).catch(() => {});
  const sparad = await hamta(data.pdf_path); kvar();
  return sparad;
}

async function onCreatePdf() {
  const last = arLast(), id = currentCertificate && currentCertificate.id;
  // Ett ofullständigt intyg ska inte kunna skickas till kommunen. Ett låst är redan kontrollerat.
  if (!last) {
    const { problems, missingGroups } = findMissing();
    if (!showMissing(problems, missingGroups, "Att skapa PDF:en till kommunen")) return;
  }
  const btn = document.getElementById("btnCreatePdf");
  if (btn.classList.contains("disabled")) return;
  btn.classList.add("disabled");
  setPdfStatus(last && currentCertificate.pdf_path ? "Hämtar PDF:en…" : "Skapar PDF…");
  try {
    const blob = last ? await lastPdf() : await buildIntygPdf(setPdfStatus);
    visaPdf(blob, last && currentCertificate.pdf_path ? "PDF:en är sparad med intyget" : "PDF klar");
  } catch (e) {
    if (e.message !== "avbruten") { console.error(e); setPdfStatus("Kunde inte skapa PDF: " + e.message, true); }
  } finally {
    btn.classList.remove("disabled");
    // Bytte användaren till ett annat låst intyg under tiden får det sin tur
    if (arLast() && currentCertificate.id !== id) sakraPdf();
  }
}

// Ett låst intyg utan sparad PDF får den så snart det öppnas med nät
function sakraPdf() {
  if (arLast() && currentCertificate.pdf_path === null && navigator.onLine) onCreatePdf();
}

async function onSharePdf() {
  if (!generatedPdf) { alert("Tryck på \"Skapa PDF\" först."); return; }
  const el = document.getElementById("certForm").elements;
  const to = (el.kommun_epost.value || "").trim();
  const subject = `Utförandeintyg – ${refString()}`;
  const body = kommunMailBody();

  // Mottagaren kan inte fyllas i via delning, så lägg den i urklipp
  if (to && navigator.clipboard) { try { await navigator.clipboard.writeText(to); } catch {} }

  const data = { files: [generatedPdf.file], title: subject, text: body };
  if (navigator.canShare && navigator.canShare({ files: data.files })) {
    try {
      await navigator.share(data);
      setPdfStatus(to ? `Delad. Mottagaren ${to} ligger i urklipp om den inte redan står i Till-fältet.` : "Delad.");
    } catch (e) {
      if (e.name !== "AbortError") setPdfStatus("Delningen misslyckades: " + e.message, true);
    }
  } else {
    // Dator eller webbläsare utan fildelning: ladda ner PDF:en och öppna mejlet
    document.getElementById("pdfDownload").click();
    updateKommunMail();
    location.href = document.getElementById("btnMailKommun").href;
    setPdfStatus("PDF:en är nedladdad. Bifoga den i mejlet som öppnades.");
  }
}
