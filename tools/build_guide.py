# Bygger kom-igang.pdf. Kör: python3 tools/build_guide.py kom-igang.pdf
# Håll texten i takt med appen – knappnamn ska stå exakt som i gränssnittet.
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

FD = "/usr/share/fonts/truetype/google-fonts/ofl/firasans/"
for n, f in [("Fira", "FiraSans-Regular"), ("Fira-Light", "FiraSans-Light"), ("Fira-SemiBold", "FiraSans-SemiBold"), ("Fira-Bold", "FiraSans-Bold")]:
    pdfmetrics.registerFont(TTFont(n, FD + f + ".ttf"))
pdfmetrics.registerFontFamily("Fira", normal="Fira", bold="Fira-SemiBold", italic="Fira-Light", boldItalic="Fira-Bold")

W, H = A4
M = 40
NAVY = (0.063, 0.153, 0.31)
NAVY2 = (0.11, 0.24, 0.43)
GOLD = (0.72, 0.58, 0.23)
CREAM = (0.99, 0.96, 0.90)
CREAMLINE = (0.93, 0.86, 0.70)
MUTED = (0.42, 0.45, 0.5)

body = ParagraphStyle("b", fontName="Fira", fontSize=9.6, leading=13.4, textColor=(0.12, 0.14, 0.18))
small = ParagraphStyle("s", parent=body, fontSize=9, leading=12.6)

out = sys.argv[1] if len(sys.argv) > 1 else "kom-igang.pdf"
c = canvas.Canvas(out, pagesize=A4)
c.setTitle("Kom igång-guide – Utförandeintyg")


def header(first):
    h = 120 if first else 56
    c.setFillColorRGB(*NAVY); c.rect(0, H - h, W, h, stroke=0, fill=1)
    c.setFillColorRGB(*GOLD); c.rect(0, H - h - 3, W, 3, stroke=0, fill=1)
    if first:
        c.setFont("Fira-SemiBold", 8.5); c.setFillColorRGB(*GOLD)
        c.drawString(M, H - 38, "U T F Ö R A N D E I N T Y G")
        c.setFont("Fira-Bold", 25); c.setFillColorRGB(1, 1, 1)
        c.drawString(M, H - 70, "Kom igång-guide")
        c.setFont("Fira-Light", 10); c.setFillColorRGB(0.8, 0.84, 0.9)
        c.drawString(M, H - 92, "Snabbstart för entreprenörer · Avloppskonsult André Öhman")
        return H - h - 26
    c.setFont("Fira-Bold", 14); c.setFillColorRGB(1, 1, 1)
    c.drawString(M, H - 36, "Kom igång-guide (forts.)")
    return H - h - 22


def footer(page):
    c.setStrokeColorRGB(*CREAMLINE); c.setLineWidth(0.6); c.line(M, 40, W - M, 40)
    c.setFont("Fira", 7.5); c.setFillColorRGB(*MUTED)
    c.drawString(M, 28, "Utförandeintyg · Avloppskonsult André Öhman · installationsverktyg.netlify.app")
    c.drawRightString(W - M, 28, f"Sida {page}")


def para(text, y, style=body, x=M, w=None):
    p = Paragraph(text, style)
    _, h = p.wrap(w or (W - 2 * M), 1000)
    p.drawOn(c, x, y - h)
    return y - h


def bar(title, y):
    c.setFillColorRGB(*NAVY2); c.rect(M, y - 20, W - 2 * M, 20, stroke=0, fill=1)
    c.setFont("Fira-SemiBold", 8.8); c.setFillColorRGB(1, 1, 1)
    c.drawString(M + 10, y - 13.5, title.upper())
    return y - 32


