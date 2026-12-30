# CI-triage: fejltyper, browserinstallation, timeouts, flaky tests og genkørsler

_Status: værktøjet er IMPLEMENTERET (`tools/ci/run-triage.mjs` + `tests/unit/ci-run-triage.test.mjs`). Analysen er
fra 2026-11-13 og bygger på main `175dbe24`._

Formålet er, at en agent eller et menneske kan se, **hvad en CI-kørsel faktisk beviser**, ud fra konkrete loglinjer
og uden at gætte. Værktøjet kører read-only via `gh`. Det genkører, annullerer og ændrer intet.

```
node tools/ci/run-triage.mjs <run-id>
```

Kommandoen skriver et dansk resumé med:
- PR/branch og HEAD;
- én række pr. job med resultat, fejltype, den loglinje fejltypen bygger på, mulig handling og om
  handlingen kræver ejerens GO;
- fakta fra loggene: image, cache-hit/miss, installationsvej, antal hentninger fra Ubuntu-spejle, hvilke
  browsere der startede, K1-kolonner og testtal;
- en dækningssektion.

## 1. GitHub-status, diagnose og evidensniveau

Rapporten holder tre ting adskilt:

| Kolonne | Hvem siger det | Eksempel |
|---|---|---|
| **GitHub-status** | GitHub (jobbets `conclusion`) | `success`, `failure`, `cancelled`, `skipped` |
| **Diagnose** | værktøjet, ud fra loggen | `INFRA-ARTIFACT` |
| **Evidens** | værktøjet, om sin egen diagnose | se nedenfor |

| Evidensniveau | Hvornår |
|---|---|
| `VERIFICERET` | diagnosen bygger på en genkendt loglinje i en **fuldstændig** log, dvs. en log der slutter med GitHubs "Cleaning up orphan processes" |
| `SANDSYNLIGT` | diagnosen er **udledt**: `CANCELLED-SUPERSEDED` bygger på tidsmæssigt sammenfald, og `INFRA-INSTALL` ved trin-timeout bygger på trinnavnet. Det gælder også, når en genkendt linje står i en log, der ser **ufuldstændig** ud |
| `UKENDT` | ingen log, eller ingen genkendt linje |

**Manglende log:** en grøn status uden tilgængelig log får `UKENDT` og noten "log ikke tilgængelig: kun GitHubs
jobstatus — installation, browsere og testtal er ikke kontrolleret". En grøn kørsel præsenteres aldrig som fuldt
verificeret, hvis loggen ikke er læst.

**Logdata i rapporten:**
- Evidenslinjer afkortes til 200 tegn.
- Værktøjet maskerer alt, der ligner en hemmelighed: GitHub-tokens, `sb_secret_`/`sb_publishable_`, JWT'er (fx
  legacy-nøgler), `sk-…`, værdien efter `Bearer`/`apikey`/`password`/`secret`/`token` og brugernavn/kodeord i URL'er.
  GitHub maskerer selv kendte secrets som `***`, men værktøjet stoler ikke på, at alt er kendt.
- Der kopieres aldrig mere end den ene linje, diagnosen bygger på, og første fejllinje for hver flaky test.

## 2. Fejltyper

Hver type sættes kun på en genkendt linje fra projektets egne workflows. Alt andet er `UKENDT`.

