// Mergevinduets tidsgrænse (tools/agents/claim.mjs): eksplicit åbning og udløb, højst 2 timer, heartbeat og
// fornyet claim forlænger aldrig, et udløbet vindue er ingen mergeautorisation, og ingen overtager det.
// Alt kører i midlertidige mapper med et fast ur; intet rører de rigtige låse eller GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXIT, WINDOW_MAX_MINUTES, claim, heartbeat, release, readClaim, claimFile, describe, windowState, windowCheck, main,
  isWindowBranch, update, serialize, mutexFile,
} from "../../tools/agents/claim.mjs";

const T0 = Date.parse("2026-11-30T08:00:00Z");
const MIN = 60_000;
// Et ur, hvor vægur og maskinens monotone oppetid følges ad (det normale). Tests af et stillet ur angiver dem hver for sig.
const U0 = 50_000; // oppetid i sekunder ved T0
const at = (ms) => ({ now: ms, uptime: U0 + (ms - T0) / 1000 });
const clock = (wall, mono) => ({ now: wall, uptime: U0 + (mono - T0) / 1000 });
const W = "merge-window/main";
const tmp = () => mkdtempSync(join(tmpdir(), "laerlig-window-"));
const dirsOf = (dir) => ({ shared: dir, legacy: null });
const open = (dir, { session = "A", pr = "753", now = T0, windowMinutes } = {}) =>
  claim(dir, { branch: W, session, task: "MERGE-753", purpose: "p", pr, windowMinutes }, at(now));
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
    assert.throws(() => claim(dir, { branch: "ops/x", session: "A", task: "T", purpose: "p", windowMinutes: "30" }, at(T0)), /gælder kun mergevinduer/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a merge window requires the PR number", () => {
  const dir = tmp();
  try {
    for (const pr of [undefined, "", "0", "abc", "75.3"]) {
      assert.throws(() => claim(dir, { branch: W, session: "A", task: "T", purpose: "p", pr }, at(T0)), /kræver --pr/, String(pr));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("heartbeat never extends the expiry — not even one minute before it", () => {
  const dir = tmp();
  try {
    open(dir);
    for (const m of [1, 60, 119]) {
      const r = heartbeat(dir, { branch: W, session: "A", status: `hb ${m}` }, at(T0 + m * MIN));
      assert.equal(r.code, EXIT.OK);
      const c = readClaim(dir, W);
      assert.equal(c.windowOpenedAt, "2026-11-30T08:00:00.000Z");
      assert.equal(c.windowExpiresAt, "2026-11-30T10:00:00.000Z");
      assert.equal(c.lastActivity, new Date(T0 + m * MIN).toISOString(), "the activity time moves, the window does not");
    }
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + 120 * MIN)).code, EXIT.WINDOW_EXPIRED, "after heartbeats the original expiry still applies");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a renewed claim by the same session keeps the window; it cannot move it to another PR", () => {
  const dir = tmp();
  try {
    open(dir);
    assert.equal(open(dir, at(T0 + 90 * MIN)).code, EXIT.OK);
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    assert.equal(open(dir, { now: T0 + 90 * MIN, windowMinutes: "120" }).code, EXIT.OK, "asking for 120 min again changes nothing");
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    const before = raw(dir);
    assert.equal(open(dir, { pr: "759", now: T0 + 10 * MIN }).code, EXIT.WINDOW_INVALID);
    assert.equal(heartbeat(dir, { branch: W, session: "A", pr: "759" }, at(T0 + 10 * MIN)).code, EXIT.WINDOW_INVALID);
    assert.equal(raw(dir), before, "a refused re-targeting writes nothing");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an expired window is no merge authorisation; it is not renewed, not taken over, and released only by its owner", () => {
  const dir = tmp();
  try {
    open(dir);
    const ok = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + 119 * MIN));
    assert.equal(ok.code, EXIT.OK);
    assert.match(ok.reason, /1 min tilbage/);
    for (const m of [120, 121, 84 * 60]) {
      const r = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + m * MIN));
      assert.equal(r.code, EXIT.WINDOW_EXPIRED, `${m} min`);
      assert.match(r.reason, /udløbet efter 120 min monoton tid \(vægur: 2026-11-30T10:00:00.000Z\) — ikke gyldigt som mergeautorisation/);
    }
    const before = raw(dir);
    const later = T0 + 3 * 60 * MIN;
    assert.equal(open(dir, at(later)).code, EXIT.WINDOW_EXPIRED, "the owner cannot silently renew an expired window");
    assert.equal(open(dir, { session: "B", now: later }).code, EXIT.OWNED_BY_OTHER, "another session cannot take it over");
    assert.equal(release(dir, { branch: W, session: "B" }).code, EXIT.OWNED_BY_OTHER, "nor release it");
    assert.equal(raw(dir), before, "nothing was written");
    assert.match(describe(readClaim(dir, W), at(later)), /VINDUE UDLØBET 2026-11-30T10:00:00.000Z — ingen mergeautorisation; frigiv og reservér på ny/);
    assert.equal(heartbeat(dir, { branch: W, session: "A", status: "IKKE MERGET" }, at(later)).code, EXIT.OK, "the owner may still record a status");
    assert.equal(readClaim(dir, W).windowExpiresAt, "2026-11-30T10:00:00.000Z");
    assert.equal(release(dir, { branch: W, session: "A" }).code, EXIT.OK);
    assert.equal(open(dir, at(later)).code, EXIT.OK, "a new reservation opens a new, explicit window");
    assert.equal(readClaim(dir, W).windowOpenedAt, new Date(later).toISOString());
    assert.equal(readClaim(dir, W).windowExpiresAt, new Date(later + 120 * MIN).toISOString());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("window-check fails closed: no window, another PR, an old lock without times, and contradictory times", () => {
  const dir = tmp();
  try {
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0)).code, EXIT.UNCLAIMED);
    assert.equal(windowCheck(dirsOf(dir), { branch: "ops/x", pr: "753" }, at(T0)).code, EXIT.WINDOW_INVALID);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "07" }, at(T0)).code, EXIT.USAGE);
    open(dir);
    const other = windowCheck(dirsOf(dir), { branch: W, pr: "759" }, at(T0 + MIN));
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
      [(c) => { c.windowOpenedAt = "2026-11-30T09:00:00.000Z"; c.windowExpiresAt = "2026-11-30T10:00:00.000Z"; }, /systemuret er stillet tilbage siden reservationen/],
    ]) {
      const c = structuredClone(base);
      patch(c);
      write(c);
      const r = windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + MIN));
      assert.equal(r.code, EXIT.WINDOW_INVALID, String(why));
      assert.match(r.reason, why);
      assert.equal(windowState(c, at(T0 + MIN)).valid, false);
      assert.match(describe(c, at(T0 + MIN)), /VINDUE UGYLDIGT/);
    }
    write(base);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + MIN)).code, EXIT.OK, "the unmodified lock is valid again");
    assert.match(describe(base, at(T0 + MIN)), /vindue åbnet 2026-11-30T08:00:00.000Z, udløber 2026-11-30T10:00:00.000Z \(119 min tilbage\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an old merge-window lock (from before the time limit) is not renewed into a valid window", () => {
  const dir = tmp();
  try {
    mkdirSync(dir, { recursive: true });
    const legacy = { schema: 1, branch: W, session: "A", createdAt: new Date(T0).toISOString(), lastActivity: new Date(T0).toISOString(), task: "MERGE-753", pr: "753" };
    writeFileSync(claimFile(dir, W), JSON.stringify(legacy));
    assert.equal(open(dir, at(T0 + MIN)).code, EXIT.WINDOW_INVALID);
    assert.equal(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + MIN)).code, EXIT.WINDOW_INVALID);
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
      const r = windowCheck(dirsOf(dir), { branch: W, pr }, at(T0 + MIN));
      assert.equal(r.code, EXIT.WINDOW_INVALID, pr);
      assert.match(r.reason, /PR-feltet er ændret efter reservationen \(reserveret til #753, nu #759\)/);
    }
    writeFileSync(claimFile(dir, W), JSON.stringify({ ...c, windowPr: undefined }));
    assert.match(windowCheck(dirsOf(dir), { branch: W, pr: "753" }, at(T0 + MIN)).reason, /intet registreret PR-nummer for vinduet/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── B1: systemuret. Udløbet afgøres af maskinens monotone oppetid; vægur og oppetid krydskontrolleres. ──────────
const chk = (dir, c, pr = "753") => windowCheck(dirsOf(dir), { branch: W, pr }, c);

test("B1 negative control: opened 08:00, clock set back to 08:10 at 09:20 — refused; 120 min of uptime is the hard limit", () => {
  const dir = tmp();
  try {
    open(dir);
    // Reelt 09:20 (80 min oppetid), uret viser 08:10 (10 min): før rettelsen gav dette "gyldigt, 110 min tilbage".
    const r = chk(dir, clock(T0 + 10 * MIN, T0 + 80 * MIN));
    assert.equal(r.code, EXIT.WINDOW_INVALID, r.reason);
    assert.match(r.reason, /systemuret er stillet tilbage siden reservationen \(vægur 10 min, monoton tid 80 min\)/);
    // Uret viser 09:59, reelt 11:09 (189 min): udløbet — uanset vægurets tal.
    const late = chk(dir, clock(T0 + 119 * MIN, T0 + 189 * MIN));
    assert.equal(late.code, EXIT.WINDOW_EXPIRED, late.reason);
    assert.match(late.reason, /udløbet efter 120 min monoton tid/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B1: repeated small set-backs (each within the tolerance) cannot stretch the window beyond 120 min of uptime", () => {
  const dir = tmp();
  try {
    open(dir);
    // Uret stilles 1 min 50 s tilbage ad gangen; vægur og oppetid afviger aldrig mere end tolerancen ad gangen,
    // men den monotone tid løber videre.
    let wallLag = 0;
    for (let m = 10; m < 120; m += 10) {
      wallLag = Math.min(wallLag + 110_000, 115_000);
      const r = chk(dir, clock(T0 + m * MIN - wallLag, T0 + m * MIN));
      assert.equal(r.code, EXIT.OK, `${m} min: ${r.reason}`);
    }
    for (const m of [120, 121, 500]) assert.equal(chk(dir, clock(T0 + (m - 1) * MIN, T0 + m * MIN)).code, EXIT.WINDOW_EXPIRED, `${m} min`);
    assert.equal(chk(dir, clock(T0 + 60 * MIN, T0 + 62.5 * MIN)).code, EXIT.WINDOW_INVALID, "2.5 min difference is beyond the 2-minute tolerance");
    assert.equal(chk(dir, clock(T0 + 60 * MIN, T0 + 61.5 * MIN)).code, EXIT.OK, "1.5 min is within it");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B1: clock set forward is refused (fail closed), never a longer window", () => {
  const dir = tmp();
  try {
    open(dir);
    const r = chk(dir, clock(T0 + 30 * MIN, T0 + 5 * MIN));
    assert.equal(r.code, EXIT.WINDOW_INVALID);
    assert.match(r.reason, /stillet frem/);
    const far = chk(dir, clock(T0 + 200 * MIN, T0 + 5 * MIN));
    assert.equal(far.code, EXIT.WINDOW_INVALID, "far forward: refused as a moved clock (fail closed), never valid");
    assert.match(far.reason, /stillet frem/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B1: a reboot invalidates the window — smaller uptime, or an uptime that disagrees with the wall clock", () => {
  const dir = tmp();
  try {
    open(dir);
    const smaller = chk(dir, { now: T0 + 10 * MIN, uptime: 300 });
    assert.equal(smaller.code, EXIT.WINDOW_INVALID);
    assert.match(smaller.reason, /maskinen er genstartet siden reservationen/);
    // Genstart, og den nye oppetid er tilfældigvis større end ved åbningen, men vægurets tid afviger (to dage).
    assert.equal(chk(dir, { now: T0 + 2 * 24 * 60 * MIN, uptime: U0 + 100 }).code, EXIT.WINDOW_INVALID);
    // Genstart med en meget større oppetid: udløbet på den monotone tid.
    assert.equal(chk(dir, { now: T0 + 10 * MIN, uptime: U0 + 3 * 3600 }).code, EXIT.WINDOW_EXPIRED);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B1: missing or invalid time data is refused — in the lock, in the current reading, and at reservation", () => {
  const dir = tmp();
  try {
    open(dir);
    const base = readClaim(dir, W);
    for (const bad of [undefined, null, "50000", -1, Number.NaN, Infinity]) {
      const c = { ...base, windowUptimeAtOpen: bad };
      writeFileSync(claimFile(dir, W), JSON.stringify(c));
      const r = chk(dir, at(T0 + MIN));
      assert.equal(r.code, EXIT.WINDOW_INVALID, String(bad));
      assert.match(r.reason, /ingen monoton åbningstid registreret/);
    }
    writeFileSync(claimFile(dir, W), JSON.stringify(base));
    for (const up of [Number.NaN, -5, "x"]) assert.match(chk(dir, { now: T0 + MIN, uptime: up }).reason, /monotone oppetid kan ikke læses/);
    const d2 = tmp();
    try {
      assert.throws(() => claim(d2, { branch: W, session: "A", task: "T", purpose: "p", pr: "753" }, { now: T0, uptime: Number.NaN }), /monotone oppetid kan ikke læses/);
      assert.equal(readdirSync(d2).length, 0, "nothing reserved");
    } finally { rmSync(d2, { recursive: true, force: true }); }
    assert.equal(heartbeat(dir, { branch: W, session: "A" }, clock(T0 - 60 * MIN, T0 + 5 * MIN)).code, EXIT.OK, "a heartbeat under a wrong clock records activity…");
    const after = readClaim(dir, W);
    assert.equal(after.windowExpiresAt, base.windowExpiresAt, "…but never moves the window");
    assert.equal(after.windowUptimeAtOpen, base.windowUptimeAtOpen);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B1: the monotonic source is machine-wide — a window reserved in one process is valid in another (session restart)", async () => {
  const dir = tmp();
  try {
    const MODULE = new URL("../../tools/agents/claim.mjs", import.meta.url).href;
    const node = (code) => new Promise((done) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(MODULE)}); ${code}`]);
      let o = ""; p.stdout.on("data", (d) => { o += d; }); p.on("close", () => done(o.trim()));
    });
    assert.equal(await node(`process.stdout.write(String(m.claim(${JSON.stringify(dir)}, { branch: "${W}", session: "A", task: "T", purpose: "p", pr: "759" }).code));`), "0");
    const out = await node(`const r = m.windowCheck({ shared: ${JSON.stringify(dir)}, legacy: null }, { branch: "${W}", pr: "759" }); process.stdout.write(r.code + " " + r.reason);`);
    assert.match(out, /^0 gyldigt mergevindue for PR #759/, out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── B2: fælles serialisering af alle skrivende låseoperationer (alle branches, ikke kun mergevinduer). ─────────
const NOW = at(T0);
const busy = { timeoutMs: 0 };
for (const branch of [W, "ops/some-work"]) {
  const args = (session) => ({ branch, session, task: "T", purpose: "p", pr: "753" });
  const own = (dir, session = "A", c = NOW) => claim(dir, args(session), c);
  const fileOf = (dir) => claimFile(dir, branch);

  test(`B2 [${branch}]: while one operation holds the mutex, claim, heartbeat and release by anyone are refused and write nothing`, () => {
    const dir = tmp();
    try {
      own(dir);
      const before = readFileSync(fileOf(dir), "utf8");
      const seen = [];
      const r = heartbeat(dir, { branch, session: "A", status: "x" }, { ...NOW, mutex: { inside: () => {
        seen.push(claim(dir, args("B"), { ...NOW, mutex: busy }).code);
        seen.push(heartbeat(dir, { branch, session: "A" }, { ...NOW, mutex: busy }).code);
        seen.push(release(dir, { branch, session: "A" }, { mutex: busy }).code);
        assert.equal(readFileSync(fileOf(dir), "utf8"), before, "nothing changed while busy");
      } } });
      assert.equal(r.code, EXIT.OK);
      assert.deepEqual(seen, [EXIT.LOCK_BUSY, EXIT.LOCK_BUSY, EXIT.LOCK_BUSY]);
      assert.equal(readClaim(dir, branch).status, "x", "only the holder's write happened");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test(`B2 [${branch}]: release vs claim — the lock path never looks free during a release, and a claim made after it is kept`, () => {
    const dir = tmp();
    try {
      own(dir);
      let during;
      const r = release(dir, { branch, session: "A" }, { mutex: { inside: () => {
        during = { exists: existsSync(fileOf(dir)), claimB: claim(dir, args("B"), { ...NOW, mutex: busy }).code };
      } } });
      assert.equal(r.code, EXIT.OK);
      assert.deepEqual(during, { exists: true, claimB: EXIT.LOCK_BUSY }, "inside the release the lock still exists and B must wait");
      assert.equal(own(dir, "B").code, EXIT.OK, "after the release B reserves normally");
      assert.equal(release(dir, { branch, session: "A" }).code, EXIT.OWNED_BY_OTHER, "a late second release by A cannot delete B's");
      assert.equal(readClaim(dir, branch).session, "B");
      assert.deepEqual(readdirSync(dir).filter((f) => /\.(mutex|tmp)$|\.release\./.test(f)), [], "no temporary files left");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test(`B2 [${branch}]: two releases — one deletes, the other finds nothing; a new reservation by the same session survives a stale release or heartbeat`, () => {
    const dir = tmp();
    try {
      own(dir);
      const first = readClaim(dir, branch);
      let inner;
      assert.equal(release(dir, { branch, session: "A" }, { mutex: { inside: () => { inner = release(dir, { branch, session: "A" }, { mutex: busy }).code; } } }).code, EXIT.OK);
      assert.equal(inner, EXIT.LOCK_BUSY);
      assert.equal(release(dir, { branch, session: "A" }).code, EXIT.UNCLAIMED, "the second finds nothing to delete");
      // Same session reserves anew (new createdAt). A release that names the old reservation deletes nothing;
      // an update based on the old reading (a stale heartbeat) writes nothing.
      own(dir, "A", at(T0 + 5 * MIN));
      const second = readFileSync(fileOf(dir), "utf8");
      assert.equal(release(dir, { branch, session: "A", expectCreatedAt: first.createdAt }).code, EXIT.LOCK_REPLACED);
      const stale = update(dir, fileOf(dir), first, { status: "gammel" }, T0 + 6 * MIN);
      assert.equal(stale.code, EXIT.LOCK_REPLACED);
      assert.equal(readFileSync(fileOf(dir), "utf8"), second, "the newer reservation is untouched");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test(`B2 [${branch}]: a mutex left by a crash stops every write (fail closed), is never taken over, and names its holder`, () => {
    const dir = tmp();
    try {
      own(dir);
      const before = readFileSync(fileOf(dir), "utf8");
      writeFileSync(mutexFile(dir, branch), JSON.stringify({ pid: 999999, at: "2026-11-30T07:00:00.000Z", holder: "release A" }));
      const short = { timeoutMs: 60 };
      for (const r of [
        claim(dir, args("B"), { ...NOW, mutex: short }),
        heartbeat(dir, { branch, session: "A" }, { ...NOW, mutex: short }),
        release(dir, { branch, session: "A" }, { mutex: short }),
      ]) {
        assert.equal(r.code, EXIT.LOCK_BUSY);
        assert.match(r.reason, /er optaget .*"holder":"release A".*fjernes den manuelt efter afklaring/);
      }
      assert.equal(readFileSync(fileOf(dir), "utf8"), before, "the reservation is untouched");
      assert.ok(existsSync(mutexFile(dir, branch)), "the crash mutex is not removed automatically");
      rmSync(mutexFile(dir, branch));
      assert.equal(release(dir, { branch, session: "A" }).code, EXIT.OK, "after manual removal everything works again");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

test("B2: an older claim.mjs (no mutex) that rewrites a lock is detected by the next new-version write, not overwritten", () => {
  const dir = tmp();
  try {
    claim(dir, { branch: "ops/x", session: "A", task: "T", purpose: "p" }, at(T0));
    const read = readClaim(dir, "ops/x");
    // An older version re-creates the lock (release + claim without mutex) between our read and our write.
    rmSync(claimFile(dir, "ops/x"));
    claim(dir, { branch: "ops/x", session: "A", task: "T2", purpose: "p" }, at(T0 + MIN));
    const newer = readFileSync(claimFile(dir, "ops/x"), "utf8");
    const r = serialize(dir, "ops/x", () => update(dir, claimFile(dir, "ops/x"), read, { status: "fra gammel læsning" }, T0 + 2 * MIN));
    assert.equal(r.code, EXIT.LOCK_REPLACED);
    assert.equal(readFileSync(claimFile(dir, "ops/x"), "utf8"), newer);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("B2: stress — six processes running claim/heartbeat/release on one branch: no crash, no torn lock, no leftovers", async () => {
  const dir = tmp();
  try {
    const MODULE = new URL("../../tools/agents/claim.mjs", import.meta.url).href;
    const allowed = new Set([EXIT.OK, EXIT.OWNED_BY_OTHER, EXIT.UNCLAIMED, EXIT.LOCK_BUSY, EXIT.LOCK_REPLACED].map(String));
    const outs = await Promise.all([...Array(6).keys()].map((i) => new Promise((done) => {
      const code = `const m = await import(${JSON.stringify(MODULE)}); const d = ${JSON.stringify(dir)}; const s = "S${i % 3}"; const out = [];
        for (let k = 0; k < 25; k++) {
          out.push(m.claim(d, { branch: "ops/stress", session: s, task: "T", purpose: "p" }).code);
          out.push(m.heartbeat(d, { branch: "ops/stress", session: s, status: "k" + k }).code);
          if (k % 2) out.push(m.release(d, { branch: "ops/stress", session: s }).code);
        }
        process.stdout.write(out.join(","));`;
      const p = spawn(process.execPath, ["--input-type=module", "-e", code]);
      let o = "", e = ""; p.stdout.on("data", (x) => { o += x; }); p.stderr.on("data", (x) => { e += x; });
      p.on("close", (status) => done({ status, o, e }));
    })));
    for (const { status, o, e } of outs) {
      assert.equal(status, 0, e);
      for (const c of o.split(",")) assert.ok(allowed.has(c), `unexpected code ${c}`);
    }
    const left = readdirSync(dir);
    assert.deepEqual(left.filter((f) => /\.(mutex|tmp)$|\.release\./.test(f)), [], `leftovers: ${left.join(", ")}`);
    if (left.includes("ops__stress.json")) assert.doesNotThrow(() => readClaim(dir, "ops/stress"), "the remaining lock is a whole, valid lock");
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
  assert.equal(EXIT.LOCK_BUSY, 15);
});

test("CLI: release --expect-created deletes only that reservation; it is refused on other commands", async () => {
  const dir = tmp();
  const log = [];
  const io = { env: { LAERLIG_CLAIMS_DIR: dir, CLAUDE_CODE_SESSION_ID: "A" }, cwd: dir, out: (s) => log.push(s), err: (s) => log.push(s) };
  try {
    assert.equal(await main(["claim", "--branch", "ops/y", "--task", "T", "--purpose", "p"], io), EXIT.OK);
    const c = readClaim(dir, "ops/y");
    assert.equal(await main(["release", "--branch", "ops/y", "--expect-created", "2020-01-01T00:00:00.000Z"], io), EXIT.LOCK_REPLACED);
    assert.ok(existsSync(claimFile(dir, "ops/y")), "kept");
    assert.equal(await main(["heartbeat", "--branch", "ops/y", "--expect-created", c.createdAt], io), EXIT.USAGE);
    assert.equal(await main(["release", "--branch", "ops/y", "--expect-created", c.createdAt], io), EXIT.OK);
    assert.ok(!existsSync(claimFile(dir, "ops/y")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
