# ARCHITECTURE.md — Den Seje App

_Technical source of truth. Reflects the **actual repository** as of 2026-06-30._
_Why the project exists: [PROJECT_VISION.md](./PROJECT_VISION.md). What is planned: [ROADMAP.md](./ROADMAP.md)._
_Avatar internals: [AVATAR_SYSTEM.md](./AVATAR_SYSTEM.md). AI rules: [AI_GUIDELINES.md](./AI_GUIDELINES.md)._

---

## 1. System overview

```
                          ┌──────────────────────────────────────────┐
   Browser (student/      │      FRONTEND (Cloudflare Workers)       │
   teacher/admin)         │  Static HTML + vanilla JS, NO build step │
        │                 │  allowlist build → dist-cloudflare/      │
        │  HTTPS          │  Supabase URL + ANON key hardcoded in JS │
        ▼                 └──────────────────────────────────────────┘
        │                                   │
        │   supabase-js (anon key, user JWT after login)
        ▼                                   ▼
┌───────────────────────────────────────────────────────────────────────┐
│                      SUPABASE (hosted, Pro plan)                        │
│  project ref tjzbehwfagiwpwodsgwg · region eu-west-1                    │
│                                                                         │
│  ┌──────────────┐   ┌───────────────────────┐   ┌────────────────────┐ │
│  │ Auth (GoTrue)│   │ Postgres + RLS        │   │ Storage (buckets)  │ │
│  │ email/pass   │   │ tables · RPCs · checks│   │ avatar assets, etc.│ │
│  └──────────────┘   └───────────────────────┘   └────────────────────┘ │
│                              ▲                                          │
│             user JWT forwarded │ (RLS enforced as the calling user)     │
│  ┌────────────────────────────┴─────────────────────────────────────┐  │
│  │ Edge Functions (Deno)  supabase/functions/<name>/index.ts        │  │
│  │ read secrets via Deno.env (SUPABASE_URL/ANON/SERVICE_ROLE)        │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────┘
        ▲
        │  Playwright E2E (tests/) run against the LIVE production URL
   CI / local
```

**Stack summary**
- **Frontend:** vanilla JS + static HTML, **no build step** in the source sense, deployed to
  **Cloudflare Workers (Static Assets)** and live on `https://lærlig.dk`. Deployment copies an
  explicit allowlist into `dist-cloudflare/` (`tools/cloudflare-build-static.mjs`) rather than
  serving the repo root. Canonical: [`HOSTING.md`](./HOSTING.md). **157P** adds one small Worker
  script (`worker/index.js`) that runs only for requests no asset matched and owns read-aloud
  alone: cached clips in R2 and a rate-limited, authenticated synthesis endpoint backed by Azure
  Speech (key = Worker secret). The app still talks to Supabase directly from the browser.
- **Backend:** hosted Supabase — Postgres (with RLS), Auth, Storage, and Deno **Edge Functions**.
- **Tests:** Playwright E2E against the live production URL, 3 browsers (Chromium/Firefox/WebKit),
  1 worker, no parallelism. The target is defined once as `PROD` in `tests/helpers.ts` and is
  overridable through the `PROD_BASE_URL` repository variable.

## 2. Repository layout & the two-clone model

