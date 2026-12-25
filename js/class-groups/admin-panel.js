// Hold og navne — the teacher's surface for D-396 (class groups) and D-395 (administrative names), in teacher.html.
//
// ONE place for the two things a pupil's classmates see: which class they are in (the group) and the name shown to them.
// Both are teacher-administered; a pupil can change neither (D-391). Nothing here touches learning: groups decide only
// social visibility, never tasks, XP, mastery, avatar, quests or streaks.
//
// FLOW
//   refresh()  → get_class_group_roster() (one call) joined with the roster the page already loaded (get_teacher_visibility).
//              The backend not being there yet (migration not applied) hides the box; any other failure shows an error.
//   Every change is ONE server call; the server checks every pupil and group (all or nothing for placing and removing),
//   and the list is then re-read from the server — the screen never assumes a change succeeded.
//   Bulk: mark pupils → choose a group → confirm inline → the result is shown. No browser dialogs.
//   Names: a missing name is marked. The login identity may be offered as a SUGGESTION; it is written only when the teacher
//   approves it (one by one or for the marked pupils after seeing every name in the confirmation).
import {
  isValidAdminName, normalizeRoster, buildRows, suggestionFor, filterRows, summarize, errorText, isMissingFunction, pupils,
} from "./model.js";

const MAX_BATCH = 500;

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
}

function button(doc, text, cls, id) {
  const b = el(doc, "button", cls, text);
  b.type = "button";
  if (id) b.id = id;
  return b;
}

/**
 * Mounts the surface into `box` (an empty, hidden element). `rpc(fn, args)` resolves to { data, error } (supabase.rpc);
 * `getVisibility()` returns the page's current get_teacher_visibility rows.
 * Returns { refresh, available, groups, placeNewStudent }.
 */
