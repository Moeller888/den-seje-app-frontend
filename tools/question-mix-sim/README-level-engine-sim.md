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
node tools/question-mix-sim/level-engine-sim.mjs --suite models|banks|sensitivity|holdout --pupils 50 --length 500 --out <dir>
node tools/question-mix-sim/level-engine-report.mjs <dir> <rapportmappe>                         # tables.md + curves.html
node --test tests/unit/level-engine-sim.test.mjs                                                 # invarianter + negative kontroller
```

Ukendte eller ufuldstændige flag giver exit 64. Samme argumenter giver byte-identisk output. Den eksisterende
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

## 5. Begrænsninger

- Banken `real` er et snapshot fra 2026-10-19. Den aktuelle bankstørrelse pr. niveau er ikke kendt her.
- Svarmodellerne er antagelser. Med fire modeller og seks banker kan man se, hvilke konklusioner der er robuste, men det erstatter ikke rigtige data.
- Sessionslængde og koncentrationsmønstre er gæt.
- Rapporterne: `reports/`.
