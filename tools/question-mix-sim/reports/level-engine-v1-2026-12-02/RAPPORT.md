# Niveaumotor v1: baseline fra simulatoren (2026-12-02)

> **Simulering er ikke evidens for læringseffekt.** Rapporten beskriver motorens adfærd for syntetiske elever under de
> antagelser, der står i `../../README-level-engine-sim.md` §3. Syntetisk evne er ikke kalibreret mod rigtige elever.

| | |
|---|---|
| Motor | `level-flow.ts` + migration `20261029120000` på origin/main `5ac7b517f6022183dc4b306c8f8947df45248613`, uændret |
| Simulator | `level-engine-sim.mjs` v1.0.0 (`SIM_VERSION`) |
| Seeds | seed-sæt `S1` (mulberry32 pr. elev: evne, svar og fokus). Kontrolsættet `S2` blev ikke kørt (§6). |
| Kørt | baseline: 2 banker × 9 profiler × 100 elever × 500 svar = **900.000 svar**. Svarmodeller: 8 konfigurationer × 7 profiler × 100 × 500 = **2.800.000 svar**. Banker: 7 konfigurationer = **2.100.000 svar**, hvoraf 0 i den tomme bank. **I alt 5.800.000 simulerede svar.** |
| Ikke kørt | følsomhed (11 alternativer), kontrol på S2 og opskalering til 1.000 elever pr. profil. Kørslerne blev stoppet af Claude Code på grund af lav hukommelse på maskinen og er ikke genstartet uden ejerens ok (§6). |
| Tal og kurver | `tables.md` (genereret) og `curves.html` (åbnes lokalt; median, p10–p90 og θ75 pr. profil) |

Reproduktion:
```
node tools/question-mix-sim/level-engine-sim.mjs --suite baseline|models|banks --pupils 100 --length 500 --out <dir>
node tools/question-mix-sim/level-engine-report.mjs <dir> <dir>
```

## 1. Den faktiske motor (verificeret i koden på `5ac7b517`)

**Implementeret kode:**
- **Skala og grænser:** 1–10.000, 35 celler à 285,7 niveauer.
- **Startniveau:** fra placering (kun historie), ellers fra klassetrinnets startbånd og `difficulty_level_from_grade_band`. Uden klassetrin er startniveauet 143. Det fastlægges ved oprettelsen og nulstilles aldrig.
- **Fold:** `step = max(15, round(150/√(n+1)))`. Rigtigt svar giver +step, forkert giver −3·step, klemt til 1–10.000. Kun første, automatisk bedømte og ikke-lange svar fra faget foldes. Gentagelser foldes ikke.
- **Kandidater:** de 50 ubrugte, servérbare og niveausatte opgaver nærmest elevens niveau. Ved lige afstand bruges md5(elev‖opgave). **Der er intet loft og intet vindue.**
- **Ordning:** relativt bånd. Nær-tier (±1 celle) kommer først, og inden for den sorteres efter bølgescore.
- **Gentagelse:** kun når der ikke er flere ubrugte opgaver. Forkerte og ældste først.
- **Ingen tids- eller glemselsmekanisme.**

**Dokumenteret som aktivt i produktion:**
- `LEVEL_ENGINE=v1` for alle elever siden 2026-11-04 (`docs/operations/production-actions/2026-11-04T2159Z-…`).
- `QUESTION_MIX_ENGINE=shadow`, så niveauruten bruger `orderByLevel`.

**Planlagt, men ikke aktivt:**
- Anti-gætte-pausen D-350 (NOT APPLIED). Den ændrer heller ikke niveauet, kun tempoet.
- Placeringstesten er fjernet fra klienten (D-356).
- Formatblandingen v2.

**Forskelle mellem fag:** reglen er den samme for alle fag. Kun opgavepuljen (`learning_objective`) er forskellig.

## 2. Baseline: motoren er sund, når banken er stor nok

Med en i praksis uudtømmelig bank (`ample`, 1.000 opgaver pr. celle, M1) gør motoren det, designet lover:

| Profil | median abs(e) (celler) | bias | konvergens (median antal svar) | aldrig konvergeret |
|---|---|---|---|---|
| K kontrol (fast evne, ingen støj) | 0,12 | −0,21 | 64 | 0 % |
| T tvillinger (evne 5.000) | 0,23 | −0,05 | 75 | 0 % |
| B udfordret | 0,23 | −0,03 | 35 | 0 % |
| D tilbagegang | 0,25 | +0,09 | 119 | 0 % |
| G tilbagevendende | 0,22 | −0,05 | 114 | 0 % |
| C fremgang | 0,68 | −0,69 | 98 | 0 % |
| F ustabil | 0,62 | −1,66 | 56 | 15 % |
| A stærk | 0,43 | −2,38 | 177 | 21 % |

