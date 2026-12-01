// SEC-KEY-01 Q-06 — create-teacher on the shared key resolver, deployed FROM MAIN (offline,
// source-only: no network, no Supabase, no deploy).
//
// The runbook (docs/operations/sec-key-01-key-migration-runbook.md, Q-06) deploys create-teacher
// from a clean checkout of main. That is only safe while main's index.ts is EXACTLY the deployed
// v19 source plus the key-resolution lines. These tests make that a mechanical check:
//   (a) reverting ONLY the allow-listed resolver lines reproduces the deployed source byte for byte
//       (SHA-256 + length of the deployed file, ezbr 211d1834…, pinned in the runbook rollback table);
//   (b) negative controls: any other change — super_admin check, role written, status code — breaks it;
//   (c) main reads no legacy key variable and takes its privileged key from _shared/supabase-keys.ts;
//   (d) the access-control chain is intact (401 → super_admin-only 403 → createUser) and
//       verify_jwt stays false; deno.json is byte-identical to the deployed one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FN_DIR = join(REPO, "supabase", "functions", "create-teacher");
const INDEX = join(FN_DIR, "index.ts");
const DENO_JSON = join(FN_DIR, "deno.json");
const RESOLVER = join(REPO, "supabase", "functions", "_shared", "supabase-keys.ts");
const CONFIG = join(REPO, "supabase", "config.toml");

// Deployed create-teacher v19 (ezbr_sha256 211d183467f7cddc109241d0ed48e4793560ed6c70f079bc749c0db93cecbe57):
// byte-identical to git blobs supabase/functions/create-teacher/{index.ts,deno.json} @ dba08967.
const DEPLOYED_INDEX_SHA256 = "41c101c2be008a744ac1ff57258d9f7ce0f344ab780fb3390c2418b9d1add1e2";
const DEPLOYED_INDEX_BYTES = 2396;
const DEPLOYED_DENO_JSON_SHA256 = "776494746017e3d2b06d84933befb734499e53c2ef2e951566801b8cb65882ba";

const RESOLVER_IMPORT = 'import { serviceKey } from "../_shared/supabase-keys.ts";\n';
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

test("(a) main's create-teacher is the deployed v19 source plus ONLY the resolver lines", () => {
  const reverted = Buffer.from(revertToDeployed(text(INDEX)), "utf8");
  assert.equal(reverted.length, DEPLOYED_INDEX_BYTES, "byte length of the reconstructed deployed source");
  assert.equal(sha256(reverted), DEPLOYED_INDEX_SHA256, "reverting the key lines must reproduce the deployed file exactly");
});

test("(b) negative control: an access-control or behaviour change on main breaks the reproduction", () => {
  const src = text(INDEX);
  const mutations = [
    ['profile.role !== "super_admin"', 'profile.role !== "teacher"'], // teachers could create teachers
    ['role: "teacher"', 'role: "super_admin"'],                      // escalated role written
    ['"Unauthorized", { status: 401', '"Unauthorized", { status: 200'], // unauthenticated accepted
    ["email_confirm: true", "email_confirm: false"],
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
  assert.ok(existsSync(RESOLVER), "_shared/supabase-keys.ts must exist next to the function");
  assert.ok(/export function serviceKey\(/.test(text(RESOLVER)), "the resolver exports serviceKey()");
});

test("(c) negative control: the legacy-read matcher fires on the deployed form", () => {
  const legacy = revertToDeployed(text(INDEX));
  assert.equal(/Deno\.env\.get\(\s*["']SUPABASE_SERVICE_ROLE_KEY["']/.test(legacy), true);
});

test("(d) the access-control chain is intact, in order, verify_jwt stays false and deno.json is unchanged", () => {
  const src = text(INDEX);
  const order = [
    'req.headers.get("Authorization")',
    "supabase.auth.getUser(token)",
    'profile.role !== "super_admin"',
    "supabase.auth.admin.createUser(",
  ];
  let last = -1;
  for (const marker of order) {
    const at = src.indexOf(marker);
    assert.ok(at > last, `${marker} must exist and come after the previous check`);
    last = at;
  }
  assert.equal(occurrences(src, '"Unauthorized", { status: 401'), 2, "both 401 paths remain");
  assert.equal(occurrences(src, '"Forbidden", { status: 403'), 1, "the super_admin 403 remains");
  const block = text(CONFIG).match(/\[functions\.create-teacher\]([\s\S]*?)(?=\n\[|$)/);
  assert.ok(block, "config.toml has a [functions.create-teacher] block");
  assert.match(block[1], /^verify_jwt = false$/m, "verify_jwt must stay false (deployed value)");
  assert.equal(sha256(readFileSync(DENO_JSON)), DEPLOYED_DENO_JSON_SHA256, "deno.json is byte-identical to the deployed one");
});
