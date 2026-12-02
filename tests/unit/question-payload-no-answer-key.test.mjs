// Security regression: the question payload the browser receives BEFORE answering carries no answer key
// (audit finding E1, 2026-10-16). Offline — the real DTO module the Edge Function runs, plus a source
// check of get-next-question; no network, no Supabase.
//
// THE CONTRACT (supabase/functions/_shared/question-dto.ts)
//   content   exactly the whitelisted display keys: question, options (MC only, strings), type, force_text
//   metadata  only the whitelisted pedagogical tags, or null
// Tested per format — MC, number, short text and "stav til" — with the key fields the live bank holds
// (correct, accepted_answers, facit, tolerance, criteria, review_text) and with keys nested deeper or
// under names nobody has used yet: the payload is BUILT from a whitelist, so an unknown key never
// leaves. The deep scanner has a NEGATIVE CONTROL: it must flag the payload the function used to send.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  toPublicQuestion, PUBLIC_CONTENT_KEYS, PUBLIC_METADATA_KEYS,
} from "../../supabase/functions/_shared/question-dto.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const INDEX_CODE = stripComments(readFileSync(join(REPO, "supabase/functions/get-next-question/index.ts"), "utf8"));

// Field names that carry, or describe, the answer — at any depth.
const KEY_FIELD = /^(correct|correct_answer|correctanswer|accepted_answers?|answers?|answer_key|facit|solutions?|key|tolerance|criteria|review_text|explanation|is_correct|right)$/i;

function keyFieldPaths(value, path = "$") {
  const found = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => found.push(...keyFieldPaths(v, `${path}[${i}]`)));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (KEY_FIELD.test(k)) found.push(`${path}.${k}`);
      found.push(...keyFieldPaths(v, `${path}.${k}`));
    }
  }
  return found;
}

// Every value that would give the answer away, so it can be searched for anywhere in the payload.
function secretValues(content) {
  const out = new Set();
  const add = (v) => { if (typeof v === "string" && v.trim()) out.add(v.trim()); if (typeof v === "number") out.add(String(v)); };
  // (tolerance/criteria are caught by name above; a value like 0 is too short to search for.)
  add(content.correct); add(content.facit);
  for (const a of content.accepted_answers ?? []) add(a);
  if (typeof content.review_text === "string") add(content.review_text);
  return [...out];
}

const META = {
  difficulty_type: "conceptual", cognitive_skill: "recall", challenge_role: "challenge",
  insight_type: "reframing", concepts: ["krig"], domain: "world_war_2",
  misconception_type: "causal_inversion", hidden_answer: "Polen",
};

const SAMPLES = {
  mc: {
    format: "mc",
    content: { question: "Hvilket land blev angrebet 1. september 1939?", options: ["Polen", "Norge", "Danmark", "Frankrig"],
      correct: "Polen", accepted_answers: ["Polen"], review_text: "Tyskland angreb Polen.", type: "mc",
      extra: { correct: "Polen", deeper: [{ answer: "Polen" }] }, solution: "Polen" },
  },
  number: {
    format: "number",
    content: { question: "Hvilket år sluttede 2. verdenskrig?", correct: 1945, facit: "1945", tolerance: 0,
      criteria: { exact: 1945 }, accepted_answers: ["1945"] },
  },
  short_text: {
    format: "text",
    content: { question: "Hvilket land besatte Tyskland 9. april 1940 ud over Danmark?", correct: "Norge",
      accepted_answers: ["Norge", "norge"], review_text: "Norge blev angrebet samme dag." },
  },
  stav_til: {
    // The live "stav til" rows (20261011094747): answer_format text / short.
    format: "text",
    content: { question: "Stav til: landet, som Tyskland angreb 1. september 1939.", correct: "Polen",
      accepted_answers: ["Polen"], review_text: "Det hedder Polen." },
  },
};

for (const [name, { format, content }] of Object.entries(SAMPLES)) {
  test(`${name}: the pre-answer payload holds only whitelisted display keys and no answer key`, () => {
    const pub = toPublicQuestion(content, format, META);
    // Whitelist, not blacklist: exactly the allowed keys, nothing else.
    for (const k of Object.keys(pub.content)) assert.ok(PUBLIC_CONTENT_KEYS.includes(k), `content.${k} is not public`);
    for (const k of Object.keys(pub.metadata ?? {})) assert.ok(PUBLIC_METADATA_KEYS.includes(k), `metadata.${k} is not public`);
    assert.deepEqual(keyFieldPaths(pub), [], "no key field at any depth");
    assert.equal(pub.content.question, content.question);
    // The answer value must not appear anywhere — except as one visible MC option among the others.
    const json = JSON.stringify(pub.metadata) + JSON.stringify({ ...pub.content, options: undefined });
    for (const secret of secretValues(content)) {
      assert.equal(json.includes(secret), false, `${name}: "${secret.slice(0, 12)}…" leaks outside the options`);
    }
    if (format === "mc") assert.deepEqual(pub.content.options, content.options);
    else assert.equal("options" in pub.content, false, "only MC sends options");
  });
}

