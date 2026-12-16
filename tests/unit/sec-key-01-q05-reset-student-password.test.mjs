// SEC-KEY-01 Q-05 — reset-student-password on the shared key resolver, deployed FROM MAIN
// (offline, source-only: no network, no Supabase, no deploy).
//
// The runbook (docs/operations/sec-key-01-key-migration-runbook.md, Q-05) deploys this function from
// a clean checkout of main. That is only safe while main's index.ts is EXACTLY the deployed v12
// source plus the key-resolution lines. These tests make that a mechanical check:
//   (a) reverting ONLY the allow-listed resolver lines reproduces the deployed source byte for byte
//       (SHA-256 + length of the deployed file, ezbr 66657345…, pinned in the runbook rollback table);
//   (b) negative controls: any other change — role check, ownership check, status code — breaks it;
//   (c) main reads no legacy key variable and takes its privileged key from _shared/supabase-keys-strict.ts (no legacy fallback);
//   (d) the access-control chain is intact (401 → teacher-only 403 → teacher_id ownership 403 → update)
//       and verify_jwt stays false;
//   (f) supabase-js is pinned: the source keeps the deployed specifier `https://esm.sh/@supabase/supabase-js@2`
//       byte for byte, and a new deno.json (pin only, referenced from config.toml) remaps exactly that URL
//       to an exact version, so the deploy AND the rollback source (the reconstructed deployed file,
//       deployed with this deno.json) resolve the same client. Every remote specifier in both sources
//       resolves to an exact x.y.z version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FN_DIR = join(REPO, "supabase", "functions", "reset-student-password");
const INDEX = join(FN_DIR, "index.ts");
const DENO_JSON = join(FN_DIR, "deno.json");
const RESOLVER = join(REPO, "supabase", "functions", "_shared", "supabase-keys-strict.ts");
const CONFIG = join(REPO, "supabase", "config.toml");

// Deployed reset-student-password v12 (ezbr_sha256 66657345170309068176d211ec55f7e9d9152b9d9e197a3bd13e11e6083e78aa):
// byte-identical to git blob supabase/functions/reset-student-password/index.ts @ 30e16336.
const DEPLOYED_INDEX_SHA256 = "041ad1e396ffc99c9ff5cf83441c170ab193ddb3841c8d064d4aed9f321e6f8c";
const DEPLOYED_INDEX_BYTES = 4113;

// supabase-js pin (H10 fase A, ejerbeslutning 2026-12-02): the same exact version as get-next-question
// (ejerbeslutning 2026-10-30, docs/operations/level-engine-rollout.md §3.1). The source keeps the
// floating specifier so it stays byte-identical to the deployed file; the import map pins it.
// Deployed v12 has no import map; deno.json is new and holds nothing but the pin.
const FN_NAME = "reset-student-password";
const ROLLBACK_NAME = "deployed v12";
const FLOATING_SUPABASE_JS = "https://esm.sh/@supabase/supabase-js@2";
const PINNED_SUPABASE_JS = "https://esm.sh/@supabase/supabase-js@2.118.0";
// Transitive pin (ejerbeslutning 2026-12-02, punkt 2): esm.sh's storage-js@2.118.0 build imports
// `/iceberg-js@^0.8.1?target=denonext` — a RANGE resolved by esm.sh at fetch time. The import map
// applies to every module in the graph, so this entry remaps exactly that specifier to 0.8.1.
// Offline this test can only prove the entry; that esm.sh still emits that specifier is checked
// online before deploy (`deno info --json` → `redirects` must be {}; see FASE-A-*.md).
const TRANSITIVE_PINS = {
  "https://esm.sh/iceberg-js@^0.8.1?target=denonext": "https://esm.sh/iceberg-js@0.8.1?target=denonext",
};
const PIN_ONLY_DENO_JSON = `{\n  "imports": {\n    "${FLOATING_SUPABASE_JS}": "${PINNED_SUPABASE_JS}"` +
  Object.entries(TRANSITIVE_PINS).map(([from, to]) => `,\n    "${from}": "${to}"`).join("") + `\n  }\n}\n`;

const RESOLVER_IMPORT = 'import { serviceKey } from "../_shared/supabase-keys-strict.ts";\n';
const RESOLVED_KEY = "const SUPABASE_SERVICE_ROLE_KEY = serviceKey()\n";
const LEGACY_KEY = 'const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!\n';

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const text = (p) => readFileSync(p, "utf8");

