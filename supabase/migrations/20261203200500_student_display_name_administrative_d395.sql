-- D-395 (D-391 F3), PART 2 OF 2 — THE SWITCH: the global leaderboard names pupils by the administrative name.
-- Release phase C (docs/decisions/D-395.md, "Udrulning i tre faser"). Requires part 1 (20261203200400_student_display_name_
-- foundation_d395.sql: profiles.display_name, public.student_display_name), live through phase B so teachers could register
-- names. A pupil whose name is not registered when this is applied shows the system fallback 'Elev'.
--
-- WHAT. get_leaderboard() — production's body (20261026120000, verified identical 2026-12-04) with ONE change: the name comes from
-- public.student_display_name instead of the e-mail. The global ("Alle") pseudonymisation is unchanged: outside the caller's
-- class the name is still 'Elev' and user_id NULL. get_classroom_leaderboard() switches in D-394, which sorts after this file.
-- Teacher-facing functions (get_my_students, get_teacher_visibility, get_weekly_activity, get_student_overview) keep showing the
-- login identity to the teacher who manages the account; that is not pupil-to-pupil and is unchanged.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110). Never `supabase db push`.
--
-- ROLLBACK (separate owner authorisation): re-run get_leaderboard from 20261026120000_leaderboard_identity_scope.sql. That brings
--   the e-mail names (F3) back and is therefore a deliberate owner decision; part 1 can stay in place.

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
  -- Pupils whose name the caller may see besides themself: classmates, or a teacher's own pupils.
  named AS (
    SELECT c.id
    FROM   public.profiles c
    WHERE  c.role = 'student'
      AND (   (v_role = 'student' AND v_teacher_id IS NOT NULL AND c.teacher_id = v_teacher_id)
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
