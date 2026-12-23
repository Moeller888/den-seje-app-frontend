# Lærligverset: samlet kompatibilitets- og udrulningsplan (D-383, #740, F8)

Status **2026-12-02, verificeret mod main `74f01701`** (erstatter versionen af 2026-11-24). **Intet her er udført, og intet
her giver lov til noget.** Hver produktionshandling kræver ejerens særskilte GO: D-110 for databasen, deploy-GO for Edge,
secrets-GO for flag, GO til indhold og GO til elevadgang. `supabase db push` er forbudt.

> **Ejerbeslutning 2026-12-02 (efter denne plans version):** TB3, den lokale guard for agenternes deploy-kommandoer (B6),
> er **fastlåst og erstattet** af en ny arkitektur: beskyttet deploy fra CI med environment-godkendelse (mulighed A).
> Designet ejes af Automatik og er endnu ikke bygget eller verificeret. **Indtil da er deploy af `get-next-question` og
> `process-event` BLOKERET**: ingen `--execute`, intet direkte deploy, intet deploy via MCP og ingen alternative veje.
> Gatens dry-run (uden `--execute`) og read-only tjek er uændret tilladt med deres egne GO'er. De dele af planen, der
> nævner TB3 (B6, trin 3b og 5), gælder ikke længere som udførelsesvej. Planen omskrives først, når den nye arkitektur er
> implementeret og verificeret.

Grundlaget er bevist i:
- `tests/unit/laerligverse-rollback-matrix-migrations-run.test.mjs`. Rigtige Edge-versioner × rigtige databasetilstande.
  Kører i CI-jobbet `rollback-matrix (fase L)` på PostgreSQL 17.6 med de tre fastlåste versioner `a7450b0f`, `05a4a34f`
  og `f51f39e4`: 20/20, 0 sprunget over, på main `74f01701`.
- `tests/unit/course-round-stale-tab-migrations-run.test.mjs` og `course-round-parking-concurrency.test.mjs`. Gamle faner,
  samtidighed og TOCTOU på rigtig PostgreSQL 17 i CI.
- `tests/isolated/laerligverse-introduction.isolated.spec.mjs` (G3/G6). F8's elevrejse i den fulde stak (rigtig Edge,
  rigtig database, den rigtige quiz-side) med `LAERLIGVERSE_COURSE_PARKING=on`.
- `tests/unit/gnq-deploy-preflight.test.mjs` og `tests/unit/edge-deploy-gate.test.mjs`. Deployment-gaterne, syntetisk.
- `docs/operations/laerligverse-rollback-matrix.md`. Kompatibilitetsmodellen.

## Princip: alt integreres og udrulles, FØR noget kursusindhold findes i produktionen

Matrixen viser, at alle kombinationer er sikre, så længe der intet kursusindhold findes (scenarie 1). Problemerne opstår
først med kursusindhold:
- produktionens `a7450b0f` serverer kursusopgaver i den almindelige quiz;
- uden F8 blokerer en åben kursusrunde eleven.

Derfor gælder denne rækkefølge:
1. kode merges (gjort);
2. de tre migrationer anvendes én ad gangen, mens produktionens Edge stadig kører (sikkert uden kursusindhold);
3. Edge deployes gennem gaterne;
4. **først derefter** kursusindhold;
5. **til sidst** elevadgang.

**Rollback er ikke ens for alle trin.** Edge-deploys og M2 kan tilbageføres. M1 kan IKKE tilbageføres med almindelig
rollback (D-383: kun fremad; den eneste vej tilbage er gendannelse fra backup, med tab af alt skrevet siden). F8-migrationen
kan kun tilbageføres, mens ingen runde er parkeret. Før trin 6 findes ingen kursusrunder, så ingen elevs kursusarbejde
kan gå tabt. Det gør dog ikke trinene reversible.

## Blokeringer pr. fase (behandles hver for sig, ikke som én samlet blokering)

