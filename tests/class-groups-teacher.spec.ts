// teacher.html — "Hold og navne" (D-396 class groups + D-395 administrative names): the teacher's journey in a real browser.
// ---------------------------------------------------------------------------------------------------------------------
// SELF-SERVED, ZERO BACKEND. A local http.Server serves this checkout; the CDN's Supabase client is replaced by
// tests/support/fake-supabase.ts (window.__FAKE.classGroups models the CONTRACT of the D-396 functions and
// set_student_display_name: own pupils only, all or nothing, the D-395 name rule) and every *.supabase.co request is
// aborted. A request that leaves localhost fails the test.
//
// What the server enforces (ownership, all-or-nothing, pupils locked out, no learning data touched, the class rule) is
// proven against PostgreSQL in tests/unit/class-groups-d396-migration-run.test.mjs. This spec proves the SURFACE: a teacher
// can do every step, sees the server's answer, and is never shown a change the server refused. Synthetic pupils only.
import { test, expect, type Page } from "@playwright/test";
import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { FAKE_SUPABASE_MODULE, TEACHER_ID, student } from "./support/fake-supabase.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
};

let server: http.Server;
let baseUrl: string;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const p = decodeURIComponent((req.url || "/").split("?")[0]);
    try {
      const fp = path.normalize(path.join(ROOT, p));
      if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      const data = fs.readFileSync(fp);
      res.writeHead(200, { "content-type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
      res.end("<h1>404</h1>");
    }
  });
  await new Promise<void>((r) => server.listen(0, r));
  baseUrl = `http://localhost:${(server.address() as any).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

// ── synthetic class: 8 pupils, two groups, three without a group, some without a name ───────────────────────────────
const G7A = "00000000-0000-4000-8000-00000000a7a0";
const G9B = "00000000-0000-4000-8000-00000000b9b0";
const PUPILS = [
  student({ student_id: "s-anna", display_name: "anna.h" }),
  student({ student_id: "s-bo", display_name: "bo.k" }),
  student({ student_id: "s-cy", display_name: "cy.l" }),
  student({ student_id: "s-dan", display_name: "dan.m" }),
  student({ student_id: "s-eva", display_name: "eva.n" }),
  student({ student_id: "s-finn", display_name: "finn.o" }),
  student({ student_id: "s-gro", display_name: "gro@p" }),           // not a valid name → no suggestion
  student({ student_id: "s-hans", display_name: "hans.q" }),
];
const CLASS_GROUPS = () => ({
  groups: [{ id: G7A, name: "7.A" }, { id: G9B, name: "9.B" }],
  members: { "s-anna": G7A, "s-bo": G7A, "s-cy": G9B, "s-dan": G9B, "s-eva": G9B },
  names: { "s-anna": "Anna H", "s-cy": "Cy L", "s-dan": "Dan M" },
  foreign: [] as string[],
});

const reported = new WeakMap<Page, any[]>();

async function openTeacher(page: Page, fake: Record<string, unknown>) {
  const offHost: string[] = [];
  const errors: string[] = [];
  if (!reported.has(page)) {
    reported.set(page, []);
    await page.exposeBinding("__fakeReport", (_src, entry) => { reported.get(page)!.push(entry); });
  }
  await page.addInitScript((f) => { (window as any).__FAKE = { log: [], ...f }; },
    { session: { user: { id: TEACHER_ID } }, profile: { role: "teacher" }, students: PUPILS, ...fake });
  await page.route("**/cdn.jsdelivr.net/**", (route) =>
    route.fulfill({ status: 200, headers: { "content-type": "text/javascript; charset=utf-8" }, body: FAKE_SUPABASE_MODULE }));
  await page.route("**/*.supabase.co/**", (route) => route.abort());
  page.on("request", (r) => {
    const u = r.url();
    if (u.startsWith(baseUrl) || u.startsWith("data:") || u.startsWith("about:") || u.includes("cdn.jsdelivr.net")) return;
    offHost.push(u);
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(baseUrl + "/teacher.html", { waitUntil: "load" });
  await expect(page.locator("body")).toHaveAttribute("data-teacher-state", /^(empty|students|error)$/);
  return { offHost, errors };
}

const rpcs = (page: Page, fn?: string) => (reported.get(page) ?? []).filter((e) => e.rpc && (!fn || e.rpc === fn));
const fonts = (u: string) => /fonts\.(googleapis|gstatic)\.com/.test(u);
const box = (page: Page) => page.locator("#classGroupsBox");
const row = (page: Page, id: string) => page.locator(`#cgRows li[data-student-id="${id}"]`);
const status = (page: Page) => page.locator("#cgStatus");

