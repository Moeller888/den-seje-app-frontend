# Manuel SHA-låst merge (ejerprocedure)

Værktøj: `tools/merge/merge-pr.ps1` med den gennemgåede checkliste `tools/merge/expected-checks.json`.
Test: `tests/unit/merge-pr-preflight.test.mjs` (kører det rigtige script i Windows PowerShell 5.1 og/eller
PowerShell 7 mod en simuleret gh-klient, `tests/unit/fixtures/merge-pr/fake-gh.ps1`, uden forbindelse til GitHub).

Værktøjet køres med `-Merge` enten **manuelt af ejeren** eller, fra 2026-12-04, **af hovedagenten efter ejerens
personlige godkendelse i Claude Codes dialog** (merge-ask, se næste afsnit). Alle andre veje til en merge er afvist
for agenter: direkte `gh pr merge`, `gh api …/merge`, push til main og kørsel fra en underagent.

## Merge-ask: agentens merge efter ejerens godkendelse (fra 2026-12-04)

LÆRLIG-GUARD v2.1 (lokal PreToolUse-hook, installeret af ejeren 2026-12-03, runtime-verificeret 2026-12-04) sender
præcis én kommandoform til ejerens Ja/Nej-dialog, også i auto mode:

```
powershell -NoProfile -ExecutionPolicy Bypass -File C:/lw/tools-main/tools/merge/merge-pr.ps1 -PrNumber <nr> -ExpectedHead <fuld head-SHA> -ExpectedMain <fuld main-SHA> [-ExpectedHeadBranch <navn>] -Merge
```

Guarden afviser formen, hvis:
- den afviger i flag, rækkefølge, sti eller parametre, herunder testparametre, forkortelser af `-Merge`, variabler,
  splatting og indpakning;
- kaldet kommer fra en underagent;
- `origin/main` i `C:/lw/tools-main` ikke er præcis `ExpectedMain`;
- `merge-pr.ps1`, `expected-checks.json` eller `claim.mjs` i `C:/lw/tools-main` afviger fra `origin/main`;
- en permanent Allow-regel i en settings-fil dækker merge.

Guarden husker ingen godkendelser. Hvert kald giver en ny dialog.

**Procedure (hovedagenten):**
1. Ejeren giver særskilt GO til den konkrete merge (PR-nummer). En godkendelse fra en anden session eller agent
   tæller ikke.
2. Agenten verificerer integrationen. PR'en skal være opdateret med den aktuelle main og have fuld CI på den
   opdaterede head. En utestet kombination af branch og main merges ikke.
3. Agenten kører `git -C C:/lw/tools-main fetch origin` og reserverer `merge-window/main` for PR'en med
   `node C:/lw/tools-main/tools/agents/claim.mjs`.
4. Agenten kører dry-run'en (samme kommando uden `-Merge`) og viser resultatet i chatten. Agenten kontrollerer også
   læsende, at hvert check kommer fra den forventede app (`github-actions`, Workers Builds fra
   `cloudflare-workers-and-pages`). Agenten kontrollerer desuden hashen på de tre værktøjsfiler.
5. Agenten skriver vinduets udløbstidspunkt (UTC) og "Esc = No" og sender derefter `-Merge`-kommandoen. Ejeren
   godkender i dialogen. Er vinduet udløbet, eller står dialogen længe, afviser ejeren.
6. Værktøjet kører hele preflighten **efter** godkendelsen (trin 0–5) og stopper ved første afvigelse.
7. Agenten efterkontrollerer: exit 0, to forældre, branchen bevaret, værktøjsfilernes hash uændret og CI på main.
   Derefter frigives vinduet.

### Kendte restrisici (merge-ask er ikke en permanent sikkerhedsgrænse)