function occurrences(haystack, needle) {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

function revertToDeployed(src) {
  assert.equal(occurrences(src, RESOLVER_IMPORT), 1, "the resolver import must appear exactly once");
  assert.equal(occurrences(src, RESOLVED_KEY), 1, "serviceKey() must be assigned exactly once");
  return src.replace(RESOLVER_IMPORT, "").replace(RESOLVED_KEY, LEGACY_KEY);
}

test("(a) main's reset-student-password is the deployed v12 source plus ONLY the resolver lines", () => {
  const reverted = Buffer.from(revertToDeployed(text(INDEX)), "utf8");
  assert.equal(reverted.length, DEPLOYED_INDEX_BYTES, "byte length of the reconstructed deployed source");
  assert.equal(sha256(reverted), DEPLOYED_INDEX_SHA256, "reverting the key lines must reproduce the deployed file exactly");
});

test("(b) negative control: an access-control or behaviour change on main breaks the reproduction", () => {
  const src = text(INDEX);
  const mutations = [
    ['callerProfile.role !== "teacher"', 'callerProfile.role !== "student"'], // wrong role allowed
    ['.eq("teacher_id", user.id)', '.eq("id", user.id)'],                   // ownership check dropped
    ["status: 401", "status: 200"],                                          // unauthenticated accepted
    ["must_reset_password: true", "must_reset_password: false"],             // forced change lost
  ];
  for (const [from, to] of mutations) {
    assert.ok(src.includes(from), `fixture expects ${from} in main`);
    const mutated = Buffer.from(revertToDeployed(src.replace(from, to)), "utf8");
    assert.notEqual(sha256(mutated), DEPLOYED_INDEX_SHA256, `mutation ${from} → ${to} must be detected`);
  }
});

test("(b) negative control: a second resolver call or a missing import is refused, not reverted", () => {
  const src = text(INDEX);
  assert.throws(() => revertToDeployed(src.replace(RESOLVED_KEY, RESOLVED_KEY + RESOLVED_KEY)));
  assert.throws(() => revertToDeployed(src.replace(RESOLVER_IMPORT, "")));
});

test("(c) main reads no legacy key variable and takes its privileged key from the shared resolver", () => {
  const src = text(INDEX);
  assert.equal(/Deno\.env\.get\(\s*["']SUPABASE_(ANON_KEY|SERVICE_ROLE_KEY|SECRET_KEYS|PUBLISHABLE_KEYS)["']/.test(src), false,
    "no Supabase key variable may be read outside the resolver");
  assert.equal(/\boptionalServiceKey\s*\(/.test(src), false, "the throwing resolver is used, never the empty-string variant");
  assert.equal(/\b(publishableKey|optionalPublishableKey)\s*\(/.test(src), false, "no public key is introduced");
  assert.ok(existsSync(RESOLVER), "_shared/supabase-keys-strict.ts must exist next to the function");
  assert.ok(/export function serviceKey\(/.test(text(RESOLVER)), "the resolver exports serviceKey()");
});

test("(c) negative control: the legacy-read matcher fires on the deployed form", () => {
  const legacy = revertToDeployed(text(INDEX));
  assert.equal(/Deno\.env\.get\(\s*["']SUPABASE_SERVICE_ROLE_KEY["']/.test(legacy), true);
});

test("(d) the access-control chain is intact, in order, and verify_jwt stays false", () => {
  const src = text(INDEX);
  const order = [
    'req.headers.get("Authorization")',
    "supabase.auth.getUser(token)",
    'callerProfile.role !== "teacher"',
    '.eq("teacher_id", user.id)',
    "auth.admin.updateUserById(",
  ];
  let last = -1;
  for (const marker of order) {
    const at = src.indexOf(marker);
    assert.ok(at > last, `${marker} must exist and come after the previous check`);
    last = at;
  }
  assert.equal(occurrences(src, 'JSON.stringify({ error: "Unauthorized" })'), 2, "both 401 paths remain");
  assert.equal(occurrences(src, 'JSON.stringify({ error: "Forbidden" })'), 2, "both 403 paths remain");
  const block = text(CONFIG).match(/\[functions\.reset-student-password\]([\s\S]*?)(?=\n\[|$)/);
  assert.ok(block, "config.toml has a [functions.reset-student-password] block");
  assert.match(block[1], /^verify_jwt = false$/m, "verify_jwt must stay false (deployed value)");
});

test("(f) deno.json is new and holds ONLY the pins (supabase-js + transitive iceberg-js)", () => {
  assert.equal(text(DENO_JSON), PIN_ONLY_DENO_JSON, "deno.json is exactly the pin, LF");
});

// ---- (f) supabase-js pin ----
// Every static or dynamic specifier of a source, as written.
function specifiers(src) {
  const out = [];
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}
const EXACT = /@\d+\.\d+\.\d+(?=[/?]|$)/;
// The non-relative specifiers that do NOT resolve to an https URL with an exact x.y.z version under the import map.
function unpinned(src, imports) {
  return specifiers(src)
    .filter((s) => !s.startsWith("./") && !s.startsWith("../"))
    .map((s) => (Object.prototype.hasOwnProperty.call(imports, s) ? imports[s] : s))
    .filter((target) => !(/^https:\/\//.test(target) && EXACT.test(target)));
}
function importsOf(json) {
  const parsed = JSON.parse(json);
  assert.ok(parsed && typeof parsed === "object" && parsed.imports && typeof parsed.imports === "object", "deno.json has an imports object");
  return parsed.imports;
}

test("(f) supabase-js is pinned to an exact version for the deploy AND the rollback source", () => {
  const imports = importsOf(text(DENO_JSON));
  assert.equal(imports[FLOATING_SUPABASE_JS], PINNED_SUPABASE_JS, "deno.json remaps the floating URL to the exact version");
  assert.match(PINNED_SUPABASE_JS, EXACT);
  for (const [from, to] of Object.entries(TRANSITIVE_PINS)) {
    assert.equal(imports[from], to, `deno.json remaps the transitive ${from}`);
    assert.match(to, EXACT, `${to} is an exact version`);
    assert.doesNotMatch(from, EXACT, `${from} is the ranged specifier it replaces`);
  }
  const deploySrc = text(INDEX);
  const rollbackSrc = revertToDeployed(deploySrc);
  for (const [name, src] of [["deploy (main)", deploySrc], [`rollback (${ROLLBACK_NAME})`, rollbackSrc]]) {
    assert.equal(occurrences(src, `"${FLOATING_SUPABASE_JS}"`), 1, `${name}: the source keeps the deployed specifier byte for byte`);
    assert.deepEqual(unpinned(src, imports), [], `${name}: every remote specifier resolves to an exact version`);
  }
  // A ranged entry may stay in deno.json only while nothing imports it (it never enters the module graph).
  for (const [key, target] of Object.entries(imports)) {
    if (key === FLOATING_SUPABASE_JS) continue;
    assert.equal(specifiers(deploySrc).some((s) => s === key || s.startsWith(key + "/")), false,
      `index.ts imports nothing through the other import-map entry ${key} → ${target}`);
  }
  // The deploy uploads this deno.json as the import map.
  const block = text(CONFIG).match(new RegExp(`\\[functions\\.${FN_NAME}\\]([\\s\\S]*?)(?=\\n\\[|$)`));
  assert.ok(block, `config.toml has a [functions.${FN_NAME}] block`);
  assert.ok(block[1].split("\n").includes(`import_map = "./functions/${FN_NAME}/deno.json"`),
    "config.toml points the deploy at this deno.json");
});

test("(f) negative control: a missing, floating or ranged pin — or a new unpinned import — is detected", () => {
  const imports = importsOf(text(DENO_JSON));
  const src = text(INDEX);
  const without = { ...imports };
  delete without[FLOATING_SUPABASE_JS];
  assert.deepEqual(unpinned(src, without), [FLOATING_SUPABASE_JS], "without the mapping the floating specifier is reported");
  for (const bad of ["https://esm.sh/@supabase/supabase-js@2", "https://esm.sh/@supabase/supabase-js@^2.118.0", "https://esm.sh/@supabase/supabase-js@2.118", "npm:@supabase/supabase-js@2"]) {
    assert.equal(unpinned(src, { ...imports, [FLOATING_SUPABASE_JS]: bad }).length, 1, `${bad} is not an exact pin`);
  }
  const extra = 'import { z } from "https://esm.sh/zod@3";\n' + src;
  assert.deepEqual(unpinned(extra, imports), ["https://esm.sh/zod@3"], "a new floating import is reported");
});
