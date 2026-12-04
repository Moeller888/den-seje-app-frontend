// D-393 (D-391 F2): the Northstar wardrobe is checked against the catalogue when it is written.
//
// 1. Drift: the newest public.northstar_catalogue() in the migrations is exactly what tools/avatar/northstar-catalogue.mjs derives
//    from js/avatar-layers.js — registering a piece or a hairstyle without regenerating the function fails here.
// 2. The generator finds a new NORTHSTAR_HAIRS* group by itself (no hand-kept list).
// 3. The trigger body is D-388's (production's definition) verbatim except the one replaced block.
// 4. PGlite, the real trigger chain D-357 … D-388 then D-393: every catalogue id is accepted for its own key; a phrase, an id of
//    another key and an unknown key are refused; the stored avatar is untouched by the migration; every earlier rule still holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { NOT_IN_PRODUCTION, APPLIED_IN_PRODUCTION, REPO_AHEAD_OF_PRODUCTION } from "../isolated/schema/replay-plan.mjs";
import { northstarCatalogue, catalogueFrom, catalogueSql, catalogueMigrationSql, NORTHSTAR_KEYS } from "../../tools/avatar/northstar-catalogue.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIG = join(ROOT, "supabase", "migrations");
const read = (name) => readFileSync(join(MIG, name), "utf8");
const NAME = "20261203200000_northstar_catalogue_write_validation_d393.sql";
const MIGRATION = read(NAME);
const D388 = read("20261126154317_avatar_northstar_hair_h25g4_d388.sql");
const CHAIN = [
  "20261106120000_avatar_northstar_choice.sql", "20261112150000_avatar_northstar_hair_d373.sql",
  "20261115090000_avatar_northstar_hair_nh5b_d377.sql", "20261118090000_avatar_northstar_hair_nh5c_d381.sql",
  "20261124120000_avatar_northstar_hair_h25g1_d386.sql", "20261125113412_avatar_northstar_hair_h25g2_d387.sql",
  "20261126154317_avatar_northstar_hair_h25g4_d388.sql",
].map(read);
const FREE = { outfit: "FRI", top: "top-tee-hip-blue", pants: "bottom-trousers-square-navy", shoes: "shoes-sneakers-white" };

test("D-393 drift: the newest northstar_catalogue() is exactly the catalogue js/avatar-layers.js defines today", async () => {
  const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
  const defining = files.filter((f) => /CREATE OR REPLACE FUNCTION public\.northstar_catalogue\(\)/.test(read(f)));
  assert.ok(defining.length >= 1, "a migration defines northstar_catalogue()");
  const newest = read(defining[defining.length - 1]);
  const expected = catalogueSql(await northstarCatalogue());
  assert.ok(newest.includes("  SELECT " + expected + "\n"),
    "js/avatar-layers.js registers an id the newest northstar_catalogue() does not hold (or the reverse): write a migration that " +
    "re-creates the function from `node tools/avatar/northstar-catalogue.mjs` (newest: " + defining[defining.length - 1] + ")");
});

test("D-393 generator: per-key ids as the renderer reads them; a new hair group is found without editing the tool; bad ids are refused", async () => {
  const cat = await northstarCatalogue();
  assert.deepEqual(Object.keys(cat), NORTHSTAR_KEYS);
  assert.ok(cat.outfit.includes("FRI") && cat.outfit.includes("K01"));
  for (const k of ["top", "pants", "shoes"]) assert.ok(cat[k].includes(FREE[k]), k + ": the free-combination item");
  assert.equal(cat.hair.length, 31, "the 31 hairstyles production's hand-kept list holds (D-388)");
  assert.ok(cat.hair.includes("standard") && cat.hair.includes("h25d4-brown"));
  for (const k of NORTHSTAR_KEYS) for (const id of cat[k]) assert.match(id, /^[A-Za-z0-9-]{1,40}$/, k + " " + id + " also passes D-388's shape (rollback-safe)");
  const L = await import("../../js/avatar-layers.js");
  const plus = catalogueFrom({ ...L, NORTHSTAR_HAIRS_H25G9: { "h25x1-grey": { file: "x", label: "x" } } });
  assert.ok(plus.hair.includes("h25x1-grey"), "an exported NORTHSTAR_HAIRS_* group is picked up by itself");
  assert.throws(() => catalogueFrom({ ...L, NORTHSTAR_HAIRS_BAD: { "du er dum": {} } }), /not a short id/);
});

