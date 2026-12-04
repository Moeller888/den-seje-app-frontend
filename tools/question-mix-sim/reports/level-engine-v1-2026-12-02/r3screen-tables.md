# r3screen: tabeller og mekanisk dom (T1–T11, R3-KRITERIER.md)

Genereret af `level-engine-r3-report.mjs` fra partfilerne. Én tabel pr. politik × scenarie; E er gætteren (slut/maks. i egne kolonner).

## Dom pr. politik

| Politik | Scenarier | Krav bestået | Dom |
|---|---|---|---|
| R3-A adaptiv fold | 12 | 79/130 | **består ikke** |
| R3-B retningsvægt | 12 | 96/130 | **består ikke** |
| R3-C gentagelseskontrol | 12 | 68/130 | **består ikke** |
| baseline (v1) | 2 | 8/22 | reference |

### Fejl: R3-A adaptiv fold

| Scenarie | Krav | Profiler | Værdier |
|---|---|---|---|
| real · M1 · S1 | T3 | H | H abs(e) 2,55 |
| real · M1 · S1 | T6 | C, F, H | C for lavt 0,3; F for lavt 0,23; H for lavt 0,13 |
| real · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,44; C ekstremt svære 0,33; D ekstremt svære 0,18; F ekstremt svære 0,23; G ekstremt svære 0,18; H ekstremt svære 0,27 |
| real · M1 · S1 | T8 | H | H aldrig genfundet 0,37 |
| real · M1 + hukommelse 0,5 · S1 | T4 | E | E slut 1, > 1.000 0, maks. p90 1026 |
| real · M1 + hukommelse 0,5 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,45; C ekstremt svære 0,34; D ekstremt svære 0,18; F ekstremt svære 0,21; G ekstremt svære 0,26; H ekstremt svære 0,26 |
| real · M1 + hukommelse 0,5 · S1 | T8 | H | H aldrig genfundet 0,13 |
| gap · M1 · S1 | T2 | A, C, D, F, G, H | A frosset 0,43; C frosset 0,67; D frosset 0,67; F frosset 0,4; G frosset 0,4; H frosset 0,87 |
| gap · M1 · S1 | T3 | A, D | A abs(e) 6,35; D abs(e) 4,38 |
| gap · M1 · S1 | T4 | E | E slut 1, > 1.000 0, maks. p90 2096 |
| gap · M1 · S1 | T5 | D, G | D for højt 0,57, bias 3,49; G for højt 0,17, bias 1,02 |
| gap · M1 · S1 | T6 | A, C, F, H | A for lavt 0,57; C for lavt 1; F for lavt 0,37; H for lavt 0,97 |
| gap · M1 · S1 | T7 | C, D | C ekstremt svære 0,26; D ekstremt svære 0,27 |
| gap · M1 · S1 | T8 | D, G, H | D aldrig genfundet 0,6; G aldrig genfundet 0,3; H aldrig genfundet 1 |
| gap · M1 · S1 | T10 | B, E | B nye 0,22; E nye 0,13 |
| multigap · M1 · S1 | T2 | C, D, F, H | C frosset 0,37; D frosset 0,13; F frosset 0,07; H frosset 0,27 |
| multigap · M1 · S1 | T6 | C, H | C for lavt 0,7; H for lavt 0,43 |
| multigap · M1 · S1 | T8 | H | H aldrig genfundet 0,57 |
| multigap · M1 · S1 | T10 | E | E nye 0,12 |
| small · M1 · S1 | T2 | B | B frosset 0,07 |
| small · M1 · S1 | T3 | C, H | C abs(e) 4,53; H abs(e) 5,92 |
| small · M1 · S1 | T4 | E | E slut 1, > 1.000 0, maks. p90 3056 |
| small · M1 · S1 | T6 | A, C, F, H | A for lavt 0,4; C for lavt 1; F for lavt 0,77; H for lavt 1 |
| small · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,7; C ekstremt svære 0,52; D ekstremt svære 0,5; F ekstremt svære 0,48; G ekstremt svære 0,54; H ekstremt svære 0,51 |
| small · M1 · S1 | T8 | C, H | C løbende abs(e) 4,05, forsinkelse 431; H aldrig genfundet 1 |
| real · M1 · S2 | T3 | H | H abs(e) 2,57 |
| real · M1 · S2 | T4 | E | E slut 1, > 1.000 0, maks. p90 1164 |
| real · M1 · S2 | T6 | C, F, H | C for lavt 0,2; F for lavt 0,17; H for lavt 0,2 |
| real · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,4; C ekstremt svære 0,32; D ekstremt svære 0,22; F ekstremt svære 0,2; G ekstremt svære 0,22; H ekstremt svære 0,24 |
| real · M1 · S2 | T8 | H | H aldrig genfundet 0,43 |
| real · M1 + hukommelse 0,5 · S2 | T4 | E | E slut 3, > 1.000 0, maks. p90 1196 |
| real · M1 + hukommelse 0,5 · S2 | T6 | C | C for lavt 0,2 |
| real · M1 + hukommelse 0,5 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,4; C ekstremt svære 0,32; D ekstremt svære 0,22; F ekstremt svære 0,21; G ekstremt svære 0,25; H ekstremt svære 0,22 |
| gap · M1 · S2 | T2 | A, C, D, F, G, H | A frosset 0,37; C frosset 0,6; D frosset 0,7; F frosset 0,57; G frosset 0,57; H frosset 0,97 |
| gap · M1 · S2 | T3 | D, H | D abs(e) 4,83; H abs(e) 3,97 |
| gap · M1 · S2 | T4 | E | E slut 1, > 1.000 0, maks. p90 2856 |
| gap · M1 · S2 | T5 | D, G | D for højt 0,57, bias 3,88; G for højt 0,3, bias 1,2 |
| gap · M1 · S2 | T6 | A, C, F, H | A for lavt 0,47; C for lavt 0,93; F for lavt 0,47; H for lavt 1 |
| gap · M1 · S2 | T7 | D, G | D ekstremt svære 0,3; G ekstremt svære 0,27 |
| gap · M1 · S2 | T8 | D, G, H | D aldrig genfundet 0,6; G aldrig genfundet 0,53; H aldrig genfundet 1 |
| gap · M1 · S2 | T10 | B, E | B nye 0,23; E nye 0,14 |
| multigap · M1 · S2 | T2 | C, D, F, H | C frosset 0,47; D frosset 0,07; F frosset 0,23; H frosset 0,27 |
| multigap · M1 · S2 | T6 | C, F, H | C for lavt 0,67; F for lavt 0,27; H for lavt 0,4 |
| multigap · M1 · S2 | T8 | H | H aldrig genfundet 0,53 |
| multigap · M1 · S2 | T10 | E | E nye 0,12 |
| small · M1 · S2 | T2 | B | B frosset 0,1 |
| small · M1 · S2 | T3 | C, F, H | C abs(e) 4,7; F abs(e) 3,01; H abs(e) 5,99 |
| small · M1 · S2 | T4 | E | E slut 1, > 1.000 0, maks. p90 3697 |
| small · M1 · S2 | T6 | A, C, F, H | A for lavt 0,4; C for lavt 1; F for lavt 0,73; H for lavt 1 |
| small · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,68; C ekstremt svære 0,51; D ekstremt svære 0,5; F ekstremt svære 0,48; G ekstremt svære 0,5; H ekstremt svære 0,49 |
| small · M1 · S2 | T8 | C, H | C løbende abs(e) 4,27, forsinkelse 455; H aldrig genfundet 1 |

### Fejl: R3-B retningsvægt

| Scenarie | Krav | Profiler | Værdier |
|---|---|---|---|
| real · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,41; C ekstremt svære 0,26; D ekstremt svære 0,18; F ekstremt svære 0,21; G ekstremt svære 0,19; H ekstremt svære 0,21 |
| real · M1 + hukommelse 0,5 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,43; C ekstremt svære 0,28; D ekstremt svære 0,19; F ekstremt svære 0,18; G ekstremt svære 0,28; H ekstremt svære 0,23 |
| gap · M1 · S1 | T2 | C, D, G, H | C frosset 0,33; D frosset 0,57; G frosset 0,33; H frosset 0,33 |
| gap · M1 · S1 | T3 | D | D abs(e) 4,22 |
| gap · M1 · S1 | T5 | D, G | D for højt 0,6, bias 3,36; G for højt 0,3, bias 1,26 |
| gap · M1 · S1 | T6 | C, F, H | C for lavt 0,93; F for lavt 0,33; H for lavt 0,93 |
| gap · M1 · S1 | T7 | C, D | C ekstremt svære 0,28; D ekstremt svære 0,3 |
| gap · M1 · S1 | T8 | D, G, H | D aldrig genfundet 0,6; G aldrig genfundet 0,3; H aldrig genfundet 1 |
| gap · M1 · S1 | T10 | B, E | B nye 0,21; E nye 0,12 |
| multigap · M1 · S1 | T6 | C | C for lavt 0,6 |
| multigap · M1 · S1 | T10 | E | E nye 0,12 |
| small · M1 · S1 | T3 | H | H abs(e) 3,22 |
| small · M1 · S1 | T4 | E | E slut 11, > 1.000 0, maks. p90 1430 |
| small · M1 · S1 | T6 | C, H | C for lavt 0,4; H for lavt 0,5 |
| small · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,66; C ekstremt svære 0,51; D ekstremt svære 0,49; F ekstremt svære 0,47; G ekstremt svære 0,54; H ekstremt svære 0,5 |
| small · M1 · S1 | T8 | H | H aldrig genfundet 0,97 |
| real · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,35; C ekstremt svære 0,25; D ekstremt svære 0,22; F ekstremt svære 0,16; G ekstremt svære 0,22; H ekstremt svære 0,21 |
| real · M1 + hukommelse 0,5 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,34; C ekstremt svære 0,26; D ekstremt svære 0,22; F ekstremt svære 0,2; G ekstremt svære 0,25; H ekstremt svære 0,2 |
| gap · M1 · S2 | T2 | C, D, F, G, H | C frosset 0,53; D frosset 0,47; F frosset 0,2; G frosset 0,37; H frosset 0,4 |
| gap · M1 · S2 | T3 | H | H abs(e) 3,64 |
| gap · M1 · S2 | T4 | E | E slut 1, > 1.000 0, maks. p90 1131 |
| gap · M1 · S2 | T5 | D, G | D for højt 0,5, bias 3,09; G for højt 0,33, bias 1,2 |
| gap · M1 · S2 | T6 | C, F, H | C for lavt 0,93; F for lavt 0,5; H for lavt 0,97 |
| gap · M1 · S2 | T7 | C, D, G, H | C ekstremt svære 0,27; D ekstremt svære 0,29; G ekstremt svære 0,29; H ekstremt svære 0,27 |
| gap · M1 · S2 | T8 | D, G, H | D aldrig genfundet 0,5; G aldrig genfundet 0,43; H aldrig genfundet 1 |
| gap · M1 · S2 | T10 | B, E | B nye 0,22; E nye 0,13 |
| multigap · M1 · S2 | T2 | C | C frosset 0,17 |
| multigap · M1 · S2 | T6 | C | C for lavt 0,53 |
| multigap · M1 · S2 | T10 | E | E nye 0,12 |
| small · M1 · S2 | T3 | H | H abs(e) 3,17 |
| small · M1 · S2 | T4 | E | E slut 11, > 1.000 0, maks. p90 1703 |
| small · M1 · S2 | T6 | C, F, H | C for lavt 0,27; F for lavt 0,23; H for lavt 0,43 |
| small · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,65; C ekstremt svære 0,51; D ekstremt svære 0,51; F ekstremt svære 0,48; G ekstremt svære 0,5; H ekstremt svære 0,49 |
| small · M1 · S2 | T8 | H | H aldrig genfundet 0,97 |

