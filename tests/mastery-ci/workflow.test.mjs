// CI-leverancen B10a/B10b: lokal, strukturel validering af workflowet og CODEOWNERS-ejerskabet. Det er IKKE en kørsel
// i GitHub Actions og ingen fuld YAML-validering (testen bruger ingen afhængigheder; YAML-parsning og actionlint er
// særskilte trin i verifikationen, se rapporten).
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

test("W02 fire entydige check, hver med tidsgrænse; actions låst til commit-SHA; Node låst til præcis version (F-9); ingen vedvarende git-legitimation", () => {
  assert.deepEqual([...kode.matchAll(/^    name: (\S+)$/gm)].map((m) => m[1]), ["mastery-historisk", "mastery-pilot", "mastery-ci-selvtest", "mastery-manifest-vagt"]);
  assert.equal([...kode.matchAll(/^    timeout-minutes: \d+$/gm)].length, 4);
  const uses = [...kode.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.equal(uses.length, 8);
  for (const u of uses) assert.match(u, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/, u);
  assert.equal([...kode.matchAll(/persist-credentials: false/g)].length, 4);
  assert.equal([...kode.matchAll(/node-version: 24\.22\.1$/gm)].length, 4);
  assert.equal([...kode.matchAll(/node-version:/g)].length, 4);
  // F-6: kun pull requests afbryder ældre kørsler; kørsler på main afbrydes aldrig.
  assert.match(kode, /^concurrency:\n  group: mastery-\$\{\{ github\.ref \}\}\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/m);
});

test("W03 gaterne: hver bruger sin motor og sin gate, skriver en resultatfil og verificerer den mod run-id og commit", () => {
  const del = kode.split(/\n  (?=\S+:\n    name: )/);
  const h = del.find((d) => d.includes("name: mastery-historisk")), p = del.find((d) => d.includes("name: mastery-pilot")), st = del.find((d) => d.includes("name: mastery-ci-selvtest"));
  const v = del.find((d) => d.includes("name: mastery-manifest-vagt"));
  assert.ok(h && p && st && v);
  assert.match(h, /MASTERY_FOLD_MODULE: tools\/mastery-fold\/fold\.mjs\n/);
  assert.match(h, /ci-mastery\.mjs --gate historisk --resultat "\$RUNNER_TEMP\/historisk\.json" --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(h, /ci-mastery\.mjs --verificér "\$RUNNER_TEMP\/historisk\.json" --gate historisk --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(p, /MASTERY_FOLD_MODULE: tools\/mastery-fold\/fold-0\.5\.0\.mjs\n/);
  assert.match(p, /ci-mastery\.mjs --gate pilot --resultat "\$RUNNER_TEMP\/pilot\.json" --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(p, /ci-mastery\.mjs --verificér "\$RUNNER_TEMP\/pilot\.json" --gate pilot --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  // F-7: selvtestene køres gennem wrapperen mod deres eget manifest, ikke som rå node --test.
  assert.match(st, /MASTERY_FOLD_MODULE: tools\/mastery-fold\/fold\.mjs\n/);
  assert.match(st, /ci-mastery\.mjs --gate selvtest --resultat "\$RUNNER_TEMP\/selvtest\.json" --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.match(st, /ci-mastery\.mjs --verificér "\$RUNNER_TEMP\/selvtest\.json" --gate selvtest --run-id "\$RUN_ID" --commit "\$COMMIT"/);
  assert.ok(!kode.includes("node --test"), "ingen rå node --test uden om wrapperen");
  for (const d of [h, p, st]) assert.match(d, /COMMIT: \$\{\{ github\.sha \}\}/);
  for (const d of [h, p, st, v]) assert.match(d, /free -m/);
  // github-kontekst kun i env, aldrig direkte i et run-script (ingen injektion).
  for (const l of linjer.filter((x) => /^\s+run:/.test(x) || /^\s{10}\S/.test(x))) assert.ok(!l.includes("${{"), l);
});

test("W04 CODEOWNERS ejer workflowet og mestringssuitens kontrolfiler (dokumentation, ikke håndhævet review)", () => {
  const co = læs(".github/CODEOWNERS");
  for (const m of ["/.github/", "/tools/mastery-fold/", "/tests/mastery/", "/tests/mastery-ci/"]) assert.match(co, new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\s+@Moeller888$`, "m"), m);
  assert.match(co, /STATUS: FORSLAG, IKKE HÅNDHÆVET/);
});

test("W05 manifestvagten (F-1): kun pull requests, basis = merge-committens første forælder, vagten køres fra basisens kopi; manglende basis fejler", () => {
  const v = kode.split(/\n  (?=\S+:\n    name: )/).find((d) => d.includes("name: mastery-manifest-vagt"));
  assert.ok(v);
  assert.match(v, /^    if: github\.event_name == 'pull_request'$/m);
  assert.match(v, /fetch-depth: 2\n          path: pr\n/);
  assert.match(v, /git -C pr rev-parse --verify --quiet "HEAD\^2"/);
  assert.match(v, /BASIS_SHA="\$\(git -C pr rev-parse "HEAD\^1"\)"/);
  assert.match(v, /git -C pr worktree add --detach "\$RUNNER_TEMP\/basis" "\$BASIS_SHA"/);
  assert.match(v, /node "\$RUNNER_TEMP\/basis\/tools\/mastery-fold\/manifest-vagt\.mjs" --basis "\$RUNNER_TEMP\/basis" --pr pr$/m);
  assert.ok(!/node pr\//.test(v) && !/node tools\/mastery-fold\/manifest-vagt/.test(v), "vagten må aldrig køres fra PR'ens kopi");
  assert.match(v, /set -euo pipefail/);
  // Begge veje uden betroet basis fejler (exit 1); ingen vej gør jobbet grønt uden vagtens dom.
  assert.equal([...v.matchAll(/INGEN BETROET BASIS[^\n]*\n\s+exit 1\n/g)].length, 2);
  for (const forbudt of ["exit 0", "|| true", "|| :", "--reference"]) assert.ok(!v.includes(forbudt), forbudt);
  // Dokumentationen påstår ikke håndhævelse.
  assert.match(WF, /GRÆNSE \(ikke etableret\)/);
  assert.match(WF, /Intet af det er etableret\./);
});
