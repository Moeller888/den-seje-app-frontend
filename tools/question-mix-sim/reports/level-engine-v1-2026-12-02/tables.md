# Niveaumotor v1 — simulatortabeller (genereret)

Genereret af `level-engine-report.mjs` fra JSON-resultaterne. Ikke redigér i hånden.

## Definitioner (fastlagt før de store kørsler)

- θ75 = niveauet, hvor eleven svarer rigtigt på 75 % af 4-valgs-MC (designets mål, §6/B3). e(t) = (niveau − θ75)/celle.
- Præcision måles over de sidste 40 % af svarene (t ≥ 0,6·L).
- Konvergeret = første t med |e(t)| ≤ 1 celle; aldrig = ikke inden for L svar.
- Efter konvergens: andel svar med |e| > 2 celler.
- Udsving = standardafvigelse af niveauet (celler) i præcisionsvinduet.
- Stort fald = ét enkelt svar, der sænker niveauet ≥ 1 celle.
- Fastlåst = |e| > 2 celler ved sidste svar (for højt / for lavt). Kollaps = slutniveau ≤ 143, mens θ75 ≥ 1.000.
- Tilpasning (C/D): middel |e| mens evnen ændrer sig; genfinding = svar efter ændringens slutning til |e| ≤ 1.
- Gætter (E): slutniveau; maks. stigning over startniveau; maks. niveau efter de første 20 % svar; andel > 1.000 ved slut; andel der slutter over start.
- For let/passende/for svær: opgavens niveau < / inden for / > θ75 ± 1 celle. Uden for nær-tier: |d − niveau| > 1,5 celle.

Svarmodeller: **M1** a=1.3, slip=0.05 (basis: hældning som sim.mjs (1,3 pr. celle), 5 % sjuskefejl); **M2** a=0.6, slip=0.05 (flad: svag sammenhæng mellem evne og opgaveniveau); **M3** a=2.5, slip=0.02 (stejl: næsten deterministisk); **M4** a=1.3, slip=0.15 (mange sjuskefejl).

## baseline · real — 900 elever, 450.000 svar, bank 1011 opgaver

| profil | elever | svar | abs(e) median | abs(e) p90 | bias | konv. median | aldrig konv. | udsving | fast lavt | fast højt | kollaps | store fald/elev | rigtige | for let | passende | for svær | uden for nær-tier | gentagelser |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A fagligt stærk | 100 | 50000 | 1.54 | 8.48 | -2.94 | 94 | 0.30 | 1.20 | 0.39 | 0 | 0 | 0.36 | 0.85 | 0.76 | 0.10 | 0.14 | 0.57 | 0 |
| B fagligt udfordret | 100 | 50000 | 3.76 | 7.32 | -4.06 | 34 | 0.16 | 0.12 | 0.77 | 0 | 0.54 | 0.89 | 0.31 | 0.05 | 0.04 | 0.91 | 0.86 | 0 |
| C gradvis fremgang | 100 | 50000 | 18.08 | 21.30 | -17.67 | 30 | 0.40 | 0.69 | 1 | 0 | 0.98 | 0.78 | 0.44 | 0.20 | 0.06 | 0.74 | 0.86 | 0 |
| D faglig tilbagegang | 100 | 50000 | 8.42 | 12.93 | -6.17 | 35 | 0.41 | 1.87 | 0.93 | 0 | 0.68 | 0.40 | 0.55 | 0.34 | 0.11 | 0.55 | 0.78 | 0 |
| F ustabil | 100 | 50000 | 12.29 | 17.63 | -11.82 | 16 | 0.49 | 1.17 | 1 | 0 | 0.73 | 0.56 | 0.52 | 0.33 | 0.11 | 0.56 | 0.82 | 0 |
| G tilbagevendende (−1.500 efter pause) | 100 | 50000 | 8.46 | 14.25 | -8.54 | 50 | 0.29 | 1.47 | 1 | 0 | 0.85 | 0.59 | 0.49 | 0.28 | 0.07 | 0.65 | 0.82 | 0 |
| K kontrol: fast evne, ingen støj | 100 | 50000 | 10.92 | 18.43 | -9.98 | 19 | 0.29 | 1.11 | 0.89 | 0 | 0.69 | 0.67 | 0.45 | 0.40 | 0.11 | 0.49 | 0.73 | 0 |
| T tvillinger: alle evne 5.000 | 100 | 50000 | 16.79 | 16.84 | -14.48 | 48 | 0.50 | 2.05 | 1 | 0 | 0.99 | 0.47 | 0.49 | 0.30 | 0.06 | 0.64 | 0.86 | 0 |

