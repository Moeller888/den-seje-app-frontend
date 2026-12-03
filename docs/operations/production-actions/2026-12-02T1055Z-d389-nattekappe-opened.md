---
time: 2026-12-02T10:55:04Z
session: dda698b8
action: D-389 — Nattekappe åbnet som standard for alle elever. PR #776 (head df8168c4) blev merget som 39c2361b2ba379ed81a10109d1780766b7ac6c53, og Cloudflare deployede automatisk NORTHSTAR_CAPE = true
go: Ejerens godkendelse 2026-12-02 i session dda698b8 ("Jeg godkender merge af PR #776 på præcis head df8168c4ba36df95c5c871ae4162511bb97daf64."). Merget med låst head (`--match-head-commit=<sha>`) som én direkte kommando gennem den normale guard
---

## Skrivninger

- **Frontend:** lærlig.dk serverer `js/avatar-layers.js` med `NORTHSTAR_CAPE = true`.
  - Alle elever ser Nattekappe under Ryg i butikken til 600 mønter med »Kun til den nye figur«.
  - På den nye figur har kortet »Køb«.
  - På dagens figur viser kortet forklaringen og kun »Skift figur først«, uden købsknap.
- **Database:** ingen ændringer ved deployet. D-389's migration var anvendt i forvejen (`20261201154422`) og er ikke kørt igen.
- **Testkørsler:** ingen test har skrevet i produktionen i forbindelse med åbningen. Der er ikke købt noget på testkontoen. Produktionskontrollen var kun læsende og havde 0 skrivekald.

## Kontrol

**Før merge**
- Head var `df8168c4ba36df95c5c871ae4162511bb97daf64`, og PR'en var `MERGEABLE`/`CLEAN`.
- Diffen var uændret: 10 filer (+187/−56) mod grundlaget `74f01701`.
- **Checks:** 14 bestået og `test` sprunget over, i alt 15, med `rollback-matrix (fase L)`. De beståede er:
  - `unit` (fem dele);
  - `isolated-e2e (run 1)` med K1- og introduktion-testprofilen;
  - Workers Builds, `classify` og `plan`.
