# Niveaumotor v1: simulering, F1-verifikation og afsluttende validering (2026-12-02)

> **Simulering er ikke evidens for læringseffekt.** Rapporten beskriver motorens adfærd for syntetiske elever under
> antagelserne i `../../README-level-engine-sim.md` §3. Syntetisk evne er ikke kalibreret mod rigtige elever.
> Når rapporten siger "bedre", menes en **teknisk forbedring under syntetiske antagelser**: niveauet ligger tættere på
> designets eget mål (θ75), og opgaverne passer bedre. Det er ikke en påvist læringseffekt.

| | |
|---|---|
| Motor | `level-flow.ts` + migration `20261029120000` på origin/main `5ac7b517f6022183dc4b306c8f8947df45248613`, **uændret** (importeres i simulatoren) |
| Simulator | `level-engine-sim.mjs`. Runde 1 kørte med v1.0.0; F1- og F3-kørslerne med koden før versionsstemplet (stikprøvekontrolleret identisk med v1.1.0, §A); holdout og bankstørrelse med v1.1.0 |
| Kørt i alt | **179 konfigurationer, 51.180 simulerede elever, 39.280.000 simulerede svar** (`counts.json`, hver konfiguration talt én gang) |
| Rå data | `raw/*.json` (aggregerede resultater pr. konfiguration og profil, maskinlæsbare) |
| Tal og kurver | `tables.md` (genereret, inkl. holdout-dommen), `holdout-verdict.json` og `curves.html` (baseline-kurver) |
| Fastlåsning | `FASTLAAS-R2-HOLDOUT.md`, committet lokalt i `fb8af754499b7ad02b5e916b1193a1cc0dac69bb` **før** holdout blev kørt |

**Optælling** (pr. suite, ingen dubletter):

| Suite | Konfigurationer | Elever | Svar | Seeds |
|---|---|---|---|---|
| baseline | 2 | 1.800 | 900.000 | S1 |
| models | 8 | 5.600 | 2.800.000 | S1 |
| banks | 7 | 4.900 | 2.100.000 | S1 |
| sensitivity (F3) | 45 | 10.800 | 5.400.000 | S1 |
| f1 (politikker) | 54 | 12.960 | 12.960.000 | S1 |
| banksize | 15 | 3.600 | 3.600.000 | S1 |
| holdout | 48 | 11.520 | 11.520.000 | **S2** |

Ikke talt med:
- smoke-kørsler og udviklingskørsler;
- to stikprøve-genkørsler (360.000 svar) og testsuitens kørsler;
- delresultater fra kørsler, som Claude Code stoppede på grund af lav hukommelse. Tre af dem blev kasseret og regnet om under v1.1.0.

Reproduktion (én konfiguration pr. proces):
```
node tools/question-mix-sim/level-engine-sim.mjs --suite <suite> --pupils 30 --length 1000 --out <dir> --part <i>
node tools/question-mix-sim/level-engine-sim.mjs --suite <suite> --pupils 30 --length 1000 --out <dir>      # samler
node tools/question-mix-sim/level-engine-report.mjs <dir> <rapportmappe>
```
Suiterne `baseline`, `models` og `banks` kørte med `--pupils 100 --length 500`, og `sensitivity` med `--pupils 30 --length 500`.

## Kort fortalt

1. **F1 er reel i den rigtige kode.** Niveauet kollapser, når de opgaver, der passer til eleven, er brugt op. Det er
   verificeret i kildekoden, reproduceret svar for svar mod den rigtige SQL i PGlite og observeret i simulatoren.
   **Det er ikke observeret i produktionen**, fordi der ikke har været adgang dertil.
2. **Runde 2-kandidaten bestod ikke holdout** (26 af 37 kontroller). På den rigtige bankform fjerner den
   kollapset helt: niveauafvigelsen falder fra 12,7 til 0,4 celler, og passende opgaver stiger fra 4 % til
   49 %. Den har dog to alvorlige svagheder:
   - fold-beskyttelsen **fryser niveauet**, når banken har et hul (gap-banken: 40 % af gætterne bliver
     stående over 1.000);
   - svage elever får stadig mange ekstremt svære opgaver på den rigtige bankform.

   Resultatet er negativt for kandidaten i fastlåst form, men retningen er stærkt understøttet.
3. **En større bank alene udskyder F1 i stedet for at fjerne det.** Den uændrede motor kræver omkring
   120–250 opgaver pr. celle for 1.000 svar pr. elev (+3.300 til +7.700 opgaver i forhold til snapshottet).
   Kandidaten klarer sig med den nuværende bank.
4. **F3 er et selvstændigt spor.** Hurtigere klatring koster flere store fald. "min 30" er det mest skånsomme
   alternativ, men intet anbefales til produktion i denne ordre.

## A. Endelig baseline (den nuværende motor)

