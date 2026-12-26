# Backup av Utförandeintyg

En Raspberry Pi hämtar databasen, foton och PDF:er varje natt. Allt är krypterat innan det lämnar
Supabase, och Pi:n kan inte läsa det. Sparas i 30 dagar.

## Sätta igång (en gång)
1. Skapa nyckelpar på ägarens egen, rena enhet: `node -e 'import("./supabase/functions/backup/karna.js").then(async m => console.log(await m.nyttNyckelpar()))'`.
   Återläsningsnyckeln sparas i en lösenordshanterare och på papper. **Tappas den går backupen inte att läsa.** Den får aldrig ligga på Pi:n, i GitHub eller i en chatt.
2. Kör `SQL/012_backup.sql`.
3. Pi:n: `sudo sh backup/pi/installera.sh`. Den visar en kod (hash av hämtningsnyckeln).
4. Sätt `BACKUP_PUBLIK_NYCKEL` och `BACKUP_TOKEN_HASH` i Supabase. Lägg ut funktionen `backup` med JWT-kontrollen avstängd; den har egen nyckelkontroll.
5. Pi:n: `sudo systemctl start utforandeintyg-backup` och sedan `journalctl -u utforandeintyg-backup`.
6. Prova att återställa innan backupen räknas som klar.

## Återställa
`node backup/aterstall.mjs <backupmapp> <utmapp> [dag]` låser upp och kontrollerar allt.
Kör SQL-filerna i ett nytt projekt, sedan `aterstall.sql`, och ladda upp mappen `filer` till samma lagringsplatser.

## Larm
`backup-vakt.yml` mejlar via GitHub om ingen backup kommit på 36 timmar.
GitHub stänger av schemalagda jobb efter 60 dagar utan ändringar i ett publikt repo. Slå då på det igen.

## Gränser
- Den som raderar ett intyg har kvar det krypterat i backupen i upp till 30 dagar.
- En enda kopia på ett minneskort hemma. Kortet kan gå sönder; larmet säger till, men då börjar historiken om.
