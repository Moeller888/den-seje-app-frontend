// CI-leverancen: reproducerbare identitetskontroller (DEL 2, DEL 3, DEL 12) og pilotforventningernes struktur (DEL 4).
// Testene er uafhængige af MASTERY_FOLD_MODULE og kører derfor ens i begge gates.
//   node --test tests/mastery/ci-identitet.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as M030 from "../../tools/mastery-fold/fold.mjs";
import * as M040 from "../../tools/mastery-fold/fold-0.4.0.mjs";
import * as M050 from "../../tools/mastery-fold/fold-0.5.0.mjs";
import { MOTORER } from "../../tools/mastery-fold/fold-tidskontrakt.mjs";
import { PILOTMOTOR } from "../../tools/mastery-fold/pilotkerne.mjs";
import { PILOTPROFIL, PARAMETER_SHA256 } from "../../tools/mastery-fold/pilotprofil-0.1.0.mjs";
import { FORVENTNINGER, GÆLDER_FOR, TILPASNINGER, forventningFor, FUND_F02_SKÆRPER } from "./support/pilot-forventninger.mjs";
import { cases } from "./support/cases.mjs";
import { extraCases } from "./support/cases-fase04.mjs";
import { caseList as c05 } from "./support/cases-fase05.mjs";
import { caseList as c06 } from "./support/cases-fase06.mjs";

const fil = (rel) => new URL(`../../${rel}`, import.meta.url);
const sha = (rel) => createHash("sha256").update(readFileSync(fil(rel))).digest("hex");
const tekst = (rel) => readFileSync(fil(rel), "utf8");
const manifest = (n) => JSON.parse(tekst(`tests/mastery/${n}`));

// De tre eksisterende motorversioner. Hashene er fastlåst her og i manifesterne; en ændring kræver en ny motorversion.
const MOTORIDENTITET = Object.freeze({
  "mastery-fold-0.3.0": { fil: "tools/mastery-fold/fold.mjs", sha256: "19cf5f7e6e7ef40151300f4b3247d0d97819e77336ee8aece466eb0bd78a1966", modul: M030 },
  "mastery-fold-0.4.0": { fil: "tools/mastery-fold/fold-0.4.0.mjs", sha256: "97be22ba700443cbfe778796bbb4acaa6d9cd12eea4ff053299685e2ee5cdc1e", modul: M040 },
  "mastery-fold-0.5.0": { fil: "tools/mastery-fold/fold-0.5.0.mjs", sha256: "1ddcab8a8bd68d1f486d8c5447d4fc3361716995390c2a5c45d5ceeb825b4000", modul: M050 },
});

test("CI-1 de tre motorversioner: filens kodehash, ENGINE_VERSION og tidskontraktens register stemmer overens", () => {
  assert.deepEqual(Object.keys(MOTORER).sort(), Object.keys(MOTORIDENTITET).sort());
  for (const [v, x] of Object.entries(MOTORIDENTITET)) {
    assert.equal(sha(x.fil), x.sha256, `${v}: filens kodehash`);
    assert.equal(x.modul.ENGINE_VERSION, v, `${v}: selvangivet version`);
    assert.equal(typeof x.modul.foldMastery, "function");
    assert.equal(MOTORER[v].kode_sha256, x.sha256, `${v}: registrets kodehash`);
    assert.equal(MOTORER[v].fil, `./${x.fil.split("/").at(-1)}`);
  }
  assert.equal(PILOTMOTOR, "mastery-fold-0.5.0", "pilotmotoren er fortsat 0.5.0");
  assert.equal(PARAMETER_SHA256, "06c9b44b41c8cf1edaa3be4c17bcd3d1b706b650298ad73fa615ff8b2908ae32", "faglige parametre uændrede");
  assert.equal(PILOTPROFIL.version, "pilotprofil-0.1.0");
});

test("CI-2 manifesterne: hver gate er bundet til sin motors sti, version og faktiske kodehash; samme testidentiteter i begge", () => {
  const h = manifest("ci-manifest.json"), p = manifest("ci-manifest-pilot.json");
  assert.equal(h.gate, "historisk");
  assert.deepEqual(h.motor, { modul: "tools/mastery-fold/fold.mjs", engine_version: "mastery-fold-0.3.0", kode_sha256: MOTORIDENTITET["mastery-fold-0.3.0"].sha256 });
  assert.equal(h.forventninger, undefined, "den historiske gate bruger aldrig versionsspecifikke forventninger");
  assert.equal(p.gate, "pilot");
  assert.deepEqual(p.motor, { modul: "tools/mastery-fold/fold-0.5.0.mjs", engine_version: "mastery-fold-0.5.0", kode_sha256: MOTORIDENTITET["mastery-fold-0.5.0"].sha256 });
  assert.deepEqual(p.forventninger, { modul: "tests/mastery/support/pilot-forventninger.mjs", sha256: sha("tests/mastery/support/pilot-forventninger.mjs") });
  for (const k of ["testmappe", "filer", "tests", "todo"]) assert.deepEqual(p[k], h[k], `${k} er ens i begge gates`);
  assert.deepEqual(h.todo.map((t) => t.navn.split(" ")[0]), ["S11b"], "S11b er eneste TODO");
});

test("CI-3 M12 (strukturelt verificeret): pilotkernen kræver, at den kørte motor er pilotmotoren med registrets kodehash", () => {
  // Fejlsituationen kan ikke fremkaldes gennem den godkendte offentlige pilotindgang (motoren er statisk bundet, og
  // registret er frosset). Kontrollen bevares som forsvar i dybden og verificeres her strukturelt, uden motorinjektion.
  const src = tekst("tools/mastery-fold/pilotkerne.mjs");
  assert.equal(src.split("const motorOk = ud.motor === PILOTMOTOR && ud.motor_kode_sha256 === MOTORER[PILOTMOTOR].kode_sha256;").length, 2);
  assert.match(src, /&& motorOk && r\.motor === PILOTMOTOR && \(r\.resultat\?\.ingen_evidensposter === true \|\| r\.resultat\?\.engine_version === PILOTMOTOR\)\)\) blokerende\.push\(blok\("pilotvej_brudt"\)\);/);
  assert.match(src, /if \(!Object\.hasOwn\(MOTORER, PILOTMOTOR\)\) throw new Error/);
});

