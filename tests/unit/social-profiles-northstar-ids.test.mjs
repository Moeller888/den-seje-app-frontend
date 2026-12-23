// Drift guard (D-392, D-391): the Northstar wardrobe ids that migration 20261203220000 lets a social profile
// carry must equal the ids the avatar system defines in js/avatar-layers.js. A new wardrobe piece registered
// there makes this test fail until a migration re-creates public.social_northstar_known_ids() with the list
// printed by `node tools/social-profiles/northstar-ids.mjs`. Every id must be a short system id, never text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { northstarKnownIds } from "../../tools/social-profiles/northstar-ids.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGS = join(ROOT, "supabase", "migrations");

// The LAST migration that (re)defines the function is the one that counts.
function latestDefinition() {
  const files = readdirSync(MIGS).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  let found = null;
  for (const f of files) {
    const src = readFileSync(join(MIGS, f), "utf8");
    const i = src.indexOf("CREATE OR REPLACE FUNCTION public.social_northstar_known_ids()");
    if (i >= 0) {
      const a = src.indexOf("ARRAY[", i), b = src.indexOf("]::text[]", a);
      assert.ok(a > i && b > a, `${f}: social_northstar_known_ids returns one ARRAY[...]::text[] literal`);
      found = { f, body: src.slice(a + 6, b) };
    }
  }
  return found;
}

test("the migration's Northstar id list equals the avatar system's catalogue", async () => {
  const def = latestDefinition();
  assert.ok(def, "social_northstar_known_ids is defined in a migration");
  const inSql = [...def.body.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();
  const expected = await northstarKnownIds();
  assert.deepEqual(inSql, expected,
    `${def.f}: Northstar wardrobe ids drifted from js/avatar-layers.js — add a migration that re-creates ` +
    "public.social_northstar_known_ids() with `node tools/social-profiles/northstar-ids.mjs`");
});

test("every allowed wardrobe value is a short system id (no spaces, no URL, no free text)", async () => {
  for (const id of await northstarKnownIds()) assert.match(id, /^[A-Za-z0-9-]{1,40}$/, id);
});