### Fejl: R3-C gentagelseskontrol

| Scenarie | Krav | Profiler | Værdier |
|---|---|---|---|
| real · M1 · S1 | T2 | C, D, F, G, H | C frosset 0,73; D frosset 0,33; F frosset 0,43; G frosset 0,17; H frosset 0,63 |
| real · M1 · S1 | T3 | C, D, F, H | C abs(e) 7,37; D abs(e) 2,17; F abs(e) 3,45; H abs(e) 6,99 |
| real · M1 · S1 | T5 | D, G | D for højt 0,53, bias 3,07; G for højt 0,37, bias 1,37 |
| real · M1 · S1 | T6 | B, C, F, H | B for lavt 0,13; C for lavt 1; F for lavt 0,73; H for lavt 1 |
| real · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,89; C ekstremt svære 0,77; D ekstremt svære 0,57; F ekstremt svære 0,62; G ekstremt svære 0,65; H ekstremt svære 0,77 |
| real · M1 · S1 | T8 | C, D, G, H | C løbende abs(e) 5,43, forsinkelse 528; D aldrig genfundet 0,67; G aldrig genfundet 0,43; H aldrig genfundet 1 |
| real · M1 + hukommelse 0,5 · S1 | T2 | C, D, F, G, H | C frosset 0,8; D frosset 0,6; F frosset 0,4; G frosset 0,37; H frosset 0,6 |
| real · M1 + hukommelse 0,5 · S1 | T3 | C, D, F, H | C abs(e) 7,23; D abs(e) 3,33; F abs(e) 2,85; H abs(e) 6,72 |
| real · M1 + hukommelse 0,5 · S1 | T5 | D, G | D for højt 0,77, bias 3,58; G for højt 0,5, bias 2,03 |
| real · M1 + hukommelse 0,5 · S1 | T6 | B, C, F, H | B for lavt 0,13; C for lavt 1; F for lavt 0,67; H for lavt 1 |
| real · M1 + hukommelse 0,5 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,89; C ekstremt svære 0,77; D ekstremt svære 0,58; F ekstremt svære 0,61; G ekstremt svære 0,66; H ekstremt svære 0,77 |
| real · M1 + hukommelse 0,5 · S1 | T8 | C, D, G, H | C løbende abs(e) 5,29, forsinkelse 511; D aldrig genfundet 0,87; G aldrig genfundet 0,57; H aldrig genfundet 1 |
| gap · M1 · S1 | T2 | C, D, F, G, H | C frosset 0,5; D frosset 0,63; F frosset 0,1; G frosset 0,33; H frosset 0,27 |
| gap · M1 · S1 | T3 | C, D, H | C abs(e) 3,08; D abs(e) 4,67; H abs(e) 4,1 |
| gap · M1 · S1 | T5 | D, G | D for højt 0,6, bias 3,7; G for højt 0,3, bias 1,16 |
| gap · M1 · S1 | T6 | C, F, H | C for lavt 0,93; F for lavt 0,87; H for lavt 0,93 |
| gap · M1 · S1 | T7 | B, D | B ekstremt svære 0,28; D ekstremt svære 0,32 |
| gap · M1 · S1 | T8 | D, G, H | D aldrig genfundet 0,63; G aldrig genfundet 0,33; H aldrig genfundet 1 |
| multigap · M1 · S1 | T3 | H | H abs(e) 3,42 |
| multigap · M1 · S1 | T6 | C, F, H | C for lavt 0,77; F for lavt 0,7; H for lavt 0,37 |
| multigap · M1 · S1 | T7 | B | B ekstremt svære 0,43 |
| multigap · M1 · S1 | T8 | H | H aldrig genfundet 0,8 |
| small · M1 · S1 | T2 | A, B, C, D, F, G, H | A frosset 0,73; B frosset 0,33; C frosset 1; D frosset 0,5; F frosset 0,87; G frosset 0,4; H frosset 1 |
| small · M1 · S1 | T3 | A, C, F, H | A abs(e) 6,73; C abs(e) 8,96; F abs(e) 5,34; H abs(e) 8,48 |
| small · M1 · S1 | T4 | E | E slut 4, > 1.000 0, maks. p90 2192 |
| small · M1 · S1 | T6 | A, B, C, D, F, G, H | A for lavt 0,97; B for lavt 0,4; C for lavt 1; D for lavt 0,4; F for lavt 0,93; G for lavt 0,37; H for lavt 1 |
| small · M1 · S1 | T7 | B, C, D, F, G, H | B ekstremt svære 0,86; C ekstremt svære 0,67; D ekstremt svære 0,64; F ekstremt svære 0,62; G ekstremt svære 0,69; H ekstremt svære 0,67 |
| small · M1 · S1 | T8 | C, D, G, H | C løbende abs(e) 7, forsinkelse 655; D aldrig genfundet 0,6; G aldrig genfundet 0,23; H aldrig genfundet 1 |
| small · M1 · S1 | T9 | A, B, C, D, E, F, G, H | A min. afstand 30, nødsti 0,58; B min. afstand 30, nødsti 0,58; C min. afstand 30, nødsti 0,58; D min. afstand 30, nødsti 0,58; E min. afstand 30, nødsti 0,58; F min. afstand 30, nødsti 0,58; G min. afstand 30, nødsti 0,58; H min. afstand 30, nødsti 0,58 |
| small · M1 · S1 | T11 | A, B, C, E, G, H | A maks. visninger 44; B maks. visninger 35; C maks. visninger 41; E maks. visninger 48; G maks. visninger 47; H maks. visninger 43 |
| real · M1 · S2 | T2 | C, D, F, G, H | C frosset 0,93; D frosset 0,57; F frosset 0,6; G frosset 0,33; H frosset 0,67 |
| real · M1 · S2 | T3 | C, D, F, H | C abs(e) 7,8; D abs(e) 3,62; F abs(e) 3,9; H abs(e) 7,52 |
| real · M1 · S2 | T5 | D, G | D for højt 0,7, bias 3,82; G for højt 0,27, bias 0,63 |
| real · M1 · S2 | T6 | C, F, H | C for lavt 1; F for lavt 0,77; H for lavt 1 |
| real · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,87; C ekstremt svære 0,78; D ekstremt svære 0,61; F ekstremt svære 0,61; G ekstremt svære 0,63; H ekstremt svære 0,74 |
| real · M1 · S2 | T8 | C, D, G, H | C løbende abs(e) 5,91, forsinkelse 559; D aldrig genfundet 0,77; G aldrig genfundet 0,4; H aldrig genfundet 1 |
| real · M1 + hukommelse 0,5 · S2 | T2 | C, D, F, G, H | C frosset 0,93; D frosset 0,6; F frosset 0,53; G frosset 0,5; H frosset 0,7 |
| real · M1 + hukommelse 0,5 · S2 | T3 | C, D, F, G, H | C abs(e) 7,64; D abs(e) 4,57; F abs(e) 3,38; G abs(e) 2,05; H abs(e) 7,09 |
| real · M1 + hukommelse 0,5 · S2 | T5 | D, G | D for højt 0,8, bias 4,16; G for højt 0,47, bias 1,07 |
| real · M1 + hukommelse 0,5 · S2 | T6 | C, F, H | C for lavt 1; F for lavt 0,7; H for lavt 1 |
| real · M1 + hukommelse 0,5 · S2 | T7 | A, B, C, D, F, G, H | A ekstremt svære 0,11; B ekstremt svære 0,87; C ekstremt svære 0,78; D ekstremt svære 0,61; F ekstremt svære 0,61; G ekstremt svære 0,63; H ekstremt svære 0,74 |
| real · M1 + hukommelse 0,5 · S2 | T8 | C, D, G, H | C løbende abs(e) 5,72, forsinkelse 542; D aldrig genfundet 0,83; G aldrig genfundet 0,7; H aldrig genfundet 1 |
| gap · M1 · S2 | T2 | C, D, F, G, H | C frosset 0,57; D frosset 0,5; F frosset 0,13; G frosset 0,37; H frosset 0,4 |
| gap · M1 · S2 | T3 | C, D, F, H | C abs(e) 3,03; D abs(e) 3,31; F abs(e) 3,46; H abs(e) 4,65 |
| gap · M1 · S2 | T4 | E | E slut 41, > 1.000 0, maks. p90 1241 |
| gap · M1 · S2 | T5 | D, G | D for højt 0,5, bias 3,15; G for højt 0,33, bias 1,09 |
| gap · M1 · S2 | T6 | C, F, H | C for lavt 1; F for lavt 0,8; H for lavt 0,97 |
| gap · M1 · S2 | T7 | D, G | D ekstremt svære 0,29; G ekstremt svære 0,29 |
| gap · M1 · S2 | T8 | D, G, H | D aldrig genfundet 0,53; G aldrig genfundet 0,4; H aldrig genfundet 1 |
| multigap · M1 · S2 | T2 | A, F | A frosset 0,07; F frosset 0,13 |
| multigap · M1 · S2 | T3 | H | H abs(e) 3,4 |
| multigap · M1 · S2 | T6 | C, F, H | C for lavt 0,67; F for lavt 0,7; H for lavt 0,47 |
| multigap · M1 · S2 | T7 | B | B ekstremt svære 0,45 |
| multigap · M1 · S2 | T8 | H | H aldrig genfundet 0,77 |
| small · M1 · S2 | T2 | A, B, C, D, F, G, H | A frosset 0,73; B frosset 0,37; C frosset 1; D frosset 0,47; F frosset 0,87; G frosset 0,43; H frosset 1 |
| small · M1 · S2 | T3 | A, C, F, H | A abs(e) 8,79; C abs(e) 9,3; F abs(e) 5,04; H abs(e) 8,51 |
| small · M1 · S2 | T4 | E | E slut 5, > 1.000 0, maks. p90 2276 |
| small · M1 · S2 | T6 | A, B, C, D, F, G, H | A for lavt 1; B for lavt 0,5; C for lavt 1; D for lavt 0,33; F for lavt 1; G for lavt 0,4; H for lavt 1 |
| small · M1 · S2 | T7 | B, C, D, F, G, H | B ekstremt svære 0,85; C ekstremt svære 0,67; D ekstremt svære 0,66; F ekstremt svære 0,62; G ekstremt svære 0,65; H ekstremt svære 0,64 |
| small · M1 · S2 | T8 | C, D, G, H | C løbende abs(e) 7,25, forsinkelse 676; D aldrig genfundet 0,47; G aldrig genfundet 0,37; H aldrig genfundet 1 |
| small · M1 · S2 | T9 | A, B, C, D, E, F, G, H | A min. afstand 30, nødsti 0,58; B min. afstand 30, nødsti 0,58; C min. afstand 30, nødsti 0,58; D min. afstand 30, nødsti 0,58; E min. afstand 30, nødsti 0,58; F min. afstand 30, nødsti 0,58; G min. afstand 30, nødsti 0,58; H min. afstand 30, nødsti 0,58 |
| small · M1 · S2 | T11 | A, B, C, D, E, F, G | A maks. visninger 41; B maks. visninger 43; C maks. visninger 36; D maks. visninger 36; E maks. visninger 37; F maks. visninger 35; G maks. visninger 37 |

