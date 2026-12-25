// Kontrol af selve testsuiten. Disse tests kører i dag. De siger intet om en mestringsmotor eller om elevers læring.
import test from "node:test";
import assert from "node:assert/strict";
import { cases, randomHistory } from "./support/cases.mjs";
import { DECOYS } from "./support/decoys.mjs";
import { PILOT, rng } from "./support/contract.mjs";

// En AssertionError er et fund i folden. Alt andet er en undtagelse, som folden (eller suiten) selv har kastet.
const outcome = (c, fold) => {
  try {
    c.fn(fold);
    return "bestået";
  } catch (e) {
    return e?.code === "ERR_ASSERTION" ? "fejlet" : "kastede";
  }
};
const matrix = Object.fromEntries(Object.entries(DECOYS).map(([name, fold]) => [name, cases.map((c) => outcome(c, fold))]));
const passed = (row) => row.filter((x) => x === "bestået").length;

test("hvert acceptkriterium M1-M36 er dækket af mindst ét testtilfælde", () => {
  const covered = new Set(cases.flatMap((c) => c.crit));
  assert.deepEqual(Array.from({ length: 36 }, (_, i) => `M${i + 1}`).filter((m) => !covered.has(m)), []);
});

test("profilerne S1-S32 findes, og alle id'er er entydige", () => {
  const ids = cases.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (let i = 1; i <= 32; i++) assert.ok(ids.includes(`S${String(i).padStart(2, "0")}`));
});

test("hvert testtilfælde afviser mindst én forkert fold", () => {
  const weak = cases.filter((_, i) => Object.values(matrix).every((row) => row[i] === "bestået")).map((c) => c.id);
  assert.deepEqual(weak, []);
});

test("ingen forkert fold består mere end en tredjedel af suiten", () => {
  for (const [name, row] of Object.entries(matrix)) assert.ok(passed(row) <= cases.length / 3, `${name}: ${passed(row)}/${cases.length}`);
});

test("suiten kaster ikke selv undtagelser på en fold med korrekt outputform", () => {
  for (const name of ["tom", "altid_mestret", "altid_klaret", "tæl_korrekte"]) {
    assert.deepEqual(cases.filter((_, i) => matrix[name][i] === "kastede").map((c) => c.id), [], name);
  }
});

test("målrettede tilfælde fanger den fejltype, de er skrevet til", () => {
  const pairs = [
    ["tæl_korrekte", "S10"], ["tæl_korrekte", "S31"], ["tæl_korrekte", "S04"], ["tre_i_træk", "S31"], ["procent_korrekte", "S04"],
    ["seneste_svar_styrer", "S22"], ["niveau_er_mestring", "P04"], ["fravær_er_glemsel", "S09"],
    ["ikke_deterministisk", "P01"], ["altid_mestret", "S08"], ["kaster_på_null", "P10"], ["muterer_input", "S02"],
  ];
  for (const [decoy, id] of pairs) {
    assert.notEqual(matrix[decoy][cases.findIndex((c) => c.id === id)], "bestået", `${decoy} skulle fejle ${id}`);
  }
});

test("generatorerne er deterministiske", () => {
  assert.deepEqual(randomHistory(7).atts, randomHistory(7).atts);
  assert.equal(rng(1)(), rng(1)());
  assert.ok(Object.isFrozen(PILOT));
});

test("rapport: tilfælde, som endnu ikke er vist opfyldelige af nogen fold", (t) => {
  const unproved = cases.filter((_, i) => Object.values(matrix).every((row) => row[i] !== "bestået")).map((c) => c.id);
  t.diagnostic(`${cases.length} tilfælde; ${unproved.length} ikke vist opfyldelige: ${unproved.join(" ")}`);
  for (const [name, row] of Object.entries(matrix)) t.diagnostic(`${name}: ${passed(row)}/${cases.length} bestået`);
});
