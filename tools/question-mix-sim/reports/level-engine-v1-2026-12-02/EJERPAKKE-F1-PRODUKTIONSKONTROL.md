# Ejerpakke: F1-produktionskontrol (til særskilt godkendelse)

**Status:** klargjort og verificeret på syntetiske data. **IKKE KØRT.** Ingen underagent må køre den eller se
resultatet af K2–K4.

| | |
|---|---|
| Fil | `tools/question-mix-sim/f1-production-check.sql` (version 3, UTF-8) |
| SHA-256 | `16400e501d959c0b5f9e5ab3729164eaceacef143d4422f4ae705e041390bfe2` |
| Ejerblokke trin 1 | `tools/question-mix-sim/f1-production-check-trin1.sql`, SHA-256 `dce3a4c1a147998b382d16a658a2f4bd57e2e6490e3d6227fa9f60f7a51b20a9` |
| Test | `tests/unit/level-engine-f1-check.test.mjs` (13 tests, PGlite, syntetiske data; trin 1 testes som de præcise ejerblokke) |
| Erstatter | version 2 (`866555fc…`): K0b gav 0 rækker ved bestået (kunne forveksles med manglende resultat), og K1 viste ikke sin egen beskyttelse |
| Udførelse | Ejeren, i Supabase SQL-editoren, én forespørgsel ad gangen i rammen nedenfor |

Kontrollér hashen før kørsel: `sha256sum tools/question-mix-sim/f1-production-check.sql`. Den fulde SQL står i
filen. Den gengives ikke her, så der kun findes én kilde.

## Godkendelser: to trin

1. **Første ejerhandling (kun opgavebanken):** K0a, K0b og K1. Ingen elevdata.
2. **Anden ejerhandling (aggregerede elevoplysninger):** K2, K3 og K4. Kræver eksplicit, særskilt godkendelse.

## Rammen (bindende for hver forespørgsel)

```
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
<én forespørgsel>;
ROLLBACK;
```

- **Trin 1 (K0a, K0b, K1)** køres som de færdige blokke i `f1-production-check-trin1.sql`. K0b og K1 kontrollerer selv rammen i samme transaktion og stopper med fejlen `STOP: rammen er ikke håndhævet …`, hvis den mangler.
- **K2–K4** er uændrede fra version 2 og har ikke den selvkontrollerende ramme. De kræver særskilt GO og bør have samme selvkontrol, før de køres.

## De seks forespørgsler

| # | Formål | Tabeller | Outputkolonner | Elevdata |
|---|---|---|---|---|
| K0a | Bekræfter, at rammen er håndhævet | ingen | én række: `read_only`, `statement_timeout`, `lock_timeout`, `status` | nej |
| K0b | Skema-preflight med rammekontrol | `information_schema.columns` | én række: `ramme_status`, `skema_status`, `manglende_kolonner`, `mangler` | nej |
| K1 | Opgavebankens sammensætning med rammekontrol: aktive, niveausatte (ikke nødvendigvis servérbare) opgaver pr. fag × celle × svarformat | `questions` | KONTROL-række + DATA-rækker: `raekke`, `ramme_status`, `fag`, `celle`, `answer_format`, `aktive_opgaver`, `bank` | nej |
| K2 | Elever pr. fag × svarhistorik × niveau (er der elever med lang historik på meget lave niveauer?) | `student_subject_level` | `fag`, `svar`, `niveau`, `elever_afrundet` | aggregeret |
| K3 | Afstand mellem elevens niveau før svaret og opgavens niveau, pr. fag × svarnummer; andel rigtige | `student_level_fold_log`, `question_instances`, `questions` | `fag`, `svarnr`, `afstand_celler`, `svar_afrundet`, `elever_afrundet`, `andel_rigtige` | aggregeret |
| K4 | Tegn på udtømning: elever med ≥ 150 svar fordelt på antal ubrugte, servérbare opgaver inden for ±1 celle | `student_subject_level`, `profiles` (kun `active_domains`), `questions`, `question_instances` + `question_is_servable` | `fag`, `ubrugte_naer_niveau`, `niveau`, `elever_afrundet` | aggregeret |