| Fase | Skal være løst før fasen | Status 2026-12-02 |
|---|---|---|
| **Før migrationer** (trin 2–4) | B1: backup, hvis friskhed er sat efter risikoen for datatab. M1 kan kun fortrydes ved gendannelse, og alt, eleverne skriver efter backuppen (svar, XP, mønter), går så tabt. Kravet har tre dele, se "B1 i detaljer" nedenfor: (a) backuppens **konsistente snapshot-tidspunkt** er kendt og ligger efter vinduets begyndelse; (b) **omfanget af skrivninger efter snapshot** er talt, umiddelbart før trin 2, og ligger under den accepterede grænse; (c) en bestået gendannelsestest højst 7 dage gammel. En backup fra samme kalenderdag er ikke nok i sig selv | M4 i drift. Seneste `database = ok` 2026-12-02T08:15:14Z; seneste gendannelsestest `ok` 2026-12-01T12:45:22Z (begrænset lokal test, 78/78 tabeller) |
| | B2: trin 1 er gennemført uden afvigelser (DB0, intet kursusindhold, kendte Edge-versioner) | ikke udført; kræver GO |
| | B3: gendannelsesvej pr. migration er kendt (se trinene: M1 kun fremad, M2 med down-script, F8 kun uden parkerede rækker) | dokumenteret her |
| **Før Edge-deployment** (trin 3b og 5) | B4: O1. Produktionens kørende `get-next-question` er en verificeret, kendt partner (trin 3b) | **O1-b valgt** (ejer 2026-12-02); undersøgelsen er ikke udført |
| | B5: CLI'ens rigtige JSON-format er observeret for alle tre kald og bestået gatens egen parsning (trin 1, punkt 4–5) | ikke udført |
| | B6: TB3, LÆRLIG-GUARD håndhæver gaterne for **agenternes** kommandoer på denne maskine: direkte `supabase functions deploy` og MCP `deploy_edge_function` af de to funktioner afvises, og gateværktøjet godtages kun, hvis det er byte-identisk med main. **Ingen undtagelse for ældre gateversioner** (ejer 2026-12-02). TB3 stopper IKKE dashboard-deploys, andre maskiner, Codex-sessioner (ikke beskyttet af LÆRLIG-GUARD) eller kommandoer, ejeren kører uden for Claude Code. Dem opdager kun gatens efterkontrol, og kun bagefter. Ejet af Automatik; to ejer-GO'er (klargøring og installation) | **Erstattet 2026-12-02:** TB3 er fastlåst, og ejeren har valgt beskyttet deploy fra CI med environment-godkendelse (Automatik). Indtil den er bygget og verificeret, er deploy af de to funktioner blokeret (se boksen øverst) |
| | B7: Edge-kode og -konfiguration er sikret (M7) | M7 er ikke installeret. Kildekoden ligger i Git (versionerne er fastlåst); secrets og projektkonfiguration er IKKE sikret. Restrisiko, ikke blokering, så længe trin 5 kun ændrer de to funktioner og ét secret |
| **Før flagaktivering** (trin 5.2) | B8: F8-migrationen er anvendt og verificeret (DB3) | — |
| | B9: F8's `process-event` er deployet OG efterkontrolleret, før parkeringsflaget tændes og før F8's `get-next-question` deployes | håndhæves af rækkefølgen i trin 5 (5.1 → 5.2 → 5.3) og, for get-next-question, af gatens parregel. Flaget håndhæves ikke af gaten: det er en manuel kontrol i 5.2 |
| **Før kursusindhold** (trin 6) | B10: trin 5 er efterkontrolleret; production-smoke er grøn | — |
| | B11: indholdet er mærket korrekt (`metadata.learning_step`) og gennemgået | — |
| **Før elevadgang** (trin 7) | B12: F8's afsluttende verifikation (grafisk kursusside, naturlig navigation, rigtige hints, mutationsforsøg) | plan afleveret 2026-12-02, ikke udført |
| | B12a: **Lærligvers-værtens bro sender ikke `activation_no`** og kender ikke `round_parked`/`stale_activation` (`laerligverse/host/bridge/laerlig-service.js` `submit`; kilde `adventure-engine/packages/learning-bridge`). Efter parkering og genoptagelse afviser F8's `process-event` derfor hvert svar fra værten (409 `stale_activation`), og eleven kan ikke færdiggøre den genoptagne kursusopgave. Ingen virkning i trin 1–6 (flagene er slukket, værten er ikke deployet) | **fund 2026-12-02, statisk påvist.** Rettelsen er produktionskode, kræver særskilt GO og berører Automatiks T1-begrænsning |
| | B13: nødstoppet er øvet på en kopi, og tabet ved nødstop er accepteret (ubesvarede parkerede runder slettes) | ikke udført |
| | B14: ekstern backup (M6) | ikke installeret; venter på hardware og ejer-GO |