## R3-A adaptiv fold · real · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,3 | -0,25 | 0 | 0 | 0,01 | 0,57 | 0,33 | 30 | 34 | 0 | 0,95 |  |  |
| B | 0 | 0,03 | 0,51 | -0,56 | 0,03 | 0 | 0,44 | 0,39 | 0,49 | 30 | 34 | 0 | 0,63 |  |  |
| C | 0 | 0 | 1,51 | -1,51 | 0,3 | 0 | 0,33 | 0,24 | 0,47 | 30 | 16 | 0 | 0,67 | 1,28 / 129 |  |
| D | 0 | 0 | 0,31 | 0,01 | 0 | 0 | 0,18 | 0,43 | 0,44 | 30 | 20 | 0 | 0,74 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,44 |  | 1 / 0 / 892 |
| F | 0 | 0,03 | 1,02 | -2,14 | 0,23 | 0 | 0,23 | 0,29 | 0,43 | 30 | 32 | 0 | 0,72 |  |  |
| G | 0 | 0 | 0,25 | -0,16 | 0 | 0 | 0,18 | 0,49 | 0,36 | 30 | 26 | 0 | 0,79 |  |  |
| H | 0 | 0 | 2,55 | -2,56 | 0,13 | 0 | 0,27 | 0,32 | 0,45 | 30 | 27 | 0 | 0,7 |  |  |

## R3-A adaptiv fold · real · M1 + hukommelse 0,5 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,5 | 0,38 | 0 | 0 | 0 | 0,51 | 0,33 | 30 | 33 | 0 | 0,96 |  |  |
| B | 0 | 0,03 | 0,5 | 0,13 | 0,03 | 0 | 0,45 | 0,38 | 0,5 | 30 | 34 | 0 | 0,62 |  |  |
| C | 0 | 0 | 0,8 | -0,88 | 0,07 | 0 | 0,34 | 0,35 | 0,47 | 30 | 17 | 0 | 0,68 | 0,74 / 77 |  |
| D | 0 | 0 | 0,73 | 0,75 | 0 | 0 | 0,18 | 0,33 | 0,43 | 30 | 18 | 0 | 0,76 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,44 |  | 1 / 0 / 1026 |
| F | 0 | 0 | 0,44 | -0,07 | 0 | 0 | 0,21 | 0,45 | 0,4 | 30 | 33 | 0 | 0,75 |  |  |
| G | 0 | 0 | 0,54 | 0,49 | 0 | 0 | 0,26 | 0,38 | 0,41 | 30 | 24 | 0 | 0,75 |  |  |
| H | 0 | 0 | 1,82 | -1,85 | 0,03 | 0 | 0,26 | 0,35 | 0,43 | 30 | 26 | 0 | 0,72 |  |  |

## R3-A adaptiv fold · gap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,43 | 6,35 | -4,82 | 0,57 | 0 | 0,03 | 0,44 | 0,65 | 30 | 27 | 0 | 0,6 |  |  |
| B | 0 | 0 | 0,22 | -0,08 | 0 | 0 | 0,06 | 0,88 | 0,22 | 30 | 26 | 0 | 0,98 |  |  |
| C | 0 | 0,67 | 2,85 | -2,92 | 1 | 0 | 0,26 | 0,33 | 0,8 | 30 | 18 | 0 | 0,54 | 1,12 / 157 |  |
| D | 0 | 0,67 | 4,38 | 3,49 | 0 | 0,57 | 0,27 | 0,16 | 0,86 | 30 | 10 | 0 | 0,39 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,13 | 30 | 34 | 0 | 0,98 |  | 1 / 0 / 2096 |
| F | 0 | 0,4 | 1,29 | -1,84 | 0,37 | 0 | 0,17 | 0,26 | 0,72 | 30 | 21 | 0 | 0,56 |  |  |
| G | 0 | 0,4 | 0,47 | 1,02 | 0 | 0,17 | 0,18 | 0,4 | 0,68 | 30 | 16 | 0 | 0,6 |  |  |
| H | 0 | 0,87 | 2,78 | -3,11 | 0,97 | 0 | 0,2 | 0,34 | 0,72 | 30 | 17 | 0 | 0,55 |  |  |

## R3-A adaptiv fold · multigap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,03 | 0,33 | -0,17 | 0,03 | 0 | 0,06 | 0,53 | 0,51 | 30 | 32 | 0 | 0,87 |  |  |
| B | 0 | 0 | 0,28 | -0,21 | 0 | 0 | 0,15 | 0,67 | 0,39 | 30 | 33 | 0 | 0,83 |  |  |
| C | 0 | 0,37 | 1,25 | -1,85 | 0,7 | 0 | 0,04 | 0,52 | 0,63 | 30 | 20 | 0 | 0,78 | 0,83 / 136 |  |
| D | 0 | 0,13 | 0,28 | 0,62 | 0 | 0 | 0,05 | 0,59 | 0,55 | 30 | 12 | 0 | 0,84 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,12 | 30 | 34 | 0 | 1 |  | 1 / 0 / 548 |
| F | 0 | 0,07 | 0,48 | -0,71 | 0,07 | 0 | 0,05 | 0,51 | 0,41 | 30 | 33 | 0 | 0,89 |  |  |
| G | 0 | 0,03 | 0,39 | -0,31 | 0 | 0 | 0,12 | 0,52 | 0,57 | 30 | 18 | 0 | 0,77 |  |  |
| H | 0 | 0,27 | 1,59 | -1,85 | 0,43 | 0 | 0,04 | 0,61 | 0,51 | 30 | 24 | 0 | 0,86 |  |  |

## R3-A adaptiv fold · small · M1 · S1 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 1,13 | -5,11 | 0,4 | 0 | 0,18 | 0,12 | 0,14 | 30 | 34 | 0 | 0,42 |  |  |
| B | 0 | 0,07 | 1,3 | -1,4 | 0,13 | 0 | 0,7 | 0,11 | 0,14 | 30 | 34 | 0 | 0,37 |  |  |
| C | 0 | 0,03 | 4,53 | -5,23 | 1 | 0 | 0,52 | 0,05 | 0,14 | 30 | 24 | 0 | 0,4 | 4,05 / 431 |  |
| D | 0 | 0 | 0,97 | -1 | 0,03 | 0 | 0,5 | 0,13 | 0,14 | 30 | 28 | 0 | 0,42 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 34 | 0 | 0,29 |  | 1 / 0 / 3056 |
| F | 0 | 0,03 | 2,87 | -5,28 | 0,77 | 0 | 0,48 | 0,07 | 0,14 | 30 | 34 | 0 | 0,41 |  |  |
| G | 0 | 0,03 | 1,05 | -1,19 | 0,07 | 0 | 0,54 | 0,14 | 0,14 | 30 | 32 | 0 | 0,42 |  |  |
| H | 0 | 0 | 5,92 | -5,72 | 1 | 0 | 0,51 | 0,08 | 0,14 | 30 | 30 | 0 | 0,4 |  |  |

