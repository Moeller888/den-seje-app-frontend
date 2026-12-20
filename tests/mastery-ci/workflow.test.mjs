// CI-leverancen B10a/B10b og D-399: lokal, strukturel validering af mestringsworkflowene, deres sammenhæng med
// tools/merge/expected-checks.json og CODEOWNERS-ejerskabet. Det er IKKE en kørsel i GitHub Actions og ingen fuld
// YAML-validering (testen bruger ingen afhængigheder; YAML-parsning og actionlint er særskilte trin i verifikationen).
//   node --test tests/mastery-ci/workflow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const url = (rel) => new URL(`../../${rel}`, import.meta.url);
const læs = (rel) => readFileSync(url(rel), "utf8");
const WF = læs(".github/workflows/mastery.yml");
const linjer = WF.split("\n");
const kode = linjer.filter((l) => !/^\s*#/.test(l)).join("\n");
const VAGT_STI = ".github/workflows/mastery-vagt.yml";
const CHECKS = JSON.parse(læs("tools/merge/expected-checks.json")).checks;
const GATES = ["mastery-historisk", "mastery-pilot", "mastery-ci-selvtest"];
const uKommentar = (t) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

test("W01 form: ingen tabulatorer, lige indrykning, kun pull_request og push mod main, mindst mulige tilladelser", () => {
  assert.ok(!WF.includes("\t"));
  for (const [i, l] of linjer.entries()) if (l.trim() && !l.trim().startsWith("#")) assert.equal((l.match(/^ */)[0].length) % 2, 0, `linje ${i + 1}`);
  assert.match(kode, /^on:\n  pull_request:\n    branches: \[ main \]\n  push:\n    branches: \[ main \]\n\npermissions:\n  contents: read\n/m);
  for (const forbudt of ["pull_request_target", "workflow_dispatch", "secrets.", "environment:", "paths:", "deploy", "write", "id-token", "continue-on-error", "if:"])
    assert.ok(!kode.includes(forbudt), `workflowet må ikke indeholde ${forbudt}`);
});

test("W02 tre entydige check, hver med tidsgrænse; actions låst til commit-SHA; Node låst til præcis version (F-9); ingen vedvarende git-legitimation", () => {
  assert.deepEqual([...kode.matchAll(/^    name: (\S+)$/gm)].map((m) => m[1]), GATES);
  assert.equal([...kode.matchAll(/^    timeout-minutes: \d+$/gm)].length, 3);
  const uses = [...kode.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.equal(uses.length, 6);
  for (const u of uses) assert.match(u, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/, u);
  assert.equal([...kode.matchAll(/persist-credentials: false/g)].length, 3);
  assert.equal([...kode.matchAll(/node-version: 24\.22\.1$/gm)].length, 3);
  assert.equal([...kode.matchAll(/node-version:/g)].length, 3);
  // F-6: kun pull requests afbryder ældre kørsler; kørsler på main afbrydes aldrig.
  assert.match(kode, /^concurrency:\n  group: mastery-\$\{\{ github\.ref \}\}\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/m);
  // D-399 (N-1, N-7): manifestvagten er IKKE et job i denne fil; den har sit eget workflow uden job-betingelse.
  assert.ok(!kode.includes("manifest-vagt"), "vagtjobbet hører til mastery-vagt.yml");
});

test("W03 gaterne: hver bruger sin motor og sin gate, skriver en resultatfil og verificerer den mod run-id og commit", () => {
  const del = kode.split(/\n  (?=\S+:\n    name: )/);
  const h = del.find((d) => d.includes("name: mastery-historisk")), p = del.find((d) => d.includes("name: mastery-pilot")), st = del.find((d) => d.includes("name: mastery-ci-selvtest"));
  assert.ok(h && p && st);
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
  for (const d of [h, p, st]) assert.match(d, /free -m/);
  // github-kontekst kun i env, aldrig direkte i et run-script (ingen injektion).
  for (const l of linjer.filter((x) => /^\s+run:/.test(x) || /^\s{10}\S/.test(x))) assert.ok(!l.includes("${{"), l);
});

test("W04 CODEOWNERS ejer workflowene og mestringssuitens kontrolfiler (dokumentation, ikke håndhævet review)", () => {
  const co = læs(".github/CODEOWNERS");
  for (const m of ["/.github/", "/tools/mastery-fold/", "/tests/mastery/", "/tests/mastery-ci/"]) assert.match(co, new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\s+@Moeller888$`, "m"), m);
  assert.match(co, /STATUS: FORSLAG, IKKE HÅNDHÆVET/);
});

test("W05 D-399 (N-1): et workflow og dets checks i expected-checks.json ændres altid sammen; alle mestringschecks forventer success", () => {
  // Gaterne: mastery.yml findes, og de tre gate-checks står i listen med success (ikke skipped eller neutral).
  for (const g of GATES) assert.equal(CHECKS[g], "success", g);
  // Vagten: mastery-vagt.yml findes ⇔ mastery-manifest-vagt står i listen med success. Begge tilstande er gyldige
  // (E0: ingen af delene; E2 og senere: begge), men aldrig kun den ene: så ville merge-værktøjet stoppe hver PR.
  const harVagt = existsSync(url(VAGT_STI));
  assert.equal(Object.hasOwn(CHECKS, "mastery-manifest-vagt"), harVagt, `${VAGT_STI} og checket skal komme og gå i samme PR`);
  if (harVagt) assert.equal(CHECKS["mastery-manifest-vagt"], "success");
  // Ingen mestringscheck uden et workflow, der giver det.
  assert.deepEqual(Object.keys(CHECKS).filter((n) => n.startsWith("mastery-")).sort(), [...GATES, ...(harVagt ? ["mastery-manifest-vagt"] : [])].sort());
});

test("W06 D-399 (N-6, N-7): vagtworkflowet har ingen job-betingelse, kører fra basisens kopi og kræver statuslinjen; i E0 findes det ikke", () => {
  if (!existsSync(url(VAGT_STI))) {
    // E0-tilstanden: vagten er kun kode, konfiguration og tomt register; intet job kører den endnu.
    assert.ok(!Object.hasOwn(CHECKS, "mastery-manifest-vagt"));
    assert.ok(!kode.includes("manifest-vagt"));
    return;
  }
  const yml = læs(VAGT_STI), k = uKommentar(yml);
  assert.ok(!yml.includes("\t"));
  assert.match(k, /^on:\n  pull_request:\n    branches: \[ main \]\n\npermissions:\n  contents: read\n/m);
  for (const forbudt of ["pull_request_target", "workflow_dispatch", "push:", "secrets.", "environment:", "paths:", "write", "id-token",
    "continue-on-error", "if:", "exit 0", "|| true", "|| :", "node pr/", "node tools/"])
    assert.ok(!k.includes(forbudt), `vagtworkflowet må ikke indeholde ${forbudt}`);
  assert.deepEqual([...k.matchAll(/^    name: (\S+)$/gm)].map((m) => m[1]), ["mastery-manifest-vagt"]);
  assert.match(k, /^    timeout-minutes: \d+$/m);
  for (const u of [...k.matchAll(/uses: (\S+)/g)].map((m) => m[1])) assert.match(u, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/, u);
  assert.match(k, /persist-credentials: false\n          fetch-depth: 2\n          path: pr\n/);
  assert.match(k, /node-version: 24\.22\.1$/m);
  assert.match(k, /PR_NUMMER: \$\{\{ github\.event\.pull_request\.number \}\}/);
  assert.match(k, /set -euo pipefail/);
  assert.match(k, /git -C pr rev-parse --verify --quiet "HEAD\^2"/);
  assert.match(k, /BASIS="\$\(git -C pr rev-parse "HEAD\^1"\)"/);
  assert.match(k, /for f in manifest-vagt\.mjs manifest-vagt-cli\.mjs; do/);
  assert.match(k, /git -C pr show "\$BASIS:tools\/mastery-fold\/\$f" > "\$RUNNER_TEMP\/basis\/tools\/mastery-fold\/\$f"/);
  assert.match(k, /^          node "\$RUNNER_TEMP\/basis\/tools\/mastery-fold\/manifest-vagt-cli\.mjs" --repo pr --merge-commit "\$MC" --pr-nummer "\$PR_NUMMER" \| tee "\$RUNNER_TEMP\/vagt\.txt"$/m);
  assert.ok(k.split("\n").includes(`          head -n 1 "$RUNNER_TEMP/vagt.txt" | grep -Eqx 'manifest-vagt-0\\.3\\.0: (UÆNDRET|GODKENDT|REGISTERÆNDRING)'`), "statuslinjen kræves i første linje");
  assert.equal([...k.matchAll(/INGEN BETROET BASIS[^\n]*\n\s+exit 1\n/g)].length, 2, "begge veje uden betroet basis fejler");
  for (const l of yml.split("\n").filter((x) => /^\s+run:/.test(x) || /^\s{10}\S/.test(x))) assert.ok(!l.includes("${{"), l);
});