Runde 1's baseline (S1, M1, 100 elever pr. profil, 500 svar) står uændret i §1–§4 nedenfor og i `tables.md`. Holdout
bekræfter billedet på nye seeds (S2) og andre svarmodeller. Middel over profilerne A–D og F–H:

| Scenarie (S2, 1.000 svar) | Kollaps | abs(e) median | Passende | Ekstremt svær | Gætter: slutniveau |
|---|---|---|---|---|---|
| H1 real · M3 | 0,84 | 12,69 | 0,04 | 0,71 | 1 |
| H2 uniform · M4 | 0,16 | 3,73 | 0,22 | 0,14 | 1 |
| H3 gap · M2 | 0,14 | 4,10 | 0,09 | 0,27 | 1 |
| H4 real · M1 + hukommelse 0,5 | 0,85 | 12,60 | 0,04 | 0,72 | 1 |

Kollapset vokser med forløbets længde på den rigtige bankform. Andelen ved 200, 500 og 1.000 svar er 0,14, 0,71 og
0,84 (H1).

Stikprøvekontrol af versionsintegriteten: én F1-konfiguration (240.000 svar) og én F3-konfiguration (120.000 svar)
blev genkørt med v1.1.0. Profilresultaterne var byte-identiske med de gemte, når man ser bort fra det nye
målepunkt "maks. visninger".

## B. F1-verifikation mod produktionskoden og SQL

| Påstand | Evidensniveau |
|---|---|
| Udvælgelse af de nærmeste ubrugte opgaver; gentagelse kun ved total udtømning, forkerte og ældste først; gentagelser foldes ikke; −3× ned | **Kildeverificeret** (`index.ts`, `level-flow.ts`, migration B) |
| Niveauet kollapser til 1, mens der findes passende, besvarede opgaver; den første gentagelse er den ældste forkerte | **Reproduceret i integrationstest** mod den rigtige SQL (`level-engine-sim-sql-parity.test.mjs`) |
| Kollaps hos 54–99 % af profilerne på den rigtige bankform | **Observeret i simulatoren** |
| Forekommer hos rigtige elever | **Ikke observeret.** Kræver den klargjorte produktionskontrol (§I) |

SQL-pariteten dækker følgende. Simulatoren og den rigtige kæde giver samme niveau, opgave, svar og
gentagelsesflag i hvert eneste af 90 trin. Kæden er `advance_student_level`, `get_level_questions_for_student`,
`loadLevelPlan`/`orderByLevel` og `request_repeat_level_question_for_student`, kørt i PGlite med migrationerne #351, A og B.

Dækningen er bevidst smal:
- én elev og én bankform (70 MC-opgaver);
- historie med klassetrin 5;
- deterministiske svar;
- `mixEngine` = off, ingen kursusfilter og ingen lærerbedømte eller lange svar.

Startniveauerne for alle klassetrin er testet særskilt mod PGlite (`level-engine-sim.test.mjs`).

**Ikke dækket af pariteten:** andre fag og opgavetyper, formatblanding v2, migration 20261120150000 (ikke anvendt i
produktion) og samtidighed. Politikkerne A–D og runde 2 findes kun i simulatoren og har ingen SQL-modpart.

## C. Alternativer A–D (runde 1) og runde 2-kandidaten

Politikkerne er beskrevet i README §4a. Holdout på H1 (real · M3 · S2, 1.000 svar), middel over A–D og F–H:

| Politik | Kollaps | abs(e) median | A stærk abs(e) | B udfordret abs(e) | Passende | Ekstremt svær | Nye opgaver |
|---|---|---|---|---|---|---|---|
| Nuværende motor | 0,84 | 12,69 | 4,41 | 5,40 | 0,04 | 0,71 | 1,00 |
| A nær, 1 celle, afstand 10 | 0 | 7,05 | 15,97 | 1,68 | 0,23 | 0,15 | 0,06 |
| A nær, 2 celler, afstand 30 | 0 | 6,10 | 12,03 | 1,17 | 0,21 | 0,13 | 0,09 |
| B maks. afstand | 0 | 7,51 | 15,97 | 1,94 | 0,20 | 0,15 | 0,04 |
| C fold ≤ 2 celler | 0 | 6,15 | 12,03 | 1,00 | 0,04 | 0,71 | 1,00 |
| D (A 1 celle/10 + C) | 0 | 7,22 | 15,97 | 1,67 | 0,23 | 0,15 | 0,06 |
| D (A 2 celler/30 + C) | 0 | 6,12 | 12,03 | 1,00 | 0,22 | 0,14 | 0,11 |
| R2: A 1 celle/30 + gentagelser foldes | 0,01 | 2,25 | 0,25 | 1,56 | 0,36 | 0,14 | 0,35 |
| **R2-kandidat: D 1 celle/30, fold ≤ 2, gentagelser foldes** | **0** | **0,42** | **0,21** | **0,30** | **0,49** | **0,19** | **0,40** |

