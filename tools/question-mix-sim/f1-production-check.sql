-- F1-produktionskontrol (niveaumotor v1): SKRIVEBESKYTTET og AGGREGERET. KLARGJORT 2026-12-02, IKKE KØRT.
--
-- Må kun køres med særskilt ejer-GO, af ejeren eller af hovedsessionen (aldrig af en underagent), mod
-- produktionen via execute_sql, som LÆRLIG-GUARD stiller som "ask".
--
-- Spørgsmålet: findes niveaukollapset fra simulatoren (F1) hos rigtige elever? Med andre ord: ligger elever
-- med lang svarhistorik på meget lave niveauer, får de opgaver langt fra deres niveau, og mangler der ubrugte
-- opgaver nær deres niveau?
--
-- Hvad forespørgslerne gør og ikke gør:
--   * Rene SELECT-sætninger mod tabeller. Ingen app-funktioner, fordi guarden blokerer execute_sql, der kalder dem.
--   * Ingen skrivning og ingen DDL. Kør hver sætning i en READ ONLY-transaktion med statement_timeout (se K0).
--   * Returnerer ingen elev-id'er, navne, e-mails, individuelle svarhistorikker eller fritekst.
--   * Små grupper: celler med færre end 5 forskellige elever returnerer NULL (vist som "< 5"). Det gælder
--     også antallet af svar.
--   * Fag-mapping svarer præcis til advance_student_level: english → engelsk, danish → dansk, alt andet med
--     learning_objective → historie.
--   * Begrænsning: student_level_fold_log dækker kun FOLDEDE svar (første, automatisk bedømte). Gentagelser
--     indgår ikke. Afstanden måles i forhold til level_before, altså elevens niveau før svaret.
--   * Celle = 10.000/35 ≈ 285,7 niveauer.
--
-- Forventet belastning (verificeret i PGlite på syntetiske data, tests/unit/level-engine-f1-check.test.mjs):
--   K1 scanner questions (≈ 7–8.000 rækker). K2 scanner student_subject_level (én række pr. elev og fag).
--   K3 scanner student_level_fold_log én gang (≈ 1 række pr. foldet svar) med opslag på primærnøglerne i
--   question_instances og questions. K4 laver for hver elev med ≥ 150 svar ét intervalopslag på
--   idx_questions_objective_level og et NOT EXISTS på idx_student_question_instance. Ved pilotens skala
--   (få hundrede elever) er det et spørgsmål om millisekunder.

-- K0: kør hver af K1–K4 sådan:
--   BEGIN READ ONLY; SET LOCAL statement_timeout = '5s'; <forespørgsel>; ROLLBACK;

-- K1: Aktive opgaver pr. fag og celle (niveausatte), plus antal uden niveau. Indeholder ingen elevdata.
SELECT
  CASE q.learning_objective WHEN 'english' THEN 'engelsk' WHEN 'danish' THEN 'dansk' ELSE 'historie' END AS fag,
  CASE WHEN q.difficulty_level IS NULL THEN NULL ELSE least(34, floor((q.difficulty_level - 1) * 35 / 10000.0))::int END AS celle,
  count(*) AS aktive_opgaver,
  count(*) FILTER (WHERE q.answer_format = 'mc') AS mc,
  count(*) FILTER (WHERE coalesce(q.answer_type, 'short') = 'long') AS lange_svar
FROM public.questions q
WHERE q.is_active = true AND q.learning_objective IS NOT NULL
GROUP BY 1, 2
ORDER BY 1, 2 NULLS FIRST;

