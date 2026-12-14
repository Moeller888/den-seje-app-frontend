# Fastlåsning: runde 2-kandidaten og holdout-kriterierne (2026-12-02)

Dette dokument er committet lokalt **før** holdout-kørslen blev startet. Hverken kandidaten eller kriterierne
ændres på grundlag af holdout-resultaterne. Hvis kandidaten ikke består, rapporteres det som et negativt
resultat. En eventuel senere optimering kræver et nyt, uafhængigt valideringsgrundlag (nye seeds og scenarier).

Baggrund: kandidaten blev tilføjet **efter** runde 1 (seeds S1), som viste, at gentagelser, der ikke foldes,
fryser niveauet. S1-tallene for kandidaten er derfor ikke evidens. Kun holdout tæller.

## Kandidaten (præcis implementering, `level-engine-sim.mjs` v1.1.0)

Politikkonfiguration (`POLICIES["R2: D R1 g30 fold ≤ 2 + gentagelser foldes"]`):

```
{ kind: "D", near: 1, gap: 30, foldFar: 2, foldRepeats: true }
```

Adfærd pr. svar, i denne rækkefølge:

1. **Udvælgelsen er produktionens.** Kandidater hentes med `get_level_questions_for_student`-emuleringen og
   ordnes med `orderByLevel`, begge importeret fra produktionskoden.
2. **Nær gentagelse.** Hvis den første nye opgave ligger mere end `near` = 1 celle (≈ 286 niveauer) fra elevens
   niveau, eller hvis der ingen ny opgave er, serveres i stedet en allerede besvaret, automatisk bedømt opgave.
   Den skal ligge højst 1 celle fra niveauet og være vist for **mindst 30 svar siden** (t − sidst vist ≥ 30).
   Valget: nærmeste niveau, så ældste, så id.
3. **Ingen tilladt gentagelse.** Så serveres den nye opgave, uanset afstand. Hvis der ingen ny opgave er, bruges
   produktionens nødgentagelse (forkerte først, ældste først). **Nødgentagelsen respekterer ikke
   minimumsafstanden.** Den forekommer kun ved total udtømning af banken.
4. **Fold.** Svaret flytter niveauet med produktionens `foldLevel` (uændret trinregel 150/15/3×/√), hvis opgaven
   er automatisk bedømt og ikke er et langt svar, **og** |opgavens niveau − elevens niveau| **≤ 2 celler**.
   Afstanden er strengt *større end* 2 celler for at blive sprunget over, og beskyttelsen gælder i begge retninger,
   altså også alt for lette opgaver.
5. **Gentagelser foldes** efter samme regel (`foldRepeats`). En nær gentagelse (≤ 1 celle) foldes altid, og en
   nødgentagelse kun hvis den ligger ≤ 2 celler fra niveauet. I produktionen foldes gentagelser aldrig. Det er
   kandidatens væsentligste afvigelse.
6. **Ingen læringsmodel.** Gentagelse løfter ikke sandsynligheden for et rigtigt svar, undtagen i holdout-scenariet
   med den hypotetiske hukommelsesmodel `memory` = 0,5 (se nedenfor).

F3-trinreglen ændres **ikke** i kandidaten.

## Holdout (planlagt i `planSuite("holdout")`, 48 konfigurationer, 30 elever/profil, 1.000 svar)

- Seeds **S2** (aldrig brugt i udviklingen).
- Profilerne A–H.
- Alle ni F1-politikker (baseline, A–D fra runde 1 og de to runde 2-kandidater) × fire scenarier = 36 konfigurationer:
  - H1 `real · M3` (skarp svarmodel, a 2,5);
  - H2 `uniform · M4` (høj slip 0,15);
  - H3 `gap · M2` (flad svarmodel, a 0,6; banken mangler intervallet 4.000–6.000);
  - H4 `real · M1 + hukommelse 0,5`: en opgave, eleven tidligere har svaret rigtigt på, får P' = P + 0,5·(1 − P).
    Scenariet tester, om en gætter kan "huske sig op".
- Seks F3-trinregler × (ample · M3, ample · M4) = 12 konfigurationer. De er beskrivende, ikke en del af beslutningen her.

## Kriterier for kandidaten (alle skal bestås; vurderes pr. profil og pr. scenarie)

"Real/uniform-scenarierne" er H1, H2 og H4. "Gap" er H3, et stressscenarie: elever med θ75 i det manglende interval
kan ikke få passende opgaver uanset motor. Derfor sammenlignes kandidaten dér med baseline i stedet for med en
absolut grænse.

| # | Spørgsmål | Kriterium |
|---|---|---|
| K1 | Kollaps elimineret? | `collapsedToFloor` ≤ 0,05 for hver profil A–D, F–H i hvert scenarie, og middel ≤ 0,02. |
| K2 | Lav niveauafvigelse? | H1/H2/H4: middel af abs(e)-median ≤ 1,0 celle, og hver profil ≤ 2,0. H3: middel ≤ baseline. |
| K3 | Stærke elever fastlåses ikke? | H1/H2/H4: profil A abs(e)-median ≤ 1,0 og `stuckLow` ≤ 0,10. H3: A `stuckLow` ≤ baseline + 0,10. |
| K4 | Fremgang/tilbagegang registreres? | H1/H2/H4: `neverRecovered` ≤ 0,10 for C, D, G og H. |
| K5 | Gættere kan ikke huske sig op? | I alle fire scenarier for E: slutniveau-median ≤ 286, `above1000AtEnd` ≤ 0,05 og niveau efter de første 20 % (p90) ≤ 1.000. |
| K6 | Rimelig gentagelsesfrekvens? | H1/H2/H4: andel nye opgaver (middel over profiler) ≥ 0,25. |
| K7 | Ingen opgave gentages uforholdsmæssigt? | `maxServesMax` ≤ 34 (loftet, som afstand 30 giver over 1.000 svar). |
| K8 | Minimumsafstand overholdt? | `repeatGapMin` ≥ 30 for hver profil i hvert scenarie. En overtrædelse via nødgentagelse ved total udtømning rapporteres, men bør ikke forekomme i disse banker. |
| K9 | Ingen fastlåsning ved forkert niveau? | H1/H2/H4: `stuckLow` og `stuckHigh` ≤ 0,10 for hver profil A–D, F–H. H3: ≤ baseline + 0,10. |
| K10 | Ekstremt upassende opgaver? | H1/H2/H4: middel `extremeHard` ≤ baseline, og hver profil ≤ 0,25. Opgaver, der ikke foldes, tæller med: de vises stadig for eleven. |

Udfald: **bestået** = alle K1–K10 i alle fire scenarier. Ellers **ikke bestået**, med en liste over hvilke
kriterier der fejlede for hvilke profiler og scenarier. Holdout-resultatet ændrer hverken kandidaten eller
kriterierne. Nul observerede fejl i 240 simulerede elever pr. scenarie er ikke bevis for, at fejlen ikke kan
forekomme.

Den ene ikke-kandidat fra runde 2 (`R2: A R1 g30 + gentagelser foldes`) og politikkerne fra runde 1 køres med for
sammenligningens skyld. De vurderes ikke som kandidater.
