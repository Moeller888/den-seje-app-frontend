// Versionsstempel i claim.mjs (ordre 2026-11-30, punkt C): en hashbekræftelse beviser ikke, at en session faktisk
// skriver sine låse med den fælles version. Hver skrivning registrerer derfor sha256 og sti for den claim.mjs, der
// skrev, og tidspunktet (= lastActivity). whois/list (describe) viser, om den seneste skrivning kom fra denne version,
// en anden stemplende version, eller en ældre version uden stempel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { claim, heartbeat, readClaim, claimFile, describe, writerState, writerIdentity } from "../../tools/agents/claim.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SELF = join(ROOT, "tools", "agents", "claim.mjs");
const SELF_SHA = createHash("sha256").update(readFileSync(SELF)).digest("hex");
const T0 = Date.parse("2026-11-30T16:00:00Z");
const B = "ops/some-work";
const tmp = () => mkdtempSync(join(tmpdir(), "laerlig-stamp-"));
const rewrite = (dir, branch, fn) => {
  const f = claimFile(dir, branch);
  writeFileSync(f, JSON.stringify(fn(JSON.parse(readFileSync(f, "utf8"))), null, 2) + "\n", "utf8");
};

// En "ældre" claim.mjs, afledt af den aktuelle ved at fjerne stemplingen (samme spredning af de eksisterende felter
// som de tidligere versioner). Kontrollerer, at netop de to stempelsteder blev fjernet, så testen ikke stille
// bliver meningsløs, hvis koden ændres.
async function stamplessCopy() {
  const d = tmp();
  mkdirSync(join(d, "tools", "agents"), { recursive: true });
  mkdirSync(join(d, "tools", "ci"), { recursive: true });
  copyFileSync(join(ROOT, "tools", "ci", "migration-versions.mjs"), join(d, "tools", "ci", "migration-versions.mjs"));
  const src = readFileSync(SELF, "utf8");
  const out = src.replace(", writer: stampOf(stamp) }", " }").replace(", writer: stampOf(iso) }", " }");
  assert.equal(src.length - out.length, ", writer: stampOf(stamp)".length + ", writer: stampOf(iso)".length, "begge stempelsteder skal findes og fjernes");
  writeFileSync(join(d, "tools", "agents", "claim.mjs"), out, "utf8");
  return { dir: d, mod: await import(pathToFileURL(join(d, "tools", "agents", "claim.mjs")).href) };
}