async function check(page: Page, ids: string[]) {
  for (const id of ids) await row(page, id).locator(".cg-row-check").check();
}

// ── 0. not there yet ───────────────────────────────────────────────────────────────────────────────────────────────
test("0. before the migration (no backend): the panel and the group choice stay hidden; the page is today's", async ({ page }) => {
  const { offHost, errors } = await openTeacher(page, {});
  await expect(page.locator("#studentsBox")).toBeVisible();
  await expect(box(page)).toBeHidden();
  await expect(page.locator("#createGroupField")).toBeHidden();
  expect(offHost.filter((u) => !fonts(u))).toEqual([]);
  expect(errors).toEqual([]);
});

// ── 1. overview ────────────────────────────────────────────────────────────────────────────────────────────────────
test("1. the teacher sees own groups with counts, every pupil with group or 'Uden hold', and missing names marked", async ({ page }) => {
  const { offHost, errors } = await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await expect(box(page)).toBeVisible();
  await expect(page.locator("#cgSummary")).toHaveText("8 elever · 3 uden hold · 5 mangler navn");
  await expect(page.locator("#cgGroups .cg-group-name")).toHaveText(["7.A", "9.B"]);
  await expect(page.locator("#cgGroups .cg-count")).toHaveText(["2", "3"]);
  await expect(page.locator("#cgRows li")).toHaveCount(8);
  await expect(row(page, "s-anna")).toContainText("Navn: Anna H");
  await expect(row(page, "s-anna").locator(".cg-badge--group")).toHaveText("7.A");
  await expect(row(page, "s-finn").locator(".cg-badge")).toHaveText(["Mangler navn", "Uden hold"]);
  await expect(row(page, "s-finn")).toContainText("Forslag: finn.o");
  await expect(row(page, "s-gro")).not.toContainText("Forslag");      // an invalid login identity is never offered
  // the D-391 rule on this surface: the only free inputs are teacher fields; no pupil writes anything here
  await expect(box(page).locator("textarea, [contenteditable]")).toHaveCount(0);
  expect(rpcs(page, "get_class_group_roster")).toHaveLength(1);
  expect(offHost.filter((u) => !fonts(u))).toEqual([]);
  expect(errors).toEqual([]);
});

// ── 2. search and filter ───────────────────────────────────────────────────────────────────────────────────────────
test("2. search by login or name; filter by group, 'Uden hold' and 'Mangler navn'", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await page.locator("#cgSearch").fill("anna h");
  await expect(page.locator("#cgRows li")).toHaveCount(1);
  await page.locator("#cgSearch").fill("");
  await page.locator("#cgFilter").selectOption({ label: "Uden hold" });
  await expect(page.locator("#cgRows li")).toHaveCount(3);
  await page.locator("#cgFilter").selectOption({ label: "Mangler navn" });
  await expect(page.locator("#cgRows li")).toHaveCount(5);
  await page.locator("#cgFilter").selectOption({ label: "Hold: 9.B (3)" });
  await expect(page.locator("#cgRows li .cg-login")).toHaveText(["cy.l", "dan.m", "eva.n"]);
  await page.locator("#cgSearch").fill("zzz");
  await expect(page.locator("#cgRows")).toContainText("Ingen elever passer til søgningen.");
});

