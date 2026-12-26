// Kryptering och svar för backupen. Ren JavaScript utan beroenden, så att den kan testas i Node.
//
// Allt krypteras med en öppen nyckel (ECDH P-256 → HKDF → AES-256-GCM). Den som hämtar och
// lagrar backupen kan inte läsa den. Det kräver återläsningsnyckeln, som bara ägaren har.
const te = new TextEncoder();
const MAGI = te.encode("UIB1");
const EC = { name: "ECDH", namedCurve: "P-256" };

export const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const b64url = (u) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const franB64 = (s) => Uint8Array.from(atob(s.trim().replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const sha256 = async (u) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", typeof u === "string" ? te.encode(u) : u))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function aesNyckel(privat, publik, salt, anv) {
  const delad = await crypto.subtle.deriveBits({ name: "ECDH", public: publik }, privat, 256);
  const k = await crypto.subtle.importKey("raw", delad, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: MAGI }, k, { name: "AES-GCM", length: 256 }, false, [anv]);
}
const importPublik = (raw) => crypto.subtle.importKey("raw", raw, EC, false, []);

// namn binds till innehållet, så att en fil inte kan bytas mot en annan utan att det märks
export async function kryptera(data, publikNyckel, namn) {
  const eng = await crypto.subtle.generateKey(EC, false, ["deriveBits"]);
  const engPub = new Uint8Array(await crypto.subtle.exportKey("raw", eng.publicKey));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await aesNyckel(eng.privateKey, await importPublik(franB64(publikNyckel)), engPub, "encrypt");
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(namn) }, k, data));
  const ut = new Uint8Array(4 + 65 + 12 + c.length);
  ut.set(MAGI); ut.set(engPub, 4); ut.set(iv, 69); ut.set(c, 81);
  return ut;
}

export async function dekryptera(paket, aterlasningsnyckel, publikNyckel, namn) {
  if (new TextDecoder().decode(paket.subarray(0, 4)) !== "UIB1") throw new Error("Inte en backupfil");
  const p = franB64(publikNyckel);
  const privat = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: aterlasningsnyckel.trim(), x: b64url(p.subarray(1, 33)), y: b64url(p.subarray(33, 65)) }, EC, false, ["deriveBits"]);
  const engPub = paket.slice(4, 69);
  const k = await aesNyckel(privat, await importPublik(engPub), engPub, "decrypt");
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: paket.slice(69, 81), additionalData: te.encode(namn) }, k, paket.slice(81)));
}

// Nyckelpar: publik (får synas) och återläsningsnyckel (43 tecken, bara ägaren)
export async function nyttNyckelpar() {
  const par = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  return { publik: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey))), aterlasning: (await crypto.subtle.exportKey("jwk", par.privateKey)).d };
}

const lika = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

// db: { dump(), filer(id?), hamta(bucket, namn), klar(antal) }
export async function hantera(req, { db, publikNyckel, tokenHash }) {
  if (!publikNyckel || !/^[0-9a-f]{64}$/.test(tokenHash || "")) return json({ fel: "Backupen är inte inställd" }, 503);
  if (!lika(await sha256(req.headers.get("x-backup-token") || ""), tokenHash)) return json({ fel: "Nej" }, 401);
  const url = new URL(req.url), gor = url.searchParams.get("gor");
  try {
    if (gor === "start") {
      const filer = await db.filer(), tid = new Date().toISOString();
      const innehall = te.encode(JSON.stringify({ version: 1, tid, tabeller: await db.dump(), filer }));
      return json({ tid, publik: publikNyckel, filer: filer.map((f) => f.id), db: b64(await kryptera(innehall, publikNyckel, `db|${tid}`)) });
    }
    if (gor === "fil") {
      const id = url.searchParams.get("id") || "";
      if (!/^[0-9a-f]{64}$/.test(id)) return json({ fel: "Fel id" }, 400);
      const [f] = await db.filer(id);
      if (!f) return json({ fel: "Filen finns inte längre" }, 404);
      const paket = await kryptera(await db.hamta(f.bucket, f.namn), publikNyckel, `fil|${id}`);
      return new Response(paket, { headers: { "content-type": "application/octet-stream", "x-sha256": await sha256(paket) } });
    }
    if (gor === "klar" && req.method === "POST") {
      await db.klar(Math.max(0, parseInt(url.searchParams.get("filer") || "0", 10) || 0));
      return json({ ok: true });
    }
    return json({ fel: "Okänt anrop" }, 400);
  } catch (e) {
    console.error("backup", gor, e?.message);
    return json({ fel: "Internt fel" }, 500);
  }
}
