# Forslag: rollback-banen (Lærligverset, fase L)

Status: **anvendt i workflow-trin 2** (branch `ci/workflow-step2-rollback-f8`; workflow-filer pushes af ejeren, da kun et
token med `workflow`-scope må ændre dem). Patchen her er den anvendte diff. Ændringer i forhold til det oprindelige forslag:
- jobbet hedder `rollback-matrix (fase L)` (ASCII): `tools/merge/merge-pr.ps1` læser gh's output i konsollens tegnsæt, og i en
  konsol med tegnsæt 850 bliver æøå forvansket, så et check-navn med "æ" aldrig ville matche;
- med F8 på main henter jobbet **tre** commits: også `f51f39e4` (#740-kandidaten), som matrixens F8-rækker bruger;
- jobbet fejler, hvis TAP-totalen viser skip eller todo, hvis antallet af beståede ikke er lig antallet af tests, eller hvis
  færre end 20 tests har kørt; scenarie 4 springes aldrig over, når `ROLLBACK_EDGE_REQUIRED=1`;
- `tools/merge/expected-checks.json` kræver jobbet grønt fra første dag (rulesettet først efter 10 grønne kørsler på main);
- efter Automatiks sikkerhedsgennemgang (2026-12-01): eksplicit `permissions: contents: read` på jobbet og
  `persist-credentials: false` på checkout. Repoet er offentligt, så de tre SHA'er hentes uden token, og intet token ligger
  i `.git/config`, mens `npm ci` og den historiske kode kører.
Matrixen og dens test er almindelige filer og ligger allerede i repositoriet (se
`docs/operations/laerligverse-rollback-matrix.md`).

## Ejerens ene handling
Fra en ren checkout af `main`, efter denne PR er merget:
```
git apply docs/operations/ci-workflow-proposals/rollback-lane.patch
git add .github/workflows/playwright.yml
git commit -m "ci: rollback-matrix-job (Lærligverset, fase L)"
```
Push det som en PR. Patchen rører kun `.github/workflows/playwright.yml` og tilføjer **ét job** efter `unit`. Den
kan anvendes uafhængigt af 5-shard-patchen i `README.md`, som ændrer en anden linje i samme fil. Rækkefølgen er ligegyldig.

## Hvad jobbet gør
**Ét job:** `rollback-matrix (fase L)`, på ubuntu-latest, med samme PostgreSQL 17.6-service som unit-shards.
1. Henter præcis de tre Edge-versioner, matrixen ruller tilbage til, og stopper, hvis en mangler:
   - `a7450b0f`, produktionen i dag;
   - `05a4a34f`, #739 på main;
   - `f51f39e4`, #740-kandidaten (matrixens F8-rækker).
2. Kører `tests/unit/laerligverse-rollback-matrix-migrations-run.test.mjs` med `ROLLBACK_EDGE_REQUIRED=1` og
   `LEVEL_ENGINE_PG_REQUIRED=1`. Ingen celle må springes over; TAP-totalen kontrolleres (`# skipped 0`, `# todo 0`, bestået = tests ≥ 20).

**Tidsforbrug:** lokalt på PGlite tager hele filen cirka 2 minutter. Med `npm ci` cirka 3–4 minutter. Timeout: 15 minutter.

**Hvorfor ikke `fetch-depth: 0`:** det henter hele historikken til ét testformål. Tre navngivne commits med `--depth=1` er
nok, og en commit, der ikke længere findes, fejler synligt.

## Forholdet til unit-shards
Filen kører også i unit-shards. Dér er checkout shallow, så cellerne med de gamle Edge-versioner springes over
**med begrundelse**:
- `old Edge versions are available …` er markeret skip uden `ROLLBACK_EDGE_REQUIRED`;
- dokumenttabellen kontrolleres kun, når alle versioner er til stede.

Unit-shards beviser derfor stadig:
- Edge før database;
- tilbageførselsscriptet;
- flag fra/til;
- nødstop;
- F8-kontrakten med dette træs Edge.

## Hvornår banen skal være påkrævet
- **Ikke straks.** Først efter 10 grønne kørsler på `main`, samme regel som `wf-3`.
- Bagefter tilføjes `rollback-matrix (fase L)` til rulesettets påkrævede checks. Det er en ejerhandling; rulesets
  ændres ikke herfra.

## Ikke med i forslaget (næste trin, når F8 er implementeret)
**En isoleret bane med rigtig PostgREST og `supabase functions serve` pr. version.** Hensigten er den, `wf-3-rollback-lane.md`
beskrev: fem faser mod samme database. Den kræver:
- en ny matrixpost i `isolated-e2e.yml`;
- `TEST_PROFILES.rollback` i `tests/isolated/schema/replay-plan.mjs`;
- en spec.

Den er udskudt med vilje. Stand-in-testen dækker allerede alle kombinationer af de rigtige Edge-versioner og
de rigtige databasetilstande. Det, en PostgREST-bane tilføjer, er HTTP-laget og klienten. Det giver mest mening, når F8's
Edge-version findes og kan tages med som fjerde version.
