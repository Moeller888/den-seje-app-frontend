// The prepared F1 production check (tools/question-mix-sim/f1-production-check.sql), verified on SYNTHETIC
// data in PGlite: it runs read-only, calls no app function, returns no pupil identifiers, suppresses groups
// below 5 pupils, and detects a synthetic exhausted, collapsed group. It is never run against production here.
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
const mig = (f) => readFileSync(join(ROOT, "supabase", "migrations", f), "utf8");
const LIVE_RPCS = mig("20261016160000_answer_keys_server_side_rpcs.sql");
const liveFunction = (name) => LIVE_RPCS.match(new RegExp(String.raw`CREATE FUNCTION public\.${name}\([\s\S]*?\n\$\$;\n\nREVOKE[^\n]*\nGRANT[^\n]*`))[0];
const uuid = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let db;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
// Exhausted pupils: level 50 after 200 answers, every question within ±1 cell already served, folded answers
// on questions ≥ 5,000 (distance > 3 cells). A group of 2 pupils at level 5,000 must be suppressed.
const EXHAUSTED = Array.from({ length: 6 }, (_, i) => uuid("66666666", i));
const SMALL = Array.from({ length: 2 }, (_, i) => uuid("77777777", i));
const NEAR = Array.from({ length: 30 }, (_, i) => ({ id: uuid("88888888", i), level: 10 + i * 10 }));
const FAR = Array.from({ length: 30 }, (_, i) => ({ id: uuid("99999999", i), level: 5000 + i * 100 }));

before(async () => {
  db = new PGlite();
  await db.exec(PROD_BASE_SQL);
  const pupils = [...EXHAUSTED, ...SMALL];
  await db.exec(`INSERT INTO auth.users VALUES ${pupils.map((p) => `('${p}')`).join(", ")};`);
  await db.exec(`INSERT INTO public.profiles (id, role, selected_grade) VALUES ${pupils.map((p) => `('${p}', 'student', 5)`).join(", ")};`);
  await db.exec(liveFunction("get_unserved_questions_for_student"));
  await db.exec(liveFunction("request_repeat_question_for_student"));
  for (const f of LEVEL_ENGINE_MIGRATIONS) await db.exec(mig(f));
  for (const x of [...NEAR, ...FAR]) {
    await q(`INSERT INTO public.questions (id, type, content, difficulty, is_active, question_type, learning_objective, answer_format, answer_type, metadata, difficulty_level)
      VALUES ($1, 'mc_single', $3::jsonb, 1, true, 'auto', 'vikings', 'mc', 'short', '{}', $2)`,
    [x.id, x.level, JSON.stringify({ question: `Q ${x.id}?`, options: ["a", "b"], correct: "a" })]);
  }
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

async function readOnly(sql) {
  await db.exec("BEGIN READ ONLY");
  try { await db.exec("SET LOCAL statement_timeout = '5s'"); return (await db.query(sql)).rows; } finally { await db.exec("ROLLBACK"); }
}

test("the check is four plain SELECTs: no write, no DDL, no app-function call", () => {
  assert.equal(STATEMENTS.length, 4);
  for (const s of STATEMENTS) {
    assert.match(s, /^(SELECT|WITH)\b/);
    assert.doesNotMatch(s, /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|TRUNCATE|COPY)\b/i);
    assert.doesNotMatch(s, /public\.\w+\s*\(/, "no app functions (LÆRLIG-GUARD blocks them in execute_sql)");
  }
});

test("every statement runs inside a READ ONLY transaction and returns no pupil identifier", async () => {
  for (const s of STATEMENTS) {
    const rows = await readOnly(s);
    for (const r of rows) {
      for (const [k, v] of Object.entries(r)) {
        assert.doesNotMatch(k, /student|email|name|answer_text|user_answer/i, `column ${k}`);
        assert.doesNotMatch(String(v), UUID_RE, `value in ${k}`);
      }
    }
  }
  await assert.rejects(readOnly("INSERT INTO public.student_subject_level (student_id, subject, level) VALUES (gen_random_uuid(), 'historie', 1)"), /read-only/);
});

test("small groups are suppressed and the synthetic collapsed, exhausted group is reported", async () => {
  const out = [];
  for (const s of STATEMENTS) out.push(await readOnly(s));
  const [, k2, k3, k4] = out;
  // K2: the 6 exhausted pupils are visible; the 2-pupil group at level 5,000 is suppressed.
  assert.equal(Number(k2.find((r) => r.svar === "150-299" && r.niveau === "a ≤143").elever), 6);
  assert.equal(k2.find((r) => r.svar === "0-49" && r.niveau === "e 3001-6000").elever, null);
  // K3: 60 folded answers more than 3 cells above the pupil, all wrong.
  const far = k3.find((r) => r.afstand_celler === "e > 3");
  assert.deepEqual([Number(far.svar), Number(far.elever), Number(far.andel_rigtige)], [60, 6, 0]);
  // K4: no unused question within ±1 cell, at a low level.
  const ex = k4.find((r) => r.ubrugte_naer_niveau === "a 0" && r.niveau === "lavt (≤ 286)");
  assert.equal(Number(ex.elever), 6);
});
