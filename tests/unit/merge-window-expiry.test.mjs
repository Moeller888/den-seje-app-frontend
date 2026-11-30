// Mergevinduets tidsgrænse (tools/agents/claim.mjs): eksplicit åbning og udløb, højst 2 timer, heartbeat og
// fornyet claim forlænger aldrig, et udløbet vindue er ingen mergeautorisation, og ingen overtager det.
// Alt kører i midlertidige mapper med et fast ur; intet rører de rigtige låse eller GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXIT, WINDOW_MAX_MINUTES, claim, heartbeat, release, readClaim, claimFile, describe, windowState, windowCheck, main,
  isWindowBranch,
} from "../../tools/agents/claim.mjs";

const T0 = Date.parse("2026-11-30T08:00:00Z");
const MIN = 60_000;
const W = "merge-window/main";
const tmp = () => mkdtempSync(join(tmpdir(), "laerlig-window-"));
const dirsOf = (dir) => ({ shared: dir, legacy: null });
const open = (dir, { session = "A", pr = "753", now = T0, windowMinutes } = {}) =>
  claim(dir, { branch: W, session, task: "MERGE-753", purpose: "p", pr, windowMinutes }, { now });
const raw = (dir) => readFileSync(claimFile(dir, W), "utf8");

test("the window is limited to 2 hours", () => {
  assert.equal(WINDOW_MAX_MINUTES, 120);
  assert.ok(isWindowBranch("merge-window/main"));
  for (const b of ["main", "merge-window/", "merge-window/a/b", "ops/merge-window/main", "merge-window/../x"]) assert.equal(isWindowBranch(b), false, b);
});

