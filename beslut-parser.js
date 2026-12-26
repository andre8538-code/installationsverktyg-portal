// Läser ut uppgifter ur ett tillståndsbeslut för enskilt avlopp:
// ärende- och beslutsnummer, datum, fastighet, sökande, handläggare,
// kommunens e-post, anläggning och villkoren. Varje villkor får en typ
// (larm, ventilation, grundvattenrör …) och vem som ansvarar för det
// (entreprenör eller fastighetsägare), eftersom samma villkor har olika
// nummer i olika kommuners beslut.
//
// Testad mot beslut från Umeå, Luleå, Piteå, Gävle och Haparanda.
// Hittas inte allt fylls resten i för hand – inläsningen stoppar aldrig.

// ---------- Från PDF till rader ----------

// Sätter ihop textbitarna på en rad: mellanslag bara där det finns ett glapp på sidan
function _joinRow(items) {
  let out = "";
  items.forEach((it, i) => {
    // Liten 2/3 direkt efter "m" är m²/m³; annars är det en vanlig siffra i mindre stil
    if (it._upphojd) it.str = /m\s*$/.test(out) ? (it.str.trim() === "3" ? "³" : "²") : it.str.trim();
    if (i > 0) {
      const p = items[i - 1];
      const gap = it.transform[4] - (p.transform[4] + (p.width || 0));
      const fs = Math.abs(it.transform[3]) || 10;
      if (gap > fs * 0.12 && !out.endsWith(" ") && !it.str.startsWith(" ")) out += " ";
    }
    out += it.str;
  });
  return out.replace(/\s+([³²])/g, "$1").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
}

// doc = ett pdf.js-dokument. Returnerar [{page, text}] rad för rad.
async function beslutLinesFromPdf(doc) {
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items.filter(i => i.str && i.str.trim());
    const hs = items.map(i => Math.abs(i.transform[3])).sort((a, b) => a - b);
    const normal = hs[Math.floor(hs.length / 2)] || 10;
    const rows = [];
    for (const it of items) {
      // Upphöjda 2/3 (m², m³) är mindre och ligger lite högre – behandla som tecken på raden
      if (Math.abs(it.transform[3]) < normal * 0.8 && /^[23]$/.test(it.str.trim())) it._upphojd = true;
      const y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) <= 5);
      if (!row) { row = { y, items: [] }; rows.push(row); }
      row.items.push(it);
    }
    rows.sort((a, b) => b.y - a.y).forEach(r =>
      lines.push({ page: p, text: _joinRow(r.items.sort((a, b) => a.transform[4] - b.transform[4])) }));
  }
  return lines;
}

// ---------- Hjälpare ----------

// Radbrytning med avstavning: "tillver-" + "karens" → "tillverkarens", men "Tak-" + "och" behålls
function _joinWrapped(a, b) {
  if (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b) && !/^(och|eller|samt)\b/.test(b)) return a.slice(0, -1) + b;
  return a ? a + " " + b : b;
}

const _normKey = t => t.replace(/\d+\s*\(\d+\)|Sid\S*\s*\(\d+\)|\d+\(\d+\)|\b\d{4}-\d{2}-\d{2}\b/g, "#").replace(/\s+/g, " ").trim();

// Sidhuvuden och sidfötter som inte ska blandas in i villkoren
const _NOISE = [/^UMEÅ KOMMUN$/i, /^Umeå kommun Besöksadress/i, /^Miljö- och hälsoskydd Tel/i, /^Postadress/i,
  /^Miljö- och hälsoskyddsnämnden Datum/i, /^\d{4}-\d{2}-\d{2} \S+$/, /^\d{1,2}$/, /^DELEGATIONSBESLUT/i,
  /^Sida \d+ av \d+$/i, /^Expedierad /i, /^Beslut$/, /^\d{4}-\d{2}-\d{2}$/, /^[A-ZÅÄÖ][a-zåäö]{0,4}-\d{4}-\d+(:\d*)?$/,
  /^POSTADRESS/, /^\d+\.[\dA-Z]+(\.[\dA-Z]+)*\.v\d+$/, /www\.|INTERNETADRESS|Bangårdsgatan|Org nummer|^\d{3} \d{2} \S+ DIREKT|^Avdelning miljö och bygg$/,
  /^Handlingen är upprättad/i, /^Datum Ärendenummer$/i, /^Dnr:? \S+:?$/];

