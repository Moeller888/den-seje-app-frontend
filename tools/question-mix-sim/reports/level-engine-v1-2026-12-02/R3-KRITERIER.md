# Designrunde 3: retninger, kriterier og udvælgelsesregel (forhåndsregistreret 2026-12-02)

Dokumentet er committet lokalt **før** den første R3-screening blev kørt. Hverken retninger, parametre,
svarmodeller, scenarier eller kriterier ændres på grundlag af resultaterne. Evalueringen er mekanisk
(`level-engine-r3-report.mjs`).

**Runde 2 er uændret:** kandidaten er stadig **IKKE BESTÅET (26/37)**. Det er kontrolleret ved at genberegne en
runde 2-holdoutkonfiguration med simulator v1.2.0: alle 308 felter er identiske med de låste rå data. De nye
R3-målinger er tilføjet ved siden af. Ingen eksisterende måling er ændret.

## De tre retninger (kumulative, `R3_POLICIES` i `level-engine-sim.mjs`)

Alle tre bruger samme udvælgelse:

- **Nye opgaver først.** En ny opgave inden for 1 celle serveres.
- **Gentagelse.** Ellers serveres en besvaret, automatisk bedømt opgave inden for 1 celle, vist for mindst 30 svar
  siden og vist færre end `maxServes` gange.
- **Fjern ny opgave.** Ellers serveres den fjerne nye opgave. Der er **ingen blokering og ingen frysning**.
- **Nødsti.** Er banken helt udtømt, bruges produktionens gentagelsesrækkefølge inden for afstand og loft. Kun hvis
  intet opfylder det, bruges en nødgentagelse, og den tælles særskilt.

Alle automatisk bedømte svar (også gentagelser) foldes med en **vægt** w. Niveauet ændres med ± w·trin, og
evidenstælleren med + w. Trinreglen 150/15/3×/√ er uændret, og w = 1 overalt er identisk med `foldLevel` (testet).

| Retning | Fold-vægt | Gentagelser |
|---|---|---|
| **R3-A adaptiv fold** | w = max(0,1; 1/\|d\|) når \|d\| > 1 celle, for alle svar | ubegrænset antal visninger (afstand ≥ 30), vægt 1 |
| **R3-B retningsvægt** | som R3-A, men **kun for det forventede udfald** (forkert på sværere, rigtigt på lettere). Et overraskende udfald har w = 1 | som R3-A |
| **R3-C gentagelseskontrol** | som R3-B | højst 3 visninger pr. opgave; vægtfaktor 0,25 på rigtige og 0,5 på forkerte gentagelser |

Begrundelse for R3-C's vægte: et rigtigt svar på en opgave, eleven har set før, kan skyldes hukommelse
("En elevs evne til at huske et tidligere svar er ikke nødvendigvis udtryk for øget faglig kompetence"). Et forkert
svar på en kendt opgave er stærkere evidens, men tæller stadig mindre end et førstegangssvar. Udvælgelse og
niveauberegning er adskilt. Loftet og afstanden styrer **hvad** eleven ser; vægten styrer **hvor meget** svaret
flytter niveauet.

## Scenarier

**Screening (udvikling), seeds S1 og S2**, 30 elever pr. profil A–H, 1.000 svar:

| Scenarie | Klasse |
|---|---|
| real · M1 | normal (den tynde historiebank) |
| real · M1 + hukommelse 0,5 | normal (gætter med hukommelse) |
| ample · M1 | normal (rigelig bank) |
| gap · M1 | hul (4.000–6.000 mangler) |
| multigap · M1 (NY: huller 1.500–2.300, 4.600–5.400, 7.500–8.300) | hul |
| small · M1 (140 opgaver) | lille |
| tiny · M1, kun S1 (35 opgaver, 1 pr. celle) | **nødsti**, kun beskrivende: afstand og loft kan ikke overholdes |

**Holdout (kun den fastlåste kandidat + baseline til sammenligning), seeds S3 (aldrig brugt)**, 60 elever pr. profil,
1.000 svar:

| Scenarie | Klasse |
|---|---|
| real · M3 (skarp) | normal |
| uniform · M4 (mange sjuskefejl) | normal |
| real · M2 (flad) + hukommelse 0,5 | normal |
| sparse · M1 (tyndt bånd 5.000–8.000) | hul |
| multigapH · M2 (NY: fire andre huller, 800–1.500, 3.000–3.800, 6.200–7.000, 8.800–9.500) | hul |