Runde 1 (A–D) fjerner kollapset, men niveauet fryser fast. 89–96 % af opgaverne er gentagelser, der ikke
foldes, så de stærke elever sidder fast langt under deres evne (abs(e) 12–16 celler). C alene ændrer ikke, hvilke
opgaver der serveres: 71 % er stadig ekstremt svære. Svaret på ordrens spørgsmål er derfor, at runde 1 **fjerner
F1 som kollaps, men erstatter det med fastfrysning**. Først foldningen af nære gentagelser i runde 2 retter niveauet.

## Holdout: runde 2-kandidaten (fastlåst, S2)

**Dom: IKKE BESTÅET** (26 af 37 kontroller; detaljer pr. profil og scenarie i `tables.md` og `holdout-verdict.json`).

Ordrens 10 spørgsmål:

| # | Spørgsmål | Svar (S2, 30 elever pr. profil, 1.000 svar) |
|---|---|---|
| 1 | Er kollapset elimineret? | **Ja, i alle fire scenarier og alle profiler:** 0 observeret, mod 0,14–0,85 for baseline (K1 bestået ×4). Nul observerede tilfælde blandt 240 elever pr. scenarie er ikke bevis for, at kollaps er umuligt. |
| 2 | Er niveauafvigelsen lav? | **Ja, på den rigtige bank og den jævne bank:** 0,42 (H1), 0,66 (H2) og 0,63 (H4) celler, mod 3,7–12,7 for baseline. p90 ligger på 0,5–2,3 celler (H1), men på 8,3 for F og 4,4 for A i H2. **På gap-banken (H3) nej:** 3,86, kun lidt bedre end baseline (4,10). |
| 3 | Fastlåses stærke elever? | **Nej på den rigtige bank og den jævne bank:** A abs(e) 0,21–0,48, fast lavt 0. **Ja delvis på gap-banken:** A abs(e) 9,65 (baseline 3,95), og 60 % sidder fast lavt (baseline 77 %). |
| 4 | Registreres fremgang og tilbagegang? | **Overvejende ja:** D og G genfinder deres niveau (aldrig genfundet 0–0,07), men H (sen fremgang) genfinder ikke hos 0,13 i H4 (**K4 fejler**). **Kriteriefejl i K4:** for C ("gradvis fremgang") er "genfinding efter forandringens slutning" udefineret, fordi forandringen varer hele forløbet. Målet er derfor 1 for alle politikker, også baseline. Fejlen er rapporteret, ikke rettet bagefter, og den ændrer ikke dommen. |
| 5 | Kan gættere huske sig op? | **Nej på den rigtige bank, også med hukommelsesmodellen:** slutniveau 1, 0 % over 1.000. Kriteriet "p90 ≤ 1.000 efter de første 20 %" fejler (1.071 og 1.191 mod 405 for baseline). Sporing viser, at det er en **langsommere nedgang** fra startniveau 9.286 (maksimum ligger altid ved svar 200–201, ikke en stigning), fordi fjerne forkerte svar ikke foldes. **På gap-banken ja, i den forstand at niveauet bliver stående højt:** 40 % ender over 1.000 og p90 er 5.431 (se 9). |
| 6 | Bliver gentagelsesfrekvensen for høj? | 51–60 % af svarene er gentagelser (nye opgaver 0,40–0,47), for gætteren 31–88 %. K6 (≥ 25 % nye) er bestået. Om det pædagogisk er for meget, er en ejerbeslutning. |
| 7 | Gentages enkelte opgaver for ofte? | Den samme opgave vises højst 34 gange for én elev over 1.000 svar, hvilket er loftet ved afstand 30 (median pr. profil 1–33). K7 er bestået, men 30+ visninger af én opgave er pædagogisk tvivlsomt. |
| 8 | Overholdes minimumsafstanden? | **Ja:** minimum 30 i alle profiler og scenarier (K8). Nødgentagelsen ved total udtømning forekom ikke i disse banker. |
| 9 | Kan beskyttelsen låse niveauet fast på et forkert niveau? | **Ja. Det er kandidatens alvorligste svaghed.** I gap-banken (intet indhold mellem 4.000 og 6.000) ligger alle opgaver mere end 2 celler fra en elev, der står i hullet. Hvert svar springes derfor over, og niveauet står stille resten af forløbet. Eksempel: gætter S2 nr. 2 starter på 5.857 og står fast på 5.428 i 996 af 1.000 svar. B sidder fast for højt hos 40 %, G hos 50 % (K9 fejler i H3). I H2 sidder F (ustabil) fast lavt hos 23 % og i H4 H hos 13 % (K9 fejler). |
| 10 | Får eleverne stadig ekstremt upassende opgaver? | **Ja, for svage elever på den rigtige bank:** B 33 % (H1) og 37 % (H4), C og G op til 29 % (**K10 fejler**). Mod baseline er det et fald fra 71–93 %. Fold-beskyttelsen skjuler disse opgaver for niveauet, men **ikke for eleven**. Årsag: den rigtige bank har 5–17 opgaver pr. celle i bunden, så der er for få passende opgaver at gentage. |