test("CI-4 M13 (strukturelt verificeret): tidskontrakten afviser et resultat, hvis motor-version ikke er den valgte", () => {
  const src = tekst("tools/mastery-fold/fold-tidskontrakt.mjs");
  assert.equal(src.split(`  if (r && !r.error && r.engine_version !== motor) return { error: "motorversion_afviger", felter: [], tidskontrakt: TIDSKONTRAKT_VERSION };`).length, 2);
  assert.equal(src.split(`  if (!kendtMotor(motor)) return { error: "ukendt_motor", felter: [], tidskontrakt: TIDSKONTRAKT_VERSION };`).length, 2);
  assert.match(src, /export const MOTORER = Object\.freeze\(\{/);
});

test("CI-5 pilotforventningerne: præcis de 52 tests, kun motor 0.5.0, dokumenteret og med en kendt tilpasning", () => {
  const alle = new Map();
  for (const [f, l] of [["mastery-spec.test.mjs", cases], ["fase04.test.mjs", extraCases], ["fase05.test.mjs", c05], ["fase06.test.mjs", c06]]) for (const c of l) alle.set(c.id, { f, c });
  const ids = Object.keys(FORVENTNINGER);
  assert.equal(ids.length, 52);
  assert.deepEqual([...GÆLDER_FOR], ["mastery-fold-0.5.0"]);
  for (const v of ["mastery-fold-0.3.0", "mastery-fold-0.4.0", undefined, null, "", "mastery-fold-0.6.0"]) assert.equal(forventningFor(v, "S01"), null, String(v));
  for (const id of ids) {
    const x = FORVENTNINGER[id];
    assert.ok(alle.has(id), `${id} findes ikke`);
    assert.equal(alle.get(id).f, x.fil, `${id}: fil`);
    assert.notEqual(alle.get(id).c.basis, "åben", `${id}: en åben test må aldrig få en forventning`);
    for (const k of ["historisk", "ændring", "ny", "begrundelse", "bevaret"]) assert.ok(typeof x[k] === "string" && x[k].length > 40, `${id}: ${k}`);
    assert.equal(typeof TILPASNINGER[x.tilpasning.type], "function", `${id}: tilpasning`);
    assert.ok(Array.isArray(x.tilpasning.værdi) && x.tilpasning.værdi.length === 1, `${id}: afgrænset tilpasning`);
    assert.equal(x.udækket, "B");
    assert.equal(forventningFor("mastery-fold-0.5.0", id), x);
  }
  assert.deepEqual(ids.filter((id) => FORVENTNINGER[id].tilpasning.type === "kunKritisk").sort(), ["X03", "Y06", "Y14"]);
  assert.deepEqual(ids.filter((id) => FORVENTNINGER[id].tilpasning.type === "styrk" && FORVENTNINGER[id].tilpasning.værdi[0] !== "m2"), ["X23"]);
  assert.equal(FUND_F02_SKÆRPER.id, "CI-F1");
});

test("CI-6 tilpasningerne ændrer kun det deklarerede og er robuste over for ugyldigt input", () => {
  const inp = { objective: { objective_id: "x", critical_subgoals: ["A", "B"] }, attempts: [
    { question_id: "q-m2", guess_ceiling_partial: 0.5, evidence_kind: "genkendelse", form: "mc", subgoal_id: "B" },
    { question_id: "q-m3", guess_ceiling_partial: 0.5, evidence_kind: "genkendelse", form: "mc", subgoal_id: "A" }, null, 7] };
  const s = TILPASNINGER.styrk(inp, ["m2"]);
  assert.deepEqual(s.attempts[0], { ...inp.attempts[0], guess_ceiling_partial: 0.02 });
  assert.equal(s.attempts[1], inp.attempts[1]);
  assert.deepEqual(s.attempts.slice(2), [null, 7]);
  assert.equal(inp.attempts[0].guess_ceiling_partial, 0.5, "inputtet muteres ikke");
  const k = TILPASNINGER.kunKritisk(inp, ["A"]);
  assert.deepEqual(k.objective, { objective_id: "x", critical_subgoals: ["A"] });
  assert.equal(k.attempts, inp.attempts);
  for (const u of [null, undefined, 3, "x", {}, { attempts: "nej" }, { objective: null }]) {
    assert.equal(TILPASNINGER.styrk(u, ["m2"]), u);
    assert.equal(TILPASNINGER.kunKritisk(u, ["A"]), u);
  }
});

test("CI-7 de fire case-filer bruger forventningerne via motorens egen version; den historiske motor får ingen", () => {
  for (const f of ["mastery-spec.test.mjs", "fase04.test.mjs", "fase05.test.mjs", "fase06.test.mjs"]) {
    const src = tekst(`tests/mastery/${f}`);
    assert.equal(src.split("const fv = forventningFor(motorversion, c.id);").length, 2, f);
    assert.equal(src.split("motorversion = modul.ENGINE_VERSION ?? null;").length, 2, f);
    assert.equal(src.split("test(name, () => (fv ? kørMedForventning(c, fold, fv) : c.fn(fold)));").length, 2, f);
  }
  for (const id of Object.keys(FORVENTNINGER)) assert.equal(forventningFor(M030.ENGINE_VERSION, id), null);
});
