/* LUXORA Platform — Data Studio: what an operator may ask of the entity definitions and their
   records. How types refer to each other, how two stores' definitions differ, a query over any
   dataset, a checked import, and what a record said at any time. It reads the one entity engine
   (lib/entity.js) and the kernel's record of belief (lib/kernel.js); it declares no type itself. */
"use strict";
const { all, get } = require("./db.js");
const entity = require("./entity.js");
const governance = require("./governance.js");
const K = require("./kernel.js");

const fail = (m, status) => { const e = new Error(m); e.status = status || 400; throw e; };
const refOf = f => { const m = /^ref:(.+)$/.exec(String(f.type)); return m ? m[1] : null; };
const readable = def => def && (def.storage === "json" || !!def.table);

/* ---------- how types refer to each other ---------- */
function graph(tenantId, may) {
  const defs = Object.entries(entity.allEntities(tenantId)).filter(([k, d]) => readable(d) && may(k, d));
  const known = new Map(defs), edges = [];
  for (const [k, d] of defs) for (const f of d.fields || []) { const to = refOf(f); if (to && known.has(to)) edges.push({ from: k, field: f.key, label: f.label, to, required: !!f.required }); }
  const linked = new Set(edges.flatMap(e => [e.from, e.to]));
  return { total: defs.length, edges, nodes: defs.filter(([k]) => linked.has(k)).map(([k, d]) => ({ key: k, label: d.label || d.name || k, icon: d.icon || "", fields: d.fields.length, extended: d.fields.filter(f => f.ext).length })) };
}

/* ---------- how two scopes' definitions differ ---------- */
const FIELD_FACTS = ["label", "type", "required", "list", "readonly", "options", "pattern", "format", "min", "max", "gt", "perm"];
const DEF_FACTS = ["label", "storage", "perm"];
const changes = (facts, a, b) => facts.filter(k => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)).map(k => ({ fact: k, from: a[k] ?? null, to: b[k] ?? null }));
function diff(from, to, may) {
  const A = entity.allEntities(from), B = entity.allEntities(to), out = [];
  for (const key of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    const a = A[key], b = B[key];
    if (a === b || !may(key, a || b)) continue;
    const label = (b || a).label || key;
    if (!a || !b) { out.push({ key, label, change: a ? "removed" : "added", fields: (a || b).fields.length }); continue; }
    const fa = new Map(a.fields.map(f => [f.key, f])), fb = new Map(b.fields.map(f => [f.key, f])), fields = [];
    for (const k of new Set([...fa.keys(), ...fb.keys()])) {
      const x = fa.get(k), y = fb.get(k);
      if (!x || !y) fields.push({ key: k, label: (x || y).label, change: x ? "removed" : "added", type: (x || y).type });
      else { const c = changes(FIELD_FACTS, x, y); if (c.length) fields.push({ key: k, label: y.label, change: "changed", facts: c }); }
    }
    const own = changes(DEF_FACTS, a, b);
    if (fields.length || own.length) out.push({ key, label, change: "changed", facts: own, fields });
  }
  return out;
}

