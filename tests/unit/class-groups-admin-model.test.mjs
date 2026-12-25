// Hold og navne (js/class-groups/model.js) — the teacher surface's data layer: the mirrored name rule, the roster join,
// suggestions that are never written without approval, search and filter, refusal texts, and the "backend not there" test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  isValidAdminName, normalizeRoster, buildRows, suggestionFor, filterRows, summarize, errorText, isMissingFunction, pupils,
} from "../../js/class-groups/model.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const D395 = join(ROOT, "supabase", "migrations", "20261203200400_student_display_name_foundation_d395.sql");

const SAMPLES = ["7.A", "Åbo Ø-hold", "anna.h", "Bo_K", "a", "x".repeat(32), "x".repeat(33), "", " 7.A", "7.A ", "7  A",
  "https://x.dk", "a@b", "7.A\nhej", "<b>", "😀", "Zoë", "Ünal", "Elev", "Ñandú", "tab\tx", "a'b", "é".repeat(32)];

test("the client name rule is EXACTLY D-395's display_name_is_valid (checked against the real SQL)", async () => {
  const src = readFileSync(D395, "utf8").split("\r\n").join("\n");
  const start = src.indexOf("CREATE OR REPLACE FUNCTION public.display_name_is_valid");
  const end = src.indexOf("$function$;", start) + "$function$;".length;
  const pg = new PGlite();
  await pg.exec(src.slice(start, end));
  for (const s of SAMPLES) {
    const db = (await pg.query("SELECT public.display_name_is_valid($1) AS v", [s])).rows[0].v;
    assert.equal(isValidAdminName(s), db, JSON.stringify(s));
  }
  assert.equal(isValidAdminName(null), false);
  assert.equal(isValidAdminName(7), false);
  await pg.close();
});

const G1 = "00000000-0000-4000-8000-0000000000a1";
const G2 = "00000000-0000-4000-8000-0000000000a2";
const ROSTER = {
  groups: [{ id: G1, name: "7.A", member_count: 2 }, { id: G2, name: "9.B", member_count: 0 }, { id: "bad id!", name: "x" }],
  students: [
    { student_id: "s-anna", display_name: "Anna H", group_id: G1 },
    { student_id: "s-bo", display_name: null, group_id: G1 },
    { student_id: "s-cy", display_name: null, group_id: null },
    { student_id: "s-dy", display_name: null, group_id: "00000000-0000-4000-8000-0000000000ff" },
  ],
};
const VIS = [
  { student_id: "s-cy", display_name: "cy.l" },
  { student_id: "s-anna", display_name: "anna.h" },
  { student_id: "s-bo", display_name: "bo k" },
  { student_id: "s-dy", display_name: "dy@x" },
  { student_id: "s-new", display_name: "ny.elev" },
  { student_id: "s-anna", display_name: "dup" },
  null,
];

test("roster contract: malformed replies are rejected, unknown groups are dropped, not guessed", () => {
  for (const bad of [null, undefined, 7, "x", {}, { groups: [] }, { students: [] }, { groups: {}, students: [] }]) {
    assert.equal(normalizeRoster(bad), null);
  }
  const r = normalizeRoster(ROSTER);
  assert.deepEqual(r.groups, [{ id: G1, name: "7.A", count: 2 }, { id: G2, name: "9.B", count: 0 }]);
  assert.equal(r.byStudent.get("s-dy").groupId, null, "a group the roster does not list is no group");
});

test("rows: every pupil of the teacher's roster once, sorted, joined with name and group; a pupil missing from the read is groupless and unnamed", () => {
  const rows = buildRows(VIS, normalizeRoster(ROSTER));
  assert.deepEqual(rows.map((r) => r.id), ["s-anna", "s-bo", "s-cy", "s-dy", "s-new"]);
  assert.deepEqual(rows[0], { id: "s-anna", login: "anna.h", socialName: "Anna H", groupId: G1, groupName: "7.A" });
  assert.deepEqual(rows.find((r) => r.id === "s-new"), { id: "s-new", login: "ny.elev", socialName: null, groupId: null, groupName: null });
  assert.deepEqual(buildRows(null, normalizeRoster(ROSTER)), []);
  assert.deepEqual(buildRows(VIS, null), []);
});