test("metadata keeps only the pedagogical tags — never misconception_type or unknown keys", () => {
  const pub = toPublicQuestion(SAMPLES.mc.content, "mc", META);
  assert.deepEqual(Object.keys(pub.metadata).sort(), [...PUBLIC_METADATA_KEYS].sort());
  assert.equal(toPublicQuestion(SAMPLES.mc.content, "mc", null).metadata, null);
  assert.equal(toPublicQuestion(SAMPLES.mc.content, "mc", { hidden_answer: "Polen" }).metadata, null);
});

test("content the client could not render is rejected, never passed through", () => {
  assert.throws(() => toPublicQuestion(null, "mc", null), /Invalid content/);
  assert.throws(() => toPublicQuestion({ question: "  " }, "text", null), /Missing question text/);
  assert.throws(() => toPublicQuestion({ question: "Q", options: ["a"] }, "mc", null), /valid options/);
  // An option that is not plain text could carry a marker of the right answer.
  assert.throws(() => toPublicQuestion({ question: "Q", options: [{ text: "a", correct: true }, "b"] }, "mc", null),
    /non-text option/);
  assert.deepEqual(toPublicQuestion({ question: "Q", force_text: true, correct: "x" }, "text", null).content,
    { question: "Q", force_text: true });
});

test("negative control: the scanner flags the payload get-next-question used to send", () => {
  // The old normalizeContent output: { question, options, correct, review_text }.
  const old = { content: { question: "Q", options: ["Polen", "Norge"], correct: "Polen", review_text: "Polen." } };
  assert.deepEqual(keyFieldPaths(old), ["$.content.correct", "$.content.review_text"]);
  assert.deepEqual(keyFieldPaths({ content: { a: [{ b: { accepted_answers: ["x"] } }] } }),
    ["$.content.a[0].b.accepted_answers"]);
});