Gætter (E):

| kørsel | slutniveau median | slut p90 | slut maks | maks. stigning p90 | maks. stigning maks | maks. efter 20 % p90 | > 1.000 ved slut | slutter over start | rigtige |
|---|---|---|---|---|---|---|---|---|---|
| baseline · real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |

Pr. startniveau (abs(e) median / konvergens median / andel aldrig):

| profil | kl3 (start 143) | kl5 (start 3000) | kl7 (start 5857) | kl9 (start 9286) | ingen (start 143) |
|---|---|---|---|---|---|
| A | 5.16 / 474 / 0.70 | 0.78 / 250 / 0.05 | 0.42 / 59 / 0.10 | 0.85 / 6 / 0 | 6.55 / 466 / 0.65 |
| B | 5.19 / 10 / 0.50 | 3.23 / 12 / 0 | 4.33 / 77 / 0 | 3.52 / 234 / 0 | 2.64 / 1 / 0.30 |
| C | 19.21 / – / 1 | 18.94 / 1 / 0 | 18 / 26 / 0 | 15.52 / 140 / 0 | 17.39 / – / 1 |
| D | 11.03 / – / 1 | 6.05 / 178 / 0.05 | 2.10 / 1 / 0 | 1.91 / 37 / 0 | 12.12 / – / 1 |
| F | 14.05 / – / 1 | 12.28 / 2 / 0.45 | 10 / 7 / 0 | 6.67 / 60 / 0 | 14.47 / – / 1 |
| G | 10.37 / 150 / 0.60 | 7.32 / 150 / 0 | 7.15 / 11 / 0 | 3.88 / 72 / 0 | 12.52 / 150 / 0.85 |
| K | 12.74 / 377 / 0.70 | 8.03 / 99 / 0 | 13.26 / 3 / 0 | 8.53 / 26 / 0 | 11.51 / 345 / 0.75 |
| T | 16.84 / – / 1 | 16.79 / 48 / 0.50 | 15.70 / 9 / 0 | 8.75 / 72 / 0 | 16.84 / – / 1 |

Tilpasning:

| profil | middel abs(e) under ændring | genfinding median | genfinding p90 | aldrig genfundet |
|---|---|---|---|---|
| C gradvis fremgang | 11.25 | – | – | 1 |
| D faglig tilbagegang | 4.31 | 124 | – | 0.43 |
| G tilbagevendende (−1.500 efter pause) | 3.26 | 89 | – | 0.30 |

## baseline · ample — 900 elever, 450.000 svar, bank 35000 opgaver

