-- SEC-KEY-01 spor D / P6 — e2e_reset_self() og e2e_whoami(): prod-E2E uden privilegeret nøgle.
--
-- STATUS: NOT_IN_PRODUCTION. Must not be applied without a separate owner GO for exactly this
-- migration (apply_migration, D-110; `supabase db push` is forbidden).
--
-- WHY. Prod E2E in GitHub Actions resets its four test accounts with a privileged key. This file
-- gives each MARKED test account a way to reset ITS OWN test state while logged in as itself, so
-- that the privileged key can later be removed from GitHub (separate steps, separate GO).
--
-- SECURITY MODEL (design: DESIGN-E2E-RESET-SELF-20261222.md, local).
--   * Only oneself. No user parameter: the target is always auth.uid(). The only other row written
--     is none; the pupil→teacher relation is READ from the closed registry, never from the caller.
--   * Two independent sources of the test privilege, both required:
--       1. auth.users.raw_app_meta_data.laerlig_e2e = {"v":1,"slot":<0..3>,"kind":<kind>} EXACTLY
--          (app_metadata is writable only with a privileged key or by the owner, never by the user;
--          auth.updateUser writes user_metadata);
--       2. a row in private.e2e_accounts (user_id, slot, kind, enabled = true). No grants to anon,
--          authenticated or service_role; RLS on without policies; schema `private` is not exposed
--          through PostgREST. Maintained by the owner only (SQL with a separate GO).
--     The JWT's claims are NOT a source: the DB truth is read on every call.
--   * profiles.role must equal the kind's expected role (tests/e2e-accounts.mjs EXPECTED_ROLE).
--   * No free values: one server-defined fixture name. 'baseline' = exactly what
--     tests/global-setup.ts resetPupil() does today (delete own question_instances; set the pupil
--     baseline on own profile), plus restoring teacher_id to the slot's teacher (TEACHER_OF).
--   * Fail closed: every refusal raises a fixed code before any write; one transaction.
--   * SECURITY DEFINER, SET search_path = '', fully qualified names, no dynamic SQL.
--     EXECUTE only for authenticated (Supabase's default privileges would otherwise grant anon and
--     service_role too — revoked explicitly).
--   * Audit: one row in private.e2e_reset_log per successful reset, none on refusal.
--
-- KNOWN DEVIATION FROM THE DESIGN (owner decision, see TEST-RAPPORT): the functions are owned by the
-- migration role (postgres), like every other SECURITY DEFINER function in this project
-- (e.g. purchase_item), not by a dedicated NOLOGIN role.
--
-- ROLLBACK (only with its own GO):
--   DROP FUNCTION IF EXISTS public.e2e_reset_self(text);
--   DROP FUNCTION IF EXISTS public.e2e_whoami();
--   DROP FUNCTION IF EXISTS private.e2e_caller();
--   DROP FUNCTION IF EXISTS private.e2e_accounts_check();
--   DROP TABLE IF EXISTS private.e2e_reset_log;
--   DROP TABLE IF EXISTS private.e2e_accounts;
--   DROP SCHEMA IF EXISTS private;   -- only if empty

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon, authenticated, service_role;

-- ── Closed registry ───────────────────────────────────────────────────────────
CREATE TABLE private.e2e_accounts (
  user_id    uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  slot       integer     NOT NULL CHECK (slot BETWEEN 0 AND 3),
  kind       text        NOT NULL CHECK (kind IN ('primary', 'teacher', 'student2', 'owner')),
  enabled    boolean     NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slot, kind)
);
ALTER TABLE private.e2e_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.e2e_accounts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.e2e_accounts FROM PUBLIC;
REVOKE ALL ON TABLE private.e2e_accounts FROM anon, authenticated, service_role;

CREATE TABLE private.e2e_reset_log (
  id      bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid        NOT NULL,
  fixture text        NOT NULL,
  at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.e2e_reset_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.e2e_reset_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.e2e_reset_log FROM PUBLIC;
REVOKE ALL ON TABLE private.e2e_reset_log FROM anon, authenticated, service_role;

-- A registry row can only name an account that ALREADY carries the exact marker for the same slot
-- and kind. An owner typo (a real pupil's id) is therefore refused at insert time, not discovered
-- later: a real pupil never carries the marker.
CREATE FUNCTION private.e2e_accounts_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_marker jsonb;
BEGIN
  SELECT u.raw_app_meta_data -> 'laerlig_e2e' INTO v_marker FROM auth.users u WHERE u.id = NEW.user_id;
  -- Type first, in its own IF: jsonb_object_keys is only ever reached for an object.
  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH' USING ERRCODE = '23514';
  END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_marker) AS k) IS DISTINCT FROM ARRAY['kind', 'slot', 'v']
     OR (v_marker -> 'v') IS DISTINCT FROM '1'::jsonb
     OR (v_marker -> 'slot') IS DISTINCT FROM to_jsonb(NEW.slot)
     OR (v_marker -> 'kind') IS DISTINCT FROM to_jsonb(NEW.kind) THEN
    RAISE EXCEPTION 'E2E_REGISTRY_MARKER_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.e2e_accounts_check() FROM PUBLIC;
CREATE TRIGGER e2e_accounts_marker_check
  BEFORE INSERT OR UPDATE ON private.e2e_accounts
  FOR EACH ROW EXECUTE FUNCTION private.e2e_accounts_check();

-- ── The caller check (both sources + role). Returns NULL for anyone who is not a valid test
-- account; never raises, never writes. Not callable by API roles. ──────────────────────────────
CREATE FUNCTION private.e2e_caller(OUT user_id uuid, OUT slot integer, OUT kind text)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_marker jsonb;
  v_role   text;