| Type | Genkendes på | Betydning |
|---|---|---|
| `OK` / `OK-MED-FLAKY` | grønt job; flaky-linjen navngiver testen | bestået; flaky er en overvågningskandidat, ikke en fejl. Flaky tests vises i en egen tabel (test, fejl ved første forsøg, bestod ved genforsøg), **også når jobbet endte rødt** |
| `SPRUNGET-OVER` | jobbets konklusion `skipped` | **ikke bestået**; kontrollér at springet er tilsigtet |
| `CANCELLED-SUPERSEDED` | annulleret, og en nyere kørsel af samme workflow på samme branch startede før stoppet | den nyere kørsel gælder; main-supersede (#428) gør det bevidst. Altid `SANDSYNLIGT`: sammenfald, ikke bevis |
| `CANCELLED-TIMEOUT` | "exceeded the maximum execution time" / "has timed out after" | læs hvilket trin der stoppede |
| `CANCELLED-UKENDT` | annulleret uden nyere kørsel | manuel annullering, kø eller lås; find ud af hvem |
| `INFRA-RUNNER` | "Playwright does not support … on …" | runneren understøttes ikke (ubuntu-26.04, 2026-11-12) |
| `INFRA-INSTALL` | workflowets `INFRA-INSTALL`-tekster, eller trin-timeout i "Install Playwright …" | Ubuntu-spejl, DNS eller net; ingen test kørte |
| `INFRA-BROWSER` | `browser-launch-check: <browser> cannot launch` uden installationsfejl | browseren kan ikke starte; ingen test kørte |
| `INFRA-ARTIFACT` | "Failed to CreateArtifact" i et upload-trin | GitHubs artefakttjeneste. **Testene er afgjort i loggen ovenfor** og kan læses der |
| `TEST-FAILURE` | Playwright `unexpected > 0` / "N failed", eller `ℹ fail N` fra node --test | en test fejlede |
| `UDSKUDT-DRAFT` | en isoleret bane, hvis fejlede trin er præcis "Draft PR — full isolated E2E deferred until the first push after ready for review (fails closed, never green)", OG hvis log har fejllinjen "Denne PR er en draft. Den fulde isolerede suite kører ved første push, efter PR'en er markeret klar til review …" | **ingen testfejl**: Actions-optimering trin 1 (ejer-GO 2026-12-25). En draft-PR's baner fejler bevidst i stedet for at blive sprunget over, for et sprunget job tæller som bestået i rulesettet. Markér PR'en klar til review, og push en ny commit (fx main merget ind) for den fulde kørsel. Markeringen alene starter ingen kørsel, for en ekstra kørsel på samme head ville give to checks med samme navn, som merge-pr.ps1 afviser. En genkørsel af draft-kørslen bliver rød igen. `VERIFICERET` kun med begge kendetegn i en fuldstændig log. Samlejobbet `isolated-e2e (alle baner)` får `UDSKUDT-DRAFT` som `SANDSYNLIGT`, kun når hver fejlet bane i kørslen er en verificeret draft-bane |
| `UKENDT` | intet af ovenstående | læs loggen; navnet på det fejlede trin står i rapporten |

**Bevidste grænser:**
- **Ingen automatisk produktregression.** Værktøjet sætter aldrig typen `PRODUCT-REGRESSION`. Om en
  `TEST-FAILURE` er en produktregression eller en testfejl, kræver en læsning af den fejlede test, og den
  vurdering foretager en agent eller et menneske.
- **Ingen klassifikation på script-echo.** GitHub skriver hvert trins script ud i loggen, før trinnet kører. De
  linjer indeholder `INFRA-INSTALL` i hver eneste kørsel og ignoreres derfor (ESC[36;1m). Kørsel 43089224884 viser
  hvorfor: en simpel tekstsøgning kaldte dens upload-fejl en installationsfejl.

## 3. Hvad en grøn kørsel ikke beviser

Dækningssektionen i rapporten viser bl.a.:
- **Fallback trods cache-hit:** "cache-hit, men systempakkerne kom fra spejlene". Cache-vejen fejlede i den kørsel,
  også selvom jobbet er grønt. En grøn fallback må aldrig fremstilles som en vellykket offline-installation.
- **Spring over:** jobs der blev sprunget over, fx `test` i playwright.yml på en PR.
- **Manglende testopsummering:** et grønt isolated-e2e-job uden Playwright-opsummering, så dækningen ikke er dokumenteret.
- **Færre end tre browsere:** hvis ikke alle tre browsere startede.

Kontrollér altid testtallene mod baseline. På main pr. 2026-11-12 er standardbanen 146/112 (smoke) og
1277/377 (suite). K1-banen er 145/113, hvor den ene ekstra skip er "D-341 WITHOUT K1", som er tilsigtet.

## 4. Browserinstallationen (spor B)

**Baseline, VERIFICERET:** main `361a783c`, kørsel 43190527778, og senere kørsler:
- cache-hit på `pw-browsers-apt-ubuntu24-20261101.360.1-playwright-1.59.1`;
- apt: "0 upgraded, 181 newly installed";
- 0 hentninger fra Ubuntu-spejle;
- chromium, firefox og webkit startede.

**Cache-miss (B2):**

| Spørgsmål | Svar | Status |
|---|---|---|
| Hvornår er der et miss? | Nøglen indeholder `ImageOS`, `ImageVersion` og Playwright-versionen, så det sker ved hvert nyt runner-image og hver Playwright-opgradering. Restore har ingen `restore-keys`, så et hit er altid eksakt. | VERIFICERET |
| Hvad sker der ved et miss? | Fallback via `npx playwright install --with-deps`, begrænset til 10 min. Derefter browser-opstartstjek. | VERIFICERET (kode) |
| Hvem skriver cachen? | Kun en push til main ved et miss. PR-kørsler kan ikke skrive mains cache. | VERIFICERET (kode) |
| Konkurrerer jobs om cachen? | Ja, på main ved et miss: standardbanen og K1-banen gemmer begge samme nøgle. Den anden får sandsynligvis "unable to reserve cache" som advarsel, ikke som fejl. Accepteret; ikke ændret. | SANDSYNLIGT |
| Er fallback set virke på en runner? | Ja, i kørsel 43089224884 (2026-11-11): cache-vejen fejlede, og fallback hentede 25 pakker og bestod. Fallback under et rigtigt DNS- eller spejludfald er ikke set. | VERIFICERET / IKKE TESTET |
| Hvordan vises en fallback? | `::warning title=INFRA-CACHE` plus notice "system packages from the mirrors". | VERIFICERET |

**Tidsbudget (B3).** Trinnet har `timeout-minutes: 15`.

| Del | Grænse |
|---|---|
| apt via net (kun fallback) | `Acquire::http(s)::Timeout "30"` pr. forbindelse, `Acquire::Retries "3"` |
| apt offline (cache-vej) | ingen egen grænse; ingen netværk, typisk under 30 s |
| `npx playwright install` (cache-vej) | `timeout --kill-after=30s 3m` |
| browser-opstartstjek | 60 s pr. browser, i alt højst cirka 3 min |
| `npx playwright install --with-deps` (fallback) | `timeout --kill-after=30s 10m` |
| hele trinnet | 15 min |

- **Hver vej holder budgettet for sig:**
  - cache-vejen bruger højst cirka 7 min;
  - fallback alene bruger højst cirka 13,5 min.
- **Værste kombination overskrider budgettet:** fejler cache-vejen sent (opstartstjekket hænger) og hænger
  fallback derefter, er summen cirka 21 min. Trinnet stopper så ved 15 min som en generisk trin-timeout uden
  `INFRA-INSTALL`-linje.
- **Håndtering:** `run-triage` klassificerer netop det tilfælde som `INFRA-INSTALL` med trinnavnet, så diagnosen
  ikke går tabt. Tiderne er ikke ændret, fordi en kortere fallback ville dræbe en langsom, men sund kold
  installation, og så bliver cachen ikke gemt.
- **`timeout` og sudo:** GNU `timeout` signalerer hele sin procesgruppe, og `sudo` videresender SIGTERM til apt.
  Det er SANDSYNLIGT, at apt bliver stoppet, men det er ikke afprøvet på en runner. Når fallback rammer sin
  grænse, fejler trinnet under alle omstændigheder med `INFRA-INSTALL`.

## 5. Flaky tests (D3)

Projektet har intet register over flaky tests. Playwright-rapporten navngiver dem, og `run-triage` løfter dem op i
resuméet.

**`[webkit] mobile-ux-validation.spec.ts:327`** ("Level-up overlay"):
- **Fejlen:** første forsøg fejlede i `page.goto` med "WebKit encountered an internal error", og genforsøget bestod
  (#652, kørsel 43202146585).
- **Historik:** se tallene nedenfor.
- **Status:** kandidat til overvågning, ikke en erklæret flaky test.
- **Politik:**
  - en test slettes aldrig og springes aldrig over for at gøre CI grøn;
  - retries hæves ikke for at skjule den;
  - først ved en dokumenteret fejlrate over flere uafhængige kørsler oprettes en issue, og årsagen undersøges
    (browser, timing, applikation).

**Historik:** 55 Isolated E2E-kørsler fra 2026-11-10 05:23Z til 2026-11-12 16:15Z. 44 jobs havde en
testopsummering. Scanningen dækkede ikke de planlagte 80 kørsler, fordi den blev stoppet på grund af manglende
hukommelse.

| Mål | Resultat |
|---|---|
| Jobs med mindst én flaky test | 14 af 44 (cirka 32 %), **alle i WebKit** |
| `mobile-ux-validation.spec.ts:327` | 3 af 44 (cirka 7 %) på tre forskellige branches (#652, english-5000-batch3, d371) |
| Andre WebKit-tests | `mobile-ux-validation:277` ×2. Én gang hver: `:73`, `:300`, `:353`, `:376`, `stav-til:199/228/245`, `placement-e2e:150/165`, `landing:306` |
| Unexpected (rigtige fejl) | 0 i de 44 jobs |

Det er 15 forekomster fordelt på 12 tests i 4 spec-filer: `mobile-ux-validation` ×8, `stav-til` ×3,
`placement-e2e` ×2 og `landing` ×1.

**Fejl ved første forsøg:**

| Fejl | Forekomster |
|---|---|
| `page.goto: WebKit encountered an internal error` | 6 |
| `page.goto: Test ended.` | 3 |
| `page.goto`: timeout / afbrudt navigation | 1 + 1 |
| `toHaveAttribute` (alle i `stav-til`) | 3 |
| `waitForSelector`-timeout | 1 |

**Uden for stikprøven (2026-11-13):**
- `[webkit] mobile-ux-validation:250` (internal error) på #700.
- `[firefox] landing.spec.ts:989` (`page.waitForURL`-timeout) på #699.

**Vurdering (SANDSYNLIGT):**
- **Navigationsfejl:** 11 af 15 forekomster er fejl i navigationslaget, inde i WebKit og før applikationens logik.
  Det peger på WebKit-runtimen eller -miljøet i CI, ikke på én dårlig test. `:327` er derfor ikke en "permanent flaky
  test", men den hyppigste repræsentant for mønstret.
- **Stav til:** de 3 `toHaveAttribute`-fejl i `stav-til` er et særskilt mønster, som kan være et reelt
  timing-problem, og bør undersøges for sig.
- **Ikke kun WebKit:** Firefox-forekomsten viser, at mønstret ikke er udelukkende WebKit.

**Næste skridt:** én issue for WebKit-mønstret, der tæller fejltypen pr. kørsel med `run-triage`. Ingen test springes
over, og ingen retries hæves.

### Overvågningskandidater 2026-11-25/26 (ikke løst; en bestået genkørsel er ikke en fundet årsag)

**`tests/unit/english-activation-migrations-run.test.mjs`** (unit, PGlite):
- **Observeret:** #746 på `836b2536`, Playwright Tests run 45689203165 forsøg 1, `unit (shard 4/4)`. To delscenarier
  forventede en afvisning, men migrationen blev accepteret: "2b must refuse" (linje 230) og "2a must refuse" (linje
  255). Det var 6,7 s, og de øvrige 4 tests bestod.
- **Genkørsel:** ét ejer-godkendt forsøg 2 af de fejlede jobs var grønt.
- **Lokalt:** 6/6 på præcis `836b2536` og på main `93ac063b`. Grøn i #742's og main's CI samme dag.
- **Mulig årsag (UBEKRÆFTET):** testen deler én PGlite-instans mellem scenarier og stoler på BEGIN/ROLLBACK og
  SAVEPOINT. Symptomet ligner en ændring, der ikke blev rullet tilbage før næste scenarie, fx et tidligere scenarie,
  der efterlod 2a aktiv. Testen bruger ingen af #746's filer.
- **Bevaret log:** første fejllinje ovenfor; den fulde shard-log er gemt lokalt hos agenten.

**`[firefox] tests/isolated/laerligverse-host.isolated.spec.mjs:196`** ("the host page is keyboard-operable …"),
K1-testprofil:
- **Observeret:** main `31260d39` (#757, kun dokumentation), Isolated E2E run 45765533364 forsøg 1, job 139725664879.
  Efter login med tastaturet (`keyboard.type` + Enter) forblev `body` på `data-state="login"`, og
  `toHaveAttribute("data-session", "active")` fejlede efter 5 s (linje 210). 139 andre tests bestod.
- **Kontekst:** `31260d39` adskiller sig kun fra den grønne `4a70e3f9` med avatar-dokumentation. Samme test bestod på
  `4a70e3f9` og i #744's CI.
- **Mulig årsag (UBEKRÆFTET):** login-flowet med tastatur i Firefox. Der er samme `toHaveAttribute`-mønster
  som de kendte `stav-til`-tilfælde ovenfor, men ingen påvist sammenhæng.
- **Genkørsel:** ét ejer-godkendt forsøg 2 af præcis dette job var grønt (run 45765533364, 2026-11-26 ~07:10Z). Årsagen er ikke fundet.
- **Politik som ovenfor:** ingen hævet timeout, ingen svækket assertion og ingen sprunget test uden dokumenteret
  grundlag.

## 6. Genkørsler (D4)

Automatisk genkørsel er **ikke** indført. Det kræver ejerens særskilte GO. Den anbefalede politik, hvis det
indføres:

| Situation | Genkørsel |
|---|---|
| `CANCELLED-SUPERSEDED` | aldrig, den nyere kørsel gælder |
| `INFRA-ARTIFACT` med testene afgjort grønt i loggen | ikke nødvendig for vurderingen; genkør kun hvis rapport-artefakten skal bruges |
| `INFRA-INSTALL` / `INFRA-RUNNER` / `INFRA-BROWSER` med en genkendt linje | højst én automatisk genkørsel og kun efter en ventetid (spejl- og DNS-udfald varede over 1 time 2026-11-11); `INFRA-RUNNER` kræver en kodeændring, ikke en genkørsel |
| `TEST-FAILURE` | aldrig automatisk: deterministisk fejl eller produktregression skal læses |
| `OK-MED-FLAKY` | ingen, kørslen er grøn |
| `UKENDT` / manglende dokumentation | aldrig automatisk: der mangler en diagnose |

Hver genkørsel tager e2e-låsen (cirka 40–60 min). Derfor er "højst én" et hårdt loft. Hvert mønster skal også
tælles, før automatik overhovedet overvejes.