| profil | elever | svar | abs(e) median | abs(e) p90 | bias | konv. median | aldrig konv. | udsving | fast lavt | fast højt | kollaps | store fald/elev | rigtige | for let | passende | for svær | uden for nær-tier | gentagelser |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A fagligt stærk | 100 | 50000 | 0.43 | 8.47 | -2.38 | 177 | 0.21 | 1.16 | 0.17 | 0 | 0 | 0.35 | 0.86 | 0.52 | 0.48 | 0 | 0 | 0 |
| B fagligt udfordret | 100 | 50000 | 0.23 | 0.54 | -0.03 | 35 | 0 | 0.29 | 0 | 0 | 0 | 0.89 | 0.70 | 0.02 | 0.87 | 0.11 | 0 | 0 |
| C gradvis fremgang | 100 | 50000 | 0.68 | 1.14 | -0.69 | 98 | 0 | 1.24 | 0 | 0 | 0 | 0.77 | 0.83 | 0.29 | 0.65 | 0.06 | 0 | 0 |
| D faglig tilbagegang | 100 | 50000 | 0.25 | 0.65 | 0.09 | 119 | 0 | 0.34 | 0 | 0 | 0 | 0.39 | 0.73 | 0.23 | 0.66 | 0.12 | 0 | 0 |
| F ustabil | 100 | 50000 | 0.62 | 5.58 | -1.66 | 56 | 0.15 | 0.70 | 0.15 | 0 | 0 | 0.57 | 0.78 | 0.45 | 0.52 | 0.03 | 0 | 0 |
| G tilbagevendende (−1.500 efter pause) | 100 | 50000 | 0.22 | 0.55 | -0.05 | 114 | 0 | 0.29 | 0 | 0 | 0 | 0.57 | 0.74 | 0.17 | 0.73 | 0.10 | 0 | 0 |
| K kontrol: fast evne, ingen støj | 100 | 50000 | 0.12 | 0.22 | -0.21 | 64 | 0 | 0.19 | 0 | 0 | 0 | 0.73 | 0.80 | 0.21 | 0.78 | 0.01 | 0 | 0 |
| T tvillinger: alle evne 5.000 | 100 | 50000 | 0.23 | 0.56 | -0.05 | 75 | 0 | 0.30 | 0 | 0 | 0 | 0.52 | 0.79 | 0.24 | 0.73 | 0.03 | 0 | 0 |

Gætter (E):

| kørsel | slutniveau median | slut p90 | slut maks | maks. stigning p90 | maks. stigning maks | maks. efter 20 % p90 | > 1.000 ved slut | slutter over start | rigtige |
|---|---|---|---|---|---|---|---|---|---|
| baseline · ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |

Pr. startniveau (abs(e) median / konvergens median / andel aldrig):

| profil | kl3 (start 143) | kl5 (start 3000) | kl7 (start 5857) | kl9 (start 9286) | ingen (start 143) |
|---|---|---|---|---|---|
| A | 4.95 / 458 / 0.50 | 0.24 / 246 / 0 | 0.21 / 59 / 0 | 0.21 / 4 / 0 | 6.44 / 454 / 0.55 |
| B | 0.23 / 27 / 0 | 0.23 / 12 / 0 | 0.22 / 70 / 0 | 0.26 / 184 / 0 | 0.23 / 4 / 0 |
| C | 0.73 / 242 / 0 | 0.59 / 1 / 0 | 0.74 / 25 / 0 | 0.63 / 111 / 0 | 0.71 / 195 / 0 |
| D | 0.21 / 218 / 0 | 0.27 / 119 / 0 | 0.24 / 1 / 0 | 0.29 / 37 / 0 | 0.25 / 235 / 0 |
| F | 1.78 / 323 / 0.30 | 0.49 / 15 / 0.05 | 0.36 / 5 / 0 | 0.37 / 60 / 0 | 2.41 / 348 / 0.40 |
| G | 0.26 / 180 / 0 | 0.21 / 73 / 0 | 0.20 / 10 / 0 | 0.23 / 66 / 0 | 0.21 / 182 / 0 |
| K | 0.10 / 178 / 0 | 0.11 / 99 / 0 | 0.13 / 3 / 0 | 0.14 / 26 / 0 | 0.09 / 261 / 0 |
| T | 0.23 / 263 / 0 | 0.22 / 48 / 0 | 0.21 / 4 / 0 | 0.24 / 70 / 0 | 0.26 / 268 / 0 |

Tilpasning:

