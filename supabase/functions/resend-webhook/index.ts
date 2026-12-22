// Tar emot leveransbesked från Resend och uppdaterar utskickets status.
import { createClient } from "npm:@supabase/supabase-js@2";
import { giltigSignatur, statusFranHandelse, utskickId } from "../_shared/logik.js";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Fel metod", { status: 405 });
  const raw = await req.text();
  if (!(await giltigSignatur(raw, req.headers, Deno.env.get("RESEND_WEBHOOK_SECRET") ?? ""))) {
    return new Response("Ogiltig signatur", { status: 401 });
  }
  const h = JSON.parse(raw);
  const ny = statusFranHandelse(h.type), id = utskickId(h.data);
  if (!ny || !id) return new Response("ok"); // andra mejl på samma Resend-konto
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { error } = await db.from("utskick").update({ status: ny.status }).eq("id", id).in("status", ny.fran);
  if (error) { console.error(error); return new Response("fel", { status: 500 }); } // Resend försöker igen
  return new Response("ok");
});