## R3-A adaptiv fold · ample · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,21 | -0,04 | 0 | 0 | 0 | 0,73 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,07 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,28 | -0,25 | 0 | 0 | 0,02 | 0,9 | 1 | – | 1 | 0 | 1 | 0,31 / 28 |  |
| D | 0 | 0 | 0,22 | -0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 1 |  | 1 / 0 / 246 |
| F | 0 | 0 | 0,42 | -0,52 | 0,03 | 0 | 0,01 | 0,68 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,23 | -0,06 | 0 | 0 | 0,03 | 0,84 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,68 | 0 | 0 | 0,02 | 0,78 | 1 | – | 1 | 0 | 1 |  |  |

## R3-A adaptiv fold · real · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,29 | -0,15 | 0 | 0 | 0,01 | 0,58 | 0,35 | 30 | 34 | 0 | 0,94 |  |  |
| B | 0 | 0,03 | 0,43 | -0,58 | 0,07 | 0 | 0,4 | 0,44 | 0,46 | 30 | 34 | 0 | 0,66 |  |  |
| C | 0 | 0 | 1,35 | -1,44 | 0,2 | 0 | 0,32 | 0,25 | 0,47 | 30 | 16 | 0 | 0,67 | 1,27 / 129 |  |
| D | 0 | 0 | 0,31 | -0,01 | 0 | 0 | 0,22 | 0,4 | 0,45 | 30 | 19 | 0 | 0,72 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,45 |  | 1 / 0 / 1164 |
| F | 0 | 0 | 0,96 | -1,55 | 0,17 | 0 | 0,2 | 0,31 | 0,4 | 30 | 32 | 0 | 0,73 |  |  |
| G | 0 | 0 | 0,36 | -0,28 | 0 | 0 | 0,22 | 0,44 | 0,42 | 30 | 26 | 0 | 0,75 |  |  |
| H | 0 | 0 | 2,57 | -2,44 | 0,2 | 0 | 0,24 | 0,3 | 0,43 | 30 | 24 | 0 | 0,71 |  |  |

## R3-A adaptiv fold · real · M1 + hukommelse 0,5 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,51 | 0,46 | 0 | 0 | 0,02 | 0,49 | 0,36 | 30 | 33 | 0 | 0,95 |  |  |
| B | 0 | 0,03 | 0,69 | 0,13 | 0,03 | 0 | 0,4 | 0,39 | 0,47 | 30 | 34 | 0 | 0,66 |  |  |
| C | 0 | 0 | 0,94 | -1,03 | 0,2 | 0 | 0,32 | 0,35 | 0,47 | 30 | 20 | 0 | 0,68 | 0,79 / 82 |  |
| D | 0 | 0 | 0,72 | 0,71 | 0 | 0 | 0,22 | 0,28 | 0,44 | 30 | 17 | 0 | 0,73 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,45 |  | 3 / 0 / 1196 |
| F | 0 | 0,03 | 0,56 | -0,31 | 0,03 | 0 | 0,21 | 0,38 | 0,41 | 30 | 34 | 0 | 0,74 |  |  |
| G | 0 | 0 | 0,52 | 0,5 | 0 | 0 | 0,25 | 0,41 | 0,42 | 30 | 26 | 0 | 0,75 |  |  |
| H | 0 | 0 | 1,61 | -1,66 | 0,03 | 0 | 0,22 | 0,36 | 0,42 | 30 | 24 | 0 | 0,76 |  |  |

## R3-A adaptiv fold · gap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,37 | 0,85 | -4,26 | 0,47 | 0 | 0,01 | 0,46 | 0,61 | 30 | 26 | 0 | 0,65 |  |  |
| B | 0 | 0 | 0,22 | -0,05 | 0 | 0 | 0,06 | 0,88 | 0,23 | 30 | 24 | 0 | 0,98 |  |  |
| C | 0 | 0,6 | 2,82 | -2,98 | 0,93 | 0 | 0,25 | 0,35 | 0,79 | 30 | 20 | 0 | 0,55 | 1,07 / 168 |  |
| D | 0 | 0,7 | 4,83 | 3,88 | 0 | 0,57 | 0,3 | 0,11 | 0,9 | 30 | 9 | 0 | 0,34 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 34 | 0 | 0,98 |  | 1 / 0 / 2856 |
| F | 0 | 0,57 | 1,94 | -1,79 | 0,47 | 0 | 0,19 | 0,23 | 0,74 | 30 | 23 | 0 | 0,53 |  |  |
| G | 0 | 0,57 | 1,56 | 1,2 | 0,07 | 0,3 | 0,27 | 0,19 | 0,85 | 30 | 17 | 0 | 0,39 |  |  |
| H | 0 | 0,97 | 3,97 | -3,92 | 1 | 0 | 0,24 | 0,22 | 0,82 | 30 | 16 | 0 | 0,45 |  |  |

## R3-A adaptiv fold · multigap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,03 | 0,3 | -0,21 | 0 | 0 | 0,06 | 0,5 | 0,53 | 30 | 28 | 0 | 0,85 |  |  |
| B | 0 | 0 | 0,41 | -0,27 | 0 | 0 | 0,23 | 0,51 | 0,51 | 30 | 33 | 0 | 0,72 |  |  |
| C | 0 | 0,47 | 1,58 | -2,3 | 0,67 | 0 | 0,04 | 0,51 | 0,65 | 30 | 21 | 0 | 0,75 | 0,86 / 163 |  |
| D | 0 | 0,07 | 0,27 | 0,41 | 0 | 0 | 0,05 | 0,59 | 0,55 | 30 | 13 | 0 | 0,85 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,12 | 30 | 34 | 0 | 1 |  | 1 / 0 / 693 |
| F | 0 | 0,23 | 0,76 | -1,16 | 0,27 | 0 | 0,07 | 0,42 | 0,5 | 30 | 32 | 0 | 0,82 |  |  |
| G | 0 | 0,03 | 0,28 | -0,05 | 0 | 0 | 0,1 | 0,55 | 0,52 | 30 | 24 | 0 | 0,8 |  |  |
| H | 0 | 0,27 | 1,73 | -2,17 | 0,4 | 0 | 0,04 | 0,59 | 0,54 | 30 | 24 | 0 | 0,82 |  |  |

## R3-A adaptiv fold · small · M1 · S2 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 1,76 | -5,09 | 0,4 | 0 | 0,17 | 0,12 | 0,14 | 30 | 34 | 0 | 0,42 |  |  |
| B | 0 | 0,1 | 1,26 | -1,28 | 0,13 | 0 | 0,68 | 0,12 | 0,14 | 30 | 34 | 0 | 0,38 |  |  |
| C | 0 | 0 | 4,7 | -5,49 | 1 | 0 | 0,51 | 0,05 | 0,14 | 30 | 24 | 0 | 0,4 | 4,27 / 455 |  |
| D | 0 | 0 | 0,88 | -0,88 | 0,03 | 0 | 0,5 | 0,15 | 0,14 | 30 | 28 | 0 | 0,42 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 34 | 0 | 0,29 |  | 1 / 0 / 3697 |
| F | 0 | 0 | 3,01 | -5,52 | 0,73 | 0 | 0,48 | 0,07 | 0,14 | 30 | 34 | 0 | 0,4 |  |  |
| G | 0 | 0 | 1,12 | -1,68 | 0,2 | 0 | 0,5 | 0,12 | 0,14 | 30 | 30 | 0 | 0,41 |  |  |
| H | 0 | 0 | 5,99 | -6,09 | 1 | 0 | 0,49 | 0,08 | 0,14 | 30 | 33 | 0 | 0,4 |  |  |

## R3-A adaptiv fold · ample · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,22 | 0 | 0 | 0 | 0 | 0,72 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,03 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,31 | -0,3 | 0 | 0 | 0,02 | 0,91 | 1 | – | 1 | 0 | 1 | 0,32 / 30 |  |
| D | 0 | 0 | 0,22 | 0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 1 |  | 1 / 0 / 493 |
| F | 0 | 0 | 0,39 | -0,44 | 0 | 0 | 0,01 | 0,69 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,22 | 0 | 0 | 0 | 0,03 | 0,82 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,66 | 0 | 0 | 0,01 | 0,76 | 1 | – | 1 | 0 | 1 |  |  |

## R3-A adaptiv fold · tiny · M1 · S1 (nødsti) (nødsti)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 6,94 | -8,93 | 0,6 | 0,07 | 0,14 | 0,06 | 0,04 | 30 | 34 | 0 | 0,24 |  |  |
| B | 0,27 | 0,47 | 2,64 | -2,23 | 0,57 | 0 | 0,82 | 0,05 | 0,04 | 30 | 34 | 0 | 0,19 |  |  |
| C | 0,17 | 0,9 | 9,45 | -10,84 | 1 | 0 | 0,52 | 0,05 | 0,04 | 30 | 34 | 0 | 0,22 | 8,48 / 827 |  |
| D | 0 | 0,4 | 1,95 | -3,06 | 0,43 | 0 | 0,52 | 0,06 | 0,04 | 30 | 34 | 0 | 0,23 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,04 | 30 | 34 | 0 | 0,19 |  | 1 / 0 / 4798 |
| F | 0,3 | 0,7 | 5,5 | -8,3 | 0,93 | 0 | 0,49 | 0,06 | 0,04 | 30 | 34 | 0 | 0,22 |  |  |
| G | 0,33 | 0,43 | 2,23 | -3,97 | 0,7 | 0 | 0,58 | 0,06 | 0,04 | 30 | 34 | 0 | 0,22 |  |  |
| H | 0,17 | 0,9 | 9,44 | -10,83 | 1 | 0 | 0,53 | 0,05 | 0,04 | 30 | 34 | 0 | 0,22 |  |  |

