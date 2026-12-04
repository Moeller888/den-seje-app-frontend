// D-393: the Northstar wardrobe catalogue the DATABASE accepts, per stored key — derived from js/avatar-layers.js, the one
// authoritative catalogue. Nothing here is a hand-kept list.
//
// avatar_identity.northstar holds { outfit, tee, pants, shoes, top, hair } (D-357, D-370, D-373). Until D-393 the database
// checked only the SHAPE of outfit/tee/pants/shoes/top (^[A-Za-z0-9-]{1,40}$), so a hand-made call could store any short
// hyphenated phrase there (D-391 F2), and the hair value against a list copied by hand into every hair migration.
// D-393 replaces both with public.northstar_catalogue(), whose body is generated from this module. The migration test
// (tests/unit/avatar-northstar-catalogue-d393.test.mjs) fails when js/avatar-layers.js registers a piece or a hairstyle
// that the newest northstar_catalogue() does not hold — so a new asset cannot be forgotten; it needs one regenerated
// migration (`node tools/avatar/northstar-catalogue.mjs`), exactly as a hairstyle needed one migration before.
//
// Which ids each key accepts mirrors how js/avatar-layers.js READS the stored choice:
//   outfit  a K number (NORTHSTAR_OUTFITS) or "FRI" (NORTHSTAR_FREE, D-370's free combination)
//   tee     a print tee id (NORTHSTAR_PRINT_TEES, K format)
//   pants   a solid-trousers id (NORTHSTAR_SOLID_PANTS, K format) or a bottom item (NORTHSTAR_ITEMS, FRI format)
//   shoes   a shoe choice id (NORTHSTAR_SHOE_CHOICES, K format) or a shoes item (NORTHSTAR_ITEMS, FRI format)
//   top     a selectable top id (NORTHSTAR_SELECTABLE_TOPS, K format) or a top item (NORTHSTAR_ITEMS, FRI format)
//   hair    every hairstyle of every exported NORTHSTAR_HAIRS* group (a new group is found without editing this file)
//
//   node tools/avatar/northstar-catalogue.mjs     prints the jsonb literal for the migration
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const NORTHSTAR_KEYS = Object.freeze(["outfit", "tee", "pants", "shoes", "top", "hair"]);

export function catalogueFrom(m) {
  const items = (category) => Object.keys(m.NORTHSTAR_ITEMS).filter((id) => m.NORTHSTAR_ITEMS[id] && m.NORTHSTAR_ITEMS[id].category === category);
  const hairGroups = Object.keys(m).filter((k) => /^NORTHSTAR_HAIRS(_[A-Z0-9]+)?$/.test(k) && m[k] && typeof m[k] === "object");
  const sorted = (xs) => [...new Set(xs)].sort();
  const cat = {
    outfit: sorted([...Object.keys(m.NORTHSTAR_OUTFITS), m.NORTHSTAR_FREE]),
    tee: sorted(Object.keys(m.NORTHSTAR_PRINT_TEES)),
    pants: sorted([...Object.keys(m.NORTHSTAR_SOLID_PANTS), ...items("bottom")]),
    shoes: sorted([...Object.keys(m.NORTHSTAR_SHOE_CHOICES), ...items("shoes")]),
    top: sorted([...Object.keys(m.NORTHSTAR_SELECTABLE_TOPS), ...items("top")]),
    hair: sorted(hairGroups.flatMap((g) => Object.keys(m[g]))),
  };
  for (const k of NORTHSTAR_KEYS) {
    if (cat[k].length === 0) throw new Error(`northstar catalogue: no ids for ${k}`);
    for (const id of cat[k]) if (!/^[A-Za-z0-9-]{1,40}$/.test(id)) throw new Error(`northstar catalogue: ${k} id ${JSON.stringify(id)} is not a short id`);
  }
  return Object.freeze(cat);
}

export async function northstarCatalogue() {
  return catalogueFrom(await import(pathToFileURL(join(ROOT, "js", "avatar-layers.js")).href));
}

// The SQL body of public.northstar_catalogue(): one jsonb literal, keys in NORTHSTAR_KEYS order, ids sorted.
export function catalogueSql(cat) {
  const lines = NORTHSTAR_KEYS.map((k) => `    "${k}": [${cat[k].map((id) => `"${id}"`).join(", ")}]`);
  return "'{\n" + lines.join(",\n") + "\n  }'::jsonb";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(catalogueSql(await northstarCatalogue()));
}
