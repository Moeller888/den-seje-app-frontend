// CI-leverancen B10a/B10b: lokal, strukturel validering af workflowet og CODEOWNERS-ejerskabet. Det er IKKE en kørsel
// i GitHub Actions og ingen fuld YAML-validering (ingen YAML-parser eller actionlint på maskinen).
//   node --test tests/mastery-ci/workflow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const læs = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const WF = læs(".github/workflows/mastery.yml");
const linjer = WF.split("\n");
const kode = linjer.filter((l) => !/^\s*#/.test(l)).join("\n");

test("W01 form: ingen tabulatorer, lige indrykning, kun pull_request og push mod main, mindst mulige tilladelser", () => {
  assert.ok(!WF.includes("\t"));
  for (const [i, l] of linjer.entries()) if (l.trim() && !l.trim().startsWith("#")) assert.equal((l.match(/^ */)[0].length) % 2, 0, `linje ${i + 1}`);
  assert.match(kode, /^on:\n  pull_request:\n    branches: \[ main \]\n  push:\n    branches: \[ main \]\n\npermissions:\n  contents: read\n/m);
  for (const forbudt of ["pull_request_target", "workflow_dispatch", "secrets.", "environment:", "paths:", "deploy", "write", "id-token", "continue-on-error", "if: always()"])
    assert.ok(!kode.includes(forbudt), `workflowet må ikke indeholde ${forbudt}`);
});

test("W02 tre entydige check, hver med tidsgrænse; actions låst til commit-SHA; ingen vedvarende git-legitimation", () => {
  assert.deepEqual([...kode.matchAll(/^    name: (\S+)$/gm)].map((m) => m[1]), ["mastery-historisk", "mastery-pilot", "mastery-ci-vagt"]);
  assert.equal([...kode.matchAll(/^    timeout-minutes: \d+$/gm)].length, 3);
  const uses = [...kode.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.equal(uses.length, 6);
  for (const u of uses) assert.match(u, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/, u);
  assert.equal([...kode.matchAll(/persist-credentials: false/g)].length, 3);
  assert.equal([...kode.matchAll(/node-version: 24$/gm)].length, 3);
});

test("W03 gaterne: hver bruger sin motor og sin gate, skriver en resultatfil og verificerer den mod run-id og commit", () => {
  const del = kode.split(/\n  (?=\S+:\n    name: )/);
  const h = del.find((d) => d.includes("name: mastery-historisk")), p = del.find((d) => d.includes("name: mastery-pilot")), v = del.find((d) => d.includes("name: mastery-ci-vagt"));
  assert.ok(h && p && v);
  assert.match(h, /MASTERY_FOLD_MODULE: tools\/mastery-fold\/fold\.mjs\n/);
  assert.match(h, /ci-mastery\.mjs --gate historisk --resultat "\$RUNNER_TEMP\/historisk\.json" --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(h, /ci-mastery\.mjs --verificér "\$RUNNER_TEMP\/historisk\.json" --gate historisk --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(p, /MASTERY_FOLD_MODULE: tools\/mastery-fold\/fold-0\.5\.0\.mjs\n/);
  assert.match(p, /ci-mastery\.mjs --gate pilot --resultat "\$RUNNER_TEMP\/pilot\.json" --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(p, /ci-mastery\.mjs --verificér "\$RUNNER_TEMP\/pilot\.json" --gate pilot --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(v, /fetch-depth: 0/);
  assert.match(v, /node --test --test-concurrency=1 tests\/mastery-ci\/\*\.test\.mjs/);
  assert.match(v, /node tools\/mastery-fold\/manifest-vagt\.mjs --reference "\$REF"/);
  for (const d of [h, p, v]) assert.match(d, /free -m/);
  // github-kontekst kun i env, aldrig direkte i et run-script (ingen injektion).
  for (const l of linjer.filter((x) => /^\s+run:/.test(x) || /^\s{10}\S/.test(x))) assert.ok(!l.includes("${{"), l);
});

test("W04 CODEOWNERS ejer workflowet og mestringssuitens kontrolfiler (dokumentation, ikke håndhævet review)", () => {
  const co = læs(".github/CODEOWNERS");
  for (const m of ["/.github/", "/tools/mastery-fold/", "/tests/mastery/", "/tests/mastery-ci/"]) assert.match(co, new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\s+@Moeller888$`, "m"), m);
  assert.match(co, /STATUS: FORSLAG, IKKE HÅNDHÆVET/);
});
