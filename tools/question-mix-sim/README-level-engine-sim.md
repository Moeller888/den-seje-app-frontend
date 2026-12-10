# Simulator for niveaumotor v1

Et deterministisk udviklingsværktøj til at se, hvordan **niveaumotor v1** (sværhedsskala 1–10.000, `LEVEL_ENGINE=v1`)
opfører sig for syntetiske elever. Simulatoren er ikke en ny læringsmotor. Den kører produktionens egne
beregningsfunktioner og bruger hverken database eller netværk.

> **Simulering er ikke evidens for læringseffekt.** Den viser motorens adfærd under de antagelser, der står herunder.
> Syntetisk "evne" er ikke kalibreret mod rigtige elever.

## 1. Kørsel

```
node tools/question-mix-sim/level-engine-sim.mjs --suite smoke                                   # ~2 s
node tools/question-mix-sim/level-engine-sim.mjs --suite baseline --pupils 100 --length 500 --out <dir>
node tools/question-mix-sim/level-engine-sim.mjs --suite models|banks --pupils 50 --length 500 --out <dir>
node tools/question-mix-sim/level-engine-sim.mjs --suite sensitivity --pupils 30 --length 500 --out <dir>
node tools/question-mix-sim/level-engine-sim.mjs --suite f1|banksize|holdout --pupils 30 --length 1000 --out <dir>
node tools/question-mix-sim/level-engine-report.mjs <dir> <rapportmappe>                         # tables.md + curves.html + counts.json
node --test tests/unit/level-engine-sim.test.mjs                                                 # invarianter + negative kontroller
node --test tests/unit/level-engine-sim-sql-parity.test.mjs                                      # svar-for-svar mod den rigtige SQL (PGlite)
node --test tests/unit/level-engine-sim-policies.test.mjs                                        # politikker A–D, real+N, stime, cache
node --test tests/unit/level-engine-f1-check.test.mjs                                            # den klargjorte produktionskontrol på syntetiske data
```

Ukendte eller ufuldstændige flag giver exit 64. Samme argumenter giver byte-identisk output. Med `--out` gemmes
hver konfiguration som `<suite>.part-NNN.json`, så en afbrudt kørsel genoptages uden at regne færdige konfigurationer om.
En gemt del genbruges kun, hvis den er skrevet af **samme simulatorversion** (`SIM_VERSION`) for **præcis samme**
etiket og konfiguration (seedsæt, bank, model, politik, parametre, hukommelse, elever, længde). Ellers regnes den om.
`--part N` kører kun konfiguration N og afslutter processen, så hukommelsen frigives mellem delene:

```
for i in $(seq 0 47); do node tools/question-mix-sim/level-engine-sim.mjs --suite holdout --pupils 30 --length 1000 --out <dir> --part $i; done
node tools/question-mix-sim/level-engine-sim.mjs --suite holdout --pupils 30 --length 1000 --out <dir>   # samler (genbruger alle dele)
``` Den eksisterende
`sim.mjs` (formatblandingen) er uændret og køres som før.

## 2. Arkitektur og genbrug

| Del | Kilde | Hvordan |
|---|---|---|
| `levelStep`, `foldLevel`, `toLevelRelative`, `orderByLevel`, `relativeBand`, `CELL_WIDTH`, grænser | `supabase/functions/get-next-question/level-flow.ts` | **importeret**. Baseline-motoren *er* `foldLevel`/`orderByLevel` (testet som objekt-identitet). |
| `sortByWave` (inden for `orderByLevel`) | `wave-order.ts` | importeret indirekte, uændret |
| Startbånd pr. klassetrin | `server-band.ts` `startBand` | importeret |
| Opgaveform, servérbarhed, lærerbedømt | `_shared/interaction-kinds.ts` | importeret |
| Fold-paritet TS ↔ SQL | `tests/unit/difficulty-scale-b-migration-run.test.mjs` ("the SQL fold equals the TS twin") | eksisterende test, uændret |

