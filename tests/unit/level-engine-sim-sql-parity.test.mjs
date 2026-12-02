// F1 against the REAL level-engine SQL: the simulator's emulation is checked answer for answer against
// advance_student_level + get_level_questions_for_student + request_repeat_level_question_for_student run in
// PGlite (migrations #351, A, B — the production selection; 20261031194600 only refreshes the MC key on a
// repeat, 20261120150000's course filter is not applied in production and this bank has no course items),
// ordered by the Edge Function's own loadLevelPlan (level-flow.ts) exactly as get-next-question calls it.
//
// The bank reproduces F1: few questions below the pupil's ability, many above. The pupil is the
// deterministic control (right iff question level ≤ θ). Nothing here touches production.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PROD_BASE_SQL, LEVEL_ENGINE_MIGRATIONS } from "./helpers/prod-base-schema.mjs";
import { loadLevelPlan } from "../../supabase/functions/get-next-question/level-flow.ts";
import * as Sim from "../../tools/question-mix-sim/level-engine-sim.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mig = (f) => readFileSync(join(ROOT, "supabase", "migrations", f), "utf8");
const LIVE_RPCS = mig("20261016160000_answer_keys_server_side_rpcs.sql");
const liveFunction = (name) => {
  const m = LIVE_RPCS.match(new RegExp(String.raw`CREATE FUNCTION public\.${name}\([\s\S]*?\n\$\$;\n\nREVOKE[^\n]*\nGRANT[^\n]*`));
  if (!m) throw new Error(`${name} not found`);
  return m[0];
};

const PUPIL = "44444444-0000-4000-8000-000000000001";
const GRADE = 5;                 // seed 3000
const THETA = 2700;              // the control pupil's ability
const DOMAINS = ["vikings"];
const STEPS = 90;                // 70 new questions, then repeats
// 10 questions below θ (1,800–2,600) and 60 above (3,000–8,900): the "thin bottom" of the real bank shape.
const LEVELS = [...Array.from({ length: 10 }, (_, i) => 1800 + i * 90), ...Array.from({ length: 60 }, (_, i) => 3000 + i * 100)];
const ROWS = LEVELS.map((level, i) => Sim.makeRow(i, { level, domain: "vikings", meta: {} }));