## Tekniske sikkerhedskrav (kritiske; hvert krav skal bestås for HVER profil i HVERT scenarie)

Et godt gennemsnit kan ikke opveje en enkelt profil, der fejler. "Profiler" er A–D og F–H, medmindre andet står.
E er gætteren.

| # | Krav | Normal | Hul | Lille |
|---|---|---|---|---|
| T1 | Kollaps (`collapsedToFloor`, også ved tjekpunkt 200/500/1.000) | = 0 | = 0 | = 0 |
| T2 | Fastfrysning (`frozen`: ≥ 200 svar i træk inden for 0,5 celle, mens \|e\| > 2; for E: niveau > 1.000), profiler A–H | ≤ 0,05 | ≤ 0,05 | ≤ 0,05 |
| T3 | Præcision (`absErrMedian`) | ≤ 2,0 | ≤ 3,0 | ≤ 3,0 |
| T4 | Gætter E: slutmedian ≤ 286, andel > 1.000 ved slut ≤ 0,05, maks. efter 20 % (p90) ≤ 1.000 | ja | ja | ja |
| T5 | Vedvarende overvurdering: `stuckHigh`; og middelafvigelse `bias` ≤ +1,0 celle (kun normal) | ≤ 0,10 | ≤ 0,10 | ≤ 0,10 |
| T6 | Fastlåst for lavt (`stuckLow`) | ≤ 0,10 | ≤ 0,20 | ≤ 0,20 |
| T7 | Ekstremt svære opgaver (`extremeHard`) | ≤ 0,10 | ≤ 0,25 | ≤ 0,25 |
| T8 | Tilpasning: C `trackAbsMedian` ≤ 1,5 og `lagAnswers` ≤ 150; D, G, H `neverRecovered` | ≤ 0,10 | ≤ 0,20 (C ≤ 2,5 / 250) | ≤ 0,20 (C ≤ 2,5 / 250) |
| T9 | Gentagelsesafstand: `repeatGapMin` ≥ 30 uden for nødstien, profiler A–H; nødstien (`emergencyShare`) = 0 | ja | ja | ja |
| T10 | Variation: `newShare` ≥ 0,25, profiler A–H | ja | ja | — (beskrivende: 140 opgaver kan ikke give 25 % nye ud af 1.000) |
| T11 | Gentagelser af samme opgave: `maxServesMax` ≤ 34, profiler A–H | ja | ja | ja |

K4-defekten fra runde 2 er rettet for profil C. Fremgangen er gradvis og har ingen slutning, så "genfinding" er
meningsløs. C måles i stedet på **løbende afvigelse** (median \|e\| over svar 200–1.000) og **tilpasningsforsinkelse**
(−middel e · cellebredde / evnens hældning, i svar). Runde 2's dom genberegnes ikke.

## Foreløbige pædagogiske mål (IKKE gatekeepere; rapporteres)

- passende opgaver (`fit`) ≥ 0,60 pr. profil;
- ekstremt svære ≤ 0,05;
- nye opgaver ≥ 0,50;
- højst 3 visninger af samme opgave;
- gentagelsesafstand ≥ 50.

## Udvælgelsesregel (før screeningen)

1. En retning er **lovende**, hvis den består T1–T11 i alle 12 screeningsscenarier (6 × S1/S2). Nødstiscenariet er
   kun beskrivende.
2. Er flere lovende, fastlåses den med færrest komponenter (A før B før C).
3. Er ingen lovende, fastlåses **ingen** kandidat, og der køres **ingen** holdout. Dommen er så NO-GO for senere
   implementering, med fejlene pr. profil og scenarie. Der startes ingen automatisk runde 4.

## Holdout og statistik

- Den fastlåste kandidat evalueres på T1–T11 i de fem S3-scenarier uden nogen parameterændring.
- Hvis blot ét kritisk krav fejler for én profil i ét scenarie: **NO-GO**, og ingen automatisk runde 4.
- 60 elever pr. profil og scenarie. 0 hændelser ud af 60 udelukker ved 95 % ensidet kun en sand rate over cirka 5 %
  (3/60). Pr. profil på tværs af de fem scenarier (300 elever) er grænsen cirka 1 % (3/300). Lavere risici kan
  simuleringen ikke udelukke.