**Forventet belastning:**
- K1 og K2 er enkelte tabelscanninger (cirka 8.000 opgaver; én række pr. elev og fag).
- K3 er én scanning af fold-loggen med opslag på primærnøgler.
- K4 laver for hver elev med mindst 150 svar ét intervalopslag (`idx_questions_objective_level`) og ét
  `NOT EXISTS` (`idx_student_question_instance`).

Ved pilotens skala er det millisekunder. Timeout er 5 s pr. sætning, låse-timeout 1 s.

## Verifikation af ordrens seks punkter

| # | Krav | Resultat |
|---|---|---|
| 1 | Små grupper kan ikke rekonstrueres gennem totaler eller kombinationer | Grupper under 5 elever **udelades helt** (`HAVING`), så deres eksistens ikke afsløres. Alle antal **afrundes til nærmeste 5**, og der er **ingen totaler**. **Restrisiko:** K2 (svarhistorik ≥ 150 × niveau ≤ 286) og K4 (lavt niveau) overlapper. Differensen mellem dem kan afgrænse en udeladt gruppe til et interval (mindst ±5 på grund af afrundingen), men ikke til et bestemt antal og aldrig til en bestemt elev. Testet: gruppen på 2 elever er fraværende; 7 elever vises som 5. |
| 2 | K3 bruger historisk korrekt sværhedsgrad | **Der findes ingen historisk kopi** af opgavens sværhedsgrad (hverken på `question_instances` eller i fold-loggen), så K3 bruger den nuværende `difficulty_level`. Elevens niveau (`level_before`) **er** historisk korrekt. Repoets migrationer har ikke ændret `difficulty_level` efter fold-loggens oprettelse (20261029120000); de senere engelsk-aktiveringer ændrer kun `is_active`. **Restrisiko:** ændringer uden for migrationerne efterlader intet spor. |
| 3 | K4 bruger produktionens kriterier | K4 bruger samme filtre som `get_level_questions_for_student`: aktiv, niveausat, `question_is_servable` og ikke serveret for eleven. Fagets domæner er de samme som i `get-next-question/scope.ts`: historie = elevens tildelte historiedomæner, ellers alle 11; engelsk = `english`; dansk = `danish`. Testet: en ikke-servérbar opgave og en opgave i et ikke-tildelt domæne tælles ikke med, og uden tildeling tælles den sidste med. **Ikke med:** kursusfilteret 20261120150000 (ikke anvendt i produktion pr. 2026-12-02) og Lærligverse-målretning. |
| 4 | Ingen dobbelttælling | Fold-loggen har én række pr. opgaveinstans (primærnøgle `question_instance_id`). En gentagelse genbruger instansen (`repeat_count + 1`) og tilføjer ingen række, og joins til `question_instances` og `questions` er 1:1. Testet: en gentagelse ændrer ikke K3. |
| 5 | Skemaafvigelser stopper kontrolleret | K0b lister manglende kolonner (0 rækker = ok). En forespørgsel på en manglende kolonne fejler i stedet for at give delvise data. Testet med en omdøbt kolonne i en transaktion, der rulles tilbage. |
| 6 | READ ONLY og statement_timeout håndhæves af mekanismen | **Ikke via Supabase MCP `execute_sql`.** Guardens egen `evalSql` afviser rammen (`BEGIN`) og K4 (app-funktion), men tillader K0a–K3. Uden rammen gælder kun serverens standard-timeout. Valgt mekanisme: **SQL-editoren med rammen.** I PGlite er det verificeret, at rammen afviser skrivning og sætter 5 s. At **SQL-editoren** faktisk håndhæver den, kan kun verificeres ved selve kørslen: K0a er probe-trinnet, og hvis rækken ikke vises, eller værdierne ikke er `on`/`5s`, stoppes der. |

## Hvad resultatet kan og ikke kan sige

- **K2 og K4 sammen** viser, om F1 forekommer: mange elever med lang historik på lavt niveau og 0 ubrugte opgaver nær
  niveauet.
- **K3** viser, om eleverne får opgaver langt over deres niveau, og hvor ofte de svarer rigtigt på dem.
- **K1** er grundlaget for at finde tynde niveauintervaller pr. fag. Metoden står i `../../README-level-engine-sim.md` §4c.
- Resultatet er aggregeret og siger intet om enkelte elever. Et lavt niveau kan også være korrekt for en elev, der
  faktisk har svært ved faget.