### B1 i detaljer: backuppens snapshot og det potentielle datatab
M1 kan kun fortrydes ved gendannelse. Alt, eleverne skriver efter backuppens snapshot, går så tabt. Derfor måles tabet
konkret:
1. **Snapshot-tidspunktet.** `pg_dump` læser databasen i ét konsistent snapshot, der tages, når dumpet starter. Det er
   altså ikke tidspunktet for "ok" i Ops-status. Fra Ops-status/backupmanifestet aflæses dumpets **starttidspunkt**
   (stemplet, fx `20261202T081336Z`) og sluttidspunkt (`database = ok` …).
   - At stemplet er dumpets start, og at dumpet kører som én transaktion, skal **bekræftes af Automatik** ud fra M4-kittets
     kode og log. Indtil da regnes konservativt med starttidspunktet.
2. **Skrivninger efter snapshot.** Read-only antal pr. elevtabel med et servertidsstempel efter snapshot-tidspunktet T
   (kun antal, ingen rækker):
   - `question_instances`: `created_at > T` og `answered_at > T` (nye runder og svar);
   - `student_events`: `created_at > T`; `daily_login_rewards`: `claimed_at > T`; `user_items`: `created_at > T`;
   - `student_progress`: `updated_at > T`; `student_subject_level`: `updated_at > T` (XP, mønter og niveau).

   Tidsstemplerne sættes af databasen (`now()`). En tabel uden tidsstempel kan ikke tælles, og det noteres som en
   begrænsning.
3. **Accepteret grænse.** Ejeren fastsætter grænsen før vinduet. Anbefaling: **0 svar og 0 belønninger** efter T.
   - Vinduet lægges uden for skoletid, og en ny M4-kørsel startes i vinduet.
   - Er antallet over grænsen, tages en ny backup, før trin 2 begynder.
4. **Efter trin 2** gentages tællingen, så det faktiske tab ved en eventuel gendannelse er kendt og noteret.