/* ---------- a query over any dataset ---------- */
const NUMERIC = new Set(["number", "money"]);
const blank = v => v == null || v === "";
const same = (v, x) => String(v).toLowerCase() === String(x).toLowerCase();
const truth = v => /^(1|true|yes|on)$/i.test(String(v));
const order = (f, a, b) => NUMERIC.has(f.type) ? Number(a) - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
const equal = (f, v, x) => f.type === "bool" ? truth(v) === truth(x) : NUMERIC.has(f.type) ? !blank(v) && Number(v) === Number(x) : same(blank(v) ? "" : v, x);
const text = v => String(blank(v) ? "" : typeof v === "object" ? JSON.stringify(v) : v).toLowerCase();
/* each operator: its wording, whether it takes a value, which fields it reads, and its test */
const ordered = f => NUMERIC.has(f.type) || f.type === "date" || f.type === "readonly";
const OPERATORS = {
  is: { label: "is", fits: () => true, test: equal },
  is_not: { label: "is not", fits: () => true, test: (f, v, x) => !equal(f, v, x) },
  contains: { label: "contains", fits: f => !NUMERIC.has(f.type) && f.type !== "bool", test: (f, v, x) => text(v).includes(text(x)) },
  starts: { label: "starts with", fits: f => !NUMERIC.has(f.type) && f.type !== "bool", test: (f, v, x) => text(v).startsWith(text(x)) },
  one_of: { label: "is one of", fits: f => f.type !== "bool", test: (f, v, x) => String(x).split(",").some(p => equal(f, v, p.trim())) },
  more: { label: "is more than", fits: ordered, test: (f, v, x) => !blank(v) && order(f, v, x) > 0 },
  at_least: { label: "is at least", fits: ordered, test: (f, v, x) => !blank(v) && order(f, v, x) >= 0 },
  less: { label: "is less than", fits: ordered, test: (f, v, x) => !blank(v) && order(f, v, x) < 0 },
  at_most: { label: "is at most", fits: ordered, test: (f, v, x) => !blank(v) && order(f, v, x) <= 0 },
  empty: { label: "is empty", bare: true, fits: () => true, test: (f, v) => blank(v) },
  filled: { label: "is not empty", bare: true, fits: () => true, test: (f, v) => !blank(v) }
};
const operatorsFor = f => Object.entries(OPERATORS).filter(([, o]) => o.fits(f)).map(([key]) => key);
const operators = () => Object.entries(OPERATORS).map(([key, o]) => ({ key, label: o.label, bare: !!o.bare }));
/* the most rows one query reads, and how many it reads at a time */
const SCAN = { most: 100000, page: 2000, answer: 500 };
/* a query is checked whole before anything is read */
function compile(fields, spec) {
  const by = new Map(fields.map(f => [f.key, f]));
  const conditions = (spec.conditions || []).map(c => {
    const f = by.get(c && c.field), o = c && Object.hasOwn(OPERATORS, c.op) && OPERATORS[c.op];
    if (!f) fail("Unknown field: " + (c && c.field));
    if (!o || !o.fits(f)) fail(`“${f.label}” cannot be asked that`);
    if (!o.bare && blank(c.value)) fail(`Give “${f.label}” a value`);
    if (NUMERIC.has(f.type) && !o.bare && String(c.value).split(",").some(x => isNaN(Number(x)))) fail(`“${f.label}” takes a number`);
    return row => o.test(f, row[f.key], c.value);
  });
  if (spec.sort && !by.has(spec.sort)) fail("Unknown field: " + spec.sort);
  return { sort: spec.sort ? by.get(spec.sort) : null, keep: !conditions.length ? () => true : spec.any ? r => conditions.some(t => t(r)) : r => conditions.every(t => t(r)) };
}
/* fields: the ones the asker may read; only those are asked about and answered */
function query(key, spec, fields) {
  const q = compile(fields, spec), def = entity.allEntities(spec.tenantId)[key], found = [];
  let read = 0, whole = false;
  while (read < SCAN.most) {
    const rows = entity.listEntitiesGlobal(key, { tenantId: spec.tenantId, hideDeleted: governance.isSoft(key), page: { size: SCAN.page, offset: read } });
    for (const r of rows) if (q.keep(r)) found.push(r);
    read += rows.read;
    if (rows.read < SCAN.page) { whole = true; break; }
  }
  if (q.sort) { const k = q.sort.key, d = spec.desc ? -1 : 1; found.sort((a, b) => blank(a[k]) || blank(b[k]) ? blank(a[k]) - blank(b[k]) : d * order(q.sort, a[k], b[k])); }
  const pk = def.pk || "id", from = Math.max(0, Number(spec.offset) || 0), show = ["id", pk, "tenant_id", ...fields.map(f => f.key)];
  return { total: found.length, read, whole, rows: found.slice(from, from + Math.min(SCAN.answer, Math.max(1, Number(spec.limit) || 100))).map(r => Object.fromEntries(show.filter(k => r[k] !== undefined).map(k => [k, r[k]]))) };
}