The working tree exists as **two clones of the same GitHub repo** (`Moeller888/den-seje-app-frontend`):
- **Root** clone (`C:\...\DEN SEJE APP\DEN SEJE APP\`) — full project incl. `supabase/`, `docs/`, `tests/`.
- **`den-seje-app-frontend/`** sub-clone — the working copy the frontend is normally edited in.

The root embeds the frontend as a **vestigial gitlink** that is _not_ on the deploy path
(technical debt TD-4 in `project-state.md`). **Discipline:** push from one clone, fast-forward-pull
the other, so both stay in sync. (See agent memory `project_repo_sync_model`.) Frontend source
files (`app.js`, `*.html`, `js/`, `assets/`) are duplicated across both clones and must be edited
consistently.

### Folder responsibilities (root)

| Path | Responsibility |
|---|---|
| `*.html` (root + frontend clone) | Page entry points (see §3). Served statically. |
| `app.js` | Student quiz app logic + UI state machine (the main feature). |
| `js/` | Per-page modules and engines (auth, teacher, admin, avatar engines, progression, etc.). |
| `js/supabase.js` | Shared Supabase client for `js/` modules (sets `window.supabase`). |
| `supabaseClient.js` (root) | Supabase client for ESM `import` in `app.js`. |
| `assets/` | Static runtime assets: `assets/audio/`, `assets/avatar/`. |
| `css/`, `style.css` | Styles. |
| `data/` | Static seed/question data (`data/questions.js`). |
| `supabase/functions/` | Deno Edge Functions (§6). |
| `supabase/migrations/` | Versioned SQL schema + content (§4). |
| `docs/` | Documentation, ADRs (`docs/adr/`), section plans, this foundation set. |
| `tests/` | Playwright specs + `c2-golden/` avatar screenshot baselines. |
| `tools/` | Avatar build/QA tooling (build artifacts gitignored). |
| `packages/question-contract/` | Question contract package (has its own `node_modules`). |

## 3. Frontend

No bundler, no framework, no transpile step. Each HTML page pulls in its module(s) directly; the
Supabase client is loaded from a CDN ESM URL.

| Page | Script | Role | Audience |
|---|---|---|---|
| `landing.html` | `js/landing.js`, `js/forside.js` | **Public front page** — `/` rewrites to it. The Lærlig 2.0 story in eight scenes (owner-approved 2026-10-04). The figure is the North Star v2 design reference (D-124, brand use per D-150) shown as a static brand image — NOT the runtime avatar, which stays on the R2 stack; the page loads no avatar renderer. `js/forside.js` only waits for that image and plays one hero demo; static assets only. No Supabase client, no session. Styles: `css/landing.css` + `css/forside.css` (front page only). See [LANDING.md](./LANDING.md). | public |
| `produktet.html`, `saadan-virker-det.html`, `elev-og-laerer.html`, `til-skoler.html`, `priser.html`, `om-laerlig.html` | `js/landing.js` | **Public information pages**, one per menu entry. Each is reached through a clean route (`/produktet`, …) declared in `REDIRECT_RULES`; all share `css/landing.css` and the same header/footer. | public |
| `for-eleven.html`, `for-laereren.html` | `js/landing.js` | **The two perspective pages** behind the "For eleven" / "For læreren" doors under the header (`/for-eleven`, `/for-laereren`). Reuse the front page's product components (`css/forside.css`) plus `css/perspektiv.css`. `elev-og-laerer.html` is now the short bridge between them. See `docs/LANDING.md`. | public |
| `login.html` | `js/login.js` | Email/password login; redirects by `profiles.role`. | all |
| `index.html` | `app.js` (+ `supabaseClient.js`) | Student quiz app — the core loop. Served at `/index.html`; **not** what `/` serves. | student |
| `hub.html` | inline + `js/` engines | Navigation hub; retention/achievements/avatar surfaces. | student |
| `shop.html` | inline | Coin shop; calls `buy-item`. | student |
| `avatar.html` | `js/` avatar engines | Avatar viewer / customisation surface. | student |
| `collection.html`, `themes.html`, `achievements.html`, `leaderboard.html` | inline + `js/` | Progression/cosmetic surfaces. | student |
| `teacher.html` | `js/teacher.js` | Teacher dashboard. With **0 pupils** it shows only a first-run guide + "Opret elev"; with pupils: "Kræver din opmærksomhed" (Svar til vurdering), "Overblik" (Klasseaktivitet, Klasseoversigt), "Elever" (Dine elever = every pupil from `get_teacher_visibility`, Opret elev, Domæne-fokus, Fremhæv). A roster load error is never shown as "no pupils". | teacher |
| `student-detail.html` | `js/student-detail.js` | Per-student detail + open-answer review. | teacher |
| `admin.html` | `js/admin.js` | Super-admin: account creation, ops. | super_admin |
| `reset-password.html` | `js/reset-password.js` | Password reset flow. | all |

**Client config is hardcoded** (`js/supabase.js`, `supabaseClient.js`): the Supabase URL and the
**anon** key are literals in source. This is acceptable for the anon key (it is public by design and
RLS is the real boundary) and is forced by the no-build-step constraint — there is no mechanism to
inject build-time secrets into the frontend. **Implication:** any future capability needing a
_secret_ must live in an Edge Function, never in frontend JS (see §13–14).

### Student quiz state machine (`app.js`)

```
IDLE → LOADING_QUESTION → AWAITING_ANSWER → SUBMITTING_ANSWER → REFLECTING → TRANSITIONING → LOADING_QUESTION
```
Transitions are validated; invalid transitions are blocked and logged via `logError()`
(`app.js:26`). The machine guarantees there is **no dead UI state**: every error path re-enables
input and returns to a valid state. Never bypass this machine.

`COOLDOWN` (anti-gætte-pause, D-350, [quiz-anti-guess-cooldown.md](./quiz-anti-guess-cooldown.md)):
entered from `SUBMITTING_ANSWER` (the server refused the answer), `TRANSITIONING` (the wrong answer
just shown started a pause — asked once, BEFORE D-347's break offer, which is then held until the
pause is over; owner decision 2026-11-05), `IDLE` (a reload / new tab during a
pause) or `AWAITING_ANSWER` (another tab reported a pause); left only to `LOADING_QUESTION` via
"Fortsæt quizzen", which unlocks at 00:00. The server enforces the pause; the state only shows it.

## 4. Database (Postgres + RLS)

Schema and most content are managed as **versioned SQL migrations** in `supabase/migrations/`
(60+ files; timestamped). Highlights of what the migrations establish:

- **Identity / roles:** `profiles` (holds `role`: `student` | `teacher` | `super_admin`). Direct
  SELECT (policy `profiles_select`, as set by migration `20261009221339` — applied to production
  only under its own D-110 approval): everyone reads their own row;
  a teacher also reads their own pupils (`role = 'student' AND teacher_id = auth.uid()`, caller's
  role = teacher via `auth_profile_role()`). Pupils, other teachers' pupils and global reads go
  through scoped SECURITY DEFINER RPCs (`get_teacher_visibility`, `get_student_overview`, …) or
  the backend key. Before that migration any signed-in user could read every pupil profile.
  Direct UPDATE (migration `20261010102416`, live since 2026-10-11 as remote version
  `20261011092154`): a user may
  change only `placement_band` and `current_band` on their own row (the adaptive engine in
  `app.js`); every other column is written by SECURITY DEFINER RPCs (`set_student_grade`,
  `set_student_domains`, `equip_item`, `set_active_theme`, `set_avatar_identity`, …) or Edge
  Functions on the backend key. `must_reset_password` is set by create-student /
  reset-student-password and cleared only by a real password change (trigger on
  `auth.users.encrypted_password`), so a pupil cannot skip the forced change. No browser code writes
  it: `js/reset-password.js` only calls `auth.updateUser` (and signs a forced pupil out); the
  trigger is the one mechanism that clears the flag.
- **Learning core:** `questions`, `question_instances` (per-student instance with
  `correct_answer`, `user_answer`, `answered`, `was_correct`, `next_review_at`,
  `misconception_signal`), `student_progress` (xp, coins, mastery, counters).
  `question_instances` is the pupil's **current state** per question (`UNIQUE (student_id,
  question_id)`), not an answer log: a repeat reopens the same row and overwrites the earlier answer.
  The chosen fix is an append-only `question_attempts` log (H5); see
  [`question-attempts-design.md`](question-attempts-design.md). **Status 2026-11-04:**
  - The schema exists in production: bootstrap `20261104095423`, alignment `20261104140659`, and
    D-327 `20261104163310` (an attempt survives deletion of its instance).
  - The table is EMPTY and nothing writes it yet. `process-event` v34 calls only the legacy RPCs, and
    the client's `ENABLE_H5_SUBMISSIONS` is `false`.
  - K1 (`20261103110000`), the `process-event` deploy and activation each need a separate owner GO.
- **Learning engine metadata / concept state:** `learning_engine_metadata`, concept-state RPC,
  grade/difficulty schema, plus topic "content sprint" migrations (Vikings, Cold War, etc.).
- **Economy / shop:** `shop_items`, shop inventory/purchases, atomic purchase + RLS hardening.
- **Spillepauser (D-347):** `minigame_break_games`, `minigame_break_progress`, `minigame_break_offers`
  (RLS on, no policies, no API-role privileges) behind four SECURITY DEFINER RPCs
  (`minigame_break_after_answer` / `_respond` / `_start` / `_finish`). Active quiz time is derived on the
  server from `question_instances.created_at/answered_at`; the minigame pages only run with a pass the
  server redeems once. The quiz calls it after each registered answer, fail-soft. Source of truth:
  [`decisions/D-347.md`](decisions/D-347.md); the interval (one constant in `minigame_break_after_answer`)
  becomes 10 minutes with [`decisions/D-364.md`](decisions/D-364.md) (migration `20261107090000`).
- **Progression & retention:** themes system, streak system, retention loops, weekly quests,
  achievements (+ hidden/wave2/progress/rewards), titles, leaderboard, social.
- **Avatar:** avatar slot system (`equipped_slots`), slot/wings/aura items, and the avatar asset
  **onboarding / ingestion / generation** pipeline tables (§9).

**Database safety conventions (enforced in code):**
- Use `.maybeSingle()` (not `.single()`) unless a row is guaranteed.
- Prefer `.limit(1)` + `[0]` with an explicit null check.
- RLS is the authorization boundary; never assume data exists; validate joined relations before
  access (helpers in `supabase/functions/_shared/foundation.ts`).

**Key RPCs** (called from Edge Functions, run under the user's JWT or service role):
`process_question_attempt`, `process_text_answer`, `award_correct_answer`, `review_answer`,
`claim_generation_job`, `set_generated_files_atomic`, `recover_stuck_job_atomic`,
`evaluate_achievements`, concept-state RPC, `get_teacher_visibility`. Reward-granting RPCs use
**CAS guards** (e.g. `process_text_answer` only awards when `answered=false`) so network retries
cannot double-award.

> **Migration-history note (TD-3):** the repo migration files can drift from the live DB version
> ledger; `supabase db push` is **forbidden** (D-110). Apply schema changes via the Supabase MCP /
> `apply_migration` against the remote project, carefully. See [CLAUDE_WORKFLOW.md](./CLAUDE_WORKFLOW.md).

## 5. Authentication & Authorization

- **Authentication:** Supabase Auth (email/password). The browser holds a session
  (`persistSession`, `autoRefreshToken`). `login.js` redirects by `profiles.role`.
- **Authorization (two layers):**
  1. **RLS** in Postgres is the real boundary. Every page also re-checks `profiles.role` on load.
  2. **Edge Functions forward the caller's `Authorization` header** and create a user-scoped
     client, so RLS applies server-side too (`process-event/index.ts:61-65`).
- **Privilege escalation is explicit and gated:** functions that need the **service role**
  (`SUPABASE_SERVICE_ROLE_KEY`) first authenticate the caller and check their role, _then_ create a
  service-role client (`review-answer/index.ts:25-69`). The service-role key never reaches the
  frontend.
- **SECURITY DEFINER RPCs that take a student id check the caller themselves** — the id is never an
  authorisation. `get_concept_states(student_id)`: the student, the student's teacher
  (`teacher_id` = caller and the caller's role is `teacher`) or a `super_admin`;
  `evaluate_achievements()`: the signed-in student only. EXECUTE for `authenticated` only; the
  internal database context (`session_user` `postgres`/`supabase_admin`, no JWT subject) may still
  name a student for back-fills. Live since 2026-10-25 (D-206): repo file
  `20261025120000_student_rpc_caller_scope.sql`, **remote ledger version `20261025172041`** (≠ the
  repo filename, as with other D-110 migrations; stored SQL byte-identical to the file).
- **The global leaderboard (`get_leaderboard`, the "Alle" tab) is identity-scoped** (D-209). Live since
  2026-10-26 16:17 UTC: repo file `20261026120000_leaderboard_identity_scope.sql`, **remote ledger
  version `20261026161704`** (stored SQL byte-identical to the file). It replaced the temporary
  containment `20261026110000_leaderboard_execute_containment.sql` (remote `20261026113548`, 11:35 UTC),
  which had revoked EXECUTE from every API role. Database-verified; not yet verified through real
  Supabase Auth (D-219). The ranking covers every
  student, but names are returned only for the caller and their classmates (a teacher: their own
  pupils; a `super_admin`: none) and `user_id` only on the caller's own row; every other row is
  `'Elev'` / NULL. A caller without a profile is refused; EXECUTE for `authenticated` only. Rank,
  prestige, exact XP and title of other classes' rows are still returned — pseudonymisation, not
  anonymisation (residual risk in D-209).
- **`recalculate_prestige(p_user_id)` will be caller-scoped** (D-220, migration
  `20261026180000_recalculate_prestige_caller_scope.sql`, **not yet applied**): the signed-in user for
  their own id only; no `auth.uid()` → `not_authenticated`, another id → `forbidden`; the internal
  database context may still back-fill (same rule as D-206). EXECUTE for `authenticated` only. Until it
  is applied, production lets a call without a JWT subject (anon, service_role) recalculate and read
  any id's prestige score; the stored value can only become the correctly computed one.
- **Social profiles (D-392, migration `20261203220000_social_profiles_v1_d392.sql`, not yet applied):**
  `get_classroom_social_cards()` and `get_student_social_profile(p_profile_ref)` reuse the classroom scope
  exactly — self, a pupil with the same non-NULL `teacher_id`, or the pupil's own teacher. Any other ref
  (unknown, foreign, revoked) raises the same `profile_not_available`, so there is no existence oracle. The
  response is a server-side allowlist (`social-profile/1`, `avatar/1`); avatar values pass only as catalogue ids.
  Read-only: no table, policy or grant change. "Alle" (D-209) stays pseudonymous.
- **No pupil free-text communication (D-391):** every current `public` function that accepts text/JSON is
  classified in `tools/security/d391-text-input-registry.json`; `tests/unit/d391-text-input-registry.test.mjs`
  fails on an unclassified one. There is no class for pupil text shown to others.
- Some functions are intentionally **no-JWT** (e.g. `get-next-question`, `create-student`,
  `create-teacher`) per their documented contract; these must still validate input defensively.

## 6. Edge Functions (`supabase/functions/`)

Runtime: Deno, deployed independently of the frontend (`supabase functions deploy <name>`).
**Every function must always return a Response** (success or explicit error) and handle `OPTIONS`
for CORS. Shared helpers live in `_shared/foundation.ts` (`getOne`, `assertExists`, `assertArray`,
`assertQuestion`, `assertProgress`, `buildQuestionResponse`, `handleError`). Shared **observability**
lives in `_shared/monitoring.ts` — the single boundary every function inherits via
`withObservability(name, handler)` (Section 157C; see §13.2), default-off and behaviour-preserving.

The table below is the **repository inventory**: one row per folder in `supabase/functions/` that has an
`index.ts` (`_shared` and `_domain` are shared modules, not functions). Keep it apart from three other facts:

- **Explicit gateway configuration** — `[functions.<name>] verify_jwt` in `supabase/config.toml`. 18 of the
  19 functions have a block; `grade-answer` has none, so the repository does not state its gateway setting.
- **Internal authorisation** — where `verify_jwt = false`, the function checks the caller itself
  (`auth.getUser()` on the forwarded `Authorization` header → 401) or follows the contract named in its row.
  The "Auth" column describes who may call the function and where that is checked.
- **Production status** — which functions are deployed, and with which settings, is not recorded here and
  must be verified against the hosted project. A function that has not been verified in production is
  *unknown*, not absent.

| Function | Auth | Purpose |
|---|---|---|
| `get-next-question` | no JWT | Returns the next question instance for a student. |
| `process-event` | user JWT | Submits an answer; routes MC/number/text/long; awards XP/coins via RPC; sets `next_review_at`; records misconception signal. **Central answer boundary.** |
| `buy-item` | user JWT | Shop purchase; coins verified via RLS/atomic RPC. |
| `create-student` | no gateway JWT; verifies the caller's token and `profiles.role = 'teacher'` itself | Teacher creates a pupil: auth user, then profile (`role='student'`, `teacher_id` = caller, **`must_reset_password = true`** → forced reset on first login via the existing `login.js` → `reset-password.html?forced=1` flow). A failed profile write deletes the auth user again; a failed delete returns `profile_failed_rollback_failed`. Contract in `create-student/handler.ts`, tested by `tests/unit/create-student-handler.test.mjs`. |
| `create-teacher` | no JWT | Admin account creation. |
| `reset-student` / `reset-student-password` | privileged | Reset progress / password. |
| `question-context` | JWT | Fetches question context. |
| `equip-avatar` | user JWT | Equip/unequip a cosmetic slot. |
| `review-answer` | teacher JWT → service role | Teacher scores an open answer; awards XP by score. |
| `get-reviewed-answers` | JWT | Returns reviewed answers for display. |
| `grade-answer` | JWT | **Advisory-only** AI grade suggestion (157K). Default-off; never writes DB/awards; not called by `process-event`. See §13.4. |
| `request-hint` | user JWT, verified in the function (`verify_jwt = false`) | Lærligverse L3: the pupil asks for the next hint of their open round; the server logs it via `request_question_hint` (service role, student id = the verified user) and returns the text. Off unless the Edge secret `LAERLIGVERSE_HINTS` is exactly `"on"`. Contract: `request-hint/hint-request.ts`. |
| `introduction-progress` | user JWT, verified in the function (`verify_jwt = false`) | Lærligverse LP-13/K9 prototype: records an introduction's explicit "completed" (or optional "presented") signal for the verified pupil. Off unless `LAERLIGVERSE_INTRODUCTION` / `LAERLIGVERSE_PRESENTED` is exactly `"on"`. Contract: `introduction-progress/progress.ts`. |
| `request-password-help` | caller is not signed in (`verify_jwt = true` in `config.toml`) | Section 173: teacher-mediated password help from `login.html`. Same response for every syntactically valid address (no account enumeration); issues no token and grants no authority; uses the service role internally. Contract: `request-password-help/handler.ts`. |
| `avatar-asset-onboarding` / `avatar-asset-validator` / `avatar-ingestion` / `avatar-generation` | privileged | Avatar asset pipeline (§9). |

### `process-event` answer routing (the grading boundary)

```
submitAnswer() [app.js]
   └─ supabase.functions.invoke("process-event", { question_instance_id, answer, ... })
        └─ auth (user JWT) → fetch instance + question meta (.maybeSingle)
             ├─ answer_type == "long"      → PATH 1: validate ≥20 words, save user_answer,
             │                                 return {status:"pending"}   (→ TEACHER REVIEW)
             ├─ answer_format includes text → PATH 2: isTextAnswerCorrect (exact, _shared/answer-evaluation.ts)
             │                                 → process_text_answer RPC (CAS-guarded)
             └─ else (MC / number)         → PATH 3: process_question_attempt RPC
        → response: { status, correct_answer, review_text?, misconception_type? }
```
**Anti-gætte-pause (D-350, NOT applied in production):** triggers on `question_instances`
(`quiz_cooldown_guard` BEFORE / `quiz_cooldown_register` AFTER the `answered` false → true update that
every grading RPC makes) refuse a graded answer during a pause with SQLSTATE `LQ429` and start a pause
after 10 auto-graded wrong answers within 60 s (values in `public.quiz_cooldown_config`). `process-event`
maps the refusal to `429 { outcome: "quiz_cooldown", cooldown_until, server_now }`
(`process-event/quiz-cooldown.ts`); the grading RPCs themselves are unchanged. Full design:
[quiz-anti-guess-cooldown.md](./quiz-anti-guess-cooldown.md).

This is the single most important integration boundary in the system: **AI grading, OCR, and
speech-to-text all attach here** (PATH 1 / pre-submit), and must preserve this response shape
(see §13 and [AI_GUIDELINES.md](./AI_GUIDELINES.md)).

### Question Interaction model (opgaveformer) — foundation, 2026-10-02

The binding model every new task form is built on. Plan and order: [ROADMAP.md → Opgaveformer](./ROADMAP.md#opgaveformer--question-interaction-track).

A question has three independent parts:

| Part | What it is | Where it lives | Examples |
|---|---|---|---|
| **Stimulus** | What the pupil reads, sees or hears *before* answering | `questions.content` (question text today; typed stimulus such as a source excerpt, image or audio clip added per form) | plain text · kildeuddrag · billede · lydklip/oplæsning · kort |
| **Interaction** (response type) | *How* the pupil answers | `questions.answer_format` (+ `answer_type` for long answers) | choose one · choose many · type a word · type a number · order · match · categorise · point on a map · long text |
| **Evaluator** | The rule that decides correct/incorrect | server only — `supabase/functions/_shared/answer-evaluation.ts`, called by `process-event` | exact option · exact text + `accepted_answers` · numeric equality · set/sequence equality · teacher review |

Rules (binding):

1. **Stimulus is separate from the answer form.** Any stimulus can be combined with any
   interaction (a source excerpt + multiple choice, an audio clip + typed text = diktat). A new
   stimulus never requires a new evaluator, and a new interaction never requires a new stimulus.
2. **The frontend renderer is chosen by the interaction type** (`answer_format`) in
   `renderOptions()` (`app.js`), one renderer per interaction. A format the client does not know
   must fail loud (visible error state, never a dead state) — and such questions stay
   `is_active = false` until their renderer AND evaluator are live.
3. **The server evaluator is authoritative.** The client sends only the raw answer; it never
   decides or reports correctness. Evaluators are pure, deterministic functions in
   `_shared/answer-evaluation.ts`, unit-tested from `tests/unit/` (the module is imported by both).
   No fuzzy matching and no AI in the reward decision (AI stays advisory, [AI_GUIDELINES.md](./AI_GUIDELINES.md)).
4. **No task form invents its own reward path.** Every interaction ends in one of the existing
   CAS-guarded award paths: `process_question_attempt` (option/number), `process_text_answer`
   (server-evaluated, `p_is_correct` computed by the evaluator), or teacher review (`answer_type = "long"`).
   Scoring is binary (correct/incorrect) — no partial credit — so XP/coins, spaced repetition and
   the response shape `{ status, correct_answer, review_text?, misconception_type? }` stay unchanged.

**Kategorisering (`categorize`, F-05, 2026-11-05 — built; servable in the registry since D-362 (2026-11-07); activation migration NOT applied; not deployed).**
Contract, key, guess chance and answer shape in `supabase/functions/_shared/categorize.ts`; browser control
`js/categorize.js`. The pupil places 4–8 items in 2–3 categories (cause / effect, before / after an event,
democracy / dictatorship, renewable / not, supports / contradicts a claim); categories may hold different
numbers of items, none is empty. **Each item's category is authored and never randomised — only the
presentation of the items is shuffled**, once per instance: `question_instances.correct_answer` holds one
`item:category` pair per shown position. The payload carries `content.categorize = { categories, items
(shown order) }` only — never an item's category, and never a count per category (a shown 3 + 3 split
would raise a pure guess on 6 items from 1 in 62 to 1 in 20). The control is one labelled group per item
with a button per category (`aria-pressed`; mouse, touch, keyboard and screen reader alike, nothing
dragged), every placement announced; Svar sends only a complete placement — an incomplete one is refused
visibly ("… 2 mangler") with nothing sent. `process-event` accepts only one category per shown item
(`canonicalCategorizeAnswer`) and `process_question_attempt` grades it like MC — **all or nothing, one
reward path** (tested on the replayed production function: `tests/unit/categorize-grading.test.mjs`, all
15 wrong placements of 4 items in 2 categories earn 0). *Guess chance* is computed for the task, never
assumed: 1/kⁿ for a pure guess, 1/S(n,k) for a pupil who knows no category is empty (2 × 4: 1/14; 2 × 6:
1/62; 3 × 6: 1/540) — floors for a pupil who knows nothing; partial knowledge raises it steeply (sure of 4
of 6 in 2 categories → the last 2 are 1 in 4). The authoring check flags tasks above 1 in 20 as practice
(2 × 4), matching Rækkefølge's 4-item evidence size. *Why all or nothing:* partial credit is undecided
(D-277 LP-7), and per-item credit would pay ~50 % for a random 2-category placement; the feedback still
states the whole correct placement, grouped by category. *Pedagogy:* the kind trains concept use —
applying a concept to cases the pupil has not seen word for word — so it belongs after the introduction
and comprehension check, as application (`tools/stimulus/examples/grundloven-1849-kategorisering.json`).
*Adaptive engine:* a correct first answer folds like MC (its guess floor is far below MC's 1/4 from 4
items up), so no exclusion like Sandt/falsk's is needed; `guessFloor` is null because it depends on the
task. **Before pupils can get it (D-362):** the code half is done — `_shared/interaction-kinds.ts` marks
`categorize` servable and `get-next-question`'s v1 `mapAnswerFormat` maps `"categorize"` to itself — and
the reviewed activation migration `20261108090000_order_categorize_activation.sql` exists but is **NOT
applied** (production's `questions_answer_format_check` and `content_valid_check` still refuse
`categorize`; the migration adds `categorize_content_is_valid`, the database twin of
`parseCategorizeContent`, and flips `question_is_servable`). Order, each its own owner GO: (0) production
step Q-21 — the deployed `process-event` (v34) has no shape check and would grade the placement as an MC
string; (1) deploy `get-next-question` (manifest in the rollout runbook); (2) apply the migration;
(3) content (`20261108090200_order_categorize_pilot_content.sql`). A stored row keeps `content.correct`
(any non-null value, never read: the key is per instance). The migration is independent of F-02 and F-03,
but their own guards refuse to run after it, so they go first if wanted.

**Rækkefølge / tidslinje (`order_items`, F-04, 2026-11-05 — built; servable in the registry since D-362 (2026-11-07); activation migration NOT applied; not deployed).**
Contract, key and answer shape in `supabase/functions/_shared/order-items.ts`; browser control
`js/order-items.js`. **The facit is the authored order of `content.items` and is never randomised — only
the presentation is shuffled**, once per instance: `question_instances.correct_answer` holds the display
positions of the items in the correct order (never the identity, so the list is never shown solved). The
payload carries `content.order = { items (shown order), sequence }` only. `content.sequence` is required:
`chronological` (what happened first — a time order, not a causal claim; the authoring check warns on
causal wording), `process` (step by step) or `logical` (a subject relationship). The pupil reorders with
▲/▼ buttons (mouse, touch, keyboard; every move announced) and sends once; `process-event` accepts only a
permutation of the shown positions (`canonicalOrderAnswer`) and `process_question_attempt` grades it like
MC — **all or nothing, one reward path** (tested on the replayed production function:
`tests/unit/order-items-grading.test.mjs`). Why all or nothing for now: partial credit is undecided
(D-277 LP-7) and binary scoring is rule 4 above; a random order of 4 items is right 1 time in 24 (1 in 23
for a pupil who knows the shown order is never the facit), so a correct answer is strong evidence, whereas partial credit would reward near-random orders. The feedback
still shows the whole correct order after a wrong answer. 3 items (1 in 6) is a practice size. **Before
pupils can get it (D-362):** the code half is done — `_shared/interaction-kinds.ts` marks `order_items`
servable and `get-next-question`'s v1 `mapAnswerFormat` maps `"order"` to itself — and the reviewed
activation migration `20261108090000_order_categorize_activation.sql` exists but is **NOT applied**
(production's `questions_answer_format_check` and `content_valid_check` still refuse `order` rows; the
migration adds `order_items_content_is_valid`, the database twin of `parseOrderContent`, and flips
`question_is_servable`). Order, each its own owner GO: (0) production step Q-21 — the deployed
`process-event` (v34) has no shape check and would grade the order as an MC string; (1) deploy
`get-next-question` (manifest in the rollout runbook); (2) apply the migration; (3) content
(`20261108090200_order_categorize_pilot_content.sql`). A stored row keeps `content.correct` (any non-null
value, never read: the facit is the authored `content.items`). The migration is independent of F-02 and
F-03, but their own guards refuse to run after it, so they go first if wanted.

**Stimulus contract (F-07, 2026-11-05 — implemented in code, not deployed, no content).** A question of
any format may carry `content.stimulus`, built field by field by `supabase/functions/_shared/stimulus.ts`
and rendered by `js/stimulus.js` above the question:

| kind | Required | Optional | Accessibility |
|---|---|---|---|
| `source` (Kilde + spørgsmål) | `text`, `credit.source` | `title`, `credit.creator/year/license` | the quiz's read-aloud player on the text |
| `image` (Billede + svar) | `file`, `alt`, `credit.source` | `caption` | `alt` is mandatory and should say what the image shows |
| `audio` (Lytteopgave) | `file`, `transcript`, `credit.source` | `title` | native controls + the transcript behind "Vis teksten" |

Media are bare file names (`[a-z0-9-]` + `.svg/.png/.webp` or `.wav`) loaded from this site's own
`assets/stimulus/`, never URLs. Every text is rendered with `textContent`. Only whitelisted fields leave the
server, so a grading field inside a stimulus never reaches the browser; a stimulus that breaks the contract
makes the row unservable, and the client shows the visible error if one arrives anyway. A stimulus changes
no evaluator, no reward path and no SQL: the existing answer form (MC, number, text, …) is graded exactly as
without it. Example sequence (introduction → comprehension check → application):
`tools/stimulus/examples/grundloven-1849.json`, proven in `tests/stimulus-quiz.spec.ts`.

Privileged award RPCs: `process_text_answer` takes the verdict (`p_is_correct`) and the pupil
(`p_user_id`) as parameters, and `process_question_attempt` takes the pupil (`p_student_id`), so both
must be reachable only from the backend. `process-event` calls each through a separate admin client
(`makeAdminClient` + `process-event/text-answer-rpc.ts`: the shared resolver's backend key, no pupil
`Authorization` header, no session), after authenticating the pupil and reading the instance with the
pupil's own client and checking `student_id = user.id` (403 otherwise). The pupil argument is always
the verified `user.id` and `p_is_correct` the evaluator's result — never request fields; MC/number
correctness, rewards and idempotency stay inside `process_question_attempt`. A key-configuration
error fails the path with a 500; it never falls back to the user client. Auth, the instance read
and `next_review_at` stay user-scoped. `process_text_answer` (D-110, 2026-10-04) and
`process_question_attempt` (D-110, 2026-10-07) are EXECUTE-locked to `service_role`; the internal
quest/streak helpers they call have no API-role EXECUTE at all.

Server-owned `question_instances` writes: the table has RLS with SELECT policies only — **no INSERT
policy** (since 2026-10-16, see creation below) and **no UPDATE policy** — so an UPDATE through the pupil's client is filtered to 0 rows and PostgREST reports
success (`error = null`) — the long-answer save and `misconception_signal` were lost silently that
way (0 signals ever stored). Pupils are deliberately not given an UPDATE policy (they must not be able
to change `answered`, `correct_answer`, `repeat_count`, reward fields or another pupil's rows).
Instead `process-event` makes these two writes through the same admin client, after the ownership
check, via `process-event/instance-writes.ts`: every update is scoped to `id` **and**
`student_id = user.id`, returns the touched ids (`.select("id")`), and only exactly one row is
success — 0 rows, >1 row, a DB error or an odd response are failures.
- `misconception_signal` (MC/number and short-text, incorrect answers) is **non-fatal**: it runs after
  the award RPC has already accepted the answer, so a failure is logged as one structured
  `INSTANCE WRITE FAILED` line (instance id, reason, `fatal: false`) and the normal answer response is
  still returned. No retry.
- The long-answer `user_answer` save is **fatal**: nothing has been awarded yet, so a failed or 0-row
  save returns a 500 (`LONG SAVE ERROR`) instead of `pending`.

Server-owned `question_instances` **creation** (D-110, PR #319; **live since 2026-10-16**:
`get-next-question` v173 deployed 11:56 UTC, then migration
`20261015120000_question_instances_server_owned_insert.sql` applied 12:35 UTC via `apply_migration`,
remote ledger version `20261016123525` — the remote version differs from the repo filename, as with
other D-110 migrations): an instance is both the assignment and the answer key — `process-event`
grades short text against `question_instances.correct_answer`, and `process_question_attempt`
compares MC/number answers to the same column before paying XP, coins, streak and quests. Until
2026-10-16, `anon`/`authenticated` held table-wide INSERT and both INSERT policies checked only
`student_id = auth.uid()`, so a pupil could POST their own row with any `question_id` (active or not)
and a `correct_answer` of their choosing, then be paid for "answering" it — bounded to one row per
pupil and question by `idx_student_question_instance`, but it made every reward and every
teacher-visible answer history forgeable. The rule is: **the pupil submits an answer; the server decides the key, the verdict and the
reward.** `get-next-question` therefore writes the instance through a backend admin client
(`get-next-question/instance-insert.ts`: the shared resolver's backend key, no pupil header, no
session, no fallback), with the verified `user.id` and the server-normalised key of a question chosen
by `get_unserved_questions`; the migration dropped both INSERT policies and revoked INSERT from
`PUBLIC`, `anon` and `authenticated` (`service_role` and the owner keep it, so the admin client and
the SECURITY DEFINER functions are unaffected). **Order was mandatory and was followed:** deploy and
verify `get-next-question` first, apply the migration second — the other way round denies every
assignment and stops the quiz. Read-only audit 2026-10-15: no sign of exploitation (3 historic key
mismatches are legacy whitespace-stripped keys, all answered incorrect; 0 open instances with a
mismatching key). Verification 2026-10-16: the four deployed files are byte-identical (SHA-256) to
the repo; existing rows, their checksum and the reward RPC definitions are unchanged by the
migration; after it, an isolated smoke call as the CI test pupil created a new instance with the
server key while `authenticated` has no INSERT, and a full e2e run (981 passed) went green.
**Rollback order is reversed:** never redeploy the pre-fix `get-next-question` (v172 = `eb61e64`)
alone — first revert the migration (the GRANT + CREATE POLICY text in its header), then the function;
both need separate owner authorisation. Remaining hardening debt: `anon`/`authenticated` still hold
UPDATE, DELETE and TRUNCATE on the table — UPDATE/DELETE are blocked by RLS (no policies), TRUNCATE
is not reachable through PostgREST.

**Answer keys stay server-side** (audit findings E1/E2, 2026-10-16). **Status 2026-10-18:** step A is
**live** — migration `20261016160000_answer_keys_server_side_rpcs.sql` applied once via
`apply_migration`, remote ledger version **`20261018095931`** (`answer_keys_server_side_rpcs`; ≠ the
repo filename — D-110 divergence, not CLI-synchronised), and `get-next-question` **v174** /
`process-event` **v33** deployed from PR #330 (`8e7e191`), byte-identical to the repo after
re-download, production smoke 34/34. Step B (PR-B: frontend placement on `start_placement` /
`submit_placement` + migration `20261018170000_answer_keys_client_paths_lockdown.sql`) is **merged
but NOT applied** until a separate owner authorisation; until then P2/P3/P4 and the legacy repeat
entry point remain open. Note: since `20261018143726_fix_danish_question_bank_text` (#331),
`questions.metadata.danish_orthography_correct_aliases` holds the two accepted spellings of the
correct MC option — answer data in `metadata`, which the whitelist DTO never forwards and which
P2/P4 expose until step B is applied. Before this, the key reached the
browser before answering through four paths: P1 `get-next-question` returned `content.correct`;
P2 `get_unserved_questions` (EXECUTE for `anon` and `authenticated`) returned full content; P3 the
owner can SELECT `question_instances.correct_answer`; P4 `questions` is readable by `PUBLIC` through
`"allow read questions" USING (true)` — the whole bank, keys included, without logging in — and
placement graded in the browser on top of it. E2: `request_repeat_question(p_grade, p_domains)` was
callable by pupils with a self-chosen scope, so an empty mini-scope produced repeats (2 XP each)
while unanswered questions remained. **The contract now:** the pre-answer payload is built from a
whitelist (`supabase/functions/_shared/question-dto.ts` — `content.{question, options (MC, strings),
type, force_text}` and pedagogical metadata tags; never `correct`, `accepted_answers`, `facit`,
`tolerance`, `criteria` or `review_text`); every key-bearing read runs on the backend client scoped
to the verified student (`get_unserved_questions_for_student`, `request_repeat_question_for_student`
— both EXECUTE for `service_role` only — and `process-event/instance-read.ts`, followed by the 403
ownership check); the scope is derived from the profile (`get-next-question/scope.ts`:
`selected_grade`, `active_domains` ∩ subject — the request may only pick `historie`/`engelsk`/`dansk`, each a whole fixed domain set; `english` and `danish` are
kept out of historie and of placement);
placement runs through `start_placement()` / `submit_placement(jsonb)` with a server-only
`placement_sessions` row, graded once server-side, returning only the band. Step A only ADDS; step B
removes P2/P3/P4 and the old repeat entry point from the client roles: `questions` is readable only by
`authenticated` callers whose `auth_profile_role()` is `teacher` or `super_admin` (policy
`"staff read questions"`; anon loses table SELECT); `question_instances` loses table-level SELECT for
`anon`/`authenticated`, and `authenticated` gets a column grant on every column **except**
`correct_answer` (RLS still decides the rows; selecting `correct_answer` or `*` is refused); EXECUTE on
`get_unserved_questions` and `request_repeat_question` is revoked from PUBLIC, anon, authenticated
and service_role (functions kept). New `question_instances` columns are not client-readable until
granted. **Order is mandatory:** merge
A → apply migration A → deploy `get-next-question` and `process-event` → merge B (frontend) → apply
migration B. Each apply and each deploy needs its own owner authorisation (D-110).

Known gaps and retirements around these writes:
- **`next_review_at` is ineffective in the current runtime.** `process-event` still tries to set it on
  the pupil's client after an MC answer (0 rows, as above), but nothing would read it:
  `get-next-question` reads `next_review_at` only on `answered = false` instances, and
  `request_repeat_question` picks repeats (incorrect first, oldest first) without reading it. Spaced
  repetition has to be designed as a separate product/architecture decision.
- **`reset-pending` retired 2026-10-09; live endpoint temporarily returns 410 pending separate
  deletion.** It let any signed-in caller (pupils included) update every `question_instances` row
  with `teacher_score IS NULL` — all pupils' MC answers, not only long answers — through the backend
  key, with no role check and no scope. It had no caller since its teacher button was removed on
  2026-04-22. The code is gone from the repo; `tests/unit/question-instances-write-scope.test.mjs`
  keeps every runtime `question_instances` write on an explicit allowlist with `id` + `student_id`
  scope, so an unscoped write cannot come back unnoticed.

Short typed answers (the first evaluator, `isTextAnswerCorrect`): correct **only** if the answer
equals the correct answer or one of the question's explicit `content.accepted_answers` after
normalisation — NFC Unicode normalisation, typographic apostrophes → `'`, locale-independent
lower-casing, whitespace trimmed and collapsed, sentence punctuation stripped at the ends only.
Letters are never removed or transliterated (æ ≠ ae). No substring/prefix match ("app" ≠ "apple").

Renderer selection (`js/answer-input.js` → `resolveAnswerRenderer`, used by `renderOptions()`):
`content.force_text` → textarea · `number` → number field · `text` + `answer_type = "long"` →
textarea + teacher queue · `text` otherwise → **short text (stav til)** · `mc` → option buttons ·
anything else → visible error with a way out, never option buttons. The short-text field is one
`<input type="text">` with `spellcheck="false"`, `autocorrect="off"`, `autocapitalize="none"` and
`autocomplete="off"`; Enter or the button hands the raw text to `submitAnswer` (no client-side
normalisation), and a blank answer is not sent. Known debt: `get-next-question` still maps an
unknown `answer_format` to `"mc"` server-side, so the client error state is reached only once that
fallback is removed.

Choice options (`js/answer-options.js`): only `answer_format = "mc"` is padded to four options
(legacy WWII-year pool — a no-op for every active question, which all have four). Any other choice
format — e.g. a two-choice true/false — is shown exactly as authored and is never padded.

### Question selection & the format mix (fordeling af opgaveformer) — shadow since 2026-10-22, v2 NOT active

**Status:** merged in PR #351 (`14cbd50`) behind the Edge secret `QUESTION_MIX_ENGINE`; unset = `v1` =
the old selection, unchanged. **Live since 2026-10-22, each step its own owner authorisation (D-182):**
migration `20261019150000_question_format_mix.sql` applied 05:34 UTC via the Supabase plugin's
`apply_migration`, **remote ledger version `20261022053442`** (≠ the repo filename, as with other D-110
migrations; the stored SQL is byte-identical to the file, sha256 `870d1dfb…ace2f4e`) →
`get-next-question` deployed 06:22 UTC (version 179, all 11 files identical to `main`) →
`QUESTION_MIX_ENGINE=shadow` set 06:30 UTC. Pupils are still served `v1`; **`v2` is not active** and
needs a separate owner authorisation.

**The problem it solves.** `get_unserved_questions_for_student` ends in `LIMIT 50` with no `ORDER BY`,
so every pupil gets the same first 50 rows in physical heap order. On 2026-10-19 the two live
Stav til rows sat at physical positions 1846–1847 of 2,101 active rows: no new pupil met them, one
topic filled up to 89 % of the first 20 questions, and the window moved whenever rows were UPDATEd.
The band that steers ordering also came from the request body (`current_difficulty_band`), i.e. from
the browser.

**The flow** (`supabase/functions/get-next-question/`), unchanged around the new step:
1. an open/due instance is served first — spaced repetition, a reload or an interrupted request
   always gets the same open question back (`idx_one_open_question`);
2. new questions — `v1`: `get_unserved_questions_for_student` + `sortByWave` (client band).
   `v2`: `mix-flow.ts` reads, in parallel and on the backend client scoped to the verified pupil,
   (a) `get_question_candidates_for_student` — same scope predicate, **servable formats only**, up to
   20 rows **per (answer_format, answer_type, force_text, difficulty_band)** ranked
   `md5(student_id || question_id)` (deterministic per pupil, different between pupils, ≈ 4 ms on the
   largest live history, same as today), (b) the pupil's newest 20 `question_instances` with only
   classifying fields (no content, no key, no verdict), (c) `advance_student_band` (below).
   `format-mix.ts` orders the candidates; the first successful server-side insert wins, as before;
3. the repeat RPC, only once the scope is exhausted — `v2` uses
   `request_repeat_question_servable_for_student`, whose "exhausted" means "no **servable** unserved
   question left", the same rule as (a). The old check counted every format, so a pool holding only
   formats the client cannot show (e.g. Match par before its renderer) gave "no questions" although
   answered questions could be repeated. All other guards are the old function's, byte for byte.
`shadow` serves `v1` and only logs the `v2` decision (`FORMAT_MIX:`), for comparison before switching;
each `FORMAT_MIX:` line carries `pupil`, a one-way pseudonym (first 16 hex of SHA-256 of a fixed prefix +
the student id, `get-next-question/log-pseudonym.ts`) — no id, so the evaluation groups lines per pupil and
leaves out test accounts by computing their pseudonyms. **The hash does NOT make the data
anonymous** — it is pseudonymised personal data: with the student ids (which the operators who can read
the logs also hold) every line links back to a pupil. Log access: Supabase organisation members only;
retention: the plan's log retention (free plan, 1 day as of 2026-10-22), in eu-west-1. See the header of
`log-pseudonym.ts`;
it does call `advance_student_band`, i.e. it fills `student_band_state` (a server-only table) without
changing what is served. In `v2` every path — due, new, repeat — takes the browser's `answer_format`
from the registry (`servableWireFormat`): an unknown format is skipped and logged, never served as
`"mc"` (v1 keeps `mapAnswerFormat`'s `"mc"` fallback unchanged; no such row exists live, 2026-10-20).

**One servable rule in two languages.** `public.question_is_servable(answer_format, answer_type,
content)` is the SQL twin of the registry (`classifyQuestion` + `servable`); a PGlite parity test runs
both over a 224-case matrix, so they can only change together.

**Interaction kinds** — one registry, `supabase/functions/_shared/interaction-kinds.ts`:
`choice` (base kind) · `short_text` (Stav til) · `long_text` (teacher-graded) · `number` ·
`force_text` · `match_pairs` (renderer and grading built 2026-10-22, **not servable**) · `true_false`
(Sandt/falsk, F-02, built 2026-11-05, **not servable**). `classifyQuestion` names a kind only
where `mapAnswerFormat` (server), `process-event` (grading) and `resolveAnswerRenderer` (browser) agree
(a parity test runs all three); anything else is `null` and never served by `v2`. Long answers have
`maxShare 0`: `process-event` keeps a long answer open until the teacher grades it, so a long question
chosen by quota would hold the pupil on it — they are served only when no auto-graded candidate of
any kind is left, and they come last in the insert-fallback order too.

**The mix rule** (`format-mix.ts`, hypotheses tested in `tools/question-mix-sim/`): over the newest
20 NEW questions (server history), a non-base kind is due when it has a candidate within ±1 band of
the pupil, at least 3 other new questions have passed since the last non-base question, it is a
whole question behind its share (`min(maxShare, 30 % / qualified kinds)`, `maxShare` 15 %), and the
non-base total stays ≤ 30 %. Otherwise the base kind. If the base kind is exhausted, the remaining
servable kinds are served regardless of quota — limits steer variety, they never produce a false
"no questions". Within a kind: band tier (±1) → NUZO wave score (`wave-order.ts`, scoring unchanged,
moved verbatim from `index.ts`) → a topic not among the last 3 → SQL hash order.
Parameter sweep (2026-10-19, `node tools/question-mix-sim/sim.mjs --sweep`): gap 3 is the binding
limit (at most 1 non-base question in 4 = 25 %, so the 30 % total is only a backstop); gap 2 breaks
the spacing, gap 5 cuts the non-base share from 24 % to 16 % in a richer bank; ±2 bands lowers level fit to ~70 % within ±1, ±0 bands halves Stav
til reach because both live items are band 1. The starting values were kept.

**Server-owned level.** `advance_student_band(student, grade)` folds app.js's rule (3 correct → +1,
2 incorrect → −1, 1..5) over the pupil's verdicts into `student_band_state`, **each attempt exactly
once**, in `(answered_at, id)` order behind a cursor, under a row lock. Seed: a completed
`placement_sessions.band`, else the grade's start band, else 2; the fold restarts from the seed when
the seed changes or the cursor's instance is gone. Why stateful: `question_instances` keeps only the
latest verdict per instance (a repeat overwrites it), and no per-attempt log is live
(`question_attempt_audit` and `analytics_question_attempts` have had no writes since 2026-03-08; H5's
`question_attempts` exists since 2026-11-04 but stays empty until H5 is activated). A
replay of the newest N verdicts forgot earned progression — 12 correct answers reached band 5, 60
further alternating answers dropped it back to 1. The fold relies on one invariant: the answer RPCs
write `answered_at = now()` in the same UPDATE as the verdict, and a pupil's next answer starts only
after the previous one committed. `server-band.ts` is the TS specification of the fold, pinned equal
to the SQL in PGlite. The band is one level across subjects, like the client's today; a per-subject
level is a separate product decision. `profiles.current_band`,
`profiles.placement_band` (both client-writable) and the request body are not inputs. Since D-356
pupils no longer take placement, and since D-360 the client code is gone, so a new pupil always seeds
from the grade's start band. `placement_sessions` stays: the seed reads it for pupils who took the
test. `start_placement` and `submit_placement` still exist in the database but have no caller.

**Adding a new kind:** (1) registry entry with `servable: false`; (2) renderer in
`js/answer-input.js`, evaluator/award path in `process-event`, deliberate extension of
`_shared/question-dto.ts`; (3) flip `servable` in the registry **and** in `question_is_servable` (a
reviewed migration), extending both parity tests. The candidate window and the mix need no change: a
new `answer_format` gets its own stratum, and the mix reads limits from the registry.

**Match par (`match_pairs`) — steps 1 and 2 done (2026-10-22), step 3 NOT done: not servable.**
Contract in `supabase/functions/_shared/match-pairs.ts`. Stored row: `answer_format = 'match'`,
`answer_type = 'short'`, `content = { question, pairs: [{ left, right }, …] }` with 2–6 pairs, unique
texts per side, no `options` (`RECOMMENDED_PAIRS_BY_BAND`: band 1 → 2–3 pairs … band 5 → 5–6).
*Key:* when `get-next-question` creates the instance it shuffles the right column once (crypto,
never the identity) and stores that shuffle as `question_instances.correct_answer`, e.g.
`0:2,1:0,2:1` = left 0 belongs with right display position 2. The key alone rebuilds the layout, so
due and repeat instances look as first served. *Payload:* `content.match = { left, right }` — two
lists of texts; `content.pairs` never leaves the server. *Answer:* the browser sends
`[[left, right], …]` in display positions; `process-event` accepts only one connection per item
(else 400, nothing recorded) and rewrites it in the key's form; **`process_question_attempt` grades
and pays it exactly like MC** (`normalize_choice_answer`; since D-290 G1 it keeps punctuation, so the
canonical `0:2,1:0,2:1` must equal the key exactly — the canonical form guarantees it) — full award once, the 2-XP repeat award, streak, quests,
`next_review_at`. No new RPC, no migration. Not `process_text_answer`: it ignores `repeat_count`, and
the repeat RPC reopens every non-`text` auto-graded instance. *Browser:* `js/match-pairs.js` (tap an
item, then its partner; arrows, Enter/Space, Escape; colour + number per pair; live region),
`css/match-pairs.css`, demo `tools/match-pairs/demo.html` (local only). Tap-to-connect and grading through
`process_question_attempt` are owner decisions (2026-10-22, ROADMAP → Opgaveformer). *Step 3 must
also* teach v1's `mapAnswerFormat` `"match"` (today it maps it to `"mc"`, and the row is then skipped
for lack of options) or retire v1; show a Match par `user_answer` to teachers as pairs in words
(`js/student-detail.js` prints it raw, as it does for MC); and add the content through a reviewed
migration.