**Andel rigtige:**
- profilerne med fast evne: 0,70–0,80;
- C ligger på 0,83, fordi den halter bagefter;
- A ligger på 0,86, fordi den starter for lavt.

**Gættere** (E, alle banker og modeller) ender på niveau 1:
- median slutniveau 1;
- største stigning over start p90 150 og maks 343;
- 0 % ender over 1.000;
- 0 % ender over deres startniveau.

Gætning giver altså ingen kunstig fremgang, heller ikke med sandt/falsk (g = 0,5) i den blandede bank, fordi 75 %-målet ligger over ethvert gættegulv. Pausen fra D-350 er derfor ikke nødvendig for at beskytte niveauet.

**Store fald:** et fald på mindst 1 celle efter ét svar kan kun ske på de 2 første svar (−450/−318) og forekommer 0,4–0,9 gange pr. elev.

## 3. Fund (prioriteret)

### F1: Når banken udtømmes, bryder niveauet sammen. **Alvorlig. Registreret separat i §5.**
1. **Observation:** med den rigtige bankform (`real`, 1.011 historieopgaver fra 2026-10-19) ender en stor del af eleverne på niveau 1 efter 500 svar, selv om θ75 ≥ 1.000:
   - B: 54 %;
   - C: 98 %;
   - D: 68 %;
   - F: 73 %;
   - G: 85 %;
   - K (kontrol): 69 %;
   - T: 99 %.

   De får derefter kun opgaver langt over deres evne og svarer forkert hver gang. Med `ample` er kollaps-andelen 0 % i alle profiler.
2. **Reproducerbart scenarie:** `runPupil` med profil K, idx 1, seed-sæt S1, bank `real`, klassetrin 5 (θ = 4.619, start 3.000):

   | Svar nr. | Niveau | Opgaven | Svar | Brugte opgaver ≤ θ |
   |---|---|---|---|---|
   | 50 | 4.208 | 3.571 | rigtigt | 44 af 151 |
   | 100 | 3.687 | 5.000 | forkert | 73 |
   | 200 | 2.967 | 143 | rigtigt | 137 |
   | 250 | 1.437 | 6.143 | forkert | 148 |
   | 300–499 | 1 | 6.429–7.571 | forkert hver gang | 151 af 151 |

3. **Evidens:** robust på tværs af alle fire svarmodeller. Kollaps-andelen ligger på 46–100 % for B–G, når banken er `real`, og 0 % med `ample` (`tables.md`, "Alternative svarmodeller"). Det samme ses i `small` (140 opgaver). I `uniform` med 2.100 opgaver er det kun B, der kollapser (9 %).
4. **Sandsynlig årsag:** samspil mellem tre regler, der hver for sig er rimelige:
   - der vælges altid de nærmeste **ubrugte** opgaver;
   - gentagelse sker kun, når hele puljen er brugt;
   - −3× straf.

   Når opgaverne under evnen er brugt, er der kun sværere opgaver tilbage. Motoren tolker en tom bank som lav evne. Bankformen er desuden topvægtig: 5–17 opgaver pr. celle under niveau 5.000, men 43–228 pr. celle i toppen.
5. **Forslag** (ikke implementeret; kræver design og ejerbeslutning):
   - **(a)** genbrug ældre besvarede opgaver nær niveauet, før der vælges opgaver mere end ±1–2 celler væk ("gentag nær" før "ny fjern");
   - **(b)** fold ikke svar på opgaver, der ligger mere end k celler fra elevens niveau;
   - **(c)** udfyld de tynde nederste celler med indhold;
   - **(d)** overvågning: andelen af elever med niveau ≤ 143 og mange svar.
6. **Fordele og ulemper:**
   - (a) og (b) retter mekanismen. (a) ændrer udvælgelsen og gentagelsessemantikken, (b) ændrer folden, og begge kræver migration og paritetstest.
   - (c) løser kun de banker, der fyldes op.
   - (d) ændrer intet, men viser omfanget.
7. **Validering:**
   - simulér (a) og (b) i simulatoren, før der skrives SQL;
   - **læsende, aggregeret kontrol i produktionen med særskilt GO:** hvor mange elever i historie har > 300 svar og et niveau ≤ 286? Dokumentationen siger, at den mest aktive elev har 687 historiesvar.
   - Den aktuelle historiebank kan være større end snapshot'et. Uden den kontrol er alvoren i produktionen **ikke bekræftet**.
8. **Prioritet:** 1. Først den læsende kontrol, derefter design.

### F2: Lange forløb udtømmer de passende opgaver, før niveauet svigter. Middel.
- **Observation:** i `uniform` (2.100 opgaver, ca. 60 pr. celle) er niveauet fint:
  - median abs(e) 0,26–1,55;
  - kun 16–58 % af de serverede opgaver ligger inden for θ75 ± 1 celle, mod 48–87 % i `ample`.
