-- D-396 (D-392 G8): the global leaderboard ("Alle") names only the caller's SOCIAL class — the same rule as "Min klasse" and the
-- social profiles. Release phase C (docs/decisions/D-396.md, "Udrulning").
--
-- WHY. After D-396 a pupil's class is the teacher-controlled group (public.social_same_class). get_leaderboard still decided whose
-- name a pupil sees from the shared teacher_id, so pupils of the same teacher in DIFFERENT groups saw each other's names on the
-- global list while "Min klasse" and the profiles kept them apart. One boundary, one rule: this file makes the global list ask
-- social_same_class too, instead of keeping a second, independent class rule.
--
-- WHAT. D-395 part 2's get_leaderboard (20261203200500) with ONE change, in the `named` CTE: a pupil may see the name of a pupil
-- for whom public.social_same_class(caller, pupil) holds, instead of every pupil with the same teacher_id. Unchanged:
--   - the ranking (RANK over all pupils by prestige_score, then xp), the top 50 and the caller's own row outside it;
--   - everyone else is 'Elev' with user_id NULL (no id, no avatar, no profile reference — this function returns none of them);
--   - a teacher sees the names of their own pupils (teacher_id = caller), whatever group they are in;
--   - the result columns, their types and order; SECURITY DEFINER, search_path ''; CREATE OR REPLACE keeps owner and grants.
-- A pupil without a group, and a pupil of no teacher, sees only their own name. selected_grade plays no part.
-- Data minimisation, not a promise of anonymity: an 'Elev' row still carries its rank, prestige, XP and system-defined title, as
-- it does today, so someone who already knows another pupil's exact numbers could recognise the row. No identifier is sent.
--
-- ORDER. Requires D-395 part 2 (20261203200500; the administrative name) and D-396 (20261203220300; social_same_class on the
-- groups). It is user-facing — pupils of the same teacher who are not yet placed in a group lose each other's names — so it is
-- applied only in the activation window, after the teachers have placed their pupils, together with 20261203220400.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110). Never `supabase db push`.
--
-- ROLLBACK (separate owner authorisation): re-run get_leaderboard from 20261203200500_student_display_name_administrative_d395.sql.
--   Nothing else is changed by this file.

CREATE OR REPLACE FUNCTION public.get_leaderboard()
RETURNS TABLE(
  player_rank     BIGINT,
  user_id         UUID,
  display_name    TEXT,
  prestige_score  INTEGER,
  active_title    TEXT,
  title_name      TEXT,
  title_rarity    TEXT,
  xp              INTEGER,
  is_current_user BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_role       TEXT;
  v_teacher_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT p.role, p.teacher_id INTO v_role, v_teacher_id
  FROM   public.profiles p
  WHERE  p.id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH all_ranked AS (
    SELECT
      sp.student_id,
      sp.prestige_score,
      sp.xp,
      p.active_title,
      RANK() OVER (ORDER BY sp.prestige_score DESC, sp.xp DESC) AS rnk
    FROM   public.student_progress sp
    JOIN   public.profiles p ON p.id = sp.student_id
    WHERE  p.role = 'student'
  ),
  -- Top 50 + current user if outside top 50 (UNION deduplicates).
  visible AS (
    SELECT * FROM all_ranked WHERE rnk <= 50
    UNION
    SELECT * FROM all_ranked WHERE student_id = v_uid AND rnk > 50
  ),
  -- Pupils whose name the caller may see besides themself: the caller's SOCIAL class (D-392's one rule, D-396's groups), or a
  -- teacher's own pupils. Pupils of the same teacher in another group are 'Elev' with no id, like every other school.
  named AS (
    SELECT c.id
    FROM   public.profiles c
    WHERE  c.role = 'student'
      AND (   (v_role = 'student' AND public.social_same_class(v_uid, c.id))
           OR (v_role = 'teacher' AND c.teacher_id = v_uid))
  )
  SELECT
    v.rnk                                                   AS player_rank,
    CASE WHEN v.student_id = v_uid THEN v.student_id END    AS user_id,
    CASE WHEN v.student_id = v_uid
           OR v.student_id IN (SELECT n.id FROM named n)
         THEN public.student_display_name(v.student_id)
         ELSE 'Elev'
    END                                                     AS display_name,
    v.prestige_score,
    v.active_title,
    t.name                                                  AS title_name,
    t.rarity                                                AS title_rarity,
    v.xp,
    (v.student_id = v_uid)                                  AS is_current_user
  FROM   visible v
  JOIN   auth.users u       ON u.id = v.student_id
  LEFT JOIN public.titles t ON t.id = v.active_title
  ORDER BY v.rnk ASC;
END;
$$;
