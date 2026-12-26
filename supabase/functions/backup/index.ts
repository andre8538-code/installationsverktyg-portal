// Edge-funktion: lämnar ut databas och filer krypterade till den som har hämtningsnyckeln.
// Kräver BACKUP_PUBLIK_NYCKEL och BACKUP_TOKEN_HASH. Ingen av dem är hemlig i sig.
import { createClient } from "npm:@supabase/supabase-js@2";
import { hantera } from "./karna.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function rpc(namn: string, arg = {}) {
  const { data, error } = await sb.rpc(namn, arg);
  if (error) throw new Error(`${namn}: ${error.message}`);
  return data;
}

const db = {
  dump: () => rpc("backup_dump"),
  async filer(id?: string) {
    if (id) return await rpc("backup_filer", { p_id: id });
    // PostgREST lämnar högst 1000 rader per svar
    const alla = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sb.rpc("backup_filer").order("id").range(i, i + 999);
      if (error) throw new Error(`backup_filer: ${error.message}`);
      alla.push(...data);
      if (data.length < 1000) return alla;
    }
  },
  async hamta(bucket: string, namn: string) {
    const { data, error } = await sb.storage.from(bucket).download(namn);
    if (error) throw new Error(`hämta: ${error.message}`);
    return new Uint8Array(await data.arrayBuffer());
  },
  klar: (antal: number) => rpc("backup_klar", { p_filer: antal }),
};

Deno.serve((req) => hantera(req, { db, publikNyckel: Deno.env.get("BACKUP_PUBLIK_NYCKEL"), tokenHash: Deno.env.get("BACKUP_TOKEN_HASH") }));