test("D-393 migration: D-388's trigger verbatim except the hair list, replaced by the per-key catalogue rule; not applied", () => {
  const body = (s) => s.slice(s.indexOf("CREATE OR REPLACE FUNCTION public.validate_avatar_identity()"));
  const was = body(D388), now = body(MIGRATION);
  const s = was.indexOf("        IF ((NEW.avatar_identity->'northstar') ? 'hair')");
  const e = was.indexOf("        END IF;\n      END IF;\n    END IF;\n  END IF;\n", s) + "        END IF;\n".length;
  assert.ok(s > 0 && e > s);
  assert.equal(now.slice(0, s), was.slice(0, s), "everything before the hair block is D-388's");
  assert.equal(now.slice(now.length - (was.length - e)), was.slice(e), "everything after it too");
  assert.match(now.slice(s), /^        -- D-393:[\s\S]*public\.northstar_catalogue\(\) -> e\.key\) \? \(e\.value #>> '\{\}'\)/);
  assert.match(MIGRATION, /md5 96f4b21e5d3db1c51b0ae2aeeaf493b5/, "production's definition read before the change");
  assert.ok(NAME in NOT_IN_PRODUCTION, "listed as not applied in production");
  assert.ok(!(NAME in APPLIED_IN_PRODUCTION) && !(NAME in REPO_AHEAD_OF_PRODUCTION));
  assert.doesNotMatch(MIGRATION, /\b(INSERT|DELETE|TRUNCATE|ALTER TABLE|CREATE POLICY|DROP POLICY)\b/, "no data, table or policy change");
});

test("D-393 runtime (PGlite): catalogue ids accepted per key; phrases, wrong-key ids and unknown keys refused; stored avatars untouched", async () => {
  const cat = await northstarCatalogue();
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, avatar_identity jsonb NOT NULL DEFAULT '{}'::jsonb);
    CREATE FUNCTION public.validate_avatar_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$;
    CREATE TRIGGER validate_avatar_identity BEFORE UPDATE OF avatar_identity ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.validate_avatar_identity();
  `);
  for (const m of CHAIN) await pg.exec(m);
  const A = "00000000-0000-0000-0000-00000000393a";
  await pg.query("INSERT INTO public.profiles (id) VALUES ($1)", [A]);
  await pg.exec(`SELECT set_config('test.uid', '${A}', false)`);
  const save = (c) => pg.query("SELECT public.set_avatar_northstar($1::jsonb) AS r", [JSON.stringify(c)]);
  const stored = async () => (await pg.query("SELECT avatar_identity->'northstar' AS n FROM public.profiles WHERE id = $1", [A])).rows[0].n;

  // before D-393 (production today): a hyphenated phrase in a wardrobe slot is stored
  await save({ ...FREE, pants: "ring-til-mig-i-frikvarteret" });
  assert.equal((await stored()).pants, "ring-til-mig-i-frikvarteret", "the gap D-393 closes (production today)");
  await save({ ...FREE, hair: "h25n9-brown" });

  await pg.exec(MIGRATION);
  assert.deepEqual(await stored(), { ...FREE, hair: "h25n9-brown" }, "the migration leaves the saved avatar alone");

  // every catalogue id is accepted for its own key (K format and free-combination format)
  for (const hair of cat.hair) { await save({ ...FREE, hair }); assert.equal((await stored()).hair, hair); }
  for (const outfit of cat.outfit) await save({ outfit });
  for (const tee of cat.tee) await save({ outfit: "K01", tee });
  for (const k of ["pants", "shoes", "top"]) for (const id of cat[k]) await save({ ...FREE, [k]: id });

  // a phrase, an id of another key, a case variant, a foreign key: refused, and nothing changes
  await save({ ...FREE, hair: "standard" });
  const before = await stored();
  const BAD = [
    { ...FREE, pants: "ring-til-mig-i-frikvarteret" }, { ...FREE, top: "du-er-dum" }, { ...FREE, shoes: "hej" },
    { outfit: "K01", tee: "skriv-til-mig" }, { outfit: "hemmelig-besked" }, { ...FREE, hair: "h25x1-grey" },
    { ...FREE, top: "shoes-sneakers-white" }, { ...FREE, pants: "top-tee-hip-blue" }, { ...FREE, outfit: "k01" },
    { ...FREE, hair: "STANDARD" }, { ...FREE, top: "" },
  ];
  for (const c of BAD) await assert.rejects(save(c), /ids of the Northstar catalogue|short item ids/, JSON.stringify(c));
  await assert.rejects(save({ ...FREE, bio: "hej" }), /short item ids/, "an unknown key is still refused");
  await assert.rejects(save({ ...FREE, top: 7 }), /short item ids/);
  assert.deepEqual(await stored(), before, "a refused save changes nothing");
  await save({});   // removing the choice is still possible
  assert.equal(await stored(), null);

  // every earlier rule of validate_avatar_identity still holds
  const set = (v) => pg.query("UPDATE public.profiles SET avatar_identity = $1::jsonb WHERE id = $2", [JSON.stringify(v), A]);
  await assert.rejects(set({ v: 1, body_type: "neutral", other: 1 }), /unknown keys/);
  await assert.rejects(set({ v: 1, body_type: "neutral", hairstyle: "x" }), /hairstyle/);
  await assert.rejects(set({ v: 1, body_type: "x" }), /body_type/);
  await assert.rejects(set({ v: 1, body_type: "neutral", skin_tone: "x" }), /skin_tone/);
  await assert.rejects(set({ v: 1, body_type: "neutral", hair_color: "x" }), /hair_color/);
  await assert.rejects(set({ v: 2, body_type: "neutral" }), /v must be 1/);
  await set({ v: 1, body_type: "neutral", hairstyle: "afro", skin_tone: "dark", hair_color: "red", chosen_at: "x", northstar: { ...FREE, hair: "h25d4-brown" } });
  await set({});

  // the helper: no arguments, immutable, not callable by anon
  const f = (await pg.query("SELECT provolatile, pronargs FROM pg_proc WHERE proname = 'northstar_catalogue'")).rows[0];
  assert.deepEqual(f, { provolatile: "i", pronargs: 0 });
  const priv = async (role) => (await pg.query("SELECT has_function_privilege($1, 'public.northstar_catalogue()', 'EXECUTE') AS p", [role])).rows[0].p;
  assert.equal(await priv("anon"), false);
  assert.equal(await priv("authenticated"), true);
  await pg.close();
});

test("D-393 pipeline: a new hairstyle group needs no hand-written SQL — the generated sync migration passes the drift rule and accepts the new id", async () => {
  // what the avatar pipeline does when an approved hairstyle group is exported from js/avatar-layers.js
  const L = await import("../../js/avatar-layers.js");
  const next = catalogueFrom({ ...L, NORTHSTAR_HAIRS_H25G9: { "h25x1-grey": { file: "x", label: "x" } } });
  const sql = catalogueMigrationSql(next, "D-999");
  // the drift test's own rule, applied to the generated file
  assert.ok(sql.includes("  SELECT " + catalogueSql(next) + "\n"), "the generated migration is what the drift test demands");
  assert.match(sql, /NOT APPLIED/);
  assert.doesNotMatch(sql.split("\n").filter((l) => !l.startsWith("--")).join("\n"), /\b(INSERT|UPDATE|DELETE|POLICY|ALTER|DROP)\b/, "nothing but the function and its grants");
  assert.throws(() => catalogueMigrationSql(next, "ny frisure"), /decision number/);
  // and it runs: after it, the new id is in the catalogue the trigger reads; before it, it is not (the release dependency)
  const pg = new PGlite();
  await pg.exec("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
  await pg.exec(catalogueMigrationSql(await northstarCatalogue(), "D-998"));
  const has = async (id) => (await pg.query("SELECT (public.northstar_catalogue() -> 'hair') ? $1 AS ok", [id])).rows[0].ok;
  assert.equal(await has("h25x1-grey"), false, "until the sync migration is applied the database refuses the new id");
  await pg.exec(sql);
  assert.equal(await has("h25x1-grey"), true);
  assert.equal(await has("standard"), true, "existing ids stay");
  await pg.close();
});