-- K2: Elever pr. fag × svarhistorik × niveau (antal elever; < 5 → NULL).
WITH b AS (
  SELECT sl.subject AS fag,
    CASE WHEN sl.answered < 50 THEN '0-49' WHEN sl.answered < 150 THEN '50-149' WHEN sl.answered < 300 THEN '150-299'
         WHEN sl.answered < 500 THEN '300-499' ELSE '500+' END AS svar,
    CASE WHEN sl.level <= 143 THEN 'a ≤143' WHEN sl.level <= 286 THEN 'b 144-286' WHEN sl.level <= 1000 THEN 'c 287-1000'
         WHEN sl.level <= 3000 THEN 'd 1001-3000' WHEN sl.level <= 6000 THEN 'e 3001-6000' ELSE 'f >6000' END AS niveau
  FROM public.student_subject_level sl
)
SELECT fag, svar, niveau, CASE WHEN count(*) >= 5 THEN count(*) END AS elever
FROM b GROUP BY fag, svar, niveau ORDER BY fag, svar, niveau;

-- K3: Afstand mellem elevens niveau (før svaret) og den serverede opgaves niveau, i celler, pr. fag og
-- svarnummer. Andel rigtige pr. gruppe. Grupper med < 5 elever → NULL.
WITH f AS (
  SELECT fl.subject AS fag, fl.student_id, fl.was_correct,
    (q.difficulty_level - fl.level_before) / (10000 / 35.0) AS afstand,
    row_number() OVER (PARTITION BY fl.student_id, fl.subject ORDER BY fl.folded_at, fl.question_instance_id) AS nr
  FROM public.student_level_fold_log fl
    JOIN public.question_instances qi ON qi.id = fl.question_instance_id
    JOIN public.questions q ON q.id = qi.question_id
  WHERE q.difficulty_level IS NOT NULL
), g AS (
  SELECT fag,
    CASE WHEN nr <= 50 THEN '001-050' WHEN nr <= 150 THEN '051-150' WHEN nr <= 300 THEN '151-300' ELSE '301+' END AS svarnr,
    CASE WHEN afstand < -3 THEN 'a < -3' WHEN afstand < -1 THEN 'b -3..-1' WHEN afstand <= 1 THEN 'c -1..1'
         WHEN afstand <= 3 THEN 'd 1..3' ELSE 'e > 3' END AS afstand_celler,
    student_id, was_correct
  FROM f
)
SELECT fag, svarnr, afstand_celler,
  CASE WHEN count(DISTINCT student_id) >= 5 THEN count(*) END AS svar,
  CASE WHEN count(DISTINCT student_id) >= 5 THEN count(DISTINCT student_id) END AS elever,
  CASE WHEN count(DISTINCT student_id) >= 5 THEN round(avg(was_correct::int), 2) END AS andel_rigtige
FROM g GROUP BY fag, svarnr, afstand_celler ORDER BY fag, svarnr, afstand_celler;

-- K4: Tegn på udtømning: elever med ≥ 150 svar i et fag, fordelt på antal UBRUGTE aktive opgaver inden for
-- ±1 celle af deres nuværende niveau. Grupper med < 5 elever → NULL.
WITH p AS (
  SELECT sl.student_id, sl.subject, sl.level,
    (SELECT count(*) FROM public.questions q
     WHERE q.is_active = true AND q.difficulty_level IS NOT NULL
       AND q.difficulty_level BETWEEN sl.level - 286 AND sl.level + 286
       AND CASE sl.subject WHEN 'engelsk' THEN q.learning_objective = 'english'
                           WHEN 'dansk' THEN q.learning_objective = 'danish'
                           ELSE q.learning_objective IS NOT NULL AND q.learning_objective NOT IN ('english', 'danish') END
       AND NOT EXISTS (SELECT 1 FROM public.question_instances qi WHERE qi.student_id = sl.student_id AND qi.question_id = q.id)
    ) AS ubrugte_naer
  FROM public.student_subject_level sl
  WHERE sl.answered >= 150
)
SELECT subject AS fag,
  CASE WHEN ubrugte_naer = 0 THEN 'a 0' WHEN ubrugte_naer < 5 THEN 'b 1-4' WHEN ubrugte_naer < 20 THEN 'c 5-19' ELSE 'd 20+' END AS ubrugte_naer_niveau,
  CASE WHEN level <= 286 THEN 'lavt (≤ 286)' ELSE 'over 286' END AS niveau,
  CASE WHEN count(*) >= 5 THEN count(*) END AS elever
FROM p GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
