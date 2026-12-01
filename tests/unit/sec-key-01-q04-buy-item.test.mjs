// SEC-KEY-01 Q-04 — buy-item on the shared key resolver, deployed FROM MAIN (offline, source-only:
// no network, no Supabase, no deploy).
//
// The runbook (docs/operations/sec-key-01-key-migration-runbook.md, Q-04) deploys buy-item from a
// clean checkout of main. That is only safe while main's buy-item/index.ts is EXACTLY the deployed
// v39 source plus the key-resolution lines — otherwise a key migration would silently ship
// unrelated behaviour. These tests make that a mechanical check instead of a manual diff:
//   (a) reverting ONLY the allow-listed resolver lines reproduces the deployed source byte for byte
//       (SHA-256 + length of the deployed file, ezbr 5652ff58…, pinned in the runbook rollback table);
//   (b) negative controls: any other change — auth, status code, RPC — breaks that reproduction;
//   (c) main reads no legacy key variable and takes its public key from _shared/supabase-keys.ts;
//   (d) the caller is still authenticated (forwarded JWT → auth.getUser → 401) and verify_jwt stays false;
//   (e) deno.json differs from the deployed one only in line endings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FN_DIR = join(REPO, "supabase", "functions", "buy-item");
const INDEX = join(FN_DIR, "index.ts");
const DENO_JSON = join(FN_DIR, "deno.json");
const RESOLVER = join(REPO, "supabase", "functions", "_shared", "supabase-keys.ts");
const CONFIG = join(REPO, "supabase", "config.toml");

// Deployed buy-item v39 (ezbr_sha256 5652ff58796070cb74cbd0c122b8f980629cbf454afd472e10d623c4eb0763ac):
// byte-identical to git blob supabase/functions/buy-item/index.ts @ 7e9a0b17 (runbook rollback table).
const DEPLOYED_INDEX_SHA256 = "ab1c544015d06f43209c18298168d2c127eb0bd5f3d929ebb488bd5627332762";
const DEPLOYED_INDEX_BYTES = 2668;
// Deployed deno.json is the same text with CRLF line endings (90 bytes); main's is LF (85 bytes).
const DEPLOYED_DENO_JSON_SHA256 = "199d42a93255f88b1f7567397cdcbf008d364e7a0bd664c581e1b84057b47af4";
const MAIN_DENO_JSON_SHA256 = "776494746017e3d2b06d84933befb734499e53c2ef2e951566801b8cb65882ba";

// The ONLY lines the migration may add or change, and what each one was in the deployed source.
const RESOLVER_IMPORT = 'import { publishableKey } from "../_shared/supabase-keys.ts";\n';
const RESOLVED_KEY = "      publishableKey(),\n";
const LEGACY_KEY = '      Deno.env.get("SUPABASE_ANON_KEY")!,\n';

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const text = (p) => readFileSync(p, "utf8");

function occurrences(haystack, needle) {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

// Undo exactly the allow-listed key lines. Throws when they are not present exactly once, so a
// second resolver call or a moved import can never be "reverted" into a false match.
function revertToDeployed(src) {
  assert.equal(occurrences(src, RESOLVER_IMPORT), 1, "the resolver import must appear exactly once");
  assert.equal(occurrences(src, RESOLVED_KEY), 1, "publishableKey() must be called exactly once");
  return src.replace(RESOLVER_IMPORT, "").replace(RESOLVED_KEY, LEGACY_KEY);
}

test("(a) main's buy-item is the deployed v39 source plus ONLY the resolver lines", () => {
  const reverted = Buffer.from(revertToDeployed(text(INDEX)), "utf8");
  assert.equal(reverted.length, DEPLOYED_INDEX_BYTES, "byte length of the reconstructed deployed source");
  assert.equal(sha256(reverted), DEPLOYED_INDEX_SHA256, "reverting the key lines must reproduce the deployed file exactly");
});

test("(b) negative control: a business-logic change on main breaks the reproduction", () => {
  const src = text(INDEX);
  const mutations = [
    ["status: 401", "status: 200"],                                   // auth failure no longer rejected
    ['supabase.rpc("purchase_item"', 'supabase.rpc("purchase_item_v2"'], // different RPC
    ["if (authError || !user)", "if (!user)"],                       // weaker auth check
    ['"Access-Control-Allow-Origin": "*"', '"Access-Control-Allow-Origin": "https://example.invalid"'],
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

test("(c) main reads no legacy key variable and takes its public key from the shared resolver", () => {
  const src = text(INDEX);
  assert.equal(/Deno\.env\.get\(\s*["']SUPABASE_(ANON_KEY|SERVICE_ROLE_KEY|SECRET_KEYS|PUBLISHABLE_KEYS)["']/.test(src), false,
    "no Supabase key variable may be read outside the resolver");
  assert.equal(/\b(serviceKey|optionalServiceKey)\s*\(/.test(src), false, "buy-item must not gain a privileged key");
  assert.equal(/\boptionalPublishableKey\s*\(/.test(src), false, "the throwing resolver is used, never the empty-string variant");
  assert.ok(existsSync(RESOLVER), "_shared/supabase-keys.ts must exist next to the function");
  assert.ok(/export function publishableKey\(/.test(text(RESOLVER)), "the resolver exports publishableKey()");
});

test("(c) negative control: the legacy-read matcher fires on the deployed form", () => {
  const legacy = revertToDeployed(text(INDEX));
  assert.equal(/Deno\.env\.get\(\s*["']SUPABASE_ANON_KEY["']/.test(legacy), true);
});

test("(d) the caller is still authenticated and verify_jwt stays false", () => {
  const src = text(INDEX);
  assert.ok(src.includes('headers: { Authorization: req.headers.get("Authorization")! }'), "the caller's JWT is forwarded");
  assert.ok(src.includes("await supabase.auth.getUser()"), "the user is resolved from the forwarded JWT");
  assert.ok(/if \(authError \|\| !user\) \{\s*return new Response\(JSON\.stringify\(\{ error: "Unauthorized" \}\), \{\s*status: 401/.test(src),
    "an unauthenticated caller gets 401 before any purchase");
  assert.ok(src.indexOf("auth.getUser()") < src.indexOf('rpc("purchase_item"'), "auth precedes the purchase RPC");
  // The resolver is called inside the try block, as the legacy read was: a missing key is a 500
  // "Unexpected error" per request, exactly as before — not a boot failure.
  assert.ok(src.indexOf("try {") < src.indexOf("publishableKey()"), "the key is resolved inside the handler's try block");
  const block = text(CONFIG).match(/\[functions\.buy-item\]([\s\S]*?)(?=\n\[)/);
  assert.ok(block, "config.toml has a [functions.buy-item] block");
  assert.match(block[1], /^verify_jwt = false$/m, "verify_jwt must stay false (deployed value)");
});

test("(e) deno.json differs from the deployed bundle only in line endings", () => {
  const main = readFileSync(DENO_JSON);
  assert.equal(sha256(main), MAIN_DENO_JSON_SHA256);
  assert.equal(main.includes(Buffer.from("\r")), false, "main's deno.json is LF");
  const asCrlf = Buffer.from(main.toString("utf8").replace(/\n/g, "\r\n"), "utf8");
  assert.equal(sha256(asCrlf), DEPLOYED_DENO_JSON_SHA256, "with CRLF it is the deployed file");
});