## R3-B retningsvægt · real · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,27 | -0,18 | 0 | 0 | 0 | 0,61 | 0,32 | 30 | 34 | 0 | 0,99 |  |  |
| B | 0 | 0 | 0,31 | -0,19 | 0 | 0 | 0,41 | 0,46 | 0,47 | 30 | 34 | 0 | 0,74 |  |  |
| C | 0 | 0 | 0,73 | -0,77 | 0 | 0 | 0,26 | 0,39 | 0,41 | 30 | 13 | 0 | 0,81 | 0,76 / 78 |  |
| D | 0 | 0 | 0,3 | 0,11 | 0 | 0 | 0,18 | 0,45 | 0,45 | 30 | 18 | 0 | 0,81 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,58 |  | 1 / 0 / 319 |
| F | 0 | 0 | 0,74 | -0,86 | 0,03 | 0 | 0,21 | 0,36 | 0,4 | 30 | 33 | 0 | 0,83 |  |  |
| G | 0 | 0 | 0,3 | -0,06 | 0 | 0 | 0,19 | 0,5 | 0,37 | 30 | 25 | 0 | 0,84 |  |  |
| H | 0 | 0 | 1,5 | -1,53 | 0 | 0 | 0,21 | 0,4 | 0,39 | 30 | 23 | 0 | 0,82 |  |  |

## R3-B retningsvægt · real · M1 + hukommelse 0,5 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,53 | 0,49 | 0 | 0 | 0 | 0,52 | 0,33 | 30 | 33 | 0 | 0,99 |  |  |
| B | 0 | 0 | 0,71 | 0,7 | 0 | 0 | 0,43 | 0,4 | 0,48 | 30 | 34 | 0 | 0,73 |  |  |
| C | 0 | 0 | 0,43 | -0,4 | 0 | 0 | 0,28 | 0,48 | 0,42 | 30 | 15 | 0 | 0,8 | 0,39 / 35 |  |
| D | 0 | 0 | 0,83 | 0,88 | 0 | 0 | 0,19 | 0,32 | 0,44 | 30 | 17 | 0 | 0,82 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,58 |  | 11 / 0 / 339 |
| F | 0 | 0 | 0,42 | 0,3 | 0 | 0 | 0,18 | 0,51 | 0,36 | 30 | 34 | 0 | 0,86 |  |  |
| G | 0 | 0 | 0,69 | 0,69 | 0 | 0,07 | 0,28 | 0,36 | 0,43 | 30 | 24 | 0 | 0,8 |  |  |
| H | 0 | 0 | 0,96 | -1,04 | 0 | 0 | 0,23 | 0,42 | 0,39 | 30 | 23 | 0 | 0,82 |  |  |

## R3-B retningsvægt · gap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,22 | -0,13 | 0 | 0 | 0 | 0,68 | 0,4 | 30 | 27 | 0 | 0,97 |  |  |
| B | 0 | 0 | 0,22 | -0,07 | 0 | 0 | 0,05 | 0,89 | 0,21 | 30 | 26 | 0 | 0,99 |  |  |
| C | 0 | 0,33 | 2,53 | -2,62 | 0,93 | 0 | 0,28 | 0,36 | 0,79 | 30 | 12 | 0 | 0,63 | 0,92 / 153 |  |
| D | 0 | 0,57 | 4,22 | 3,36 | 0 | 0,6 | 0,3 | 0,18 | 0,84 | 30 | 12 | 0 | 0,49 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,12 | 30 | 34 | 0 | 0,99 |  | 1 / 0 / 873 |
| F | 0 | 0 | 1,1 | -1,82 | 0,33 | 0 | 0,12 | 0,3 | 0,61 | 30 | 24 | 0 | 0,74 |  |  |
| G | 0 | 0,33 | 0,46 | 1,26 | 0 | 0,3 | 0,19 | 0,43 | 0,64 | 30 | 19 | 0 | 0,7 |  |  |
| H | 0 | 0,33 | 2,64 | -2,95 | 0,93 | 0 | 0,2 | 0,38 | 0,68 | 30 | 17 | 0 | 0,66 |  |  |

## R3-B retningsvægt · multigap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,32 | -0,06 | 0 | 0 | 0,06 | 0,55 | 0,52 | 30 | 29 | 0 | 0,89 |  |  |
| B | 0 | 0 | 0,3 | -0,15 | 0 | 0 | 0,18 | 0,67 | 0,41 | 30 | 27 | 0 | 0,85 |  |  |
| C | 0 | 0 | 0,94 | -1,34 | 0,6 | 0 | 0,05 | 0,54 | 0,62 | 30 | 14 | 0 | 0,87 | 0,74 / 97 |  |
| D | 0 | 0 | 0,23 | 0,12 | 0 | 0 | 0,03 | 0,63 | 0,51 | 30 | 12 | 0 | 0,91 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,12 | 30 | 34 | 0 | 1 |  | 1 / 0 / 265 |
| F | 0 | 0 | 0,46 | -0,62 | 0,07 | 0 | 0,04 | 0,52 | 0,4 | 30 | 31 | 0 | 0,94 |  |  |
| G | 0 | 0 | 0,34 | -0,29 | 0 | 0 | 0,11 | 0,55 | 0,56 | 30 | 19 | 0 | 0,83 |  |  |
| H | 0 | 0 | 1,22 | -1,25 | 0,03 | 0 | 0,04 | 0,64 | 0,48 | 30 | 20 | 0 | 0,93 |  |  |

## R3-B retningsvægt · small · M1 · S1 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,82 | -1,69 | 0 | 0 | 0,18 | 0,13 | 0,14 | 30 | 34 | 0 | 0,56 |  |  |
| B | 0 | 0 | 0,42 | -0,42 | 0 | 0 | 0,66 | 0,21 | 0,14 | 30 | 34 | 0 | 0,56 |  |  |
| C | 0 | 0 | 1,87 | -1,97 | 0,4 | 0 | 0,51 | 0,09 | 0,14 | 30 | 23 | 0 | 0,56 | 1,78 / 187 |  |
| D | 0 | 0 | 0,35 | -0,04 | 0 | 0 | 0,49 | 0,18 | 0,14 | 30 | 27 | 0 | 0,57 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 34 | 0 | 0,47 |  | 11 / 0 / 1430 |
| F | 0 | 0 | 1,37 | -1,93 | 0,17 | 0 | 0,47 | 0,11 | 0,14 | 30 | 34 | 0 | 0,57 |  |  |
| G | 0 | 0 | 0,31 | -0,32 | 0 | 0 | 0,54 | 0,19 | 0,14 | 30 | 30 | 0 | 0,56 |  |  |
| H | 0 | 0 | 3,22 | -3,1 | 0,5 | 0 | 0,5 | 0,13 | 0,14 | 30 | 26 | 0 | 0,56 |  |  |

## R3-B retningsvægt · ample · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,21 | -0,04 | 0 | 0 | 0 | 0,73 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,07 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,28 | -0,25 | 0 | 0 | 0,02 | 0,9 | 1 | – | 1 | 0 | 1 | 0,31 / 28 |  |
| D | 0 | 0 | 0,22 | -0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 1 |  | 1 / 0 / 246 |
| F | 0 | 0 | 0,42 | -0,52 | 0,03 | 0 | 0,01 | 0,68 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,23 | -0,06 | 0 | 0 | 0,03 | 0,84 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,68 | 0 | 0 | 0,02 | 0,78 | 1 | – | 1 | 0 | 1 |  |  |

## R3-B retningsvægt · real · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,26 | -0,1 | 0 | 0 | 0,01 | 0,6 | 0,35 | 30 | 34 | 0 | 0,97 |  |  |
| B | 0 | 0 | 0,29 | -0,08 | 0 | 0 | 0,35 | 0,51 | 0,42 | 30 | 34 | 0 | 0,78 |  |  |
| C | 0 | 0 | 0,79 | -0,85 | 0,07 | 0 | 0,25 | 0,4 | 0,41 | 30 | 13 | 0 | 0,81 | 0,8 / 81 |  |
| D | 0 | 0 | 0,31 | 0,11 | 0 | 0 | 0,22 | 0,4 | 0,47 | 30 | 17 | 0 | 0,79 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,59 |  | 1 / 0 / 502 |
| F | 0 | 0 | 0,55 | -0,63 | 0,03 | 0 | 0,16 | 0,39 | 0,36 | 30 | 32 | 0 | 0,85 |  |  |
| G | 0 | 0 | 0,33 | -0,06 | 0 | 0 | 0,22 | 0,46 | 0,43 | 30 | 26 | 0 | 0,82 |  |  |
| H | 0 | 0 | 1,5 | -1,55 | 0 | 0 | 0,21 | 0,39 | 0,4 | 30 | 23 | 0 | 0,82 |  |  |