**Emuleret SQL** (lille, navngivet og testet hver for sig i `tests/unit/level-engine-sim.test.mjs`):
- `seedLevel` = `coalesce(difficulty_level_from_grade_band(klasse, bånd), 143)`. Testet mod SQL-funktionen fra migration A, kørt i PGlite.
- `candidatesFor` = `get_level_questions_for_student`: ubrugte, niveausatte og servérbare opgaver, sorteret efter `|niveau − elev|`, `md5(elev||opgave)` og `id`, `LIMIT 50`. Testet mod en brute-force fuld søgning.
- Gentagelse = `request_repeat_level_question_for_student`: først når intet servérbart ubrugt er tilbage. Kun automatisk bedømte opgaver, forkerte først og ældste først.
- Fold-filter: kun første svar, automatisk bedømt og ikke `long`.

**Klientlogik:** `app.js updateWavePhase`. Bølgefasen sendes med hver anmodning og nulstilles pr. session på 25 svar.

**Simulatorlokale eksperimenter:** `makeFold(params)` gengiver trinreglen med injicerbare parametre (base, min, ned-faktor,
aftagningseksponent). Testen beviser, at `makeFold(PROD_PARAMS)` giver præcis samme resultat som `foldLevel`. Produktionen ændres aldrig.

## 3. Antagelser (alle syntetiske)

**Svarmodel:** `P(rigtigt) = g + (1 − g)·(1 − slip)·σ(a·(θ − d)/celle)`, hvor θ er elevens evne (50 % viden),
d er opgavens niveau, a er logit pr. celle (1 celle = 10.000/35 ≈ 286), slip er sjuskefejl, og g er formens gættegulv.

| Model | a | slip | Rolle |
|---|---|---|---|
| M1 | 1,3 | 5 % | basis (samme hældning pr. celle som `sim.mjs`) |
| M2 | 0,6 | 5 % | flad: svag sammenhæng mellem evne og niveau |
| M3 | 2,5 | 2 % | stejl: næsten deterministisk |
| M4 | 1,3 | 15 % | mange sjuskefejl |

**Gættegulv pr. form:**
- MC: 0,25. Browseren fylder `mc` op til 4 valg (`js/answer-options.js`).
- Skrevne svar og tal: 0,01.
- Sandt/falsk: 0,5.
- Rækkefølge: 1/24.
- Kategorisering: 1/16.
- Match: 1/23.

Det er antagelser, ikke målinger. Produktionstabellen `guessFloor` er `null` for de fleste former.

**Målniveau:** θ75 er det niveau, hvor eleven svarer rigtigt på 75 % af 4-valgs-MC. Det er designets mål (§6, ejerbeslutning B3:
op:ned = 1:3), ikke et valg i simulatoren. At motoren søger mod θ75, følger matematisk af 3×-reglen. Det interessante er derfor
hastighed, støj, forsinkelse og fejltilstande, ikke ligevægten i sig selv.

**Profiler:** evne pr. svar t (L = antal svar):

| | Profil | Evne |
|---|---|---|
| A | fagligt stærk | 7.000–9.500 |
| B | fagligt udfordret | 300–2.500 |
| C | gradvis fremgang | start 2.000–4.000, +3.000 lineært over L |
| D | tilbagegang | 5.000–7.000, −2.500 mellem 0,2L og 0,6L |
| E | gætter | ingen viden; P = formens gættegulv |
| F | ustabil | 3.000–7.000; koncentrationsperioder à 10 svar (+35 % sjuskefejl i "ufokuseret" tilstand, Markov 0,8/0,5) |
| G | tilbagevendende | 3.000–7.000; pause efter 0,3L, derefter −1.500. Bølgefasen nulstilles. **Motoren har ingen tids- eller glemselsmekanisme**, og der er ikke opfundet nogen. |
| K | kontrol | fast evne og deterministiske svar (rigtigt hvis d ≤ θ). Mål = θ. |
| T | tvillinger | alle har evne 5.000; spredningen viser ren tilfældighed |

