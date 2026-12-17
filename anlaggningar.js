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
  { key: "sluten", label: "Sluten tank" },
  { key: "annat", label: "Annat" },
];

const ANL_EFTERSTEG = [
  "Utsläppsbädd", "Markbädd", "Infiltration", "Biomoduler / kompaktfilter", "Efterpoleringstunnlar",
  "Utsläpp direkt till dike", "Annat",
];
// Särskilda val: sluten tank har ingen rening efter, och delanläggning 2 kan dela bädd med 1
const EFTER_INGEN = "Ingen (sluten tank)";
const EFTER_GEMENSAM = "Gemensam med delanläggning 1";

// Gäller alla slutna tankar, även när tillverkarens egna punkter finns
const KONTROLL_SLUTEN_BAS = [
  { id: "st_volym", text: "Tankens volym är minst den som anges i beslutet", cond: false },
  { id: "st_bara_wc", text: "Bara WC är anslutet – inget bad-, disk- eller tvättvatten går till tanken", cond: true },
  { id: "st_tat", text: "Tanken vattenfylld och kontrollerad för läckage", cond: false },
];

// Allmänna kontrollpunkter för sluten tank – byts mot tillverkarens när anvisningen finns i katalogen
const KONTROLL_SLUTEN = [
  { id: "st_volym", text: "Tankens volym är minst den som anges i beslutet", cond: false },
  { id: "st_ce", text: "Tanken är CE-märkt/typgodkänd för sluten tank", cond: false },
  { id: "st_larm", text: "Nivålarm (överfyllnadslarm) installerat och provat – larmar inne i bostaden", cond: false },
  { id: "st_bara_wc", text: "Bara WC är anslutet – inget bad-, disk- eller tvättvatten går till tanken", cond: true },
  { id: "st_tat", text: "Tanken vattenfylld och kontrollerad för läckage", cond: false },
  { id: "st_forankring", text: "Tanken förankrad eftersom grundvattnet kan stå över tankbotten", cond: true },
  { id: "st_sugledning", text: "Fast sugledning till uppställningsplatsen, med koppling under lock och frostskydd", cond: true },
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
        key: `conclean_basic_${hh}`, label: `Conclean Basic, ${hh} hushåll`, hushall: +hh, inlopp_mm: inl,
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
        key: "baga_bioficient_1", typ: "mrv", label: "BAGA BioFicient 1", hushall: 1, inlopp_mm: 1480, gv_max_mm: 1330, sjalv_mm: 845,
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
    key: "watersystems", label: "Watersystems (WSB Clean)", typer: ["mrv"],
    modeller: [
      ...[
        ["1_singel", "1 hushåll, singelbrunn (betong)", 1, "2026-01-12", "betong"],
        ["1_dubbel", "1 hushåll, dubbelbrunn (betong)", 1, "2022-09-22", "betong"],
        ["1_trio", "1 hushåll, Trio plastbrunn", 1, "2026-10-22", "plast"],
        ["2_singel", "2 hushåll, singelbrunn (betong)", 2, "2023-09-05", "betong"],
        ["2_dubbel", "2 hushåll, dubbelbrunn (betong)", 2, "2024-10-17", "betong"],
        ["3", "3 hushåll (betong)", 3, "2023-10-26", "betong"],
        ["4", "4 hushåll (betong)", 4, "2023-10-26", "betong"],
        ["25pe", "25 PE SOP (betong)", null, "2022-09-26", "betong"],
      ].map(([k, lbl, hh, datum, mat]) => ({
        key: `wsb_${k}`, label: `WSB Clean, ${lbl}`, hushall: hh,
        kalla: `Watersystems, Installationsanvisning WSB Clean ${lbl} (${datum})`,
        fakta: mat === "plast"
          ? "Förhöjningshals max 500 mm · locken 3–8 cm över mark · styrskåp högst 10 m från brunnen · utan självfall krävs extern WSB-pumpbrunn"
          : "Förhöjningsringar max 500 mm utan att fråga leverantören · styrskåp högst 10 m från brunnen · pumpning max 1 m lyfthöjd och 10 m tryckledning (PEM 40)",
        kontroll: mat === "plast" ? [
          { id: "wp_botten", text: "Komprimerat underlag av sand/grus minst 0,2 m (eller betongplatta)", cond: false },
          { id: "wp_inlopp", text: "Inlopp A riktat mot inkommande ledning; rätt variant (standard/spegelvänd) kontrollerad", cond: false },
          { id: "wp_vatten", text: "Fixerad genom att halva volymen i alla tre kamrarna fylldes med vatten; vattennivån minst lika hög som fyllnaden under återfyllning", cond: false },
          { id: "wp_fyllnad", text: "Återfyllning med rundkornig sand/grus (1-4 till 2-16) i lager om 30 cm, handpackat med 15 kg handstamp – ingen motordriven padda, ingen utgrävd jord", cond: false },
          { id: "wp_betong", text: "Osäker mark eller högt grundvatten – minst 0,25 m jordfuktig betong B15 runt sockeln, utlagd för hand, och dränering under anläggningen", cond: true },
          { id: "wp_forstarkning", text: "Förstärkningsröret (K) justerat 5–8 cm under mark, fyllt med sand och proppen monterad", cond: false },
          { id: "wp_hals", text: "Förhöjningshalsen högst 500 mm; locken 3–8 cm över marknivå", cond: false },
          { id: "wp_pumpbrunn", text: "Självfall saknas – extern WSB-pumpbrunn installerad (helst med bräddavlopp) och pumpen provisoriskt inkopplad", cond: true },
          { id: "wp_ror", text: "Ø 110 mm rör från anslutning B till styrskåpet utan böjar; tre 30°-böjar upp under skåpet", cond: false },
          { id: "wp_avluftning", text: "Avluftning med uppstick minst 50 cm över mark", cond: false },
          { id: "w_skap", text: "Styrskåpet högst 10 m från brunnen; grus eller makadam runt brunn och skåp", cond: false },
          { id: "w_el", text: "Fast 230 V till skåpets uttag (3-ledare 1,5 mm², 10 A) med separat jordfelsbrytare, utförd av elektriker", cond: false },
          { id: "w_ovidkommande", text: "Inget drän-, regn- eller backspolningsvatten leds till reningsverket", cond: false },
          { id: "w_lock", text: "Locken fastsatta och barnsäkra", cond: false },
          { id: "w_kontrollplan", text: "Watersystems kontrollplan ifylld på deras hemsida för att beställa driftsättning", cond: false },
        ] : [
          { id: "wb_botten", text: "Stadig, jämn och avvägd botten med 10–20 cm packat grus eller makadam", cond: false },
          { id: "wb_lyft", text: "Brunnarna lyfta med vajerlyft och bult (M24 brunn, M16 kona), inte lyftklor; lyftverktygen borttagna efter lyft", cond: false },
          { id: "wb_avstand", text: "Flera brunnar: placerade i gemensam grop med ca 0,5–1 m mellanrum", cond: true },
          { id: "wb_tatning", text: "Tätningslisten (27×27 mm) centrerad på bottendelens yttre fläns; konan nedlyft rakt ovanifrån utan att gunga", cond: false },
          { id: "wb_kona", text: "Hålet i konan riktat rakt mot styrskåpets plats", cond: false },
          { id: "wb_flock", text: "Flockningsmedelstanken lyft upp och ställd på mellanväggen", cond: true },
          { id: "wb_hojd", text: "Förhöjningsringar högst 500 mm; locket i eller strax över marknivå", cond: false },
          { id: "wb_grundvatten", text: "Grundvattnet kan nå utloppsrörets underkant – dränering utförd", cond: true },
          { id: "wb_fyllnad", text: "Återfyllning utan stora stenar, väl packad särskilt under och runt ledningarna", cond: false },
          { id: "wb_utlopp", text: "Utlopp med självfall, eller pumpning i PEM 40 (max 1 m lyft, 10 m) med bräddavlopp via grenrör 45°", cond: false },
          { id: "wb_kabelskydd", text: "Ø 110 mm dubbelväggigt kabelskydd eller markrör till styrskåpet utan skarpa böjar; tre 30°-böjar upp under skåpet", cond: false },
          { id: "wb_avluftning", text: "Avluftning från konan till snöfri plats, med konstant lutning uppåt (inget vattenlås)", cond: false },
          { id: "w_skap", text: "Styrskåpet högst 10 m från brunnen, nedgrävt så att undre luckans nederkant hamnar 5–10 cm under mark; grus runt brunn och skåp", cond: false },
          { id: "w_el", text: "Fast 230 V till skåpets uttag (3-ledare 1,5 mm², 10 A) med separat jordfelsbrytare, utförd av elektriker", cond: false },
          { id: "w_ovidkommande", text: "Inget drän-, regn- eller backspolningsvatten leds till reningsverket", cond: false },
          { id: "w_lock", text: "Locken fastsatta och barnsäkra (lockringen fastskruvad)", cond: false },
          { id: "w_kontrollplan", text: "Watersystems kontrollplan ifylld på deras hemsida för att beställa driftsättning", cond: false },
        ],
      })),
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "tranas", label: "Tranås Cementvarufabrik", typer: ["sla"],
    modeller: [
      ...[
        ["2", "2 m3, 1 hushåll", "2019-09-23", 1],
        ["4", "4 m3, 2 hushåll", "2021-04-14", 2],
        ["xl", "Tranåsbrunnen XL 5–7 m3", "2019-09-27", null],
      ].map(([k, lbl, datum, hh]) => ({
        key: `tranas_${k}`, typ: "sla", label: `Tranås slamavskiljare ${lbl}`, hushall: hh,
        kalla: `Tranås Cementvarufabrik, Läggningsanvisning slamavskiljare ${lbl} (${datum})`,
        fakta: k === "xl" ? "Grop minst 2,8 m i diameter · stålfiberbetong · EN 12566-1"
          : k === "4" ? "Två brunnar i gemensam grop, 0,5–1 m mellanrum · stålfiberbetong · EN 12566-1"
          : "Grop minst 2 m i diameter · stålfiberbetong · EN 12566-1",
        kontroll: [
          { id: "tr_botten", text: "Stadig, jämn och avvägd botten med 10–20 cm packat grus eller makadam", cond: false },
          { id: "tr_lyft", text: k === "xl" ? "Lyft med vajerögla och bult (M24 botten, M16 kona) och minst 2 m långa stroppar" : "Lyft med CE-märkta lyftsaxar för 60–75 mm gods och 2 000 kg; bottendelen inte släpad i sidled", cond: false },
          ...(k === "4" ? [{ id: "tr_mellan", text: "Mellanföringsröret monterat; långt T-rör vid utloppet på brunn 1 och kort T-rör vid utloppet på brunn 2", cond: false }]
            : [{ id: "tr_tror", text: k === "xl" ? "Inkommande rör inskjutet ca 100 mm; utgående ledning ansluten till det utstickande röret" : "T-röret monterat på utgående ledning i tredje kammaren", cond: false }]),
          { id: "tr_muffar", text: "Gummimuffar monterade vid in- och utlopp; anslutande rör sticker in ca 100 mm", cond: false },
          { id: "tr_tatning", text: "Tätningslisterna rätt placerade och konorna lyfta rakt på plats", cond: false },
          { id: "tr_grundvatten", text: "Grundvattnet kan nå utloppsrörets underkant – dränering utförd", cond: true },
          { id: "tr_fyllnad", text: "Återfyllning utan stora stenar, väl packad särskilt under och runt ledningarna", cond: false },
          { id: "tr_vattenfylld", text: "Brunnen vattenfylld från kammare tre till ett före drifttagning", cond: false },
          { id: "tr_avluftning", text: "Avloppssystemet avluftat över nock på hustaket", cond: false },
        ],
      })),
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "fann", label: "FANN", typer: ["sla", "sluten"],
    modeller: [
      ...[["sa2000", "FANN SA 2000ce slamavskiljare", false], ["sa2000_pint", "FANN SA 2000ce med PINT (pump i tanken)", true]].map(([k, lbl, pint]) => ({
        key: `fann_${k}`, typ: "sla", label: lbl,
        kalla: "FANN, installationsanvisning SA 2000ce" + (pint ? " och PINT" : "") + " – sammanställt i Installationsreferens enskilt avlopp, 2026-12-16",
        fakta: "5 pe WC+BDT eller 10 pe BDT · manhål 600 mm · max 1 m återfyllnad med befintliga massor (mer kräver cellplast och högst 80 cm befintliga massor)"
          + (pint ? " · PINT: pumpbrunn Ø 600, Xylem SXM-2, 230 V/250 W" : ""),
        kontroll: [
          { id: "fa_gv", text: "Högsta grundvatten når aldrig över underkant av utloppet", cond: false },
          { id: "fa_botten", text: "Minst 25 cm stenfritt grus 2–8 mm under tanken", cond: true },
          { id: "fa_kring", text: "Minst 25 cm grus 2–8 mm runt tanken; resten befintliga massor upp till 32 mm", cond: false },
          { id: "fa_forankring", text: "Högt grundvatten, lera eller silt – förankrad med fiberduk klass N2 minst 2 m bred, eller spännband i berg, platta eller pålar", cond: true },
          { id: "fa_aterfyllnad", text: "Återfyllnad över tanken högst 1 m befintliga massor; vid mer: cellplast och högst 80 cm befintliga massor", cond: false },
          { id: "fa_hals", text: "Förhöjning med FANN:s förhöjnings- och skarvsatser vid behov", cond: true },
          ...(pint ? [
            { id: "fa_el", text: "Eluttag med rätt IP-klass; kabel i kabelskyddsrör", cond: false },
            { id: "fa_larm", text: "Nivålarm monterat (rekommenderas av FANN, RSK 561 85 08)", cond: false },
            { id: "fa_backventil", text: "Backventil på pumpledningen vid pumpning över 30 m", cond: true },
            { id: "fa_varmekabel", text: "Värmekabel på pumpledning där frysrisk finns", cond: true },
            { id: "fa_tackning", text: "Bädden ligger ytligt med ca 30 cm täckning vid pumpning", cond: false },
          ] : []),
        ],
      })),
      {
        key: "fann_st3000", typ: "sluten", label: "FANN sluten tank ST 3000L", inlopp_mm: 920, gv_max_mm: 920,
        kalla: "FANN, Monteringsanvisning Sluten tank ST 3000L (2026-02-09)",
        fakta: "3,6 × 1,2 × 1,08 m · NC 3 m³ (ca 3,5 m³ med inlopp på ovansidan) · inlopp 0,92 m över tankbotten · minsta schakt ca 4,2 × 1,7 × 1,6 m",
        kontroll: [
          { id: "fst_mark", text: "Förlagd i fast mark – inte i lös lera, dy eller torv", cond: false },
          { id: "fst_gv", text: "Högsta grundvattennivån når inte över underkant ordinarie inlopp (0,92 m över tankbotten); gropen dränerad vid risk", cond: false },
          { id: "fst_sughojd", text: "Nivåskillnaden mellan tankbotten och slambilens anslutning är högst 6 m", cond: false },
          { id: "fst_skydd", text: "Skyddsfyllning ca 25 cm under och vid sidan (2–8 mm eller befintliga massor upp till 32 mm utan vassa stenar), väl packad mot tankens nedre del", cond: false },
          { id: "fst_forankring", text: "Förankrad: minst 50 cm återfyllning, eller fiberduk N2 minst 2 m bred med 40 cm grav på varje långsida och 30 cm återfyllning, eller två korrosionsbeständiga spännband och 30 cm återfyllning", cond: true },
          { id: "fst_aterfyll", text: "Återfyllning över hjässan högst 1 m (mer kräver markisolering och högst 80 cm befintliga massor)", cond: false },
          { id: "fst_inlopp", text: "Tilloppsledningen har minst 1:100 fall och är packad under röret; spolbrunn vid riktningsändring", cond: false },
          { id: "fst_stos", text: "Förhöjningsstosen monterad med alla åtta byglar innan tanken vattenfylldes, och kontrollerad med ca 0,5 l vatten", cond: false },
          { id: "fst_lock", text: "Grönt PE 700-lock låst med låsband; reservlåsband kvar på lockets undersida", cond: false },
          { id: "fst_larm", text: "FANN nivålarm monterat enligt den separata anvisningen", cond: false },
          { id: "fst_teleskop", text: "Teleskoplock används – separat luftning av tanken installerad", cond: true },
          { id: "fst_trafik", text: "Ingen trafiklast över tanken", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "uponor", label: "Uponor", typer: ["sla", "sluten"],
    modeller: [
      {
        key: "uponor_24_pump", typ: "sla", label: "Uponor slamavskiljare 2,4 m3 med pump",
        kalla: "Uponor, installationsanvisning slamavskiljare 2,4 m3 – sammanställt i Installationsreferens enskilt avlopp, 2026-12-16",
        fakta: "5 pe, 850 l/dygn · max installationsdjup 2,4 m · max grundvatten 1 135 mm (vattengång inlopp) · pump Xylem SXM3 0,55 kW",
        kontroll: [
          { id: "up_botten", text: "10 cm komprimerad sand eller grus under tanken", cond: false },
          { id: "up_fall", text: "Avloppsledning hus–tank med minst 20 ‰ fall", cond: false },
          { id: "up_gv", text: "Grundvattnet når aldrig över 1 135 mm (vattengång inlopp); installationsdjup högst 2,4 m", cond: false },
          { id: "up_kring", text: "Kringfyllning med sand eller grus i lager om 30 cm, maskinellt komprimerat till minst 97 % SP", cond: false },
          { id: "up_forankring", text: "Högt grundvatten – förankrad med Uponors förankringssystem (plattor och spännband)", cond: true },
          { id: "up_utlopp", text: "Tryckledning: 40 mm upp till 50 m, 50 mm upp till 100 m", cond: false },
          { id: "up_el", text: "El av behörig elektriker: brytare vid tanken och kopplingsdosa minst IP44 på stigarröret", cond: false },
          { id: "up_larm", text: "Larm monterat (Uponor hänvisar till sitt trådlösa VA-larm)", cond: true },
        ],
      },
      {
        key: "uponor_10", typ: "sla", label: "Uponor slamavskiljare 1,0 m3",
        kalla: "Uponor, installationsanvisning slamavskiljare 1,0 m3 – sammanställt i Installationsreferens enskilt avlopp, 2026-12-16",
        fakta: "Förlängning med 400 mm förhöjningsrör och tätningsringar · fiberduk och rördelar levereras inne i tanken",
        kontroll: [
          { id: "up_botten", text: "10 cm komprimerad sand eller grus under tanken", cond: false },
          { id: "up_kring", text: "Kringfyllning med sand eller grus i lager om 30 cm, maskinellt komprimerat till minst 97 % SP", cond: false },
          { id: "up_forankring", text: "Högt grundvatten – förankrad med Uponors förankringssystem", cond: true },
          { id: "up_forlangning", text: "Förlängning gjord med Uponors förhöjningsrör och tätningsringar", cond: true },
          { id: "up_delar", text: "Fiberduk och rördelar som levererats inne i tanken uttagna och använda", cond: false },
        ],
      },
      {
        key: "uponor_sluten_3", typ: "sluten", label: "Uponor sluten tank 3 m3", gv_max_mm: 1000,
        kalla: "Uponor, Installationsanvisning sluten tank 3 m³ (06/2021)",
        fakta: "2400 × 1630 × 1175 mm · max 1 m återfyllning över hjässan · högsta grundvatten 1 m över tankbotten",
        kontroll: [
          { id: "up3_bad", text: "Tanken står i våg på stenfri sand- eller grusbädd minst 10 cm tjock, packad och horisontell", cond: false },
          { id: "up3_gv", text: "Högsta grundvattennivån är högst 1 m över tankbotten", cond: false },
          { id: "up3_djup", text: "Högst 1 m återfyllning över tankens hjässa", cond: false },
          { id: "up3_dranering", text: "Tät jord eller berg – avskärande dränering eller dräneringsbrunn anlagd", cond: true },
          { id: "up3_forankring", text: "Förankrad med två Uponor förankringssystem (1003563); banden går inte över inkommande rör", cond: true },
          { id: "up3_ror", text: "Tömningsröret monterat och smort, 110 mm-anslutningen vänd mot huset; packat under inkommande rör", cond: false },
          { id: "up3_aterfyll", text: "Återfyllt med stenfri sand/grus, packad i lager om ca 20 cm – inte packat ovanpå tanken", cond: false },
          { id: "up3_larm", text: "Fyllnadslarm monterat med givaren ca 30 cm under inkommande rör (ca 200 l buffert efter larm)", cond: false },
          { id: "up3_frost", text: "Tanken frostisolerad med markskivor", cond: true },
        ],
      },
      {
        key: "uponor_sluten_53", typ: "sluten", label: "Uponor sluten tank 5,3 m3", gv_max_mm: 500,
        kalla: "Uponor, Installationsanvisning sluten tank 5,3 m³ (06/2021)",
        fakta: "Ø 2400 mm, höjd 1565 mm · max 0,75 m över tankens överdel · högsta grundvatten 0,5 m över tankbotten",
        kontroll: [
          { id: "up5_schakt", text: "Schaktbotten utjämnad och packad; tanken står vågrätt", cond: false },
          { id: "up5_gv", text: "Högsta grundvattennivån är högst 0,5 m över tankbotten", cond: false },
          { id: "up5_djup", text: "Högst 0,75 m återfyllning över tankens överdel", cond: false },
          { id: "up5_dranering", text: "Lera eller berg i schaktet – schaktet dränerat", cond: true },
          { id: "up5_forankring", text: "Förankrad med tre set Uponor förankringssystem vid ankarsymbolerna (minst 0,45 m överfyllnad), eller i 10 cm betongfundament med sex rostfria byglar och 10 cm sand", cond: true },
          { id: "up5_stigare", text: "Stigarröret står i våg med horisontell anslutning mot tanken och är kapat så att locket hamnar rätt mot marken", cond: false },
          { id: "up5_aterfyll", text: "Återfyllt med stenfri sand, packad i lager om ca 20 cm", cond: false },
          { id: "up5_larm", text: "Högnivålarm: givaren med markeringstejpen i jämnhöjd med inloppets överdel; larmenheten synlig inne i huset, kabeln i skyddsrör", cond: false },
          { id: "up5_lock", text: "Tömningsrörets lock säkrat mot barn (åtdraget, låsbart eller skruvat)", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "pipelife", label: "Pipelife", typer: ["sla"],
    modeller: [
      {
        key: "pipelife_septic3", typ: "sla", label: "Pipelife Septic III trekammarbrunn",
        kalla: "Pipelife, installationsanvisning Septic III – sammanställt i Installationsreferens enskilt avlopp, 2026-12-16",
        fakta: "2 000 l, PE, 145 kg · 2 200 × 1 445 × 1 160 mm · max 1,5 m återfyllnad över hjässan",
        kontroll: [
          { id: "pl_botten", text: "Fottrampad sandbädd under tanken", cond: false },
          { id: "pl_kring", text: "Kringfylld med komprimerad sand", cond: false },
          { id: "pl_aterfyllnad", text: "Återfyllnad högst 1,5 m över hjässan", cond: false },
          { id: "pl_fall", text: "Inloppsledning med minst 20 ‰ fall", cond: false },
          { id: "pl_pumpbrunn", text: "Pumpbrunn: 110 mm rör från tanken med minst 10 ‰ fall; PE 40 på utloppet (PE 32 max 50 m vid 2,5 m lyfthöjd)", cond: true },
          { id: "pl_forankring", text: "Högt grundvatten – tanken förankrad", cond: true },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "cipax", label: "Cipax", typer: ["sluten"],
    modeller: [
      {
        key: "cipax_sluten_6000", typ: "sluten", label: "Cipax sluten tank 6000 L (art 23060)", inlopp_mm: 1055, gv_max_mm: 950,
        kalla: "Cipax, Installation och användarhandbok Sluten tank 6000L (utgåva 1)",
        fakta: "6000 L · inlopp 1055 mm över tankbotten · grundvatten högst 950 mm över tankbotten · installationsdjup högst 1950 mm · lyftkraft tom tank 60 000 N",
        kontroll: [
          { id: "cx6_mark", text: "Väldränerad och fast mark – inte sank eller lös; ingen risk för överkörning av t.ex. personbil", cond: false },
          { id: "cx6_gv", text: "Högsta grundvattennivån är högst 950 mm över tankbotten och når aldrig inloppsröret", cond: false },
          { id: "cx6_djup", text: "Installationsdjupet är högst 1950 mm", cond: false },
          { id: "cx6_grop", text: "Gropen minst ca 50 cm större än tanken runt om; dränering ut från gropen vid risk för grundvatten", cond: false },
          { id: "cx6_bad", text: "Tanken står på minst 150 mm avplanad, väldränerad grus- eller sandbädd utan vassa stenar", cond: false },
          { id: "cx6_forankring", text: "Grundvatten kan nå tanken – förankrad med åldersbeständiga band och ankarplattor dimensionerade för 60 000 N lyftkraft (6 ton), eller förankringsduk; inga vassa bandlås mot tanken", cond: true },
          { id: "cx6_inlopp", text: "Inloppsröret inskjutet ca 200 mm i tanken", cond: false },
          { id: "cx6_hals", text: "Förhöjningshals monterad med tätmassa och skruvarna åtdragna växelvis tills halsen bottnat", cond: true },
          { id: "cx6_aterfyll", text: "Återfyllt med grus eller sand utan vassa stenar minst 200 mm runt om, väl ifyllt vid nederkanten och i de genomgående hålen – ingen markvibrator", cond: false },
          { id: "cx6_larm", text: "Nivålarm (Cipax 606171 eller 606181) monterat i kanten ca 90° mot inloppet; larmar när ca 300 L återstår", cond: false },
          { id: "cx6_tomning", text: "Separat tömningsrör – ventilationsrör av minst samma dimension monterat", cond: true },
          { id: "cx6_lock", text: "Locket låst med verktyg; högst 250 kg last på lock och sarg", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "kingspan_vpi", label: "Kingspan VPI (glasfibertankar)", typer: ["sluten"],
    modeller: [
      {
        key: "vpi_samletank", typ: "sluten", label: "Kingspan VPI sluten tank (samletank) i glasfiber",
        kalla: "Kingspan VPI, Transport- og nedleggingsanvisning for tanker i GRP (mars 2025, norska)",
        fakta: "Överfyllnad 500–1000 mm · 200 mm komprimerat underlag · minst 500 mm till schaktväggen i stabil mark",
        kontroll: [
          { id: "vpi_mottag", text: "Manlucka och stosar kontrollerade för skador vid mottagandet", cond: false },
          { id: "vpi_bad", text: "Minst 200 mm komprimerat och plant underlag av föreskrivna massor (även ovanpå en betongplatta)", cond: false },
          { id: "vpi_massor", text: "Omfyllning med makadam 8–16 mm eller grus högst 20 mm (tank upp till 15 m³), inte befintliga massor; avslutad ca 200 mm över tanken", cond: false },
          { id: "vpi_pack", text: "Packat i lager, särskilt under tankens nedre kvartscirkel; vattenfyllt i takt med återfyllningen", cond: false },
          { id: "vpi_overfyllnad", text: "Överfyllnaden är 500–1000 mm", cond: false },
          { id: "vpi_grav", text: "Minst 500 mm till schaktväggen; i lösa massor minst en tankdiameter och fiberduk mot schaktväggen", cond: false },
          { id: "vpi_forankring", text: "Högt grundvatten – förankrad i berg, betongplatta, betongbalkar eller jordankare med rundslingor (inte metall), minst 1,3 gånger lyftkraften", cond: true },
          { id: "vpi_trafik", text: "Trafiklast – körbar installation med betongplatta eller asfalt/plattor enligt anvisningen", cond: true },
          { id: "vpi_luft", text: "Tilloppsledningen har fall mot tanken och tanken luftas via husets luftning över tak", cond: false },
        ],
      },
    ],
  },
  // ------------------------------------------------------------------
  {
    key: "annat", label: "Annat fabrikat", typer: ["mrv", "sla", "sluten", "annat"],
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

// Äldre namn på efterföljande rening
const ANL_GAMLA_EFTERSTEG = { "Kingspan BAGA BioModul": "Biomoduler / kompaktfilter" };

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
