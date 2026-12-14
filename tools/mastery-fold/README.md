# Isoleret mestringsmotor (Læringsprogression, FASE 0.4)

**Status: isoleret prototype. Ikke koblet til appen, databasen eller Lærligverset. Ingen tærskler er godkendt (E8).**

| Fil | Indhold |
|---|---|
| `fold.mjs` | Motoren: `foldMastery(input, params, now)`, ren og deterministisk, ingen afhængigheder |
| `mutation.mjs` | Negative kontroller: kopier af motoren med én bevidst fejl hver; kopierne slettes bagefter |
| `simulate.mjs` | Syntetiske elevforløb, konfigurationer A-D (kun syntetisk stresstest) |
| `holdout-kriterier.json` | Kriterier skrevet før den første holdout-kørsel |
| `bench.mjs` | Tid og hukommelse ved 10 til 1.000.000 hændelser |

## Reproducér FASE 0.4-baselinen

```
MASTERY_FOLD_MODULE=tools/mastery-fold/fold.mjs node --test tests/mastery/*.test.mjs
```

Forventet: 93 tests, 92 bestået, 0 fejlet, 0 sprunget over, 1 TODO.
Uden `MASTERY_FOLD_MODULE`: 8 bestået (suitens egenkontrol), 85 TODO.

**S11b er en afventende ejerbeslutning (E8), ikke en normativt godkendt test.** Den står som TODO og tæller ikke som
bestået, selv om motoren opfylder den.

`tests/mastery/` ligger uden for `tests/unit` og køres ikke af CI.

Kørselsoutput (`*-output.txt`, `sim-resultat-*.json`, `.mutants/`) committes ikke.