**Sandt/falsk (`true_false`, F-02) — steps 1 and 2 done (2026-11-05), step 3 NOT done: not servable.**
Contract in `supabase/functions/_shared/true-false.ts`. Stored row: `answer_format = 'true_false'`,
`answer_type = 'short'`, `content = { question: <udsagnet>, correct: "Sandt" | "Falsk" }`, no `options`,
an explanation of *why* in `review_text` recommended. *Key:* `content.correct` itself — the option text,
as for MC (`get-next-question` already stores `content.correct` for any format that is not `mc`/`match`;
the DTO validates the contract before the instance is inserted). *Payload:* `content.question` only; the
two answers are fixed and never carry a marker. *Grading:* `process-event` sends the answer text to
`process_question_attempt` (neither long, `text` nor `match`), which compares it with
`normalize_choice_answer` — **graded and paid exactly like MC, no change in `process-event` or SQL**
(PGlite proof: `tests/unit/true-false-grading.test.mjs`). *Own wire format* `true_false`, not `mc`: the
browser pads `answer_format = "mc"` to four options with legacy years (`js/answer-options.js`).
*Browser:* `js/true-false.js` (two large buttons, Enter/Space, arrows, `aria-pressed`, the statement read
aloud by the quiz's player, the quiz's normal choice feedback), `css/true-false.css`, demo
`tools/true-false/demo.html` (local only). *Registry:* `maxShare 0`, `guessFloor 0.5` — a guess is right
half the time, so a correct answer is route information, never mastery evidence
(`docs/learning-progression-design.md`); `guessFloor` is `null` for every other kind and nothing on the
serving path reads it.

