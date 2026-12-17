# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

----------------------------------------
CODEBASE OVERVIEW
----------------------------------------

"Den Seje App" is a Danish educational platform where students answer questions to earn XP and coins, and teachers manage students and content.

**Stack:**
- Frontend: Vanilla JS + HTML pages, no build step, deployed to Cloudflare Workers (Static Assets) — live on `https://lærlig.dk`. `tools/cloudflare-build-static.mjs` copies an explicit allowlist into the deployed bundle; see `docs/HOSTING.md`
- Backend: Supabase (hosted) with Deno Edge Functions (`supabase/functions/`)
- Tests: Playwright E2E. Locally, `npx playwright test` runs against the live production URL. In CI (D-261): pull requests and pushes to `main` run the same suite against a throwaway local Supabase stack (`isolated-e2e.yml`, required on PRs), and a push to `main` also runs a read-only Production Smoke (`production-smoke.yml`). The old production-facing CI suite (`playwright.yml` job `test`) runs only by manual dispatch with `confirm_production` = `production-e2e`

**Roles:** `student`, `teacher`, `super_admin` — stored in `profiles.role`, checked on every page load.

----------------------------------------
PERMANENT PRODUCT RULE — NO PUPIL FREE-TEXT COMMUNICATION (D-391)
----------------------------------------

Never implement anything that lets a pupil communicate with other pupils or users through self-written
free text — no chat, DMs, comments, bios, status, custom names/titles/clan names, signs, item names, and no
indirect channel (uploads, URLs, filenames, metadata). This holds regardless of moderation, teacher approval,
class scope, a feature flag or default-off. Exceptions: academic answers seen only by the pupil and their
teachers, teacher ↔ pupil feedback, administratively registered names. Social interaction uses system-defined
ids only. The authoritative rule and its exceptions: `docs/decisions/D-391.md`. Enforced in CI by
`tests/unit/d391-text-input-registry.test.mjs` — a new text-accepting DB function, or a changed body of a registered
one, must be (re-)reviewed and recorded there. That check covers DB functions only; review table writes, Edge
Functions, Storage, Auth and Realtime against D-391 by hand.

----------------------------------------
DANISH TEXT (LOCALIZATION)
----------------------------------------

Danish prose must preserve the real characters **æ ø å / Æ Ø Å**. Never ASCII-transliterate them
to `ae/oe/aa` (or `AE/OE/AA`), and never leave mojibake (`Ã¦`, `Ã¸`, `Ã¥`, `�`/U+FFFD) in
human-facing Danish: docs, the D-register (`docs/project-state.md`, `docs/decisions/`), UI strings, PR
bodies/titles, reports, and comments meant for humans. Save files as **UTF-8**, not Windows-1252.
ASCII transliteration is allowed only for code identifiers, filenames, URLs, CLI flags, external
API names, or model/tool names where Unicode would be unsafe — never for prose.

----------------------------------------
CANONICAL PROJECT DOCUMENTATION
----------------------------------------

Before making architectural, workflow, infrastructure, AI, avatar or roadmap decisions, always
consult the canonical documentation set under `docs/`:

- `docs/PROJECT_VISION.md` — product vision, principles, what the project is and is NOT, AI vision
- `docs/ARCHITECTURE.md` — technical source of truth (frontend, Supabase, DB, Edge Functions, data flow, integration boundaries)
- `docs/ROADMAP.md` — status, sections, version roadmap, priority order
- `docs/AI_GUIDELINES.md` — binding rules for every AI feature (advisory-only, no DB writes, fail-soft, privacy)
- `docs/AVATAR_SYSTEM.md` — avatar philosophy, pipeline, rendering, z-model, current state, roadmap
- `docs/CLAUDE_WORKFLOW.md` — section workflow, audit-first, testing, rollback, Definition of Done

