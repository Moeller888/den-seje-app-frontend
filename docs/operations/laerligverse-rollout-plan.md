# Lærligverset: samlet kompatibilitets- og udrulningsplan (D-383, #740, F8)

Status **2026-12-02, verificeret mod main `74f01701`** (erstatter versionen af 2026-11-24). **Intet her er udført, og intet
her giver lov til noget.** Hver produktionshandling kræver ejerens særskilte GO: D-110 for databasen, deploy-GO for Edge,
secrets-GO for flag, GO til indhold og GO til elevadgang. `supabase db push` er forbudt.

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

Indtil trin 6 kan alt rulles tilbage uden virkning for eleverne.

## Blokeringer pr. fase (behandles hver for sig, ikke som én samlet blokering)

| Fase | Skal være løst før fasen | Status 2026-12-02 |
|---|---|---|
| **Før migrationer** (trin 2–4) | B1: frisk, verificeret databasebackup med kendt stempel, taget samme dag og før trin 2 | M4 i drift. Seneste `database = ok` 2026-12-02T08:15:14Z; seneste gendannelsestest `ok` 2026-12-01T12:45:22Z (begrænset lokal test, 78/78 tabeller). Stemplet aflæses igen umiddelbart før trin 2 |
| | B2: trin 1 er gennemført uden afvigelser (DB0, intet kursusindhold, kendte Edge-versioner) | ikke udført; kræver GO |
| | B3: gendannelsesvej pr. migration er kendt (se trinene: M1 kun fremad, M2 med down-script, F8 kun uden parkerede rækker) | dokumenteret her |
| **Før Edge-deployment** (trin 3b og 5) | B4: ejerens beslutning O1 (hvordan produktionens kørende `get-next-question` bliver en kendt partner, se trin 3b) | åben |
| | B5: gatens tørkørsel har kørt mod produktionen og vist CLI'ens rigtige JSON-format (trin 1, punkt 5) | ikke udført |
| | B6: TB3, LÆRLIG-GUARD håndhæver gaterne (direkte `supabase functions deploy` og MCP `deploy_edge_function` af de to funktioner afvist; gateværktøjet kun byte-identisk med `origin/main`). Ejet af Automatik; to ejer-GO'er (klargøring og installation) | ikke startet. Uden TB3 er gaten kun procedurel. Ejeren kan acceptere det som restrisiko for et enkelt, overvåget deploy, men det er en eksplicit beslutning |
| | B7: Edge-kode og -konfiguration er sikret (M7) | M7 er ikke installeret. Kildekoden ligger i Git (versionerne er fastlåst); secrets og projektkonfiguration er IKKE sikret. Restrisiko, ikke blokering, så længe trin 5 kun ændrer de to funktioner og ét secret |
| **Før flagaktivering** (secret i trin 5) | B8: F8-migrationen er anvendt og verificeret (DB3) | — |
| | B9: F8's `process-event` kører FØR secretten tændes for F8's `get-next-question` | håndhæves af rækkefølgen i trin 5 og parreglen |
| **Før kursusindhold** (trin 6) | B10: trin 5 er efterkontrolleret; production-smoke er grøn | — |
| | B11: indholdet er mærket korrekt (`metadata.learning_step`) og gennemgået | — |
| **Før elevadgang** (trin 7) | B12: F8's afsluttende verifikation (grafisk kursusside, naturlig navigation, rigtige hints, mutationsforsøg) | plan afleveret 2026-12-02, ikke udført |
| | B13: nødstoppet er øvet på en kopi, og tabet ved nødstop er accepteret (ubesvarede parkerede runder slettes) | ikke udført |
| | B14: ekstern backup (M6) | ikke installeret; venter på hardware og ejer-GO |

## Trinene

Hvert trin har: forudsætninger, afhængigheder, forventet resultat, stopkriterier, verifikation, rollback og ejer-GO.

### Trin 0: merge af kode (GJORT)
- **Status:** alle Lærligverset-PR'er er merget. #739, #740, #742, #743, #744, #745 (F8 inkl. #758) og #746 ligger på main;
  `74f01701` er fuldt grøn (unit, rollback-matrix, alle isolerede baner, production-smoke).
- **Frontend:** Cloudflare har deployet frontend. F8's `app.js`/`js/answer-submission.js` sender `activation_no` **kun**,
  når serveren har sendt det, og reagerer kun på de nye svar `round_parked`/`stale_activation`. Med produktionens Edge sker
  ingen af delene, så frontend er inert (bevist: `answer-submission.test.mjs`).
- **Rollback:** revert af en merge-commit (kun frontend).

### Trin 1: read-only produktionstjek (ikke udført; GO: read-only produktionsforbindelse)
Ingen skrivning. Hvert punkt har et forventet svar; **enhver afvigelse stopper planen**. Svarene gemmes i en ny fil uden for
repoet (tidsstempel, kommando, uddrag), før trin 2 besluttes.