// ── 3. create and rename ───────────────────────────────────────────────────────────────────────────────────────────
test("3. create a group and rename it; an invalid name is refused before any request", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await page.locator("#cgNewName").fill("https://x.dk");
  await page.locator("#cgCreateBtn").click();
  await expect(status(page)).toContainText("Holdnavnet må have 1–32 tegn");
  expect(rpcs(page, "create_class_group")).toHaveLength(0);
  await page.locator("#cgNewName").fill("8.C");
  await page.locator("#cgCreateBtn").click();
  await expect(status(page)).toHaveText("Holdet 8.C er oprettet.");
  await expect(page.locator("#cgGroups .cg-group-name")).toHaveText(["7.A", "9.B", "8.C"]);
  await expect(page.locator("#createGroup option")).toHaveText(["Intet hold", "7.A", "9.B", "8.C"]);
  await page.getByRole("button", { name: "Omdøb 8.C" }).click();
  await page.locator("#cgGroups .cg-rename-input").fill("8.C musik");
  await page.locator("#cgGroups").getByRole("button", { name: "Gem" }).click();
  await expect(status(page)).toHaveText("Holdet hedder nu 8.C musik.");
  await expect(page.locator("#cgGroups .cg-group-name")).toHaveText(["7.A", "9.B", "8.C musik"]);
});

// ── 4. bulk placement and moving ───────────────────────────────────────────────────────────────────────────────────
test("4. mass placement: mark → choose group → confirm → result; pupils on another group are moved, counts follow the server", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await page.locator("#cgFilter").selectOption({ label: "Uden hold" });
  await page.locator("#cgSelectAll").check();
  await expect(page.locator("#cgSelCount")).toHaveText("3 elever markeret");
  await page.locator("#cgFilter").selectOption({ label: "Alle elever" });
  await check(page, ["s-cy"]);                                         // on 9.B → will move
  await page.locator("#cgTarget").selectOption({ label: "7.A" });
  await page.locator("#cgPlaceBtn").click();
  await expect(page.locator("#cgConfirm")).toContainText("Placér 4 elever på 7.A? 1 elev flyttes fra et andet hold.");
  expect(rpcs(page, "set_class_group_members")).toHaveLength(0);       // nothing happens before the confirmation
  await page.locator("#cgConfirmYes").click();
  await expect(status(page)).toHaveText("4 elever er nu på 7.A.");
  const call = rpcs(page, "set_class_group_members");
  expect(call).toHaveLength(1);                                        // ONE call for the whole batch
  expect(call[0].args.p_group).toBe(G7A);
  expect([...call[0].args.p_students].sort()).toEqual(["s-cy", "s-finn", "s-gro", "s-hans"]);
  await expect(page.locator("#cgGroups .cg-count")).toHaveText(["6", "2"]);
  await expect(page.locator("#cgSummary")).toHaveText("8 elever · 0 uden hold · 5 mangler navn");
  await expect(row(page, "s-cy").locator(".cg-badge--group")).toHaveText("7.A");
  await expect(page.locator("#cgSelCount")).toHaveText("Ingen markeret");
});

test("4b. 'Annullér' changes nothing", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await check(page, ["s-finn"]);
  await page.locator("#cgTarget").selectOption({ label: "9.B" });
  await page.locator("#cgPlaceBtn").click();
  await page.locator("#cgConfirmNo").click();
  await expect(status(page)).toHaveText("Intet er ændret.");
  expect(rpcs(page, "set_class_group_members")).toHaveLength(0);
  await expect(row(page, "s-finn").locator(".cg-badge").last()).toHaveText("Uden hold");
});

