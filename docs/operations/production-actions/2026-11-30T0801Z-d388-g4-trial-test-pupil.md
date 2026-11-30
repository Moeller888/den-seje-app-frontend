---
time: 2026-11-30T07:59:06Z
session: dda698b8
action: D-388 — én afgrænset produktionsprøve af HAIR-25 forsøg G4 med projektets testelev (kontoen bag `TEST_STUDENT_EMAIL`) og sidens eget tilvalg `?northstarh25g4=1` i testbrowseren alene, mod den levende kode i Chromium; testelevens tidligere avatarvalg registreret før og gendannet efter
go: Ejerens godkendelse 2026-11-30 i session dda698b8 ("Gennemfør derefter produktionsprøven med testeleven via ?northstarh25g4=1. Kontrollér alle seks hårvalg, bevaret tøj, tøjskift, genindlæsning, nyt login og ens visning på Avatar, Hub og quiz. Kontrollér langt hår med T-shirt, tanktop og sweater. Gendan og kontrollér testkontoens tidligere valg bagefter.")
---

## Skrivninger

Prøven ændrede kun testelevens egen `profiles.avatar_identity`, og kun gennem `set_avatar_northstar` med elevens egen session.

Den kørte uden for repositoryet, i en lokal Playwright-fil med samme opbygning som D-386's og D-387's produktionsprøver. Filen læste kontoen fra den lokale `.env` uden at udskrive den og kørte i Chromium med én worker og 0 genforsøg.

| Kørsel | Tid (UTC) | Logins | Kald til `set_avatar_northstar` | Andet |
|---|---|---|---|---|
| Registrering | 07:59:06 | 1 | 0, kun læsning | — |
| Forsøg 1 | 08:01:37–08:02:15 | 5 | 16: de seks frisurer, én overdel, langt hår (to frisureskift og seks overdelsskift) og gendannelse med `{}` | Hub og quizsiden åbnet to gange hver |

**Quizsiden** blev åbnet to gange. Det kan have udleveret spørgsmål til testeleven gennem `get-next-question`. Der blev ikke svaret, og der er ikke givet XP eller mønter.

Ingen andre konti, tabeller, funktioner, flag eller secrets er ændret. `NORTHSTAR_HAIR_H25G4` var `false` live under hele prøven.

## Kontrol

**Før prøven** blev testelevens `avatar_identity` læst og gemt lokalt: `{"v":1,"body_type":"neutral","chosen_at":"2026-10-30T14:55:59.182Z","hairstyle":"default","skin_tone":"medium"}`. Der var altså intet Northstar-valg, og Avatar tegnede dagens avatar (render-sti `r2`).

**Efter merge af #762** viste garderoben uden tilvalg 104 kort, heraf 25 hårkort og intet G4-kort.

**De serverede hoveder:** lærlig.dk serverer alle seks `head-h25…-v1.webp` (200, `image/webp`) med præcis de sha256 og bytestørrelser, som godkendelsesfixturen `approval-h25g4-v1.json` binder.

**Forsøg 1 bestod.** Startoutfittet var K07 (`top-tee-hip-cream`, `bottom-capri-lightblue`, `shoes-sneakers-beige`).

- **Skjult som standard:** uden tilvalg viste garderoben 104 kort og intet G4-kort. `?northstarh25g4=1` gav 110 kort og gemte tilvalget i testbrowseren.
- **Alle seks hårvalg** blev prøvet i rækkefølgen V5H-2, D5-2 og D4-1, hver i grå og brun. For hver frisure:
  - kortet blev markeret "På";
  - avatarfeltet blev tegnet om med frisurens hoved (`head-<frisure>-v1.webp`) uden genindlæsning (0 `load`-hændelser);
  - outfittet var uændret;
  - der var præcis ét gemmekald, og kontoen holdt `{"outfit":"FRI", top, pants, shoes, "hair":<frisure>}` med det uændrede outfit.
- **Tøjskift:** overdelen blev skiftet til `top-sweater-ls2-heather`. Frisuren (`h25d4-brown`) blev siddende, både gemt og tegnet, uden genindlæsning.
- **Genindlæsning:** `h25d4-brown` var markeret "På" og tegnet med samme outfit.
- **Nyt login i en frisk browser uden tilvalg:** Avatar, Hub og quizzen tegnede alle `h25d4-brown` med `head-h25d4-brown-v1.webp` og samme outfit (`top-sweater-ls2-heather`, `bottom-capri-lightblue`, `shoes-sneakers-beige`). Garderoben viste 104 kort.
- **Langt hår ved ører og skuldre:** de lange fletninger (`h25d5-brown`) og sidefletningen (`h25v5-grey`) blev hver prøvet med T-shirt (`top-tee-hip-cream`), tanktop (`top-tank-navy`) og sweater (`top-sweater-ls2-heather`). For alle seks kombinationer gjaldt:
  - frisuren blev siddende, både gemt og tegnet;
  - hovedet var det sidste lag i avatarfeltets tegneplan, efter alle overdelens lag, så håret ligger foran tøjet ved ører og skuldre;
  - skærmbilleder af avatarfeltet blev gennemset: fletningerne ligger over skuldrene og foran både tanktop og sweater, uden synlige kanter ved ørerne.
- **En anden frisure i grå:** testbrowseren sluttede det lange hår med `h25v5-grey` (Sidefletning · gråt) og sweateren, gemt på kontoen. Efter endnu et nyt login uden tilvalg tegnede Avatar, Hub og quizzen alle `h25v5-grey` med `head-h25v5-grey-v1.webp` og samme outfit (`top-sweater-ls2-heather`, `bottom-capri-lightblue`, `shoes-sneakers-beige`).
- **Tilvalget fjernet:** `?northstarh25g4=0` fjernede det i testbrowseren, og garderoben viste igen 104 kort.

**Gendannelse:**
- `set_avatar_northstar({})` fjernede Northstar-valget.
- `avatar_identity` var derefter præcis den registrerede, både efter en genindlæsning og efter et nyt login.
- Avatar tegnede dagens avatar (render-sti `r2`).

**Læsende kontrol i databasen efter prøven (08:02:34Z):**
- 0 profiler har en G4-frisure.
- Funktionsdefinitionen er uændret siden anvendelsen (md5 `96f4b21e5d3db1c51b0ae2aeeaf493b5`), og `set_avatar_northstar` er uændret (md5 `43ae34bde9bd2d5d48170c5ef8724d20`).