def step(n, text, y):
    p = Paragraph(text, body)
    _, h = p.wrap(W - 2 * M - 30, 1000)
    c.setFillColorRGB(*GOLD); c.circle(M + 9, y - 7, 8.5, stroke=0, fill=1)
    c.setFont("Fira-Bold", 8.5); c.setFillColorRGB(1, 1, 1); c.drawCentredString(M + 9, y - 10, str(n))
    p.drawOn(c, M + 30, y - h + 1)
    return y - max(h, 16) - 9


def note(title, text, y):
    p = Paragraph(text, small)
    _, h = p.wrap(W - 2 * M - 24, 1000)
    box = h + 30
    c.setFillColorRGB(*CREAM); c.setStrokeColorRGB(*CREAMLINE); c.setLineWidth(0.6)
    c.rect(M, y - box, W - 2 * M, box, stroke=1, fill=1)
    c.setFillColorRGB(*GOLD); c.rect(M, y - box, 3, box, stroke=0, fill=1)
    c.setFont("Fira-SemiBold", 8); c.setFillColorRGB(*GOLD); c.drawString(M + 12, y - 15, title.upper())
    p.drawOn(c, M + 12, y - 22 - h)
    return y - box - 9


# ---------- Sida 1 ----------
y = header(True)
y = para("Portalen ersätter pappersintyget efter en avloppsinstallation. Ni dokumenterar anläggningen på telefon eller "
         "dator, med foton, GPS och signatur, och skickar ett färdigt utförandeintyg som PDF till kommunen. "
         "Varje firma har ett gemensamt konto för upp till 6 användare.", y)
y -= 8
c.setFont("Fira-SemiBold", 9.5); c.setFillColorRGB(*NAVY2); c.drawString(M, y - 10, "INSTALLATIONSVERKTYG.NETLIFY.APP")
y -= 30

y = bar("Konto och firma – en gång", y)
y = step(1, "Gå till <b>installationsverktyg.netlify.app</b> i webbläsaren på telefonen eller datorn och tryck <b>Skapa konto</b> med din e-postadress. "
            "Bekräfta adressen via länken i mejlet.", y)
y = step(2, "Första i firman? Välj <b>Skapa ny firma</b> och ange firmanamn, organisationsnummer och ditt namn. "
            "Har en kollega redan skapat firman? Välj <b>Gå med i firma</b> och ange inbjudningskoden och ditt namn.", y)
y = step(3, "Bjud in kollegor: tryck <b>Min firma</b> uppe till höger och sedan <b>Dela</b> eller <b>Kopiera</b>. "
            "Inbjudan innehåller länken och koden. Max 6 användare per firma.", y)
y -= 4

y = bar("Så fyller du i ett intyg", y)
y = step(1, "Tryck <b>+ Nytt intyg</b>. <b>Börja med att ladda upp kommunens tillståndsbeslut (PDF)</b> högst upp. "
            "Fastighet, fastighetsägare, adresser, ärende- och beslutsnummer, handläggare och villkor fylls i automatiskt. "
            "Kontrollera numren – de hamnar i ämnesraden till kommunen.", y)
y = step(2, "Under <b>Anläggning</b>: välj toalettlösning och sedan typ, fabrikat och modell. Kontrollpunkterna ur "
            "tillverkarens installationsanvisning visas – bocka av dem, eller markera <b>Ej aktuellt</b> där det går. "
            "Sluten tank för WC och egen anläggning för BDT, eller två hus? Tryck <b>+ Lägg till delanläggning 2</b>.", y)
y = step(3, "Tryck <b>Hämta position nu</b> vid anläggningen. Godkänn platsbehörighet när enheten frågar.", y)
y = step(4, "Fyll i mark, tankar och bädd. Bäddens <b>längd och bredd</b> ger ytan. Välj <b>spridningssystem</b> och fyll i "
            "nivåerna, så räknas avståndet till högsta grundvattennivå ut. Fyll i <b>Inlopp från markytan</b> för tanken.", y)