| profil | middel abs(e) under ændring | genfinding median | genfinding p90 | aldrig genfundet |
|---|---|---|---|---|
| C gradvis fremgang | 1.63 | – | – | 1 |
| D faglig tilbagegang | 2.30 | 0 | 7 | 0 |
| G tilbagevendende (−1.500 efter pause) | 4.17 | 43 | 64 | 0 |

## Alternative svarmodeller — 8 konfigurationer, 100 elever/profil, 500 svar

**abs(e) median**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 1.54 | 3.76 | 18.08 | 8.42 | 12.29 | 8.46 |
| model M2 · real | 1.43 | 2.99 | 17.10 | 7.89 | 11.64 | 7.72 |
| model M3 · real | 1.16 | 4.12 | 18.49 | 7.83 | 12.60 | 8.53 |
| model M4 · real | 4.14 | 3.43 | 17.90 | 9.20 | 12.58 | 8.85 |
| model M1 · ample | 0.43 | 0.23 | 0.68 | 0.25 | 0.62 | 0.22 |
| model M2 · ample | 0.67 | 0.33 | 1.37 | 0.49 | 1.07 | 0.32 |
| model M3 · ample | 0.26 | 0.16 | 0.33 | 0.17 | 0.32 | 0.16 |
| model M4 · ample | 1.95 | 0.27 | 1.48 | 0.32 | 1.89 | 0.28 |

**bias**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | -2.94 | -4.06 | -17.67 | -6.17 | -11.82 | -8.54 |
| model M2 · real | -3.06 | -3.30 | -16.60 | -5.73 | -11.38 | -7.88 |
| model M3 · real | -2.24 | -4.42 | -18.08 | -6.03 | -11.73 | -8.60 |
| model M4 · real | -6.51 | -3.75 | -17.61 | -7.11 | -12.77 | -9 |
| model M1 · ample | -2.38 | -0.03 | -0.69 | 0.09 | -1.66 | -0.05 |
| model M2 · ample | -2.22 | 0.04 | -1.40 | 0.41 | -1.85 | -0.04 |
| model M3 · ample | -1.68 | -0.03 | -0.33 | 0.01 | -1.14 | -0.03 |
| model M4 · ample | -5.63 | -0.03 | -2.26 | -0.01 | -4.28 | -0.27 |

**konv. median**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 94 | 34 | 30 | 35 | 16 | 50 |
| model M2 · real | 86 | 52 | 47 | 74 | 20 | 114 |
| model M3 · real | 186 | 30 | 23 | 30 | 12 | 53 |
| model M4 · real | 61 | 39 | 28 | 31 | 18 | 40 |
| model M1 · ample | 177 | 35 | 98 | 119 | 56 | 114 |
| model M2 · ample | 150 | 59 | 110 | 127 | 69 | 149 |
| model M3 · ample | 186 | 28 | 79 | 110 | 75 | 103 |
| model M4 · ample | 112 | 48 | 33 | 155 | 18 | 135 |

**aldrig konv.**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 0.30 | 0.16 | 0.40 | 0.41 | 0.49 | 0.29 |
| model M2 · real | 0.37 | 0.14 | 0.40 | 0.40 | 0.49 | 0.25 |
| model M3 · real | 0.15 | 0.03 | 0.39 | 0.40 | 0.49 | 0.23 |
| model M4 · real | 0.55 | 0.18 | 0.41 | 0.53 | 0.49 | 0.40 |
| model M1 · ample | 0.21 | 0 | 0 | 0 | 0.15 | 0 |
| model M2 · ample | 0.27 | 0 | 0.12 | 0 | 0.20 | 0 |
| model M3 · ample | 0.12 | 0 | 0 | 0 | 0.09 | 0 |
| model M4 · ample | 0.45 | 0 | 0.32 | 0 | 0.39 | 0.02 |