Fastlåsningen i gap-banken skyldes fold-beskyttelsen (C-delen). R2-A, som er uden beskyttelse, klarer gap-banken langt
bedre (abs(e) 1,36, A 0,37), men den rigtige bank dårligere (2,25). **Dette er en hypotese til en ny runde, ikke et
resultat.** R2-A var ikke kandidaten, og et valg af den nu ville være tilpasning til holdout.

## D. Parameterfølsomhed (F3) og E. F3-afvejningen

Seeds S1: 15 trinregler × (ample · M1, ample · M2, real · M1), 500 svar. Holdout S2: 6 regler × (ample · M3, ample · M4),
1.000 svar. Tal for den stærke elev A og middel over profilerne:

| Trinregel | A konvergens, median antal svar (S2 M3 / M4) | Store fald pr. elev (S2 M3 / M4) | Udsving i celler (S2 M3 / M4) | Gætter: slutniveau |
|---|---|---|---|---|
| prod 150/15/3×/√ | 282 / 551 | 0,57 / 0,64 | 0,69 / 0,98 | 1 |
| min 30 (×2) | 169 / 292 | 0,57 / 0,64 | 0,79 / 1,02 | 1 |
| aftagning n^0,3 | 109 / 244 | 1,14 / 1,32 | 0,73 / 0,91 | 1 |
| stime ×2 efter 3 ens | 107 / 218 | 1,52 / 1,59 | 0,74 / 0,89 | 1 |
| min 30 + stime 3 | 84 / 140 | 1,52 / 1,59 | 0,86 / 1,08 | 1 |
| base 300 (×2) | 100 / 322 | 2,35 / 2,87 | 0,69 / 0,85 | 1 |

**Afvejningen:**
- **Hurtigere konvergens:** alle alternativer halverer omtrent tiden for den stærke elev.
- **Flere store fald:** alle ændringer af de tidlige trin (base, aftagning, stime) giver 2–5 gange så mange fald på
  mindst én celle efter ét svar. "min 30" ændrer kun de sene trin og giver ikke flere store fald, men lidt mere udsving.
- **Reaktion på udvikling:** i S1 (ample · M1) genfinder H (sen fremgang) sit niveau efter 4 svar med "min 30" mod 63
  med prod, og G efter 21 mod 43.
- **Stabilitet:** udsvinget stiger 4–14 % med "min 30".
- **Gættere:** ingen trinregel giver gættere fremgang. De ender på 1 i alle konfigurationer.
- **Den rigtige bank:** F3-reglerne ændrer ikke F1. Kollapset er 0,59–0,76 med alle regler på `real` (prod 0,67).

**Anbefaling:** F3 fortsætter som et selvstændigt spor. "min 30" er det mest skånsomme alternativ og bør fastlåses og
valideres i sin egen runde. F1 og F3 må ikke ændres samtidig, før kombinationen har sin egen evidens. Den er ikke
testet her.

## F. Nye seeds

Holdout (S2) bekræfter retningen for alle politikker på nye seeds og andre svarmodeller:
- **Baseline** kollapser på den rigtige bank uanset svarmodel.
- **Runde 1** fryser niveauet uanset svarmodel.
- **R2-kandidatens** S1-resultater gentages på den rigtige bank og den jævne bank (abs(e) S1 real 0,58 → S2 real 0,42/0,63).
- **Gap-banken** var ikke en del af kandidatens udvikling på S1 · M1. Her afslører holdout fastfrysningen, som også
  kunne ses på S1-gap (A abs(e) 9,17), men som ikke blev fanget af runde 1's tal pr. bank.
- **F3:** rangordningen af trinreglerne er den samme på S1 og S2.

## G. Bankens betydning (S1, M1, 1.000 svar; `real+N` = hver celle fyldt op til mindst N opgaver)