1. **Projektidentitet.**
   - `supabase/.temp/project-ref` skal være præcis `tjzbehwfagiwpwodsgwg`;
   - `supabase projects list -o json` skal vise ref'et under ejerens organisation og det forventede navn.

   Stop, hvis CLI'en er linket til noget andet.
2. **Migrationsstatus.**
   - `supabase migration list --linked` (read-only, tilladt) må hverken vise `20261120150000`, `20261123100000` eller
     `20261124160000` som anvendt;
   - den nyeste anvendte version noteres.

   Stop, hvis en af de tre findes.
3. **Databasekompatibilitet.**
   - `docs/operations/h5-k1-readiness-checks.sql` køres read-only: PRE-02 skal vise "før D-383";
   - gatens tørkørsel (punkt 5) skal klassificere databasen som **DB0**.

   UNKNOWN eller en blanding stopper.
4. **Edge-versioner og CLI-formatet for funktioner.** Gaten bruger præcis disse kald
   (`tools/edge/gnq-deploy-preflight.mjs`, transporten), og de køres her direkte, så deres rigtige format ses:
   - `supabase functions list --project-ref tjzbehwfagiwpwodsgwg --output-format json` noterer version, status og
     `verify_jwt` for `get-next-question` og `process-event`. CLI 2.101.0 har både `--output-format` (text/json/stream-json)
     og `-o` ("status variables"). Hvilket af dem der giver funktionslisten som et JSON-array, er **ikke observeret**;
     gaten antager `--output-format json`;
   - `supabase functions download <navn> --project-ref tjzbehwfagiwpwodsgwg --use-api --workdir <ny tom mappe>`, med den
     tomme mappe som arbejdsmappe. Kør aldrig kommandoen i repoet, fordi den skriver `supabase/functions/<navn>`. Derefter
     beregnes manifestet med gatens regel.

   Forventet: `get-next-question` er ikke F8. UKENDT er forventet, fordi produktionens version ikke er registreret (se O1).
5. **Gatens tørkørsel og databasekaldets faktiske JSON-format** (kun tør kørsel, uden `--execute`, fra en ren checkout af
   main):
   ```
   node tools/edge/edge-deploy-gate.mjs deploy --function process-event --project-ref tjzbehwfagiwpwodsgwg --expect-candidate 1f568f6778e9f603f46ef3b4b0ef0fe724360387a7d23fbbf14b063a3da5f3a3
   ```
   - **Forventet:** IKKE KLAR (exit 2) med `database (…): DB0`. Gaten stopper ved databasekontrollen, før den læser
     funktionerne. Derfor observerer tørkørslen kun `db query --linked --output json` (katalog og ledger), mens punkt 4
     observerer funktionskaldene.
   - **gnq-gaten (`gnq-deploy-preflight.mjs`) kan ikke tørkøres fra main.** Træets `get-next-question` er F8, og gnq-gaten
     afviser F8-klassen (exit 3), før den læser noget. Det er korrekt adfærd.
   - **Det centrale udbytte er, at formaterne nu er observeret.** Hvert råsvar gemmes. Matcher et format ikke testenes
     model, skal gaten fejle LUKKET (IKKE KLAR eller AFVIST), aldrig åbent. Gaten og dens tests rettes, før trin 3b (særskilt
     GO).
   - Også en tørkørsel mod produktionen er en produktionslæsning.
6. **Fail-closed-kontroller** (læser intet fra databasen):
   - samme kommando med `--project-ref` sat til et andet ref skal afvises, før noget læses;
   - en forkert `--expect-candidate` (64 nuller) skal give AFVIST (exit 3);
   - en kørsel, mens den fælles låsfil findes, skal afvises.
7. **Flagstatus.**
   - `supabase secrets list --project-ref tjzbehwfagiwpwodsgwg -o json` viser navne og digest (sha256 af værdien);
   - `LAERLIGVERSE_COURSE_PARKING` og alle `LAERLIGVERSE_*`-elevflag skal være FRAVÆRENDE. Hvis et findes, sammenlignes
     digesten med sha256 af `on`;
   - `LEVEL_ENGINE`'s digest skal svare til `v1` (gældende produktionsværdi).

   Stop ved et uventet `LAERLIGVERSE_*`-secret.
8. **Intet kursusindhold.** `SELECT count(*) FROM public.questions WHERE is_active AND metadata ? 'learning_step'` skal
   være 0. Det er en tabellæsning med eget GO.
9. **Backup-stempel.** Ops-status (Automatik ejer proceduren) viser `database = ok` med et stempel fra samme dag.

**GO:** én read-only produktionsforbindelse til punkt 1–8 og Ops-statuslæsningen til punkt 9.

### Trin 2: M1 `20261120150000` (D-383) → DB1
- **Forudsætninger:** B1–B3; trin 1 uden afvigelser.
- **Afhængigheder:** ingen Edge-ændring. `a7450b0f` kører uændret (matrixen: SIKKER uden kursusindhold).
- **Forventet resultat:** migrationens vagt består; ledgeren viser versionen; PRE-02 viser "efter D-383".
- **Stopkriterier:** vagten afbryder (intet ændret, ingen ny vurdering uden ny GO); en ny fejl i produktionens Edge-logs
  inden for 15 min; production-smoke rød.