export function mountClassGroupsAdmin({ box, rpc, getVisibility, onGroupsChanged } = {}) {
  if (!box || typeof rpc !== "function" || typeof getVisibility !== "function") return null;
  const doc = box.ownerDocument;

  let rows = [];
  let groups = [];
  let available = false;
  let busy = false;
  let query = "";
  let filter = "all";
  let pending = null;            // { text, list?, run } awaiting inline confirmation
  let editing = null;            // student id whose name is being edited
  let renaming = null;           // group id being renamed
  const selected = new Set();

  // ── static skeleton ────────────────────────────────────────────────────────────────────────────
  box.replaceChildren();
  const h3 = el(doc, "h3", null, "Hold og navne");
  const intro = el(doc, "p", "box-intro",
    "Holdet bestemmer, hvilke klassekammerater en elev kan se i klassens sociale funktioner, og navnet er det, " +
    "klassekammeraterne ser. Kun du kan ændre begge dele. Hold ændrer intet ved elevens opgaver, XP eller fremskridt.");
  const summary = el(doc, "p", "cg-summary");
  summary.id = "cgSummary";

  const groupsWrap = el(doc, "div", "cg-groups");
  const groupsTitle = el(doc, "h4", "cg-subtitle", "Dine hold");
  const groupList = el(doc, "ul", "cg-group-list");
  groupList.id = "cgGroups";
  const createRow = el(doc, "div", "cg-create");
  const createLabel = el(doc, "label", "cg-field");
  createLabel.append(el(doc, "span", "form-label", "Nyt hold"));
  const createInput = el(doc, "input");
  createInput.type = "text";
  createInput.id = "cgNewName";
  createInput.maxLength = 32;
  createInput.autocomplete = "off";
  createInput.placeholder = "Fx 7.A";
  createLabel.append(createInput);
  const createBtn = button(doc, "Opret hold", "cg-btn", "cgCreateBtn");
  createRow.append(createLabel, createBtn);
  groupsWrap.append(groupsTitle, groupList, createRow);

  const tools = el(doc, "div", "cg-tools");
  const searchLabel = el(doc, "label", "cg-field");
  searchLabel.append(el(doc, "span", "form-label", "Søg"));
  const search = el(doc, "input");
  search.type = "search";
  search.id = "cgSearch";
  search.autocomplete = "off";
  search.placeholder = "Navn eller login";
  searchLabel.append(search);
  const filterLabel = el(doc, "label", "cg-field");
  filterLabel.append(el(doc, "span", "form-label", "Vis"));
  const filterSel = el(doc, "select");
  filterSel.id = "cgFilter";
  filterLabel.append(filterSel);
  tools.append(searchLabel, filterLabel);

  const bulk = el(doc, "div", "cg-bulk");
  bulk.id = "cgBulk";
  const selectAllLabel = el(doc, "label", "cg-check");
  const selectAll = el(doc, "input");
  selectAll.type = "checkbox";
  selectAll.id = "cgSelectAll";
  selectAllLabel.append(selectAll, el(doc, "span", null, "Markér alle viste"));
  const selCount = el(doc, "span", "cg-selcount");
  selCount.id = "cgSelCount";
  const targetLabel = el(doc, "label", "cg-field cg-field--inline");
  targetLabel.append(el(doc, "span", "cg-visually-hidden", "Hold"));
  const targetSel = el(doc, "select");
  targetSel.id = "cgTarget";
  targetLabel.append(targetSel);
  const placeBtn = button(doc, "Placér på hold", "cg-btn", "cgPlaceBtn");
  const removeBtn = button(doc, "Fjern fra hold", "cg-btn cg-btn--quiet", "cgRemoveBtn");
  const approveBtn = button(doc, "Godkend navneforslag", "cg-btn cg-btn--quiet", "cgApproveBtn");
  bulk.append(selectAllLabel, selCount, targetLabel, placeBtn, removeBtn, approveBtn);

  const confirmBox = el(doc, "div", "cg-confirm");
  confirmBox.id = "cgConfirm";
  confirmBox.hidden = true;
  const status = el(doc, "div", "cg-status");
  status.id = "cgStatus";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const list = el(doc, "ul", "cg-rows");
  list.id = "cgRows";

  box.append(h3, intro, summary, groupsWrap, tools, bulk, confirmBox, status, list);

  // ── helpers ────────────────────────────────────────────────────────────────────────────────────
  function say(text, kind) {
    status.textContent = text || "";
    status.className = "cg-status" + (kind ? " cg-status--" + kind : "");
  }

  function setBusy(on) {
    busy = on;
    box.setAttribute("aria-busy", on ? "true" : "false");
    for (const b of box.querySelectorAll("button, input, select")) b.disabled = on;
    if (!on) renderBulk();
  }

  async function call(fn, args) {
    try {
      const r = await rpc(fn, args);
      return r && !r.error ? { ok: true, data: r.data } : { ok: false, error: (r && r.error) || { message: "no_reply" } };
    } catch (e) {
      return { ok: false, error: { message: (e && e.message) || "network" } };
    }
  }

  const visibleRows = () => filterRows(rows, { query, filter });
  const chosen = () => rows.filter((r) => selected.has(r.id));

  // ── rendering ──────────────────────────────────────────────────────────────────────────────────
  function renderSummary() {
    const s = summarize(rows);
    summary.textContent = `${pupils(s.total)} · ${s.noGroup} uden hold · ${s.noName} mangler navn`;
  }

  function renderGroups() {
    groupList.replaceChildren();
    if (groups.length === 0) {
      groupList.append(el(doc, "li", "cg-empty", "Du har ingen hold endnu. Opret det første herunder."));
      return;
    }
    for (const g of groups) {
      const li = el(doc, "li", "cg-group");
      li.dataset.groupId = g.id;
      if (renaming === g.id) {
        const lab = el(doc, "label", "cg-field cg-field--inline");
        lab.append(el(doc, "span", "cg-visually-hidden", `Nyt navn til ${g.name}`));
        const inp = el(doc, "input", "cg-rename-input");
        inp.type = "text";
        inp.maxLength = 32;
        inp.value = g.name;
        lab.append(inp);
        const save = button(doc, "Gem", "cg-btn cg-btn--small");
        const cancel = button(doc, "Annullér", "cg-btn cg-btn--quiet cg-btn--small");
        save.onclick = () => renameGroup(g, inp.value.trim());
        cancel.onclick = () => { renaming = null; renderGroups(); };
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save.click(); if (e.key === "Escape") cancel.click(); });
        li.append(lab, save, cancel);
        groupList.append(li);
        queueMicrotask(() => inp.focus());
        continue;
      }
      const name = el(doc, "span", "cg-group-name", g.name);
      const count = el(doc, "span", "count-chip cg-count", String(g.count));
      count.setAttribute("aria-label", pupils(g.count));
      const show = button(doc, "Vis", "cg-btn cg-btn--quiet cg-btn--small");
      show.setAttribute("aria-label", `Vis eleverne på ${g.name}`);
      show.onclick = () => { filter = "g:" + g.id; filterSel.value = filter; renderList(); };
      const ren = button(doc, "Omdøb", "cg-btn cg-btn--quiet cg-btn--small");
      ren.setAttribute("aria-label", `Omdøb ${g.name}`);
      ren.onclick = () => { renaming = g.id; renderGroups(); };
      li.append(name, count, show, ren);
      groupList.append(li);
    }
  }

  function renderFilter() {
    const opts = [["all", "Alle elever"], ["nogroup", "Uden hold"], ["noname", "Mangler navn"],
      ...groups.map((g) => ["g:" + g.id, `Hold: ${g.name} (${g.count})`])];
    if (!opts.some(([v]) => v === filter)) filter = "all";
    filterSel.replaceChildren(...opts.map(([v, t]) => { const o = el(doc, "option", null, t); o.value = v; return o; }));
    filterSel.value = filter;
    const prev = targetSel.value;
    targetSel.replaceChildren(el(doc, "option", null, "— Vælg hold —"),
      ...groups.map((g) => { const o = el(doc, "option", null, g.name); o.value = g.id; return o; }));
    targetSel.firstChild.value = "";
    targetSel.value = groups.some((g) => g.id === prev) ? prev : "";
  }

  function renderBulk() {
    const n = selected.size;
    selCount.textContent = n === 0 ? "Ingen markeret" : `${pupils(n)} markeret`;
    const vis = visibleRows();
    selectAll.checked = vis.length > 0 && vis.every((r) => selected.has(r.id));
    selectAll.indeterminate = !selectAll.checked && vis.some((r) => selected.has(r.id));
    if (busy) return;
    const ch = chosen();
    placeBtn.disabled = n === 0 || !targetSel.value;
    removeBtn.disabled = !ch.some((r) => r.groupId);
    approveBtn.disabled = !ch.some((r) => suggestionFor(r));
    targetSel.disabled = groups.length === 0;
  }

  function renderRow(r) {
    const li = el(doc, "li", "cg-row");
    li.dataset.studentId = r.id;
    if (!r.socialName) li.classList.add("cg-row--noname");
    if (!r.groupId) li.classList.add("cg-row--nogroup");

    const check = el(doc, "input", "cg-row-check");
    check.type = "checkbox";
    check.checked = selected.has(r.id);
    check.setAttribute("aria-label", `Markér ${r.login}`);
    check.onchange = () => { if (check.checked) selected.add(r.id); else selected.delete(r.id); renderBulk(); };

    const main = el(doc, "div", "cg-row-main");
    main.append(el(doc, "div", "row-name cg-login", r.login));
    const meta = el(doc, "div", "cg-row-meta");

    if (editing === r.id) {
      const lab = el(doc, "label", "cg-field cg-field--inline");
      lab.append(el(doc, "span", "cg-visually-hidden", `Navn til ${r.login}`));
      const inp = el(doc, "input", "cg-name-input");
      inp.type = "text";
      inp.maxLength = 32;
      inp.value = r.socialName || suggestionFor(r) || "";
      lab.append(inp);
      const save = button(doc, "Gem navn", "cg-btn cg-btn--small");
      const cancel = button(doc, "Annullér", "cg-btn cg-btn--quiet cg-btn--small");
      save.onclick = () => saveName(r, inp.value.trim());
      cancel.onclick = () => { editing = null; renderList(); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save.click(); if (e.key === "Escape") cancel.click(); });
      meta.append(lab, save, cancel);
      queueMicrotask(() => inp.focus());
    } else {
      if (r.socialName) {
        const nm = el(doc, "span", "cg-name");
        nm.append(el(doc, "span", "cg-label", "Navn: "), el(doc, "b", null, r.socialName));
        meta.append(nm);
      } else {
        meta.append(el(doc, "span", "cg-badge cg-badge--warn", "Mangler navn"));
        const sug = suggestionFor(r);
        if (sug) meta.append(el(doc, "span", "cg-suggest", `Forslag: ${sug}`));
      }
      meta.append(r.groupId
        ? el(doc, "span", "cg-badge cg-badge--group", r.groupName)
        : el(doc, "span", "cg-badge", "Uden hold"));
      const edit = button(doc, r.socialName ? "Ret navn" : "Skriv navn", "cg-btn cg-btn--quiet cg-btn--small cg-edit");
      edit.setAttribute("aria-label", `${r.socialName ? "Ret navn" : "Skriv navn"}: ${r.login}`);
      edit.onclick = () => { editing = r.id; renderList(); };
      meta.append(edit);
    }
    main.append(meta);
    li.append(check, main);
    return li;
  }

  function renderList() {
    list.replaceChildren();
    const vis = visibleRows();
    if (vis.length === 0) {
      list.append(el(doc, "li", "cg-empty", rows.length === 0 ? "Du har ingen elever endnu." : "Ingen elever passer til søgningen."));
    } else {
      for (const r of vis) list.append(renderRow(r));
    }
    renderBulk();
  }

  function renderAll() {
    renderSummary();
    renderGroups();
    renderFilter();
    renderList();
    renderConfirm();
  }

  function renderConfirm() {
    confirmBox.replaceChildren();
    confirmBox.hidden = !pending;
    if (!pending) return;
    confirmBox.append(el(doc, "p", "cg-confirm-text", pending.text));
    if (pending.list && pending.list.length) {
      const ul = el(doc, "ul", "cg-confirm-list");
      for (const line of pending.list) ul.append(el(doc, "li", null, line));
      confirmBox.append(ul);
    }
    const yes = button(doc, "Bekræft", "cg-btn", "cgConfirmYes");
    const no = button(doc, "Annullér", "cg-btn cg-btn--quiet", "cgConfirmNo");
    const run = pending.run;
    yes.onclick = async () => { pending = null; renderConfirm(); await run(); };
    no.onclick = () => { pending = null; renderConfirm(); say("Intet er ændret."); };
    confirmBox.append(yes, no);
    queueMicrotask(() => yes.focus());
  }

  function ask(text, run, listLines) {
    pending = { text, run, list: listLines };
    say("");
    renderConfirm();
  }

  // ── server operations (each followed by a re-read) ─────────────────────────────────────────────
  async function load() {
    const r = await call("get_class_group_roster");
    if (!r.ok) {
      if (isMissingFunction(r.error)) return "missing";
      try { console.error("[class-groups] roster failed", r.error); } catch (_e) {}
      return "error";
    }
    const roster = normalizeRoster(r.data);
    if (!roster) return r.data == null ? "missing" : "error";
    groups = roster.groups;
    rows = buildRows(getVisibility(), roster);
    for (const id of [...selected]) if (!rows.some((x) => x.id === id)) selected.delete(id);
    return "ok";
  }

  async function refresh() {
    const state = await load();
    if (state === "missing") {
      available = false;
      box.hidden = true;
      if (onGroupsChanged) onGroupsChanged([]);
      return false;
    }
    available = true;
    box.hidden = false;
    if (state === "error") {
      list.replaceChildren(el(doc, "li", "cg-empty is-error", "Hold og navne kunne ikke indlæses. Genindlæs siden for at prøve igen."));
      say("");
      return false;
    }
    renderAll();
    if (onGroupsChanged) onGroupsChanged(groups.slice());
    return true;
  }

  async function afterChange(message, kind) {
    await refresh();
    say(message, kind);
  }

  async function createGroup() {
    const name = createInput.value.trim();
    if (!isValidAdminName(name)) { say(errorText("invalid_group_name"), "error"); createInput.focus(); return; }
    if (groups.some((g) => g.name.toLocaleLowerCase("da") === name.toLocaleLowerCase("da"))) {
      say(`Du har allerede et hold, der hedder ${name}.`, "error");
      return;
    }
    setBusy(true);
    const r = await call("create_class_group", { p_name: name });
    setBusy(false);
    if (!r.ok) { say(errorText(r.error), "error"); return; }
    createInput.value = "";
    await afterChange(`Holdet ${name} er oprettet.`, "ok");
  }

  async function renameGroup(g, name) {
    if (!isValidAdminName(name)) { say(errorText("invalid_group_name"), "error"); return; }
    if (name === g.name) { renaming = null; renderGroups(); return; }
    setBusy(true);
    const r = await call("rename_class_group", { p_group: g.id, p_name: name });
    setBusy(false);
    if (!r.ok) { say(errorText(r.error), "error"); return; }
    renaming = null;
    await afterChange(`Holdet hedder nu ${name}.`, "ok");
  }

  async function saveName(row, name) {
    if (!isValidAdminName(name)) { say(errorText("invalid_display_name"), "error"); return; }
    setBusy(true);
    const r = await call("set_student_display_name", { p_student: row.id, p_display_name: name });
    setBusy(false);
    if (!r.ok) { say(errorText(r.error), "error"); return; }
    editing = null;
    await afterChange(`${row.login} hedder nu ${name} for klassekammeraterne.`, "ok");
  }

  function askPlace() {
    const g = groups.find((x) => x.id === targetSel.value);
    const ch = chosen();
    if (!g || ch.length === 0) return;
    if (ch.length > MAX_BATCH) { say(errorText("invalid_students"), "error"); return; }
    const moving = ch.filter((r) => r.groupId && r.groupId !== g.id).length;
    ask(`Placér ${pupils(ch.length)} på ${g.name}?` + (moving ? ` ${pupils(moving)} flyttes fra et andet hold.` : ""), async () => {
      setBusy(true);
      const r = await call("set_class_group_members", { p_group: g.id, p_students: ch.map((x) => x.id) });
      setBusy(false);
      if (!r.ok) { await afterChange(errorText(r.error) + " Ingen elever er flyttet.", "error"); return; }
      selected.clear();
      await afterChange(`${pupils(ch.length)} er nu på ${g.name}.`, "ok");
    });
  }

  function askRemove() {
    const ch = chosen().filter((r) => r.groupId);
    if (ch.length === 0) return;
    ask(`Fjern ${pupils(ch.length)} fra deres hold? De kan stadig alt fagligt, men ser ingen klassekammerater i de ` +
      "sociale funktioner, før de er på et hold igen.", async () => {
      setBusy(true);
      const r = await call("remove_from_class_group", { p_students: ch.map((x) => x.id) });
      setBusy(false);
      if (!r.ok) { await afterChange(errorText(r.error) + " Ingen elever er fjernet.", "error"); return; }
      selected.clear();
      await afterChange(`${pupils(ch.length)} er nu uden hold.`, "ok");
    });
  }

  function askApprove() {
    const ch = chosen().filter((r) => suggestionFor(r));
    if (ch.length === 0) return;
    ask(`Godkend ${ch.length === 1 ? "dette navn" : `disse ${ch.length} navne`}? Klassekammeraterne vil se:`, async () => {
      setBusy(true);
      let ok = 0;
      const failed = [];
      for (const r of ch) {
        const res = await call("set_student_display_name", { p_student: r.id, p_display_name: suggestionFor(r) });
        if (res.ok) ok += 1; else failed.push(r.login);
      }
      setBusy(false);
      selected.clear();
      if (failed.length) {
        await afterChange(`${ok} ${ok === 1 ? "navn er" : "navne er"} godkendt. Ikke gemt: ${failed.join(", ")}. Prøv dem igen.`, "error");
      } else {
        await afterChange(`${ok} ${ok === 1 ? "navn er" : "navne er"} godkendt.`, "ok");
      }
    }, ch.map((r) => suggestionFor(r)));
  }

  // ── wiring ─────────────────────────────────────────────────────────────────────────────────────
  createBtn.onclick = createGroup;
  createInput.addEventListener("keydown", (e) => { if (e.key === "Enter") createGroup(); });
  search.addEventListener("input", () => { query = search.value; renderList(); });
  filterSel.onchange = () => { filter = filterSel.value; renderList(); };
  targetSel.onchange = renderBulk;
  selectAll.onchange = () => {
    for (const r of visibleRows()) { if (selectAll.checked) selected.add(r.id); else selected.delete(r.id); }
    renderList();
  };
  placeBtn.onclick = askPlace;
  removeBtn.onclick = askRemove;
  approveBtn.onclick = askApprove;

  /**
   * A pupil was just created with a chosen group. `studentId` is the id create-student returned for the account THIS
   * request created (D-396 §4) — never inferred from the roster, which two simultaneous creations would make ambiguous.
   * The account exists whatever happens here: placement is a second, separate step, and a pupil without a group uses the
   * platform as before. Every outcome is said in plain Danish; nobody else is ever placed.
   */
  async function placeNewStudent(studentId, groupId) {
    const g = groups.find((x) => x.id === groupId);
    if (!g) {
      return { ok: false, text: "Eleven er oprettet, men det valgte hold findes ikke længere. Placér eleven under Hold og navne." };
    }
    const later = `Eleven er oprettet, men ikke placeret på ${g.name}. Placér eleven under Hold og navne.`;
    // An older create-student (before the id was returned) gives no id: place nobody rather than guess.
    if (typeof studentId !== "string" || studentId.length === 0) return { ok: false, text: later };
    const r = await call("set_class_group_members", { p_group: g.id, p_students: [studentId] });
    await refresh();
    return r.ok ? { ok: true, text: `Eleven er placeret på ${g.name}.` } : { ok: false, text: later };
  }

  return {
    refresh,
    available: () => available,
    groups: () => groups.slice(),
    placeNewStudent,
  };
}