## R3-B retningsvægt · real · M1 + hukommelse 0,5 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,52 | 0,52 | 0 | 0 | 0,02 | 0,52 | 0,35 | 30 | 33 | 0 | 0,98 |  |  |
| B | 0 | 0 | 0,65 | 0,67 | 0 | 0 | 0,34 | 0,45 | 0,4 | 30 | 34 | 0 | 0,79 |  |  |
| C | 0 | 0 | 0,39 | -0,35 | 0 | 0 | 0,26 | 0,5 | 0,41 | 30 | 14 | 0 | 0,81 | 0,4 / 33 |  |
| D | 0 | 0 | 0,77 | 0,79 | 0 | 0 | 0,22 | 0,28 | 0,45 | 30 | 17 | 0 | 0,81 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,69 | 30 | 34 | 0 | 0,59 |  | 21 / 0 / 502 |
| F | 0 | 0 | 0,46 | 0,17 | 0 | 0 | 0,2 | 0,43 | 0,41 | 30 | 33 | 0 | 0,83 |  |  |
| G | 0 | 0 | 0,7 | 0,69 | 0 | 0 | 0,25 | 0,39 | 0,43 | 30 | 26 | 0 | 0,82 |  |  |
| H | 0 | 0 | 0,85 | -0,97 | 0 | 0 | 0,2 | 0,43 | 0,4 | 30 | 24 | 0 | 0,85 |  |  |

## R3-B retningsvægt · gap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,23 | -0,07 | 0 | 0 | 0 | 0,67 | 0,42 | 30 | 26 | 0 | 0,97 |  |  |
| B | 0 | 0 | 0,22 | -0,04 | 0 | 0 | 0,05 | 0,89 | 0,22 | 30 | 24 | 0 | 0,99 |  |  |
| C | 0 | 0,53 | 2,68 | -2,76 | 0,93 | 0 | 0,27 | 0,37 | 0,79 | 30 | 12 | 0 | 0,63 | 0,97 / 163 |  |
| D | 0 | 0,47 | 2,79 | 3,09 | 0 | 0,5 | 0,29 | 0,19 | 0,82 | 30 | 11 | 0 | 0,51 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,13 | 30 | 34 | 0 | 0,99 |  | 1 / 0 / 1131 |
| F | 0 | 0,2 | 1,93 | -2,11 | 0,5 | 0 | 0,14 | 0,3 | 0,62 | 30 | 24 | 0 | 0,72 |  |  |
| G | 0 | 0,37 | 1,02 | 1,2 | 0 | 0,33 | 0,29 | 0,26 | 0,78 | 30 | 17 | 0 | 0,56 |  |  |
| H | 0 | 0,4 | 3,64 | -3,54 | 0,97 | 0 | 0,27 | 0,25 | 0,79 | 30 | 16 | 0 | 0,56 |  |  |

## R3-B retningsvægt · multigap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,3 | -0,16 | 0 | 0 | 0,08 | 0,49 | 0,55 | 30 | 27 | 0 | 0,87 |  |  |
| B | 0 | 0 | 0,33 | -0,19 | 0 | 0 | 0,25 | 0,52 | 0,53 | 30 | 32 | 0 | 0,76 |  |  |
| C | 0 | 0,17 | 1,03 | -1,6 | 0,53 | 0 | 0,04 | 0,54 | 0,63 | 30 | 14 | 0 | 0,85 | 0,74 / 108 |  |
| D | 0 | 0 | 0,24 | 0,09 | 0 | 0 | 0,04 | 0,62 | 0,53 | 30 | 14 | 0 | 0,9 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,12 | 30 | 34 | 0 | 1 |  | 1 / 0 / 535 |
| F | 0 | 0,03 | 0,6 | -0,78 | 0,13 | 0 | 0,06 | 0,48 | 0,45 | 30 | 30 | 0 | 0,9 |  |  |
| G | 0 | 0 | 0,26 | -0,04 | 0 | 0 | 0,1 | 0,57 | 0,51 | 30 | 22 | 0 | 0,85 |  |  |
| H | 0 | 0 | 1,14 | -1,26 | 0 | 0 | 0,04 | 0,63 | 0,49 | 30 | 21 | 0 | 0,93 |  |  |

## R3-B retningsvægt · small · M1 · S2 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,74 | -1,57 | 0,03 | 0 | 0,16 | 0,14 | 0,14 | 30 | 34 | 0 | 0,56 |  |  |
| B | 0 | 0 | 0,35 | -0,32 | 0 | 0 | 0,65 | 0,21 | 0,14 | 30 | 34 | 0 | 0,56 |  |  |
| C | 0 | 0 | 1,79 | -1,88 | 0,27 | 0 | 0,51 | 0,1 | 0,14 | 30 | 23 | 0 | 0,55 | 1,75 / 183 |  |
| D | 0 | 0 | 0,28 | 0,03 | 0 | 0 | 0,51 | 0,17 | 0,14 | 30 | 27 | 0 | 0,57 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 34 | 0 | 0,47 |  | 11 / 0 / 1703 |
| F | 0 | 0 | 1,47 | -2,07 | 0,23 | 0 | 0,48 | 0,12 | 0,14 | 30 | 33 | 0 | 0,57 |  |  |
| G | 0 | 0 | 0,31 | -0,27 | 0 | 0 | 0,5 | 0,18 | 0,14 | 30 | 29 | 0 | 0,57 |  |  |
| H | 0 | 0 | 3,17 | -3,11 | 0,43 | 0 | 0,49 | 0,12 | 0,14 | 30 | 26 | 0 | 0,56 |  |  |

## R3-B retningsvægt · ample · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,22 | 0 | 0 | 0 | 0 | 0,72 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,03 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,31 | -0,3 | 0 | 0 | 0,02 | 0,91 | 1 | – | 1 | 0 | 1 | 0,32 / 30 |  |
| D | 0 | 0 | 0,22 | 0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 1 |  | 1 / 0 / 493 |
| F | 0 | 0 | 0,39 | -0,44 | 0 | 0 | 0,01 | 0,69 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,22 | 0 | 0 | 0 | 0,03 | 0,82 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,66 | 0 | 0 | 0,01 | 0,76 | 1 | – | 1 | 0 | 1 |  |  |

## R3-B retningsvægt · tiny · M1 · S1 (nødsti) (nødsti)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 2,05 | -3,03 | 0,4 | 0 | 0,14 | 0,06 | 0,04 | 30 | 34 | 0 | 0,42 |  |  |
| B | 0 | 0 | 0,69 | -0,54 | 0,07 | 0 | 0,82 | 0,06 | 0,04 | 30 | 34 | 0 | 0,42 |  |  |
| C | 0 | 0 | 3,88 | -4,07 | 1 | 0 | 0,52 | 0,05 | 0,04 | 30 | 32 | 0 | 0,43 | 3,58 / 337 |  |
| D | 0 | 0 | 0,65 | 0,83 | 0 | 0 | 0,52 | 0,06 | 0,04 | 30 | 33 | 0 | 0,41 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,04 | 30 | 34 | 0 | 0,4 |  | 16 / 0 / 2598 |
| F | 0 | 0 | 3,45 | -3,59 | 0,8 | 0 | 0,48 | 0,06 | 0,04 | 30 | 34 | 0 | 0,45 |  |  |
| G | 0 | 0,03 | 0,45 | -0,13 | 0 | 0 | 0,58 | 0,06 | 0,04 | 30 | 33 | 0 | 0,41 |  |  |
| H | 0 | 0,03 | 5 | -4,77 | 1 | 0 | 0,53 | 0,06 | 0,04 | 30 | 33 | 0 | 0,42 |  |  |

## R3-C gentagelseskontrol · real · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,98 | -1,69 | 0,07 | 0 | 0,09 | 0,15 | 0,66 | 30 | 3 | 0 | 0,53 |  |  |
| B | 0 | 0,03 | 0,67 | -0,51 | 0,13 | 0 | 0,89 | 0,05 | 0,94 | 30 | 3 | 0 | 0,37 |  |  |
| C | 0 | 0,73 | 7,37 | -7,35 | 1 | 0 | 0,77 | 0,05 | 0,91 | 30 | 3 | 0 | 0,38 | 5,43 / 528 |  |
| D | 0 | 0,33 | 2,17 | 3,07 | 0 | 0,53 | 0,57 | 0,1 | 0,84 | 30 | 3 | 0 | 0,43 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,97 | 30 | 3 | 0 | 0,38 |  | 87 / 0 / 362 |
| F | 0 | 0,43 | 3,45 | -3,6 | 0,73 | 0 | 0,62 | 0,07 | 0,86 | 30 | 3 | 0 | 0,41 |  |  |
| G | 0 | 0,17 | 1,46 | 1,37 | 0 | 0,37 | 0,65 | 0,08 | 0,87 | 30 | 3 | 0 | 0,4 |  |  |
| H | 0 | 0,63 | 6,99 | -6,46 | 1 | 0 | 0,77 | 0,04 | 0,92 | 30 | 3 | 0 | 0,38 |  |  |

## R3-C gentagelseskontrol · real · M1 + hukommelse 0,5 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,03 | 0,79 | -1,31 | 0,03 | 0 | 0,1 | 0,16 | 0,68 | 30 | 3 | 0 | 0,52 |  |  |
| B | 0 | 0,03 | 0,84 | -0,23 | 0,13 | 0 | 0,89 | 0,05 | 0,95 | 30 | 3 | 0 | 0,37 |  |  |
| C | 0 | 0,8 | 7,23 | -7,18 | 1 | 0 | 0,77 | 0,05 | 0,91 | 30 | 3 | 0 | 0,38 | 5,29 / 511 |  |
| D | 0 | 0,6 | 3,33 | 3,58 | 0 | 0,77 | 0,58 | 0,1 | 0,85 | 30 | 3 | 0 | 0,42 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,97 | 30 | 3 | 0 | 0,38 |  | 87 / 0 / 385 |
| F | 0 | 0,4 | 2,85 | -3,03 | 0,67 | 0 | 0,61 | 0,08 | 0,85 | 30 | 3 | 0 | 0,41 |  |  |
| G | 0 | 0,37 | 1,98 | 2,03 | 0 | 0,5 | 0,66 | 0,08 | 0,87 | 30 | 3 | 0 | 0,4 |  |  |
| H | 0 | 0,6 | 6,72 | -6,23 | 1 | 0 | 0,77 | 0,04 | 0,93 | 30 | 3 | 0 | 0,38 |  |  |