**Startniveauer:** eleverne fordeles på klassetrin 3, 5, 7 og 9 samt "intet klassetrin" (143). Placering er ikke modelleret (D-356).

**Opgavebanker** (historiedomæner, syntetiske):
- `real`: den rigtige bankform fra 2026-10-19 (1.011 servérbare historieopgaver). Niveauerne kommer fra migration A's backfill og ligger derfor på 35 diskrete punkter, ujævnt fordelt. Banken er ældre end i dag.
- `uniform`: 2.100 MC-opgaver jævnt over skalaen.
- `sparse`: som `uniform`, men tynd mellem 5.000 og 8.000.
- `mixed`: `uniform` med blandede opgaveformer, inkl. sandt/falsk (ikke servérbar) og lange svar (foldes aldrig).
- `small`: 140 opgaver, 4 pr. celle.
- `ample`: 35.000 opgaver, i praksis uudtømmelig.
- `empty`: ingen opgaver.

**Ikke modelleret:**
- `QUESTION_MIX_ENGINE=v2`: produktionen kører `shadow`, så niveauruten bruger `orderByLevel`.
- Kursusfiltrering (D-383) og lærerbedømmelse.
- Den åbne instans (due-trinnet).
- `lastMisconceptionType`: altid `null`.
- Anti-gætte-pausen (D-350): NOT APPLIED, og den ændrer ikke niveauet.
- Forskelle mellem fag: reglen er den samme for alle fag, kun opgavepuljen er forskellig.

## 4. Målepunkter (fastlagt 2026-12-02 før de store kørsler)

Se `METRIC_DEFS` i koden og indledningen i den genererede `tables.md`. e(t) = (niveau − θ75)/celle.

- **Præcision:** median og p90 af |e|, p10/p50/p90 af e og bias. Måles over de sidste 40 % af svarene.
- **Konvergens:** første t med |e| ≤ 1, andelen der aldrig når dertil, og andelen med |e| > 2 efter konvergens.
- **Stabilitet:** niveauets standardafvigelse og antal store fald (ét svar ≥ 1 celle). En elev er fastlåst, hvis |e| > 2 ved sidste svar. Kollaps betyder, at niveauet ender ≤ 143, selv om θ75 ≥ 1.000.
- **Tilpasning:** middel |e| mens evnen ændrer sig, og antal svar til |e| ≤ 1 efter ændringen.
- **Gætning:** slutniveau, største stigning over start og andel over 1.000.
- **Udvælgelse:** andel opgaver, der er for lette, passende eller for svære (θ75 ± 1 celle). Desuden andel uden for nær-tier, gentagelser, opgaveformer og dubletter.
- **Retfærdighed:** forskel mellem profiler, mellem startniveauer (`byStart`) og mellem tvillinger (T).

**Tekniske invarianter** (CI, `tests/unit/level-engine-sim.test.mjs`):
- import-identitet;
- `makeFold` er lig `foldLevel`;
- simulatorens fold er lig `foldLevel`;
- seed-paritet med SQL;
- kandidatparitet;
- determinisme (også via CLI);
- niveau holdes inden for 1–10.000 og ingen dubletter;
- gentagelser og tom bank;
- ugyldig konfiguration afvises;
- importgrafen er uden netværk;
- fire negative kontroller.

**Pædagogiske mål** (hvor hurtigt der "bør" konvergeres, hvilken succesrate der er "rigtig") er **ikke** CI-grænser. De er ejerbeslutninger.

## 4a. F1/F3-eksperimenter (runden 2026-12-02, kun i simulatoren)

Alternativerne er fastlagt i koden (`POLICIES`, `ALTERNATIVES`), før kørslerne blev startet. Holdout-kørslen (seeds S2, andre svarmodeller og banker) kører **alle** alternativer, så intet bliver plukket bagefter.

