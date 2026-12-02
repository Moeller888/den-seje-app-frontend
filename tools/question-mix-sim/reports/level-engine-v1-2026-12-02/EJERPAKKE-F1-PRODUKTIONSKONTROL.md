# Ejerpakke: F1-produktionskontrol (til særskilt godkendelse)

**Status:** klargjort og verificeret på syntetiske data. **IKKE KØRT.** Ingen underagent må køre den eller se
resultatet af K2–K4.

| | |
|---|---|
| Fil | `tools/question-mix-sim/f1-production-check.sql` (version 2, 168 linjer, UTF-8) |
| SHA-256 | `866555fcb098260e77df0fa399b175e825130b6c1663fb0db973699907133b2f` |
| Test | `tests/unit/level-engine-f1-check.test.mjs` (6 tests, PGlite, syntetiske data) |
| Udførelse | Ejeren, i Supabase SQL-editoren, én forespørgsel ad gangen i rammen nedenfor |

Kontrollér hashen før kørsel: `sha256sum tools/question-mix-sim/f1-production-check.sql`. Den fulde SQL står i
filen. Den gengives ikke her, så der kun findes én kilde.

## Godkendelser: to trin

1. **Første ejerhandling (kun opgavebanken):** K0a, K0b og K1. Ingen elevdata.
2. **Anden ejerhandling (aggregerede elevoplysninger):** K2, K3 og K4. Kræver eksplicit, særskilt godkendelse.

## Rammen (bindende for hver forespørgsel)

```
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
<én forespørgsel>;
ROLLBACK;
```

- **K0a køres først.** Den skal vise `read_only = on` og `statement_timeout = 5s`. Ellers STOP.
- **K0b køres derefter.** Den skal returnere 0 rækker. Ellers STOP, fordi skemaet afviger.

## De seks forespørgsler

| # | Formål | Tabeller | Outputkolonner | Elevdata |
|---|---|---|---|---|
| K0a | Bekræfter, at rammen er håndhævet | ingen | `read_only`, `statement_timeout` | nej |
| K0b | Skema-preflight: manglende kolonner | `information_schema.columns` | `table_name`, `column_name` (0 rækker = ok) | nej |
| K1 | Opgavebankens sammensætning: aktive, niveausatte opgaver pr. fag × celle × svarformat | `questions` | `fag`, `celle`, `answer_format`, `aktive_opgaver` | nej |
| K2 | Elever pr. fag × svarhistorik × niveau (er der elever med lang historik på meget lave niveauer?) | `student_subject_level` | `fag`, `svar`, `niveau`, `elever_afrundet` | aggregeret |
| K3 | Afstand mellem elevens niveau før svaret og opgavens niveau, pr. fag × svarnummer; andel rigtige | `student_level_fold_log`, `question_instances`, `questions` | `fag`, `svarnr`, `afstand_celler`, `svar_afrundet`, `elever_afrundet`, `andel_rigtige` | aggregeret |
| K4 | Tegn på udtømning: elever med ≥ 150 svar fordelt på antal ubrugte, servérbare opgaver inden for ±1 celle | `student_subject_level`, `profiles` (kun `active_domains`), `questions`, `question_instances` + `question_is_servable` | `fag`, `ubrugte_naer_niveau`, `niveau`, `elever_afrundet` | aggregeret |

**Forventet belastning:**
- K1 og K2 er enkelte tabelscanninger (cirka 8.000 opgaver; én række pr. elev og fag).
- K3 er én scanning af fold-loggen med opslag på primærnøgler.
- K4 laver for hver elev med mindst 150 svar ét intervalopslag (`idx_questions_objective_level`) og ét
  `NOT EXISTS` (`idx_student_question_instance`).

Ved pilotens skala er det millisekunder. Timeout er 5 s pr. sætning, låse-timeout 1 s.

## Verifikation af ordrens seks punkter

| # | Krav | Resultat |
|---|---|---|
| 1 | Små grupper kan ikke rekonstrueres gennem totaler eller kombinationer | Grupper under 5 elever **udelades helt** (`HAVING`), så deres eksistens ikke afsløres. Alle antal **afrundes til nærmeste 5**, og der er **ingen totaler**. **Restrisiko:** K2 (svarhistorik ≥ 150 × niveau ≤ 286) og K4 (lavt niveau) overlapper. Differensen mellem dem kan afgrænse en udeladt gruppe til et interval (mindst ±5 på grund af afrundingen), men ikke til et bestemt antal og aldrig til en bestemt elev. Testet: gruppen på 2 elever er fraværende; 7 elever vises som 5. |
| 2 | K3 bruger historisk korrekt sværhedsgrad | **Der findes ingen historisk kopi** af opgavens sværhedsgrad (hverken på `question_instances` eller i fold-loggen), så K3 bruger den nuværende `difficulty_level`. Elevens niveau (`level_before`) **er** historisk korrekt. Repoets migrationer har ikke ændret `difficulty_level` efter fold-loggens oprettelse (20261029120000); de senere engelsk-aktiveringer ændrer kun `is_active`. **Restrisiko:** ændringer uden for migrationerne efterlader intet spor. |
| 3 | K4 bruger produktionens kriterier | K4 bruger samme filtre som `get_level_questions_for_student`: aktiv, niveausat, `question_is_servable` og ikke serveret for eleven. Fagets domæner er de samme som i `get-next-question/scope.ts`: historie = elevens tildelte historiedomæner, ellers alle 11; engelsk = `english`; dansk = `danish`. Testet: en ikke-servérbar opgave og en opgave i et ikke-tildelt domæne tælles ikke med, og uden tildeling tælles den sidste med. **Ikke med:** kursusfilteret 20261120150000 (ikke anvendt i produktion pr. 2026-12-02) og Lærligverse-målretning. |
| 4 | Ingen dobbelttælling | Fold-loggen har én række pr. opgaveinstans (primærnøgle `question_instance_id`). En gentagelse genbruger instansen (`repeat_count + 1`) og tilføjer ingen række, og joins til `question_instances` og `questions` er 1:1. Testet: en gentagelse ændrer ikke K3. |
| 5 | Skemaafvigelser stopper kontrolleret | K0b lister manglende kolonner (0 rækker = ok). En forespørgsel på en manglende kolonne fejler i stedet for at give delvise data. Testet med en omdøbt kolonne i en transaktion, der rulles tilbage. |
| 6 | READ ONLY og statement_timeout håndhæves af mekanismen | **Ikke via Supabase MCP `execute_sql`.** Guardens egen `evalSql` afviser rammen (`BEGIN`) og K4 (app-funktion), men tillader K0a–K3. Uden rammen gælder kun serverens standard-timeout. Valgt mekanisme: **SQL-editoren med rammen.** I PGlite er det verificeret, at rammen afviser skrivning og sætter 5 s. At **SQL-editoren** faktisk håndhæver den, kan kun verificeres ved selve kørslen: K0a er probe-trinnet, og hvis rækken ikke vises, eller værdierne ikke er `on`/`5s`, stoppes der. |

## Hvad resultatet kan og ikke kan sige

- **K2 og K4 sammen** viser, om F1 forekommer: mange elever med lang historik på lavt niveau og 0 ubrugte opgaver nær
  niveauet.
- **K3** viser, om eleverne får opgaver langt over deres niveau, og hvor ofte de svarer rigtigt på dem.
- **K1** er grundlaget for at finde tynde niveauintervaller pr. fag. Metoden står i `../../README-level-engine-sim.md` §4c.
- Resultatet er aggregeret og siger intet om enkelte elever. Et lavt niveau kan også være korrekt for en elev, der
  faktisk har svært ved faget.