## R3-C gentagelseskontrol · gap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,79 | -1,07 | 0 | 0 | 0,04 | 0,28 | 0,62 | 30 | 3 | 0 | 0,58 |  |  |
| B | 0 | 0,03 | 0,92 | -1,01 | 0,1 | 0 | 0,28 | 0,33 | 0,67 | 30 | 3 | 0 | 0,51 |  |  |
| C | 0 | 0,5 | 3,08 | -3,13 | 0,93 | 0 | 0,21 | 0,25 | 0,73 | 30 | 3 | 0 | 0,48 | 1,67 / 210 |  |
| D | 0 | 0,63 | 4,67 | 3,7 | 0 | 0,6 | 0,32 | 0,12 | 0,87 | 30 | 3 | 0 | 0,38 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,85 | 30 | 3 | 0 | 0,48 |  | 41 / 0 / 918 |
| F | 0 | 0,1 | 2,47 | -3,34 | 0,87 | 0 | 0,07 | 0,11 | 0,69 | 30 | 3 | 0 | 0,47 |  |  |
| G | 0 | 0,33 | 0,5 | 1,16 | 0 | 0,3 | 0,21 | 0,26 | 0,77 | 30 | 3 | 0 | 0,46 |  |  |
| H | 0 | 0,27 | 4,1 | -3,9 | 0,93 | 0 | 0,16 | 0,25 | 0,69 | 30 | 3 | 0 | 0,45 |  |  |

## R3-C gentagelseskontrol · multigap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,66 | -0,85 | 0,1 | 0 | 0,12 | 0,23 | 0,73 | 30 | 3 | 0 | 0,57 |  |  |
| B | 0 | 0 | 0,88 | -0,87 | 0,07 | 0 | 0,43 | 0,24 | 0,76 | 30 | 3 | 0 | 0,46 |  |  |
| C | 0 | 0,03 | 1,77 | -1,92 | 0,77 | 0 | 0,02 | 0,35 | 0,58 | 30 | 3 | 0 | 0,58 | 1,57 / 164 |  |
| D | 0 | 0 | 0,29 | -0,04 | 0 | 0 | 0,04 | 0,5 | 0,56 | 30 | 3 | 0 | 0,59 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,85 | 30 | 3 | 0 | 0,48 |  | 41 / 0 / 265 |
| F | 0 | 0 | 1,97 | -2,36 | 0,7 | 0 | 0,06 | 0,18 | 0,61 | 30 | 3 | 0 | 0,53 |  |  |
| G | 0 | 0 | 0,44 | -0,41 | 0 | 0 | 0,15 | 0,32 | 0,73 | 30 | 3 | 0 | 0,52 |  |  |
| H | 0 | 0 | 3,42 | -3,34 | 0,37 | 0 | 0,04 | 0,36 | 0,51 | 30 | 3 | 0 | 0,55 |  |  |

## R3-C gentagelseskontrol · small · M1 · S1 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,73 | 6,73 | -8,72 | 0,97 | 0 | 0,24 | 0,06 | 0,14 | 30 | 44 | 0,58 | 0,19 |  |  |
| B | 0 | 0,33 | 1,54 | -1,34 | 0,4 | 0 | 0,86 | 0,04 | 0,14 | 30 | 35 | 0,58 | 0,18 |  |  |
| C | 0 | 1 | 8,96 | -8,97 | 1 | 0 | 0,67 | 0,04 | 0,14 | 30 | 41 | 0,58 | 0,18 | 7 / 655 |  |
| D | 0 | 0,5 | 2,44 | 0,11 | 0,4 | 0,03 | 0,64 | 0,04 | 0,14 | 30 | 34 | 0,58 | 0,19 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 48 | 0,58 | 0,19 |  | 4 / 0 / 2192 |
| F | 0 | 0,87 | 5,34 | -6,15 | 0,93 | 0 | 0,62 | 0,04 | 0,14 | 30 | 33 | 0,58 | 0,18 |  |  |
| G | 0 | 0,4 | 1,44 | -0,94 | 0,37 | 0 | 0,69 | 0,04 | 0,14 | 30 | 47 | 0,58 | 0,17 |  |  |
| H | 0 | 1 | 8,48 | -8,28 | 1 | 0 | 0,67 | 0,04 | 0,14 | 30 | 43 | 0,58 | 0,17 |  |  |

## R3-C gentagelseskontrol · ample · M1 · S1 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,21 | -0,04 | 0 | 0 | 0 | 0,73 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,07 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,28 | -0,25 | 0 | 0 | 0,02 | 0,9 | 1 | – | 1 | 0 | 1 | 0,31 / 28 |  |
| D | 0 | 0 | 0,22 | -0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 0,99 |  | 1 / 0 / 246 |
| F | 0 | 0 | 0,42 | -0,52 | 0,03 | 0 | 0,01 | 0,68 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,23 | -0,06 | 0 | 0 | 0,03 | 0,84 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,68 | 0 | 0 | 0,02 | 0,78 | 1 | – | 1 | 0 | 1 |  |  |

## R3-C gentagelseskontrol · real · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,89 | -1,53 | 0,07 | 0 | 0,1 | 0,17 | 0,69 | 30 | 3 | 0 | 0,53 |  |  |
| B | 0 | 0 | 0,79 | -0,56 | 0 | 0 | 0,87 | 0,06 | 0,94 | 30 | 3 | 0 | 0,38 |  |  |
| C | 0 | 0,93 | 7,8 | -7,85 | 1 | 0 | 0,78 | 0,05 | 0,92 | 30 | 3 | 0 | 0,38 | 5,91 / 559 |  |
| D | 0 | 0,57 | 3,62 | 3,82 | 0 | 0,7 | 0,61 | 0,08 | 0,87 | 30 | 3 | 0 | 0,41 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,96 | 30 | 3 | 0 | 0,38 |  | 109 / 0 / 502 |
| F | 0 | 0,6 | 3,9 | -4,08 | 0,77 | 0 | 0,61 | 0,06 | 0,86 | 30 | 3 | 0 | 0,4 |  |  |
| G | 0 | 0,33 | 1,43 | 0,63 | 0,1 | 0,27 | 0,63 | 0,08 | 0,87 | 30 | 3 | 0 | 0,42 |  |  |
| H | 0 | 0,67 | 7,52 | -6,85 | 1 | 0 | 0,74 | 0,04 | 0,91 | 30 | 3 | 0 | 0,38 |  |  |

## R3-C gentagelseskontrol · real · M1 + hukommelse 0,5 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,69 | -1,14 | 0,03 | 0 | 0,11 | 0,18 | 0,7 | 30 | 3 | 0 | 0,53 |  |  |
| B | 0 | 0 | 0,74 | -0,38 | 0,03 | 0 | 0,87 | 0,06 | 0,94 | 30 | 3 | 0 | 0,38 |  |  |
| C | 0 | 0,93 | 7,64 | -7,68 | 1 | 0 | 0,78 | 0,05 | 0,92 | 30 | 3 | 0 | 0,38 | 5,72 / 542 |  |
| D | 0 | 0,6 | 4,57 | 4,16 | 0 | 0,8 | 0,61 | 0,07 | 0,86 | 30 | 3 | 0 | 0,41 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,96 | 30 | 3 | 0 | 0,38 |  | 111 / 0 / 591 |
| F | 0 | 0,53 | 3,38 | -3,62 | 0,7 | 0 | 0,61 | 0,07 | 0,86 | 30 | 3 | 0 | 0,4 |  |  |
| G | 0 | 0,5 | 2,05 | 1,07 | 0,07 | 0,47 | 0,63 | 0,08 | 0,87 | 30 | 3 | 0 | 0,41 |  |  |
| H | 0 | 0,7 | 7,09 | -6,68 | 1 | 0 | 0,74 | 0,04 | 0,91 | 30 | 3 | 0 | 0,38 |  |  |

## R3-C gentagelseskontrol · gap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,72 | -0,89 | 0 | 0 | 0,05 | 0,29 | 0,63 | 30 | 3 | 0 | 0,6 |  |  |
| B | 0 | 0 | 0,83 | -0,85 | 0,03 | 0 | 0,22 | 0,33 | 0,66 | 30 | 3 | 0 | 0,52 |  |  |
| C | 0 | 0,57 | 3,03 | -3,18 | 1 | 0 | 0,21 | 0,26 | 0,73 | 30 | 3 | 0 | 0,47 | 1,63 / 211 |  |
| D | 0 | 0,5 | 3,31 | 3,15 | 0 | 0,5 | 0,29 | 0,14 | 0,84 | 30 | 3 | 0 | 0,39 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,85 | 30 | 3 | 0 | 0,49 |  | 41 / 0 / 1241 |
| F | 0 | 0,13 | 3,46 | -3,66 | 0,8 | 0 | 0,06 | 0,11 | 0,68 | 30 | 3 | 0 | 0,46 |  |  |
| G | 0 | 0,37 | 0,9 | 1,09 | 0,03 | 0,33 | 0,29 | 0,14 | 0,86 | 30 | 3 | 0 | 0,41 |  |  |
| H | 0 | 0,4 | 4,65 | -4,22 | 0,97 | 0 | 0,25 | 0,16 | 0,8 | 30 | 3 | 0 | 0,42 |  |  |