*Evidence (checked 2026-11-05).* No mastery or evidence system reads `guessFloor` or any other per-kind
weight: mastery/spaced repetition is inactive in production, `question_attempts` (H5) and K1's attempt
context record answers but nothing derives mastery from them, and the teacher overview only counts
correct/attempted. The ONE live consumer of verdicts is the level engine's fold
(`advance_student_level`, migration B, `LEVEL_ENGINE=v1` for all pupils since 2026-11-04): it folds every
auto-graded first answer of any format (+step correct, −3·step wrong, equilibrium at 75 % correct). It
does not distinguish formats, so once Sandt/falsk is servable a correct true_false answer would move the
level exactly like an MC answer although a guess is right half the time (75 % observed ≈ 50 % real
knowledge for true_false, ≈ 67 % for 4-option MC). The band folds (`advance_student_band` of the format
mix, and the browser's `adjustDifficultyBand`: 3 right in a row → up) are format-blind in the same way.
**Rule: when an evidence system is activated — and
before Sandt/falsk is made servable while the level fold is live — true_false answers must be weighted by
`guessFloor` (or excluded from the fold); that weighting is an owner decision and part of step 3.** No
parallel mastery mechanism is built here; the format stays non-servable.

*Step 3 — activation spec (each item its own owner GO, in this order):*
1. **Code PR:** `INTERACTION_KINDS.true_false.servable = true` (`_shared/interaction-kinds.ts`) and the
   parity test `tests/unit/question-format-mix-migration-run.test.mjs` pointed at the activation
   migration's `question_is_servable`; `get-next-question`'s v1 `mapAnswerFormat` must map `"true_false"`
   to `"true_false"` (today it falls back to `"mc"`; the row is then skipped because the contract forbids
   `options`, so it can never be *shown* as MC, but it would never be served either). Production runs
   `LEVEL_ENGINE=v1` without `QUESTION_MIX_ENGINE=v2`, i.e. the `map` wire format, so without this a
   servable true_false row would be a candidate that is always skipped. The owner also decides the share:
   `maxShare` is only applied by the v2 mix; on the live level route nothing caps true_false, so the share
   is controlled by how much content is added (or by v2). And the level-fold weighting above.
2. **Deploy `get-next-question`** from that commit through the release gate
   (`docs/operations/level-engine-rollout.md` §3.1, new candidate manifest). Safe on its own: no
   true_false row can be stored yet.
3. **Apply `20261105120000_true_false_activation.sql`** (D-110, `apply_migration`, never `db push`). It
   extends `questions_answer_format_check` (true_false: no `options`, string `question`, `correct` exactly
   `"Sandt"`/`"Falsk"`) and `content_valid_check` (a true_false row needs no `content.type`), and
   re-creates the SQL twin `question_is_servable` with one added line (true_false servable unless
   `force_text`). Guarded by md5 of production's function body and of both constraint definitions (the
   constraint hashes must be confirmed read-only against production first); a re-run is a no-op. It is in
   `NOT_IN_PRODUCTION` and runtime-tested on PGlite (`tests/unit/true-false-activation-migration-run.test.mjs`).
   Applying it BEFORE step 2 is harmful: the live level window filters with `question_is_servable`, so a
   stored row would count as servable but always be skipped, and a pupil with only such rows left would
   get "no questions" instead of a repeat.