Tællingerne er produktionslæsninger med eget GO (sammen med trin 1's GO).

## Trinene

Hvert trin har: forudsætninger, afhængigheder, forventet resultat, stopkriterier, verifikation, rollback og ejer-GO.

### Trin 0: merge af kode (GJORT)
- **Status:** alle Lærligverset-PR'er er merget. #739, #740, #742, #743, #744, #745 (F8 inkl. #758) og #746 ligger på main;
  `74f01701` er fuldt grøn (unit, rollback-matrix, alle isolerede baner, production-smoke).
- **Frontend:** Cloudflare har deployet frontend. F8's `app.js`/`js/answer-submission.js` sender `activation_no` **kun**,
  når serveren har sendt det, og reagerer kun på de nye svar `round_parked`/`stale_activation`. Med produktionens Edge sker
  ingen af delene, så frontend er inert (bevist: `answer-submission.test.mjs`).
- **Rollback:** revert af en merge-commit (kun frontend).

### Trin 1: read-only produktionstjek (ikke udført; særskilt GO efter merge af denne plan)
Ingen skrivning. Hvert punkt har et forventet svar; **enhver afvigelse stopper planen**.

**Dataminimering:** der gemmes kun det, beslutningen kræver, i en ny fil uden for repoet: tidsstempel, kommando, exitkode,
versionsnumre, status, manifest-hashes, tilstandsklasse, antal og ja/nej-resultater.
- Ingen secret-værdier og ingen digests af andre secrets end dem, der sammenlignes.
- Ingen downloadet kildekode efter manifestberegningen. Den midlertidige mappe slettes.
- Ingen rækkedata, kun antal. Intet rå katalog: kun dets sha256 og gatens klassifikation.
- Råsvar fra CLI'en gemmes kun i det omfang, det er nødvendigt for at vise formatet: struktur og nøgler, ikke indhold, der
  ikke er nødvendigt.

1. **Projektidentitet.**
   - `supabase/.temp/project-ref` skal være præcis `tjzbehwfagiwpwodsgwg`;
   - `supabase projects list -o json`: ref'et findes under ejerens organisation. Kun ref og navn noteres.

   Stop, hvis CLI'en er linket til noget andet.
2. **Migrationsstatus.** `supabase migration list --linked` (read-only, tilladt) må ikke vise `20261120150000`,
   `20261123100000` eller `20261124160000` som anvendt. Den nyeste anvendte version noteres. Stop, hvis en af de tre findes.
3. **Databasekompatibilitet.** `docs/operations/h5-k1-readiness-checks.sql` køres read-only: PRE-02 skal vise "før D-383".
   Gatens klassifikation (punkt 5) skal være **DB0**; UNKNOWN eller en blanding stopper.
4. **Edge-versioner og CLI-formatet for funktionskaldene.** Gaten bruger præcis disse kald (transporten i
   `tools/edge/gnq-deploy-preflight.mjs`), og de køres direkte, så formatet ses. Punkt 5 når nemlig ikke frem til dem på
   DB0.
   - `supabase functions list --project-ref tjzbehwfagiwpwodsgwg --output-format json`: version, status og `verify_jwt`
     for `get-next-question` og `process-event`. CLI 2.101.0 har både `--output-format` (text/json/stream-json) og `-o`
     ("status variables"). Det er **ikke observeret**, at gatens valg (`--output-format json`) giver en liste med de felter,
     gaten læser. Giver det ikke det, stopper planen; gaten rettes (P3, eget GO).
   - `supabase functions download get-next-question --project-ref tjzbehwfagiwpwodsgwg --use-api --workdir <ny tom mappe>`,
     med den tomme mappe som arbejdsmappe. Kør aldrig kommandoen i repoet, fordi den skriver `supabase/functions/<navn>`.
     Manifestet beregnes med `tools/edge/gnq-release.mjs` (gatens regel), og mappen slettes. Det samme gentages for
     `process-event`.
   - **Gatens egen parsning:** strukturen af de gemte svar (felter, typer, indlejring) sammenholdes offline med det, gatens
     transport forventer. Er der afvigelse, stopper planen. At formatet "ser rigtigt ud", er ikke nok.
   - **Forventet:** `get-next-question`'s manifest er `1f508a84…` (runbookens række for `a7450b0f`, version 181 og senere).
     Det er input til O1-b (trin 3b). `process-event`'s manifest noteres.
5. **Gatens tørkørsel og databasekaldets format** (uden `--execute`, fra en ren checkout af main):
   ```
   node tools/edge/edge-deploy-gate.mjs deploy --function process-event --project-ref tjzbehwfagiwpwodsgwg --expect-candidate 1f568f6778e9f603f46ef3b4b0ef0fe724360387a7d23fbbf14b063a3da5f3a3
   ```
   Kandidaten er træets egen `process-event` (KENDT), så kandidatkontrollen består, og gaten går videre til databasen.
   Udfaldene skal skelnes præcist:

   | Udfald | Betydning | Er formatet observeret? |
   |---|---|---|
   | `REFUSED` (exit 3) før databasen: ref, kandidat, lås | miljø- eller kandidatafvisning | **nej**. Rettes, og tørkørslen gentages |
   | `NOT READY` (exit 2) med `database unreadable: …` | CLI-kaldet fejlede, eller svaret kunne ikke parses | **ja, og det er AFVIST.** Gaten fejlede lukket. Planen stopper; gaten rettes (P3) |
   | `NOT READY` (exit 2), efter linjen `database (…): DB0` og med tilstandskravet DB3 | katalog og ledger er læst og parset; databasen er DB0 | **ja, og det er godkendt** for `db query`. Det er det forventede udfald |
   | `NOT READY` med en anden tilstand end DB0, eller UNKNOWN | uventet database | stop |

   gnq-gaten kan ikke tørkøres fra main: træets `get-next-question` er F8, og gnq-gaten afviser F8-klassen (exit 3), før
   den læser noget. Det er korrekt adfærd og ikke en formatobservation. Også en tørkørsel mod produktionen er en
   produktionslæsning.
6. **Fail-closed-kontroller** (læser intet fra databasen):
   - samme kommando med `--project-ref` sat til et andet ref skal afvises, før noget læses;
   - `--expect-candidate` med 64 nuller skal give AFVIST (exit 3);
   - en kørsel, mens den fælles låsfil findes, skal afvises.
7. **Flagstatus.** `supabase secrets list --project-ref tjzbehwfagiwpwodsgwg -o json` køres, men kun navne og
   sammenligningsresultatet noteres:
   - findes `LAERLIGVERSE_COURSE_PARKING` eller et andet `LAERLIGVERSE_*`-secret? Forventet: nej, og stop, hvis ja;
   - svarer `LEVEL_ENGINE`'s digest til sha256 af `v1`? Kun ja/nej noteres.

   Øvrige secrets og digests noteres ikke.
8. **Intet kursusindhold.** `SELECT count(*) FROM public.questions WHERE is_active AND metadata ? 'learning_step'` skal
   være 0. Kun tallet noteres. Det er en tabellæsning.
9. **Backup.** Ops-status (Automatik ejer proceduren) aflæses for de seneste `database`-, `storage`- og
   `verified_restore`-stempler. Selve friskhedskravet (B1) kontrolleres igen umiddelbart før trin 2, ikke her.

**GO:** særskilt GO til én read-only produktionsforbindelse (punkt 1–8) og Ops-statuslæsningen (punkt 9).

### Trin 2: M1 `20261120150000` (D-383) → DB1
- **Forudsætninger:** B1–B3; trin 1 uden afvigelser.
- **Afhængigheder:** ingen Edge-ændring. `a7450b0f` kører uændret (matrixen: SIKKER uden kursusindhold).
- **Forventet resultat:** migrationens vagt består; ledgeren viser versionen; PRE-02 viser "efter D-383".
- **Stopkriterier:** vagten afbryder (intet ændret, ingen ny vurdering uden ny GO); en ny fejl i produktionens Edge-logs
  inden for 15 min; production-smoke rød.
- **Verifikation:** gatens tørkørsel klassificerer DB1; production-smoke.
- **Rollback:** **ingen almindelig rollback.** M1 rulles aldrig tilbage (D-383); kun fremad. Den eneste vej tilbage er
  gendannelse fra backuppen i B1, med tab af alt skrevet siden. Derfor er B1's friskhedskrav strengest her.
- **GO:** `apply_migration` M1 via Management API/plugin (D-110).

### Trin 3: M2 `20261123100000` (#740) → DB2
- **Forudsætninger:** trin 2 verificeret.
- **Afhængigheder:** ingen Edge-ændring (bevist: `a7450b0f` på DB2 er SIKKER uden kursusindhold).
- **Forventet resultat:** gatens tørkørsel klassificerer DB2; de gamle signaturer er væk.
- **Stopkriterier:** vagten afbryder; en anden proces kalder de fjernede signaturer (fejl i Edge-logs); production-smoke
  rød.
- **Verifikation:** gaten: DB2; production-smoke.
- **Rollback:** `docs/operations/rollback/20261123100000_course_scope_down.sql` giver præcis DB1's katalog (bevist i
  matrixen).