| Bank | Opgaver | Motor | Kollaps ved 200 / 500 / 1.000 svar | abs(e) median | Passende | Ekstremt svær | Nye opgaver |
|---|---|---|---|---|---|---|---|
| real | 1.011 | nuværende | 0,11 / 0,67 / 0,85 | 12,04 | 0,04 | 0,73 | 1,00 |
| real+30 | 1.519 | nuværende | 0 / 0,10 / 0,64 | 8,86 | 0,09 | 0,42 | 1,00 |
| real+60 | 2.328 | nuværende | 0 / 0,02 / 0,11 | 3,16 | 0,24 | 0,16 | 1,00 |
| real+120 | 4.308 | nuværende | 0 / 0 / 0,02 | 0,78 | 0,42 | 0,05 | 1,00 |
| real+250 | 8.750 | nuværende | 0 / 0 / 0 | 0,40 | 0,62 | 0,02 | 1,00 |
| real | 1.011 | R2-kandidat | 0 / 0 / 0 | 0,58 | 0,43 | 0,22 | 0,41 |
| real+30 | 1.519 | R2-kandidat | 0 / 0 / 0 | 0,42 | 0,75 | 0,02 | 0,31 |
| real+60 | 2.328 | R2-kandidat | 0 / 0 / 0 | 0,42 | 0,74 | 0,02 | 0,45 |
| real+120 | 4.308 | R2-kandidat | 0 / 0 / 0 | 0,37 | 0,73 | 0,02 | 0,66 |
| real+250 | 8.750 | R2-kandidat | 0 / 0 / 0 | 0,35 | 0,72 | 0,02 | 0,88 |

1. **En større bank udskyder F1, men eliminerer det ikke.** Med den nuværende motor vokser kollapset med
   forløbets længde i hver bankstørrelse. Den nødvendige størrelse afhænger af, hvor mange svar en elev giver.
   Med 1.000 svar og 100 % nye opgaver skal hver celle, hvor en elev opholder sig længe, rumme mere, end eleven når
   at bruge.
2. **Fordelingen betyder mere end størrelsen.** Snapshottets 1.011 opgaver er topvægtige: 5–17 pr. celle under
   niveau 5.000. `uniform` (2.100 opgaver, 60 pr. celle) har kollaps 0,11, og `real+60` (2.328 opgaver) samme
   kollaps (0,11).
3. **Simulationsbaseret estimat for minimumsdækning** (ikke et valideret pædagogisk krav):
   - Med den **nuværende motor** og 1.000 svar pr. elev kræver det **mindst 120 servérbare opgaver pr. celle i alle
     celler** (+3.300 opgaver i historiebanken) for at holde kollapset nede på cirka 2 %. 250 pr. celle (+7.700)
     gav 0 observeret.
   - Med **R2-retningen** er det nok med **cirka 30 pr. celle** (+500) til at hæve andelen af passende opgaver fra 43 %
     til 75 % og få ekstremt svære opgaver ned på 2 %.
   - Begge tal skalerer med antal svar pr. elev og pr. fag.
4. **Kombinationen** af en forbedret motor og en større bank er det bedste i alle målepunkter. Med større bank falder
   gentagelsesandelen (nye opgaver 0,31 → 0,88).

## H. Anbefaling (evidens, ulemper, restrisici)

1. **Runde 2-kandidaten: NO-GO i fastlåst form. GO til at bruge retningen som grundlag for en ny, fastlåst
   designrunde.**
   - **Evidens:** to af kandidatens elementer er stærkt understøttet på nye seeds og andre svarmodeller:
     *nære gentagelser med minimumsafstand* og *foldning af nære gentagelser*. Sammen fjerner de kollapset og bringer
     niveauet inden for en halv celle på den rigtige bankform.
   - **Ulemper:** det tredje element, *fold-beskyttelsen*, fryser niveauet, hvor banken har huller. Svage elever får
     stadig 33–37 % ekstremt svære opgaver i den tynde bund. 50–60 % gentagelser er en pædagogisk ændring.
   - **Restrisici:**
     - modellerne er syntetiske;
     - der er kun 30 elever pr. profil og scenarie, så sjældne fejl (< 3 %) kan være overset;
     - historie-snapshottet er fra 2026-10-19;
     - alle fag er modelleret ens;
     - der er ingen data om rigtige elevers reaktion på gentagelser.
2. **En ny runde** skal fastlåse en variant, før den køres, og validere den på nye seeds (S3) og nye scenarier, herunder
   banker med huller og en tynd bund. Kandidaten kan ikke tilpasses ud fra S2. Et oplagt designspørgsmål (en
   hypotese, ikke et resultat) er en beskyttelse, der ikke fryser: fold-springet må ikke gælde, når der ingen opgaver
   findes nær niveauet, så niveauet stadig kan bevæge sig.
3. **Indhold** er et selvstændigt, billigere tiltag. Bunden af historiebanken (celler under 5.000) bør fyldes op.
   Det er nyttigt med både den nuværende motor og en ny motor.
4. **Først produktionskontrollen (§I).** Den viser, om F1 faktisk rammer rigtige elever, og hvor tynde de rigtige
   banker er i dag.

## I. Den klargjorte produktionskontrol

`tools/question-mix-sim/f1-production-check.sql` indeholder fire rene SELECT-sætninger:
- **K1:** opgaver pr. fag og celle;
- **K2:** elever pr. svarhistorik og niveau;
- **K3:** afstanden mellem niveau og serveret opgave pr. svarnummer;
- **K4:** ubrugte opgaver inden for ±1 celle hos elever med mindst 150 svar.