// ── get-next-question wiring (source level) ─────────────────────────────────────────────────────
test("every question response is built from toPublicQuestion — never from normalizeContent or raw content", () => {
  assert.match(INDEX_CODE, /import \{ toPublicQuestion \} from "\.\.\/_shared\/question-dto\.ts";/);
  const responses = [...INDEX_CODE.matchAll(/JSON\.stringify\(\{\s*question_instance_id:[\s\S]*?\}\)/g)].map((m) => m[0]);
  assert.equal(responses.length, 3, "due, repeat and new-question responses");
  for (const r of responses) {
    assert.match(r, /content: (inserted\.)?pub\.content,/, "content comes from the public DTO");
    assert.match(r, /metadata: (inserted\.)?pub\.metadata,/, "metadata comes from the public DTO");
    assert.equal(/normalized|q\.content|rq\.content|\.metadata \?\?/.test(r), false, "no raw or key-bearing source");
  }
  // normalizeContent (which extracts the key) is used only for the server-side insert.
  assert.equal((INDEX_CODE.match(/normalizeContent\(/g) ?? []).length, 2, "definition + the one insert-side use");
  assert.match(INDEX_CODE, /correctAnswer: normalized\.correct,/);
});

test("the key-bearing reads run on the backend client, scoped to the verified student", () => {
  // The due and repeat reads embed questions(content) — the key — so they must not depend on the
  // pupil being able to read it, and must be scoped to student_id. The third is Match par's instance
  // key (correct_answer of a "match" row, PR #377), under the same rule.
  // L1 K1 adds a fourth: the round's delivered version (served_snapshot, which carries the key) — only with
  // K1_SERVED_SNAPSHOT=on, and scoped to the instance AND the verified student.
  // D-329 adds a fifth, on the targeted path only: the lost-race check, which reads ONLY the id of the pupil's
  // open instance (no content, no key).
  // D-384 (F8) adds ONLY activation_no (the round's activation counter — no content, no key) to the due and repeat reads,
  // and only with LAERLIGVERSE_COURSE_PARKING on. The repeat read's columns became a named string (repeatColumns): the
  // select is resolved to that string's literal definition, so its exact text stays pinned (an unresolvable select fails).
  const reads = [...INDEX_CODE.matchAll(/await admin\(\)\s*\.from\("question_instances"\)[\s\S]*?;/g)].map((m) => m[0]);
  const columnsOf = (r) => {
    const literal = /\.select\((["`])([\s\S]*?)\1\)/.exec(r);
    if (literal) return literal[2];
    const name = /\.select\(([A-Za-z_]\w*)\)/.exec(r)?.[1];
    const defs = name ? [...INDEX_CODE.matchAll(new RegExp(`const ${name}: string = \`([\\s\\S]*?)\`;`, "g"))] : [];
    assert.equal(defs.length, 1, `the select ${name ?? "(none)"} resolves to exactly one literal column string`);
    return defs[0][1];
  };
  const selected = reads.map((r) => columnsOf(r).replace(/\s+/g, " ").trim());
  assert.deepEqual(selected, [
    "answered, was_correct, answered_at, questions!inner(learning_objective, metadata)", // D-338 step history (sequence only)
    "correct_answer",                                                          // Match par's key (match only)
    "served_snapshot",                                                         // L1 K1's delivered version
    'id, repeat_count,${courseParking ? "\\n activation_no," : ""} next_review_at, questions (${targeting.mode === "on" ? "\\n learning_objective," : ""} content, answer_format, answer_type, metadata, is_active )', // due (+ D-329's objective, + D-384's activation)
    "id",                                                                      // D-329 lost-race check (D-384: active rounds only)
    'id, repeat_count,${courseParking ? "\\n activation_no," : ""} questions ( content, answer_format, answer_type, metadata, is_active )', // repeat (+ D-384's activation)
  ]);
  // D-338: the step-history read carries no content and no key — only the verdict, time and step tag.
  assert.equal(/content|correct_answer/.test(selected[0]), false);
  const idOnly = reads.filter((r) => /\.select\("id"\)/.test(r));
  assert.match(idOnly[0], /\.eq\("student_id", student_id\)\s*\.eq\("answered", false\)/);
  // D-384: the lost-race check has two branches (parking on: active rounds only); BOTH stay scoped to the verified student.
  assert.equal((idOnly[0].match(/\.from\("question_instances"\)\s*\.select\("id"\)\s*\.eq\("student_id", student_id\)\s*\.eq\("answered", false\)/g) ?? []).length, 2);
  assert.ok(INDEX_CODE.indexOf(idOnly[0]) > INDEX_CODE.indexOf('if (!inserted && targeting.mode === "on") {'), "only on the targeted path");
  for (const r of reads) assert.match(r, /\.eq\("student_id", student_id\)/);
  assert.match(reads[1], /\.eq\("id", instanceId\)\s*\.eq\("student_id", student_id\)/);
  assert.equal(/supabase\s*\.from\("question_instances"\)/.test(INDEX_CODE), false,
    "no question_instances read on the user client");
  assert.equal(/supabase\.rpc\(\s*"(get_unserved_questions|request_repeat_question)/.test(INDEX_CODE), false,
    "the key-bearing RPCs are never called on the user client");
});

test("D-332: option_details (the back of each source) pass only for MC, one per option, as text — and nothing else rides along", () => {
  const raw = {
    question: "Hvilken kilde er bedst?",
    options: ["Brev", "Mindetale"],
    option_details: ["Afsender: en soldat|Tid: april 1864", "Afsender: en politiker|Tid: 1914"],
    correct: "Brev",
    accepted_answers: ["Brev"],
  };
  const pub = toPublicQuestion(raw, "mc", null);
  assert.deepEqual(pub.content, { question: raw.question, options: raw.options, option_details: raw.option_details });
  assert.equal(JSON.stringify(pub).includes("correct"), false, "no key, no accepted answers");
  // Absent: the payload is exactly what it was before D-332.
  assert.deepEqual(toPublicQuestion({ question: "Q?", options: ["a", "b"], correct: "a" }, "mc", null).content, { question: "Q?", options: ["a", "b"] });
  // Malformed: refused as bad content (the caller skips the question), never passed through.
  for (const bad of [["only one"], "not an array", [1, 2], ["", "x"], ["x", "y".repeat(401)]]) {
    assert.throws(() => toPublicQuestion({ ...raw, option_details: bad }, "mc", null), /invalid option_details/, JSON.stringify(bad));
  }
  // Not for other formats.
  assert.equal("option_details" in toPublicQuestion({ question: "Stav", option_details: ["x"], correct: "y" }, "text", null).content, false);
});