- **GO:** `apply_migration` M2.

### Trin 3b: produktionens `get-next-question` bliver en verificeret, kendt partner (O1)
Edge-gaten afviser at deploye F8's `process-event`, når den kørende `get-next-question` er UKENDT. Produktionens version
er ikke registreret. Trinnet ændrer intet i produktionen og kan gennemføres når som helst efter trin 1, men skal være
afsluttet før trin 5.

**Valgt: O1-b** (ejer 2026-12-02). Ukendt kode registreres ikke alene for at få gaten til at acceptere den:
1. **Read-only:** trin 1, punkt 4, har downloadet produktionens kilde og beregnet manifestet med gatens regel.
2. **Mod en kendt historisk version:** runbooken (`docs/operations/level-engine-rollout.md`) angiver, at produktionen kører
   `a7450b0f`, manifest `1f508a84…`, 15 filer. Manifestet beregnes uafhængigt fra git-commit'en `a7450b0f` med
   `tools/edge/gnq-release.mjs` (`gitReader`), og alle 15 filer sammenlignes byte for byte med den downloadede kilde. Ved
   uoverensstemmelse vises diffen; ingen fortolkning.
3. **Mod kompatibilitetsbeviserne:** `a7450b0f` er produktionsversionen i rollback-matrixen (alle DB0–DB3-celler og
   scenarie 4, roll-forward). CI-jobbet `rollback-matrix (fase L)` henter netop den commit. Beviserne gælder kun, hvis
   punkt 2 giver identitet.