- **Årsag:** de 50 nærmeste ubrugte opgaver flytter sig væk fra eleven, efterhånden som de nære opgaver bruges.
- **Forslag:** samme som F1(a); desuden et indholdsmål pr. celle målt i forhold til forventet antal svar pr. elev.
- **Prioritet:** 2, sammen med F1.

### F3: Stærke elever med lavt startniveau er længe om at nå op. Middel.
- **Observation:** A med start 143 (klassetrin 3 eller intet klassetrin) bruger 454–474 svar i median, og 50–70 % konvergerer aldrig inden for 500 svar (`ample`, `byStart`). Med start 3.000 eller derover tager det 4–246 svar.
- **Årsag:** trinnet falder til 15 efter ca. 100 svar. Det stemmer med designets egen påstand om "1 → 10.000 på ca. 600 svar", som testen bekræfter (576). Problemet viser sig ved store afstande mellem start og evne.
- **Robusthed:** gælder i alle modeller. M4 (mange sjuskefejl) gør det værre: 45 % af A konvergerer aldrig.
- **Forslag:** et højere minimumstrin eller langsommere aftagning (skulle testes i fase 9; se §6). Alternativt en kort placering, som D-356 har fravalgt.
- **Prioritet:** 3. Det rammer få elever: stærke elever på lave klassetrin.

### F4: Fremgang følges med forsinkelse, og tilpasningen er asymmetrisk. Lav.
- **C (fremgang, `ample`):** følger med median abs(e) 0,68 og ligger hele tiden lidt under (bias −0,69). Under fremgangen er forsinkelsen 1,6 celler.
- **D og G (tilbagegang):** reagerer hurtigt. D genfinder sit niveau med median 0 svar. G (−1.500 efter en pause) genfinder med median 43 og p90 64 svar.
- **Årsag:** −3× ned mod +1× op; det er designet.
- **Prioritet:** 4. Det er forventet adfærd og kun en observation.

### F5: Ustabile elever ligger lidt for lavt. Lav.
- **Observation:** F (`ample`) har bias −1,66 celler og p90 abs(e) 5,6.
- **Årsag:** perioder med mange fejl trækker niveauet hurtigere ned, end gode perioder trækker det op.
- **Prioritet:** 5.

### Tilfældighed og startniveau (retfærdighed)
- Tvillingerne (T, `ample`) har samme evne, men deres median abs(e) varierer kun fra 0,21 til 0,26 på tværs af startniveauer. Tilfældighed alene giver altså små forskelle.
- Med `real` afhænger udfaldet derimod stærkt af startniveauet: elever med start 9.286 kollapser sjældnere. Retfærdigheden afhænger altså af banken, ikke af reglen.

## 4. Følsomhed over for svarmodellen

Konklusionerne F1, F3 og gætterobustheden holder i alle fire modeller (M1–M4). Modellen påvirker størrelserne, ikke retningen:
- **M3 (stejl):** mest præcis, median abs(e) 0,16–0,33.
- **M2 (flad):** mere støj, 0,32–1,37.
- **M4 (sjuskefejl):** sænker toppen. Med 15 % slip ligger det højest mulige for MC på 0,89, så 75 %-målet ligger tættere på loftet, og A og F bliver liggende lavere (bias −5,6 og −4,3).

## 5. Alvorligt fund, registreret separat

**F1 (kollaps ved udtømt bank)** er et muligt **produktionsproblem i den aktive niveaumotor**. Det bør have sin egen opgave med en læsende, aggregeret produktionskontrol (særskilt GO), før nogen ændring designes. Produktionsmotoren er ikke ændret i denne ordre.

## 6. Begrænsninger og usikkerheder

- **Fase 9, kontrol på S2 og opskalering til 1.000 elever pr. profil er IKKE gennemført.** Kørslerne blev stoppet på grund af lav hukommelse på maskinen. Koden og suiterne `sensitivity` og `holdout` (11 alternativer; S2 på `uniform`/M3, `ample`/M4 og `sparse`/M1) er klar. Der er ikke fundet noget "bedre" alternativ, og intet anbefales på det grundlag.
- `real` er et snapshot fra 2026-10-19. Opgavebanken i dag (inkl. engelskbatches og nye historieopgaver) er ikke kendt i simulatoren.
- Svarmodellerne, profilerne, sessionslængden (25 svar) og koncentrationsmønstrene er antagelser.
- θ75 som mål er designets valg (B3), ikke simulatorens. Præcision i forhold til θ75 viser, om motoren rammer sit eget mål, ikke om målet er pædagogisk rigtigt.
- Ikke modelleret: formatblanding v2, kursusfiltrering, lærerbedømmelse og forskelle i elevadfærd mellem fag.
