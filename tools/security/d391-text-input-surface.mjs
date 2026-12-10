// D-391 enforcement: the database API surface that can RECEIVE text.
//
// Lærlig never lets a pupil send self-written text to another pupil (D-391). The only ways a client can put text
// into the database are (a) a function that takes a text/JSON argument and (b) a table write that RLS and the
// column grants allow. (b) is pinned per table by existing guards (e.g. profiles-self-update-columns-guard).
// This module computes (a) from the migrations: every function in schema public whose CURRENT signature (after all
// later CREATE OR REPLACE / DROP FUNCTION statements) takes an argument of a text-like type.
//
// tests/unit/d391-text-input-registry.test.mjs compares that surface with the reviewed registry
// tools/security/d391-text-input-registry.json. A NEW function that can receive text fails CI until a reviewer has
// classified it against D-391 — a ratchet on the real API surface, not a keyword search over variable names, so
// academic answer functions are recorded as the D-391 exception rather than blocked.
//
// BEHAVIOUR, NOT ONLY SIGNATURES. A function can change what it does without changing its name or arguments. Each current
// function therefore also carries `sha256`: a hash of its CURRENT definition (the newest CREATE statement, from the keyword to
// the end of its dollar-quoted body, whitespace-normalised). The registry pins that hash per reviewed function, so a later
// CREATE OR REPLACE of a registered function fails the test until the new body has been re-reviewed against D-391.
// The hash also covers every later GRANT/REVOKE ... ON FUNCTION and ALTER FUNCTION on that signature (who may execute it,
// SECURITY DEFINER, search_path), so widening EXECUTE to anon or switching to SECURITY DEFINER is a re-review too.
// NOT covered (stated in D-391): a change in a function a registered one CALLS, in a table or view it reads, or in RLS — those
// are guarded by their own tests (e.g. the D-392 contract allowlist, profiles column guards) and by review.
//
//   node tools/security/d391-text-input-surface.mjs            prints the current surface, one signature per line
//   node tools/security/d391-text-input-surface.mjs --hashes   prints "<signature>\t<sha256>\t<file>" for re-review
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");
const TEXT_LIKE = /^(text|varchar|character varying|char|character|bpchar|json|jsonb|citext|name)(\[\])?$/;

/** Removes -- line comments and block comments, leaving string literals and dollar-quoted bodies intact. */
export function stripSqlComments(sql) {
  let out = "";
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") { while (i < n && sql[i] !== "\n") i++; continue; }
    if (c === "/" && sql[i + 1] === "*") { const e = sql.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === "'") { const s = i; i++; while (i < n) { if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; } if (sql[i] === "'") { i++; break; } i++; } out += sql.slice(s, i); continue; }
    if (c === "$") {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const e = sql.indexOf(m[0], i + m[0].length);
        const end = e < 0 ? n : e + m[0].length;
        out += sql.slice(i, end);
        i = end;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** The text between the parenthesis at `open` and its match. */
function balanced(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") { depth--; if (depth === 0) return { inner: s.slice(open + 1, i), end: i }; }
  }
  return null;
}

