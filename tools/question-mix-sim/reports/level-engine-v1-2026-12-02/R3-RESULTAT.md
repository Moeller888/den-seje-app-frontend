# Designrunde 3: resultat (2026-12-03)

**Dom: NO-GO.** Ingen af de tre retninger bestod de forhåndsregistrerede kriterier T1–T11 (`R3-KRITERIER.md`,
commit `5045e9071b91b355c155422db96200068bd8aa5e`). Efter udvælgelsesreglen er **ingen kandidat fastlåst**, og
**ingen S3-holdout er kørt**. Der startes ingen runde 4. Runde 2's dom (26/37, ikke bestået) er uændret.

- **Kilde:** `r3screen-verdict.json` og `r3screen-tables.md`, genereret mekanisk af `level-engine-r3-report.mjs`.
- **Rådata:** `raw/r3screen/` (42 dele, simulator v1.2.0). Alle dele er kontrolleret mod version, etiket og
  konfiguration.

**Kørselsforløb:**
- Én proces ad gangen og RAM-tjek før hver del.
- Hukommelsesvagten afsluttede den overvågende skal efter 5 dele, men selve løkken fortsatte med RAM-tjekket aktivt
  og blev færdig med alle 42 dele.
- Ingen del er kørt to gange.

## Screening (seeds S1 + S2, 30 elever pr. profil, 1.000 svar, 12 scenarier pr. retning)

| Retning | Krav bestået | Dom |
|---|---|---|
| R3-A adaptiv fold | 79/130 | består ikke |
| R3-B retningsvægt | 96/130 | består ikke (bedst) |
| R3-C gentagelseskontrol | 68/130 | består ikke (værst) |
| baseline (v1), kun multigap | 8/22 | reference |

### Fejlede krav pr. profil (på tværs af de 12 scenarier)

| Profil | R3-A | R3-B | R3-C |
|---|---|---|---|
| A stærk | T2 T3 T6 | — | T2 T3 T6 T7 T9 T11 |
| B udfordret | T2 T7 T10 | T7 T10 | T2 T6 T7 T9 T11 |
| C gradvis fremgang | T2 T3 T6 T7 T8 | T2 T6 T7 | T2 T3 T6 T7 T8 T9 T11 |
| D tilbagegang | T2 T3 T5 T7 T8 | T2 T3 T5 T7 T8 | T2 T3 T5 T6 T7 T8 T9 T11 |
| E gætter | T4 T10 | T4 T10 | T4 T9 T11 |
| F ustabil | T2 T3 T6 T7 | T2 T6 T7 | T2 T3 T6 T7 T9 T11 |
| G tilbagevendende | T2 T5 T7 T8 | T2 T5 T7 T8 | T2 T3 T5 T6 T7 T8 T9 T11 |
| H sen fremgang | T2 T3 T6 T7 T8 | T2 T3 T6 T7 T8 | T2 T3 T6 T7 T8 T9 T11 |

### Hvad blev forbedret

- **Kollaps (T1) er elimineret** i alle 36 R3-konfigurationer, for alle profiler, også ved tjekpunkterne
  200/500/1.000. Baseline kollapser i den nye multigap-bank.
- **R3-B** består alle krav på den rigelige bank (ample) og er næsten ren på den rigtige bank. Dér fejler kun T7.
- **Gætteren** stiger ikke vedvarende i nogen retning (slutmedian 1–21). Det, der fejler, er kortvarige toppe
  (maks. p90 op til 1.703 for R3-B).

### Tilbageværende fejl

1. **Ekstremt svære opgaver på den rigtige bank (T7).** For R3-B ligger andelen på 16–43 % (B 34–43 %). Det er
   bankdrevet: når der ingen nye opgaver er nær niveauet, serverer alle retninger en fjern ny opgave frem for at
   blokere. Hverken vægtning eller gentagelseskontrol ændrer, *hvad* der findes i banken.
2. **Fastfrysning og fejlplacering i huller (T2, T5, T6, T8 på gap/multigap).** Elever, hvis θ75 ligger i et hul,
   holdes fast ved hullets kant (D: for højt 50–60 %, bias +3; C og H: for lavt 93–100 %; H genfinder aldrig).
3. **Den lille bank (140 opgaver).** Den kan ikke give et passende forløb over 1.000 svar uanset retning.
4. **R3-C forværrer billedet markant.**
   - Loftet på 3 visninger tvinger hurtigt fjerne nye opgaver frem. På den rigtige bank får B 89 % ekstremt svære.
   - Med lavere vægt fryser niveauet (C frosset 73 %, H 63 %).
   - På den lille bank udløser loftet nødstien i 58 % af svarene (T9, T11).
   - Gentagelseskontrol uden mere indhold hjælper altså ikke. Den flytter problemet fra gentagelser til upassende
     opgaver.

### Konklusion