| Politik | Hvad den gør |
|---|---|
| baseline (v1) | Produktionsmotoren, importeret uændret. |
| A nær | Hvis den nærmeste NYE opgave ligger mere end `near` celler fra niveauet, serveres i stedet en allerede besvaret, automatisk bedømt opgave inden for `near` celler. Den skal være vist for mindst `gap` svar siden. Den nærmeste vælges først, derefter den ældste. |
| B maks. afstand | Som A, men gentagelsen må ligge i enhver afstand (den nærmeste først). En fjern ny opgave serveres kun, når ingen gentagelse er tilladt. Ingen blokering er permanent. |
| C beskyttelse | Udvælgelsen er uændret. Svar på opgaver mere end `foldFar` celler fra niveauet flytter ikke niveauet. |
| D kombineret | A + C. |
| R2: … + gentagelser foldes | **Runde 2, tilføjet efter runde 1.** Runde 1 viste, at gentagelser, der ikke foldes, fryser niveauet. Kandidaten skal derfor bestå holdout, også med hukommelsesmodellen. |

Gentagelse modelleres **ikke** som læring. `memory` er en eksplicit hypotetisk model: en opgave, der tidligere er besvaret rigtigt, får P(rigtig) løftet til P + memory·(1 − P). Den er slået fra som standard og bruges kun i holdout til at stressteste R2-kandidaterne. Den tester, om en gætter eller en svag elev kan "huske sig op".

`real+N` er den rigtige bankform, hvor hver af de 35 celler er fyldt op til mindst N syntetiske MC-opgaver. Den besvarer spørgsmålet: kan mere indhold alene forhindre F1?

F3-trinregler: base, min, ned-faktor, aftagning og `streak` (trinnet fordobles, når de seneste `streak` foldede svar er ens).

Ekstra målepunkter (fastlagt før kørslerne):
- ekstremt svær (> θ75 + 3 celler);
- gentagelsesafstand (middel/min) og andel nye opgaver;
- abs(e50) (afstand til θ i stedet for θ75);
- andel foldede svar, der springes over;
- checkpoints ved 200/500/1000 svar (kollaps, abs(e), andel passende og ekstremt svære i de sidste 100 svar);
- gætterens serverede opgaveniveau.

### Designrunde 3 (R3, simulator v1.2.0)

Retninger, parametre, scenarier, kriterier (T1–T11) og udvælgelsesregel er forhåndsregistreret i
`reports/level-engine-v1-2026-12-02/R3-KRITERIER.md`, committet før screeningen. Evalueringen sker mekanisk med
`level-engine-r3-report.mjs`.

| Suite | Indhold |
|---|---|
| `r3screen` | R3-A/B/C × 6 scenarier × seeds S1/S2, baseline på den nye `multigap`, og nødstien på `tiny` (42 dele) |
| `r3holdout` | Kun den fastlåste kandidat (`R3_FROZEN`) og baseline × 5 nye scenarier, seeds S3. Kan ikke køres uden fastlåsning |

```
node tools/question-mix-sim/level-engine-sim.mjs --suite r3screen --pupils 30 --length 1000 --out <dir> --part <0..41>
node tools/question-mix-sim/level-engine-r3-report.mjs --in <dir> --suite r3screen --out <rapportmappe>
```

## 4b. Klargjort produktionskontrol (IKKE kørt)

`f1-production-check.sql` (version 3) indeholder seks skrivebeskyttede, aggregerede SELECT-sætninger. Trin 1 (K0a, K0b, K1) kontrollerer selv rammen og køres som de færdige ejerblokke i `f1-production-check-trin1.sql`:
- K0a: probe for READ ONLY og timeout;
- K0b: skema-preflight;
- K1: opgaver pr. fag × celle × svarformat;
- K2: elever pr. svarhistorik og niveau;
- K3: afstand mellem niveau og serveret opgave pr. svarnummer;
- K4: ubrugte, servérbare opgaver inden for ±1 celle hos elever med mindst 150 svar, med produktionens kriterier.

