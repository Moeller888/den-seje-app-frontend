# Secret-scanning (SEC-KEY-01)

Formålet er at forhindre, at en nøgle igen havner i repoet. Det sker med tre lag, som supplerer hinanden. Intet lag erstatter et andet.

| Lag | Hvad | Hvornår |
|---|---|---|
| Lokal pre-push-hook | `.githooks/pre-push` → `secret-scan.mjs --pre-push` | Før hvert push fra en klon, hvor hooken er installeret |
| CI-check `secret-scan` | `.github/workflows/secret-scan.yml` | Hver PR og hvert push til main. Krævet af `tools/merge/merge-pr.ps1` (expected-checks.json) |
| Fuld historikscanning | `secret-scan.mjs --history` | Lokalt, ved behov. Rapporter og undtagelser ligger uden for repoet |

Alle tre bruger den samme fastlåste Gitleaks 8.30.1 (`fetch-gitleaks.mjs`), og alle redigerer fund (`--redact=100`). Et fund vises som regel, fil, linje og commit, aldrig som værdi.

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
node tools/security/secret-scan.mjs --self-test
node tools/security/secret-scan.mjs --history --report-dir <mappe UDEN for repoet> [--baseline <fil UDEN for repoet>]
```

- `--range` og pre-push accepterer kun hex-SHA'er og et almindeligt remote-navn. Derfor kan en ref ikke smugle `git log`-options ind.
- `--history` nægter at skrive rapport eller baseline inde i repoet.
- `--self-test` lægger et tilfældigt, syntetisk GitHub-token-formet tal i et midlertidigt repo og kræver, at det bliver fundet, og at outputtet er redigeret.

## Undtagelser

- `.gitleaks.toml` har **ingen allowlist**. Ingen sti, filtype, commit eller værdi er undtaget i repoet.
- Repoets gamle historik indeholder kendte nøgler, som allerede er deaktiveret. De er klassificeret ét fund ad gangen i en lokal baseline uden for repoet, fordi en fortegnelse over dem ikke skal publiceres. CI og hooken scanner kun nye commits og har derfor ikke brug for den.
- En bevist falsk positiv i en ny linje markeres på netop den linje med en `gitleaks:allow`-kommentar, så den ses i review.

## Ved et fund

1. Hvis nøglen nogensinde har været rigtig: tilbagekald den hos udbyderen først. En nøgle, der har været pushet, er kompromitteret.
2. Fjern den fra de commits, der ikke er pushet endnu, og flyt den til en secret.
3. Kør scanningen igen.