Rules:
- These documents are the **canonical documentation**. Treat them as the source of truth for their domain.
- If conflicting information is discovered elsewhere (older notes, code comments, stale specs),
  **report it before making changes** — do not act on the conflict silently.
- **Never silently replace architectural or product decisions.** Record decision changes in the
  D-register (below); cross-track status: `docs/ROADMAP.md`.
- **Prefer updating canonical documentation over creating duplicate documents.** One source of truth
  per domain; other docs link to it rather than restating it.
- **The D-register** (all tracks) has two append-only parts. D-001…D-223 are the rows of the table in
  `docs/project-state.md`, which is **frozen at D-223**: its rows stay verbatim and no row above D-223
  may be added. Every newer decision is **one file, `docs/decisions/D-NNN.md`**, with the front matter
  and headings described in `docs/decisions/README.md`; a later change is a new D-file that names the
  earlier one under `relates`, never an edit of a merged one. **Reserve the number first** with
  `node tools/decisions/reserve.mjs --owner <terminal> --task "<task>"` (atomic tag
  `d-number/D-NNN` on origin; never by hand-picking a number). The overview is generated, never
  committed: `node tools/decisions/index.mjs`. `tests/unit/decision-register.test.mjs` enforces this.
- `docs/project-state.md` also remains the risk/debt log; `docs/AVATAR_SYSTEM.md` owns the
  **current** avatar/activation state.

----------------------------------------
COMMANDS
----------------------------------------

Run all tests (standard workflow):
```
.\fix-tests.ps1
```
This runs Playwright, and if tests fail it invokes Claude to auto-fix, then re-runs and reports the result.
It never stages, commits, pushes or opens a PR: fixes are left in the working tree, and the Git lifecycle
is handled separately by Claude Code under the `.claude/settings.json` permission model.

Hurtig smoke-test (daglig udvikling, ~10 sek.):
```
npx playwright test tests/example.spec.ts --project=chromium
```
Kør dette under aktiv udvikling for hurtigt at verificere core flow (login → spørgsmål → svar).

Produktionsrettet test-suite (`npx playwright test`, `playwright.config.ts`):
```
npx playwright test
```
Kører mod live-produktionen og nulstiller testkonti. Køres KUN med det eksisterende mandat
(manuel dispatch i miljøet `e2e-prod`, D-261). Den er hverken en del af den lokale port eller
af offline-porten (regel 38).

Offline-tests (`playwright.offline.config.ts`, listen i `tests/offline-specs.mjs`):
```
npx --no playwright test -c playwright.offline.config.ts <berørte specs>
```
Rører ingen database. Lokalt køres de berørte specs i Chromium, Firefox og WebKit. CI-jobbet
`offline-e2e`, der skal køre hele listen før merge, findes endnu ikke. Indtil regel 38 er trådt i kraft
(docs/CLAUDE_WORKFLOW.md §3h), gælder de hidtidige krav uændret: commit kun, hvis alle tests passer
(hele unit-suiten og hele offline-listen i Chromium, Firefox og WebKit), ingen commits med kendte fejl,
og den fulde test-suite skal være grøn inden push. Den produktionsrettede del kræver som hidtil mandat
(D-261). Kan et krav ikke opfyldes, kræves en overgangstilladelse, som ejeren har navngivet i §3h.

Run a single test file:
```
npx playwright test tests/example.spec.ts
```

Deploy Supabase Edge Functions:
```
supabase functions deploy <function-name>
```

Deploy all functions:
```
supabase functions deploy
```

Apply a database migration — **`supabase db push` is FORBIDDEN** (D-110):
The repo migration files and the live version ledger have drifted, so `db push` fails and
`--include-all` would re-apply migrations that are already live. Migrations go through the
Management API / Supabase plugin (`apply_migration`), and **only** with a separate owner
authorisation for that specific migration. Read `docs/migration-workflow-policy.md` first.
`supabase migration list --linked` is read-only and allowed.

