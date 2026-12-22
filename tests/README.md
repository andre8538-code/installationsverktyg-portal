# Tester

Testerna körs automatiskt på GitHub vid varje pull request (fliken **Actions**). Grön bock = allt gick igenom. Röd kryss = något är trasigt, slå inte ihop.

| Fil | Vad den kontrollerar |
|---|---|
| `parser.test.mjs` | Att beslutsläsaren hittar nummer, fastighet, ägare, kommun och klassar alla villkor (Umeå och Skellefteå) |
| `app.test.mjs` | Att appen laddar utan fel i en riktig webbläsare, läser in ett beslut och visar Concleans kontrollpunkter |
| `utskick.test.mjs` | Att kopian till leverantören får rätt fabrikat och ämnesrad och att webhookens signatur kontrolleras |
| `fixtures/testbeslut-umea.pdf` | Ett **påhittat** beslut. Byggs med `python3 tools/make_test_beslut.py` |
| `stub-supabase.js` | Låtsas-Supabase, så att testerna aldrig rör den riktiga databasen |

## Viktigt: inga riktiga beslut här
Repot är publikt. Riktiga tillståndsbeslut innehåller namn och adresser och får aldrig läggas in. Regressionstester mot riktiga beslut körs lokalt, utanför repot.

## Köra själv
```
npm install
npx playwright install chromium
npm test
```