- `main` stod på `68f174454e5f80e1b28cc47badb02ab6331b3f59` (#778). Det var kun dokumentation siden grundlaget, og en prøve-merge var ren.
- **Merge-vinduet** var først optaget af Lærligverset (#778). Jeg ventede, til det var frit, og frigav ikke en andens lås. Vinduet blev reserveret for præcis #776 10:44:48Z (`claim.mjs` på tools-main, sha256 `497e2c26…`). `window-check` gav exit 0.
- **Dry-run:** `tools/merge/merge-pr.ps1` (sha256 `992bf7a7…`) bestod som læsende dry-run med forventet head, main og branch. De 15 forventede checks kom fra tools-main, og der var ingen uventede. Intet blev merget af værktøjet.

**Merge**
- Merget 10:55:04Z som `39c2361b2ba379ed81a10109d1780766b7ac6c53`.
- Forældrene er `68f174454e5f80e1b28cc47badb02ab6331b3f59` og `df8168c4ba36df95c5c871ae4162511bb97daf64`. Træet `044ceb4b…` er præcis prøve-mergens.
- Merge-vinduet blev frigivet straks efter.

**Deploy og smoke**
- **Workers Builds** bestod 10:56:00Z.
- **`production-smoke`** (kørsel 46865997064) bestod 10:56:28Z: 470 filer, 9 ruter og 8 interne stier svarer til `39c2361`.
- **Playwright Tests** på merge-committen bestod.
- Lærlig.dk serverede `NORTHSTAR_CAPE = true` fra 10:56:03Z.
- `js/avatar-layers.js` har live samme sha256 som på `main` (`77b6fa2fad512ce0cb4ed3fcbc276b2a387cc6220f09f031116ac0203f5f8a31`).

**Billederne** blev serveret (200, `image/png`) med præcis de sha256, som `tools/avatar/fixtures/northstar-cape-d389/approval-nattekappe-v1.json` binder:

| Fil | sha256 | Bytes |
|---|---|---|
| `nattekappe-back-v1.png` (lag) | `2e943986f9012ba554890c9a8d236e037e357275a8c2a6b0256c51d8fa6f0690` | 385837 |
| `nattekappe-preview-v1.png` (forhåndsvisning) | `241ff481462609f0c737c0345641d7920c619554ec1e689902004385a2f1e183` | 66558 |

**Produktionskontrol 11:46Z**

Kontrollen kørte i Chromium mod de levende sider i en frisk browser. Tilvalget `avatar_northstar_cape` var ikke sat.

- **Fiktive elever.** Alle Supabase-kald blev besvaret lokalt i testen, så ingen rigtig konto blev brugt.
  - Modulet gav `NORTHSTAR_CAPE === true`.
  - **Ny figur:** kortet viste forhåndsvisningen `nattekappe-preview-v1.png` (240 px bred, indlæst), »Kun til den nye figur«, »600 mønter« og »Køb«. Der var ingen »Skift figur først«, og »Køb« blev ikke trykket.
  - **Dagens figur:** kortet viste samme forhåndsvisning, mærkat og pris. Der var præcis én knap, »Skift figur først«, og ingen købsknap. Teksten var »Nattekappe kan kun ses på den nye figur. Du bruger den gamle figur nu. Du kan skifte gratis under Avatar.«
  - Der var 0 kald til `buy-item`, `purchase_item` eller `equip_item` og ingen sidefejl.
  - Første kørsel af denne del fejlede. Fejlteksten blev overskrevet af næste kørsel, så årsagen kendes ikke. To efterfølgende kørsler af hele kontrollen bestod.
- **Testeleven på dagens figur**, der kun loggede ind og så.
  - Hubs belønningskald svarede `already_claimed`.
  - Butikken viste kortet uden tilvalg med forklaringen og kun »Skift figur først«, uden købsknap.
  - Før og efter var saldoen 53 471, kappen ikke ejet, `equipped_slots` `{}`, avatarvalget uændret og belønningsrækken 2026-12-02/767.
  - Der var 0 kald til `buy-item`, `purchase_item`, `equip_item`, `unequip_item` eller `set_avatar_northstar`.

**Læsende kontrol i databasen** (11:47Z):
- Ledgeren har én post for D-389 (`20261201154422 shop_nattekappe_d389`). Det er den eneste fra 2026-12-01 og frem.
- `purchase_item` har md5 `20176c8d483c6cd4a0cb47b02d58a25f`, og `equip_item` har md5 `a01815c09d809c61b7e3a3a22c27d51a`. Begge er uændrede siden anvendelsen.
- Varens række er uændret: pris 600, plads `back`, billede `/assets/avatar-northstar-cape/nattekappe-back-v1.png` og `data = {"figure": "northstar", "decision": "D-389"}`.
- 0 elever ejer kappen, og 0 bærer den.

**Køb og gemning** er bevist af produktionsprøven 2026-12-02 (`2026-12-01T1545Z-d389-nattekappe-trial-test-pupil.md`):
- køb til 600, afvisning ved for få mønter og ved gentaget køb (`already_owned`);
- »Udstyr« med tøj og frisure uændret;
- kappen bag figuren efter genindlæsning og efter nyt login på Avatar, Hub og i quizzen;
- »Fjern«;
- afvisning med `requires_northstar` på den gamle figur.

Testkontoen blev gendannet. Købet er ikke gentaget ved åbningen.

**Udestående:**
- Ejerens egen afprøvning af Nattekappe i produktionen er endnu ikke gennemført.
- `buy-item` svarer 500 »Purchase failed« i stedet for en forklarende besked, hvis købet på den gamle figur sker uden om butikken. Det er registreret som et særskilt punkt i D-389 og som TD-7 i `docs/project-state.md`.

**Rollback:** sæt `NORTHSTAR_CAPE = false` og deploy. Kortet skjules for alle, der ikke har tilvalget. Ejere beholder kappen, og den tegnes fortsat på den nye figur. Ingen data skal ændres.
