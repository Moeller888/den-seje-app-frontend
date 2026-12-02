-- F1-produktionskontrol (niveaumotor v1), version 2: SKRIVEBESKYTTET og AGGREGERET.
-- Klargjort 2026-12-02. IKKE KØRT. Hver forespørgsel kræver særskilt ejer-GO.
--
-- Spørgsmål: findes niveaukollapset fra simulatoren (F1) hos rigtige elever? Det vil sige: ligger elever med
-- lang svarhistorik på meget lave niveauer, får de opgaver langt fra deres niveau, og mangler der ubrugte,
-- servérbare opgaver nær deres niveau?
--
-- ── UDFØRELSE (bindende) ──────────────────────────────────────────────────────────────────────────────
-- * Kun ejeren kører forespørgslerne, i Supabase SQL-editoren, én ad gangen og i præcis denne ramme:
--
--     BEGIN READ ONLY;
--     SET LOCAL statement_timeout = '5s';
--     SET LOCAL lock_timeout = '1s';
--     <én forespørgsel K0a … K4>;
--     ROLLBACK;
--
-- * Kør K0a FØRST i samme ramme. Den skal vise read_only = on og statement_timeout = 5s. Gør den ikke det,
--   eller vises dens række ikke, så STOP: rammen er ikke håndhævet af klienten.
-- * Kør K0b derefter. Returnerer den rækker, mangler der kolonner, og man STOPPER (ingen K1–K4).
-- * Hvorfor ikke Supabase MCP execute_sql: LÆRLIG-GUARD tillader kun sætninger, der begynder med
--   SELECT/WITH, så BEGIN READ ONLY / SET LOCAL / ROLLBACK kan ikke bruges dér. Guarden afviser også
--   kaldet af question_is_servable i K4. K0b, K1, K2 og K3 er rene SELECTs, som guarden tillader, men uden
--   transaktionsrammen gælder kun serverens standard-timeout. Brug derfor SQL-editoren.
-- * Ingen underagent må køre eller se resultatet af K2–K4.
--
-- ── BESKYTTELSE AF ELEVDATA ──────────────────────────────────────────────────────────────────────────
-- * Ingen elev-id'er, navne, e-mails, individuelle historikker eller fritekst i resultatet.
-- * Grupper med færre end 5 forskellige elever UDELADES helt (HAVING), så deres eksistens ikke afsløres.
-- * Alle antal afrundes til nærmeste multiplum af 5, og der returneres ingen totaler. Kombinationer af K2 og
--   K4 kan stadig afgrænse en udeladt gruppe til et interval (afrundingen giver mindst ±5), men ikke til et
--   bestemt antal, og aldrig til en bestemt elev.
--
-- ── FORBEHOLD ────────────────────────────────────────────────────────────────────────────────────────
-- * K3 bruger opgavens NUVÆRENDE difficulty_level. Der findes ingen historisk kopi (hverken på
--   question_instances eller i fold-loggen). Ifølge repoets migrationer er difficulty_level ikke ændret,
--   efter fold-loggen blev oprettet (20261029120000). Senere aktiveringer ændrer kun is_active. Ændringer uden
--   for migrationerne efterlader intet spor. Elevens niveau (level_before) ER historisk korrekt.
-- * K3 dækker kun FOLDEDE svar (første, automatisk bedømte). Fold-loggen har én række pr. opgaveinstans
--   (primærnøgle), og joins til question_instances og questions er 1:1, så intet tælles dobbelt.
-- * K4 bruger produktionens kriterier fra get_level_questions_for_student: aktiv, niveausat,
--   question_is_servable, ikke serveret for eleven, og fagets domæner som i get-next-question/scope.ts
--   (historie: elevens tildelte historiedomæner, ellers alle HISTORY_DOMAINS; engelsk: english; dansk: danish).
--   IKKE med: kursusfilteret fra 20261120150000 (ikke anvendt i produktion pr. 2026-12-02) og Lærligverse-
--   målretning (snævrer kun ind). Hvis kursusfilteret er anvendt, overvurderer K4 de ubrugte opgaver.
--
-- ── BELASTNING (verificeret på syntetiske data i PGlite: tests/unit/level-engine-f1-check.test.mjs) ──────
-- K1 scanner questions (cirka 8.000 rækker). K2 scanner student_subject_level (én række pr. elev og fag).
-- K3 scanner student_level_fold_log én gang og laver opslag på primærnøglerne i question_instances og questions.
-- K4 laver for hver elev med ≥ 150 svar ét intervalopslag på idx_questions_objective_level og ét NOT EXISTS på
-- idx_student_question_instance. Ved pilotens skala (få hundrede elever) er det millisekunder.
-- Timeout: 5 s pr. sætning, låse-timeout 1 s.

-- K0a: kontrol af rammen (ingen data). Forventet: read_only = on, statement_timeout = 5s.
SELECT current_setting('transaction_read_only') AS read_only,
       current_setting('statement_timeout') AS statement_timeout;

-- K0b: skema-preflight. Forventet: INGEN rækker. Hver række er en manglende kolonne, og så STOPPES der.
SELECT r.table_name, r.column_name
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
ORDER BY 1, 2;