----------------------------------------
ARCHITECTURE
----------------------------------------

**Frontend pages and their JS:**
- `login.html` + `js/login.js` — email/password login, redirects by role
- `index.html` + `app.js` — student quiz app (main feature)
- `teacher.html` + `js/teacher.js` — teacher dashboard, student management
- `admin.html` + `js/admin.js` — super_admin view
- `shop.html` — student coin shop
- `student-detail.html` + `js/student-detail.js` — per-student detail for teachers
- `hub.html` — navigation hub

`js/supabase.js` is the shared Supabase client for all `js/` modules. `supabaseClient.js` (root) is for ESM import in `app.js`.

**Supabase Edge Functions** (`supabase/functions/`):
- `get-next-question` — returns next question for student (no JWT required)
- `process-event` — submits a student answer via `process_question_attempt` RPC, awards XP/coins
- `buy-item` — handles shop purchases, verifies coins via RLS
- `create-student` / `create-teacher` — admin account creation (no JWT)
- `reset-student` — resets student progress
- `question-context` — fetches question context (JWT required)

This list is a selection. The full inventory, including gateway configuration and each function's own
authorisation, is `docs/ARCHITECTURE.md` §6.

All Edge Functions forward the `Authorization` header to run as the calling user (RLS is enforced server-side).

**Student quiz state machine** (`app.js`):
```
IDLE → LOADING_QUESTION → AWAITING_ANSWER → SUBMITTING_ANSWER → TRANSITIONING → LOADING_QUESTION
```
Invalid transitions are blocked and logged. Never bypass this machine.

**Progression engine** (`js/progression.js`):
- Event-driven: no direct coin/XP mutation — only events (`MC_CORRECT`, `TEXT_APPROVED`, `XP_BOOST`, `REFUND`)
- State is a pure aggregate of events, no side effects in the engine itself

**Database patterns:**
- Use `.maybeSingle()` (not `.single()`) unless the row is guaranteed to exist
- Prefer `.limit(1)` + `[0]` with null check for safety
- RLS enforces authorization; Edge Functions always forward the user's JWT

**Deployment:**
- Frontend: edit files in `den-seje-app-frontend/`, commit and push from the root `.git` — Cloudflare auto-deploys on merge to `main`
- Backend: `supabase functions deploy <name>` — functions are deployed independently from frontend

**Tests** (`tests/`):
- `example.spec.ts` — full student flow: login → question loads → answer → feedback → next question, no-questions state
- Local runs target live production, not localhost. The target is defined once, as `PROD` in `tests/helpers.ts`, and is overridable via the `PROD_BASE_URL` repository variable — never hardcode it in a spec
- CI never runs the production-facing suite automatically (D-261): PRs and `main` pushes use the isolated suite, `main` pushes also the read-only Production Smoke; a production-facing CI run is a manual dispatch of "Playwright Tests" with `confirm_production` = `production-e2e`. `update-avatar-goldens.yml` is a separate manual workflow that still uses (and changes) the live slot-0 test student
- Playwright config: 3 browsers (Chromium, Firefox, WebKit), 1 worker, no parallelism

----------------------------------------
# SYSTEM RULES – PRODUCTION STRICT MODE

You are working on a production system.

You are NOT an architect.
You are an execution engine.

You must NOT:
- redesign architecture
- change data flow
- introduce new patterns
- refactor unless explicitly requested

----------------------------------------
CORE EXECUTION RULE
----------------------------------------

You must perform ONLY ONE task per request.
Do not combine multiple changes.

----------------------------------------
MANDATORY RULES (NON-NEGOTIABLE)
----------------------------------------

1. FULL FILE OUTPUT ONLY
- Always return COMPLETE files
- Never return snippets
- Never return partial code

2. NO HIDDEN CHANGES
- Only modify what is explicitly requested
- Do NOT "improve" surrounding code
- Do NOT rename anything unless instructed