De returnerer ingen elev-id'er eller fritekst. Grupper under 5 elever udelades, og antal afrundes til 5. Testet i
PGlite på syntetiske data (`tests/unit/level-engine-f1-check.test.mjs`).

Kørsel mod produktionen kræver særskilt ejer-GO, sker i SQL-editoren i en `BEGIN READ ONLY`-ramme og aldrig via en
underagent. Se `reports/level-engine-v1-2026-12-02/EJERPAKKE-F1-PRODUKTIONSKONTROL.md`.

## 4c. Metode: tynde niveauintervaller pr. fag (forberedelse; ingen masseproduktion af opgaver)

Inddata er K1 (opgaver pr. fag × celle × svarformat). K2 bruges, hvis det er godkendt (hvor eleverne faktisk er).

1. **Udbud pr. celle.** n(fag, c) = aktive, niveausatte opgaver i cellen.
   - K1 tester ikke servérbarhed. Fratræk formater, der ikke er servérbare i dag (fx `match`), og lange svar, som
     ikke foldes.
2. **Effektivt nær-udbud.** N(fag, c) = n(c − 1) + n(c) + n(c + 1). Motoren kan kun servere "nært" inden for ±1
   celle, så en celle med 0 opgaver mellem to fyldte celler er mindre kritisk end tre tomme celler i træk.
3. **Tynd celle.** N < 3 · M, hvor M er et foreløbigt mål pr. celle.
   - M = 30 er et **foreløbigt skøn** fra `banksize`-kørslen (runde 2-retningen; baseline krævede 120–250). Det er
     ikke en bindende norm.
   - Et **hul** er ≥ 2 sammenhængende celler med n = 0. Det prioriteres over tynde celler, fordi simulatoren viser,
     at huller er der, hvor motoren fryser eller serverer ekstremt svære opgaver.
4. **Prioritering.** Tynde celler og huller rangeres efter efterspørgsel:
   - med K2: antal elever, hvis niveau ligger i cellen eller nabocellerne;
   - uden K2: klassetrinnenes startniveauer (`seedLevel`) ± 3 celler.
5. **Vurdering pr. prioriteret interval** (før nogen opgave skrives):
   - antal manglende opgaver op til M;
   - variation: læringsmål/emner i fagets domæner, ikke det samme emne gentaget;
   - svarformat: blanding af de servérbare formater (MC, tekst, tal, rækkefølge, kategorisering);
   - sværhedsfordeling: spredning **inden for** cellen. Den rigtige bank har kun 35 diskrete niveauer fra
     backfill, så nye opgaver bør have kalibrerede niveauer, ikke alle cellens midtpunkt;
   - kvalitet: samme review-proces som i dag; spærrede emner (fx død, sygdom, skilsmisse, pengeproblemer) holdes ude;
   - læringsmål: hver opgave knyttes til et eksisterende `learning_objective`.
6. **Ingen næsten-identiske opgaver.** `unique_question_text` fanger kun eksakte dubletter. Nye opgaver kontrolleres
   også mod normaliseret tekst (små bogstaver, uden tegnsætning) og samme facit + samme emne. En variant med andre
   tal eller navne tæller **ikke** som ny variation i målet M.

Resultatet er en liste over (fag, celleinterval, mangel, prioritet, krav til variation). Den er grundlag for en
senere, særskilt beslutning om opgaveproduktion.

## 5. Begrænsninger

- Banken `real` er et snapshot fra 2026-10-19. Den aktuelle bankstørrelse pr. niveau er ikke kendt her.
- Svarmodellerne er antagelser. Med fire modeller og seks banker kan man se, hvilke konklusioner der er robuste, men det erstatter ikke rigtige data.
- Sessionslængde og koncentrationsmønstre er gæt.
- Rapporterne: `reports/`.