test("claim stempler låsen med denne fils sha256, sti og tidspunkt = lastActivity", () => {
  const dir = tmp();
  try {
    assert.equal(claim(dir, { branch: B, session: "A", task: "T" }, { now: T0 }).code, 0);
    const c = readClaim(dir, B);
    assert.equal(c.writer.sha256, SELF_SHA);
    assert.equal(c.writer.path, SELF);
    assert.equal(c.writer.at, c.lastActivity);
    assert.equal(writerIdentity().sha256, SELF_SHA);
    assert.equal(writerState(c).state, "ok");
    assert.match(describe(c, { now: T0 }), new RegExp(`skrevet af denne claim\\.mjs \\(${SELF_SHA.slice(0, 12)}\\)`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("heartbeat fornyer stemplet (at følger lastActivity)", () => {
  const dir = tmp();
  try {
    claim(dir, { branch: B, session: "A" }, { now: T0 });
    assert.equal(heartbeat(dir, { branch: B, session: "A", status: "x" }, { now: T0 + 60_000 }).code, 0);
    const c = readClaim(dir, B);
    assert.equal(c.lastActivity, new Date(T0 + 60_000).toISOString());
    assert.equal(c.writer.at, c.lastActivity);
    assert.equal(writerState(c).state, "ok");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("en ældre version, der skriver en stemplet lås, afsløres: stemplet passer ikke længere med lastActivity", async () => {
  const dir = tmp();
  const old = await stamplessCopy();
  try {
    claim(dir, { branch: B, session: "A" }, { now: T0 });
    assert.equal(old.mod.heartbeat(dir, { branch: B, session: "A", status: "fra gammel version" }, { now: T0 + 120_000 }).code, 0);
    const c = readClaim(dir, B);
    assert.equal(c.status, "fra gammel version");
    assert.equal(c.writer.at, new Date(T0).toISOString(), "den gamle version bevarer det gamle stempel");
    assert.equal(writerState(c).state, "seneste-skrivning-uden-stempel");
    assert.match(describe(c, { now: T0 + 120_000 }), /SENESTE SKRIVNING UDEN VERSIONSSTEMPEL/);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(old.dir, { recursive: true, force: true }); }
});

test("en lås oprettet af en ældre version har intet stempel og vises sådan", async () => {
  const dir = tmp();
  const old = await stamplessCopy();
  try {
    assert.equal(old.mod.claim(dir, { branch: B, session: "A" }, { now: T0 }).code, 0);
    const c = readClaim(dir, B);
    assert.equal(c.writer, undefined);
    assert.equal(writerState(c).state, "uden-stempel");
    assert.match(describe(c, { now: T0 }), /uden versionsstempel \(skrevet af en ældre claim\.mjs\)/);
    // Den aktuelle version stempler ved næste skrivning.
    heartbeat(dir, { branch: B, session: "A" }, { now: T0 + 1000 });
    assert.equal(writerState(readClaim(dir, B)).state, "ok");
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(old.dir, { recursive: true, force: true }); }
});

test("en anden stemplende kopi (andet indhold) vises med sin hash og sti", () => {
  const dir = tmp();
  try {
    claim(dir, { branch: B, session: "A" }, { now: T0 });
    rewrite(dir, B, (c) => ({ ...c, writer: { ...c.writer, sha256: "0".repeat(64), path: "C:\\andet\\claim.mjs" } }));
    const c = readClaim(dir, B);
    assert.equal(writerState(c).state, "anden-version");
    assert.match(describe(c, { now: T0 }), /SKREVET AF EN ANDEN claim\.mjs \(000000000000 fra C:\\andet\\claim\.mjs; denne er /);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("ugyldige stempler fejler lukket (aldrig 'ok')", () => {
  const base = { lastActivity: "2026-11-30T16:00:00.000Z" };
  for (const writer of [null, "tekst", 7, { sha256: SELF_SHA }, { sha256: SELF_SHA, at: "2026-11-30T15:00:00.000Z" }, { at: base.lastActivity }]) {
    assert.notEqual(writerState({ ...base, writer }).state, "ok", JSON.stringify(writer));
  }
  assert.notEqual(writerState({ ...base, writer: { sha256: SELF_SHA, at: base.lastActivity } }, { sha256: null }).state, "ok");
});

// Den rigtige forrige version (main 06e9440e, før #763) — kun hvis git-objektet findes (CI-checkout er shallow).
const OLD = "06e9440e8644636b77b543f4a5c805df5196ac40";
let oldSrc = null;
try {
  oldSrc = {
    claim: execFileSync("git", ["-C", ROOT, "show", `${OLD}:tools/agents/claim.mjs`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
    ci: execFileSync("git", ["-C", ROOT, "show", `${OLD}:tools/ci/migration-versions.mjs`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
  };
} catch { oldSrc = null; }
test("den rigtige forrige claim.mjs (06e9440e) afsløres ved heartbeat på en stemplet lås", { skip: oldSrc ? false : `git-objektet ${OLD.slice(0, 8)} findes ikke (shallow checkout)` }, async () => {
  const d = tmp();
  const dir = tmp();
  try {
    mkdirSync(join(d, "tools", "agents"), { recursive: true });
    mkdirSync(join(d, "tools", "ci"), { recursive: true });
    writeFileSync(join(d, "tools", "agents", "claim.mjs"), oldSrc.claim, "utf8");
    writeFileSync(join(d, "tools", "ci", "migration-versions.mjs"), oldSrc.ci, "utf8");
    assert.ok(existsSync(join(d, "tools", "agents", "claim.mjs")));
    const old = await import(pathToFileURL(join(d, "tools", "agents", "claim.mjs")).href);
    claim(dir, { branch: B, session: "A" }, { now: T0 });
    assert.equal(old.heartbeat(dir, { branch: B, session: "A", status: "06e9440e" }, { now: T0 + 5000 }).code, 0);
    assert.equal(writerState(readClaim(dir, B)).state, "seneste-skrivning-uden-stempel");
  } finally { rmSync(d, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
});