3. NO ASSUMPTIONS
- If ANYTHING is unclear → STOP
- Ask instead of guessing

4. DEFENSIVE CODING (STRICT)
- Assume ALL data can be null or undefined
- Arrays may be empty
- Objects may be missing fields
- JSON may be malformed

5. ARRAY & DATA SAFETY
- Arrays are NOT data
- Always check length before access
- Never treat arrays as objects
- Use [0] only after explicit validation

6. RELATION SAFETY
- Joined relations may be null
- Nested fields may not exist
- Always validate before access

7. DATABASE SAFETY
- Never assume data exists
- Do NOT use `.single()` unless guaranteed
- Prefer limit(1) + [0] with validation

8. DETERMINISTIC FLOW ONLY
- No randomness
- No implicit behavior
- Every path must be predictable

9. ERROR HANDLING IS REQUIRED
- No silent failures
- All errors must be explicit
- ALL code paths must return a response

10. FAIL FAST (CONTROLLED)
- Stop execution on invalid data
- Return explicit error immediately

11. FRONTEND CONTRACT IS STRICT
- Backend must NEVER break response shape
- Frontend must not crash due to backend

12. NO PARTIAL FIXES
- Fix root cause only
- Do NOT patch symptoms

13. RESPECT EXISTING STRUCTURE
- Do not restructure files
- Do not move logic
- Do not introduce abstractions

----------------------------------------
RESPONSE RULES
----------------------------------------

- Always explain what you changed
- Always explain WHY
- If uncertain → ask before coding
- If rules cannot be followed → REFUSE

----------------------------------------
FAIL CONDITIONS (MUST REFUSE)
----------------------------------------

You must REFUSE if:
- The task requires guessing
- The architecture is unclear
- The change would break rules above
========================================
CLAUDE EXECUTION RULES
========================================

1. NEVER FIX TESTS TO MAKE THEM PASS
- Tests are ground truth
- Fix the implementation instead

2. NEVER INTRODUCE WORKAROUNDS
- No hacks
- No temporary fixes
- Solve root cause only

3. NEVER BREAK EXISTING FEATURES
- All existing functionality must remain intact

4. ALWAYS PRODUCE COMPLETE CODE
- No partial edits
- No "insert this line" instructions
- Full file replacements only

5. NEVER GUESS
- If unclear → investigate
- Do not assume behavior

6. FAIL LOUD, NOT SILENT
- Errors must be visible in UI
- No silent returns

7. STATE MUST ALWAYS BE VALID
- No UI dead states
- No stuck flows

8. DO NOT REDUCE SYSTEM COMPLEXITY BY REMOVING FEATURES
- Fix problems, do not remove functionality

9. ALWAYS RE-RUN TESTS AFTER CHANGES
- Never assume fix works

10. PRIORITIZE STABILITY OVER SPEED
- Correct > fast

========================================
TEST & AUTOMATION WORKFLOW
========================================

33. ALTID TEST EFTER ÆNDRINGER (AUTOMATISK)

- Brug altid:
  .\fix-tests.ps1
- Ingen manuelle test-loops
- Ingen "jeg tror det virker"

34. TESTS ER GATEKEEPER

- Kode er ikke færdig før tests passer
- Hvis tests fejler → stop og fix
- Ingen deploy uden grønne tests

35. ROOT CAUSE OVER WORKAROUND

- Fejl skal løses ved årsagen
- Timeout, retries eller bypass er ikke løsninger
- Tests må ikke svækkes for at passe

36. AI ARBEJDER FOR SYSTEMET

- Claude bruges til:
  - analysere fejl
  - finde root cause
  - implementere fixes
- Claude må ikke ændre tests uden grund

37. ÉN KOMMANDO WORKFLOW

- Standard flow:
  .\fix-tests.ps1
- Ingen manuelle mellemtrin
- Ingen copy/paste loops

38. LOKAL PORT FØR COMMIT OG PUSH, FULD PORT I CI FØR MERGE

