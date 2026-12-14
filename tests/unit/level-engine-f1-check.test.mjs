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

test("the frame is enforced: K0a shows read_only on, 5s and 1s with status BESTÅET, and a write inside the frame is refused", async () => {
  const [probe] = await framed(K0A);
  assert.deepEqual([probe.read_only, probe.statement_timeout, probe.lock_timeout, probe.status], ["on", "5s", "1s", "BESTÅET"]);
  await assert.rejects(framed("INSERT INTO public.student_subject_level (student_id, subject, level) VALUES (gen_random_uuid(), 'historie', 1)"), /read-only/);
});

test("schema preflight K0b: always one row; BESTÅET on the full schema; a missing column gives STOP and the query on it fails", async () => {
  assert.deepEqual(await framed(K0B), [{ ramme_status: "BESTÅET", skema_status: "BESTÅET", manglende_kolonner: 0, mangler: "" }]);
  await db.exec("ALTER TABLE public.student_level_fold_log RENAME COLUMN level_before TO level_before_x");
  try {
    assert.deepEqual(await framed(K0B), [{ ramme_status: "BESTÅET", skema_status: "STOP", manglende_kolonner: 1, mangler: "student_level_fold_log.level_before" }]);
    await assert.rejects(framed(K3), /level_before/);
  } finally { await db.exec("ALTER TABLE public.student_level_fold_log RENAME COLUMN level_before_x TO level_before"); }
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

// ── Trin 1 as the OWNER runs it: the exact blocks of f1-production-check-trin1.sql, each as one script ─────
const TRIN1 = readFileSync(join(ROOT, "tools/question-mix-sim/f1-production-check-trin1.sql"), "utf8");
const BLOCKS = TRIN1.split(/^-- ── BLOK \d: .*$/m).slice(1).map((b) => b.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
// The owner's decision rules from the trin-1 header, applied to what the editor SHOWS for a block.
function decide(block, shown) {
  if (shown instanceof Error) return "STOP";
  const rows = Array.isArray(shown) ? shown : [];
  if (block === 1) return rows.length === 1 && rows[0].status === "BESTÅET" && rows[0].read_only === "on" && rows[0].statement_timeout === "5s" && rows[0].lock_timeout === "1s" ? "BESTÅET" : "STOP";
  if (block === 2) return rows.length === 1 && rows[0].ramme_status === "BESTÅET" && rows[0].skema_status === "BESTÅET" && rows[0].manglende_kolonner === 0 ? "BESTÅET" : "STOP";
  const [k, ...data] = rows;
  if (!k || k.raekke !== "KONTROL" || k.ramme_status !== "BESTÅET" || k.bank !== "DATA") return "STOP";
  if (data.length === 0 || data.some((r) => r.raekke !== "DATA" || r.ramme_status !== "BESTÅET")) return "STOP";
  return data.reduce((a, r) => a + Number(r.aktive_opgaver), 0) === Number(k.aktive_opgaver) ? "BESTÅET" : "STOP";
}
// Run one block script; "query" = the editor shows the query's result, "last" = it shows only the last statement's.
async function runBlock(text, show = "query") {
  try {
    const res = await db.exec(text);
    return show === "last" ? res[res.length - 1].rows : res[3].rows;
  } catch (e) { return e; }
}
// No transaction is open: two separate queries see different now() (now() is frozen inside a transaction),
// and the session is read-write again.
const noOpenTransaction = async () => {
  const [{ a, ro }] = (await db.query("SELECT now()::text AS a, current_setting('transaction_read_only') AS ro")).rows;
  await new Promise((r) => setTimeout(r, 5));
  const [{ b }] = (await db.query("SELECT now()::text AS b")).rows;
  return a !== b && ro === "off";
};

test("trin 1 delivery: three blocks, each = frame + the IDENTICAL statement from f1-production-check.sql; no K2–K4", () => {
  assert.equal(BLOCKS.length, 3);
  for (const [i, k] of [K0A, K0B, K1].entries()) {
    assert.equal(BLOCKS[i], `BEGIN READ ONLY;\nSET LOCAL statement_timeout = '5s';\nSET LOCAL lock_timeout = '1s';\n${k};\nROLLBACK;`);
  }
  assert.doesNotMatch(TRIN1, /student_subject_level s|student_level_fold_log fl|question_is_servable\(/);
});

test("trin 1 positive: read-only active, correct timeouts, full schema, data → all three BESTÅET; the transaction is closed after each block", async () => {
  const r1 = await runBlock(BLOCKS[0]), r2 = await runBlock(BLOCKS[1]), r3 = await runBlock(BLOCKS[2]);
  assert.deepEqual([decide(1, r1), decide(2, r2), decide(3, r3)], ["BESTÅET", "BESTÅET", "BESTÅET"]);
  assert.equal(r3[0].raekke, "KONTROL");
  assert.equal(r3[0].bank, "DATA");
  assert.ok(await noOpenTransaction(), "ROLLBACK closed the read-only transaction");
});

test("trin 1 negative: read-only NOT active → K0a STOP, K0b and K1 refuse with an error and give no data", async () => {
  const unsafe = (b) => b.replace("BEGIN READ ONLY;", "BEGIN;");
  assert.equal(decide(1, await runBlock(unsafe(BLOCKS[0]))), "STOP");
  for (const b of [BLOCKS[1], BLOCKS[2]]) {
    const r = await runBlock(unsafe(b));
    assert.ok(r instanceof Error && /STOP: rammen er ikke håndhævet \(read_only=off/.test(r.message), String(r?.message ?? r));
    await assert.rejects(db.query("SELECT 1"), /aborted/, "the failed block leaves an aborted transaction …");
    await db.exec("ROLLBACK;");                                    // … which the documented lone ROLLBACK ends
    assert.ok(await noOpenTransaction());
  }
});

test("trin 1 negative: wrong statement_timeout or lock_timeout → STOP in every block", async () => {
  for (const [from, to] of [["statement_timeout = '5s'", "statement_timeout = '30s'"], ["lock_timeout = '1s'", "lock_timeout = '0'"]]) {
    assert.equal(decide(1, await runBlock(BLOCKS[0].replace(from, to))), "STOP");
    for (const b of [BLOCKS[1], BLOCKS[2]]) {
      const r = await runBlock(b.replace(from, to));
      assert.ok(r instanceof Error && /STOP: rammen er ikke håndhævet/.test(r.message));
      await db.exec("ROLLBACK;");
    }
  }
  assert.ok(await noOpenTransaction());
});

test("trin 1 negative: a missing column → K0b skema_status STOP (one row, column named), so K1 is not run", async () => {
  await db.exec("ALTER TABLE public.questions RENAME COLUMN answer_format TO answer_format_x");
  try {
    const r2 = await runBlock(BLOCKS[1]);
    assert.deepEqual(r2, [{ ramme_status: "BESTÅET", skema_status: "STOP", manglende_kolonner: 1, mangler: "questions.answer_format" }]);
    assert.equal(decide(2, r2), "STOP");
  } finally { await db.exec("ALTER TABLE public.questions RENAME COLUMN answer_format_x TO answer_format"); }
  assert.equal(decide(2, await runBlock(BLOCKS[1])), "BESTÅET");
});

test("trin 1 negative: an empty bank gives ONE KONTROL row with bank 'TOM BANK' — never an empty, passable result", async () => {
  const active = (await db.query("SELECT id FROM public.questions WHERE is_active")).rows.map((r) => r.id);
  await db.query("UPDATE public.questions SET is_active = false WHERE id = ANY ($1::uuid[])", [active]);
  try {
    const r3 = await runBlock(BLOCKS[2]);
    assert.deepEqual(r3.map((r) => [r.raekke, r.ramme_status, Number(r.aktive_opgaver), r.bank]), [["KONTROL", "BESTÅET", 0, "TOM BANK"]]);
    assert.equal(decide(3, r3), "STOP");
  } finally { await db.query("UPDATE public.questions SET is_active = true WHERE id = ANY ($1::uuid[])", [active]); }
});

test("trin 1 negative: a missing control result (editor shows only the last statement, ROLLBACK) → STOP in every block", async () => {
  for (const [i, b] of BLOCKS.entries()) {
    const shown = await runBlock(b, "last");
    assert.deepEqual(shown, [], "ROLLBACK returns no rows");
    assert.equal(decide(i + 1, shown), "STOP");
  }
  assert.ok(await noOpenTransaction());
});
