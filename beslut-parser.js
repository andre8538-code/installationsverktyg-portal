// Läser ut ärendenummer, beslutsnummer, fastighet, handläggare, kommunens
// e-post och villkoren ur texten i ett tillståndsbeslut för enskilt avlopp.
// Byggd mot Umeå kommuns beslutsmall. Andra kommuner kan ha annan layout;
// då hittas kanske bara en del, och resten fylls i för hand.

function parseBeslutText(raw) {
  const res = {
    arendenr: "", beslutsnr: "", beslutsdatum: "", fastighet: "",
    kommun: "", kommun_epost: "", handlaggare: "", handlaggare_epost: "",
    villkor: [],
  };
  if (!raw) return res;

  // Normalisera: avstavningar över radbrytning ("tillver - \nkarens") och blanksteg
  let text = raw
    .replace(/\r/g, "")
    .replace(/(\p{L})\s*-\s*\n\s*(\p{Ll})/gu, "$1$2")
    .replace(/[ \t ]+/g, " ");

  // Ta bort sidhuvuden på sidorna 2 och framåt (kommunnamn, nämnd, datum, ärendenr, sidnummer)
  const body = text.replace(
    /\f?\n?[A-ZÅÄÖ ]+KOMMUN ?\n[^\n]*nämnden[^\n]*\n[^\n]*\n ?\d{1,2} ?\n/g, "\n"
  ).replace(/\f/g, "\n");

  let m;
  if ((m = text.match(/Ärendenr(?:ummer)?\s*\n?\s*(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{1,6})/))) {
    res.beslutsdatum = m[1]; res.arendenr = m[2];
  } else if ((m = text.match(/Ärende(?:nr|nummer)[^\d\n]*\n?[^\d\n]*(\d{4}-\d{1,6})(?!-\d)/))) {
    res.arendenr = m[1];
  }
  if ((m = text.match(/Beslutsnr\s*(?:Fastighet)?\s*\n?\s*(\d{4}-\d{1,6})(?!-\d)\s*([^\n]*\d+:\d+)?/))) {
    res.beslutsnr = m[1];
    if (m[2]) res.fastighet = m[2].trim();
  }
  if (!res.fastighet && (m = text.match(/på fastigheten\s+([A-ZÅÄÖ][A-ZÅÄÖa-zåäö\- ]+\d+:\d+)/))) {
    res.fastighet = m[1].trim();
  }
  if ((m = text.match(/\n ?([A-ZÅÄÖ][a-zåäö]+(?:-[A-ZÅÄÖ][a-zåäö]+)?) kommun ?\n/))) {
    res.kommun = m[1];
  }
  if ((m = text.match(/E-post\s+([\w.\-+]+@[\w.\-]+\.[a-z]{2,})/i))) {
    res.kommun_epost = m[1];
  }
  if ((m = text.match(/För [^\n]*nämnden ?\n ?([A-ZÅÄÖ][^\n]{2,60}?) ?\n/))) {
    res.handlaggare = m[1].trim();
  }
  if ((m = text.match(/handläggare[^@]{0,120}?([\w.\-]+@[\w.\-]+\.[a-z]{2,})/i))) {
    res.handlaggare_epost = m[1];
  }

  // Villkor: numrerade punkter mellan "villkor" och slutet av villkorsdelen
  const start = body.search(/förenat med följande villkor|Villkor för anläggandet/i);
  if (start >= 0) {
    let section = body.slice(start);
    const end = section.search(/\n ?(Kontakta Miljö|Enligt 19 §|Detta beslut kan överklagas|Lagstöd ?\n)/);
    if (end > 0) section = section.slice(0, end);

    let grupp = "anlaggande";
    const re = /\n ?(\d{1,2})\. +([\s\S]*?)(?=\n ?\d{1,2}\. +|\n ?Villkor för[^\n]*\n|$)|\n ?(Villkor för[^\n]*)(?=\n)/g;
    let mm;
    while ((mm = re.exec(section))) {
      if (mm[3]) {
        grupp = /drift|skötsel|underhåll/i.test(mm[3]) ? "drift" : "anlaggande";
        continue;
      }
      const t = mm[2].replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
      if (t) res.villkor.push({ nr: parseInt(mm[1], 10), text: t, grupp, ok: false });
    }
  }
  return res;
}

if (typeof module !== "undefined") module.exports = { parseBeslutText };