- **Filintegritet efter godkendelsen.** Guarden kontrollerer værktøjsfilerne, før dialogen vises. Intet kontrollerer
  dem igen mellem "Yes" og udførelsen. `C:\lw` giver alle godkendte brugere skriveadgang, så en anden proces kan
  ændre værktøjet, mens dialogen er åben. Afbødning: hurtig godkendelse og hash-kontrol før og efter (trin 4 og 7).
  Det opdager en ændring, men forhindrer den ikke.
- **Main låses ikke atomisk.** Kun head låses (`--match-head-commit`). Rulesættet kræver ikke en opdateret branch. Se
  "Begrænsninger".
- **Check-identitet.** Værktøjet sammenholder checks på navn, ikke på app eller workflow. En app med `checks:write`
  eller en ændret workflow på PR-branchen kan i princippet levere et grønt check med samme navn. Afbødning: læsende
  kontrol af app-afsender (trin 4) og review af `.github/`-ændringer.
- **Eksisterende GitHub-apps og alternative adgangsveje.** Claude-, Codex- og Cloudflare-apps har skriveadgang til
  alle repositories. Der er intet PR- eller review-krav på main. Det lokale gh-login er repo-admin. Ejerens webflade
  kan merge direkte. Ingen af disse veje går gennem merge-ask.
- **Guarden er et tekstfilter** på Claudes egne værktøjskald. Scripts i filer, andre agenter og processer uden for
  Claude Code ses ikke.
- **Merge-ask er en overgang.** Den permanente grænse er:
  - identitetsadskillelsen med GitHub App-identiteter;
  - rulesets R1–R3 (review, checks bundet til app, beskyttelse);
  - den beskyttede merge-controller med egen konto, nødstop og revisionslog;
  - Windows-isolationen (trin 7).

**Overgang ved ændring af værktøjsfilerne.** Når en PR, der ændrer `merge-pr.ps1`, `expected-checks.json` eller
`claim.mjs`, er merget, afviser guarden merge-ask, indtil `C:/lw/tools-main` er opdateret til den nye main. Det er
tilsigtet.

## Brug

Fra en klon af repositoriet, i Windows PowerShell 5.1 eller PowerShell 7:

```
# 1. Dry-run (read-only: kun gh pr view og gh api GET; viser det præcise merge-kald)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\merge\merge-pr.ps1 -PrNumber 741 -ExpectedHead <fuld head-SHA> -ExpectedMain <fuld main-SHA>

# 2. Merge (samme argumenter + -Merge)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\merge\merge-pr.ps1 -PrNumber 741 -ExpectedHead <fuld head-SHA> -ExpectedMain <fuld main-SHA> -Merge
```

Valgfrit: `-ExpectedHeadBranch <navn>` (låser også branchnavnet) og `-ExpectedChecksFile <sti>` (en anden
gennemgået liste). `-ExecutionPolicy Bypass` gælder kun den ene proces og ændrer ingen indstilling.

## Driftserfaring