## R3-C gentagelseskontrol · multigap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,07 | 0,75 | -0,86 | 0,13 | 0 | 0,12 | 0,19 | 0,76 | 30 | 3 | 0 | 0,56 |  |  |
| B | 0 | 0 | 0,76 | -0,76 | 0,07 | 0 | 0,45 | 0,18 | 0,81 | 30 | 3 | 0 | 0,45 |  |  |
| C | 0 | 0 | 1,98 | -2,19 | 0,67 | 0 | 0,02 | 0,36 | 0,59 | 30 | 3 | 0 | 0,58 | 1,6 / 177 |  |
| D | 0 | 0 | 0,34 | -0,07 | 0 | 0 | 0,04 | 0,47 | 0,6 | 30 | 3 | 0 | 0,59 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,85 | 30 | 3 | 0 | 0,48 |  | 43 / 0 / 535 |
| F | 0 | 0,13 | 2,07 | -2,53 | 0,7 | 0 | 0,07 | 0,16 | 0,64 | 30 | 3 | 0 | 0,53 |  |  |
| G | 0 | 0 | 0,39 | -0,13 | 0 | 0 | 0,14 | 0,32 | 0,7 | 30 | 3 | 0 | 0,52 |  |  |
| H | 0 | 0 | 3,4 | -3,32 | 0,47 | 0 | 0,06 | 0,34 | 0,55 | 30 | 3 | 0 | 0,54 |  |  |

## R3-C gentagelseskontrol · small · M1 · S2 (lille)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,73 | 8,79 | -8,82 | 1 | 0 | 0,21 | 0,06 | 0,14 | 30 | 41 | 0,58 | 0,2 |  |  |
| B | 0 | 0,37 | 1,81 | -1,58 | 0,5 | 0 | 0,85 | 0,04 | 0,14 | 30 | 43 | 0,58 | 0,18 |  |  |
| C | 0 | 1 | 9,3 | -9,22 | 1 | 0 | 0,67 | 0,05 | 0,14 | 30 | 36 | 0,58 | 0,17 | 7,25 / 676 |  |
| D | 0 | 0,47 | 2,16 | 0,33 | 0,33 | 0,07 | 0,66 | 0,04 | 0,14 | 30 | 36 | 0,58 | 0,19 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,14 | 30 | 37 | 0,58 | 0,19 |  | 5 / 0 / 2276 |
| F | 0 | 0,87 | 5,04 | -6,47 | 1 | 0 | 0,62 | 0,04 | 0,14 | 30 | 35 | 0,58 | 0,18 |  |  |
| G | 0 | 0,43 | 1,57 | -1,81 | 0,4 | 0 | 0,65 | 0,04 | 0,14 | 30 | 37 | 0,58 | 0,18 |  |  |
| H | 0 | 1 | 8,51 | -8,8 | 1 | 0 | 0,64 | 0,04 | 0,14 | 30 | 34 | 0,58 | 0,18 |  |  |

## R3-C gentagelseskontrol · ample · M1 · S2 (normal)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0 | 0,22 | 0 | 0 | 0 | 0 | 0,72 | 1 | – | 1 | 0 | 1 |  |  |
| B | 0 | 0 | 0,21 | -0,03 | 0 | 0 | 0,04 | 0,93 | 1 | – | 1 | 0 | 1 |  |  |
| C | 0 | 0 | 0,31 | -0,3 | 0 | 0 | 0,02 | 0,91 | 1 | – | 1 | 0 | 1 | 0,32 / 30 |  |
| D | 0 | 0 | 0,22 | 0,01 | 0 | 0 | 0,01 | 0,83 | 1 | – | 1 | 0 | 1 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,99 | 30 | 3 | 0 | 0,99 |  | 1 / 0 / 493 |
| F | 0 | 0 | 0,39 | -0,44 | 0 | 0 | 0,01 | 0,69 | 1 | – | 1 | 0 | 1 |  |  |
| G | 0 | 0 | 0,22 | 0 | 0 | 0 | 0,03 | 0,82 | 1 | – | 1 | 0 | 1 |  |  |
| H | 0 | 0 | 0,63 | -0,66 | 0 | 0 | 0,01 | 0,76 | 1 | – | 1 | 0 | 1 |  |  |

## R3-C gentagelseskontrol · tiny · M1 · S1 (nødsti) (nødsti)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,67 | 9,48 | -10,92 | 1 | 0 | 0,28 | 0,05 | 0,04 | 30 | 98 | 0,9 | 0,15 |  |  |
| B | 0,17 | 0,37 | 1,84 | -1,44 | 0,43 | 0 | 0,89 | 0,03 | 0,04 | 30 | 71 | 0,9 | 0,14 |  |  |
| C | 0 | 1 | 9,84 | -10,1 | 1 | 0 | 0,72 | 0,03 | 0,04 | 30 | 88 | 0,9 | 0,14 | 8,08 / 750 |  |
| D | 0 | 0,57 | 3,13 | -1,82 | 0,43 | 0,03 | 0,71 | 0,03 | 0,04 | 30 | 86 | 0,9 | 0,14 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 0,04 | 30 | 64 | 0,9 | 0,16 |  | 5 / 0 / 3486 |
| F | 0 | 0,8 | 7,52 | -7,57 | 0,93 | 0 | 0,67 | 0,04 | 0,04 | 30 | 78 | 0,9 | 0,14 |  |  |
| G | 0 | 0,47 | 2,07 | -2,7 | 0,5 | 0 | 0,76 | 0,03 | 0,04 | 30 | 90 | 0,9 | 0,14 |  |  |
| H | 0 | 1 | 9,59 | -9,9 | 1 | 0 | 0,72 | 0,03 | 0,04 | 30 | 84 | 0,9 | 0,14 |  |  |

## baseline (v1) · multigap · M1 · S1 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,07 | 2,65 | -1,94 | 0,83 | 0,17 | 0,14 | 0,09 | 1 | – | 1 | 0 | 0 |  |  |
| B | 0,5 | 0,7 | 3,21 | -3,75 | 0,7 | 0 | 0,67 | 0,09 | 1 | – | 1 | 0 | 0 |  |  |
| C | 0,37 | 0,07 | 7,46 | -8,41 | 1 | 0 | 0,11 | 0,29 | 1 | – | 1 | 0 | 0 | 5,12 / 537 |  |
| D | 0 | 0 | 3,65 | 3,2 | 0 | 0,6 | 0,22 | 0,14 | 1 | – | 1 | 0 | 0 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 1 | – | 1 | 0 | 0 |  | 1 / 0 / 246 |
| F | 0,33 | 0,17 | 4,8 | -5,72 | 1 | 0 | 0,19 | 0,09 | 1 | – | 1 | 0 | 0 |  |  |
| G | 0,5 | 0,13 | 1,85 | -1,01 | 0,57 | 0 | 0,27 | 0,13 | 1 | – | 1 | 0 | 0 |  |  |
| H | 0,4 | 0,1 | 8,47 | -8,61 | 1 | 0 | 0,14 | 0,16 | 1 | – | 1 | 0 | 0 |  |  |

## baseline (v1) · multigap · M1 · S2 (hul)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,07 | 2,85 | -2,14 | 0,8 | 0,17 | 0,13 | 0,08 | 1 | – | 1 | 0 | 0 |  |  |
| B | 0,67 | 0,87 | 4,81 | -4,65 | 0,87 | 0 | 0,65 | 0,07 | 1 | – | 1 | 0 | 0 |  |  |
| C | 0,4 | 0,1 | 7,86 | -8,87 | 1 | 0 | 0,12 | 0,3 | 1 | – | 1 | 0 | 0 | 5,28 / 568 |  |
| D | 0,03 | 0 | 3,55 | 3,22 | 0,03 | 0,6 | 0,22 | 0,15 | 1 | – | 1 | 0 | 0 |  |  |
| E | – | 0 | – | – | – | – | 0 | 0 | 1 | – | 1 | 0 | 0 |  | 1 / 0 / 493 |
| F | 0,3 | 0,1 | 5,24 | -5,62 | 1 | 0 | 0,17 | 0,09 | 1 | – | 1 | 0 | 0 |  |  |
| G | 0,17 | 0,1 | 1,75 | -0,47 | 0,4 | 0 | 0,24 | 0,11 | 1 | – | 1 | 0 | 0 |  |  |
| H | 0,23 | 0,1 | 8,58 | -8,02 | 1 | 0 | 0,15 | 0,16 | 1 | – | 1 | 0 | 0 |  |  |

## baseline (v1) · tiny · M1 · S1 (nødsti) (nødsti)

| Profil | kollaps | frosset | abs(e) | bias | lavt | højt | ekstr. | passende | nye | min.afst. | maks.vis. | nødsti | vægt | C løb./forsink. | E slut/>1000/maks.p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 0 | 0,97 | 13,45 | -13,03 | 0,8 | 0,17 | 0,29 | 0,06 | 0,04 | 1 | 109 | 0 | 0 |  |  |
| B | 0,2 | 0,8 | 5,13 | 3,31 | 0,4 | 0,4 | 0,9 | 0,02 | 0,04 | 1 | 64 | 0 | 0 |  |  |
| C | 0,4 | 1 | 12,43 | -9,13 | 0,8 | 0,2 | 0,73 | 0,03 | 0,04 | 1 | 84 | 0 | 0 | 11,31 / 670 |  |
| D | 0,2 | 1 | 9,86 | 0,04 | 0,47 | 0,4 | 0,73 | 0,03 | 0,04 | 1 | 90 | 0 | 0 |  |  |
| E | – | 0,4 | – | – | – | – | 0 | 0 | 0,04 | 1 | 64 | 0 | 0 |  | 52 / 0,4 / 5942 |
| F | 0,33 | 0,93 | 11,63 | -6,01 | 0,73 | 0,2 | 0,69 | 0,03 | 0,04 | 1 | 86 | 0 | 0 |  |  |
| G | 0,37 | 1 | 7,58 | -0,19 | 0,53 | 0,4 | 0,76 | 0,03 | 0,04 | 1 | 84 | 0 | 0 |  |  |
| H | 0,4 | 1 | 12,31 | -8,76 | 0,8 | 0,2 | 0,74 | 0,03 | 0,04 | 1 | 78 | 0 | 0 |  |  |

