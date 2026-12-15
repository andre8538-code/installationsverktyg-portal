// ==================================================================
// Katalog över anläggningar: typ → fabrikat → modell, med kontrollpunkter
// hämtade ur respektive tillverkares installationsanvisning.
//
// Varje kontrollpunkt: { id, text, cond }
//   cond: true  = gäller bara under vissa förutsättningar; kan markeras "Ej aktuellt"
//   cond: false = ska alltid vara utförd
// Källan anges per modell så att entreprenören vet vilken anvisning som gäller.
// Lägg till nya fabrikat/modeller här – formuläret och PDF:en byggs från katalogen.
// ==================================================================

const ANL_TYPER = [
  { key: "mrv", label: "Minireningsverk (med efterpolering)" },
  { key: "sla", label: "Slamavskiljare med efterföljande rening" },
  { key: "annat", label: "Annat" },
];

const ANL_EFTERSTEG = [
  "Utsläppsbädd", "Markbädd", "Infiltration", "Kingspan BAGA BioModul", "Efterpoleringstunnlar",
  "Utsläpp direkt till dike", "Annat",
];

// Gäller alla tankar oavsett fabrikat
const KONTROLL_GEMENSAM = [
  { id: "g_skador", text: "Tanken och medföljande delar kontrollerade för transportskador före nedsättning", cond: false },
  { id: "g_placering", text: "Tanken placerad enligt situationsplanen, med in- och utlopp åt rätt håll, och står rakt i alla led", cond: false },
  { id: "g_inlopp", text: "Inkommande självfallsledning Ø 110 mm med minst 10 ‰ fall, utan svackor", cond: false },
  { id: "g_avluftning", text: "Avloppsstammen är avluftad över tak med fri lejd från utsläppspunkten (frågat fastighetsägaren)", cond: false },
  { id: "g_frost", text: "Tank och ledningar i mark frostskyddade/isolerade där det behövs", cond: false },
  { id: "g_lock", text: "Locket är låst/barnsäkert och marken lutar bort från locket", cond: false },
  { id: "g_tomning", text: "Slamtömning kan ske från uppställningsplatsen enligt ansökan (fri väg, fritt lock)", cond: false },
];

const KONTROLL_EFTERSTEG = [
  { id: "e_enligt", text: "Efterföljande rening (bädd/infiltration) utförd enligt tillståndet och ritningarna: mått, lager och schaktbotten", cond: false },
  { id: "e_fall", text: "Ledning från tank till spridarrör har fall utan svackor; spridarrör ligger våg­rätt med hålen nedåt", cond: false },
  { id: "e_luftning", text: "Luftningsrör med huv monterade på spridarrören", cond: true },
];

