-- F1-produktionskontrol, TRIN 1: de tre færdige ejerblokke (K0a → K0b → K1). Version 3, 2026-12-03.
-- Sætningerne er tegn for tegn identiske med K0a, K0b og K1 i f1-production-check.sql (testet:
-- tests/unit/level-engine-f1-check.test.mjs). Kun ejeren kører dem, i Supabase SQL-editoren, én blok ad gangen.
-- Ingen K2–K4. Ingen underagent. Ingen anden udførelsesmekanisme.
--
-- REGLER (ét brud = STOP, og der køres ikke flere blokke):
-- * Blok 1 skal vise PRÆCIS én række med status = BESTÅET (read_only on, statement_timeout 5s, lock_timeout 1s).
-- * Blok 2 skal vise PRÆCIS én række med ramme_status = BESTÅET, skema_status = BESTÅET og manglende_kolonner = 0.
-- * Blok 3 skal vise en første række KONTROL med ramme_status = BESTÅET og bank = DATA, og summen af DATA-rækkernes
--   aktive_opgaver skal være lig KONTROL-rækkens aktive_opgaver. bank = TOM BANK er IKKE bestået: STOP og rapportér.
-- * Vises intet resultat (fx kun "Success. No rows returned"), vises en anden række end ventet, eller vises en fejl
--   (fx "STOP: rammen er ikke håndhævet …"): STOP. Et tomt resultat er aldrig et bestået resultat.
-- * Efter en fejl midt i en blok kan transaktionen stå åben i afbrudt tilstand. Kør da ALENE:  ROLLBACK;
--   og kør ikke flere blokke.
-- * K2–K4 er IKKE med.

-- ── BLOK 1: K0a ──
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SELECT r.read_only, r.statement_timeout, r.lock_timeout,
  CASE WHEN r.read_only = 'on' AND r.statement_timeout = '5s' AND r.lock_timeout = '1s' THEN 'BESTÅET' ELSE 'STOP' END AS status
FROM (SELECT current_setting('transaction_read_only') AS read_only,
             current_setting('statement_timeout') AS statement_timeout,
             current_setting('lock_timeout') AS lock_timeout) AS r;
ROLLBACK;

-- ── BLOK 2: K0b (kun hvis blok 1 bestod) ──
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
WITH vagt AS MATERIALIZED (
  SELECT CASE WHEN current_setting('transaction_read_only') = 'on' AND current_setting('statement_timeout') = '5s'
                AND current_setting('lock_timeout') = '1s' THEN 'BESTÅET'
         ELSE CAST('STOP: rammen er ikke håndhævet (read_only=' || current_setting('transaction_read_only')
           || ', statement_timeout=' || current_setting('statement_timeout') || ', lock_timeout='
           || current_setting('lock_timeout') || ')' AS int)::text END AS ramme_status
), mangler AS (
  SELECT r.table_name || '.' || r.column_name AS kolonne
  FROM (VALUES
    ('questions', 'id'), ('questions', 'is_active'), ('questions', 'learning_objective'), ('questions', 'difficulty_level'),
    ('questions', 'answer_format'), ('questions', 'answer_type'), ('questions', 'content'),
    ('question_instances', 'id'), ('question_instances', 'student_id'), ('question_instances', 'question_id'),
    ('student_subject_level', 'student_id'), ('student_subject_level', 'subject'), ('student_subject_level', 'level'),
    ('student_subject_level', 'answered'),
    ('student_level_fold_log', 'question_instance_id'), ('student_level_fold_log', 'student_id'),
    ('student_level_fold_log', 'subject'), ('student_level_fold_log', 'was_correct'),
    ('student_level_fold_log', 'level_before'), ('student_level_fold_log', 'folded_at'),
    ('profiles', 'id'), ('profiles', 'active_domains')
  ) AS r(table_name, column_name)
  LEFT JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = r.table_name AND c.column_name = r.column_name
  WHERE c.column_name IS NULL
)
SELECT v.ramme_status,
  CASE WHEN (SELECT count(*) FROM mangler) = 0 THEN 'BESTÅET' ELSE 'STOP' END AS skema_status,
  (SELECT count(*) FROM mangler)::int AS manglende_kolonner,
  coalesce((SELECT string_agg(m.kolonne, ', ' ORDER BY m.kolonne) FROM mangler m), '') AS mangler
FROM vagt v;
ROLLBACK;

-- ── BLOK 3: K1 (kun hvis blok 1 og 2 bestod) ──
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
WITH vagt AS MATERIALIZED (
  SELECT CASE WHEN current_setting('transaction_read_only') = 'on' AND current_setting('statement_timeout') = '5s'
                AND current_setting('lock_timeout') = '1s' THEN 'BESTÅET'
         ELSE CAST('STOP: rammen er ikke håndhævet (read_only=' || current_setting('transaction_read_only')
           || ', statement_timeout=' || current_setting('statement_timeout') || ', lock_timeout='
           || current_setting('lock_timeout') || ')' AS int)::text END AS ramme_status
), data AS (
  SELECT
    CASE WHEN q.learning_objective = 'english' THEN 'engelsk'
         WHEN q.learning_objective = 'danish' THEN 'dansk'
         WHEN q.learning_objective IN ('prehistoric_denmark', 'vikings', 'middle_ages', 'reformation_monarchy', 'enlightenment',
           'revolutions_democracy', 'industrialisation', 'world_war_1', 'world_war_2', 'cold_war', 'democracy_power') THEN 'historie'
         ELSE 'andet' END AS fag,
    least(34, floor((q.difficulty_level - 1) * 35 / 10000.0))::int AS celle,
    q.answer_format,
    count(*)::bigint AS aktive_opgaver
  FROM public.questions q
  WHERE q.is_active = true AND q.learning_objective IS NOT NULL AND q.difficulty_level IS NOT NULL
  GROUP BY 1, 2, 3
)
SELECT x.raekke, x.ramme_status, x.fag, x.celle, x.answer_format, x.aktive_opgaver, x.bank
FROM (
  SELECT 0 AS orden, 'KONTROL' AS raekke, v.ramme_status, NULL::text AS fag, NULL::int AS celle, NULL::text AS answer_format,
    (SELECT coalesce(sum(d.aktive_opgaver), 0) FROM data d)::bigint AS aktive_opgaver,
    CASE WHEN EXISTS (SELECT 1 FROM data) THEN 'DATA' ELSE 'TOM BANK' END AS bank
  FROM vagt v
  UNION ALL
  SELECT 1, 'DATA', v.ramme_status, d.fag, d.celle, d.answer_format, d.aktive_opgaver, NULL
  FROM data d CROSS JOIN vagt v
) AS x
ORDER BY x.orden, x.fag, x.celle, x.answer_format;
ROLLBACK;