function _cleanLines(lines) {
  const pages = new Set(lines.map(l => l.page)).size;
  const seen = new Map();
  for (const l of lines) {
    const k = _normKey(l.text);
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k).add(l.page);
  }
  return lines.filter(l => {
    if (_NOISE.some(r => r.test(l.text))) return false;
    // Rader som återkommer på flera sidor är sidhuvud eller sidfot
    if (pages > 1 && seen.get(_normKey(l.text)).size >= 2 && l.text.length < 120) return false;
    return true;
  }).map(l => l.text);
}

function _label(L, re) {
  for (let i = 0; i < L.length; i++) { const m = L[i].match(re); if (m) return { v: m[1].trim(), i }; }
  return null;
}

// ---------- Villkor ----------

const _STOP = /^(Giltighetstid|Bakgrund|Redogörelse för ärendet|Motiv för beslut|Skäl för beslut|Lagstöd|Laghänvisning|Beskrivning av ärendet|Handlingar kopplade till tillståndet|Avgift|Upplysningar|Information|Kontakta Miljö|Enligt 19 §|Detta beslut kan|Beslutet om avgift|Hur man överklagar)\b/i;
const _START = /(följande villkor|nedanstående villkor|följande försiktighetsmått|Villkor för anläggandet)/i;

function _parseVillkorList(clean) {
  const out = [];
  let on = false, style = null, del = "okänd", cur = null, startNr = null, prev = "";
  for (const t of clean) {
    if (!on) {
      if (_START.test(prev + " " + t)) {
        on = true;
        if (/Villkor för anläggandet/i.test(t)) del = "anläggande";
        const m = t.match(/^(\d{1,2})\.\s/); if (m) startNr = +m[1]; // Piteå: "2. Förena beslutet med följande villkor:"
      }
      prev = t;
      continue;
    }
    if (/^Villkor för (driften|skötsel)/i.test(t)) { del = "drift"; style = null; cur = null; continue; }
    if (/^Villkor för anläggandet/i.test(t)) { del = "anläggande"; continue; }
    if ((_STOP.test(t) && t.length < 60) || /beslutar att debitera/i.test(t)) break;
    const num = t.match(/^(\d{1,2})\.\s+(.*)/), let_ = t.match(/^([a-h])[.)]\s+(.*)/);
    if (!style) style = let_ && !num ? "letter" : "num";
    if (style === "letter" && num && startNr !== null) break; // nästa punkt i beslutet, inte ett villkor
    const m = style === "num" ? num : let_;
    if (m) { cur = { nr: m[1], del, text: m[2] }; out.push(cur); }
    else if (cur) cur.text = _joinWrapped(cur.text, t);
  }
  return out;
}

