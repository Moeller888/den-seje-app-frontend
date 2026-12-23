// SEC-KEY-01 T1 — regression guard for the six migrated Edge Functions (offline, source-only:
// no network, no Supabase, no deploy, no real key; every key below is a fabricated test string).
//
// The six are deployed one by one FROM MAIN. A later deploy must not quietly undo the migration, so
// this file pins, per function, what such a deploy has to keep:
//   (a) the key source: five functions use _shared/supabase-keys-strict.ts (new keys only, no
//       legacy fallback); request-password-help stays on the shared resolver (its deployable source is
//       tools/production/edge-patches/request-password-help, pinned by request-password-help-keys-patch);
//   (b) verify_jwt in supabase/config.toml is the live value (table below);
//   (c) supabase-js (and its transitive iceberg-js range, and Sentry where the function is monitored)
//       is pinned by the function's own deno.json, registered as its import_map in config.toml;
//   (d) the in-function authentication and authorisation checks are still there;
//   (e) the monitoring wrapper (withObservability) is still there where it was;
//   (f) the strict module itself: reads only the two bundle variables, fails closed when a bundle is
//       missing or broken (also when a legacy variable IS set), and logs one fixed line, never a key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FN = (name, file = "index.ts") => join(REPO, "supabase", "functions", name, file);
const STRICT = join(REPO, "supabase", "functions", "_shared", "supabase-keys-strict.ts");
const CONFIG = join(REPO, "supabase", "config.toml");
const text = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const SUPABASE_JS = ["https://esm.sh/@supabase/supabase-js@2", "https://esm.sh/@supabase/supabase-js@2.118.0"];
const ICEBERG = ["https://esm.sh/iceberg-js@^0.8.1?target=denonext", "https://esm.sh/iceberg-js@0.8.1?target=denonext"];
const SENTRY = ["https://esm.sh/@sentry/deno@8", "https://esm.sh/@sentry/deno@8.55.2"];