## Trin 1: præcis ejerprocedure (version 3, 2026-12-03)

Ejeren udfører selv blokkene i Supabase SQL-editoren, én ad gangen. Ingen underagent, ingen anden mekanisme, ingen K2–K4.
De præcise blokke står **kun** i `f1-production-check-trin1.sql`. Testen sikrer, at sætningerne er tegn for tegn
identiske med K0a, K0b og K1 i hovedfilen.

**Trin 0: hashes umiddelbart før.**

```
cd C:/lw/level-sim
sha256sum tools/question-mix-sim/f1-production-check.sql tools/question-mix-sim/f1-production-check-trin1.sql
```

Forventet: `16400e50…bfe2` og `dce3a4c1…20a9` (fulde værdier i tabellen øverst). Ved afvigelse: STOP.

**Beslutningsregler.** Ét brud betyder STOP, og der køres ikke flere blokke. Reglerne er testet som funktionen `decide`.

| Blok | Bestået kun hvis | Ellers |
|---|---|---|
| 1 (K0a) | præcis én række med `status = BESTÅET` (`read_only = on`, `statement_timeout = 5s`, `lock_timeout = 1s`) | STOP |
| 2 (K0b) | præcis én række med `ramme_status = BESTÅET`, `skema_status = BESTÅET` og `manglende_kolonner = 0` | STOP (en manglende kolonne står i `mangler`) |
| 3 (K1) | første række `KONTROL` med `ramme_status = BESTÅET` og `bank = DATA`; alle øvrige rækker er `DATA`, og deres sum af `aktive_opgaver` er lig KONTROL-rækkens | STOP; `TOM BANK` er ikke bestået |

Desuden gælder:

- Intet resultat (fx kun "Success. No rows returned"), en anden række end ventet eller en fejl betyder STOP.
- Et tomt resultat er aldrig et bestået resultat.
- Efter en fejl midt i en blok står transaktionen afbrudt. Kør da **alene** `ROLLBACK;` og stop.

**Testet i PGlite som hele ejerblokke** (syntetiske data):

| Kontrol | Resultat |
|---|---|
| Skrivebeskyttelse aktiv, korrekte timeouts, fuldt skema, data | blok 1–3 BESTÅET, og transaktionen er lukket efter hver blok |
| Skrivebeskyttelse ikke aktiv (`BEGIN` uden `READ ONLY`) | K0a STOP; K0b og K1 stopper med `STOP: rammen er ikke håndhævet (read_only=off …)` og udleverer ingen data |
| Forkert `statement_timeout` (30s) eller `lock_timeout` (0) | STOP i alle tre blokke |
| Manglende kolonne (`questions.answer_format`) | K0b: én række med `skema_status = STOP` og `mangler = questions.answer_format` |
| Korrekt skema | K0b BESTÅET |
| Tom opgavebank | K1: præcis én række, KONTROL med `aktive_opgaver = 0` og `bank = TOM BANK`, dvs. STOP |
| Manglende kontrolresultat (editoren viser kun `ROLLBACK`) | 0 rækker vist i alle tre blokke, dvs. STOP |
| Kontrolleret afslutning efter fejl | Den afbrudte transaktion afsluttes af et alene-`ROLLBACK;`, og derefter er der ingen åben transaktion |

**Resterende begrænsning ved SQL-editoren (kan ikke verificeres uden produktion):** Supabases dokumentation siger
ikke, om editoren viser resultatet af forespørgslen eller kun af den sidste sætning (`ROLLBACK`). Den siger heller
ikke, om en afbrudt transaktion lukkes, når anmodningen slutter. Proceduren er sikker i begge tilfælde: viser editoren
kun den sidste sætning, ser ejeren intet resultat, og reglerne giver STOP; uden bestået ramme udleverer K0b og K1
ingen data. Men den kan ikke **lykkes**, hvis editoren kun viser den sidste sætning. Så kræves en særskilt beslutning
om udførelsesmekanisme; der improviseres ikke.

**K1's begrænsning:** K1 tæller **aktive, niveausatte** opgaver, ikke servérbare (`question_is_servable` kaldes
ikke). Resultatet må ikke fremstilles som den effektive opgavebank.
