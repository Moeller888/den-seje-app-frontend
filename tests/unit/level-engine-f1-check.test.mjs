// The prepared F1 production check (tools/question-mix-sim/f1-production-check.sql, version 2), verified on
// SYNTHETIC data in PGlite. It is never run against production here. The test covers:
//   - the statements are pure SELECTs (no write, no DDL), and only K4 calls an app function;
//   - the READ ONLY + statement_timeout frame is enforced, and probe K0a shows it;
//   - schema preflight K0b reports missing columns, and a query on a missing column fails instead of
//     returning partial data;
//   - no pupil identifier is returned, groups below 5 pupils are omitted, and counts are rounded to 5;
//   - K3 does not double count (repeats reuse the instance; one fold-log row per instance);
//   - K4 applies production's servability and domain scope;
//   - a synthetic exhausted, collapsed group is detected.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PROD_BASE_SQL, LEVEL_ENGINE_MIGRATIONS } from "./helpers/prod-base-schema.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SQL = readFileSync(join(ROOT, "tools/question-mix-sim/f1-production-check.sql"), "utf8");
const STATEMENTS = SQL.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").split(";").map((s) => s.trim()).filter(Boolean);
const [K0A, K0B, K1, K2, K3, K4] = STATEMENTS;
const mig = (f) => readFileSync(join(ROOT, "supabase", "migrations", f), "utf8");
const LIVE_RPCS = mig("20261016160000_answer_keys_server_side_rpcs.sql");
const liveFunction = (name) => LIVE_RPCS.match(new RegExp(String.raw`CREATE FUNCTION public\.${name}\([\s\S]*?\n\$\$;\n\nREVOKE[^\n]*\nGRANT[^\n]*`))[0];
const uuid = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let db;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
// 7 exhausted pupils: history level 50 after 200 answers. Every servable vikings question within ±1 cell has
// been served, and 10 folded answers each on questions ≥ 5,000 (distance > 3 cells). Also present:
//   - 2 pupils at level 5,000 (a group below 5, must be omitted);
//   - one unserved but NON-servable question near level 50;
//   - one unserved question in a domain the pupils are not assigned (middle_ages).
// The pupils are assigned only vikings (active_domains).
const EXHAUSTED = Array.from({ length: 7 }, (_, i) => uuid("66666666", i));
const SMALL = Array.from({ length: 2 }, (_, i) => uuid("77777777", i));
const NEAR = Array.from({ length: 30 }, (_, i) => ({ id: uuid("88888888", i), level: 10 + i * 10 }));
const FAR = Array.from({ length: 30 }, (_, i) => ({ id: uuid("99999999", i), level: 5000 + i * 100 }));
const NOT_SERVABLE = { id: uuid("aaaaaaaa", 0), level: 60, answerType: "Short" };
const OTHER_DOMAIN = { id: uuid("aaaaaaaa", 1), level: 70, domain: "middle_ages" };

async function insertQuestion(x) {
  await q(`INSERT INTO public.questions (id, type, content, difficulty, is_active, question_type, learning_objective, answer_format, answer_type, metadata, difficulty_level)
    VALUES ($1, 'mc_single', $3::jsonb, 1, true, 'auto', $4, 'mc', $5, '{}', $2)`,
  [x.id, x.level, JSON.stringify({ question: `Q ${x.id}?`, options: ["a", "b"], correct: "a" }), x.domain ?? "vikings", x.answerType ?? "short"]);
}

before(async () => {
  db = new PGlite();
  await db.exec(PROD_BASE_SQL);
  const pupils = [...EXHAUSTED, ...SMALL];
  await db.exec(`INSERT INTO auth.users VALUES ${pupils.map((p) => `('${p}')`).join(", ")};`);
  await db.exec(`INSERT INTO public.profiles (id, role, selected_grade, active_domains) VALUES ${pupils.map((p) => `('${p}', 'student', 5, ARRAY['vikings'])`).join(", ")};`);
  await db.exec(liveFunction("get_unserved_questions_for_student"));
  await db.exec(liveFunction("request_repeat_question_for_student"));
  for (const f of LEVEL_ENGINE_MIGRATIONS) await db.exec(mig(f));
  for (const x of [...NEAR, ...FAR, NOT_SERVABLE, OTHER_DOMAIN]) await insertQuestion(x);
  let minute = 0;
  for (const p of EXHAUSTED) {
    await q("INSERT INTO public.student_subject_level (student_id, subject, level, answered) VALUES ($1, 'historie', 50, 200)", [p]);
    for (const x of NEAR) await q("INSERT INTO public.question_instances (student_id, question_id, answered, was_correct, answered_at) VALUES ($1, $2, true, true, now())", [p, x.id]);
    for (const x of FAR.slice(0, 10)) {
      const [{ id }] = await q("INSERT INTO public.question_instances (student_id, question_id, answered, was_correct, answered_at) VALUES ($1, $2, true, false, now()) RETURNING id", [p, x.id]);
      await q(`INSERT INTO public.student_level_fold_log (question_instance_id, student_id, subject, was_correct, level_before, level_after, folded_at)
        VALUES ($1, $2, 'historie', false, 50, 1, now() + ($3 || ' minutes')::interval)`, [id, p, String(minute++)]);
    }
  }
  for (const p of SMALL) await q("INSERT INTO public.student_subject_level (student_id, subject, level, answered) VALUES ($1, 'historie', 5000, 20)", [p]);
});
after(async () => { await db?.close(); });