const ANL_FABRIKAT = [
  // ------------------------------------------------------------------
  {
    key: "conclean", label: "Conclean", typer: ["mrv"],
    modeller: [
      ...[["1", "1,9–2,3", 1415, 1405], ["2", "2,3–2,5", 1585, 1575], ["3", "2,5–2,8", 1855, 1845]].map(([hh, schakt, inl, utl]) => ({
        key: `conclean_basic_${hh}`, label: `Conclean Basic, ${hh} hushåll`, hushall: +hh,
        kalla: "Conclean, Installationsmanual för entreprenörer – Conclean Basic (2024-10-14)",
        fakta: `Schaktdjup ${schakt} m · inlopp ${inl} mm och utlopp ${utl} mm över tankbotten · manlucka Ø 600 mm`,
        kontroll: [
          { id: "cb_schakt", text: `Schaktdjupet ligger inom ${schakt} m`, cond: false },
          { id: "cb_teleskop", text: "Teleskopbetäckningen inom tillåten höjd (låg stos 350–650 mm, hög stos 650–950 mm); ingen trafik tyngre än personbil över tanken", cond: false },
          { id: "cb_forankring", text: "Grundvattnet kan stå över tillåtet nedsänkningsdjup – tanken förankrad med band", cond: true },
          { id: "cb_inlopp", text: "Inloppsröret når 100–200 mm in i tanken; utloppet har självfall", cond: false },
          { id: "cb_vatten", text: "Tanken vattenfylld ca 30 cm innan kringfyllning", cond: false },
          { id: "cb_fyllnad", text: "Kringfyllnad av självpackande singel/kross 8–16 mm", cond: false },
          { id: "cb_ventilation", text: "Extra ventilationsrör monterat eftersom stenkista, pumpbrunn eller bädd utan luftningsrör finns efter tanken", cond: true },
          { id: "cb_styrskap", text: "Styrskåpet nedgrävt till nivåmarkeringen, inte i direkt sol hela dagen; slangarna i skyddsrör 110 mm", cond: false },
          { id: "cb_el", text: "El 230 V på egen 10 A-säkring; elkabeln genom kabelgenomföringen, inte under marknivå", cond: false },
          { id: "cb_slangar", text: "Slangarna anslutna med slangklamrar (blå 19 mm luftning, röd 13 mm pump)", cond: false },
          { id: "cb_tominstr", text: "Platta med slamtömningsinstruktion monterad högst 20 cm under locket", cond: false },
          { id: "cb_uppstart", text: "Uppstart utförd: elen påslagen, självtest klart, tid och datum inställda", cond: false },
          { id: "cb_mapp", text: "Concleans mapp (manual, egenkontroll, journal, slamtömningsinstruktion) överlämnad till fastighetsägaren", cond: false },
        ],
      })),
      ...[["1", 795, 3750], ["2", 910, 4800], ["3", 1050, 6500]].map(([hh, gv, vol]) => ({
        key: `conclean_pro_${hh}`, label: `Conclean Professional, ${hh} hushåll`, hushall: +hh,
        kalla: "Conclean, Installationsmanual för entreprenörer – Conclean Professional 1–3 hushåll (2026-10-29)",
        fakta: `Tankvolym ${vol} l · tillåten grundvattennivå ${gv} mm över tankbotten`,
        kontroll: [
          { id: "cp_barlager", text: "Bärlager av hårt packad stenkross 0–8 mm, minst 150 mm tjockt", cond: false },
          { id: "cp_schakt", text: "Minst 500 mm arbetsutrymme runt tanken och minst 1 m till fasta installationer", cond: false },
          { id: "cp_frost", text: "Tank och vattenförande delar frostfritt förlagda (vanligen mer än 600 mm)", cond: false },
          { id: "cp_slant", text: "Tanken ligger närmare än 5 m från en slänt – stödvägg uppförd (minst 1 m från tanken, 0,5 m större än tanken)", cond: true },
          { id: "cp_gv", text: `Grundvattnet når aldrig högre än ${gv} mm över tankbotten, annars dränering med pump`, cond: false },
          { id: "cp_vatten", text: "Tanken fylld med ca 25 cm vatten innan kringfyllning", cond: false },
          { id: "cp_fyllnad", text: "Kringfyllnad av rundkornigt grus max 8/16 i lager om högst 30 cm, handpackat (ingen maskinpackning)", cond: false },
          { id: "cp_tomror", text: "Tomröret anslutet ovanför tankens maximala vattennivå", cond: false },
          { id: "cp_ventilation", text: "Extra ventilationsrör monterat eftersom bädd utan luftningsrör, stenkista eller pumpbrunn finns efter verket", cond: true },
          { id: "cp_stos", text: "Stosens tätningar korrekt monterade; teleskopet i nivå med markytan och omfyllt med 8/16", cond: false },
          { id: "cp_lock", text: "Locket förseglat och skruven så hårt åtdragen att ett barn inte kan öppna", cond: false },
          { id: "cp_uppstart", text: "Reningsverket driftsatt med el av entreprenören", cond: false },
          { id: "cp_intyg", text: "Entreprenörsintyg skickat till Conclean", cond: false },
        ],
      })),
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "baga", label: "Kingspan BAGA", typer: ["mrv", "sla"],
    modeller: [
      {
        key: "baga_bioficient_1", typ: "mrv", label: "BAGA BioFicient 1", hushall: 1,
        kalla: "Kingspan BAGA, Installationsanvisning BAGA BioFicient 1 (utg. 03, 2026-01-09)",
        fakta: "Marknivå–underkant inlopp 1 000 mm · totalhöjd 2 480 mm · självförankrande upp till 845 mm · max grundvatten 1 330 mm över botten",
        kontroll: [
          { id: "bf_botten", text: "Minst 200 mm massor packade till minst 90 % Standard Proctor under reningsverket; ytan plan och horisontell", cond: false },
          { id: "bf_gv", text: "Grundvattnet når aldrig högre än 50 mm under utloppet (1 330 mm över botten)", cond: false },
          { id: "bf_forankring", text: "Förankrat med 4 förankringsplattor Ø 600 mm och 50 mm band (krävs om vattnet kan stå över 845 mm, rekommenderas alltid)", cond: true },
          { id: "bf_fyllnad", text: "Återfyllning med kross/grus 4–16 mm (ingen matjord, lera eller stenmjöl), packad i takt med vattenfyllning 20–30 cm åt gången", cond: false },
          { id: "bf_tilluft", text: "Rörsetet för tilluften monterat", cond: false },
          { id: "bf_el", text: "Kabelrör Ø 50 förlagt; matning 230 V på separat 10 A-säkring, fast installation av behörig elinstallatör", cond: false },
          { id: "bf_trafik", text: "Fordonstrafik hålls minst 2,5 m från reningsverket", cond: false },
          { id: "bf_ventilation", text: "Ventilationen kontrollerad med rökpatron – rök syns vid takavluftningen", cond: false },
          { id: "bf_test", text: "Testkörning utförd: luftpump, pumpar, doserpump och larmlampa aktiverade", cond: false },
          { id: "bf_intyg", text: "Installationsintyg skickat till Kingspan BAGA; fastighetsägaren informerad om serviceavtal", cond: false },
        ],
      },
      {
        key: "baga_biodisc", typ: "mrv", label: "BAGA BioDisc (BA/BB/BC)",
        kalla: "Kingspan BAGA, Installationsanvisning BioDisc BA/BB respektive BC",
        fakta: "Kontrollera mått och tillåten grundvattennivå i anvisningen för aktuell storlek",
        kontroll: [
          { id: "bd_botten", text: "Packat underlag enligt anvisningen; tanken står plant", cond: false },
          { id: "bd_forankring", text: "Förankrad enligt anvisningen eftersom grundvattnet kan stå högre än tillåtet", cond: true },
          { id: "bd_fyllnad", text: "Återfyllning enligt anvisningen, packad i takt med vattenfyllning", cond: false },
          { id: "bd_el", text: "El ansluten enligt anvisningen av behörig elinstallatör", cond: false },
          { id: "bd_ventilation", text: "Ventilationen kontrollerad", cond: false },
          { id: "bd_test", text: "Testkörning utförd och larm kontrollerat", cond: false },
          { id: "bd_intyg", text: "Installationsintyg skickat till Kingspan BAGA", cond: false },
        ],
      },
      ...[["1", "1 hushåll", 1670], ["2", "2 hushåll", 1570], ["3-6", "3–6 hushåll", 1800]].map(([k, lbl, maxd]) => ({
        key: `baga_easy_g4_${k}`, typ: "sla", label: `BAGA Easy G4, ${lbl}`,
        kalla: `Kingspan BAGA, Installationsguide BAGA Easy G4 ${lbl}`,
        fakta: `Max ${maxd} mm från inloppsrörets centrum till marknivå · tryckledning PEM 40 mm (PEM 50 mm vid längre/högre pumpning)`,
        kontroll: [
          { id: "ez_schakt", text: "Schakt minst 600 mm utanför tanken och 200 mm djupare än botten; minst 200 mm massor packade till 90 % Standard Proctor i botten", cond: false },
          { id: "ez_djup", text: `Max ${maxd} mm från inloppsrörets centrum till marknivå; förhöjningssats monterad vid förlängd hals`, cond: false },
          { id: "ez_hals", text: "1 dm av halsen ligger över marknivå, inte i en sänka; locket inte tätslutande", cond: false },
          { id: "ez_tathet", text: "Tanken vattenfylld till under utloppet och kontrollerad för läckage", cond: false },
          { id: "ez_forankring", text: "Förankrad (förankringsduk, jordankare eller betongbalkar) eftersom grundvattnet kan stå över tankbotten", cond: true },
          { id: "ez_fyllnad", text: "Återfyllning med kross 4–16 mm eller grus/singel 8–20 mm i lager om ca 30 cm, packade till 90 % Standard Proctor", cond: false },
          { id: "ez_pump", text: "Transportsäkringarna på pumpen borttagna; tryckledning till bädden ansluten med rätt dimension", cond: false },
          { id: "ez_el", text: "Kabelrör och strömförsörjning fram till automatikskåpet; skåpet fixerat", cond: false },
          { id: "ez_ventilation", text: "Ventilationen kontrollerad", cond: false },
          { id: "ez_test", text: "Testkörning utförd; fastighetsägaren informerad om flockningsmedel", cond: false },
          { id: "ez_intyg", text: "Installationsintyg skickat till Kingspan BAGA", cond: false },
        ],
      })),
      {
        key: "baga_slamavskiljare", typ: "sla", label: "BAGA slamavskiljare (BioTank m.fl.)",
        kalla: "Kingspan BAGA, Installationsguide slamavskiljare",
        fakta: "Kontrollera mått och max djup i guiden för aktuell tank",
        kontroll: [
          { id: "ss_botten", text: "Packat underlag enligt guiden; tanken står plant", cond: false },
          { id: "ss_tathet", text: "Tanken vattenfylld och kontrollerad för läckage", cond: false },
          { id: "ss_forankring", text: "Förankrad eftersom grundvattnet kan stå över tankbotten", cond: true },
          { id: "ss_fyllnad", text: "Återfyllning enligt guiden, packad i lager", cond: false },
          { id: "ss_hals", text: "Halsen över marknivå och inte i en sänka; förhöjningssats vid förlängd hals", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "asio", label: "ASIO", typer: ["mrv"],
    modeller: [
      {
        key: "asio_monocomp", label: "AS-MONOcomp / DUO",
        kalla: "ASIO, installationsanvisning för aktuell modell",
        fakta: "Kontrollera mått, våtvolym och tillåten grundvattennivå i ASIO:s måttblad",
        kontroll: [
          { id: "as_botten", text: "Packat underlag enligt ASIO:s anvisning; tanken står plant", cond: false },
          { id: "as_forankring", text: "Förankrad enligt ASIO eftersom grundvattnet kan stå högre än tillåtet", cond: true },
          { id: "as_fyllnad", text: "Kringfyllnad enligt ASIO:s anvisning, packad i takt med vattenfyllning", cond: false },
          { id: "as_el", text: "El ansluten av behörig elinstallatör", cond: false },
          { id: "as_tominstr", text: "Slamtömningsinstruktion för slamsilo monterad", cond: false },
          { id: "as_uppstart", text: "Uppstart och funktionskontroll utförd", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "annat", label: "Annat fabrikat", typer: ["mrv", "sla", "annat"],
    modeller: [
      {
        key: "annat", label: "Annan modell (ange)",
        kalla: "Tillverkarens installationsanvisning",
        fakta: "",
        kontroll: [
          { id: "an_anvisning", text: "Installationen utförd enligt tillverkarens installationsanvisning", cond: false },
          { id: "an_forankring", text: "Tanken förankrad eftersom grundvattnet kan stå högre än tillåtet", cond: true },
          { id: "an_fyllnad", text: "Underlag och kringfyllnad enligt tillverkarens anvisning", cond: false },
          { id: "an_uppstart", text: "Uppstart och funktionskontroll utförd (gäller reningsverk)", cond: true },
        ],
      },
    ],
  },
];

// Gamla intyg hade fasta BAGA-val; översätt dem till katalogen
const ANL_GAMLA_TYPER = {
  "Infiltration/Markbädd": { typ: "sla", fabrikat: "annat", modell: "annat", efter: "Infiltration" },
  "Easy med infiltration": { typ: "sla", fabrikat: "baga", modell: "baga_easy_g4_1", efter: "Infiltration" },
  "Easy med markbädd": { typ: "sla", fabrikat: "baga", modell: "baga_easy_g4_1", efter: "Markbädd" },
  "BioTank": { typ: "sla", fabrikat: "baga", modell: "baga_slamavskiljare" },
  "BioFicient": { typ: "mrv", fabrikat: "baga", modell: "baga_bioficient_1" },
  "BioDisc": { typ: "mrv", fabrikat: "baga", modell: "baga_biodisc" },
  "Annat": { typ: "annat", fabrikat: "annat", modell: "annat" },
};

function anlFabrikat(key) { return ANL_FABRIKAT.find(f => f.key === key); }
function anlModell(fabKey, modKey) {
  const f = anlFabrikat(fabKey);
  return f ? f.modeller.find(m => m.key === modKey) : null;
}
function anlModellerFor(fabKey, typKey) {
  const f = anlFabrikat(fabKey);
  if (!f) return [];
  return f.modeller.filter(m => !m.typ || !typKey || m.typ === typKey || f.key === "annat");
}
