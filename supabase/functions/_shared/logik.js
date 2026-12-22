// Ren logik utan beroenden, så att den kan testas i Node (tests/utskick.test.mjs).

export const MAX_PDF = 15 * 1024 * 1024; // blir ca 20 MB som mejlbilaga
export const MAX_FORSOK = 3;             // per intyg och leverantör
export const MAX_PER_DYGN = 30;          // per firma

const rad = (s, max = 80) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Fabrikaten som faktiskt står i det sparade intyget
export function fabrikatIIntyg(f) {
  const lista = [f?.anl_fabrikat, f?.anl2_aktiv === "1" ? f?.anl2_fabrikat : null];
  return [...new Set(lista.filter((x) => x && x !== "annat"))];
}

export function arPdf(bytes) {
  return bytes.length > 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
}

export function byggMejl(form, fabrikat) {
  const modell = rad(form.anl_fabrikat === fabrikat ? form.typ_anlaggning : form.anl2_sammanf) || "Avloppsanläggning";
  const fastighet = rad(form.fastighetsbeteckning) || "okänd fastighet";
  const namn = rad([form.fornamn, form.efternamn].filter(Boolean).join(" "));
  const text = [
    "Hej,", "",
    `Här kommer utförandeintyget för ${modell} på ${fastighet}.`,
    form.anlaggningsdatum ? `Anläggningen färdigställd: ${rad(form.anlaggningsdatum)}` : null,
    "", "Intyget bifogas som PDF. Svar på det här mejlet går till entreprenören.", "",
    "Med vänlig hälsning", namn || null, rad(form.firma) || null, rad(form.telefon) || null,
  ].filter((l) => l !== null).join("\n");
  const filnamn = `Utforandeintyg ${fastighet}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/:/g, "-").replace(/[^A-Za-z0-9 ._-]/g, "") + ".pdf";
  return { subject: `Utförandeintyg – ${modell} – ${fastighet}`, text, filnamn };
}

// Händelserna kan komma i fel ordning. Ett besked får bara ersätta de statusar som listas.
export function statusFranHandelse(typ) {
  return {
    "email.sent": { status: "skickat", fran: ["koad"] },
    "email.delivery_delayed": { status: "forsenat", fran: ["koad", "skickat"] },
    "email.delivered": { status: "levererat", fran: ["koad", "skickat", "forsenat"] },
    "email.bounced": { status: "misslyckat", fran: ["koad", "skickat", "forsenat", "levererat"] },
    "email.failed": { status: "misslyckat", fran: ["koad", "skickat", "forsenat"] },
    "email.suppressed": { status: "misslyckat", fran: ["koad", "skickat", "forsenat"] },
  }[typ] || null;
}

export function utskickId(data) {
  const t = data?.tags;
  const id = Array.isArray(t) ? t.find((x) => x.name === "utskick_id")?.value : t?.utskick_id;
  return /^[0-9a-f-]{36}$/i.test(id || "") ? id : null;
}

// Resend signerar enligt Svix: HMAC-SHA256 över "id.tidpunkt.innehåll"
export async function giltigSignatur(raw, headers, hemlighet, nu = Date.now()) {
  const id = headers.get("svix-id"), ts = headers.get("svix-timestamp"), sig = headers.get("svix-signature");
  if (!id || !ts || !sig || !hemlighet) return false;
  if (!(Math.abs(nu / 1000 - Number(ts)) <= 300)) return false;
  const nyckel = Uint8Array.from(atob(hemlighet.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", nyckel, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const data = new TextEncoder().encode(`${id}.${ts}.${raw}`);
  for (const del of sig.split(" ")) {
    const [v, b64] = del.split(",");
    if (v !== "v1" || !b64) continue;
    try {
      if (await crypto.subtle.verify("HMAC", k, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), data)) return true;
    } catch { /* ogiltig base64 */ }
  }
  return false;
}