- **Verifikation:** gatens tørkørsel klassificerer DB1; production-smoke.
- **Rollback:** **ingen**. M1 rulles aldrig tilbage (D-383); kun fremad.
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

### Trin 3b: `get-next-question` bliver en kendt partner (beslutningspunkt O1)
Edge-gaten afviser at deploye F8's `process-event`, når den kørende `get-next-question` er UKENDT. Produktionens version
er ikke registreret. Ejeren vælger én vej:
- **O1-a: deploy #740's `get-next-question` på DB2** gennem gnq-gaten (`--expect-candidate b0e59067…`). Kandidaten skal
  ligge committet og ren i arbejdskopien, så kørslen sker fra en ren, frakoblet checkout, hvor `get-next-question`'s graf
  er #740's (main `634b7282`). Gaten i den checkout er den version, der fandtes dengang; det accepteres eller afvises
  udtrykkeligt i GO'et.
  - Efterkontrol: version +1, ACTIVE, `verify_jwt` false, kildemanifest `b0e59067…`.
  - Rollback: til den tidligere version, da DB2 er sikker for begge.
  - GO: deploy-GO.
- **O1-b: registrér produktionens kørende manifest** i `tools/edge/edge-candidates.json` efter en read-only gennemgang af
  den downloadede kilde. Det er en PR med review og ejer-GO; intet deployes.

Uden O1 stopper trin 5 med IKKE KLAR. Det er korrekt adfærd, ikke en fejl.

### Trin 4: F8 `20261124160000` (D-384) → DB3
- **Forudsætninger:** trin 3 verificeret; O1 besluttet (og O1-a udført i trin 3b, hvis den er valgt).
- **Afhængigheder:** med en ældre Edge og ingen parkerede rækker er DB3 = DB2 (bevist, scenarie 1 og 2). Elevernes
  tabel-UPDATE erstattes af kolonnerettigheder, som virker uændret.
- **Forventet resultat:** gaten klassificerer DB3 inkl. F8's kolonner, CHECKs, indekser, trigger og RPC-rettigheder.
- **Stopkriterier:** vagten afbryder (D-383's kroppe er ikke præcise); låsetid på `idx_one_open_question`
  (`lock_timeout = 5s`); production-smoke rød.
- **Verifikation:** gaten: DB3; PRE-02 F8-sættet; production-smoke.
- **Rollback:** migrationens filhoved, **kun mens ingen række er parkeret**. Der er ingen, før trin 5, fordi kun F8's
  `get-next-question` med secretten parkerer.
- **GO:** `apply_migration` F8.

### Trin 5: secret `LAERLIGVERSE_COURSE_PARKING=on`, F8's `process-event`, derefter F8's `get-next-question`
Rækkefølgen inden for trinnet er bindende. Den er en del af B9 og håndhæves af gatens parregel:
1. **`process-event` F8** gennem `tools/edge/edge-deploy-gate.mjs deploy --function process-event --expect-candidate
   1f568f67… --execute --record <ny fil>`.
   - Den læser `activation_no` (findes på DB3). Uden parkerede runder er alle rækker 0, så alle svar accepteres som i dag.
   - Efterkontrol: version +1, ACTIVE, kilde = kandidat, og `get-next-question` er uændret.
2. **Secret** `LAERLIGVERSE_COURSE_PARKING=on`. Den er inert, indtil F8's `get-next-question` kører; verificeres med
   digest.
3. **`get-next-question` F8** gennem `edge-deploy-gate.mjs deploy --function get-next-question --expect-candidate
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
  - gaten afviser ældre kandidater på DB3, så det er en bevidst ejerbeslutning efter trin 1, punkt 8, og en tælling af
    `parked_at IS NOT NULL` = 0.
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
- **Deploys fra dashboard eller andre maskiner:** ses kun bagefter af efterkontrollen. Det håndhæves først med TB3 (B6),
  og kun for agenter.
- **Edge-secrets og projektkonfiguration:** de sikres ikke af backup i dag (M7 er ikke installeret). Værdierne noteres som
  digest i trin 1.

## Samlet: hvorfor denne rækkefølge er sikrere end færre trin
- **Migrationerne:** de tre kan ikke slås sammen, fordi hver har sin egen gennemgåede vagt. De kan dog anvendes i ét
  vedligeholdelsesvindue, fordi den gamle Edge er sikker på DB1, DB2 og DB3 uden kursusindhold.
- **Edge før migration er altid usikker:** DB0 giver datatab, og F8-flaget før F8-migrationen giver 500 på alt. Gaterne
  håndhæver den ene vej.
- **Kursusindhold og elevadgang kommer sidst,** så alle tilstande før dem har en tabsfri tilbageførsel.