// The binding execution frame from the SQL file's header.
async function framed(sql) {
  await db.exec("BEGIN READ ONLY");
  try {
    await db.exec("SET LOCAL statement_timeout = '5s'");
    await db.exec("SET LOCAL lock_timeout = '1s'");
    return (await db.query(sql)).rows;
  } finally { await db.exec("ROLLBACK"); }
}

test("six pure SELECT statements; no write, no DDL; only K4 calls an app function (question_is_servable)", () => {
  assert.equal(STATEMENTS.length, 6);
  for (const s of STATEMENTS) {
    assert.match(s, /^(SELECT|WITH)\b/);
    assert.doesNotMatch(s, /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE|COPY|CALL|DO)\b/i);
  }
  for (const s of [K0A, K0B, K1, K2, K3]) assert.doesNotMatch(s, /public\.\w+\s*\(/);
  assert.deepEqual([...K4.matchAll(/public\.(\w+)\s*\(/g)].map((m) => m[1]), ["question_is_servable"]);
});

test("the frame is enforced: K0a shows read_only on and 5s, and a write inside the frame is refused", async () => {
  const [probe] = await framed(K0A);
  assert.deepEqual([probe.read_only, probe.statement_timeout], ["on", "5s"]);
  await assert.rejects(framed("INSERT INTO public.student_subject_level (student_id, subject, level) VALUES (gen_random_uuid(), 'historie', 1)"), /read-only/);
});

test("schema preflight K0b: no rows on the full schema; a missing column is reported, and the query on it fails", async () => {
  assert.deepEqual(await framed(K0B), []);
  await db.exec("BEGIN");
  try {
    await db.exec("ALTER TABLE public.student_level_fold_log RENAME COLUMN level_before TO level_before_x");
    const missing = (await db.query(K0B)).rows;
    assert.deepEqual(missing, [{ table_name: "student_level_fold_log", column_name: "level_before" }]);
    await assert.rejects(db.query(K3), /level_before/);
  } finally { await db.exec("ROLLBACK"); }
});

test("no pupil identifier; groups below 5 are omitted (not just blanked); every count is a multiple of 5", async () => {
  for (const s of STATEMENTS) {
    for (const r of await framed(s)) {
      for (const [k, v] of Object.entries(r)) {
        assert.doesNotMatch(k, /student|email|name|answer_text|user_answer/i, `column ${k}`);
        assert.doesNotMatch(String(v), UUID_RE, `value in ${k}`);
        if (k.endsWith("_afrundet")) assert.equal(Number(v) % 5, 0, `${k} = ${v}`);
        if (k.endsWith("_afrundet")) assert.ok(Number(v) >= 5, `${k} = ${v}`);
      }
    }
  }
  const k2 = await framed(K2);
  assert.equal(k2.find((r) => r.niveau === "e 3001-6000"), undefined, "the 2-pupil group is absent");
  assert.equal(Number(k2.find((r) => r.svar === "150-299" && r.niveau === "a ≤143").elever_afrundet), 5, "7 pupils rounded to 5");
});

test("K3 counts each folded answer once — a repeat of the same instance adds nothing", async () => {
  const before = (await framed(K3)).find((r) => r.afstand_celler === "e > 3");
  assert.deepEqual([Number(before.svar_afrundet), Number(before.elever_afrundet), Number(before.andel_rigtige)], [70, 5, 0]);
  // A repeat reuses the instance (repeat_count + 1); the fold log keeps one row per instance.
  await q(`UPDATE public.question_instances SET repeat_count = repeat_count + 1, answered = true, was_correct = true
    WHERE id = (SELECT question_instance_id FROM public.student_level_fold_log ORDER BY folded_at LIMIT 1)`);
  const afterRepeat = (await framed(K3)).find((r) => r.afstand_celler === "e > 3");
  assert.equal(Number(afterRepeat.svar_afrundet), 70);
  const [{ n }] = await q("SELECT count(*)::int AS n FROM public.student_level_fold_log");
  assert.equal(n, 70);
});

test("K4 uses production's servability and domain scope, and detects the exhausted, collapsed group", async () => {
  const k4 = await framed(K4);
  // Near level 50 there is one unserved NON-servable question and one in an unassigned domain: neither counts.
  const ex = k4.find((r) => r.niveau === "lavt (≤ 286)");
  assert.deepEqual([ex.ubrugte_naer_niveau, Number(ex.elever_afrundet)], ["a 0", 5]);
  // Control: the same pupils WITHOUT an assignment see all history domains, so the middle_ages question counts (1–4).
  await db.exec("BEGIN");
  try {
    await db.exec("UPDATE public.profiles SET active_domains = NULL");
    const open = (await db.query(K4)).rows.find((r) => r.niveau === "lavt (≤ 286)");
    assert.equal(open.ubrugte_naer_niveau, "b 1-4");
  } finally { await db.exec("ROLLBACK"); }
});