F1-kollapset kan fjernes i motoren (T1 = 0 overalt). Upassende opgaver og fejlplacering ved huller kan ikke løses
af motoren alene. De kræver indhold i de tynde og tomme intervaller. Det understøtter, at næste skridt er
produktionskontrollens trin 1 (K1, bankens sammensætning) og metoden i README §4c, ikke en runde 4.

## Kvalitetskontrol (fase 3; ingen ændring af de fastlåste retninger)

### Afrunding i `foldWeighted`

- **Mekanismen findes.** Flytningen er `Math.round(w · trin)`, og trinnet er mindst 15. En opadgående flytning
  bliver 0, når w < 1/30 ≈ 0,033. Nedad (3 · trin) kræver w < 0,011, og det kan ingen retning nå (mindst 0,025).
- **Evidenstælleren vokser fortsat** (+w), selvom flytningen er 0.
- **Hvor den kan forekomme:**
  - kun i **R3-C**, og kun for en **rigtig gentagelse af en fjern, lettere opgave** (w = 0,1 · 0,25 = 0,025);
  - almindelige gentagelser ligger inden for 1 celle og har w ≥ 0,25 (flytning ≥ 4);
  - fjerne gentagelser opstår kun på nødstien.
- **Målt** (10 elever × B, C og E, 30.000 svar pr. retning, sporet):

  | Bank | R3-A og R3-B | R3-C |
  |---|---|---|
  | real | 0 nulflytninger | 0 nulflytninger |
  | gap | 0 nulflytninger | 0 nulflytninger |
  | tiny (nødsti) | 0 nulflytninger | **49 af 30.000 (0,16 %)**, i alt 1,43 evidensenheder talt uden flytning |

- **Betydning:** ubetydelig. Trinnet rammer gulvet 15 ved evidens ≥ 99, så den ekstra evidens ændrer ikke trinnet
  mærkbart. Mekanismen forklarer ikke R3-C's fejl, som skyldes loftet og vægtene (se ovenfor).
- **Opdager kriterierne det?** T2 (`frozen`) fanger enhver vedvarende stilstand ved forkert niveau, uanset årsag.
  Den kan dog ikke tilskrive stilstanden afrunding. En isoleret afrundingsfejl ville kun kunne ses med sporing som
  ovenfor.
- **Beslægtet fund (registreres, rettes ikke):** afrundingen gør forholdet op:ned asymmetrisk ved små vægte. Ved
  w = 0,1 og trin 15 er det op 2 og ned 5 (2,5:1 i stedet for 3:1). Det giver et lille opadgående skub i ligevægten
  for svar langt fra niveauet.
- **Status:** registreret som kendt svaghed. En rettelse (fx evidensakkumulering uden afrunding) kræver et nyt,
  dokumenteret evalueringsgrundlag.

### Kan R3-B skabe systematisk over- eller undervurdering ved tilfældige overraskende svar?

**Ja, analytisk.** Et overraskende svar har vægt 1, mens det forventede svar er nedvægtet.

- **Fjern svær MC-opgave (gætgulv 25 %).** Forventet drift = trin · (0,25 − 0,75 · 3w). Ved w = 1/\|d\| bliver
  driften **positiv** for \|d\| > 9 celler: heldige gæt trækker niveauet op mod opgaven.
- **Fjern let opgave** (P(rigtig) ≈ 0,95). Forventet drift = trin · (0,95w − 0,15). Den bliver **negativ** for
  \|d\| > 6,3 celler: et enkelt sjuskefejl trækker niveauet ned.

**Empirisk (genbrugte resultater).** R3-A og R3-B adskiller sig kun ved retningsvægten og bruger samme tilfældige
tal.

- R3-B flytter middelafvigelsen **opad** i 64 af 84 profil-scenarie-par. Den er nedad i 5 og uændret i 15 (de
  uændrede er hovedsageligt ample, hvor ingen fjerne opgaver serveres). Det er overvejende en *reduktion* af
  R3-A's undervurdering (fx B på real: −0,56 → −0,19; small A: −5,11 → −1,69).
- **Med hukommelsesmodellen krydser R3-B over i overvurdering:**

  | Profil (real + hukommelse 0,5) | R3-A | R3-B |
  |---|---|---|
  | B | +0,13 | +0,70 |
  | D | +0,75 | +0,88 |
  | F | −0,07 | +0,30 |

  Det er under T5-grænsen (+1,0), men det er en systematisk tendens.
- **Gætteren** får højere kortvarige toppe i den kombinerede situation (slutmedian 11–21 mod 1).
- **D i gap** har bias +3,1 til +3,4 i både R3-A og R3-B. Det er altså hullet, ikke retningsvægten.

**Vurdering.** R3-B har en reel opadgående skævhed, når fjerne opgaver serveres ofte (huller, hukommelse). Det
bør indgå i vurderingen af enhver senere variant. Ingen R3-retning er fastlåst, så der er intet at ændre nu.

## Holdout

**Ikke kørt.** Ingen retning opfyldte udvælgelsesreglen. `planSuite("r3holdout")` nægter at køre uden en fastlåst
kandidat (`R3_FROZEN = null`, testet).