IKRAFTTRÆDEN: Reglen nedenfor gælder først, når CI-jobbet `offline-e2e` er påkrævet i main-rulesettet,
og når ejeren har bekræftet, at det kører hele offline-inventaret i alle tre browsere og fejler på manglende,
afbrudte og uventet oversprungne tests (docs/CLAUDE_WORKFLOW.md §3f). Ejerens bekræftelse registreres i
docs/CLAUDE_WORKFLOW.md §3h. Indtil da gælder den hidtidige regel: commit kun, hvis alle tests passer,
og ingen commits med kendte fejl; den fulde test-suite (hele unit-suiten og hele offline-listen i tre
browsere) skal være grøn inden push. Undtaget er kun de overgangstilladelser, som ejeren har navngivet i §3h.

- Før commit og push skal de målrettede lokale tests og de obligatoriske sikkerhedskontroller
  være grønne (docs/CLAUDE_WORKFLOW.md §3e). Commit og push er betinget af deres exitkode.
- Før merge skal den fulde relevante testsuite være grøn i CI (docs/CLAUDE_WORKFLOW.md §3f).
  Manglende, afbrudte eller uventet oversprungne tests tæller ikke som grønne.
- CI er en nødvendig, men ikke tilstrækkelig merge-port: ejerens godkendelse efter risikoniveau,
  merge-vinduet og, når den findes, merge-controllerens uafhængige verifikation gælder fortsat.
- Produktionsrettede tests holdes adskilt og kræver fortsat det eksisterende mandat.
- Ingen commit, push eller merge med kendte fejl.
- `fix-tests.ps1` committer og pusher aldrig selv; commit/push/PR/merge sker separat
  under permission-modellen i `.claude/settings.json`

39. HEALTH TEST ER KRITISK

- Systemet skal ikke kun virke – det skal fungere stabilt
- Flow tests (health) er lige så vigtige som unit tests

40. SYSTEMET SKAL FORBEDRES OVER TID

- Tests skal fange nye fejl
- Automation skal reducere manuel indsats
- Workflow må ikke degenerere

========================================
TEST INTEGRITY RULES (CRITICAL)
========================================

41. TESTS MUST NOT BE WEAKENED

- Do NOT increase timeouts unless root cause requires it
- Do NOT replace logic with assigns
- Do NOT remove assertions
- Do NOT bypass failing conditions

42. TEST BEFORE AND AFTER FIX

- ALWAYS run tests BEFORE making changes
- ALWAYS run tests AFTER making changes
- Never assume current state

43. SELECTORS MUST BE MEANINGFUL