4. **Registrering, kun ved identitet:** en PR tilføjer manifestet `1f508a84…` som klassen "før D-383" i
   `tools/edge/edge-candidates.json`. Testen skal verificere indgangen fra git-commit'en (eller en selvstændig fixture som
   for `634b7282`), ikke fra produktionen. Det er en ændring af registret og dermed en ny TB3-guardversion (B6). Kræver
   review og ejer-GO.

**Hvis O1-b ikke kan gennemføres forsvarligt** (manifestet afviger, eller kilden kan ikke hentes), stopper planen her. Der
afleveres så en alternativ plan for #740 gennem den nuværende, betroede gate. Den kan ikke være O1-a i sin gamle form:
- `tools/edge/gnq-deploy-preflight.mjs` findes **ikke** i `634b7282` (verificeret 2026-12-02); den kom med #743
  (`51ae121b`), hvor `get-next-question`'s graf stadig er #740's;
- TB3 tillader ingen ældre gateversion (ejer 2026-12-02).

En alternativ plan skal derfor bruge gateværktøjerne fra main med #740's kandidat, og den vej er ikke undersøgt.

Uden O1 stopper trin 5 med IKKE KLAR. Det er korrekt adfærd, ikke en fejl.

### Trin 4: F8 `20261124160000` (D-384) → DB3
- **Forudsætninger:** trin 3 verificeret; trin 3b afsluttet (produktionens `get-next-question` er en verificeret, kendt
  partner), så trin 5 kan følge uden et ophold på DB3 med ukendt partner.
- **Afhængigheder:** med en ældre Edge og ingen parkerede rækker er DB3 = DB2 (bevist, scenarie 1 og 2). Elevernes
  tabel-UPDATE erstattes af kolonnerettigheder, som virker uændret.