test("suggestions: only for a pupil WITHOUT a name, only a valid login identity — a suggestion is shown, never written by itself", () => {
  const rows = buildRows(VIS, normalizeRoster(ROSTER));
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(suggestionFor(by["s-anna"]), null, "already named");
  assert.equal(suggestionFor(by["s-bo"]), "bo k");
  assert.equal(suggestionFor(by["s-cy"]), "cy.l");
  assert.equal(suggestionFor(by["s-dy"]), null, "an invalid login identity is no suggestion");
  assert.equal(suggestionFor(null), null);
  const src = readFileSync(join(ROOT, "js", "class-groups", "admin-panel.js"), "utf8");
  const writes = [...src.matchAll(/call\("set_student_display_name"/g)].length;
  assert.equal(writes, 2, "names are written in exactly two places: the teacher's own edit and the confirmed approval");
  assert.match(src, /function askApprove\(\)[\s\S]*?ask\(/, "approval always goes through the inline confirmation");
});

test("search and filter: login or name, Danish case folding; groupless, nameless and per group", () => {
  const rows = buildRows(VIS, normalizeRoster(ROSTER));
  const ids = (o) => filterRows(rows, o).map((r) => r.id);
  assert.deepEqual(ids({ filter: "nogroup" }), ["s-cy", "s-dy", "s-new"]);
  assert.deepEqual(ids({ filter: "noname" }), ["s-bo", "s-cy", "s-dy", "s-new"]);
  assert.deepEqual(ids({ filter: "g:" + G1 }), ["s-anna", "s-bo"]);
  assert.deepEqual(ids({ filter: "g:" + G2 }), []);
  assert.deepEqual(ids({ query: "ANNA H" }), ["s-anna"], "matches the administrative name");
  assert.deepEqual(ids({ query: "  cy." }), ["s-cy"], "matches the login identity, trimmed");
  assert.deepEqual(ids({ query: "anna", filter: "nogroup" }), []);
  assert.deepEqual(summarize(rows), { total: 5, noGroup: 3, noName: 4 });
  assert.equal(pupils(1), "1 elev");
  assert.equal(pupils(12), "12 elever");
});

test("refusals in the teacher's words; the server's own text is never shown; a missing backend is recognised", () => {
  assert.match(errorText({ message: "forbidden" }), /adgang/);
  assert.match(errorText({ message: "invalid_group_name" }), /Holdnavnet/);
  assert.match(errorText({ message: "invalid_display_name" }), /Navnet/);
  // before D-396's opening the setter is closed for every API role: say so plainly, not "try again"
  const closed = errorText({ message: "permission denied for function set_student_display_name", code: "42501" });
  assert.match(closed, /endnu ikke godkendes/); assert.match(closed, /Intet er ændret/); assert.doesNotMatch(closed, /Prøv igen/);
  assert.equal(errorText({ message: "permission denied for function create_class_group" }), "Det lykkedes ikke. Intet er ændret. Prøv igen om lidt.", "only the name setter's refusal gets that text");
  assert.equal(errorText({ message: "relation public.x does not exist at character 7" }), "Det lykkedes ikke. Intet er ændret. Prøv igen om lidt.");
  assert.equal(isMissingFunction({ code: "PGRST202", message: "Could not find the function public.get_class_group_roster" }), true);
  assert.equal(isMissingFunction({ message: "function public.get_class_group_roster() does not exist" }), true);
  assert.equal(isMissingFunction({ message: "forbidden" }), false);
  assert.equal(isMissingFunction(null), false);
});

test("D-391: the surface writes only teacher text through the server's validated functions, and builds no HTML from data", () => {
  const src = readFileSync(join(ROOT, "js", "class-groups", "admin-panel.js"), "utf8");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, "text is written with textContent only");
  assert.doesNotMatch(src, /\b(alert|confirm|prompt)\(/, "no browser dialogs");
  const rpcs = [...new Set([...src.matchAll(/call\("([a-z_]+)"/g)].map((m) => m[1]))].sort();
  assert.deepEqual(rpcs, ["create_class_group", "get_class_group_roster", "remove_from_class_group", "rename_class_group",
    "set_class_group_members", "set_student_display_name"]);
  assert.doesNotMatch(src, /\.from\(/, "no direct table access");
});