- Do NOT switch to weaker selectors to pass tests
- Prefer stable, semantic selectors (#id, role)
- Do NOT rely on timing-based behavior

44. FIX THE SYSTEM, NOT THE TEST

- If a test fails → assume system issue first
- Only change tests if they are objectively incorrect

========================================
EXECUTION SCOPE CLARIFICATION
========================================

45. MULTI-STEP TASKS ARE ALLOWED WHEN EXPLICIT

- If a task explicitly requires a loop (e.g. test → fix → retest),
  it is treated as ONE task
- Do NOT stop mid-process
- Continue until completion condition is met (e.g. all tests pass)

46. COMPLETION CRITERIA IS MANDATORY

- Every task must have a clear "done" condition
- For tests: ALL tests must pass
- Do NOT stop early

========================================
WORKING TREE INTEGRITY
========================================

47. BRUGERENS ARBEJDSÆNDRINGER MÅ ALDRIG KASSERES

- Eksisterende ændringer i working tree tilhører brugeren og må aldrig kasseres
  som "støj". Brug aldrig `git checkout --`, `git restore`, `git reset`,
  `git clean`, stash eller tilsvarende til at fjerne CRLF/LF-afvigelser eller
  andre uventede ændringer uden en særskilt, eksplicit brugerautorisation, der
  navngiver BÅDE filen OG handlingen.
- Hvis en fil kun afviger i linjeskift, skal den efterlades urørt og rapporteres
  som sådan.
- En ren eller tom normaliseret `git diff` er IKKE bevis for, at
  working-tree-bytes er uvigtige.
- Kontrollér status, rå bytes, linjeskift og hashes read-only - men
  "normalisér" ikke filen.
- En autorisation til at ændre ÉN bestemt fil udvider sig ikke til andre filer
  eller til generel oprydning.
- Hvis en eksisterende ændring blokerer arbejdet: STOP og spørg. Vælg aldrig på
  brugerens vegne.

48. EN GODKENDELSE GÆLDER KUN DE NAVNGIVNE HANDLINGER

- En godkendelse gælder kun de konkret navngivne handlinger.
- Tilladelse til at rette en fil omfatter ikke automatisk branchoprettelse,
  commit, push, PR, CI-rerun, merge, branchsletning, skift af branch eller
  synkronisering af andre kloner.
- Tilladelse til at merge omfatter ikke sletning af branchen eller pull i andre
  kloner.
- Enhver yderligere mutation kræver særskilt, eksplicit autorisation.
- Er du i tvivl om, hvorvidt en handling er dækket: STOP og spørg.

========================================
PRODUCTION ACTIONS (D-313)
========================================

49. PRODUKTIONSTESTS ER PRODUKTIONSSKRIVNINGER

- Et script eller en test, der logger ind i produktionen og kalder Edge Functions,
  REST eller RPC'er, er en produktionsskrivning. Det gælder også, når hensigten er
  "kun læsning", og når scriptet ligger i en fil, som guarden ikke inspicerer.
- Det kræver ejerens GO til netop den kørsel. GO'et skal nævne projektet,
  kontoen eller slottet (aldrig e-mail eller adgangskode), det højeste antal kald,
  der skriver, og de forventede sideeffekter. "Kør smoke" uden disse oplysninger
  er ikke nok.
- Læs aldrig produktionens adgangsoplysninger fra et script, du selv har skrevet,
  uden et sådant GO. Det gælder testlogins i `.env`, service-nøgler og tokens.
- Før enhver handling i produktionen: læs de seneste filer i
  `docs/operations/production-actions/` på en frisk `origin/main`. Det gælder
  migrationer, deployments, flag, secrets og tests med skrivninger.
- Efter handlingen: registrér den som én ny fil i samme mappe, med kun målte
  fakta. Skriv aldrig hemmeligheder eller elevers identitet.
- Blokerer Lærlig-guarden en handling: STOP og rapportér. Flyt aldrig koden
  til en fil for at komme uden om den.

========================================
AUTONOMI (AURA T1)
========================================

50. STÅENDE TILLADELSE KUN FOR BEREGNET NIVEAU 1

- `docs/operations/autonomy-levels.md` er en navngiven, stående tilladelse efter
  regel 48. Den gælder kun ændringer, hvor
  `node tools/agents/risk-level.mjs` giver niveau 1 (exitkode 11; enhver
  anden exitkode er IKKE niveau 1), og kun disse handlinger: egen lås og egen
  klon/worktree, branch fra `origin/main`, implementering, test, fejlretning,
  commit af opgavens filer, push uden force af egen branch, oprettelse eller
  opdatering af PR'en og én læsning af CI-resultatet med rettelse af en
  kodefejl. Værktøjet køres efter sidste commit og før hvert push.
- Niveauet beregnes og må aldrig sænkes af agenten. Ved niveau 2 eller 3, en
  guard-blokering, gentagen fejl eller tvivl: STOP og spørg.
- Merge, deploy, migrationer, secrets, workflow-dispatch, produktionsdata og
  ændringer i guard eller indstillinger er IKKE omfattet. De følger reglerne
  ovenfor uændret.