// Villkoren klassas på innehåll. Ordningen spelar roll – första träff vinner.
const VILLKOR_TYPER = [
  ["utforandeintyg", /utförandeintyg|entreprenörsrapport/i, "admin"],
  ["utformning", /ska bestå av:/i, "entreprenör"],
  ["kontrollbrunn", /kontrollbrunn/i, "entreprenör"],
  ["anvisning", /läggningsanvisning|ska installeras.{0,80}enligt tillverkarens|installationsanvisning.{0,40}ska följas/i, "entreprenör"],
  ["serviceavtal", /giltigt avtal|avtal om (årlig, )?fackmannamässig|^service och uppföljning|serviceprotokoll/i, "fastighetsägare"],
  ["besiktning", /besiktas/i, "fastighetsägare"],
  ["egenkontroll", /(?<!\()egenkontroll(?!\))|regelbundet kontrollera|underhålla avloppsanläggningen|skötas och underhållas|drift- och underhållsinstruktion|ska dokumenteras|dokumentation från/i, "fastighetsägare"],
  ["avvikelse", /avvikelser? från (detta beslut|tillståndet)|avviker från tillståndet/i, "entreprenör"],
  ["informera", /ska informeras om detta beslut/i, "entreprenör"],
  ["fackmanna", /fackmannamässigt|sakkunnig/i, "entreprenör"],
  ["placering", /placeras som situationsplanen|(placeras|utföras|anläggas).{0,60}enligt|enligt (inlämnade|bifogade|inkommen)|dimensioneras och utföras/i, "entreprenör"],
  ["ventilation", /ventileras|ventilation|luftas över tak/i, "entreprenör"],
  ["grundvattenror", /grundvattenrör/i, "entreprenör"],
  ["gv_avstand", /grundvattenytan|grundvattennivå/i, "entreprenör"],
  ["frysrisk", /frysrisk/i, "entreprenör"],
  ["luftningsror", /luftningsrör|inspektionsrör/i, "entreprenör"],
  ["larm", /larm/i, "entreprenör"],
  ["tak_dranvatten", /dränvatten|dräneringsvatten|dagvatten|ovidkommande vatten/i, "entreprenör"],
  ["allt_spillvatten", /allt spillvatten/i, "entreprenör"],
  ["nivaer", /schaktbotten|spridarröret till befintlig markyta|tjockleken av lagret/i, "entreprenör"],
  ["anslutning", /får (ej|inte) kopplas|får kopplas till/i, "entreprenör"],
  ["utformning", /typgodkänd/i, "entreprenör"],
  ["utformning", /våtvolym|volym på minst|yta om minst|grusyta|CE-märkt|biomoduler|gruslager|infiltrationsbädd med|ska avledas till|ska ledas till|ska pumpas till|ska anläggas med/i, "entreprenör"],
  ["filterbyte", /filtret ska bytas/i, "fastighetsägare"],
  ["reningskrav", /skyddsnivå|reduktion|reducera/i, "fastighetsägare"],
  ["fallningskemikalie", /fällningskemikalie|flockningsmedel|fällningsmedel/i, "fastighetsägare"],
  ["slamtomning", /slamtömning|tömma slamavskiljaren/i, "fastighetsägare"],
  ["vaxtlighet", /växtlighet|träd (eller|och) buskar|växter\/träd|rötter|rotinträngning/i, "fastighetsägare"],
  ["fordon", /fordon|belastningar från/i, "fastighetsägare"],
  ["kemikalier", /kemikalier/i, "fastighetsägare"],
  ["belastning", /ska rena avloppsvatten|endast belastas|snålspolande/i, "fastighetsägare"],
  ["andringar", /ändringar/i, "fastighetsägare"],
  ["driftstorning", /strömavbrott|driftstörning/i, "fastighetsägare"],
  ["handlingar", /tillgängligt hos|överlåtelse/i, "fastighetsägare"],
];

const _KOMMUN_DOMAN = { umea: "Umeå", lulea: "Luleå", pitea: "Piteå", gavle: "Gävle", haparanda: "Haparanda",
  skelleftea: "Skellefteå", vannas: "Vännäs", nordmaling: "Nordmaling", robertsfors: "Robertsfors", bjurholm: "Bjurholm", vindeln: "Vindeln" };

// "VÄSTRA PARKGATAN 13" → "Västra Parkgatan 13"; blandad skrift lämnas som den är
function _titel(t) {
  if (!t || t !== t.toUpperCase()) return t || "";
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (x, a, b) => a + b.toUpperCase());
}

// "Lövnäsvägen 11A, 817 94 Axmar" / "Råne Fällträsk 456, Niemisel" / "Fritidsvägen 81"
function _splitAdress(a) {
  const out = { linje1: "", postnr: "", stad: "" };
  if (!a) return out;
  const parts = a.split(",").map(x => x.trim()).filter(Boolean);
  out.linje1 = _titel(parts[0] || "");
  const rest = parts.slice(1).join(" ");
  const pm = rest.match(/(\d{3} ?\d{2})\s*(.*)/);
  if (pm) { out.postnr = pm[1].replace(/\s/g, ""); out.stad = _titel(pm[2]); }
  else if (rest) out.stad = _titel(rest);
  return out;
}