/* ---------- a checked import: each row is written and undone, so what is reported is what the
   real import would say ---------- */
function tryRows(tenantId, key, rows) {
  const failed = [];
  rows.forEach((row, i) => {
    const t = K.internal.dryRun(() => { const r = entity.createEntity(tenantId, key, { ...row }); if (r.error) throw new Error(r.error); });
    if (!t.ok) failed.push({ index: i + 1, error: t.error });
  });
  /* what a write refreshes elsewhere is refreshed again from what is really stored */
  entity.propagate(key);
  return failed;
}

/* ---------- what a record said, and when ---------- */
function rowOf(def, tenantId, id) {
  if (def.storage === "json") return get("SELECT * FROM entity_data WHERE id=?" + (tenantId ? " AND tenant_id=?" : ""), ...[Number(id), ...(tenantId ? [tenantId] : [])]);
  const scoped = !def.platformOnly && !def.noTenant;
  const keys = def.composite ? String(id).split("|") : [def.pkType === "text" ? String(id) : Number(id)];
  return get(`SELECT * FROM ${def.table} WHERE ${def.pk}=?${def.composite ? ` AND ${def.pk2}=?` : ""}${scoped ? " AND tenant_id=?" : ""}`, ...keys, ...(scoped ? [tenantId] : []));
}
const parsed = s => { try { return JSON.parse(s || "{}") || {}; } catch (e) { if (!(e instanceof SyntaxError)) throw e; return {}; } };
/* kernel records answer in both times: when it was true, and when the platform came to believe it.
   Any other record answers in recorded time, from the audit trail of its edits. */
function timeline(key, id, tenantId, fields) {
  const def = entity.allEntities(tenantId)[key], row = rowOf(def, tenantId, id);
  if (!row) fail("Not found", 404);
  if (row.uid && K.internal.nodeRow(row.uid)) {
    const kind = K.internal.kindForNode(row.uid).k, declared = new Map(kind.attributes.map(a => [a.key, a]));
    const hidden = new Set(entity.allEntities(tenantId)[key].fields.map(f => f.key).filter(k => !fields.some(f => f.key === k)));
    const versions = K.history(row.uid).map(v => ({ validFrom: v.validFrom, validTo: v.validTo, recordedFrom: K.recordedAt(v.recordedFrom), recordedTo: v.recordedTo == null ? null : K.recordedAt(v.recordedTo),
      values: Object.fromEntries(Object.entries(v.attributes).filter(([k]) => !hidden.has(k)).map(([k, x]) => [k, (declared.get(k) || {}).sensitive ? "•••" : K.text(x)])) }));
    return { times: 2, fields: kind.attributes.filter(a => !hidden.has(a.key)).map(a => ({ key: a.key, label: a.label })), versions };
  }
  const may = new Set(fields.map(f => f.key)), scoped = !def.platformOnly && !def.noTenant, values = {}, versions = [];
  /* a text key may repeat between stores, so only the store's own trail tells its story */
  const own = scoped && (def.pkType === "text" || def.composite);
  for (const a of all("SELECT action, meta, actor_name, created_at FROM audit_log WHERE entity=? AND entity_id=?" + (own ? " AND tenant_id=?" : "") + " ORDER BY id", ...[key, String(id), ...(own ? [tenantId] : [])])) {
    const said = Object.fromEntries(Object.entries(parsed(a.meta)).filter(([k]) => may.has(k)));
    Object.assign(values, said);
    if (versions.length) versions[versions.length - 1].recordedTo = a.created_at;
    versions.push({ recordedFrom: a.created_at, recordedTo: null, action: a.action, by: a.actor_name, changed: Object.keys(said), values: { ...values } });
  }
  return { times: 1, fields: fields.map(f => ({ key: f.key, label: f.label })), versions };
}

module.exports = { graph, diff, query, compile, operators, operatorsFor, tryRows, timeline, SCAN };
