// Social Profiles (D-392, D-391): the system-defined Northstar wardrobe ids a profile may carry.
//
// avatar_identity.northstar.{outfit,tee,pants,shoes,top} are only shape-checked when written
// (^[A-Za-z0-9-]{1,40}$, validate_avatar_identity), so a hand-made call could store a hyphenated phrase there.
// A social profile must never carry such a value to another pupil (D-391). The descriptor therefore passes a
// wardrobe value only when it is one of the ids the avatar system itself defines (js/avatar-layers.js).
//
// This module is the single source for that list: the migration's social_northstar_known_ids() must equal
// it exactly (tests/unit/social-profiles-northstar-ids.test.mjs). When a new wardrobe piece is registered in
// js/avatar-layers.js, that test fails until a migration re-creates social_northstar_known_ids() with the new
// list — the same pattern the hair validator already follows. Until then the new piece is simply not shown on
// OTHER pupils' profiles (fail-safe: privacy before completeness); the pupil's own surfaces are unaffected.
//
//   node tools/social-profiles/northstar-ids.mjs        prints the SQL array literal for the migration
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export async function northstarKnownIds() {
  const m = await import(pathToFileURL(join(ROOT, "js", "avatar-layers.js")).href);
  const ids = new Set([
    ...Object.keys(m.NORTHSTAR_OUTFITS), m.NORTHSTAR_FREE,
    ...Object.keys(m.NORTHSTAR_PRINT_TEES),
    ...Object.keys(m.NORTHSTAR_SOLID_PANTS),
    ...Object.keys(m.NORTHSTAR_SHOE_CHOICES),
    ...Object.keys(m.NORTHSTAR_SELECTABLE_TOPS),
    ...Object.keys(m.NORTHSTAR_ITEMS),
  ]);
  return [...ids].sort();
}

export function sqlArray(ids) {
  const lines = [];
  for (let i = 0; i < ids.length; i += 6) lines.push("    " + ids.slice(i, i + 6).map((x) => `'${x}'`).join(", "));
  return "ARRAY[\n" + lines.join(",\n") + "\n  ]::text[]";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ids = await northstarKnownIds();
  for (const x of ids) if (!/^[A-Za-z0-9-]{1,40}$/.test(x)) throw new Error(`not a short id: ${x}`);
  console.log(sqlArray(ids));
}