y = step(5, "Ta foton på varje moment <b>under arbetets gång</b>, inte i efterhand när allt är övertäckt.", y)
y = step(6, "Bocka av <b>Villkor för anläggandet</b>. Villkor som gäller fastighetsägaren ligger under "
            "<b>Villkor för driften</b> och ska inte bockas av.", y)
for i, t in [(7, "Skriv under och tryck <b>Lås och markera klar</b>. Saknas eller krockar något visar appen vad. "
                 "Ett låst intyg går inte att ändra. Vill du fortsätta senare: <b>Spara utkast</b>."),
             (8, "Skicka det <b>låsta</b> intyget till kommunen längst ner: tryck <b>Skapa PDF</b> och sedan <b>Dela till mejl</b>. PDF:en följer med som bilaga "
                 "med ärendemening och text ifyllda. Kommunens adress ligger i urklipp om den inte redan står i Till-fältet. "
                 "Skicka från din egen e-post, så kommer kommunens svar till dig. "
                 "Skicka även intyget till leverantören av avloppsanläggningen – det kan vara ett krav för garantin.")]:
    y = step(i, t, y)
y -= 4
print("sida 1 lägsta y:", round(y))
footer(1)
c.showPage()

# ---------- Sida 2 ----------
y = header(False)

y = bar("Bra att veta", y)
y = note("Telefon eller dator – eller båda",
         "Du loggar in med samma konto överallt och ser samma intyg. Ett bra sätt: fota och fyll i på plats med telefonen, "
         "gör klart och skicka från datorn. På datorn väljer du foton från disken i stället för att ta dem direkt. "
         "<b>Synka innan du byter enhet</b>, så finns allt på den andra.", y)
y = note("Funkar utan täckning",
         "Saknas nät sparas intyg och foton i enheten och synkas automatiskt när täckningen är tillbaka. Prickarna i "
         "verktygsfältet visar nätstatus och hur mycket som väntar. Du kan också trycka <b>Synka nu</b>. "
         "<b>Logga inte ut och rensa inte webbläsaren innan allt är synkat</b> – appen varnar om du försöker logga ut för tidigt.", y)
y = note("Appen säger ifrån",
         "Appen stoppar eller frågar när något inte stämmer: om beslutet gäller en annan fastighet än intyget, om ett värde "
         "verkar ha fel enhet (t.ex. 1,5 cm när du menar 1,5 m), om förankring markeras <b>Ej aktuellt</b> fast grundvattnet "
         "kan nå tanken, om grundvattnet kan stå över tillverkarens gräns, och om toalettlösningen inte stämmer med anläggningen.", y)
y = note("Låst intyg",
         "När du låser får intyget tidsstämpel och kontrollkod, och PDF:en sparas i portalen. Står det <b>Ej låst</b> högst upp i "
         "PDF:en är det inte den som ska till kommunen. Blev något fel trycker du <b>Skapa rättelse</b>, som blir en ny version. "
         "Den gamla ligger kvar.", y)
y = note("Känner appen inte igen beslutet?",
         "Fyll i numren och villkoren för hand och bocka i rutan om att villkoren är lästa. Skicka gärna beslutet till "
         "info@avloppinorr.se, så lägger vi till kommunen.", y)
y = note("Uppdateringar",
         "Appen hämtar alltid den senaste versionen när enheten har nät. Ser något gammalt ut: ladda om sidan.", y)
y = note("Glömt lösenordet?",
         "Tryck <b>Glömt lösenordet?</b> under inloggningen och följ länken i mejlet. Mejlet kan hamna i skräpposten.", y)
y = note("Om behörigheter",
         "Telefonen eller datorn frågar om lov första gången du använder GPS eller tar en bild. Tryck <b>TILLÅT</b>, annars går de "
         "funktionerna inte att använda.", y)
y = note("Er data är privat",
         "Varje firma ser bara sina egna intyg och foton. Hur uppgifterna behandlas står i integritetspolicyn, som du "
         "hittar på inloggningssidan.", y)
footer(2)
c.save()
print("klar, lägsta y:", round(y))
