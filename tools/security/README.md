# Secret-scanning (SEC-KEY-01)

Formålet er at forhindre, at en nøgle igen havner i repoet. Det sker med fire lag, som supplerer hinanden. Intet lag erstatter et andet.

| Lag | Hvad | Hvornår | Kan PR'en påvirke det? |
|---|---|---|---|
| Lokal pre-push-hook | `.githooks/pre-push` → `secret-scan.mjs --pre-push` | Før hvert push fra en klon, hvor hooken er installeret | Ja (lokal kopi) |
| CI-check `secret-scan` | `.github/workflows/secret-scan.yml` → `--candidate` | Hver PR og hvert push til main. Krævet af `tools/merge/merge-pr.ps1` (expected-checks.json) | Scanner og regler: nej (fra basis-commit'en). Selve workflow-filen: ja, derfor er den kun et tidligt signal |
| **Mergeport** | `merge-pr.ps1` trin 3b → `secret-scan.mjs --merge-gate` | Før hver merge, fra `C:/lw/tools-main` ved main | **Nej**: scanner, regler og portens filliste kommer fra main |
| Fuld historikscanning | `secret-scan.mjs --history` | Lokalt, ved behov. Rapporter og undtagelser ligger uden for repoet | – |

Alle bruger den samme fastlåste Gitleaks 8.30.1 (`fetch-gitleaks.mjs`), alle redigerer fund (`--redact=100`), og alle ignorerer inline `gitleaks:allow` (`--ignore-gitleaks-allow`). Et fund vises som regel, fil, linje og commit, aldrig som værdi.

## Tillidsmodel

- Reglerne (`.gitleaks.toml`) læses altid fra **scannerens egen checkout**, aldrig fra det repo eller den ændring, der scannes. Når CI og mergeporten kører scanneren fra basis-commit'en eller main, kan en PR hverken ændre scanneren, reglerne eller listen over portens filer for sin egen scanning.
- En `pull_request`-workflow kører PR'ens egen udgave af workflow-filen. CI-checket kan derfor neutraliseres af en PR, der ændrer `secret-scan.yml`. Den egentlige port er mergeporten, som PR'en ikke kan nå. `pull_request_target` bruges ikke (repoets regel).
- Merge-kandidaten scannes to gange: hvert commit fra merge-basen til head, og **nettoændringen** (`git diff <merge-base> <head>`). Nettoændringen dækker også det, en konfliktløsning i et merge-commit tilføjer.
- Ændrer PR'en portens egne filer (`tools/security/`, `.gitleaks.toml`, `.githooks/`, `.github/workflows/secret-scan.yml`, `.github/CODEOWNERS`, `tools/merge/`), stopper mergeporten med exitkode 3, medmindre ejeren kører `merge-pr.ps1` med `-ApproveSecurityGateChangeForHead <head-SHA>`. Godkendelsen gælder kun præcis den head. Den kan ikke genbruges til en anden PR eller et senere push, og den gemmes ingen steder.
- Mergeporten nægter at køre, hvis dens egen checkout ikke er **præcis** den aktuelle main (en ældre main kunne have ældre regler), eller hvis portens filer har lokale ændringer.
- En `C:/lw/tools-main` fra før porten fandtes, kører ikke porten. Derfor skal tools-main opdateres til main før hver merge, og `secret-scan` skal være et påkrævet check i GitHubs regelsæt (håndhæves af GitHub uafhængigt af den lokale checkout).
- Første gang, før scanneren findes på main (den PR, der indfører den), kører CI PR'ens egen kopi med en advarsel (bootstrap).

## Kom i gang (én gang pr. klon)

```
node tools/security/fetch-gitleaks.mjs        # henter og verificerer arkiv + binær (gitignored: tools/security/vendor/)
node tools/security/install-pre-push.mjs      # valgfrit: installerer hooken (overskriver aldrig en anden hook)
node tools/security/install-pre-push.mjs --check
```

`fetch-gitleaks.mjs` stopper, hvis arkivets eller binærens SHA-256 eller størrelse afviger fra pinnen. Pinnenes oprindelse står i toppen af filen.

## Brug

```
node tools/security/secret-scan.mjs --range <base-sha>..<head-sha>
node tools/security/secret-scan.mjs --candidate <base-sha>..<head-sha> [--repo <checkout>]
node tools/security/secret-scan.mjs --merge-gate --main <sha> --head <sha> [--approve-gate-change-for <head-sha>]
node tools/security/secret-scan.mjs --self-test
node tools/security/secret-scan.mjs --history --report-dir <mappe UDEN for repoet> [--baseline <fil UDEN for repoet>]
```

- `--range`, `--candidate`, `--merge-gate` og pre-push accepterer kun hex-SHA'er og et almindeligt remote-navn. Derfor kan en ref ikke smugle `git log`-options ind.
- `--merge-gate` henter `main` og `head` ved SHA (læsende) og bruges kun af `merge-pr.ps1`.
- `--history` nægter at skrive rapport eller baseline inde i repoet.
- `--self-test` lægger et tilfældigt, syntetisk GitHub-token-formet tal i et midlertidigt repo og kræver, at det bliver fundet, og at outputtet er redigeret.

## Undtagelser

- `.gitleaks.toml` har **ingen allowlist**. Ingen sti, filtype, commit eller værdi er undtaget i repoet.
- Inline `gitleaks:allow` virker **ikke**. En ændring kan ikke skjule sin egen lækage med en kommentar.
- Repoets gamle historik indeholder kendte nøgler, som allerede er deaktiveret. De er klassificeret ét fund ad gangen i en lokal baseline uden for repoet, fordi en fortegnelse over dem ikke skal publiceres. CI, mergeporten og hooken scanner kun nye commits og har derfor ikke brug for den.
- En bevist falsk positiv i en ny linje er ejerens afgørelse. Linjen omskrives, så den ikke ligner en nøgle. Der er ingen undtagelse i repoet.

## Ved et fund

1. Hvis nøglen nogensinde har været rigtig: tilbagekald den hos udbyderen først. En nøgle, der har været pushet, er kompromitteret.
2. Fjern den fra de commits, der ikke er pushet endnu, og flyt den til en secret.
3. Kør scanningen igen.

Scanningen beviser ikke, at der ingen andre hemmeligheder findes: formater uden en regel, binære filer og alt uden for git er ikke dækket.
