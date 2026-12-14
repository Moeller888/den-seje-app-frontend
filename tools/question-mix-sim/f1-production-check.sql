-- F1-produktionskontrol (niveaumotor v1), version 3: SKRIVEBESKYTTET og AGGREGERET.
-- Klargjort 2026-12-02, trin 1 rettet 2026-12-03 (selvkontrollerende ramme). IKKE KØRT. Hver forespørgsel kræver særskilt ejer-GO.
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
-- * Trin 1 (K0a, K0b, K1) køres som de færdige blokke i f1-production-check-trin1.sql. K0b og K1 kontrollerer
--   selv rammen i samme transaktion og stopper med en fejl, hvis den mangler. Se afsnittet TRIN 1 nedenfor.
-- * K2–K4 er UÆNDREDE fra version 2 og har IKKE den selvkontrollerende ramme; de kræver særskilt ejer-GO.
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

-- ── TRIN 1 (K0a, K0b, K1), version 3, 2026-12-03 ─────────────────────────────────────────────────────────
-- Hver af de tre sætninger kontrollerer SELV sin ramme i SAMME transaktion (read_only = on, statement_timeout
-- = 5s, lock_timeout = 1s). K0a rapporterer rammen som status. K0b og K1 STOPPER med en fejl
-- ("STOP: rammen er ikke håndhævet …"), hvis rammen mangler, så ingen data udleveres uden beskyttelse.
-- Hver sætning returnerer altid mindst én kontrolrække; et tomt resultat er aldrig et bestået resultat.
-- Ejeren kører de tre færdige blokke i f1-production-check-trin1.sql (samme sætninger + ramme).

-- K0a: kontrol af rammen (ingen data). Altid præcis én række. Bestået = status 'BESTÅET'.
SELECT r.read_only, r.statement_timeout, r.lock_timeout,
  CASE WHEN r.read_only = 'on' AND r.statement_timeout = '5s' AND r.lock_timeout = '1s' THEN 'BESTÅET' ELSE 'STOP' END AS status
FROM (SELECT current_setting('transaction_read_only') AS read_only,
             current_setting('statement_timeout') AS statement_timeout,
             current_setting('lock_timeout') AS lock_timeout) AS r;

-- K0b: skema-preflight med rammekontrol. Altid præcis én række (eller en STOP-fejl, hvis rammen mangler).
-- Bestået = ramme_status 'BESTÅET', skema_status 'BESTÅET' og manglende_kolonner = 0.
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

-- K1: aktive, niveausatte opgaver pr. fag × celle × svarformat, med rammekontrol. Ingen elevdata.
-- Første række er altid KONTROL (ramme_status, i alt, bank = 'DATA' eller 'TOM BANK'); derefter DATA-rækker.
-- Bestået = KONTROL med ramme_status 'BESTÅET' og bank 'DATA', og DATA-rækkernes sum = KONTROL's aktive_opgaver.
-- BEGRÆNSNING: tæller aktive, niveausatte opgaver — IKKE servérbare (question_is_servable kaldes ikke).
-- "andet" = learning_objective uden for de kendte fag (bør være tom).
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