4. **Content** through its own reviewed migration (`answer_format 'true_false'`, `answer_type 'short'`,
   `content { question, correct }`, `review_text` recommended), then move the activation file from
   `NOT_IN_PRODUCTION` to `APPLIED_IN_PRODUCTION` with the version production's ledger gave it.

**Activation order** (each step its own owner authorisation): security review → apply the migration
(D-110, `apply_migration`) → deploy `get-next-question` (diff live vs repo first) → set
`QUESTION_MIX_ENGINE=shadow`, compare `FORMAT_MIX:` logs → `v2`. Rollback: unset the secret (back to
`v1` without a deploy); the function can stay.

### Difficulty scale 1–10.000 & the level engine — prepared 2026-10-22, NOT active

**Status:** design approved (`docs/difficulty-scale-design.md`, owner decisions B1–B8, E1–E5, path A).
Code behind the Edge secret `LEVEL_ENGINE`; unset = `off` = today's selection, unchanged. Needs, in
order, `20261019150000` (#351), `20261020120000` (A: `questions.difficulty_level`,
`student_subject_level`) and `20261029120000` (B). #351 is applied (remote `20261022053442`) and A is
applied (remote `20261030045204`, 2026-10-30); B is applied (remote `20261030094958`, 2026-10-30). The
engine is effectively inactive: the deployed `get-next-question` (version 179) neither contains nor
calls B's functions. Rollout, rollback and query
plans: [`docs/operations/level-engine-rollout.md`](./operations/level-engine-rollout.md).