-- K1: aktive, niveausatte opgaver pr. fag × celle × svarformat. Ingen elevdata. Kan forelægges som særskilt
-- første ejerhandling. "andet" = learning_objective uden for de kendte fag (bør være tom).
-- Servérbarhed vurderes IKKE her; den præcise funktion bruges i K4.
SELECT
  CASE WHEN q.learning_objective = 'english' THEN 'engelsk'
       WHEN q.learning_objective = 'danish' THEN 'dansk'
       WHEN q.learning_objective IN ('prehistoric_denmark', 'vikings', 'middle_ages', 'reformation_monarchy', 'enlightenment',
         'revolutions_democracy', 'industrialisation', 'world_war_1', 'world_war_2', 'cold_war', 'democracy_power') THEN 'historie'
       ELSE 'andet' END AS fag,
  least(34, floor((q.difficulty_level - 1) * 35 / 10000.0))::int AS celle,
  q.answer_format,
  count(*) AS aktive_opgaver
FROM public.questions q
WHERE q.is_active = true AND q.learning_objective IS NOT NULL AND q.difficulty_level IS NOT NULL
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;

-- K2: elever pr. fag × svarhistorik × niveau. Antal afrundet til 5; grupper < 5 elever udeladt.
WITH b AS (
  SELECT sl.subject AS fag,
    CASE WHEN sl.answered < 50 THEN '0-49' WHEN sl.answered < 150 THEN '50-149' WHEN sl.answered < 300 THEN '150-299'
         WHEN sl.answered < 500 THEN '300-499' ELSE '500+' END AS svar,
    CASE WHEN sl.level <= 143 THEN 'a ≤143' WHEN sl.level <= 286 THEN 'b 144-286' WHEN sl.level <= 1000 THEN 'c 287-1000'
         WHEN sl.level <= 3000 THEN 'd 1001-3000' WHEN sl.level <= 6000 THEN 'e 3001-6000' ELSE 'f >6000' END AS niveau
  FROM public.student_subject_level sl
)
SELECT fag, svar, niveau, (round(count(*) / 5.0) * 5)::int AS elever_afrundet
FROM b
GROUP BY fag, svar, niveau
HAVING count(*) >= 5
ORDER BY fag, svar, niveau;

-- K3: afstand mellem elevens niveau før svaret og den serverede opgaves niveau, i celler, pr. fag og
-- svarnummer, samt andel rigtige. Antal afrundet til 5; grupper < 5 elever udeladt.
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
  (round(count(*) / 5.0) * 5)::int AS svar_afrundet,
  (round(count(DISTINCT student_id) / 5.0) * 5)::int AS elever_afrundet,
  round(avg(was_correct::int), 2) AS andel_rigtige
FROM g
GROUP BY fag, svarnr, afstand_celler
HAVING count(DISTINCT student_id) >= 5
ORDER BY fag, svarnr, afstand_celler;

-- K4 (kun SQL-editoren, kalder public.question_is_servable): elever med ≥ 150 svar i et fag, fordelt på antal
-- UBRUGTE SERVÉRBARE opgaver inden for ±1 celle af deres nuværende niveau, med produktionens fagdomæner.
-- Antal afrundet til 5; grupper < 5 elever udeladt.
WITH p AS (
  SELECT sl.student_id, sl.subject, sl.level,
    CASE sl.subject
      WHEN 'engelsk' THEN ARRAY['english']
      WHEN 'dansk' THEN ARRAY['danish']
      ELSE coalesce(
        nullif(ARRAY(SELECT d FROM unnest(pr.active_domains) AS d WHERE d NOT IN ('english', 'danish')), '{}'::text[]),
        ARRAY['prehistoric_denmark', 'vikings', 'middle_ages', 'reformation_monarchy', 'enlightenment',
              'revolutions_democracy', 'industrialisation', 'world_war_1', 'world_war_2', 'cold_war', 'democracy_power'])
    END AS domains
  FROM public.student_subject_level sl
    LEFT JOIN public.profiles pr ON pr.id = sl.student_id
  WHERE sl.answered >= 150
), n AS (
  SELECT p.subject, p.level,
    (SELECT count(*) FROM public.questions q
     WHERE q.is_active = true AND q.difficulty_level IS NOT NULL
       AND q.learning_objective = ANY (p.domains)
       AND q.difficulty_level BETWEEN p.level - 286 AND p.level + 286
       AND public.question_is_servable(q.answer_format, q.answer_type, q.content)
       AND NOT EXISTS (SELECT 1 FROM public.question_instances qi WHERE qi.student_id = p.student_id AND qi.question_id = q.id)
    ) AS ubrugte_naer
  FROM p
)
SELECT subject AS fag,
  CASE WHEN ubrugte_naer = 0 THEN 'a 0' WHEN ubrugte_naer < 5 THEN 'b 1-4' WHEN ubrugte_naer < 20 THEN 'c 5-19' ELSE 'd 20+' END AS ubrugte_naer_niveau,
  CASE WHEN level <= 286 THEN 'lavt (≤ 286)' ELSE 'over 286' END AS niveau,
  (round(count(*) / 5.0) * 5)::int AS elever_afrundet
FROM n
GROUP BY 1, 2, 3
HAVING count(*) >= 5
ORDER BY 1, 2, 3;
