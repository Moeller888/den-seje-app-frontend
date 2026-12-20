# Isoleret mestringsmotor (Læringsprogression, FASE 0.4-0.6)

**Status: isoleret prototype. Ikke koblet til appen, databasen eller Lærligverset. Ingen tærskler er godkendt (E8).**

| Fil | Indhold |
|---|---|
| `fold.mjs` | Motoren: `foldMastery(input, params, now)`, ren og deterministisk, ingen afhængigheder |
| `mutation.mjs` | Negative kontroller: kopier af motoren med én bevidst fejl hver; kopierne slettes bagefter |
| `simulate.mjs` | Syntetiske elevforløb, konfigurationer A-D (kun syntetisk stresstest) |
| `holdout-kriterier.json` | Kriterier skrevet før den første holdout-kørsel |
| `bench.mjs` | Tid og hukommelse ved 10 til 1.000.000 hændelser |
| `sim-model.mjs`, `sim-aggregat.mjs`, `eval-runner.mjs` | Syntetisk elevmodel, aggregering og genoptagelig, hukommelsesbegrænset kørsel (FASE 0.5-0.6) |
| `evidens-udvaelger.mjs` | Isoleret prototype for evidensudvælgelse (FASE 0.6). Ikke forbundet med platformen |
| `configs-fase05.mjs`, `configs-fase06.mjs` | Parameterhypoteser (E8 afventer) |
| `sim-mutation.mjs` | Negative kontroller af simulationsmodellens tests |
| `checkpoint-kontrol.mjs` | Skrivebeskyttet integritetskontrol af et checkpoint; køres før hver genoptagelse (V01-V05) |
| `../../tests/mastery/vaerktoej.test.mjs` | Regressionstests for checkpointkontrollen og mutationsværktøjernes krav om grøn basiskørsel (V01-V07) |
| `ny-evaluering-kriterier.json`, `ny-evaluering-06-kriterier.json` | Kriterier fastlåst før kørsel |

## Reproducér FASE 0.4-baselinen

```
MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node --test tests/mastery/*.test.mjs
```

Forventet (FASE 0.6): 147 tests, 146 bestået, 0 fejlet, 0 sprunget over, 1 TODO.
Uden `MASTERY_FOLD_MODULE`: 42 bestået (suitens egenkontrol, simulationsmodellens 27 tests og værktøjstestene V01-V07), 105 TODO.
TODO er ikke bestået: en kørsel med mange TODO betyder, at motoren mangler.

**S11b er en afventende ejerbeslutning (E8), ikke en normativt godkendt test.** Den står som TODO og tæller ikke som
bestået, selv om motoren opfylder den.

`tests/mastery/` ligger uden for `tests/unit` og køres ikke af CI.

Kørselsoutput (`*-output.txt`, `sim-resultat-*.json`, `.mutants/`) committes ikke.

## Status og kendte begrænsninger (FASE 0.6, K2)

**Udviklingsbaseline, ikke produktionsklar.** Motoren er isoleret og ikke forbundet med platformen. En commit
godkender ikke motoren til produktion. Hypoteseparametrene (E8) er ikke kalibreret, og S11b står som TODO, fordi den
afventer en ejerbeslutning. Den er ikke normativt godkendt.

**To kendte fejl i simulationsmodellens opgaveudvælgelse (`pick` i `sim-model.mjs`). De er ikke rettet, fordi filen er
fastlåst for `ny_evaluering_06`:**
1. **Mulig uendelig løkke** ved genbrug (`opts.reuse`), når der bedes om et delmål, som ikke findes i banken
   (bankstørrelse ≤ 1). Ved bankstørrelse 0 med genbrug returneres desuden en opgave uden for banken.
   Ingen planlagt kørsel kan nå fejlen. Genbrug bruges kun i `genbrug` med R2, som aldrig beder om et delmål.