test("5. a batch with one pupil the server does not accept is refused as a whole and the screen shows the server's state", async ({ page }) => {
  const cg = CLASS_GROUPS();
  cg.foreign = ["s-hans"];                                             // e.g. moved to another teacher meanwhile
  await openTeacher(page, { classGroups: cg, students: PUPILS });
  // the server no longer counts s-hans as own; the page's roster still lists him → he is shown, the server refuses
  await check(page, ["s-finn", "s-hans"]);
  await page.locator("#cgTarget").selectOption({ label: "7.A" });
  await page.locator("#cgPlaceBtn").click();
  await page.locator("#cgConfirmYes").click();
  await expect(status(page)).toHaveText("Det har du ikke adgang til. Genindlæs siden, og prøv igen. Ingen elever er flyttet.");
  await expect(row(page, "s-finn").locator(".cg-badge").last()).toHaveText("Uden hold");   // all or nothing
  await expect(page.locator("#cgGroups .cg-count")).toHaveText(["2", "3"]);
});

// ── 6. remove ──────────────────────────────────────────────────────────────────────────────────────────────────────
test("6. remove from group, with an explanation that learning is unaffected", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await check(page, ["s-anna", "s-finn"]);                             // s-finn has no group: only s-anna is removed
  await page.locator("#cgRemoveBtn").click();
  await expect(page.locator("#cgConfirm")).toContainText("Fjern 1 elev fra deres hold? De kan stadig alt fagligt");
  await page.locator("#cgConfirmYes").click();
  await expect(status(page)).toHaveText("1 elev er nu uden hold.");
  expect(rpcs(page, "remove_from_class_group")[0].args.p_students).toEqual(["s-anna"]);
  await expect(page.locator("#cgGroups .cg-count")).toHaveText(["1", "3"]);
});

// ── 7. names ───────────────────────────────────────────────────────────────────────────────────────────────────────
test("7. names: approve suggestions only after seeing every name; edit one name; an invalid name is refused", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await page.locator("#cgFilter").selectOption({ label: "Mangler navn" });
  await page.locator("#cgSelectAll").check();                          // bo, eva, finn, gro, hans — gro has no suggestion
  await page.locator("#cgApproveBtn").click();
  await expect(page.locator("#cgConfirm .cg-confirm-text")).toHaveText("Godkend disse 4 navne? Klassekammeraterne vil se:");
  await expect(page.locator("#cgConfirm .cg-confirm-list li")).toHaveText(["bo.k", "eva.n", "finn.o", "hans.q"]);
  expect(rpcs(page, "set_student_display_name")).toHaveLength(0);
  await page.locator("#cgConfirmYes").click();
  await expect(status(page)).toHaveText("4 navne er godkendt.");
  await expect(page.locator("#cgSummary")).toHaveText("8 elever · 3 uden hold · 1 mangler navn");
  await page.locator("#cgFilter").selectOption({ label: "Alle elever" });
  await row(page, "s-gro").getByRole("button", { name: "Skriv navn: gro@p" }).click();
  await row(page, "s-gro").locator(".cg-name-input").fill("gro@p");
  await row(page, "s-gro").getByRole("button", { name: "Gem navn" }).click();
  await expect(status(page)).toContainText("Navnet må have 1–32 tegn");
  await row(page, "s-gro").locator(".cg-name-input").fill("Gro P");
  await row(page, "s-gro").getByRole("button", { name: "Gem navn" }).click();
  await expect(status(page)).toHaveText("gro@p hedder nu Gro P for klassekammeraterne.");
  await expect(row(page, "s-gro")).toContainText("Navn: Gro P");
  await expect(page.locator("#cgSummary")).toHaveText("8 elever · 3 uden hold · 0 mangler navn");
});

// ── 8. new pupil ───────────────────────────────────────────────────────────────────────────────────────────────────
test("8. a new pupil can be put on a group when created; without a choice the pupil is simply groupless", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS() });
  await expect(page.locator("#createGroupField")).toBeVisible();
  const pw = "T" + randomUUID().slice(0, 11);
  await page.locator("#studentEmail").fill("ida.r@skole.dk");
  await page.locator("#studentPassword").fill(pw);
  await page.locator("#createGroup").selectOption({ label: "9.B" });
  await page.locator("#createStudentBtn").click();
  await expect(page.locator("#createSuccess")).toContainText("Klassekammeraterne ser navnet ida.r.");
  await expect(page.locator("#createGroupResult")).toHaveText("Eleven er placeret på 9.B.");
  await expect(page.locator("#cgGroups .cg-count")).toHaveText(["2", "4"]);
  await page.locator("#studentEmail").fill("jon.s@skole.dk");
  await page.locator("#studentPassword").fill(pw);
  await page.locator("#createGroup").selectOption({ label: "Intet hold" });
  await page.locator("#createStudentBtn").click();
  await expect(page.locator("#createSuccess")).toBeVisible();
  await expect(page.locator("#createGroupResult")).toHaveCount(0);
  await expect(page.locator("#cgSummary")).toContainText("10 elever · 4 uden hold");
});

