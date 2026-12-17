// A stand-in for the CDN's @supabase/supabase-js ESM build, for SELF-SERVED specs that must never
// reach the real project. js/supabase.js imports createClient from cdn.jsdelivr.net; a spec routes
// that URL to FAKE_SUPABASE_MODULE, and every *.supabase.co request is aborted on top.
//
// The fake is driven by `window.__FAKE` (installed with page.addInitScript before navigation):
//
//   session        { user: { id } } | null
//   profile        the row returned for any profiles .maybeSingle() read
//   students       get_teacher_visibility rows (also mapped for get_my_students)
//   rosterError    when set, get_teacher_visibility returns this as `error`
//   instances      question_instances rows for the review-queue query
//   longQuestionIds  ids of questions whose answer_type is 'long'
//   activityRows   question_instances rows for the engagement panel's 7-day activity query
//   activityCount  the exact count reported for that query (default: activityRows.length;
//                  set null to report no count)
//   activityError  when set, the activity query returns this as `error`
//   students[].spotlight_label / spotlight_message  passed through to get_my_students
//   overview       the get_student_overview row for student-detail.html (absent: no rows)
//   detailPending / detailReviewed  student-detail.html's pending / reviewed question_instances
//   questionContent  { [question id]: content } returned by the questions lookup
//   questionFormat   { [question id]: answer_format } added to that lookup's rows (absent: no
//                    answer_format field, as a row without the column would come back)
//   courseProgress / courseProgressError  what get_course_progress answers (absent: null = refused)
//   createResponse  "ok" | { status, code } — what create-student answers ({ success, student_id } on "ok")
//   createAlsoAdds  a login: a simultaneous creation from another tab adds that pupil too
//   createOmitsId   true: answer like an older create-student, without student_id
//   signInError    when set, signInWithPassword fails with it
//   updateUserError  when set, auth.updateUser fails with it
//   recoverySession  when set, auth.setSession (a recovery link) succeeds with this session
//
// Everything the page does is recorded on `window.__FAKE.log` so a spec can assert on it.
export const FAKE_SUPABASE_MODULE = String.raw`
const F = () => window.__FAKE;
// Recorded on the page AND reported to the spec (window.__fakeReport, an exposed binding), so a
// spec can still see what happened after the page navigated away.
const log = (entry) => {
  F().log = F().log || [];
  F().log.push(entry);
  try { if (window.__fakeReport) window.__fakeReport(JSON.parse(JSON.stringify(entry))); } catch (e) {}
};

// A sign-in survives navigation within the tab, as a real persisted session would.
const SESSION_KEY = "__fake_session";
function currentSession() {
  if (F().session) return F().session;
  try { const s = sessionStorage.getItem(SESSION_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}

function resolveQuery(table, ops, mode) {
  const f = F();
  const sel = (ops.find(o => o.op === "select") || {}).args?.[0] || "";
  const ins = ops.filter(o => o.op === "in");

  if (table === "profiles") {
    if (ops.some(o => o.op === "update")) return { data: null, error: null };
    // The review queue resolves the teacher's own pupils: profiles where teacher_id = caller.
    if (mode === "many" && ops.some(o => o.op === "eq" && o.args[0] === "teacher_id")) {
      return { data: (f.students || []).map(s => ({ id: s.student_id })), error: null };
    }
    return { data: f.profile ?? null, error: null, status: f.profile ? 200 : 406 };
  }

  if (table === "question_instances") {
    // The engagement panel's activity query filters on answered=true; the review queue does not.
    if (ops.some(o => o.op === "eq" && o.args[0] === "answered")) {
      if (f.activityError) return { data: null, error: { message: f.activityError }, count: null };
      const ids = (ins.find(o => o.args[0] === "student_id") || { args: [null, []] }).args[1];
      const rows = (f.activityRows || []).filter(r => ids.includes(r.student_id));
      const wantsCount = (ops.find(o => o.op === "select") || {}).args?.[1]?.count === "exact";
      const count = !wantsCount ? null : ("activityCount" in f ? f.activityCount : rows.length);
      return { data: rows, error: null, count };
    }
    // student-detail.html reads ONE pupil's answers (eq student_id): pending, or reviewed.
    const oneStudent = ops.find(o => o.op === "eq" && o.args[0] === "student_id");
    if (oneStudent) {
      const reviewed = ops.some(o => o.op === "not" && o.args[0] === "teacher_score");
      const src = reviewed ? (f.detailReviewed || []) : (f.detailPending || []);
      return { data: src.filter(r => r.student_id === oneStudent.args[1]), error: null };
    }
    const ids = (ins.find(o => o.args[0] === "student_id") || { args: [null, []] }).args[1];
    const rows = (f.instances || []).filter(r =>
      ids.includes(r.student_id) && r.teacher_score == null && r.user_answer != null);
    return { data: rows, error: null };
  }

  if (table === "questions") {
    const ids = (ins.find(o => o.args[0] === "id") || { args: [null, []] }).args[1];
    const isLongFilter = ops.some(o => o.op === "eq" && o.args[0] === "answer_type" && o.args[1] === "long");
    const longIds = f.longQuestionIds || [];
    const content = f.questionContent || {};
    const formats = f.questionFormat || {};
    return { data: ids.filter(id => !isLongFilter || longIds.includes(id))
      .map(id => {
        const row = id in content ? { id, content: content[id] } : { id };
        if (id in formats) row.answer_format = formats[id];
        return row;
      }), error: null };
  }

  return { data: mode === "single" ? null : [], error: null };
}

// D-396 + D-395 — a model of the CONTRACT of the class-group functions and set_student_display_name, used only when a spec
// sets window.__FAKE.classGroups = { groups: [{ id, name }], members: { student: group }, names: { student: name },
// foreign: [ids the server does not count as this teacher's pupils], failNext: "<fn>" }. Without it these RPCs answer
// { data: null } as before (the panel stays hidden). The real SQL is proven in tests/unit/class-groups-d396-migration-run.
const CLASS_GROUP_RPCS = ["get_class_group_roster", "create_class_group", "rename_class_group", "set_class_group_members",
  "remove_from_class_group", "set_student_display_name"];
const NAME_OK = (s) => typeof s === "string" && [...s].length >= 1 && [...s].length <= 32 && s === s.trim() && !s.includes("  ")
  && /^[A-Za-z0-9ÆØÅæøåÄÖÜäöüÉéÈèÁáÍíÓóÚúÑñ._ -]+$/.test(s);
function classGroupRpc(f, fn, a) {
  const cg = f.classGroups;
  cg.groups = cg.groups || []; cg.members = cg.members || {}; cg.names = cg.names || {}; cg.foreign = cg.foreign || [];
  const err = (m) => ({ data: null, error: { message: m } });
  if (cg.failNext === fn) { cg.failNext = null; return err("network"); }
  const own = (f.students || []).map(s => s.student_id).filter(id => !cg.foreign.includes(id));
  const isOwn = (id) => own.includes(id);
  const group = (id) => cg.groups.find(g => g.id === id);
  switch (fn) {
    case "get_class_group_roster":
      return { data: {
        groups: cg.groups.map(g => ({ id: g.id, name: g.name, member_count: own.filter(s => cg.members[s] === g.id).length })),
        students: own.map(s => ({ student_id: s, display_name: cg.names[s] ?? null, group_id: cg.members[s] ?? null })),
      }, error: null };
    case "create_class_group": {
      if (!NAME_OK(a.p_name)) return err("invalid_group_name");
      const id = "00000000-0000-4000-8000-" + String(900000000000 + cg.groups.length);
      cg.groups.push({ id, name: a.p_name });
      return { data: id, error: null };
    }
    case "rename_class_group":
      if (!group(a.p_group)) return err("forbidden");
      if (!NAME_OK(a.p_name)) return err("invalid_group_name");
      group(a.p_group).name = a.p_name;
      return { data: null, error: null };
    case "set_class_group_members": {
      if (!group(a.p_group)) return err("forbidden");
      const list = Array.isArray(a.p_students) ? a.p_students : [];
      if (list.length === 0 || list.length > 500) return err("invalid_students");
      if (!list.every(isOwn)) return err("forbidden");                  // all or nothing
      for (const s of list) cg.members[s] = a.p_group;
      return { data: new Set(list).size, error: null };
    }
    case "remove_from_class_group": {
      const list = Array.isArray(a.p_students) ? a.p_students : [];
      if (list.length === 0 || list.length > 500) return err("invalid_students");
      if (!list.every(isOwn)) return err("forbidden");
      let n = 0;
      for (const s of list) if (cg.members[s]) { delete cg.members[s]; n++; }
      return { data: n, error: null };
    }
    case "set_student_display_name":
      if (!isOwn(a.p_student)) return err("forbidden");
      if (a.p_display_name !== null && !NAME_OK(a.p_display_name)) return err("invalid_display_name");
      cg.names[a.p_student] = a.p_display_name;
      return { data: { ok: true, display_name: a.p_display_name ?? "Elev" }, error: null };
  }
  return { data: null, error: null };
}

function builder(table) {
  const ops = [];
  const chain = {};
  for (const op of ["select", "eq", "neq", "in", "is", "not", "gte", "lte", "order", "limit", "update", "insert", "upsert"]) {
    chain[op] = (...args) => { ops.push({ op, args }); return chain; };
  }
  chain.maybeSingle = async () => { log({ table, ops, mode: "single" }); return resolveQuery(table, ops, "single"); };
  chain.single = chain.maybeSingle;
  chain.then = (res, rej) => {
    log({ table, ops, mode: "many" });
    return Promise.resolve(resolveQuery(table, ops, "many")).then(res, rej);
  };
  return chain;
}

export function createClient() {
  return {
    auth: {
      getSession: async () => ({ data: { session: currentSession() }, error: null }),
      signInWithPassword: async (creds) => {
        log({ auth: "signIn", email: creds.email });
        if (F().signInError) return { data: null, error: { message: F().signInError } };
        F().session = F().session || { user: { id: "student-1" } };
        try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(F().session)); } catch (e) {}
        return { data: { session: F().session }, error: null };
      },
      updateUser: async (attrs) => {
        log({ auth: "updateUser", hasPassword: typeof attrs.password === "string" });
        if (F().updateUserError) return { data: null, error: { message: F().updateUserError } };
        return { data: {}, error: null };
      },
      signOut: async () => {
        log({ auth: "signOut" });
        F().session = null;
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
        return { error: null };
      },
      setSession: async () => {
        log({ auth: "setSession" });
        const s = F().recoverySession;
        if (!s) return { data: null, error: { message: "stub" } };
        F().session = s;
        return { data: { session: s }, error: null };
      },
      resetPasswordForEmail: async () => ({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: (table) => builder(table),
    rpc: async (fn, args) => {
      log({ rpc: fn, args });
      const f = F();
      if (fn === "get_teacher_visibility") {
        if (f.rosterError) return { data: null, error: { message: f.rosterError } };
        return { data: (f.students || []).map(s => ({ ...s })), error: null };
      }
      if (fn === "get_my_students") {
        return { data: (f.students || []).map(s => ({
          student_id: s.student_id, display_name: s.display_name, xp: 0, prestige_score: 0,
          spotlight_label: s.spotlight_label ?? null, spotlight_message: s.spotlight_message ?? null,
          spotlight_set_at: null })), error: null };
      }
      if (fn === "get_student_overview") {
        return { data: f.overview ? [{ ...f.overview }] : [], error: null };
      }
      if (fn === "get_course_progress") {
        if (f.courseProgressError) return { data: null, error: { message: f.courseProgressError } };
        return { data: "courseProgress" in f ? f.courseProgress : null, error: null };
      }
      if (f.classGroups && CLASS_GROUP_RPCS.includes(fn)) return classGroupRpc(f, fn, args || {});
      return { data: null, error: null };
    },
    functions: {
      invoke: async (name, opts) => {
        const f = F();
        log({ invoke: name, body: opts?.body });
        if (name !== "create-student") return { data: null, error: { message: "unknown function" } };
        const r = f.createResponse ?? "ok";
        if (r === "ok") {
          const email = String(opts.body.email);
          f.students = f.students || [];
          const pupil = (sid, name) => ({
            student_id: sid, display_name: name,
            selected_grade: null, placement_band: null, current_band: 1, total_attempts: 0,
            recent_correct_pct: 0, trend: "stable", active_domains: null });
          const newId = "new-" + f.students.length;
          f.students.push(pupil(newId, email.split("@")[0]));
          // createAlsoAdds: another tab of the same teacher creates a pupil at the same moment (lands in the roster too)
          if (f.createAlsoAdds) f.students.push(pupil("tab2-" + f.students.length, String(f.createAlsoAdds)));
          // createOmitsId: an older create-student deployment that does not return the id yet
          return { data: f.createOmitsId ? { success: true } : { success: true, student_id: newId }, error: null };
        }
        const res = new Response(JSON.stringify({ error: r.code }), {
          status: r.status, headers: { "Content-Type": "application/json" } });
        return { data: null, error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: res } };
      },
    },
  };
}
`;

export const TEACHER_ID = "t-0000";

export function student(over: Record<string, unknown>) {
  return {
    student_id: "s-x", display_name: "elev", selected_grade: 7, placement_band: 3, current_band: 3,
    total_attempts: 12, recent_correct_pct: 75, trend: "stable", active_domains: null,
    ...over,
  };
}

// Three pupils: one placed, one who has chosen a grade but not finished placement, one brand new.
export const THREE_STUDENTS = [
  student({ student_id: "s-anna", display_name: "anna.h", selected_grade: 7, placement_band: 2, current_band: 3 }),
  student({ student_id: "s-bo",   display_name: "bo.k",   selected_grade: 8, placement_band: null, current_band: 1, total_attempts: 0 }),
  student({ student_id: "s-cy",   display_name: "cy.l",   selected_grade: null, placement_band: null, current_band: 1, total_attempts: 0 }),
];