- **2026-11-24/25, #741:** første faktiske brug. Ejeren kørte først dry-run og derefter `-Merge` fra worktree'en for
  denne PR (før #749 var merget). Alle kontroller og efterkontroller bestod: merge-commit `764ea38c`, forældre
  `06f25cf2` (main) + `a732b739` (head), branchen bevaret. Værktøjet er dermed afprøvet i ejerens PowerShell-miljø,
  men ligger først på main, når #749 er merget.
- Værktøjet sender formen med mellemrum, `--match-head-commit <sha>`, som gh behandler som lighedstegnsformen.
  Lærlig-guarden afviser den form for agenters kommandoer (`agent-coordination.md`). Værktøjet køres af ejeren uden
  for agentsessionen, og #741 blev merget med netop den form. Med merge-ask (2026-12-04) kalder agenten ikke
  `gh pr merge` selv. Guarden ser kun `merge-pr.ps1`-kommandoen, og værktøjet sender merge-kaldet internt.

## Hvad der kontrolleres

Alle kontroller køres og rapporteres med **forventet** og **observeret** værdi (`AFVIG …: forventet '…',
observeret '…'`). Én afvigelse betyder, at intet merges.

| Trin | Kontrol |
|---|---|
| Argumenter | PR-nummer er et positivt heltal (cifre, intet fortegn, ingen decimaler eller mellemrum); begge SHA'er er fulde 40 tegn små hex. Ellers exit 2 før ét eneste GitHub-kald. Mangler `node` eller `tools/agents/claim.mjs`, er det også exit 2: vindueskontrollen kan ikke springes over. |
| 0. Mergevindue | `node tools/agents/claim.mjs window-check --branch merge-window/main --pr <nummer>` skal svare 0: et reserveret, ikke-udløbet vindue for netop denne PR (se "Mergevinduets tidsgrænse"). |
| 1. PR | nummer (GitHubs svar skal være præcis det angivne), `OPEN`, ikke draft, head-SHA, base `main`, ikke fra et andet repository, `MERGEABLE`, `CLEAN`, review `''` eller `APPROVED`. |
| 2. main | main-SHA er den forventede. |
| 3. CI | præcis de navngivne checks på head: ingen manglende, ingen ekstra, ingen dubletter, alle `completed` med forventet conclusion; GitHubs `total_count` skal svare til det modtagne (ingen ekstra side). |
| 4. Repository | `allow_merge_commit = true`, `delete_branch_on_merge = false`. |
| 5. main og vindue igen | main læses igen, og mergevinduet kontrolleres igen, umiddelbart før merge-kaldet (et vindue kan udløbe under preflight). Dry-run kører samme trin. |
| 6. Merge | `gh pr merge <nummer> --repo <repo> --merge --match-head-commit <head>`: argumenterne er et array af strenge; PR-nummeret er den validerede cifferstreng. Ingen `--auto`, ingen `--delete-branch`. |
| 7. Efterkontrol | PR `MERGED`; merge-committet har præcis to forældre: main og head; head-branchen peger stadig på head. |

Exitkoder: `0` dry-run bestod eller merge gennemført og verificeret · `1` afvigelse før merge (intet merget) ·
`2` ugyldige argumenter eller manglende værktøj (intet kaldt) · `3` merge-kaldet fejlede · `4` merge sket, men
efterkontrollen afveg.

Testen beviser selve merge-kaldets argumenter: den simulerede klient logger argv for hvert kald, og testen kræver
præcis `pr merge 741 --repo … --merge --match-head-commit <head>` som det sidste kald efter den anden main-læsning.
En negativ kontrol muterer scriptet til at sende PR-objektet (fejlen fra merge-blokken til #740, hvor `$Pr = 740`
blev overskrevet af `$pr = ConvertFrom-Json …`, fordi PowerShell ikke skelner store og små bogstaver i
variabelnavne) og viser, at argv-kontrollen fanger det. Negative kontroller dækker forkert head, ændret main (ved
preflight og mellem preflight og merge), manglende, fejlende, ventende, dublerede og uventede checks, forkert
PR-nummer fra GitHub og fejlformede argumenter, fejlende GitHub-kald, PR-tilstand, review og
repository-indstillinger, et fejlende merge-kald og afvigende merge-forældre eller slettet branch. Vindueskontrollen
simuleres med `tests/unit/fixtures/merge-pr/fake-window.ps1`: et manglende, udløbet, ugyldigt eller andet PR's vindue
og et vindue, der udløber mellem preflight og merge-kaldet, stopper alle uden merge-kald.

## Mergevinduets tidsgrænse

Mergevinduet er låsen `merge-window/main` i `tools/agents/claim.mjs`: kun den session, der har det, forbereder en
merge til main, og ejeren merger kun den PR, vinduet er reserveret til. Indført 2026-11-30, efter at en reservation
stod i 84 timer uden merge.

- **Eksplicit tidsrum.** `claim --branch merge-window/main --pr <nummer> --task … --purpose …` skriver
  `windowOpenedAt` (= oprettelsen) og `windowExpiresAt` i låsen. Standard og maksimum er 120 minutter;
  `--window-minutes 1-120` vælger kortere. `--pr` er påkrævet.
- **Ingen forlængelse.** Hverken `heartbeat` eller en fornyet `claim` fra samme session flytter de to tidspunkter.
  Et udløbet vindue fornyes ikke: det frigives (`release`) og reserveres på ny, så åbningen altid er et nyt,
  eksplicit tidspunkt. Vinduet kan heller ikke flyttes til en anden PR uden frigivelse: PR-nummeret står også i
  `windowPr`, som kun skrives ved oprettelsen. Ændres `pr` bagefter (fx af en ældre version af værktøjet), er
  vinduet ugyldigt for alle PR'er.
- **Udløbet er ingen autorisation.** `window-check` (exit 0 gyldigt · 3 intet vindue · 12 udløbet · 13 ugyldigt
  eller anden PR · 6/9 ødelagt eller modstridende lås) fejler lukket: en lås uden tidspunkter eller `windowPr` (fra
  før denne ændring), et tidsrum over 120 minutter, et udløb før åbningen eller en åbning i fremtiden er ugyldige.
  Mergeværktøjet kræver exit 0 i trin 0 og trin 5. `window-check` skriver intet og kræver ingen session. (10 og 11
  er migrationskontrollens koder i `push-check`, #753; 14 = låsen er udskiftet med en nyere reservation; 15 =
  låseoperationen er optaget.)
- **Systemuret: udløbet måles monotont.** Ved reservationen gemmes også maskinens oppetid (`os.uptime()`, på
  Windows den samme tæller for alle processer, upåvirket af at uret stilles) i `windowUptimeAtOpen`. Vinduet er
  udløbet, når der er gået `windowExpiresAt − windowOpenedAt` (højst 120 min) **oppetid** siden åbningen — uanset
  hvad vægur viser. Afviger vægurets forløbne tid fra oppetidens med mere end 2 minutter, er uret stillet (frem eller
  tilbage) → vinduet er ugyldigt. Er oppetiden mindre end ved åbningen, er maskinen genstartet → ugyldigt.
  Mangler eller er tidsdata ugyldige (i låsen eller ved aflæsningen), er vinduet ugyldigt; en reservation uden
  læsbar oppetid afvises. En genstart af Claude Code-sessionen påvirker intet (tælleren er maskinens).
  **Faktisk garanti:** et vindue accepteres i højst 120 minutters oppetid. Begrænsning: oppetidstælleren tæller
  efter Windows' definition. Om dvale/slumre tælles med, afhænger af tælleren; tælles det ikke, afviger vægur og
  oppetid efter en dvale på over 2 minutter, og vinduet bliver ugyldigt (fejler lukket) — det kan aldrig blive
  længere. Den, der kan ændre kernetælleren eller låsefilen, kan omgå kontrollen (se "Grænse").
- **Ingen overtagelse.** Et udløbet vindue er fortsat en lås: en anden session kan hverken reservere eller frigive
  det. Ejersessionen frigiver det ved sin næste aktivitet; ellers frigiver Christopher det efter afklaring.
  `whois` og `list` viser `VINDUE UDLØBET …`. Reservationen er atomisk (`link`): af flere samtidige forsøg vinder
  præcis ét.
- **Én fælles serialisering af alle skrivende låseoperationer** (alle branches, ikke kun mergevinduer). `claim`,
  `heartbeat`, `release`, `verify` og `after-push` tager først mutex-filen `<lås>.json.mutex`, som oprettes
  eksklusivt (O_EXCL, atomisk på tværs af processer). Inden for den er "læs, kontrollér, skriv eller slet" ét skridt:
  release sletter direkte uden midlertidig omdøbning, så låsestien aldrig fremstår ledig, mens en lås findes; en
  release kan ikke slette en reservation, der er oprettet imens; et heartbeat eller en opdatering ud fra en ældre
  læsning skriver intet, hvis låsen siden er udskiftet (samme session, ny `createdAt` → exit 14). `release
  --expect-created <tid>` (funktionen `release(…, { expectCreatedAt })`) sletter kun netop den reservation.
  Netværkskald (`ls-remote`) ligger uden for mutexen. Er mutexen optaget i mere end 3 sekunder, stopper operationen
  med exit 15 og ændrer intet. En mutex efterladt af et nedbrud overtages **aldrig** automatisk: alle skrivninger på
  branchen stopper (fejler lukket), fejlteksten viser holderen, og filen fjernes manuelt efter afklaring. Læsere
  (`check`, `whois`, `list`, `window-check`) tager ingen mutex; skrivningerne er atomiske (link/rename, med kort
  genforsøg ved Windows' midlertidige delingsfejl).
- **Testparametre kun i testtilstand, og aldrig blandet.** `-GhCommand`, `-WindowCommand` og `-WindowScript` findes
  til de simulerede klienter i testene. En afvigende værdi kræver `LAERLIG_MERGE_PR_TEST_MODE=simulerede-klienter`,
  og BÅDE gh og vindueskontrollen skal da være simulerede klienter (filer med markøren `LAERLIG-SIMULERET-KLIENT`) —
  en rigtig gh kan ikke kombineres med en simuleret vindueskontrol. I testtilstand fjernes gh's login for processen
  (`GH_CONFIG_DIR` peger på en mappe, der ikke findes; `GH_TOKEN`/`GITHUB_TOKEN` fjernes), så selv en rigtig gh ikke
  kan nå GitHub. Er testvariablen sat uden simulerede klienter, stopper værktøjet: en rigtig merge køres aldrig i
  testtilstand. Alle afvisninger sker med exit 2 før ét eneste kald. Den normale kommando angiver ingen af dem.
- **Grænse.** Låsene er frivillig koordinering på én maskine, ikke adgangskontrol (se `agent-coordination.md`):
  den, der kan skrive låsefilen eller sætte miljøvariablen, kan også omgå kontrollen. Den forhindrer en glemt,
  forældet eller fejlagtigt flyttet reservation i at blive brugt som autorisation, ikke en bevidst omgåelse.

### Overgang for sessioner med en ældre claim.mjs

Hver session kører `tools/agents/claim.mjs` fra sin egen checkout, så ældre versioner er i brug, til de har
hentet main. Overgangen fejler lukket:

1. **Før merge** gælder intet nyt: mergeværktøjet i den checkout, ejeren merger fra, er det gamle.
2. **Efter merge** opdaterer ejeren den checkout, mergeværktøjet køres fra (i dag `C:\lw\f12d`, frakoblet HEAD), til
   den nye main. Først da kontrolleres vinduet; mergeværktøj og `claim.mjs` tages altid fra samme checkout.
3. **Eksisterende reservation:** en lås fra før ændringen har hverken tidspunkter eller `windowPr` →
   `window-check` 13. Ejersessionen frigiver den og reserverer på ny med den nye version.
4. **En ældre version, der reserverer**, skriver en lås uden tidsfelter → afvist af mergeværktøjet (13); intet merges
   på den. En ældre version, der sender heartbeat, bevarer tidsfelterne uændret (den kopierer hele låsen). En ældre
   version, der ændrer `pr`, gør vinduet ugyldigt (`windowPr`). En lås uden `windowUptimeAtOpen` (fra en version før
   den monotone kontrol) er ugyldig (13). En ældre version kender ikke mutexen: dens `release` sletter uden
   serialisering, og dens heartbeat kan i et kort tidsrum skrive en ældre læsning tilbage. Den næste skrivning fra
   den nye version opdager en udskiftet lås (14) og skriver intet, men den ældre versions egen skrivning kan ikke
   forhindres — den risiko består, til sessionen bruger den nye version.
5. **Anbefaling til sessionerne:** reservér, kontrollér og frigiv mergevinduet med
   `node <mergeværktøjets checkout>/tools/agents/claim.mjs …`, ikke med en ældre kopi i en arbejds-worktree.

### Fælles værktøjsgrundlag og versionsstempel

Siden #763 (main `cd596e37`) er `C:\lw\tools-main` det fælles, verificerede værktøjsgrundlag: en frakoblet worktree
på en navngiven main-commit. Alle sessioner kører `node C:/lw/tools-main/tools/agents/claim.mjs …` og
`C:/lw/tools-main/tools/merge/merge-pr.ps1`. Grundlaget flyttes kun til en ny main-commit efter en merge af lås- eller
mergeværktøjet, og først når den nye commit er verificeret; den nye sha256 for begge filer meddeles alle sessioner,
som bekræfter med deres egen beregning.

En hashbekræftelse viser ikke, at en session også fremover skriver med den fælles version. Derfor stempler
`claim.mjs` hver skrivning (`claim`, `heartbeat`, `verify`, `after-push`) med `writer: {sha256, path, at}`, hvor `at`
er lås-skrivningens `lastActivity`. `whois` og `list` viser for hver lås:

- `skrevet af denne claim.mjs (<sha12>)` — den seneste skrivning kom fra samme fil-indhold som den, der læser.
- `SKREVET AF EN ANDEN claim.mjs (<sha12> fra <sti>)` — en anden stemplende kopi.
- `SENESTE SKRIVNING UDEN VERSIONSSTEMPEL` — en ældre version har skrevet låsen efter det sidste stempel (den
  bevarer det gamle stempel, men `at` passer ikke længere med `lastActivity`).
- `uden versionsstempel` — låsen er oprettet og kun skrevet af en ældre version.

Kontrol: `node C:/lw/tools-main/tools/agents/claim.mjs list` efter overgangen — alle låse, der er skrevet efter
overgangen, skal vise `skrevet af denne claim.mjs`. Begrænsninger: en sletning (`release`) med en ældre version
efterlader intet spor; stemplet er en hjælp mod fejlbrug, ikke en sikkerhedsgrænse (en proces med skriveadgang til
låsemappen kan skrive et vilkårligt stempel).

## Begrænsninger

- **Main låses ikke atomisk.** `--match-head-commit` låser kun PR'ens head. GitHub har ingen tilsvarende lås på
  base. Flytter main sig mellem trin 5 og GitHubs merge (sekunder), merger GitHub mod den nye main. Det opdages i
  trin 7 (forælder 1 afviger, exit 4), men forhindres ikke. Så skal den nye main gennemgås og dens CI følges.
- **CI-resultatet er fra PR'ens merge-ref på det tidspunkt, CI kørte.** Rulesættet er ikke strict, så en grøn PR
  kan være testet mod en ældre main end `ExpectedMain`. `CLEAN` betyder, at GitHub har beregnet mergeability mod
  den aktuelle base, ikke at testene er kørt mod den. Derfor verificerer den agent, der forbereder kommandolinjen,
  integrationen lokalt mod præcis `ExpectedMain` (merge-tree og de berørte tests) og angiver det i sin rapport.
- Listen over forventede checks er versionsstyret. Ændres workflows, ændres listen i samme PR.

## Overgang ved ændrede workflows (fx fem unit-shards, 2026-11-25)

En PR, der ændrer workflows, kører sin **egen** CI med de nye jobnavne, fordi `pull_request` bruger PR'ens
workflow-filer. Main's checkliste kender endnu kun de gamle navne. Uden en procedure ville værktøjet fra main stoppe
den PR, og værktøjet fra PR'en ville stoppe de øvrige PR'er. Proceduren undgår den cirkulære blokering uden at
svække kontrollen:

1. **Workflow-PR'en selv:** kør værktøjet fra main, men med PR'ens gennemgåede liste, fx
   `-ExpectedChecksFile C:\lw\<worktree med PR-branchen>\tools\merge\expected-checks.json`. Listen er en del af PR'ens
   diff og er derfor reviewet sammen med workflow-ændringen. Alle andre kontroller er uændrede.
2. **Efter merge** har main den nye liste. En åben PR, hvis seneste CI stadig kørte med de gamle workflows, stoppes
   af værktøjet som "manglende check 'unit (shard 5/5)'". Den skal enten have en almindelig main-merge og push (så
   kører den nye CI), eller køres med den gamle liste fra Git:
   `git show <main før workflow-PR'en>:tools/merge/expected-checks.json > <fil>` og `-ExpectedChecksFile <fil>`.
   Det sidste er kun gyldigt, når PR'ens CI faktisk er kørt med de gamle workflows.
3. **Rulesættet** kræver i dag `unit` og `isolated-e2e (run 1)`. Begge navne findes uændret efter trin 1, så
   overgangen kræver ingen ændring af rulesættet. Skiftet til `isolated-e2e (alle baner)` som påkrævet check
   forberedes først til særskilt godkendelse, når den nye kontrol er dokumenteret grøn på main.

## Migrationsnumre: hvad kontrollen dækker, og hvad den ikke dækker

- `tests/unit/migration-versions-unique.test.mjs` sikrer, at ingen to filer i `supabase/migrations` deler version
  i ét træ (main og hver PR's merge med main i CI).
- `tools/ci/migration-versions.mjs` sammenligner før push de migrationer, en branch tilføjer, med alle hentede
  `origin/*`-branches (se `agent-coordination.md`, push-trinnet). Kør `git fetch --prune origin` først. Uden
  `--prune` bliver en remote-ref til en branch, der er slettet på GitHub, stående. Den kan melde en kollision, der ikke
  længere findes, hvilket er den sikre retning.
- Verificeret adfærd (CLI-tests mod rigtige midlertidige git-repositorier i
  `tests/unit/migration-versions-unique.test.mjs`):
  - dublet i samme træ giver 1;
  - samme version på en anden branch giver 1 og navngiver branchen;
  - samme fil på en stablet branch giver 0;
  - omnummerering af branchens egen, ikke mergede migration fjerner kollisionen (branchens egen gamle origin-ref ignoreres);
  - en ikke-prunet ref tæller, til den er prunet;
  - en ulæselig ref, en manglende base eller manglende git giver 2, aldrig et stille ok;
  - en ekstra worktree giver samme svar.
- **Resterende samtidighedsrisiko:** kontrollen er et øjebliksbillede af hentede branches, ikke en atomisk
  reservation. To sessioner, der vælger samme version inden for det samme vindue, før nogen af dem har pushet, ser
  ikke hinanden. Et lokalt, ikke-pushet nummer er usynligt. Træ-testen fanger kollisionen senest i den anden PR's
  CI, når den første er merget, eller i main-CI efter merge, hvis begge PR'er var grønne mod en ældre main (ikke
  strict). Afbødning uden reservationssystem: vælg ikke runde timer, kør kontrollen igen ved hvert push og
  umiddelbart før mergeanbefalingen, og kør træ-testen lokalt mod `ExpectedMain` som en del af
  integrationsverifikationen.
- **Integreret i claim-protokollen (2026-11-25):** `tools/agents/claim.mjs push-check` kører `checkBranch` som sit
  fjerde krav. Kollision giver exit 10 og en git-fejl eller en ulæselig ref exit 11, og begge stopper pushet. En branch
  uden tilføjede migrationer læser ingen refs. Kontrollen forbliver et øjebliksbillede og ikke en reservation.
- **Mulig atomisk reservation (anbefaling, ikke gennemført):** den eksisterende D-nummer-reservation
  (`tools/decisions/reserve.mjs`) er atomisk, fordi GitHub afviser at oprette et tag, der allerede findes, når det
  pushes uden force. Samme mønster, et tag `migration-version/<14 cifre>` oprettet, før migrationsfilen committes, ville
  lukke vinduet mellem to sessioner uden et nyt koordinationssystem. Det kræver en ændring af tag-praksis (og evt.
  guard-reglerne for tag-push) og ejerens særskilte beslutning.
