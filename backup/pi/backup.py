#!/usr/bin/env python3
"""Hämtar den krypterade backupen av Utförandeintyg. Bara Pythons standardbibliotek.

Filerna är krypterade redan när de kommer hit och kan inte läsas på den här datorn.
  dagar/<tid>.json     databasen den natten + vilka filer som fanns
  filer/<id>           foton och PDF:er, en gång var
"""
import base64, hashlib, json, os, re, shutil, sys, time, urllib.error, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

URL = os.environ.get("BACKUP_URL", "https://sponrpxswqjnkighftbn.supabase.co/functions/v1/backup")
MAPP = Path(os.environ.get("BACKUP_MAPP", "/var/lib/utforandeintyg-backup"))
TOKENFIL = Path(os.environ.get("BACKUP_TOKENFIL", "/etc/utforandeintyg-backup/token"))
DAGAR = int(os.environ.get("BACKUP_DAGAR", "30"))
MINST_LEDIGT = int(os.environ.get("BACKUP_MINST_LEDIGT_MB", "500")) * 1024 * 1024
VANTA = float(os.environ.get("BACKUP_VANTA", "20"))
ID = re.compile(r"^[0-9a-f]{64}$")


def anropa(token, fraga, metod="GET"):
    for forsok in range(4):
        try:
            r = urllib.request.Request(f"{URL}?{fraga}", method=metod, headers={"x-backup-token": token}, data=b"" if metod == "POST" else None)
            with urllib.request.urlopen(r, timeout=170) as s:
                return s.read(), s.headers
        except urllib.error.HTTPError as e:
            if e.code < 500:
                raise
            fel = e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            fel = e
        if forsok < 3:
            time.sleep(VANTA * (forsok + 1))
    raise fel


def skriv(fil, data):
    """Hela filen eller ingen: strömavbrott mitt i får inte lämna en halv fil."""
    tmp = fil.with_suffix(".tmp")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, fil)


def stada(dagar, filer):
    """Tar bort dagar äldre än DAGAR (men aldrig de tre senaste) och filer som ingen sparad dag använder."""
    alla = sorted(dagar.glob("*.json"))
    grans = (datetime.now(timezone.utc) - timedelta(days=DAGAR)).strftime("%Y-%m-%dT%H%M%S")
    for d in alla[:-3]:
        if d.stem < grans:
            d.unlink()
    anvanda = set()
    for d in dagar.glob("*.json"):
        anvanda.update(json.loads(d.read_text())["filer"])
    for f in filer.iterdir():
        if f.name not in anvanda:
            f.unlink()


def main():
    token = TOKENFIL.read_text().strip()
    dagar, filer = MAPP / "dagar", MAPP / "filer"
    dagar.mkdir(parents=True, exist_ok=True)
    filer.mkdir(exist_ok=True)
    if shutil.disk_usage(MAPP).free < MINST_LEDIGT:
        raise RuntimeError("Minneskortet är nästan fullt")

    svar = json.loads(anropa(token, "gor=start")[0])
    idn = svar["filer"]
    if not all(ID.match(i) for i in idn) or not base64.b64decode(svar["db"]).startswith(b"UIB1"):
        raise RuntimeError("Oväntat svar från servern")

    nya, borta = 0, []
    for i in idn:
        mal = filer / i
        if mal.exists():
            continue
        try:
            data, h = anropa(token, f"gor=fil&id={i}")
        except urllib.error.HTTPError as e:
            if e.code == 404:  # borttagen sedan listan gjordes
                borta.append(i)
                continue
            raise
        if hashlib.sha256(data).hexdigest() != h["x-sha256"] or not data.startswith(b"UIB1"):
            raise RuntimeError(f"Filen {i[:12]} kom fram skadad")
        skriv(mal, data)
        nya += 1

    # Dagen skrivs sist. Finns den är alltså alla dess filer på plats.
    svar["filer"] = [i for i in idn if i not in borta]
    namn = datetime.fromisoformat(svar["tid"].replace("Z", "+00:00")).strftime("%Y-%m-%dT%H%M%S")
    skriv(dagar / f"{namn}.json", json.dumps(svar).encode())
    stada(dagar, filer)
    anropa(token, f"gor=klar&filer={len(svar['filer'])}", "POST")
    print(f"Klar: {len(svar['filer'])} filer, varav {nya} nya. {len(list(dagar.glob('*.json')))} dagar sparade.")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"BACKUPEN MISSLYCKADES: {e}", file=sys.stderr)
        sys.exit(1)