**Model.** Every question has a `difficulty_level` 1–10.000 (A backfills grade × band via
`difficulty_level_from_grade_band`, 35 equal cells; new content carries its own). Every pupil has one
level **per subject** (`student_subject_level`, server-owned: clients read their own rows, nothing
else). The grade only seeds the start; it is never a ceiling or a reset.

**Flow** (`get-next-question`, `LEVEL_ENGINE=v1`; steps 1 and the insert path unchanged):
2. `level-flow.ts`: `advance_student_level(student, subject, grade)` → `get_level_questions_for_student
   (student, level, domains)` — active, **levelled**, servable, never-served questions, nearest level
   first, then `md5(student_id || question_id)`, no grade ceiling. Fast path: per domain the nearest
   300 active questions above and below the level (ordered scans of `idx_questions_objective_level`)
   are filtered first; when that window cannot prove the answer, the full search runs — same result
   either way (runbook §4). The candidates' band is re-expressed
   **relative to the pupil** (3 = the pupil's cell, ±1 per cell of 10000/35 levels), so the existing
   orderings work unchanged: with `QUESTION_MIX_ENGINE=v2` the format mix picks the kind
   (`planNextQuestions`, target band 3); otherwise `orderByLevel` (level tier ±1 cell first, wave score
   inside a tier, nearest level as the stable tie-breaker);
3. repeat: `request_repeat_level_question_for_student` — #351's servable repeat over the level pool
   (levelled, active, servable; no grade), all guards kept.
Route per flag combination: `chooseSelectionRoute(mix, level)` (both off → v1; only mix → mix; only
level → level; both → level+mix). `shadow` is inert while the level engine serves.

**The level update** (`advance_student_level`, called at the start of step 2): each first (repeat_count
0), auto-graded (verdict set, not long, no teacher score) answer of the subject moves the level once:
`step = max(15, round(150/√(n+1)))`, `+step` if correct, `−3·step` if not, clamped 1..10.000 (B3: the
pupil settles at ~75 % correct). **Exactly once** is a property of the new table
`student_level_fold_log` — primary key = the question instance — not of timestamps: a retry, a double
submit or a concurrent call cannot fold an instance twice; a row lock on the pupil's
`student_subject_level` row serialises concurrent calls. The log is also the first per-attempt record
since 2026-03-08 (level before/after). Seed (fixed at creation): historie — a completed placement
band (placement measures history only); otherwise the grade's start band; level =
`difficulty_level_from_grade_band(grade, band)`, 143 without a grade. `level-flow.ts foldLevel` is the
TS twin, pinned equal to the SQL in PGlite.

**Privileges.** All three functions are `SECURITY INVOKER`, `search_path = public, pg_temp`, `EXECUTE`
for `service_role` only. `service_role` already holds the table rights they need (verified read-only
2026-10-22), so no `SECURITY DEFINER` is required; a client that obtained `EXECUTE` would still run
with its own rights and could not write a level. `student_level_fold_log`: RLS on, no policies, no
client privileges.

**Tests** (PGlite, production-faithful base schema `tests/unit/helpers/prod-base-schema.mjs` read from
the live catalog → #351 → A → B): `difficulty-scale-b-migration-run.test.mjs` (privileges, candidates,
fold parity, exactly-once, repeat, the four flag combinations against real SQL) and
`level-flow.test.mjs` (route matrix, step rule, ordering, RPC sequence).

## 7. Adaptive learning engine

- **Event-driven progression** (`js/progression.js`): no direct coin/XP mutation — state is a pure
  aggregate of events (`MC_CORRECT`, `TEXT_APPROVED`, `XP_BOOST`, `REFUND`). No side effects in the
  engine itself; awards are applied by deterministic RPCs server-side.
- **Spaced repetition:** `process-event` attempts to set `next_review_at` (+1 day on correct, +10 min
  on incorrect for MC; text path schedules via RPC), but in the current runtime the value is never
  read for answered instances, so it does not affect repetition — see §6 "Known gaps".
- **Misconception signals:** wrong answers can carry a `misconception_type` (from question
  metadata) recorded on `question_instances.misconception_signal` through the backend write path
  (non-fatal, logged on failure — §6), and a `review_text` is returned to teach on the miss.
- **Content/curriculum modules:** a large family of `js/` modules support content intelligence,
  pedagogical pipeline, readability, reflection and curriculum deployment (advisory/authoring-side;
  not in the reward path).

## 8. Storage

Supabase Storage buckets hold avatar assets and pipeline artifacts. Edge Functions read/write via
`supabase.storage.from(bucket)` with explicit error handling
(`avatar-generation/storage.ts`: `downloadFileBytes` / `uploadFileBytes`, both throw on
empty/error — no silent failure). Storage is the current home of avatar art; an optional
Cloudinary delivery/optimisation layer is **audited but not implemented** (§13).

## 9. Avatar pipeline (summary — full detail in AVATAR_SYSTEM.md)

- **Render:** `js/avatar-render-c2.js` (`mountC2Avatar`) composes layered avatar art behind the
  `AVATAR_V2` flag; living **expression / presence / blink** engines animate it.
- **Identity model:** body_type / hairstyle / skin_tone / hair_color + `equipped_slots`, ordered by
  a deterministic z-model (`C2_LAYER_Z`).
- **Asset pipeline (Edge):** `avatar-asset-onboarding` → `avatar-asset-validator` →
  `avatar-ingestion` → `avatar-generation`, with atomic claim/recover RPCs for job safety.
- **Current reality:** `AVATAR_V2 = true` is **live** (commit `52f8365`, 2026-06-25) but renders
  **flat placeholder SVGs**, not the approved Northstar Master raster. The locked plan to produce
  and wire the Master raster is `docs/167a-master-asset-raster-wiring-plan.md`. Details, decisions
  (D-001…D-041), and the layer model are in [AVATAR_SYSTEM.md](./AVATAR_SYSTEM.md).

## 10. Feature flags

- **`LEVEL_ENGINE`** (Edge secret for `get-next-question`, default unset → `off`). `"v1"` (exactly)
  turns on the difficulty-scale level engine (§6, "Difficulty scale 1–10.000"); anything else leaves
  the selection unchanged. Needs migrations #351, A and B. Rollback = unset the secret, no deploy.
- **`AVATAR_V2`** (`js/avatar-layers.js:230`, currently `true`). `isAvatarV2()` returns `true` if the
  constant is on, else honours a per-browser override `localStorage.avatar_v2 === "1"` — used for
  staged manual testing.
- **`ENABLE_SENTRY`** (`js/sentry.js`, currently `false` — Section 157B). Master switch for frontend
  error monitoring; **default-off with zero runtime impact** (no SDK download, no listeners, no
  network) until set to `true` **and** a public DSN is configured. Fail-soft by construction.
- **`ENABLE_SENTRY_EDGE`** (env var, default unset → off — Section 157C). Master switch for Edge
  Function monitoring (`_shared/monitoring.ts`); enabled only when `ENABLE_SENTRY_EDGE === "true"`
  **and** a DSN (`SENTRY_DSN_EDGE`) is set. Default-off = zero behavioural impact (no SDK import,
  identical responses and latency). Env-driven per the Edge config convention.
- **`ENABLE_OCR`** (`js/ocr/index.js` constant, currently `false` — Section 157I). Master switch for
  the browser-only document-recognition service. Default-off = zero impact (no engine download, no
  UI, manual text entry unchanged). When on, an OCR "scan" control assists answer text entry; the
  engine (Tesseract.js wasm) loads lazily only on first scan. See §13.3.
- **Consent SoT** (`js/consent.js`, Section 157Q): not a flag but the single GDPR consent store
  (categories `analytics` / `error_monitoring` / `ai_features`). Every optional third-party flow
  consults it; `js/analytics.js` and `js/sentry.js` are gated on their category. Default state =
  undecided → flows stay off. Canonical map: `docs/157q-consent-gdpr.md`.
- **`AVATAR_R2`** (`js/avatar-layers.js` constant, currently `false` — Section 167A step 3a). Gates the
  North Star Master **raster** render path. Default-off → `mountC2Avatar` uses the untouched C2/SVG
  path. When on (local preview), it renders the Phase-1 baked base — currently a **temporary PNG
  preview** (`assets/avatar-r2/base/body-neutral-medium-v1.png`); **WebP is the production target**.
- **`ENABLE_READ_ALOUD`** (`js/read-aloud/index.js` constant, currently `true` — Section 157O).
  Master switch for the read-aloud (TTS) service. The prompt player provides play/pause, restart,
  saved speed and word highlighting; each multiple-choice option keeps its separate quick-read
  button. **157P (built, awaiting approval):** audio is one cached Azure Neural voice
  (`da-DK-ChristelNeural`, English runs `en-GB-SoniaNeural`) served from R2 by the Worker script
  (`worker/`, `/tts/v<N>/<sha256>.mp3|.json`, `POST /api/tts`), identical in every browser; no voice
  picker and no Web Speech fallback in production (`ENABLE_WEBSPEECH_DEV_FALLBACK=false`). The Azure
  key is a Worker secret only. See `docs/157o-read-aloud.md` §7.
- **`ENABLE_ANALYTICS`** (`js/analytics.js` constant, currently `false` — Section 157D). Master switch
  for PostHog analytics. Default-off → no SDK, no network, no cookies, no events. Even when enabled +
  keyed, a **GDPR consent gate** (`setConsent`) blocks all loading/sending until explicit opt-in.
  Data-minimised (autocapture off, no PII identify, EU host); events wired in 157E.
- **`ENABLE_AI_GRADING`** (env var, default unset → off — Section 157K). Master switch for the AI
  abstraction layer (`_shared/ai/`) + `grade-answer`. Off → `available:false`, no provider call, no
  data sent. Advisory-only; needs a self-hosted endpoint (`OLLAMA_BASE_URL`) + staging to activate.
- **`ENABLE_CLOUDINARY`** (`js/cloudinary.js` constant, currently `false` — Section 157G). Master
  switch for the optional Cloudinary **fetch/delivery** layer (public cloud name, **no secret**).
  Default-off / empty cloud name → `cdnUrl()` returns the origin URL unchanged. **Raster-only** (SVG
  passes through), so inert today (all avatar `<img>` layers are SVG). Source of truth stays Supabase
  Storage / repo `assets/`; fail-soft to origin. See §8.
- **There is no cohort / percentage-rollout mechanism** (open question OQ-4). Rollout is
  all-or-nothing via the constant, plus the localStorage override for individual testing.
- **Edge-side config flags:** `SKIP_ONBOARDING` (env-driven) exists in the avatar pipeline.
- **Flag governance (157R):** the full inventory, kill-switches, rollback runbook and the read-only
  `js/flags.js` diagnostics (`window.__flags()`) are canonical in `docs/157r-feature-flags.md`.
- **`ENABLE_SOCIAL_PROFILES`** (`js/social-profiles/config.js`, D-392): default `false`, **no** browser
  override (the newer convention of `ENABLE_H5_SUBMISSIONS` / `ENABLE_LAERLIGVERSE_ENTRY`); turned on only in
  a reviewed commit with owner GO after its migration is applied. Not access control — the server decides.
- **Convention for future flags:** a boolean constant with an `isX()` accessor that also honours a
  localStorage override, mirroring `AVATAR_V2`. All future AI capabilities must ship behind such a
  flag, default-off, fail-soft (see [AI_GUIDELINES.md](./AI_GUIDELINES.md)).

## 11. Deployment

- **Frontend:** edit files under `den-seje-app-frontend/`, commit, push `main` → **Cloudflare
  auto-deploys** on merge. (Keep the root clone in sync — §2.)
- **Edge Functions:** `supabase functions deploy <name>` (or deploy all). Independent of frontend.
- **Database:** migrations applied via Supabase MCP / `apply_migration` against the remote project
  (note TD-3: `db push` may be blocked by ledger drift).
- **Gate:** no deploy without green Playwright tests (see [CLAUDE_WORKFLOW.md](./CLAUDE_WORKFLOW.md)).

## 12. Data flow diagrams (ASCII)

**Answer submission (student):**
```
student clicks answer
  → app.js submitAnswer() : state AWAITING_ANSWER → SUBMITTING_ANSWER
    → process-event (user JWT)
        ├ long  → save user_answer, status "pending" ─────────────► teacher queue
        ├ text  → process_text_answer (CAS) → correct/incorrect + XP/coins
        └ MC/#  → process_question_attempt → correct/incorrect + XP/coins, next_review_at
    → response {status, correct_answer, review_text?, misconception_type?}
  → app.js renders feedback : state REFLECTING → TRANSITIONING → LOADING_QUESTION
```

**Open-answer review (teacher):**
```
teacher opens student-detail.html
  → get-reviewed-answers / queue of pending long answers (user_answer set, answered=false)
  → teacher scores
    → review-answer (teacher JWT → role check → SERVICE ROLE)
        → review_answer RPC (store score+feedback) → award XP by scoreToXP(score)
  → student later sees reviewed feedback + XP
```

## 13. Future service integration boundaries (Section 157A — audited, NOT implemented)

Section 157A audited seven zero-cost / self-hostable services. **None are implemented as of
2026-06-30.** Summary of the decided boundaries (full rationale: the 157A audit; rules:
[AI_GUIDELINES.md](./AI_GUIDELINES.md); schedule: [ROADMAP.md](./ROADMAP.md)):

| Service | Boundary | Rationale |
|---|---|---|
| **Error reporting (Sentry)** | **Frontend-first** (public DSN), optional Edge later | **Implemented as foundation (157B), default-off** — see §13.1. Edge side is 157C. |
| **Analytics (PostHog)** | **Frontend-only** (public project key) | **Module + events done (157D/157E), default-off** — `js/analytics.js` + `js/analytics-consent.js`; GDPR consent-gated + banner, data-minimised, EU host, no PII. Core events wired (login/question/purchase). See `docs/157d-posthog-analytics.md`. |
| **OCR (Tesseract)** | **Frontend-only** (wasm, in-browser) | **Implemented foundation (157I), default-off** — `js/ocr/` reusable service; see §13.3. Photo→text before `process-event`; no secret, no server, no upload. |
| **AI service (Ollama)** | **Edge Function only**, gated | Needs a secret + a publicly-reachable endpoint; self-hosted localhost is unreachable from Supabase cloud. Attaches at `process-event` PATH 1 as **advisory** grading. |
| **Speech-to-text (Whisper.cpp)** | **Deferred** | Heavy wasm or unreachable self-host. |
| **Text-to-speech (Piper)** | **Deferred** | Best as pre-generated Storage audio played via `js/audio.js`, not a live service. |
| **Image hosting (Cloudinary)** | **Fetch/delivery (no secret)** — decided 157F | **Implemented foundation (157G), default-off** — `js/cloudinary.js` `cdnUrl()`, wired into the single avatar `<img>` seam (`mountC2Avatar`); raster-only; Supabase Storage/repo stays source of truth; activate after 167a raster. |

**Two hard constraints govern all of the above:** (1) **no frontend build step** → secrets must
live in Edge Functions; only public client tokens (Sentry DSN, PostHog key) may be frontend-only.
(2) **Supabase Edge runs in the cloud** → it cannot reach a `localhost` self-hosted server, which
gates Ollama/Whisper/Piper.

### 13.1 Error monitoring foundation (Sentry — implemented, Section 157B)

Frontend error observability is implemented as a single module, **`js/sentry.js`**, and is
**default-off** (`ENABLE_SENTRY = false`, empty DSN) — with **zero runtime impact** until both the
flag is `true` and a public DSN is set. It is **additive and fail-soft**: the application behaves
identically; errors merely become observable when enabled.

- **Integration boundary:** the existing `logError()` functions (`app.js`, `js/admin.js`) call
  `captureError(event, error, context)` after their `console.error` — no existing behaviour changes.
  `initMonitoring({ tags })` is called once per page that imports the module.
- **Captured:** uncaught exceptions and unhandled promise rejections (SDK global handlers) plus
  **resource load failures** (a capture-phase `window` `error` listener for `img`/`script`/`link`/…).
- **PII safety (fail-closed):** `sendDefaultPii:false`; `beforeSend` strips request headers/cookies/
  body and user context, then deep-scrubs the event (redacts JWT/Bearer tokens — incl. Supabase
  keys — and emails, and any sensitive-named key); `beforeBreadcrumb` **drops console breadcrumbs**
  (the app logs answer-bearing payloads via `console.*`) and scrubs the rest. If scrubbing throws,
  the event is **dropped**. No performance/replay (avoids DOM PII).
- **Tags:** `environment` (host-derived), `release` (`<meta name="app-release">` or a constant — no
  build step), `page` (pathname only), `browser`, and feature flags (`flag_enable_sentry`,
  `flag_avatar_v2`).
- **Fail-soft:** SDK is lazy-loaded from CDN ESM only when enabled; every path is wrapped so init or
  transport failure never reaches the UI and never stops console logging.
- **Scope:** wired into the two `logError` boundaries (`app.js` = student quiz, `js/admin.js`).
  Extending the same one-line import to other pages (hub/shop/teacher/login) is incremental follow-up.
- **Next:** Edge-side reporting → **§13.2** (Section 157C, implemented).

### 13.2 Edge observability foundation (Section 157C — implemented)

The permanent monitoring architecture every Supabase Edge Function inherits. One shared module,
**`supabase/functions/_shared/monitoring.ts`**, is the only place that knows Sentry:

```
Edge Function  →  _shared/monitoring.ts  →  Sentry
```

- **Single integration boundary:** `withObservability(functionName, handler)` — a serve-agnostic
  higher-order wrapper that works with both `serve(...)` and `Deno.serve(...)`. A function migrates
  with one line: `serve(withObservability("name", async (req, ctx) => { ... }))`. The shared
  `handleError()` (`_shared/foundation.ts`) also routes through `captureEdgeException()` additively.
  **No duplicated monitoring code; no function knows Sentry internals.**
- **Default-off:** enabled only when env `ENABLE_SENTRY_EDGE === "true"` **and** `SENTRY_DSN_EDGE` is
  set. Otherwise the wrapper is behaviourally inert — same responses, same latency.
- **Request lifecycle (per request):**
  ```
  inbound request
    → withObservability: read/derive request_id, mark start time
      → run the function handler (unchanged)
         ├ returns 2xx/4xx → record status + duration (5xx also captured by status)
         └ throws (uncaught) → capture exception, then RE-THROW unchanged (contract preserved)
    → fire-and-forget flush via EdgeRuntime.waitUntil (after response → no added latency)
  ```
- **Metadata model (auto-attached, never fails if unavailable):** `function_name`, `request_id`,
  `environment`, `release`, `deployment` (`DENO_DEPLOYMENT_ID`/`SB_EXECUTION_ID`), `region`
  (`SB_REGION`/`SUPABASE_REGION`/…), `runtime` (`deno@<v>`), `duration_ms` (execution time),
  `response_status`. Missing values are simply omitted.
- **Request correlation strategy:** reuse an inbound `x-request-id` / `x-correlation-id` header when a
  caller supplies one, else generate `crypto.randomUUID()`. This id is the join key across
  **frontend → edge → database → future AI**. The frontend may later send `x-request-id`; the id is
  internal (not exposed in responses — no API-contract change).
- **PII safety (fail-closed):** centralised scrubbing identical in spirit to §13.1 — `beforeSend`
  strips request headers/cookies/body/query and user context, deep-scrubs JWT/Bearer/Supabase keys,
  emails and sensitive-named keys; `beforeBreadcrumb` drops console breadcrumbs (functions log
  answer-bearing payloads via `console.*`). Scrub failure → event **dropped**. No perf/replay.
- **Fail-soft:** SDK (`@sentry/deno`) is lazy-loaded from CDN only when enabled; init/capture/flush
  are wrapped and fire-and-forget; monitoring never throws into a function, never changes a response,
  never meaningfully changes latency.
- **Reference wiring:** `get-reviewed-answers` is wrapped as the canonical example. **Migration path
  for the other 15 functions:** wrap their handler with `withObservability(name, …)` (and optionally
  `ctx.captureException(err)` in their catch). Tracked in [ROADMAP.md](./ROADMAP.md). Validation:
  `docs/157c-edge-validation-checklist.md`.

> **Activation & operations:** the end-to-end activation procedure, deployment, release strategy,
> request-correlation design, troubleshooting and the operator runbook live in the canonical
> **[OBSERVABILITY.md](./OBSERVABILITY.md)**. As of 2026-06-30 both foundations are implemented,
> **default-off and production-safe indefinitely** (OBSERVABILITY.md §0). Live activation/validation
> needs a non-production target; per **157CC** that staging environment (157CB) is a **future
> infrastructure milestone, not a blocker** — see OBSERVABILITY.md §10 and [ROADMAP.md](./ROADMAP.md).

### 13.3 Document-recognition (OCR) foundation (Section 157I — implemented)

A generic, reusable, **browser-only** OCR service under **`js/ocr/`**, default-off (`ENABLE_OCR=false`).
Spec: `docs/157h-ocr-document-recognition-spec.md`.

- **Strict provider abstraction:** the app depends only on the `OCRProvider` contract
  (`js/ocr/provider.js`) and a structured `OCRResult` (`js/ocr/ocr-result.js`) — **never on Tesseract
  directly**. `assertProvider()` enforces an `isLocalOnly === true` contract (machine-checked privacy
  guarantee). Tesseract.js (`js/ocr/provider-tesseract.js`) is the **first** implementation only.
- **Facade:** `createDocumentRecognizer()` (`js/ocr/index.js`) → `isAvailable()` / `recognize()` /
  `warmup()` / `dispose()`; returns a structured `OCRResult` (v1 uses `.text`).
- **Consumer adapters:** `js/ocr/adapters/answer-capture.js` is the first consumer — a "scan" control
  that fills the answer `<textarea>` with extracted text for the student to **review/edit** before the
  unchanged `submitAnswer()` runs. Future consumers (worksheets, sources, teacher material) reuse the
  same service.
- **Privacy invariant:** **no student image is ever uploaded.** Acquisition/preprocess/recognition run
  locally (wasm + Web Worker); only confirmed text enters the app. The engine/model load lazily from
  CDN on first scan (code/model only, never image data); self-hosting is a follow-up.
- **Advisory + fail-soft:** OCR never auto-submits or grades (determinism preserved); on disable /
  unsupported / error it is a no-op and the textarea works exactly as before.
- **Wiring:** `app.js` calls `attachOcrControl(textarea, container)` at the two answer-textarea sites;
  inert when `ENABLE_OCR` is off (no DOM, no engine, no behavioural change). Validation:
  `docs/157i-ocr-validation-checklist.md`.

### 13.4 AI abstraction layer + `grade-answer` (Section 157K — implemented, default-off)

Model/provider access goes through the **single abstraction layer `supabase/functions/_shared/ai/`**
(facade `createAiService()` → `isAvailable()`/`grade()`/`draftFeedback()`), so the underlying model
changes without touching feature code. Feature code depends only on the facade + structured
`AdvisoryResult` — **never on a provider**; `assertAiProvider()` guards a strict `AIProvider` contract.
Ollama is the **first** provider (inert unless `OLLAMA_BASE_URL` is set). The layer owns versioned
prompts, timeout, structured-output validation, input minimisation (PII scrub), and fail-soft.

- **`grade-answer` Edge Function** exposes `grade()` as an **advisory** endpoint (`advisory:true`,
  suggestion non-binding). **Default-off** (env `ENABLE_AI_GRADING`): returns `{available:false}` and
  calls nothing. **Never writes the DB, never awards, never auto-submits, not called by `process-event`**.
  Auth-required; observability-wrapped (157C); always returns a Response.
- **Activation** (set the flag + a self-hosted endpoint, deploy) needs **staging (157CB)** + the
  reachability decision (**157J**). Wiring into `process-event` is **157L** (FUTURE INFRASTRUCTURE);
  teacher UI is **157M**. Contract + validation: `docs/157k-ai-grading-contract.md`. Rules:
  [AI_GUIDELINES.md](./AI_GUIDELINES.md).

## 14. Source-of-truth definitions

| Domain | Single source of truth |
|---|---|
| Why / product direction | [PROJECT_VISION.md](./PROJECT_VISION.md) |
| Technical architecture (this doc) | `docs/ARCHITECTURE.md` |
| Schedule / status / sections | [ROADMAP.md](./ROADMAP.md) |
| AI rules & abstraction | [AI_GUIDELINES.md](./AI_GUIDELINES.md) |
| Avatar system & art | [AVATAR_SYSTEM.md](./AVATAR_SYSTEM.md) (design goal: `docs/avatar-vision.md`) |
| Dev workflow / DoD | [CLAUDE_WORKFLOW.md](./CLAUDE_WORKFLOW.md) |
| Repo-level rules (authoritative, overrides) | `CLAUDE.md` (root) |
| Avatar decisions register (D-001…D-041) | `docs/project-state.md` + `docs/adr/` |
| DB schema & content | `supabase/migrations/` |
| Avatar render contract | `js/avatar-render-c2.js`, `js/avatar-layers.js` |
| Answer/grading contract | `supabase/functions/process-event/index.ts` |

> **Note on `docs/project-state.md`:** it remains the authoritative **avatar decision register**
> (D-001…D-041) and risk/debt log. Its 2026-06-15 "C2 NOT active / flag OFF" status lines were
> **corrected in Section 157AB (2026-06-30)** — annotated as superseded in place (not deleted), since
> `AVATAR_V2` went live 2026-06-25 (commit `52f8365`). For current activation state trust this file
> and [AVATAR_SYSTEM.md](./AVATAR_SYSTEM.md); for the decision history trust `project-state.md`.