Egenskaber:
- ingen elev-id'er, navne, e-mails, individuelle historikker eller fritekst;
- grupper med færre end 5 elever returnerer NULL;
- ingen app-funktioner, så guarden ikke blokerer;
- køres i `BEGIN READ ONLY` med `statement_timeout = '5s'`.

Verificeret i PGlite på syntetiske data (`level-engine-f1-check.test.mjs`):
- skrivning afvises;
- ingen UUID'er i resultatet;
- små grupper undertrykkes;
- en syntetisk kollapset gruppe opdages.

**Vurdering: egnet til at blive forelagt til særskilt ejergodkendelse.** Forbehold:
- kolonnenavnene er verificeret mod repoets migrationer, ikke mod produktionens skema;
- K3 dækker kun foldede svar;
- K4 laver ét intervalopslag pr. elev med mindst 150 svar. Det er ubetydeligt ved pilotens skala.

Den må kun køres af ejeren eller hovedsessionen og aldrig af en underagent.

## J. Tests

| Testfil | Tests | Dækker |
|---|---|---|
| `level-engine-sim.test.mjs` | 13 | import af produktionskoden, fold ≡ `foldLevel`, startniveau-paritet med PGlite, kandidater ≡ brute force, determinisme og CLI-byte-identitet, invarianter, tom og udtømt bank, ugyldig konfiguration, designfakta, ingen netværk, 4 negative kontroller |
| `level-engine-sim-sql-parity.test.mjs` | 2 | svar-for-svar-paritet med den rigtige SQL (90 trin), F1 i den rigtige SQL |
| `level-engine-sim-policies.test.mjs` | 8 | validering af politikker og banker, `real+N`, stime-regel, ingen politik = produktion, afstand og maks. visninger, fold-spring, målepunkternes konsistens, hukommelse 0 = ingen, cache med versions- og konfigurationskontrol og `--part` |
| `level-engine-f1-check.test.mjs` | 3 | produktionskontrollen: kun SELECT, READ ONLY, ingen identifikatorer, undertrykkelse af små grupper, opdagelse af en syntetisk kollapset gruppe |

**Regressionskørslen:** de fem testfiler, der importerer eller læser branchens ændrede filer, er alle grønne:
**71/71** på 40 s. Det er de fire ovenfor og `ci-timing-metrics` via `tests/support/unit-weights.mjs`. Ingen
produktionskode, migration eller workflow refererer til de ændrede filer. En bredere kørsel af 32 filer, der nævner
niveaumotoren, blev stoppet af Claude Codes hukommelsesvagt efter 104 grønne tests og 0 fejl. Den er ikke
genstartet. Filerne tester uændret produktionskode og kører i CI ved en PR. CI-vægtfragmenter findes for alle fire filer, og `ci-timing-metrics`
er grøn.

Kontroller:
- Den gamle simulator `sim.mjs` er byte-identisk med origin/main.
- Ingen filer under `supabase/` er ændret i branchen.

## K. Filer, risiko og branch

**Branch:** `tools/level-engine-v1-sim` (worktree `C:\lw\level-sim`), baseret på `5ac7b517`. Commit-kæden:
- `21f77276`: runde 1;
- `fb8af754`: F1/F3-runde og fastlåsning før holdout;
- leverancen: holdout, bankstørrelse, rapport.

Den fulde SHA står i `git log` og i OPGAVE.md.

**Filer** (alle uden for produktionen):
- `tools/question-mix-sim/`: `level-engine-sim.mjs`, `level-engine-report.mjs`, `README-level-engine-sim.md` og `f1-production-check.sql`;
- `reports/level-engine-v1-2026-12-02/`: `RAPPORT.md`, `tables.md`, `curves.html`, `counts.json`, `holdout-verdict.json`, `FASTLAAS-R2-HOLDOUT.md` og `raw/*.json`;
- `tests/unit/level-engine-*.test.mjs` (4 filer) og 4 vægtfragmenter.

**Risiko:**
- *lav* for produktionen: ingen ændringer under `supabase/`, `js/` eller workflows, og `sim.mjs` er uændret;
- *lav* for CI: 4 nye unit-testfiler (cirka 22 s ifølge estimaterne). Unit-jobbet ligger tæt på sin timeout på
  10 minutter, så vægtene skal erstattes med CI-målinger ved den første PR;
- *repo-størrelse*: de rå JSON-filer fylder cirka 2,4 MB.

De git-sporede `node_modules`-filer, som `npm ci` ændrede i worktreen, er hverken stagede eller committede og er
efterladt urørt.

## L. GO/NO-GO til push af simulatorbranchen

**GO til push, når ejeren særskilt godkender det.** Grundlag:
- branchen indeholder kun værktøj, tests og rapport;
- de afhængige tests er grønne;
- den gamle simulator og produktionsmotoren er uændrede.

