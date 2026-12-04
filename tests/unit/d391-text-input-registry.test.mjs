// D-391 — permanent ban on pupil-to-pupil free text. Technical enforcement on the database API surface.
//
// Every public function that can RECEIVE text (computed from the migrations by
// tools/security/d391-text-input-surface.mjs) must be classified in tools/security/d391-text-input-registry.json.
// Adding such a function, or changing its signature, fails this test until someone has reviewed it against
// docs/decisions/D-391.md and recorded the result. There is deliberately no class for "pupil text shown to other
// pupils": such a function cannot be registered at all.
//
// The scanner works on the real API surface (signatures after every CREATE OR REPLACE and DROP), not on variable
// names, so academic answer functions are recorded as the D-391 exception instead of being blocked.
//
// BEHAVIOUR: each entry pins the sha256 of the function's CURRENT definition. A CREATE OR REPLACE that changes a registered
// function's body (same name and arguments) fails here until the new body has been re-reviewed and the hash updated —
// a passing registry therefore means "every current text-receiving function was reviewed in its current form", not more.
// It does not prove D-391 compliance of table writes, Edge Functions, Storage, Auth or Realtime: those are covered by
// their own guards and by the audit recorded in docs/decisions/D-391.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { textInputSurface, argTypes, stripSqlComments, currentFunctions, definitionText, definitionHash } from "../../tools/security/d391-text-input-surface.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTRY = JSON.parse(readFileSync(join(ROOT, "tools", "security", "d391-text-input-registry.json"), "utf8"));
const CLASSES = ["academic-answer", "system-values", "teacher-text", "admin-only", "internal"];

test("the registry's classes are exactly the allowed ones (no class for pupil text to others)", () => {
  assert.equal(REGISTRY.decision, "D-391");
  assert.deepEqual(Object.keys(REGISTRY.classes).sort(), [...CLASSES].sort());
  for (const [sig, e] of Object.entries(REGISTRY.functions)) {
    assert.ok(CLASSES.includes(e.class), `${sig}: unknown class ${e.class}`);
    assert.equal(e.review, "audited", `${sig}: every entry is audited individually (the 2026-12-03 baseline is closed)`);
    assert.match(e.sha256 || "", /^[0-9a-f]{16}$/, `${sig}: pins the hash of the reviewed definition`);
    assert.match(e.source || "", /^\d{14}_.*\.sql$/, `${sig}: names the migration that defines the reviewed body`);
    assert.ok(typeof e.note === "string" && e.note.length >= 20, `${sig}: needs a reviewer note`);
  }
});

test("every database function that can receive text is classified against D-391, and nothing stale is listed", () => {
  const surface = textInputSurface();
  const registered = Object.keys(REGISTRY.functions).sort();
  const missing = surface.filter((s) => !registered.includes(s));
  const stale = registered.filter((s) => !surface.includes(s));
  assert.deepEqual(missing, [],
    "New database function(s) that can receive text. Review each against docs/decisions/D-391.md (pupils may never " +
    "send self-written text to other pupils) and add it to tools/security/d391-text-input-registry.json with " +
    `review: "audited": ${missing.join("; ")}`);
  assert.deepEqual(stale, [], `Registry lists signatures that no longer exist; remove them: ${stale.join("; ")}`);
});

test("behaviour: every registered function's CURRENT definition is the one that was reviewed (sha256 + source)", () => {
  const fns = currentFunctions();
  const changed = [];
  for (const [sig, e] of Object.entries(REGISTRY.functions)) {
    const now = fns.get(sig);
    if (!now) continue;   // reported as stale by the surface test
    if (now.sha256 !== e.sha256 || now.file !== e.source) changed.push(`${sig} (reviewed ${e.source} ${e.sha256}, now ${now.file} ${now.sha256})`);
  }
  assert.deepEqual(changed, [],
    "A registered function was re-created with a different body. Re-review it against docs/decisions/D-391.md, then update " +
    "its note, source and sha256 (`node tools/security/d391-text-input-surface.mjs --hashes`): " + changed.join("; "));
});

// ── the scanner itself ──────────────────────────────────────────────────────────────────────────
function tmpMigrations(files) {
  const dir = mkdtempSync(join(tmpdir(), "d391-"));
  mkdirSync(dir, { recursive: true });
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}

test("scanner: a new function taking pupil text is detected; a later DROP removes it; comments are ignored", () => {
  const dir = tmpMigrations({
    "20990101000000_a.sql": `CREATE OR REPLACE FUNCTION public.send_message(p_to uuid, p_body text) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;
      CREATE FUNCTION public.ok_numbers(p_a integer DEFAULT 1, p_b numeric(5,2) = 0) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
      -- DROP FUNCTION public.send_message(uuid, text);   (a rollback note, not a statement)
      CREATE FUNCTION public.set_bio(p jsonb) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN -- DROP FUNCTION public.set_bio(jsonb);
      END $f$;`,
    "20990102000000_b.sql": "DROP FUNCTION IF EXISTS public.set_bio(jsonb);",
  });
  assert.deepEqual(textInputSurface(dir), ["send_message(uuid, text)"]);
});

test("scanner: argument types are normalised (names, modes, defaults, sizes, arrays)", () => {
  assert.deepEqual(argTypes("p_a text, OUT x int, IN p_b character varying(20) DEFAULT 'x', p_c text[] = '{}', uuid"),
    ["text", "character varying", "text[]", "uuid"]);
  assert.equal(stripSqlComments("a -- b\nc /* d */ 'e -- f' $$ -- g $$"), "a \nc  'e -- f' $$ -- g $$");
});

test("scanner: a changed body under the same signature changes the hash; whitespace alone does not", () => {
  const fn = (body) => `CREATE OR REPLACE FUNCTION public.set_title(p text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN ${body} END $f$;`;
  const a = tmpMigrations({ "20990101000000_a.sql": fn("PERFORM 1;") });
  const b = tmpMigrations({ "20990101000000_a.sql": fn("PERFORM 1;"), "20990102000000_b.sql": fn("UPDATE t SET x = p;") });
  const c = tmpMigrations({ "20990101000000_a.sql": fn("PERFORM   1;\n") });
  const h = (dir) => currentFunctions(dir).get("set_title(text)");
  assert.notEqual(h(a).sha256, h(b).sha256, "a new body is a new hash");
  assert.equal(h(b).file, "20990102000000_b.sql", "the newest definition counts");
  assert.equal(h(a).sha256, h(c).sha256, "whitespace does not count");
  const sql = fn("PERFORM 1;") + " SELECT 2;";
  assert.ok(definitionText(sql, 0).endsWith("$f$"), "the definition ends with its dollar-quoted body");
  assert.equal(definitionHash("a  b"), definitionHash("a b"));
});
