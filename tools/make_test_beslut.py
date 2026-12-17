# Bygger tests/fixtures/testbeslut-umea.pdf: ett PÅHITTAT tillståndsbeslut i Umeås format.
# Alla namn, adresser och nummer är fiktiva. Lägg aldrig riktiga beslut i repot – det är publikt.
# Kör: python3 tools/make_test_beslut.py
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

out = sys.argv[1] if len(sys.argv) > 1 else "tests/fixtures/testbeslut-umea.pdf"
SIDA1 = [
    "BESLUT", "Datum Ärendenr", "2026-01-15 2025-9999", "Beslutsnr Fastighet", "2026-999 Testby 1:1",
    "Test Testsson", "Testvägen 1", "90000 Testby", "Beslutet skickas via e-post till:", "test@example.com",
    "Tillstånd till enskild avloppsanläggning – Minireningsverk", "Beslut",
    "Adressat för beslut: Test Testsson",
    "Miljö- och hälsoskyddsnämnden beslutar att bevilja ett tillstånd att på fastigheten",
    "Testby 1:1 med adress Testvägen 1 anlägga avloppsanläggning för toalettvatten",
    "och bad-, disk- och tvättvatten för ett hushåll. Tillståndet avser ett minireningsverk,",
    "Conclean Basic, och en utsläppsbädd.",
    "Tillståndet är förenat med följande villkor:",
    "Villkor för anläggandet av avloppsanläggningen",
    "1. Anläggningen ska placeras och utföras enligt inlämnade handlingar.",
    "2. Anläggningen ska utföras fackmannamässigt av sakkunnig person samt enligt tillver-",
    "karens anvisningar.",
    "3. Minireningsverket ska ventileras över hustak, alternativt utifrån tillverkarens anvis-",
    "ningar.",
    "4. Pumpar i anläggningen ska vara försedda med larmanordning som varnar vid even-",
    "tuella driftsstopp.",
    "5. Tak- och dränvatten och backspolningsvatten från vattenfilter får inte anslutas till",
    "avloppsanläggningen.",
    "6. När anläggningen färdigställts ska skriftligt utförandeintyg, tillsammans med fotodo-",
    "kumentation, lämnas in till Miljö- och hälsoskydd.",
    "Villkor för driften av avloppsanläggningen",
]
SIDA2 = [
    "UMEÅ KOMMUN", "Miljö- och hälsoskyddsnämnden Datum Ärendenummer", "2026-01-15 2025-9999",
    "7. Slamtömning ska ske enligt tillverkarens anvisningar.",
    "8. Kemikalier eller andra ämnen som skadar avloppsanläggningens biologiska eller",
    "tekniska funktion får inte tillföras avloppsvattnet.",
    "9. Avloppsanläggningen ska effektivt skyddas från belastning av tunga fordon eller lik-",
    "nande.",
    "Lagstöd", "Beslutet är fattat med stöd av 9 kap. 7 § miljöbalken.",
    "Anna Testinspektör", "Miljöinspektör",
]
FOT = ["Umeå kommun Besöksadress Skolgatan 31A E-post miljoochhalsoskydd@umea.se",
       "Miljö- och hälsoskydd Tel växel nat 090-16 10 00 Webbadress www.umea.se"]

c = canvas.Canvas(out, pagesize=A4)
for rader, fot in [(SIDA1, True), (SIDA2, False)]:
    y = 800
    c.setFont("Helvetica", 10.5)
    for r in rader:
        c.drawString(60, y, r); y -= 15
    if fot:
        c.setFont("Helvetica", 7)
        for i, r in enumerate(FOT): c.drawString(60, 50 - i * 9, r)
    c.showPage()
c.save()
print("skrev", out)
