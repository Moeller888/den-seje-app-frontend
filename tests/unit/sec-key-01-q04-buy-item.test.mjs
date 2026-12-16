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
//   (c) main reads no legacy key variable and takes its public key from _shared/supabase-keys-strict.ts (no legacy fallback);
//   (d) the caller is still authenticated (forwarded JWT → auth.getUser → 401) and verify_jwt stays false;
//   (e) deno.json is the deployed one (modulo line endings) plus ONLY the pin lines (supabase-js +
//       the transitive iceberg-js range);
//   (f) supabase-js is pinned: the source keeps the deployed specifier `https://esm.sh/@supabase/supabase-js@2`
//       byte for byte, and deno.json remaps exactly that URL to an exact version, so the deploy AND the
//       rollback source (the reconstructed deployed file, deployed with this deno.json) resolve the same
//       client. Every remote specifier in both sources resolves to an exact x.y.z version.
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
const RESOLVER = join(REPO, "supabase", "functions", "_shared", "supabase-keys-strict.ts");
const CONFIG = join(REPO, "supabase", "config.toml");

// Deployed buy-item v39 (ezbr_sha256 5652ff58796070cb74cbd0c122b8f980629cbf454afd472e10d623c4eb0763ac):
// byte-identical to git blob supabase/functions/buy-item/index.ts @ 7e9a0b17 (runbook rollback table).
const DEPLOYED_INDEX_SHA256 = "ab1c544015d06f43209c18298168d2c127eb0bd5f3d929ebb488bd5627332762";
const DEPLOYED_INDEX_BYTES = 2668;
// Deployed deno.json is the same text with CRLF line endings (90 bytes); main's is LF (85 bytes).
const DEPLOYED_DENO_JSON_SHA256 = "199d42a93255f88b1f7567397cdcbf008d364e7a0bd664c581e1b84057b47af4";
const MAIN_DENO_JSON_SHA256 = "776494746017e3d2b06d84933befb734499e53c2ef2e951566801b8cb65882ba";

// supabase-js pin (H10 fase A, ejerbeslutning 2026-12-02): the same exact version as get-next-question
// (ejerbeslutning 2026-10-30, docs/operations/level-engine-rollout.md §3.1). The source keeps the
// floating specifier so it stays byte-identical to the deployed file; the import map pins it.
const FN_NAME = "buy-item";
const ROLLBACK_NAME = "deployed v39";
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
const PIN_LINE = `,\n    "${FLOATING_SUPABASE_JS}": "${PINNED_SUPABASE_JS}"` +
  Object.entries(TRANSITIVE_PINS).map(([from, to]) => `,\n    "${from}": "${to}"`).join("");

// The ONLY lines the migration may add or change, and what each one was in the deployed source.
const RESOLVER_IMPORT = 'import { publishableKey } from "../_shared/supabase-keys-strict.ts";\n';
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
  assert.ok(existsSync(RESOLVER), "_shared/supabase-keys-strict.ts must exist next to the function");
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

test("(e) deno.json is the deployed one (modulo line endings) plus ONLY the supabase-js pin line", () => {
  const main = readFileSync(DENO_JSON);
  assert.equal(main.includes(Buffer.from("\r")), false, "main's deno.json is LF");
  const src = main.toString("utf8");
  assert.equal(occurrences(src, PIN_LINE), 1, "the pin line must appear exactly once");
  const unpinnedJson = Buffer.from(src.replace(PIN_LINE, ""), "utf8");
  assert.equal(sha256(unpinnedJson), MAIN_DENO_JSON_SHA256, "without the pin line it is main's previous deno.json");
  const asCrlf = Buffer.from(unpinnedJson.toString("utf8").replace(/\n/g, "\r\n"), "utf8");
  assert.equal(sha256(asCrlf), DEPLOYED_DENO_JSON_SHA256, "with CRLF it is the deployed file");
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