- **Forventet resultat:** gaten klassificerer DB3 inkl. F8's kolonner, CHECKs, indekser, trigger og RPC-rettigheder.
- **Stopkriterier:** vagten afbryder (D-383's kroppe er ikke præcise); låsetid på `idx_one_open_question`
  (`lock_timeout = 5s`); production-smoke rød.
- **Verifikation:** gaten: DB3; PRE-02 F8-sættet; production-smoke.
- **Rollback:** migrationens filhoved, **kun mens ingen række er parkeret**. Der er ingen, før trin 5.3, fordi kun F8's
  `get-next-question` med secretten parkerer.
- **GO:** `apply_migration` F8.

### Trin 5: F8's `process-event` (verificeret) → parkeringsflaget → F8's `get-next-question`
Rækkefølgen er bindende (B9). Hvert delskridt skal være efterkontrolleret, før det næste begynder:
1. **5.1 `process-event` F8** gennem `tools/edge/edge-deploy-gate.mjs deploy --function process-event --expect-candidate
   1f568f67… --execute --record <ny fil>`. Partneren er produktionens `get-next-question` (kendt efter trin 3b).
   - Med flaget slukket opfører den sig præcis som før D-384: intet aktiveringstjek, og `activation_no` læses ikke
     (`process-event/round-activation.ts`).
   - Efterkontrol (gaten): version +1, ACTIVE, kilde = kandidat, og `get-next-question` er uændret.
   - Derudover: production-smoke er grøn, og der er ingen nye 5xx i `process-event`'s logs.
2. **5.2 parkeringsflaget** `LAERLIGVERSE_COURSE_PARKING=on`, først når 5.1 er efterkontrolleret.
   - Flaget er **ikke** inert. Det slår F8's aktiveringstjek til i `process-event`, som nu læser `activation_no` og sender
     det til triggeren.
   - Uden parkerede runder er alle rækker 0, og et svar uden nummer accepteres på række 0, så alle svar accepteres som i
     dag.
   - Produktionens `get-next-question` læser ikke flaget; først F8's `get-next-question` (5.3) parkerer.
   - **Efterkontrol for 5.2:** production-smoke er grøn (svar registreres og betales), og der er ingen nye `409
     stale_activation` eller 5xx i `process-event`'s logs.
   - Gaten ser ikke secrets, så rækkefølgen her er en manuel kontrol. Flaget verificeres som i trin 1, punkt 7 (kun ja/nej
     for sha256 af `on`).
   - **Rollback for 5.2** (at fjerne secretten) er kun erklæret sikker under konkrete dataforudsætninger, der tjekkes
     read-only lige før:
     - `count(*) WHERE parked_at IS NOT NULL` = 0. Uden flaget kan en parkeret runde ikke genoptages; den ligger fast
       (`next_review_at = infinity`);
     - `count(*) WHERE activation_no > 0` = 0. En genoptaget runde, hvis nummer stadig er i en fane, mister ellers sin
       beskyttelse mod forældede svar, fordi tjekket slås fra.

     Før 5.3 er begge 0 pr. konstruktion: kun F8's `get-next-question` med flaget parkerer og genoptager. Efter 5.3 og
     især efter trin 7 er de **ikke** 0, og så er fjernelse af flaget ikke en sikker rollback. Den sikre tilstand er da
     sikkerhedsversionen (F8 med flaget TIL og Lærligvers-flagene fra), se trin 7.
3. **5.3 `get-next-question` F8** gennem `edge-deploy-gate.mjs deploy --function get-next-question --expect-candidate
   107ce90a… --execute --record <ny fil>`.
   - Gaten afviser, medmindre den kørende `process-event` er F8.
   - Efterkontrol som ovenfor, og `process-event` er uændret.

Ellers gælder for trinnet:
- **Forventet resultat:** almindelig undervisning uændret; kurset er utilgængeligt (Lærligvers-flagene er ikke sat). Dette
  ER sikkerhedsversionen.
- **Stopkriterier:** exit 2, 3, 4 eller 5 fra gaten; et uventet digest; production-smoke rød; nye 5xx i Edge-logs. Ved
  exit 4 gælder runbookens rollback-beslutning.
- **Rollback:**
  - indtil trin 6 må `process-event` og `get-next-question` gå tilbage til de foregående versioner, kun i omvendt
    rækkefølge (gnq først) og kun så længe der ingen parkerede rækker og intet kursusindhold er;
  - gaten afviser ældre kandidater på DB3, så det er en bevidst ejerbeslutning efter trin 1, punkt 8, og read-only
    tællinger, der begge skal være 0: `parked_at IS NOT NULL` og `activation_no > 0`.
- **GO:** deploy-GO pr. funktion og secrets-GO (tre handlinger).

### Trin 6: kursusindhold aktiveres (stadig ingen elevadgang)
- **Forudsætninger:** B10, B11.
- **Forventet resultat:** kursusopgaver findes, men serveres kun i sekvensen, som er slukket.
- **Stopkriterier:** production-smoke viser en kursusopgave i den almindelige quiz.
- **Verifikation:** production-smoke; en read-only tælling af aktive kursusopgaver.
- **Rollback:** deaktivér indholdet. Det er tabsfrit på dette tidspunkt, fordi ingen elev har kursusrunder.
- **GO:** indholdsaktivering.

### Trin 7: elevadgang (Lærligvers-flagene): **NO-GO i dag**
- **Forudsætninger:** B12–B14 og en særskilt beslutning om lærerfunktioner og pilotgruppe.
- **Fra her findes kursusrunder og parkerede runder.**
  - Tilladt tilbageførsel er derefter kun sikkerhedsversionen: F8 med parkering til og Lærligvers-flagene fra.
  - Edge før F8 gør kurset utilgængeligt (bevist).
  - Nødstoppet (deaktivér kursusindhold) er **ikke tabsfrit**: ubesvarede parkerede runder slettes, mens svar og
    belønninger bevares (rollback-matrixen, scenarie 6b).
- **GO:** elevaktivering (ikke givet).

## K1 og H5
K1 er parkeret, og H5's browserflag er slukket. Intet i trin 0–7 kræver dem. Aktiveringstjekket (D-384) virker på
legacy-vejen, som produktionen bruger. H5's `_v2`-vej kan først køres ende til ende, når K1 er anvendt.

## Hvad gaterne ikke ser (og hvem der kontrollerer det)
- **Secretten og Lærligvers-flagene:** trin 1, punkt 7 og efterkontrollen i trin 5 (digest).
- **Rækker** (kursusindhold og parkerede runder): trin 1, punkt 8 og tællingen før en tilbageførsel.
- **Deploys fra dashboard, andre maskiner eller ejerens egne kommandoer uden for Claude Code:** ses kun bagefter af
  efterkontrollen. TB3 (B6) ændrer ikke det. TB3 er en lokal guard for agenternes kommandoer i Claude Code-sessioner på denne maskine; Codex-sessioner er ikke omfattet. Den
  forhindrer agenterne i at gå uden om gaten, men stopper ikke andre veje. De styres kun af adgangen til Supabase-kontoen.
- **Edge-secrets og projektkonfiguration:** de sikres ikke af backup i dag (M7 er ikke installeret). Trin 1 noterer kun,
  om de relevante secrets findes, og om de sammenlignede værdier stemmer (ja/nej).

## Samlet: hvorfor denne rækkefølge er sikrere end færre trin
- **Migrationerne:** de tre kan ikke slås sammen, fordi hver har sin egen gennemgåede vagt. De kan dog anvendes i ét
  vedligeholdelsesvindue, fordi den gamle Edge er sikker på DB1, DB2 og DB3 uden kursusindhold.
- **Edge før migration er altid usikker:** DB0 giver datatab, og F8-flaget før F8-migrationen giver 500 på alt. Gaterne
  håndhæver den ene vej.
- **Kursusindhold og elevadgang kommer sidst,** så ingen elevs kursusarbejde kan gå tabt ved en tilbageførsel før trin 6.
  Det gør ikke alle trin reversible: M1 kan kun fortrydes ved gendannelse fra backup (B1).

## Forholdet til PR #688 (draft, `docs/laerligverse/produktionsplan.md` og `belonningsmodel-v2.md`)
- **Erstattet her:** #688's rækkefølge for de dengang åbne Lærligverset-PR'er (#652 → … → #664) og den del af P1–P12, der
  handler om D-383, kandidatfiltrering, F8, gaterne og tilbageførsel. De PR'er er enten merget eller afløst, og den
  gældende rækkefølge står i denne fil.
- **IKKE erstattet:**
  - P-trinene for K1 og H5, som fortsat er parkeret (se afsnittet K1 og H5 og `docs/operations/h5-k1-readiness-checks.sql`);
  - forslaget til belønningsmodel v2 (model 3b), som er en åben ejerbeslutning og hører til belønningssporet (#657 er NO-GO).
- **Forslag:** #688 lukkes, når ejeren har besluttet, hvor belønningsforslaget skal ligge, så forslaget ikke går tabt.
  Lukningen er en ejerhandling.