Push, PR og merge kræver særskilt godkendelse. Før en merge skal `claim.mjs whois --branch merge-window/main` tjekkes.

## M. Plan for en senere produktionsændring (ikke i denne ordre)

**Nødvendige ændringer** (efter en ny, bestået designrunde):
1. **Udvælgelse:** ny SQL-funktion eller udvidelse af `get_level_questions_for_student`. Når den nærmeste nye opgave
   ligger mere end 1 celle væk, skal den returnere en besvaret, automatisk bedømt opgave inden for 1 celle, sidst
   vist for mindst N svar siden. `index.ts` skal vælge den før den fjerne nye.
2. **Fold af gentagelser kræver en ændring af datamodellen.** I dag genbruger en gentagelse den samme
   `question_instances`-række (`repeat_count + 1`). `student_level_fold_log` har `question_instance_id` som
   primærnøgle med `ON CONFLICT DO NOTHING`, og folden tager kun `repeat_count = 0`. Fold pr. *forsøg* kræver en
   forsøgsnøgle og et nyt idempotensgrundlag i `advance_student_level`.
3. **Beskyttelse uden fastfrysning:** skal designes og simuleres, før der skrives SQL.
4. **Udrulning:**
   - funktionsflag, fx `LEVEL_ENGINE=v2`, først i skygge med beregning ved siden af v1;
   - migration kun via `apply_migration` med særskilt ejerautorisation (D-110).
   - Deploy af get-next-question og process-event er **blokeret** efter ejerens beslutning af 2026-12-02, indtil der
     findes en beskyttet CI-deploy med environment-godkendelse.

**Nye regressionstests:**
- SQL-paritet mellem simulatorens politik og den nye SQL, svar for svar som i dag;
- minimumsafstand og ingen umiddelbar gentagelse;
- idempotent fold pr. forsøg, så dobbelt indsendelse og samtidighed ikke folder to gange (som `difficulty-scale-b-concurrency`);
- fastfrysning i en bank med hul;
- tynd bund;
- gætter med og uden hukommelse;
- migration-run- og release-gate-tests;
- canary-test af niveauruten.

**Beskyttelse af eksisterende elevers niveau ved en overgang:**
- Ingen tavs omskrivning.
- Beregn først v2-niveauet i skygge ved siden af v1 og sammenlign aggregeret.
- For elever, der allerede er kollapset (K2 i produktionskontrollen viser hvor mange), afgør ejeren, hvad der skal ske:
  - en éngangs-genberegning ved replay af fold-loggen under den nye regel;
  - en ny start fra klassetrinnet;
  - eller ingen ændring, så eleven klatrer selv. Fra niveau 1 er det langsomt med trin 15.
- v1-niveauet bevares til rollback.

---

## 1. Den faktiske motor (verificeret i koden på `5ac7b517`)

**Implementeret kode:**
- **Skala og grænser:** 1–10.000, 35 celler à 285,7 niveauer.
- **Startniveau:** fra placering (kun historie), ellers fra klassetrinnets startbånd og `difficulty_level_from_grade_band`. Uden klassetrin er startniveauet 143. Det fastlægges ved oprettelsen og nulstilles aldrig.
- **Fold:** `step = max(15, round(150/√(n+1)))`. Rigtigt svar giver +step, forkert giver −3·step, klemt til 1–10.000. Kun første, automatisk bedømte og ikke-lange svar fra faget foldes. Gentagelser foldes ikke.
- **Kandidater:** de 50 ubrugte, servérbare og niveausatte opgaver nærmest elevens niveau. Ved lige afstand bruges md5(elev‖opgave). **Der er intet loft og intet vindue.**
- **Ordning:** relativt bånd. Nær-tier (±1 celle) kommer først, og inden for den sorteres efter bølgescore.
- **Gentagelse:** kun når der ikke er flere ubrugte opgaver. Forkerte og ældste først. Gentagelsen genbruger opgavens instans.
- **Ingen tids- eller glemselsmekanisme.**

**Dokumenteret som aktivt i produktion:**
- `LEVEL_ENGINE=v1` for alle elever siden 2026-11-04 (`docs/operations/production-actions/2026-11-04T2159Z-…`).
- `QUESTION_MIX_ENGINE=shadow`, så niveauruten bruger `orderByLevel`.

**Planlagt, men ikke aktivt:**
- Anti-gætte-pausen D-350 (NOT APPLIED). Den ændrer heller ikke niveauet, kun tempoet.
- Placeringstesten er fjernet fra klienten (D-356).
- Formatblandingen v2.

**Forskelle mellem fag:** reglen er den samme for alle fag. Kun opgavepuljen (`learning_objective`) er forskellig.

## 2. Runde 1-baseline: motoren er sund, når banken er stor nok

Med en i praksis uudtømmelig bank (`ample`, 1.000 opgaver pr. celle, M1, S1, 500 svar) gør motoren det, designet lover:

