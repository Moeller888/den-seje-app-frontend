-- D-395 (D-391 F3), PART 1 OF 2 — THE FOUNDATION: the administrative name exists and can be registered; nothing a pupil sees
-- reads it yet. Release phase A (docs/decisions/D-395.md, "Udrulning i tre faser").
--
-- WHY. Every name a classmate sees (get_leaderboard, get_classroom_leaderboard) is split_part(auth.users.email, '@', 1). An
-- authenticated user can ask Auth to change their own login e-mail; e-mail confirmation protects that process but does not
-- prevent it when the pupil controls both addresses. A pupil could therefore choose the text classmates see — pupil-written text
-- reaching other pupils, which D-391 forbids. No setting closes that permanently; the data flow has to change.
--
-- WHY TWO FILES. The leaderboards switch their name source in part 2 (20261203200500) and in D-394 (20261203201000). Were the
-- foundation and the switch one file, every existing pupil would show the fallback 'Elev' from the moment it is applied until a
-- teacher registers the name. Split: this file and the teacher surface go live first (phase A); teachers register names and
-- groups while the leaderboards still run production's current definitions (phase B); the switch is applied once the readiness
-- count is acceptable (phase C). This file changes NO leaderboard, so during phases A and B F3 is exactly as wide as in
-- production today — not wider — and it is closed by phase C.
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
--      source. The teacher registers the name (set_student_display_name); the teacher surface (D-396, "Hold og navne") shows the
--      login only as a suggestion the teacher must approve.
--   4. public.set_student_display_name(p_student, p_display_name): the pupil's own teacher or a super_admin sets or clears it.
--      An unknown id and another teacher's pupil give the same 'forbidden' (no existence oracle). The authorisation is NULL-safe
--      (fail closed): a caller without a profile or role, and a pupil without a teacher, are refused like everyone else
--      (tests/unit/student-display-name-setter-fail-closed-d395.test.mjs).
--      CLOSED in this file (owner orders 2026-12-15): NO API role holds EXECUTE — not PUBLIC, anon, authenticated or service_role
--      (production's default privileges grant every new public function to anon, authenticated and service_role, so each is
--      revoked by name). service_role has no use for it either: the function authorises on auth.uid(), which is NULL for a
--      service-role call, so it could only ever raise not_authenticated. Why closed: the leaderboards switch to the administrative
--      name in phase A (200500, 201000) while the name circle is still every pupil of the same teacher, across that teacher's
--      classes. A name a teacher registers must never be visible outside the pupil's class, whatever order or speed the windows
--      are applied in. Teachers and super_admins get EXECUTE only from D-396's opening file, which first verifies that the class
--      boundary is really in force on BOTH leaderboards and refuses otherwise. Until then the only names are the trigger's
--      (point 2) — the local part of the address the administrator created the account with, the same string production shows
--      today, frozen.
--   5. public.student_display_name(p_student): the ONE rule for a socially visible name — the administrative value, else the
--      system fallback 'Elev'. Not executable by anon/authenticated (no name oracle); SECURITY DEFINER read functions call it.
--      CALLER-SCOPED until the class boundary is in force (owner decision 2026-12-15): the value is returned only to the pupil
--      themself, the pupil's own teacher and a super_admin (auth.uid() is the API caller, also inside the SECURITY DEFINER
--      leaderboards); every other caller — every other pupil, another teacher, a call without a user — gets 'Elev'. This holds
--      for every name source (trigger and administrative) and for pupils created later, on every function that reads a name
--      through here (both leaderboards, D-394, D-392's profile card). It is a display fallback, NOT anonymisation: rank, XP,
--      title and avatar stay visible as before. D-396's opening file (20261203220460) widens it to pupils in the same class
--      group (public.social_same_class) at the same moment the setter opens — never earlier.
--
-- NOT APPLIED. Apply ONLY via apply_migration with the owner's separate authorisation (D-110). Never `supabase db push`.
--
-- ROLLBACK (separate owner authorisation; roll part 2 and D-394 back first if they are applied):
--   DROP TRIGGER profiles_set_initial_display_name ON public.profiles; DROP FUNCTION public.profiles_set_initial_display_name();
--   DROP FUNCTION public.set_student_display_name(uuid, text); and, once nothing calls them, DROP FUNCTION
--   public.student_display_name(uuid); ALTER TABLE public.profiles DROP COLUMN display_name; DROP FUNCTION public.display_name_is_valid(text).
--   Dropping the column discards every name the teachers registered. Prefer revoking the setter and leaving the column (nothing
--   pupil-facing reads it before part 2); drop it only with a separate owner decision.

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
  SELECT COALESCE((SELECT p.display_name FROM public.profiles p
                   WHERE p.id = p_student AND p.role = 'student'
                     AND (   p.id = auth.uid()
                          OR EXISTS (SELECT 1 FROM public.profiles c
                                     WHERE c.id = auth.uid()
                                       AND (c.role = 'super_admin' OR (c.role = 'teacher' AND p.teacher_id = c.id))))), 'Elev')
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

  -- FAIL CLOSED (2026-12-20): every comparison is NULL-safe. With `=`, a caller without a profile or role (v_role NULL) or a
  -- pupil without a teacher (v_target_teacher NULL) made the condition NULL, NOT NULL is NULL, and the IF did not refuse.
  IF v_target_role IS DISTINCT FROM 'student'
     OR NOT (   v_role IS NOT DISTINCT FROM 'super_admin'
             OR (v_role IS NOT DISTINCT FROM 'teacher' AND v_target_teacher IS NOT DISTINCT FROM v_uid)) THEN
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
-- Closed for every API role until D-396's opening file (see point 4). Owner-only (the function's owner keeps EXECUTE).
REVOKE ALL ON FUNCTION public.set_student_display_name(uuid, text) FROM authenticated, service_role;