function splitTop(s) {
  const parts = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

const MODES = new Set(["in", "out", "inout", "variadic"]);
const KNOWN_TYPE_START = /^(text|varchar|character|char|bpchar|json|jsonb|citext|name|uuid|int|integer|int2|int4|int8|smallint|bigint|numeric|decimal|real|double|float4|float8|boolean|bool|date|time|timestamp|timestamptz|interval|bytea|inet|regclass|regprocedure|oid|anyelement|record|public\.|auth\.)/i;

/** Argument types of one parameter list, normalised ("text", "jsonb", "uuid", "text[]", …); OUT params skipped. */
export function argTypes(paramList) {
  const out = [];
  for (const raw of splitTop(paramList)) {
    let p = raw.replace(/\s+DEFAULT\s+[\s\S]*$/i, "").replace(/\s*=\s*[\s\S]*$/, "").trim();
    if (!p) continue;
    let words = p.split(/\s+/);
    if (MODES.has(words[0].toLowerCase())) {
      if (words[0].toLowerCase() === "out") continue;
      words = words.slice(1);
    }
    // "name type" or just "type": the first word is a name unless it already looks like a type.
    if (words.length > 1 && !KNOWN_TYPE_START.test(words[0])) words = words.slice(1);
    let t = words.join(" ").toLowerCase().replace(/"/g, "").replace(/^pg_catalog\./, "");
    t = t.replace(/\(\s*\d+(\s*,\s*\d+)?\s*\)/, "").replace(/\s+\[\]/, "[]").trim();
    out.push(t);
  }
  return out;
}

const sig = (name, types) => `${name}(${types.join(", ")})`;

/** The CREATE statement's text from its keyword to the end of its dollar-quoted body (or the next ';'). */
export function definitionText(sql, from) {
  const as = /\bAS\s+(\$[A-Za-z0-9_]*\$)/gi;
  as.lastIndex = from;
  const m = as.exec(sql);
  const semi = sql.indexOf(";", from);
  if (m && (semi < 0 || m.index < semi || sql.slice(from, m.index).includes("("))) {
    const close = sql.indexOf(m[1], m.index + m[0].length);
    if (close > 0) return sql.slice(from, close + m[1].length);
  }
  return sql.slice(from, semi < 0 ? sql.length : semi);
}
export const definitionHash = (text) => createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);

// Statements that change who may run a function or how it runs, without re-creating it: GRANT/REVOKE ... ON FUNCTION and
// ALTER FUNCTION (SECURITY DEFINER, search_path, owner). PostgreSQL keeps them across CREATE OR REPLACE, so they belong to the
// function until it is dropped, and they are part of what a reviewer approved.
// A statement ends at ';' or, inside dynamic SQL of a DO block (EXECUTE $tag$ ... $tag$), at the closing dollar tag.
const PRIV_STMT = /\b(?:GRANT|REVOKE|ALTER\s+FUNCTION)\b[^;$]*/gi;
const FN_REF = /(?:"?public"?\.)"?([A-Za-z_][A-Za-z0-9_]*)"?\s*\(/gi;

/** Every current public function signature → { name, types, file, sha256, privileges }.
 *  sha256 covers the current definition AND every later GRANT/REVOKE/ALTER FUNCTION on that signature, so a change of body,
 *  of EXECUTE rights or of SECURITY DEFINER all change the hash. */
export function currentFunctions(dir = MIGRATIONS_DIR) {
  const files = readdirSync(dir).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  const fns = new Map();
  const stmt = /\b(CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION|DROP\s+FUNCTION(?:\s+IF\s+EXISTS)?)\s+((?:"?public"?\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?)\s*(\()?/gi;
  for (const f of files) {
    const sql = stripSqlComments(readFileSync(join(dir, f), "utf8"));
    // Function statements and privilege statements, in file order. Bodies are skipped so a GRANT written inside a function
    // body (dynamic SQL) is not mistaken for a top-level statement.
    const events = [];
    const bodies = [];
    for (const m of sql.matchAll(stmt)) {
      events.push({ at: m.index, kind: "fn", m });
      if (!/^DROP/i.test(m[1])) { const d = definitionText(sql, m.index); bodies.push([m.index, m.index + d.length]); }
    }
    for (const p of sql.matchAll(PRIV_STMT)) {
      if (!/\bFUNCTION\b/i.test(p[0])) continue;                         // GRANT ... ON TABLE etc. is not about functions
      if (bodies.some(([a, b]) => p.index > a && p.index < b)) continue;  // inside a body
      events.push({ at: p.index, kind: "priv", text: p[0] });
    }
    events.sort((x, y) => x.at - y.at);
    for (const e of events) {
      if (e.kind === "priv") {
        for (const r of e.text.matchAll(FN_REF)) {
          const b = balanced(e.text, r.index + r[0].length - 1);
          if (!b) continue;
          const key = sig(r[1].toLowerCase(), argTypes(b.inner));
          if (fns.has(key)) fns.get(key).privileges.push(e.text.replace(/\s+/g, " ").trim());
        }
        continue;
      }
      const m = e.m;
      const qualified = m[2].toLowerCase().replace(/"/g, "");
      if (qualified.includes(".") && !qualified.startsWith("public.")) continue;
      const name = m[3].toLowerCase();
      const isDrop = /^DROP/i.test(m[1]);
      if (!m[4]) { // DROP FUNCTION name; (no argument list) → every overload
        if (isDrop) for (const k of [...fns.keys()]) if (fns.get(k).name === name) fns.delete(k);
        continue;
      }
      const b = balanced(sql, m.index + m[0].length - 1);
      if (!b) continue;
      const types = argTypes(b.inner);
      const key = sig(name, types);
      if (isDrop) { fns.delete(key); continue; }
      const kept = fns.has(key) ? fns.get(key).privileges : [];   // CREATE OR REPLACE keeps grants and owner
      fns.set(key, { name, types, file: f, definition: definitionText(sql, m.index), privileges: kept });
    }
  }
  for (const v of fns.values()) {
    v.body_sha256 = definitionHash(v.definition);   // the definition alone (the only hash the registry held before 2026-12-04)
    v.sha256 = definitionHash(v.definition + "\n" + v.privileges.join("\n"));
    delete v.definition;
  }
  return fns;
}

/** The D-391 surface: current functions with at least one text-like argument. Sorted signatures. */
export function textInputSurface(dir = MIGRATIONS_DIR) {
  const out = [];
  for (const [key, v] of currentFunctions(dir)) if (v.types.some((t) => TEXT_LIKE.test(t))) out.push(key);
  return out.sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv[2] === "--hashes") {
    const fns = currentFunctions();
    // signature, body hash (registry "sha256"), source file, and the privilege statements (registry "privileges")
    for (const s of textInputSurface()) {
      const f = fns.get(s);
      console.log(`${s}\t${f.body_sha256}\t${f.file}\t${JSON.stringify(f.privileges)}`);
    }
  } else for (const s of textInputSurface()) console.log(s);
}