test("claim records the opening and the expiry explicitly; the default and maximum is 120 min", () => {
  const dir = tmp();
  try {
    const r = open(dir);
    assert.equal(r.code, EXIT.OK);
    const c = readClaim(dir, W);
    assert.equal(c.windowOpenedAt, "2026-11-30T08:00:00.000Z");
    assert.equal(c.windowOpenedAt, c.createdAt);
    assert.equal(c.windowExpiresAt, "2026-11-30T10:00:00.000Z");
    assert.equal(c.pr, "753");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a shorter window may be chosen; longer, zero, fractional or non-numeric durations are refused", () => {
  const dir = tmp();
  try {
    open(dir, { windowMinutes: "30" });
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T08:30:00.000Z");
    for (const bad of ["121", "0", "-5", "1.5", "abc", "1e3", ""]) {
      const d2 = tmp();
      try { assert.throws(() => open(d2, { windowMinutes: bad }), /--window-minutes skal være et heltal fra 1 til 120/, bad); }
      finally { rmSync(d2, { recursive: true, force: true }); }
    }
    assert.throws(() => claim(dir, { branch: "ops/x", session: "A", task: "T", purpose: "p", windowMinutes: "30" }, { now: T0 }), /gælder kun mergevinduer/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a merge window requires the PR number", () => {
  const dir = tmp();
  try {
    for (const pr of [undefined, "", "0", "abc", "75.3"]) {
      assert.throws(() => claim(dir, { branch: W, session: "A", task: "T", purpose: "p", pr }, { now: T0 }), /kræver --pr/, String(pr));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("heartbeat never extends the expiry — not even one minute before it", () => {
  const dir = tmp();
  try {
    open(dir);
    for (const m of [1, 60, 119]) {
      const r = heartbeat(dir, { branch: W, session: "A", status: `hb ${m}` }, { now: T0 + m * MIN });
      assert.equal(r.code, EXIT.OK);
      const c = readClaim(dir, W);
      assert.equal(c.windowOpenedAt, "2026-11-30T08:00:00.000Z");
      assert.equal(c.windowExpiresAt, "2026-11-30T10:00:00.000Z");
      assert.equal(c.lastActivity, new Date(T0 + m * MIN).toISOString(), "the activity time moves, the window does not");
    }
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + 120 * MIN }).code, EXIT.WINDOW_EXPIRED, "after heartbeats the original expiry still applies");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a renewed claim by the same session keeps the window; it cannot move it to another PR", () => {
  const dir = tmp();
  try {
    open(dir);
    assert.equal(open(dir, { now: T0 + 90 * MIN }).code, EXIT.OK);
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    assert.equal(open(dir, { now: T0 + 90 * MIN, windowMinutes: "120" }).code, EXIT.OK, "asking for 120 min again changes nothing");
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    const before = raw(dir);
    assert.equal(open(dir, { pr: "759", now: T0 + 10 * MIN }).code, EXIT.WINDOW_INVALID);
    assert.equal(heartbeat(dir, { branch: W, session: "A", pr: "759" }, { now: T0 + 10 * MIN }).code, EXIT.WINDOW_INVALID);
    assert.equal(raw(dir), before, "a refused re-targeting writes nothing");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an expired window is no merge authorisation; it is not renewed, not taken over, and released only by its owner", () => {
  const dir = tmp();
  try {
    open(dir);
    const ok = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + 119 * MIN });
    assert.equal(ok.code, EXIT.OK);
    assert.match(ok.reason, /1 min tilbage/);
    for (const m of [120, 121, 84 * 60]) {
      const r = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + m * MIN });
      assert.equal(r.code, EXIT.WINDOW_EXPIRED, `${m} min`);
      assert.match(r.reason, /udløbet 2026-11-30T10:00:00.000Z — ikke gyldigt som mergeautorisation/);
    }
    const before = raw(dir);
    const later = T0 + 3 * 60 * MIN;
    assert.equal(open(dir, { now: later }).code, EXIT.WINDOW_EXPIRED, "the owner cannot silently renew an expired window");
    assert.equal(open(dir, { session: "B", now: later }).code, EXIT.OWNED_BY_OTHER, "another session cannot take it over");
    assert.equal(release(dir, { branch: W, session: "B" }).code, EXIT.OWNED_BY_OTHER, "nor release it");
    assert.equal(raw(dir), before, "nothing was written");
    assert.match(describe(readClaim(dir, W), { now: later }), /VINDUE UDLØBET 2026-11-30T10:00:00.000Z — ingen mergeautorisation; frigiv og reservér på ny/);
    assert.equal(heartbeat(dir, { branch: W, session: "A", status: "IKKE MERGET" }, { now: later }).code, EXIT.OK, "the owner may still record a status");
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    assert.equal(release(dir, { branch: W, session: "A" }).code, EXIT.OK);
    assert.equal(open(dir, { now: later }).code, EXIT.OK, "a new reservation opens a new, explicit window");
    assert.equal(readClaim(dir, W).windowOpenedAt, new Date(later).toISOString());
    assert.equal(readClaim(dir, W).windowExpiresAt, new Date(later + 120 * MIN).toISOString());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("window-check fails closed: no window, another PR, an old lock without times, and contradictory times", () => {
  const dir = tmp();
  try {
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 }).code, EXIT.UNCLAIMED);
    assert.equal(windowCheck(dirsOf(dir), { branch: "ops/x", pr: "753" }, { now: T0 }).code, EXIT.WINDOW_INVALID);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "07" }, { now: T0 }).code, EXIT.USAGE);
    open(dir);
    const other = windowCheck(dirsOf(dir), { branch: W, pr: "759" }, { now: T0 + MIN });
    assert.equal(other.code, EXIT.WINDOW_INVALID);
    assert.match(other.reason, /reserveret til PR #753, ikke #759/);
    const base = readClaim(dir, W);
    const write = (o) => writeFileSync(claimFile(dir, W), JSON.stringify(o));
    for (const [patch, why] of [
      [(c) => { delete c.windowOpenedAt; delete c.windowExpiresAt; }, /intet registreret åbnings- og udløbstidspunkt/],
      [(c) => { delete c.windowExpiresAt; }, /intet registreret/],
      [(c) => { c.windowExpiresAt = "snart"; }, /intet registreret/],
      [(c) => { c.windowExpiresAt = "2026-11-30T11:00:00.001Z"; }, /længere end 120 min/],
      [(c) => { c.windowExpiresAt = c.windowOpenedAt; }, /udløbet ligger ikke efter åbningen/],
      [(c) => { c.windowOpenedAt = "2026-11-30T09:00:00.000Z"; c.windowExpiresAt = "2026-11-30T10:00:00.000Z"; }, /åbningstidspunktet ligger i fremtiden/],
    ]) {
      const c = structuredClone(base);
      patch(c);
      write(c);
      const r = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + MIN });
      assert.equal(r.code, EXIT.WINDOW_INVALID, String(why));
      assert.match(r.reason, why);
      assert.equal(windowState(c, { now: T0 + MIN }).valid, false);
      assert.match(describe(c, { now: T0 + MIN }), /VINDUE UGYLDIGT/);
    }
    write(base);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + MIN }).code, EXIT.OK, "the unmodified lock is valid again");
    assert.match(describe(base, { now: T0 + MIN }), /vindue åbnet 2026-11-30T08:00:00.000Z, udløber 2026-11-30T10:00:00.000Z \(119 min tilbage\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an old merge-window lock (from before the time limit) is not renewed into a valid window", () => {
  const dir = tmp();
  try {
    mkdirSync(dir, { recursive: true });
    const legacy = { schema: 1, branch: W, session: "A", createdAt: new Date(T0).toISOString(), lastActivity: new Date(T0).toISOString(), task: "MERGE-753", pr: "753" };
    writeFileSync(claimFile(dir, W), JSON.stringify(legacy));
    assert.equal(open(dir, { now: T0 + MIN }).code, EXIT.WINDOW_INVALID);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + MIN }).code, EXIT.WINDOW_INVALID);
    assert.equal(readClaim(dir, W).windowExpiresAt, undefined, "nothing was added to the old lock");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI: window-check needs no session and writes nothing; --window-minutes only on claim", async () => {
  const dir = tmp();
  const log = [];
  const io = { env: { LAERLIG_CLAIMS_DIR: dir }, cwd: dir, out: (s) => log.push(s), err: (s) => log.push(s) };
  const withSession = { ...io, env: { ...io.env, CLAUDE_CODE_SESSION_ID: "A" } };
  try {
    assert.equal(await main(["window-check", "--branch", W, "--pr", "753"], io), EXIT.UNCLAIMED);
    assert.equal(await main(["window-check", "--branch", W], io), EXIT.USAGE, "--pr is required");
    assert.equal(await main(["claim", "--branch", W, "--task", "M", "--purpose", "p"], withSession), EXIT.USAGE, "a window needs --pr");
    assert.equal(await main(["claim", "--branch", W, "--task", "M", "--purpose", "p", "--pr", "753", "--window-minutes", "500"], withSession), EXIT.USAGE);
    assert.equal(await main(["claim", "--branch", W, "--task", "M", "--purpose", "p", "--pr", "753", "--window-minutes", "45"], withSession), EXIT.OK);
    const before = raw(dir);
    assert.equal(await main(["window-check", "--branch", W, "--pr", "753"], io), EXIT.OK);
    assert.ok(log.at(-1).startsWith("window-check: ok — gyldigt mergevindue for PR #753"), log.at(-1));
    assert.equal(await main(["window-check", "--branch", W, "--pr", "759"], io), EXIT.WINDOW_INVALID);
    assert.equal(raw(dir), before, "window-check writes nothing");
    assert.equal(await main(["heartbeat", "--branch", W, "--window-minutes", "120"], withSession), EXIT.USAGE, "heartbeat cannot set a duration");
    assert.equal(await main(["claim", "--branch", W, "--task", "M", "--purpose", "p", "--pr", "759"], withSession), EXIT.WINDOW_INVALID);
    assert.match(log.at(-1), /reserveret til PR #753; en anden PR kræver frigivelse og ny reservation/);
    assert.equal(raw(dir), before);
    const c = JSON.parse(before);
    assert.equal(Date.parse(c.windowExpiresAt) - Date.parse(c.windowOpenedAt), 45 * MIN);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("windowPr is written once: an older claim.mjs that changes `pr` makes the window invalid instead of moving it", () => {
  const dir = tmp();
  try {
    open(dir);
    const c = readClaim(dir, W);
    assert.equal(c.windowPr, "753");
    // What an older tool version does on `claim --pr 759` / `heartbeat --pr 759`: it rewrites `pr`, keeps the rest.
    writeFileSync(claimFile(dir, W), JSON.stringify({ ...c, pr: "759" }));
    for (const pr of ["759", "753"]) {
      const r = windowCheck(dirsOf(dir), { branch: W, pr }, { now: T0 + MIN });
      assert.equal(r.code, EXIT.WINDOW_INVALID, pr);
      assert.match(r.reason, /PR-feltet er ændret efter reservationen \(reserveret til #753, nu #759\)/);
    }
    writeFileSync(claimFile(dir, W), JSON.stringify({ ...c, windowPr: undefined }));
    assert.match(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + MIN }).reason, /intet registreret PR-nummer for vinduet/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("system clock: set back after the reservation is refused; set forward only ends the window earlier", () => {
  const dir = tmp();
  try {
    open(dir);
    const back = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 - 10 * MIN });
    assert.equal(back.code, EXIT.WINDOW_INVALID);
    assert.match(back.reason, /uret er stillet tilbage siden reservationen/);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 - 4 * MIN }).code, EXIT.OK,
      "within the 5-minute tolerance the absolute expiry still applies (at most 5 min of extra real time)");
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, { now: T0 + 121 * MIN }).code, EXIT.WINDOW_EXPIRED);
    assert.equal(heartbeat(dir, { branch: W, session: "A" }, { now: T0 - 60 * MIN }).code, EXIT.OK, "a heartbeat under a wrong clock records activity…");
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z", "…but never moves the window");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("release deletes only the lock it checked: a new reservation made in between survives", () => {
  const dir = tmp();
  try {
    // Another session reserves after a human removed A's stale lock, while A's release is in flight.
    open(dir);
    let fresh;
    const r = release(dir, { branch: W, session: "A" }, { afterCheck: () => {
      rmSync(claimFile(dir, W));
      open(dir, { session: "B", pr: "762", now: T0 + 5 * MIN });
      fresh = raw(dir);
    } });
    assert.equal(r.code, EXIT.OWNED_BY_OTHER);
    assert.match(r.reason, /udskiftet mellem kontrol og frigivelse/);
    assert.equal(raw(dir), fresh, "B's reservation is back, byte for byte");
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "762" }, { now: T0 + 6 * MIN }).code, EXIT.OK);
    // A delayed second release by the SAME session must not remove that session's newer reservation.
    rmSync(claimFile(dir, W));
    open(dir);
    const again = release(dir, { branch: W, session: "A" }, { afterCheck: () => {
      rmSync(claimFile(dir, W));
      open(dir, { now: T0 + 30 * MIN });
      fresh = raw(dir);
    } });
    assert.equal(again.code, EXIT.LOCK_REPLACED);
    assert.equal(raw(dir), fresh);
    // The lock vanished between check and release: nothing to delete, nothing invented.
    const gone = release(dir, { branch: W, session: "A" }, { afterCheck: () => rmSync(claimFile(dir, W)) });
    assert.equal(gone.code, EXIT.UNCLAIMED);
    // Replaced twice (a third lock appears while the second is moved aside): nothing deleted, both kept.
    open(dir);
    let third;
    const twice = release(dir, { branch: W, session: "A" }, {
      afterCheck: () => { rmSync(claimFile(dir, W)); open(dir, { session: "B", pr: "762", now: T0 + MIN }); },
      afterMove: () => { open(dir, { session: "C", pr: "759", now: T0 + 2 * MIN }); third = raw(dir); },
    });
    assert.equal(twice.code, EXIT.CONFLICT);
    assert.equal(raw(dir), third, "the third lock is untouched");
    const kept = readdirSync(dir).filter((f) => f.includes(".release."));
    assert.equal(kept.length, 1, "the displaced second lock is kept for a human");
    assert.equal(JSON.parse(readFileSync(join(dir, kept[0]), "utf8")).session, "B");
    // The ordinary case still works.
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
    open(dir);
    assert.equal(release(dir, { branch: W, session: "A" }).code, EXIT.OK);
    assert.equal(readdirSync(dir).length, 0, "nothing left behind");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("concurrent reservations: of eight sessions racing for the window exactly one wins, with one window", async () => {
  const dir = tmp();
  try {
    const MODULE = new URL("../../tools/agents/claim.mjs", import.meta.url).href;
    const runs = await Promise.all([...Array(8).keys()].map((i) => new Promise((done) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e",
        `const m = await import(${JSON.stringify(MODULE)}); process.stdout.write(String(m.claim(${JSON.stringify(dir)}, { branch: "${W}", session: "S${i}", task: "T", purpose: "p", pr: "${700 + i}" }).code));`]);
      let o = ""; p.stdout.on("data", (d) => { o += d; }); p.on("close", () => done(o));
    })));
    assert.equal(runs.filter((c) => c === String(EXIT.OK)).length, 1, runs.join(","));
    assert.equal(runs.filter((c) => c === String(EXIT.OWNED_BY_OTHER)).length, 7, runs.join(","));
    const c = readClaim(dir, W);
    assert.equal(c.windowPr, c.pr);
    assert.equal(c.pr, String(700 + Number(c.session.slice(1))), "the winner's own PR, not a mix");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("every exit code is distinct — the window codes do not reuse the migration gate's 10/11 (#753)", () => {
  const values = Object.values(EXIT);
  assert.equal(new Set(values).size, values.length, JSON.stringify(EXIT));
  assert.equal(EXIT.MIGRATION_COLLISION, 10);
  assert.equal(EXIT.MIGRATION_ERROR, 11);
  assert.equal(EXIT.WINDOW_EXPIRED, 12);
  assert.equal(EXIT.WINDOW_INVALID, 13);
  assert.equal(EXIT.LOCK_REPLACED, 14);
});