| Profil | median abs(e) (celler) | bias | konvergens (median antal svar) | aldrig konvergeret |
|---|---|---|---|---|
| K kontrol (fast evne, ingen støj) | 0,12 | −0,21 | 64 | 0 % |
| T tvillinger (evne 5.000) | 0,23 | −0,05 | 75 | 0 % |
| B udfordret | 0,23 | −0,03 | 35 | 0 % |
| D tilbagegang | 0,25 | +0,09 | 119 | 0 % |
| G tilbagevendende | 0,22 | −0,05 | 114 | 0 % |
| C fremgang | 0,68 | −0,69 | 98 | 0 % |
| F ustabil | 0,62 | −1,66 | 56 | 15 % |
| A stærk | 0,43 | −2,38 | 177 | 21 % |

**Gættere** (E, alle banker, modeller og politikker) ender på niveau 1 med den nuværende motor. Gætning giver ingen
kunstig fremgang, fordi 75 %-målet ligger over ethvert gættegulv. **Manglende fremgang er ikke i sig selv bevis for en
velfungerende anti-gættemekanisme.** Det er den asymmetriske fold, der holder gætteren nede, og den samme asymmetri
skaber F1.

**Store fald:** et fald på mindst 1 celle efter ét svar kan kun ske på de 2 første svar (−450/−318) og forekommer 0,4–0,9 gange pr. elev.

**Om konvergenstid:** baselinens "konvergens" er kort for B, D, F, G og H på den rigtige bank (20–53 svar i H1). Det skyldes, at
niveauet passerer θ75 på vej ned mod kollapset, ikke at det rammer og bliver. Konvergenstid skal derfor læses sammen
med kollaps og abs(e).

## 3. Fund fra runde 1 (prioriteret)

- **F1: Kollaps, når banken udtømmes.** Alvorlig. Verificeret i §B, og alternativerne er beskrevet i §C og holdout.
  Mekanismen er et samspil mellem tre regler:
  - der vælges altid de nærmeste **ubrugte** opgaver;
  - gentagelse sker kun ved total udtømning (forkerte først);
  - −3× straf.

  Motoren tolker en tom bank som lav evne. Reproducerbart scenarie: `runPupil`, profil K, idx 1, S1, `real`,
  klassetrin 5. Det når niveau 1 efter cirka 300 svar, mens alle 151 opgaver ≤ θ er brugt.
- **F2: Lange forløb udtømmer de passende opgaver.** Middel. I `uniform` ligger kun 16–58 % af opgaverne inden for
  θ75 ± 1 celle. Nære gentagelser (§C) løfter det til 63–77 %.
- **F3: Stærke elever med lavt startniveau er længe om at nå op.** Middel. A med start 143 bruger 454–474 svar i median.
  Se §D/E.
- **F4: Fremgang følges med forsinkelse; tilpasningen er asymmetrisk** (−3× ned mod +1× op). Lav, forventet.
- **F5: Ustabile elever ligger lidt for lavt** (bias −1,66). Lav.
- **Retfærdighed:** tilfældighed alene giver små forskelle (tvillingernes median abs(e) er 0,21–0,26). Med den rigtige
  bank afhænger udfaldet stærkt af startniveauet. Retfærdigheden afhænger af banken, ikke af reglen.

## 4. Følsomhed over for svarmodellen

F1, F3 og gætterobustheden holder i alle fire modeller (M1–M4). Modellen påvirker størrelserne, ikke retningen:
- **M3 (stejl):** mest præcis.
- **M2 (flad):** mere støj.
- **M4 (15 % sjuskefejl):** sænker toppen, så 75 %-målet ligger tættere på loftet.

## 5. Begrænsninger og usikkerheder

- Kun 30 elever pr. profil i runde 2 og holdout, og 100 i runde 1. Fejl med en hyppighed under cirka 3 % kan være
  overset. Opskalering til 1.000 elever pr. profil er fravalgt af hensyn til maskinens hukommelse og er ikke
  nødvendig for retningen af konklusionerne.
- `real` er et historie-snapshot fra 2026-10-19. Opgavebanken i dag (inkl. engelskbatches og nye historieopgaver) er
  ikke kendt i simulatoren. Det er netop det, produktionskontrollen K1 skal vise.
- Svarmodellerne, profilerne, sessionslængden (25 svar), koncentrationsmønstrene og hukommelsesmodellen er antagelser.
- θ75 som mål er designets valg (B3), ikke simulatorens. Præcision mod θ75 viser, om motoren rammer sit eget mål, ikke
  om målet er pædagogisk rigtigt.
- Ikke modelleret: formatblanding v2, kursusfiltrering, lærerbedømmelse, forskelle i elevadfærd mellem fag, og hvordan
  rigtige elever oplever at få den samme opgave mange gange.
- Kriteriefejlen i K4 (profil C) er beskrevet i holdout-afsnittet.
