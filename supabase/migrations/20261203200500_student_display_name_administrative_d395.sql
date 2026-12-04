-- D-395 (D-391 F3): a pupil's socially visible name is an ADMINISTRATIVE value, never derived from something the pupil can change.
--
-- WHY. Every name a classmate sees (get_leaderboard, get_classroom_leaderboard) was split_part(auth.users.email, '@', 1). An
-- authenticated user can ask Auth to change their own login e-mail; e-mail confirmation protects that process but does not
-- prevent it when the pupil controls both addresses. A pupil could therefore choose the text classmates see — pupil-written text
-- reaching other pupils, which D-391 forbids. No setting closes that permanently; the data flow has to change.
--
-- WHAT.
--   1. profiles.display_name (text, NULL = not set) with a CHECK: 1–32 characters of letters (incl. æøå), digits, space, '.', '_'
--      or '-', no leading/trailing or double spaces (public.display_name_is_valid). Pupils hold no column grant to write it (their
--      only UPDATE grant is current_band/placement_band) and profiles has no INSERT/DELETE policy for them.
--   2. A BEFORE INSERT trigger fills it ONCE for a new pupil profile from the login e-mail the account was created with. Pupil
--      accounts are created by a teacher or admin (create-student: auth.admin.createUser, then the profile insert), so at that
--      moment the address is the administrator's choice. The trigger only reads an auth account created in the last 10 minutes,
--      so a later re-insert can never pick up an address changed since. Later e-mail or metadata changes never touch the name.
--      If self-registration is ever introduced, this trigger must be revisited (D-395).
--   3. NO backfill of existing pupils. The database keeps no record of the address an account was CREATED with, and whether a
--      completed self-service change leaves a trace depends on Auth configuration — so today's address is not a trustworthy
--      source. Existing pupils show the fallback 'Elev' until their teacher registers the name (set_student_display_name).
--      Release dependency (D-395): a teacher surface for registering names ships before or with this migration.
--   4. public.set_student_display_name(p_student, p_display_name): the pupil's own teacher or a super_admin sets or clears it.
--      An unknown id and another teacher's pupil give the same 'forbidden' (no existence oracle).
--   5. public.student_display_name(p_student): the ONE rule for a socially visible name — the administrative value, else the
--      system fallback 'Elev'. Not executable by anon/authenticated (no name oracle); SECURITY DEFINER read functions call it.
--   6. get_leaderboard() — production's body (20261026120000, verified identical 2026-12-04) with ONE change: the name comes from
--      public.student_display_name instead of the e-mail. The global ("Alle") pseudonymisation is unchanged: outside the caller's
--      class the name is still 'Elev' and user_id NULL. get_classroom_leaderboard() switches in D-394, which sorts after this file.
--   Teacher-facing functions (get_my_students, get_teacher_visibility, get_weekly_activity, get_student_overview) keep showing the
--   login identity to the teacher who manages the account; that is not pupil-to-pupil and is unchanged.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110). Never `supabase db push`.
--
-- ROLLBACK (separate owner authorisation): re-run get_leaderboard from 20261026120000_leaderboard_identity_scope.sql; then
--   DROP TRIGGER profiles_set_initial_display_name ON public.profiles; DROP FUNCTION public.profiles_set_initial_display_name();
--   DROP FUNCTION public.set_student_display_name(uuid, text); and, once nothing calls them, DROP FUNCTION
--   public.student_display_name(uuid); ALTER TABLE public.profiles DROP COLUMN display_name; DROP FUNCTION public.display_name_is_valid(text).

CREATE OR REPLACE FUNCTION public.display_name_is_valid(p_name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT p_name IS NOT NULL
     AND char_length(p_name) BETWEEN 1 AND 32
     AND p_name = btrim(p_name)
     AND p_name !~ '  '
     AND p_name ~ '^[A-Za-z0-9ÆØÅæøåÄÖÜäöüÉéÈèÁáÍíÓóÚúÑñ._ -]+$'
$function$;

REVOKE ALL ON FUNCTION public.display_name_is_valid(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.display_name_is_valid(text) TO authenticated, service_role;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_display_name_valid;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_display_name_valid
  CHECK (display_name IS NULL OR public.display_name_is_valid(display_name));

COMMENT ON COLUMN public.profiles.display_name IS
  'D-395: the pupil''s socially visible name. Administrative: set once from the creation e-mail, changed only by the pupil''s teacher or a super_admin (set_student_display_name). Read it through public.student_display_name().';

CREATE OR REPLACE FUNCTION public.student_display_name(p_student uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE((SELECT p.display_name FROM public.profiles p WHERE p.id = p_student), 'Elev')
$function$;

REVOKE ALL ON FUNCTION public.student_display_name(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_display_name(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.profiles_set_initial_display_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_local text;
BEGIN
  IF NEW.role = 'student' AND NEW.display_name IS NULL THEN
    -- Only at account creation (create-student inserts the profile right after createUser): the address is then the
    -- teacher's input. A later re-insert for an older account must not pick up an address the pupil may have changed since.
    SELECT split_part(u.email, '@', 1) INTO v_local
    FROM   auth.users u
    WHERE  u.id = NEW.id AND u.created_at > now() - interval '10 minutes';
    IF public.display_name_is_valid(v_local) THEN
      NEW.display_name := v_local;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_set_initial_display_name() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_set_initial_display_name ON public.profiles;
CREATE TRIGGER profiles_set_initial_display_name
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_set_initial_display_name();

CREATE OR REPLACE FUNCTION public.set_student_display_name(p_student uuid, p_display_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid            uuid := auth.uid();
  v_role           text;
  v_target_role    text;
  v_target_teacher uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_uid;
  SELECT p.role, p.teacher_id INTO v_target_role, v_target_teacher FROM public.profiles p WHERE p.id = p_student;

  IF v_target_role IS DISTINCT FROM 'student'
     OR NOT (v_role = 'super_admin' OR (v_role = 'teacher' AND v_target_teacher = v_uid)) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_display_name IS NOT NULL AND NOT public.display_name_is_valid(p_display_name) THEN
    RAISE EXCEPTION 'invalid_display_name' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles SET display_name = p_display_name WHERE id = p_student;
  RETURN jsonb_build_object('ok', true, 'display_name', public.student_display_name(p_student));
END;
$function$;

REVOKE ALL ON FUNCTION public.set_student_display_name(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_student_display_name(uuid, text) TO authenticated, service_role;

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