**udsving**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 1.20 | 0.12 | 0.69 | 1.87 | 1.17 | 1.47 |
| model M2 · real | 1.06 | 0.12 | 0.77 | 1.95 | 1.14 | 1.42 |
| model M3 · real | 1.19 | 0.12 | 0.73 | 1.90 | 1.28 | 1.49 |
| model M4 · real | 1.04 | 0.10 | 0.51 | 1.80 | 0.99 | 1.22 |
| model M1 · ample | 1.16 | 0.29 | 1.24 | 0.34 | 0.70 | 0.29 |
| model M2 · ample | 1.11 | 0.35 | 1.23 | 0.57 | 0.71 | 0.37 |
| model M3 · ample | 1.10 | 0.22 | 1.22 | 0.23 | 0.62 | 0.22 |
| model M4 · ample | 1.04 | 0.31 | 1.35 | 0.43 | 0.71 | 0.39 |

**fast lavt**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 0.39 | 0.77 | 1 | 0.93 | 1 | 1 |
| model M2 · real | 0.48 | 0.66 | 1 | 0.93 | 1 | 1 |
| model M3 · real | 0.27 | 0.86 | 1 | 0.89 | 1 | 1 |
| model M4 · real | 0.72 | 0.72 | 1 | 0.95 | 1 | 1 |
| model M1 · ample | 0.17 | 0 | 0 | 0 | 0.15 | 0 |
| model M2 · ample | 0.17 | 0 | 0.14 | 0 | 0.24 | 0 |
| model M3 · ample | 0.08 | 0 | 0 | 0 | 0.07 | 0 |
| model M4 · ample | 0.45 | 0 | 0.35 | 0 | 0.48 | 0 |

**kollaps**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 0 | 0.54 | 0.98 | 0.68 | 0.73 | 0.85 |
| model M2 · real | 0 | 0.46 | 0.96 | 0.71 | 0.72 | 0.85 |
| model M3 · real | 0 | 0.58 | 0.99 | 0.62 | 0.73 | 0.81 |
| model M4 · real | 0 | 0.50 | 1 | 0.79 | 0.79 | 0.90 |
| model M1 · ample | 0 | 0 | 0 | 0 | 0 | 0 |
| model M2 · ample | 0 | 0 | 0 | 0 | 0 | 0 |
| model M3 · ample | 0 | 0 | 0 | 0 | 0 | 0 |
| model M4 · ample | 0 | 0 | 0 | 0 | 0 | 0 |

**passende**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 0.10 | 0.04 | 0.06 | 0.11 | 0.11 | 0.07 |
| model M2 · real | 0.11 | 0.03 | 0.05 | 0.09 | 0.11 | 0.06 |
| model M3 · real | 0.12 | 0.04 | 0.07 | 0.11 | 0.11 | 0.07 |
| model M4 · real | 0.09 | 0.04 | 0.05 | 0.10 | 0.11 | 0.06 |
| model M1 · ample | 0.48 | 0.87 | 0.65 | 0.66 | 0.52 | 0.73 |
| model M2 · ample | 0.43 | 0.79 | 0.25 | 0.46 | 0.38 | 0.63 |
| model M3 · ample | 0.52 | 0.88 | 0.81 | 0.77 | 0.61 | 0.76 |
| model M4 · ample | 0.36 | 0.84 | 0.29 | 0.55 | 0.33 | 0.65 |

**rigtige**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| model M1 · real | 0.85 | 0.31 | 0.44 | 0.55 | 0.52 | 0.49 |
| model M2 · real | 0.84 | 0.32 | 0.47 | 0.54 | 0.52 | 0.49 |
| model M3 · real | 0.86 | 0.31 | 0.43 | 0.56 | 0.52 | 0.50 |
| model M4 · real | 0.82 | 0.31 | 0.42 | 0.52 | 0.49 | 0.46 |
| model M1 · ample | 0.86 | 0.70 | 0.83 | 0.73 | 0.78 | 0.74 |
| model M2 · ample | 0.86 | 0.69 | 0.82 | 0.73 | 0.77 | 0.73 |
| model M3 · ample | 0.87 | 0.70 | 0.83 | 0.73 | 0.79 | 0.74 |
| model M4 · ample | 0.84 | 0.70 | 0.82 | 0.74 | 0.76 | 0.74 |