let db;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const client = {
  async rpc(fn, args) {
    const keys = Object.keys(args);
    const cast = (k, v) => (Array.isArray(v) ? "::text[]" : k === "p_grade" ? "::smallint" : ["p_level", "p_limit"].includes(k) ? "::integer" : k.endsWith("_id") ? "::uuid" : "::text");
    try {
      return { data: (await db.query(`SELECT * FROM public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${cast(k, args[k])}`).join(", ")})`, keys.map((k) => args[k]))).rows, error: null };
    } catch (error) { return { data: null, error }; }
  },
  from() { throw new Error("mixEngine off makes no history read"); },
};

before(async () => {
  db = new PGlite();
  await db.exec(PROD_BASE_SQL);
  await db.exec(`INSERT INTO auth.users VALUES ('${PUPIL}');`);
  await db.exec(`INSERT INTO public.profiles (id, role, selected_grade) VALUES ('${PUPIL}', 'student', ${GRADE});`);
  await db.exec(liveFunction("get_unserved_questions_for_student"));
  await db.exec(liveFunction("request_repeat_question_for_student"));
  for (const f of LEVEL_ENGINE_MIGRATIONS) await db.exec(mig(f));
  for (const r of ROWS) {
    await q(`INSERT INTO public.questions (id, type, content, difficulty, is_active, question_type, learning_objective,
        answer_format, answer_type, metadata, difficulty_level)
      VALUES ($1, 'mc_single', $2::jsonb, 1, true, 'auto', $3, 'mc', 'short', '{}', $4)`,
    [r.id, JSON.stringify({ question: `Q ${r.difficulty_level}?`, options: ["a", "b", "c", "d"], correct: "a" }), r.learning_objective, r.difficulty_level]);
  }
});
after(async () => { await db?.close(); });

// get-next-question's loop for one pupil: fold + candidates + loadLevelPlan's order; first candidate is served,
// otherwise the repeat RPC; the answer is written as process_question_attempt writes it.
async function runSql() {
  const st = { phase: "challenge", cc: 0, ci: 0 };
  const out = [];
  for (let t = 0; t < STEPS; t++) {
    if (t % Sim.SESSION === 0) { st.phase = "challenge"; st.cc = 0; st.ci = 0; }
    const plan = await loadLevelPlan(client, { studentId: PUPIL, subject: "historie", grade: GRADE, domains: DOMAINS,
      wavePhase: st.phase, lastMisconceptionType: null, mixEngine: "off" });
    const at = new Date(Date.UTC(2026, 11, 2, 8, 0, t)).toISOString();
    let qid, repeat = false, instanceId;
    if (plan.ordered.length > 0) {
      qid = plan.ordered[0].id;
      instanceId = (await q("INSERT INTO public.question_instances (student_id, question_id) VALUES ($1, $2) RETURNING id", [PUPIL, qid]))[0].id;
    } else {
      const r = await q("SELECT public.request_repeat_level_question_for_student($1::uuid, $2::text[]) AS id", [PUPIL, DOMAINS]);
      instanceId = r[0].id;
      assert.ok(instanceId, `step ${t}: the repeat RPC returned nothing`);
      qid = (await q("SELECT question_id FROM public.question_instances WHERE id = $1", [instanceId]))[0].question_id;
      repeat = true;
    }
    const d = ROWS.find((r) => r.id === qid).difficulty_level;
    const correct = d <= THETA;
    await q(`UPDATE public.question_instances SET answered = true, was_correct = $2, user_answer = 'x', answered_at = $3::timestamptz
      WHERE id = $1`, [instanceId, correct, at]);
    out.push({ t, level: plan.level.level, id: qid, d, correct, repeat, candidates: plan.ordered.length });
    Sim.nextPhase(st, correct);
  }
  return out;
}

let SQL;
test("the real SQL + loadLevelPlan and the simulator serve the same question and reach the same level at every step", async () => {
  SQL = await runSql();
  const rec = Sim.runPupil({ bankSorted: Sim.sortedByLevel(ROWS), profileKey: "K", idx: 0, seedSet: "parity",
    model: { ...Sim.MODELS.M1, target75: 0 }, length: STEPS, grade: GRADE, trace: true, pupilId: PUPIL, theta: THETA });
  assert.equal(rec.trace.length, STEPS);
  for (let t = 0; t < STEPS; t++) {
    const a = SQL[t], b = rec.trace[t];
    assert.deepEqual([b.level, b.id, b.d, b.correct, b.repeat], [a.level, a.id, a.d, a.correct, a.repeat], `step ${t}`);
  }
  assert.equal(SQL.filter((x) => !x.repeat).length, 70);
});

test("F1 in the real SQL: the level collapses while suitable, already answered questions exist — repeats only start after total exhaustion", () => {
  assert.ok(SQL, "run the parity test first");
  const firstNewAboveTheta = SQL.findIndex((x) => !x.repeat && x.d > THETA && SQL.slice(0, x.t).filter((y) => y.d <= THETA).length === 10);
  assert.ok(firstNewAboveTheta > 0, "all 10 suitable questions are used, then only harder new ones are served");
  const after = SQL.slice(firstNewAboveTheta).filter((x) => !x.repeat);
  assert.ok(after.length > 20, "many unsuitable new questions follow");
  assert.ok(after.every((x) => !x.correct), "every one of them is answered wrong (the control pupil cannot)");
  assert.equal(Math.min(...SQL.map((x) => x.level)), 1, "the level reaches the floor");
  const atFloor = SQL.find((x) => x.level === 1);
  assert.ok(atFloor.d >= 3000 && !atFloor.repeat, "at level 1 the pupil is served a NEW question far above it");
  assert.equal(SQL.slice(0, atFloor.t).filter((x) => x.correct).length >= 10, true, "suitable answered questions existed at that moment");
  const firstRepeat = SQL.findIndex((x) => x.repeat);
  assert.equal(firstRepeat, 70, "repeats begin only when every new question is used");
  // Repeats are incorrect-first: the first repeat is the oldest wrong answer, i.e. too hard again.
  const oldestWrong = SQL.find((x) => !x.repeat && !x.correct);
  assert.equal(SQL[firstRepeat].id, oldestWrong.id);
  // Repeats never fold: the level stays where it was when they began.
  assert.ok(SQL.slice(firstRepeat).every((x) => x.level === SQL[firstRepeat].level));
});
