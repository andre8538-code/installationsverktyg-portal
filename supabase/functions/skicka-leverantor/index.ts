// Skickar intygets PDF till leverantören av anläggningen.
// Mottagaren hämtas alltid ur databasen, aldrig från anropet, så att funktionen
// inte kan användas för att mejla valfri adress.
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { arPdf, byggMejl, fabrikatIIntyg, MAX_FORSOK, MAX_PDF, MAX_PER_DYGN } from "../_shared/logik.js";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("PORTAL_ORIGIN") ?? "https://installationsverktyg.netlify.app",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const svar = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return svar(405, { fel: "Fel metod." });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const som = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await som.auth.getUser(auth.replace(/^Bearer /i, ""));
    if (!user?.email) return svar(401, { fel: "Du behöver logga in igen." });

    if (Number(req.headers.get("content-length") ?? 0) > MAX_PDF + 100_000) return svar(413, { fel: "PDF:en är för stor för att mejlas." });
    const fd = await req.formData();
    const certId = String(fd.get("certificate_id") ?? ""), fabrikat = String(fd.get("fabrikat") ?? "");
    const pdf = fd.get("pdf");
    if (!(pdf instanceof File)) return svar(400, { fel: "PDF saknas." });
    if (pdf.size > MAX_PDF) return svar(413, { fel: "PDF:en är för stor för att mejlas." });
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    if (!arPdf(bytes)) return svar(400, { fel: "Filen är ingen PDF." });

    // Läses med användarens egen behörighet: andra firmors intyg finns inte för den här frågan
    const { data: cert } = await som.from("certificates").select("id, org_id, form_data").eq("id", certId).maybeSingle();
    if (!cert) return svar(404, { fel: "Intyget hittades inte." });
    if (!fabrikatIIntyg(cert.form_data).includes(fabrikat)) return svar(400, { fel: "Fabrikatet stämmer inte med intyget." });

    const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: lev } = await db.from("leverantorer").select("namn, epost").eq("fabrikat", fabrikat).eq("aktiv", true).maybeSingle();
    if (!lev) return svar(400, { fel: "Leverantören tar inte emot intyg härifrån." });

    const dygn = new Date(Date.now() - 864e5).toISOString();
    const [idag, tidigare] = await Promise.all([
      db.from("utskick").select("id", { count: "exact", head: true }).eq("org_id", cert.org_id).gte("created_at", dygn),
      db.from("utskick").select("id", { count: "exact", head: true }).eq("certificate_id", cert.id).eq("fabrikat", fabrikat),
    ]);
    if (idag.error || tidigare.error) throw idag.error ?? tidigare.error;
    if ((idag.count ?? 0) >= MAX_PER_DYGN) return svar(429, { fel: "Dagens gräns för utskick är nådd. Försök i morgon." });
    if ((tidigare.count ?? 0) >= MAX_FORSOK) return svar(429, { fel: `Intyget har redan skickats ${MAX_FORSOK} gånger.` });

    const { data: rad, error: radFel } = await db.from("utskick").insert({
      certificate_id: cert.id, org_id: cert.org_id, created_by: user.id, fabrikat,
      mottagare: lev.namn, epost: lev.epost, forsok: (tidigare.count ?? 0) + 1,
    }).select("id").single();
    if (radFel?.code === "23505") return svar(409, { fel: "Intyget håller redan på att skickas." });
    if (radFel) throw radFel;

    const mejl = byggMejl(cert.form_data, fabrikat);
    let resendId: string | undefined;
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `leverantorskopia/${rad.id}`,
        },
        body: JSON.stringify({
          from: Deno.env.get("INTYG_AVSANDARE"), to: [lev.epost], reply_to: user.email,
          subject: mejl.subject, text: mejl.text,
          attachments: [{ filename: mejl.filnamn, content: encodeBase64(bytes) }],
          tags: [{ name: "utskick_id", value: rad.id }],
        }),
      });
      if (r.ok) resendId = (await r.json()).id;
      else console.error("Resend svarade", r.status, await r.text());
    } catch (e) { console.error("Resend gick inte att nå", e); }

    if (!resendId) {
      await db.from("utskick").update({ status: "misslyckat" }).eq("id", rad.id);
      return svar(502, { fel: `Mejlet till ${lev.namn} kunde inte skickas.` });
    }
    await db.from("utskick").update({ resend_id: resendId }).eq("id", rad.id);
    // Leveransbeskedet kan redan ha hunnit fram, så statusen får inte backas
    await db.from("utskick").update({ status: "skickat" }).eq("id", rad.id).eq("status", "koad");
    return svar(200, { mottagare: lev.namn });
  } catch (e) {
    console.error(e);
    return svar(500, { fel: "Något gick fel. Försök igen." });
  }
});