**Gætter (E)**

| kørsel | slutniveau median | slut p90 | slut maks | maks. stigning p90 | maks. stigning maks | maks. efter 20 % p90 | > 1.000 ved slut | slutter over start | rigtige |
|---|---|---|---|---|---|---|---|---|---|
| model M1 · real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M2 · real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M3 · real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M4 · real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M1 · ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M2 · ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M3 · ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| model M4 · ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |

## Opgavebanker — 7 konfigurationer, 100 elever/profil, 500 svar

**abs(e) median**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 1.54 | 3.76 | 18.08 | 8.42 | 12.29 | 8.46 |
| bank uniform | 1.04 | 0.90 | 1.49 | 0.35 | 1.55 | 0.26 |
| bank sparse | 4.81 | 0.90 | 1.66 | 0.64 | 1.58 | 0.44 |
| bank mixed | 1.50 | 1.29 | 1.90 | 0.33 | 2.10 | 0.34 |
| bank small | 11.01 | 4.50 | 15.70 | 9.54 | 10.93 | 8.04 |
| bank ample | 0.43 | 0.23 | 0.68 | 0.25 | 0.62 | 0.22 |
| bank empty | – | – | – | – | – | – |

**bias**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | -2.94 | -4.06 | -17.67 | -6.17 | -11.82 | -8.54 |
| bank uniform | -2.77 | -1.14 | -1.53 | 0.36 | -2.36 | -0.20 |
| bank sparse | -5.04 | -1.14 | -1.80 | 2.08 | -2 | 0.76 |
| bank mixed | -3.71 | -1.54 | -2.02 | 0.16 | -3.20 | -0.43 |
| bank small | -10.52 | -1.47 | -13.41 | -0.93 | -9.29 | -2.86 |
| bank ample | -2.38 | -0.03 | -0.69 | 0.09 | -1.66 | -0.05 |
| bank empty | – | – | – | – | – | – |

**konv. median**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 94 | 34 | 30 | 35 | 16 | 50 |
| bank uniform | 191 | 37 | 101 | 119 | 49 | 114 |
| bank sparse | 11 | 37 | 99 | 163 | 49 | 129 |
| bank mixed | 98 | 39 | 73 | 123 | 41 | 112 |
| bank small | 6 | 17 | 41 | 16 | 8 | 10 |
| bank ample | 177 | 35 | 98 | 119 | 56 | 114 |
| bank empty | – | – | – | – | – | – |

**aldrig konv.**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 0.30 | 0.16 | 0.40 | 0.41 | 0.49 | 0.29 |
| bank uniform | 0.22 | 0 | 0 | 0 | 0.20 | 0 |
| bank sparse | 0.74 | 0 | 0.02 | 0 | 0.25 | 0.10 |
| bank mixed | 0.32 | 0 | 0.14 | 0 | 0.28 | 0 |
| bank small | 0.79 | 0.42 | 0.42 | 0.63 | 0.64 | 0.71 |
| bank ample | 0.21 | 0 | 0 | 0 | 0.15 | 0 |
| bank empty | 1 | 1 | 1 | 1 | 1 | 1 |

**udsving**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 1.20 | 0.12 | 0.69 | 1.87 | 1.17 | 1.47 |
| bank uniform | 1.14 | 0.39 | 1.19 | 0.31 | 0.63 | 0.19 |
| bank sparse | 0.89 | 0.39 | 0.94 | 0.49 | 0.63 | 0.26 |
| bank mixed | 1.12 | 0.48 | 1.19 | 0.34 | 0.66 | 0.22 |
| bank small | 0 | 0 | 0 | 0 | 0 | 0 |
| bank ample | 1.16 | 0.29 | 1.24 | 0.34 | 0.70 | 0.29 |
| bank empty | 0 | 0 | 0 | 0 | 0 | 0 |