test("8b. two simultaneous creations: the pupil THIS request created is placed, the other tab's pupil is not touched", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS(), createAlsoAdds: "anden.fane" });
  const pw = "T" + randomUUID().slice(0, 11);
  await page.locator("#studentEmail").fill("ida.r@skole.dk");
  await page.locator("#studentPassword").fill(pw);
  await page.locator("#createGroup").selectOption({ label: "9.B" });
  await page.locator("#createStudentBtn").click();
  await expect(page.locator("#createGroupResult")).toHaveText("Eleven er placeret på 9.B.");
  const ida = page.locator("#cgRows li").filter({ hasText: "ida.r" });
  const other = page.locator("#cgRows li").filter({ hasText: "anden.fane" });
  await expect(ida.locator(".cg-badge--group")).toHaveText("9.B");
  await expect(other.locator(".cg-badge--group")).toHaveCount(0);
  await expect(other).toContainText("Uden hold");
  const placed = rpcs(page, "set_class_group_members").map((e) => e.args.p_students);
  expect(placed).toEqual([[await ida.getAttribute("data-student-id")]]);   // exactly one call, exactly our pupil
});

test("8c. without an id from the server (older create-student) nobody is guessed: the pupil exists, groupless, and the teacher is told", async ({ page }) => {
  await openTeacher(page, { classGroups: CLASS_GROUPS(), createOmitsId: true });
  const pw = "T" + randomUUID().slice(0, 11);
  await page.locator("#studentEmail").fill("ida.r@skole.dk");
  await page.locator("#studentPassword").fill(pw);
  await page.locator("#createGroup").selectOption({ label: "9.B" });
  await page.locator("#createStudentBtn").click();
  await expect(page.locator("#createSuccess")).toContainText("Klassekammeraterne ser navnet ida.r.");
  await expect(page.locator("#createGroupResult")).toHaveText("Eleven er oprettet, men ikke placeret på 9.B. Placér eleven under Hold og navne.");
  await expect(page.locator("#createGroupResult")).toHaveClass(/create-error/);
  await expect(page.locator("#cgRows li").filter({ hasText: "ida.r" })).toContainText("Uden hold");
  expect(rpcs(page, "set_class_group_members")).toEqual([]);
});

// ── 9. screen sizes ────────────────────────────────────────────────────────────────────────────────────────────────
for (const vp of [{ name: "mobil", width: 375, height: 800 }, { name: "tablet", width: 768, height: 1000 }, { name: "desktop", width: 1280, height: 900 }]) {
  test(`9. ${vp.name} (${vp.width} px): every control fits the width and stays reachable`, async ({ page }, info) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openTeacher(page, { classGroups: CLASS_GROUPS() });
    await expect(box(page)).toBeVisible();
    await check(page, ["s-finn"]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const sel of ["#cgCreateBtn", "#cgSearch", "#cgFilter", "#cgTarget", "#cgPlaceBtn", "#cgRemoveBtn", "#cgApproveBtn"]) {
      const b = (await page.locator(sel).boundingBox())!;
      expect(b.x, sel).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, sel).toBeLessThanOrEqual(vp.width);
      expect(b.height, sel).toBeGreaterThanOrEqual(24);
    }
    await box(page).screenshot({ path: info.outputPath(`hold-og-navne-${vp.name}.png`) });
  });
}
