// Hold og navne (D-396 + D-395) — the teacher surface's pure data layer. No DOM, no network: everything here is
// deterministic and unit-tested (tests/unit/class-groups-admin-model.test.mjs).
//
// WHAT THE SERVER DECIDES. Who may create, rename, place, move or remove — and which names are valid — is decided by the
// SECURITY DEFINER functions of 20261203220300_class_groups_d396.sql and D-395's set_student_display_name on every call.
// This module only shapes what the teacher sees and pre-checks input so the teacher gets an answer before a round trip.

/** D-395's public.display_name_is_valid, mirrored: 1–32 characters, letters (incl. æøå), digits, space . _ -, trimmed,
 *  no double space. The server re-checks every value (function and CHECK constraint). */
const NAME_CHARS = /^[A-Za-z0-9ÆØÅæøåÄÖÜäöüÉéÈèÁáÍíÓóÚúÑñ._ -]+$/;

export function isValidAdminName(value) {
  if (typeof value !== "string") return false;
  const len = [...value].length;
  return len >= 1 && len <= 32 && value === value.trim() && !value.includes("  ") && NAME_CHARS.test(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v) => typeof v === "string" && v.length > 0 && v.length <= 64 && (UUID.test(v) || /^[A-Za-z0-9_-]+$/.test(v));

/**
 * get_class_group_roster() → { groups: [{ id, name, count }], byStudent: Map<id, { displayName, groupId }> }, or null when
 * the reply is not the contract (then the surface shows an error instead of guessing).
 */
export function normalizeRoster(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.groups) || !Array.isArray(data.students)) return null;
  const groups = [];
  const groupIds = new Set();
  for (const g of data.groups) {
    if (!g || !isId(g.id) || typeof g.name !== "string" || groupIds.has(g.id)) continue;
    const count = Number(g.member_count);
    groups.push({ id: g.id, name: g.name, count: Number.isFinite(count) && count >= 0 ? count : 0 });
    groupIds.add(g.id);
  }
  const byStudent = new Map();
  for (const s of data.students) {
    if (!s || !isId(s.student_id)) continue;
    byStudent.set(s.student_id, {
      displayName: typeof s.display_name === "string" && s.display_name !== "" ? s.display_name : null,
      groupId: isId(s.group_id) && groupIds.has(s.group_id) ? s.group_id : null,
    });
  }
  return { groups, byStudent };
}

/**
 * One row per pupil of the teacher's roster (get_teacher_visibility, the list the teacher already manages), joined with the
 * roster read. `login` is the login identity the teacher already sees; `socialName` the administrative name classmates see
 * (null = not registered); `groupId`/`groupName` null = groupless. Sorted by login identity (Danish collation).
 */
export function buildRows(visibility, roster) {
  if (!Array.isArray(visibility) || !roster) return [];
  const groupName = new Map(roster.groups.map((g) => [g.id, g.name]));
  const rows = [];
  const seen = new Set();
  for (const v of visibility) {
    if (!v || !isId(v.student_id) || seen.has(v.student_id)) continue;
    seen.add(v.student_id);
    const r = roster.byStudent.get(v.student_id) || { displayName: null, groupId: null };
    rows.push({
      id: v.student_id,
      login: typeof v.display_name === "string" && v.display_name !== "" ? v.display_name : "Elev",
      socialName: r.displayName,
      groupId: r.groupId,
      groupName: r.groupId ? groupName.get(r.groupId) ?? null : null,
    });
  }
  return rows.sort((a, b) => a.login.localeCompare(b.login, "da") || a.id.localeCompare(b.id));
}

/**
 * The name the teacher may APPROVE for a pupil without one: the login identity, only when it is a valid name. It is a
 * suggestion shown to the teacher, never written without the teacher's explicit approval (D-395: no automatic backfill
 * from a value the pupil may have changed).
 */
export function suggestionFor(row) {
  if (!row || row.socialName) return null;
  return isValidAdminName(row.login) ? row.login : null;
}

/** filter: "all" | "nogroup" | "noname" | "g:<group id>"; query matches login identity or name, case-insensitively. */
export function filterRows(rows, { query = "", filter = "all" } = {}) {
  const q = String(query || "").trim().toLocaleLowerCase("da");
  return (Array.isArray(rows) ? rows : []).filter((r) => {
    if (filter === "nogroup" && r.groupId) return false;
    if (filter === "noname" && r.socialName) return false;
    if (typeof filter === "string" && filter.startsWith("g:") && r.groupId !== filter.slice(2)) return false;
    if (!q) return true;
    return r.login.toLocaleLowerCase("da").includes(q) || (r.socialName || "").toLocaleLowerCase("da").includes(q);
  });
}

export function summarize(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return {
    total: list.length,
    noGroup: list.filter((r) => !r.groupId).length,
    noName: list.filter((r) => !r.socialName).length,
  };
}

/** The server's refusal codes in the teacher's words. The server's own text is never shown. */
const ERROR_TEXT = {
  forbidden: "Det har du ikke adgang til. Genindlæs siden, og prøv igen.",
  invalid_group_name: "Holdnavnet må have 1–32 tegn: bogstaver, tal, mellemrum, punktum, bindestreg og understreg.",
  invalid_display_name: "Navnet må have 1–32 tegn: bogstaver, tal, mellemrum, punktum, bindestreg og understreg.",
  invalid_students: "Vælg mellem 1 og 500 elever.",
  not_authenticated: "Din session er udløbet. Log ud og ind igen.",
  // D-395/D-396: registration is closed until the class boundary is live on both leaderboards (opening 20261203220460)
  "permission denied for function set_student_display_name":
    "Navne kan endnu ikke godkendes. Det åbnes, når holdene styrer begge ranglister. Intet er ændret.",
};
const ERROR_FALLBACK = "Det lykkedes ikke. Intet er ændret. Prøv igen om lidt.";

export function errorText(error) {
  const msg = String((error && (error.message || error)) || "");
  for (const code of Object.keys(ERROR_TEXT)) if (msg.includes(code)) return ERROR_TEXT[code];
  return ERROR_FALLBACK;
}

/** The backend of D-396 is not there (not applied yet): the surface stays hidden instead of showing an error. */
export function isMissingFunction(error) {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(String(error.message || ""));
}

/** "1 elev" / "12 elever". */
export function pupils(n) {
  return n === 1 ? "1 elev" : `${n} elever`;
}