2. **Tavst skift til et andet delmål**, når det ønskede delmål er udtømt (uden genbrug). Skiftet registreres ikke.
   Det kræver mindst 100 brugte opgaver af samme type og delmål. Ruten P1 bruger højst 4 opgaver pr. session, så det er
   umuligt ved 14 og 20 sessioner. Ved 40 sessioner (`muligheder`) er det kontrolleret empirisk med en instrumenteret
   kopi på præcis de samme elever. Resultatet står i rapporten for fase 0.6.

Begge rettes i en særskilt, versionssikret simulationsmodel (0.6.1) med ny fastlåsning, hvis evalueringsgrundlaget
påvirkes. Indtil da er fejlene tekniske blokeringer for nye kørsler, der bruger genbrug med delmål eller mange sessioner.

**Uafsluttet horisontanalyse.** Planen `muligheder` er sat på pause ved 248 af 324 batches (ejerordre). 10 og 20
sessioner er fuldt kørt. Ved 40 sessioner mangler D5 under GS (4 batches), D10, D6, D8 og N7. Fire af cellerne ved
40 sessioner (D8 under GS og N7 under E, EW og GS) er **ikke** kontrolleret for det tavse delmålsskift og må ikke køres
på den nuværende model. Analysen afsluttes i en ny modelversion med indbyggede kontroller. Den historiske kørsel
blandes ikke med den nye.

**Kør altid** `node tools/mastery-fold/checkpoint-kontrol.mjs <checkpoint> --plan <plan>` **før en genoptagelse.**
Runneren selv springer ulæselige linjer over.

## CI-gates og godkendelsesvej (CI-leverancen; reviewrettelser F-1, F-7, F-10)

Fire check i `.github/workflows/mastery.yml`: `mastery-historisk` (motor 0.3.0), `mastery-pilot` (motor 0.5.0 med
`tests/mastery/support/pilot-forventninger.mjs`), `mastery-ci-selvtest` (`tests/mastery-ci` gennem samme wrapper og
`tests/mastery-ci/ci-manifest-selvtest.json`) og `mastery-manifest-vagt` (kun pull requests).

Lokalt (samme kommandoer som i CI; `--gate` er obligatorisk, og `--commit` skal være den udtjekkede commit):

```
MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs       node tools/mastery-fold/ci-mastery.mjs --gate historisk
MASTERY_FOLD_MODULE=tools/mastery-fold/fold-0.5.0.mjs node tools/mastery-fold/ci-mastery.mjs --gate pilot
MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs       node tools/mastery-fold/ci-mastery.mjs --gate selvtest
node <basis>/tools/mastery-fold/manifest-vagt.mjs --basis <basis-mappe> --pr <pr-mappe>
```

En legitim ændring af en test, en forventning, et manifest, en motor eller vagten selv:

1. Ret filerne. Opdatér de bindinger, ændringen berører: testidentiteter i manifestet (håndskrevet, ikke læst fra en
   kørsel), `forventninger.sha256` i `ci-manifest-pilot.json` (SHA-256 af `pilot-forventninger.mjs`) og
   `motor.kode_sha256` ved en (ikke låst) motorændring. Gaterne afviser, indtil bindingerne passer.
2. Ændrings-PR'en viser `KRÆVER EJERGODKENDELSE` i `mastery-manifest-vagt` og udskriver et godkendelsesforslag med
   de nye filhashes.
3. Ejeren beslutter. Godkendelsen er en post i `tests/mastery-ci/godkendelser.json` (id, dato, ejerbeslutning, filer →
   SHA-256 eller null for sletning) i en særskilt PR, der selv er rød, indtil ejeren merger den.
4. Ændrings-PR'en køres igen og viser `GODKENDT`, fordi basis nu indeholder godkendelsen af præcis disse filhashes.

Første etablering (basis uden vagt) giver `INGEN BETROET BASIS` og godkendes kun ved ejerens bevidste merge.
Vagten er en lokal, teknisk beskyttelse: under `pull_request` kører workflowet fra PR'ens merge-commit, så en PR kan
ændre workflowet. Reel håndhævelse (krævede check i regelsættet, review af en anden end forfatteren eller en betroet
workflow-konfiguration) er ikke etableret.