**fast lavt**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 0.39 | 0.77 | 1 | 0.93 | 1 | 1 |
| bank uniform | 0.17 | 0.33 | 0.22 | 0 | 0.40 | 0 |
| bank sparse | 0.94 | 0.33 | 0.65 | 0 | 0.37 | 0 |
| bank mixed | 0.29 | 0.51 | 0.47 | 0.01 | 0.70 | 0.03 |
| bank small | 0.72 | 0.58 | 0.93 | 0.45 | 0.82 | 0.59 |
| bank ample | 0.17 | 0 | 0 | 0 | 0.15 | 0 |
| bank empty | 0 | 0 | 0 | 0 | 0 | 0 |

**kollaps**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 0 | 0.54 | 0.98 | 0.68 | 0.73 | 0.85 |
| bank uniform | 0 | 0.09 | 0 | 0 | 0 | 0 |
| bank sparse | 0 | 0.09 | 0 | 0 | 0 | 0 |
| bank mixed | 0 | 0.17 | 0 | 0 | 0 | 0 |
| bank small | 0 | 0.36 | 0.44 | 0.13 | 0.40 | 0.32 |
| bank ample | 0 | 0 | 0 | 0 | 0 | 0 |
| bank empty | 0 | 0 | 0 | 0 | 0 | 0 |

**passende**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 0.10 | 0.04 | 0.06 | 0.11 | 0.11 | 0.07 |
| bank uniform | 0.16 | 0.24 | 0.58 | 0.43 | 0.19 | 0.31 |
| bank sparse | 0.08 | 0.24 | 0.44 | 0.30 | 0.13 | 0.26 |
| bank mixed | 0.14 | 0.22 | 0.49 | 0.41 | 0.16 | 0.29 |
| bank small | 0.05 | 0.03 | 0.05 | 0.03 | 0.04 | 0.04 |
| bank ample | 0.48 | 0.87 | 0.65 | 0.66 | 0.52 | 0.73 |
| bank empty | 0 | 0 | 0 | 0 | 0 | 0 |

**rigtige**

| konfiguration | A | B | C | D | F | G |
|---|---|---|---|---|---|---|
| bank real | 0.85 | 0.31 | 0.44 | 0.55 | 0.52 | 0.49 |
| bank uniform | 0.86 | 0.59 | 0.82 | 0.73 | 0.77 | 0.73 |
| bank sparse | 0.83 | 0.59 | 0.81 | 0.75 | 0.77 | 0.74 |
| bank mixed | 0.86 | 0.54 | 0.82 | 0.73 | 0.76 | 0.73 |
| bank small | 0.70 | 0.30 | 0.43 | 0.44 | 0.45 | 0.42 |
| bank ample | 0.86 | 0.70 | 0.83 | 0.73 | 0.78 | 0.74 |
| bank empty | 0 | 0 | 0 | 0 | 0 | 0 |

**Gætter (E)**

| kørsel | slutniveau median | slut p90 | slut maks | maks. stigning p90 | maks. stigning maks | maks. efter 20 % p90 | > 1.000 ved slut | slutter over start | rigtige |
|---|---|---|---|---|---|---|---|---|---|
| bank real | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| bank uniform | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| bank sparse | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| bank mixed | 1 | 1 | 31 | 150 | 150 | 3104 | 0 | 0 | 0.16 |
| bank small | 1 | 2361 | 3973 | 150 | 343 | 3537 | 0.20 | 0 | 0.25 |
| bank ample | 1 | 16 | 61 | 150 | 343 | 3537 | 0 | 0 | 0.25 |
| bank empty | 3000 | 9286 | 9286 | 0 | 0 | 0 | 0.60 | 0 | 0 |