// Uppgifter som kommunen har i sin egen intygsblankett men inte skriver i beslutet
const KOMMUN_KANT = {
  "Skellefteå": {
    epost: "bygg-ochmiljo.namnden@skelleftea.se",
    fotokravSluten: ["översiktlig bild över den slutna tankens placering, enligt situationsplanen", "kringfyllnad", "larm", "extremt snålspolande toalett"],
  },
};

// ---------- Huvudfunktion ----------

function parseBeslutLines(lines) {
  const res = {
    arendenr: "", beslutsnr: "", beslutsdatum: "", fastighet: "", sokande: "", adress: "",
    agare: { namn: "", linje1: "", postnr: "", stad: "" },          // adressat/fastighetsägare och dennes postadress
    fastighetsadress: { linje1: "", postnr: "", stad: "" },          // där avloppet ligger
    kommun: "", kommun_epost: "", handlaggare: "", handlaggare_epost: "", anlaggning: "",
    villkor: [], atagandenIText: [], fotokrav: [], varningar: [], forslag: {}, fakta: {},
  };
  if (!lines || !lines.length) return res;
  const L = lines.map(l => l.text);
  const clean = _cleanLines(lines);
  const text = clean.reduce((a, t) => _joinWrapped(a, t), "");
  const all = L.join(" ");
  const after = re => { const i = L.findIndex(t => re.test(t)); return i >= 0 ? L[i + 1] || "" : ""; };
  let m;

  // Nummer och datum. Umeå/Piteå: rubrikrad följd av värden. Luleå/Gävle/Haparanda: ett diarienummer.
  if ((m = after(/^Datum\s+Ärende(nr|nummer)$/i).match(/(\d{4}-\d{2}-\d{2})\s+(\S+)/))) { res.beslutsdatum = m[1]; res.arendenr = m[2]; }
  if (!res.arendenr && (m = after(/^Beslut\s+Diarienummer$/i).match(/(\d{4}-\d{2}-\d{2})\s+(\d{4}[.-]\d+)/))) { res.beslutsdatum = m[1]; res.arendenr = m[2]; }
  if ((m = after(/^Beslutsnr\s+Fastighet/i).match(/(\d{4}-\d+(?:\s?rev\w*)?)\.?\s+(.+)/i))) { res.beslutsnr = m[1]; res.fastighet = m[2].trim(); } // "2025-123rev."
  if (!res.beslutsnr && (m = all.match(/Beslutsnummer:?\s*(\d{4}-\d+)/i))) res.beslutsnr = m[1];
  if (!res.arendenr) {
    const dnr = [...all.matchAll(/Dnr:?\s*([A-ZÅÄÖ][A-Za-zåäö]{0,4}-\d{4}-\d+(?::\d+)?)/g)].map(x => x[1]).sort((a, b) => b.length - a.length)[0]
      || (all.match(/\b([A-ZÅÄÖ][a-zåäö]{0,4}-\d{4}-\d+)\b/) || [])[1];
    if (dnr) res.arendenr = dnr;
  }
  if (!res.beslutsnr && res.arendenr) {
    res.beslutsnr = res.arendenr;
    res.varningar.push("Beslutet har bara ett diarienummer – det används som både ärende- och beslutsnummer.");
  }
  if (!res.beslutsdatum && (m = L.slice(0, 15).join(" ").match(/\b(\d{4}-\d{2}-\d{2})\b/))) res.beslutsdatum = m[1];

  // Fastighet, sökande och adress
  const fb = _label(L, /^Fastighet(?:sbeteckning)?:\s*(.+)/i);
  if (!res.fastighet && fb) res.fastighet = fb.v;
  if (!res.fastighet && (m = text.match(/på fastigheten ([A-ZÅÄÖ][A-ZÅÄÖa-zåäö-]*(?: [A-ZÅÄÖa-zåäö-]+)? \d+:\d+)/))) res.fastighet = m[1];
  const ai = L.findIndex(t => /^Adressat för beslut:/i.test(t));
  if (ai >= 0) {
    let a = L[ai].replace(/^Adressat för beslut:\s*/i, "");
    if (/\d{3} ?\d{2}$/.test(a) && /^[A-ZÅÄÖ][a-zåäö]+\.?$/.test(L[ai + 1] || "")) a += " " + L[ai + 1];
    res.sokande = a.replace(/\.$/, "");
  }
  const sk = _label(L, /^(?:Sökande|Verksamhetsutövare):\s*(.+)/i);
  if (!res.sokande && sk) {
    let v = sk.v, j = sk.i + 1;
    while (j < L.length && j < sk.i + 3 && !/:/.test(L[j]) && !/^Beslut$/.test(L[j])) v += " " + L[j++];
    res.sokande = v.replace(/\s+/g, " ");
  }
  if (!res.sokande && (m = text.match(/Sökande(?: är|,) ([A-ZÅÄÖ][\wåäö]+(?: [A-ZÅÄÖ][\wåäö]+)+)/))) res.sokande = m[1];
  const ad = _label(L, /^(?:Fastighetsadress|Besöksadress|Adress):\s*(.+)/);
  if (ad) res.adress = ad.v;
  if (!res.adress && (m = text.match(/med adress ([^,.]+?\d+\s?[A-Za-z]?)(?:,|\s+anlägga|\.)/))) res.adress = m[1].trim(); // Umeå
  res.fastighetsadress = _splitAdress(res.adress);

  // Adressaten (fastighetsägaren) står med namn, gata och postnummer + ort i brevhuvudet
  const pi = L.slice(0, 30).findIndex(t => /^\d{3} ?\d{2} [A-ZÅÄÖa-zåäö]/.test(t) && !/DIREKT|Postadress/i.test(t));
  if (pi >= 2) {
    const pm = L[pi].match(/^(\d{3} ?\d{2}) (.+)$/);
    res.agare = { namn: L[pi - 2], linje1: L[pi - 1], postnr: pm[1].replace(/\s/g, ""), stad: _titel(pm[2]) };
    if (/kommun|nämnd|inspektör|^\d/i.test(res.agare.namn)) res.agare.namn = "";
  }
  if (!res.agare.namn && res.sokande) res.agare.namn = res.sokande.split(/,|\s\(| via ombud/)[0].trim();
  if (res.agare.linje1) res.agare.linje1 = _titel(res.agare.linje1);
  // Bor ägaren på fastigheten finns postnummer och ort i brevhuvudet
  const fa = res.fastighetsadress;
  if (fa.linje1 && res.agare.linje1 && fa.linje1.toLowerCase() === res.agare.linje1.toLowerCase()) {
    if (!fa.postnr) fa.postnr = res.agare.postnr;
    if (!fa.stad) fa.stad = res.agare.stad;
  }

  // Anläggning
  const ANL = [/Tillståndet avser (?:ett |en )?(.+?)\.\s/, /Avloppsanläggningen utgörs av (.+?)\.\s/, /anlägga (en sluten tank[^.]*?) för/,
    /ska (?:av)?ledas till (en [^.]+?)\./, /ansökt om inrättande av en avloppsanläggning, ([^.]+?) med ansluten/i,
    /Anläggningen ska bestå av: (.+?) \d+\./, /anlägga (en enskild avloppsanläggning med [^.]+?) för/];
  for (const re of ANL) {
    if ((m = text.match(re))) { res.anlaggning = m[1].replace(/•\s*/g, "").replace(/,$/, "").replace(/\s+/g, " ").trim(); break; }
  }

  // Kommun, e-post och handläggare
  if ((m = text.match(/(miljoochhalsoskydd@umea\.se)/i) || all.match(/\b((?:miljo|miljobygg|miljo-bygg|bygg|samhallsbyggnad)[\w.-]*@[\w-]+\.se)\b/i))) res.kommun_epost = m[1].toLowerCase();
  const dom = (res.kommun_epost.match(/@([\w-]+)\.se$/) || [])[1];
  if (dom && _KOMMUN_DOMAN[dom]) res.kommun = _KOMMUN_DOMAN[dom];
  if (!res.kommun && (m = all.match(/\b([A-ZÅÄÖ][a-zåäö]+) (?:kommun|stad)\b/))) res.kommun = m[1];
  const fs = clean.findIndex(t => /^För miljö- och hälsoskyddsnämnden/i.test(t));
  if (fs >= 0) res.handlaggare = `${clean[fs + 1]}, ${clean[fs + 2]}`;
  const hl = _label(L, /^Handläggare:\s*(.+)/i) || _label(L, /upprättad\/beslutad av (.+)/i);
  if (!res.handlaggare && hl) res.handlaggare = hl.v;
  if (!res.handlaggare) { const i = L.findIndex(t => /^(Miljöinspektör|Miljö- och hälsoskyddsinspektör)$/i.test(t)); if (i > 0) res.handlaggare = `${L[i - 1]}, ${L[i]}`; }
  if ((m = all.match(/\b([a-zåäö]+\.[a-zåäö.]+@(?!gmail|hotmail|live|outlook)[\w-]+\.se)\b/i) || text.match(/e-post ([\w.]+@[\w-]+\.se)/i))) res.handlaggare_epost = m[1];

  // Befintlig slamavskiljare som ska användas igen. Söks i hela texten: ibland står "befintlig"
  // bara i bakgrunden och inte i själva beslutsmeningen.
  const BEF = /[Bb]efintliga?\s+(?:([A-ZÅÄÖ][\wåäöÅÄÖ-]+)\s+)?slamavskiljare/;
  const bort = /tas ur bruk|tas bort|grävs (?:upp|bort)|fylls igen|ersätt|byts ut|skrotas|avvecklas|slopas|inte (?:användas|återanvändas)/i;
  const kvar = /avser|återanvänd|användas|ingå|behåll|täthetskontroll/i;
  const befM = text.split(/\.\s+/).filter(x => BEF.test(x) && kvar.test(x) && !bort.test(x));
  let befintligSa = null;
  if (befM.length) {
    const volym = [...befM, text].map(x => x.match(/slamavskiljaren?\s+med\s+våtvolym(?:en)?\s*(?:på\s*)?(\d+(?:[.,]\d+)?)\s*m/i)).find(Boolean);
    befintligSa = {
      fabrikat: befM.map(x => x.match(BEF)[1]).find(Boolean) || "",
      vatvolym: volym ? volym[1].replace(",", ".") : "",
      extratank: befM.some(x => /i serie|extratank|extra tank|kompletteras med/i.test(x)),
    };
  }

  // Uppgifter att jämföra intyget med. Bara det som står i själva beslutet eller beskrivningen;
  // null = beslutet säger inget säkert, och då jämförs inget.
  const start = text.search(/beslutar|lämnar tillstånd|Tillståndet avser/i);
  const huvud = start < 0 ? "" : text.slice(start, start + 1500).split(/följande villkor|Villkor för/i)[0];
  const wc = /toalettvatten|vattentoalett|\bWC\b/i.test(huvud), bdtH = /bad-, disk|\bBDT\b/i.test(huvud);
  const ytM = huvud.match(/(\d+(?:[.,]\d+)?)\s*m[²2]\s+(?:stor\s+)?(?:infiltrations|bädd|markbädds)\s*yta/i)
    || huvud.match(/(?:infiltrations|bädd|markbädds)yta\s+(?:på|om)\s+(?:minst\s+|ca\.?\s+|cirka\s+)*(\d+(?:[.,]\d+)?)\s*m[²2]/i);
  res.fakta = {
    pump: /pumpas (?:efter|till|vidare)|pumpstation|pumpbrunn/i.test(text) || /\bpump\b/i.test(huvud) ? true : null,
    wc: wc ? true : bdtH ? false : null,
    yta: ytM ? +ytM[1].replace(",", ".") : null,
  };

  // Förslag på delanläggningar: sluten tank för WC och/eller separat BDT-anläggning
  res.forslag = {
    befintligSa,
    slutenTank: /sluten tank/i.test(text),
    bdt: /(anmälan|anmäldes|även inrätta)[^.]{0,200}(bad-, disk-,? och tvättvatten|\bBDT\b)/i.test(text),
  };

  // Villkor med typ, ansvar och grupp (anläggande = entreprenören bockar av, drift = fastighetsägaren)
  const used = new Set();
  _parseVillkorList(clean).forEach(v => {
    const hit = VILLKOR_TYPER.find(([, re]) => re.test(v.text));
    const ansvar = hit ? hit[2] : "okänt";
    // Villkor som entreprenören utför (t.ex. larm, tak- och dränvatten) hamnar under anläggandet
    // även när kommunen har lagt dem under driften – annars bockas de aldrig av.
    const grupp = (ansvar === "entreprenör" || ansvar === "admin") ? "anlaggande"
      : v.del === "anläggande" ? "anlaggande" : v.del === "drift" ? "drift" : (ansvar === "fastighetsägare" ? "drift" : "anlaggande");
    let nr = /^\d+$/.test(v.nr) ? parseInt(v.nr, 10) : v.nr;
    if (used.has(String(nr))) nr = "S" + nr; // Gävle börjar om numreringen för skötselvillkoren
    used.add(String(nr));
    res.villkor.push({ nr, text: v.text.trim(), grupp, typ: hit ? hit[0] : "okänd", ansvar, ok: false });
    if (!hit) res.varningar.push(`Villkor ${nr} kunde inte sorteras – kontrollera vem det gäller.`);
  });
  if (!res.villkor.length) res.varningar.push("Hittade inga villkor – bocka i rutan om villkoren för hand.");

  // Åtaganden som står i beslutstexten men inte bland villkoren (t.ex. perkolationstest vid anläggandet)
  res.atagandenIText = (text.match(/[^.]*?(i samband med anläggandet|beskrivas i utförandeintyg|ska samråd först ske)[^.]*\./gi) || [])
    .map(x => x.trim()).filter(x => !res.villkor.some(v => v.text.includes(x)));
  res.atagandenIText.forEach((t, i) => {
    const info = /samråd|beskrivas i utförandeintyg/i.test(t);
    res.villkor.push({ nr: "B" + (i + 1), text: t, grupp: "anlaggande", typ: "beslutstext", ansvar: "entreprenör", ok: false, info, kalla: "beslutstext" });
  });

  // Kommunens egen intygsblankett: e-post och fotokrav
  const kant = KOMMUN_KANT[res.kommun];
  if (kant) {
    if (!res.kommun_epost && kant.epost) res.kommun_epost = kant.epost;
    if (res.forslag.slutenTank && kant.fotokravSluten) { res.fotokrav = [...kant.fotokravSluten]; res._fotoKalla = "blankett"; }
  }

  // Foton som kommunen uttryckligen kräver (Gävle listar dem i villkoret)
  if (!res.fotokrav.length && (m = text.match(/foton som visar:?\s*(.+?)(?:Vi är tacksamma|Villkor för|$)/i))) {
    res.fotokrav = m[1].split(/\s[a-h]\)\s/).map(x => x.replace(/^[a-h]\)\s*/, "").replace(/[,.]\s*$/, "").trim()).filter(Boolean);
  }
  if (res.fotokrav.length) {
    res.villkor.push({ nr: "F", text: (res._fotoKalla === "blankett" ? "Kommunens intygsblankett kräver foton av: " : "Kommunen vill ha foton som visar: ") + res.fotokrav.join("; ") + ".", grupp: "anlaggande",
      typ: "fotokrav", ansvar: "entreprenör", ok: false, info: true, kalla: "beslutstext" });
  }
  return res;
}

// Äldre anrop med ren text (sidor åtskilda med \f) fungerar fortfarande
function parseBeslutText(raw) {
  if (!raw) return parseBeslutLines([]);
  const lines = [];
  raw.replace(/\r/g, "").split("\f").forEach((pg, i) =>
    pg.split("\n").map(t => t.replace(/[ \t]+/g, " ").trim()).filter(Boolean).forEach(t => lines.push({ page: i + 1, text: t })));
  return parseBeslutLines(lines);
}

if (typeof module !== "undefined") module.exports = { parseBeslutLines, parseBeslutText, beslutLinesFromPdf, VILLKOR_TYPER };