// The live verify_jwt values (list_edge_functions, 2026-12-16) and the checks that must survive.
const SIX = {
  "get-reviewed-answers": {
    verifyJwt: false, resolver: "strict", monitored: true,
    auth: [/await supabaseUser\.auth\.getUser\(\)/, /status: 401/, /\.eq\("student_id", user\.id\)/],
  },
  "equip-avatar": {
    verifyJwt: false, resolver: "strict", monitored: false,
    auth: [/await supabaseUser\.auth\.getUser\(\)/, /status: 401/, /\.from\("user_items"\)\s*\.select\("id"\)\s*\.eq\("user_id", userId\)/,
      /"Item not owned"/, /safeItem\.type !== "avatar"/, /\.update\(\{ active_avatar: item_id \}\)\s*\.eq\("id", userId\)/],
  },
  "create-teacher": {
    verifyJwt: false, resolver: "strict", monitored: false,
    auth: [/supabase\.auth\.getUser\(token\)/, /profile\.role !== "super_admin"/, /"Forbidden", \{ status: 403/],
  },
  "reset-student-password": {
    verifyJwt: false, resolver: "strict", monitored: false,
    auth: [/supabase\.auth\.getUser\(token\)/, /callerProfile\.role !== "teacher"/, /\.eq\("teacher_id", user\.id\)/, /\.eq\("role", "student"\)/],
  },
  "buy-item": {
    verifyJwt: false, resolver: "strict", monitored: false,
    auth: [/await supabase\.auth\.getUser\(\)/, /status: 401/, /supabase\.rpc\("purchase_item"/],
  },
  "request-password-help": {
    verifyJwt: true, resolver: "shared", monitored: true,
    auth: [/createHandler\(/],
  },
};

function configBlock(name) {
  const src = text(CONFIG);
  const start = src.indexOf(`[functions.${name}]\n`);
  assert.notEqual(start, -1, `config.toml has no [functions.${name}] block`);
  const next = src.indexOf("\n[", start + 1);
  return src.slice(start, next === -1 ? undefined : next);
}

for (const [name, spec] of Object.entries(SIX)) {
  test(`${name}: key source is the ${spec.resolver} resolver and no legacy variable is read`, () => {
    const src = text(FN(name));
    assert.doesNotMatch(src, /Deno\.env\.get\(\s*["']SUPABASE_(ANON_KEY|SERVICE_ROLE_KEY)["']\s*\)/, "a legacy key variable is read directly");
    if (spec.resolver === "strict") {
      assert.match(src, /from "\.\.\/_shared\/supabase-keys-strict\.ts";/, "must import the strict module");
      assert.doesNotMatch(src, /from "\.\.\/_shared\/supabase-keys\.ts"/, "must not import the resolver with the legacy fallback");
    } else {
      assert.match(src, /from "\.\.\/_shared\/supabase-keys\.ts";/);
    }
  });

  test(`${name}: verify_jwt stays ${spec.verifyJwt} and the import map is registered`, () => {
    const block = configBlock(name);
    assert.match(block, new RegExp(`\\nverify_jwt = ${spec.verifyJwt}\\n`), `verify_jwt must stay ${spec.verifyJwt}`);
    assert.equal((block.match(/\nverify_jwt = /g) ?? []).length, 1, "exactly one verify_jwt line");
    assert.match(block, new RegExp(`\\nimport_map = "\\./functions/${name}/deno\\.json"\\n`), "deno.json must be the function's import map");
  });

  test(`${name}: supabase-js is pinned to an exact version (plus the transitive and Sentry pins)`, () => {
    const imports = JSON.parse(text(FN(name, "deno.json"))).imports ?? {};
    assert.equal(imports[SUPABASE_JS[0]], SUPABASE_JS[1], "supabase-js pin");
    assert.equal(imports[ICEBERG[0]], ICEBERG[1], "iceberg-js transitive pin");
    if (spec.monitored) assert.equal(imports[SENTRY[0]], SENTRY[1], "Sentry SDK pin (monitoring.ts imports it on demand)");
    for (const [from, to] of Object.entries(imports)) {
      if (from.startsWith("https://")) assert.match(to, /@\d+\.\d+\.\d+(\?|$)/, `${from} must map to an exact x.y.z version`);
    }
    // Every esm.sh specifier the entry file imports is either exact or remapped to an exact version.
    for (const [, spec2] of text(FN(name)).matchAll(/from "(https:\/\/esm\.sh\/[^"]+)"/g)) {
      assert.ok(/@\d+\.\d+\.\d+/.test(spec2) || imports[spec2], `${spec2} is neither exact nor pinned`);
    }
  });

  test(`${name}: the in-function authentication and authorisation checks are intact`, () => {
    const src = text(FN(name));
    for (const re of spec.auth) assert.match(src, re);
  });

  test(`${name}: monitoring is ${spec.monitored ? "kept" : "not expected"}`, () => {
    const src = text(FN(name));
    if (spec.monitored) {
      assert.match(src, /import \{ withObservability \} from "\.\.\/_shared\/monitoring\.ts";/);
      assert.match(src, new RegExp(`withObservability\\("${name}"`), "the handler must stay wrapped");
    }
  });
}

test("equip-avatar authenticates the caller before the privileged client exists", () => {
  const src = text(FN("equip-avatar"));
  const auth = src.indexOf("auth.getUser()");
  const unauthorized = src.indexOf('"Unauthorized"');
  const privileged = src.indexOf("serviceKey()");
  assert.ok(auth > 0 && unauthorized > auth && privileged > unauthorized, "getUser → 401 must come before serviceKey()");
});

test("the deployable request-password-help package is pinned like main", () => {
  const main = JSON.parse(text(FN("request-password-help", "deno.json")));
  const pkg = JSON.parse(text(join(REPO, "tools", "production", "edge-patches", "request-password-help", "patched", "functions", "request-password-help", "deno.json")));
  assert.deepEqual(main, pkg);
});

// ---- (f) the strict module ----
test("strict module: source reads only the two bundle variables", () => {
  const src = text(STRICT);
  const reads = [...src.matchAll(/Deno\.env\.get\(\s*["']([A-Z_]+)["']\s*\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(reads, ["SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_SECRET_KEYS"]);
  assert.doesNotMatch(src, /legacy-(anon|service-role)/, "the strict module never yields a legacy source");
  assert.match(src, /\[supabase-keys-strict\] source=\$\{source\}/, "the verification line must be greppable");
});

let importCounter = 0;
async function loadStrict(env) {
  const reads = [];
  const logs = [];
  globalThis.Deno = { env: { get: (k) => { reads.push(k); return env[k]; } } };
  const origLog = console.log;
  console.log = (...a) => logs.push(a.join(" "));
  try {
    const mod = await import(pathToFileURL(STRICT).href + `?t1=${++importCounter}`);
    return { mod, reads, logs, restore: () => { console.log = origLog; } };
  } catch (e) {
    console.log = origLog;
    throw e;
  }
}

const NEW_SECRET = ["sb", "secret", "TESTONLY0000000000000"].join("_");
const NEW_PUBLISHABLE = ["sb", "publishable", "TESTONLY000000000000"].join("_");
const LEGACY = ["eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", "sig"].join(".");

test("strict module: uses the bundles and logs only the fixed source word", async () => {
  const { mod, logs, restore } = await loadStrict({
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: NEW_SECRET }),
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: NEW_PUBLISHABLE }),
    SUPABASE_SERVICE_ROLE_KEY: LEGACY,
    SUPABASE_ANON_KEY: LEGACY,
  });
  try {
    assert.equal(mod.serviceKey(), NEW_SECRET);
    assert.equal(mod.publishableKey(), NEW_PUBLISHABLE);
    mod.serviceKey();
    assert.deepEqual(logs, ["[supabase-keys-strict] source=secret-keys", "[supabase-keys-strict] source=publishable-keys"]);
  } finally { restore(); }
});

test("strict module: a missing bundle fails closed and the legacy variable is never even read", async () => {
  const { mod, reads, logs, restore } = await loadStrict({ SUPABASE_SERVICE_ROLE_KEY: LEGACY, SUPABASE_ANON_KEY: LEGACY });
  try {
    assert.throws(() => mod.serviceKey(), /SUPABASE_SECRET_KEYS is not set/);
    assert.throws(() => mod.publishableKey(), /SUPABASE_PUBLISHABLE_KEYS is not set/);
    assert.ok(!reads.includes("SUPABASE_SERVICE_ROLE_KEY") && !reads.includes("SUPABASE_ANON_KEY"), `legacy read: ${reads}`);
    assert.deepEqual(logs, [], "nothing is logged when no key is chosen");
  } finally { restore(); }
});

test("strict module: a present but broken bundle is refused, never replaced by the legacy key", async () => {
  const { mod, restore } = await loadStrict({
    SUPABASE_SECRET_KEYS: "{not json", SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ other: NEW_PUBLISHABLE }),
    SUPABASE_SERVICE_ROLE_KEY: LEGACY, SUPABASE_ANON_KEY: LEGACY,
  });
  try {
    assert.throws(() => mod.serviceKey(), /not valid JSON/);
    assert.throws(() => mod.publishableKey(), /no usable key/);
    for (const blank of ["", "   "]) {
      const again = await loadStrict({ SUPABASE_SECRET_KEYS: blank, SUPABASE_SERVICE_ROLE_KEY: LEGACY });
      try { assert.throws(() => again.mod.serviceKey(), /is not set/); } finally { again.restore(); }
    }
  } finally { restore(); }
});

test("strict module: an error message never carries key material", async () => {
  const { mod, restore } = await loadStrict({ SUPABASE_SECRET_KEYS: JSON.stringify({ other: NEW_SECRET }), SUPABASE_SERVICE_ROLE_KEY: LEGACY });
  try {
    let message = "";
    try { mod.serviceKey(); } catch (e) { message = String(e?.message ?? e); }
    assert.ok(message.length > 0);
    assert.ok(!message.includes(NEW_SECRET) && !message.includes(LEGACY), "the key must not appear in the error");
  } finally { restore(); }
});