BEGIN
  user_id := NULL; slot := NULL; kind := NULL;
  IF v_uid IS NULL THEN RETURN; END IF;

  SELECT u.raw_app_meta_data -> 'laerlig_e2e' INTO v_marker FROM auth.users u WHERE u.id = v_uid;
  IF v_marker IS NULL OR jsonb_typeof(v_marker) IS DISTINCT FROM 'object' THEN
    RETURN;
  END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_marker) AS k) IS DISTINCT FROM ARRAY['kind', 'slot', 'v'] THEN
    RETURN;
  END IF;
  IF (v_marker -> 'v') IS DISTINCT FROM '1'::jsonb THEN
    RETURN;
  END IF;
  -- slot/kind: their TYPES are enforced by the exact jsonb equality with the registry row below
  -- (to_jsonb(integer) never equals a string, to_jsonb(text) never equals a number).

  SELECT a.slot, a.kind INTO slot, kind
    FROM private.e2e_accounts a
   WHERE a.user_id = v_uid
     AND a.enabled
     AND to_jsonb(a.slot) = v_marker -> 'slot'
     AND to_jsonb(a.kind) = v_marker -> 'kind';
  IF kind IS NULL THEN slot := NULL; RETURN; END IF;

  SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_uid;
  IF v_role IS DISTINCT FROM (CASE kind WHEN 'primary' THEN 'student' WHEN 'student2' THEN 'student'
                                        WHEN 'teacher' THEN 'teacher' WHEN 'owner' THEN 'teacher' END) THEN
    slot := NULL; kind := NULL; RETURN;
  END IF;

  user_id := v_uid;
END;
$$;
REVOKE ALL ON FUNCTION private.e2e_caller() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.e2e_caller() FROM anon, authenticated, service_role;

-- ── e2e_whoami(): replaces listUsers in the account verification. Only {ok, kind, slot}. ─────────
CREATE FUNCTION public.e2e_whoami() RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM private.e2e_caller();
  IF c.user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  RETURN jsonb_build_object('ok', true, 'kind', c.kind, 'slot', c.slot);
END;
$$;
REVOKE ALL ON FUNCTION public.e2e_whoami() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.e2e_whoami() FROM anon, service_role;
GRANT EXECUTE ON FUNCTION public.e2e_whoami() TO authenticated;

-- ── e2e_reset_self(fixture): reset the caller's OWN test state to a server-defined fixture. ─────
CREATE FUNCTION public.e2e_reset_self(p_fixture text) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c            record;
  v_teacher_id uuid;
  v_teacher_kind text;
BEGIN
  -- 4.2.1 session
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E2E_NO_SESSION' USING ERRCODE = '42501';
  END IF;
  -- 4.2.2–4.2.4 marker + registry + role
  SELECT * INTO c FROM private.e2e_caller();
  IF c.user_id IS NULL OR c.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'E2E_NOT_A_TEST_ACCOUNT' USING ERRCODE = '42501';
  END IF;
  -- 4.2.5 fixed fixture list (compared as a value; never interpolated)
  IF p_fixture IS NULL OR p_fixture NOT IN ('baseline') THEN
    RAISE EXCEPTION 'E2E_UNKNOWN_FIXTURE' USING ERRCODE = '22023';
  END IF;

  IF p_fixture = 'baseline' THEN
    -- The pupil baseline of tests/global-setup.ts. Teachers have no pupil state to reset.
    IF c.kind NOT IN ('primary', 'student2') THEN
      RAISE EXCEPTION 'E2E_FIXTURE_NOT_FOR_KIND' USING ERRCODE = '22023';
    END IF;

    -- 4.4: the slot's teacher (tests/e2e-accounts.mjs TEACHER_OF), from the closed registry only,
    -- and only if that teacher is itself a valid marked teacher account.
    v_teacher_kind := CASE c.kind WHEN 'primary' THEN 'owner' ELSE 'teacher' END;
    SELECT a.user_id INTO v_teacher_id
      FROM private.e2e_accounts a
      JOIN auth.users u ON u.id = a.user_id
      JOIN public.profiles p ON p.id = a.user_id
     WHERE a.slot = c.slot
       AND a.kind = v_teacher_kind
       AND a.enabled
       AND p.role = 'teacher'
       AND u.raw_app_meta_data -> 'laerlig_e2e'
           = jsonb_build_object('v', 1, 'slot', c.slot, 'kind', v_teacher_kind);
    IF v_teacher_id IS NULL THEN
      RAISE EXCEPTION 'E2E_SLOT_TEACHER_MISSING' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.question_instances qi WHERE qi.student_id = c.user_id;

    UPDATE public.profiles p
       SET selected_grade  = 9,
           placement_band  = 2,
           current_band    = NULL,
           active_domains  = NULL,
           avatar_identity = jsonb_build_object(
             'v', 1,
             'body_type', 'neutral',
             'hairstyle', 'default',
             'chosen_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
           teacher_id      = v_teacher_id
     WHERE p.id = c.user_id;
  END IF;

  INSERT INTO private.e2e_reset_log (user_id, fixture) VALUES (c.user_id, p_fixture);

  RETURN jsonb_build_object('ok', true, 'fixture', p_fixture, 'kind', c.kind, 'slot', c.slot);
END;
$$;
REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.e2e_reset_self(text) FROM anon, service_role;
GRANT EXECUTE ON FUNCTION public.e2e_reset_self(text) TO authenticated;
