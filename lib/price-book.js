/* LUXORA Platform — the price book: what everything a store can get costs, and the platform's own
   billing of it (no outside billing service). lib/seed/price-book.json declares the shape.

   Every item a store can get — a module, a capability, a plan, an add-on — has price terms:
     { model: free | one_time | recurring | usage, amount, currency, interval: month | year,
       trial_days, unit }
   A price is a record setting on the kernel (billing.price.<kind>.<item>), assigned with a time
   window and answered by the resolver from the store's node: the store's own price, else one set
   for a place it serves, else the platform's list price. Where none is assigned the item's own
   catalogue price applies (a module's listed price, a plan's monthly price, an add-on's seed
   price), and finally the item is free. The billing settings (charge or give everything free, the
   grace days, what happens when an invoice stays unpaid, the plan to fall back to) are kernel
   settings resolved the same way.

   What a store has taken is a billing item (billing_items). A one-time price is invoiced once; a
   recurring one is invoiced each period at the price in force on the day it renews (a trial first,
   where the price gives one); a usage price is metered as it is used and invoiced with the store's
   next invoice. An invoice still unpaid after the grace days makes what it pays for fall back — a
   module or capability switched off, a plan dropped to the fallback plan, an add-on's allowance
   gone — unless the store keeps it regardless; paying the invoice brings it back. */
"use strict";
const SEED = require("./seed/price-book.json");
const PM = require("./seed/pricing-models.json").MODELS;
const M = { FREE: "free", RECURRING: "recurring", ONE_TIME: "one_time", USAGE: "usage", ONE_TIME_LABEL: "one-time" };
const KINDS = { MODULE: "module", CAPABILITY: "capability", PLAN: "plan", ADDON: "addon" };
const FALLBACK = { INTERVAL: "month", UNIT: "unit" };
const db = () => require("./db.js");
const K = () => require("./kernel.js"), C = () => require("./kernel-context.js"), ST = () => require("./stores.js");
const states = () => require("./states.js");
const fail = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const r2 = n => +Number(n || 0).toFixed(2);
const J = (v, d) => require("./db.js").readJson(v, d);
const NS = () => ST().NAMESPACE, H = () => ST().HIERARCHY;
const STATUS = SEED.statuses;
/* the models and intervals are registry lists (Data Studio); the seed is their first content */
const regList = (name, dflt) => { try { const l = require("./registry.js").list(name); return Array.isArray(l) && l.length ? l : dflt; } catch (e) { require("./logger.js").failed("lib/price-book.js", e); return dflt; } };
const models = () => regList(SEED.registries.models, SEED.models);
const MODELS_OF = () => models().map(m => typeof m === "string" ? m : m.key);
const intervals = () => { const l = regList(SEED.registries.intervals, null); return l ? Object.fromEntries(l.map(x => [x.key, Number(x.months)])) : SEED.intervals; };
const MODELS = SEED.models.map(m => m.key);
const nowSql = () => new Date().toISOString().slice(0, 19).replace("T", " ");

/* ---------- the settings ---------- */
function declare() {
  K().ensureTables(); C().ensureTables();
  try {
    const R = require("./registry.js");
    R.ensureList(SEED.registries.models, "Billing · price models", SEED.models.map(m => ({ ...m })));
    R.ensureList(SEED.registries.intervals, "Billing · intervals", Object.entries(SEED.intervals).map(([key, months]) => ({ key, name: key, months })));
  } catch (e) { require("./logger.js").failed("lib/price-book.js", e); }
  for (const d of Object.values(SEED.settings)) {
    const cur = C().settingOf(d.name, NS());
    if (!cur || cur.owner !== SEED.owner || cur.type !== d.type) C().declareSetting({ name: d.name, owner: SEED.owner, type: d.type, label: d.label, namespace: NS() }, SEED.actor);
    if (C().assignedAt(d.name, { namespace: NS() }) === undefined) C().assign(d.name, d.platformDefault, { namespace: NS() }, SEED.actor);
  }
}
const storeNode = tid => { try { return tid ? K().resolveIdentifier(ST().SCHEME, String(tid), {}) : null; } catch (e) { require("./logger.js").failed("lib/price-book.js", e); return null; } };
function resolveAt(tid, name) {
  const uid = storeNode(tid);
  let r = { resolved: false };
  try { r = C().resolve(name, { context: uid ? { [H()]: uid } : {}, namespaces: [NS()] }); } catch (e) { r = { resolved: false }; }
  if (!r.resolved) return { resolved: false };
  return { resolved: true, value: r.value, origin: !r.from.node ? "platform" : r.from.node === uid ? "store" : "place" };
}
/* the store's billing settings (or the platform's, for tid 0), each with where it came from */
function settingsFor(tid) {
  const out = {};
  for (const [k, d] of Object.entries(SEED.settings)) { const r = resolveAt(tid, d.name); out[k] = r.resolved ? r.value : d.platformDefault; out[k + "Origin"] = r.resolved ? r.origin : "platform"; }
  return out;
}
/* sets a billing setting for a store, or the platform's (scope platform); null clears a store's own */
function setSetting(tid, key, value, o, actor) {
  const d = SEED.settings[key]; if (!d) throw fail("Unknown billing setting: " + key);
  o = o || {};
  const scope = o.platform ? null : storeNode(tid);
  if (!o.platform && !scope) throw fail("This store is not on the kernel yet", 409);
  if (value === null || value === undefined || value === "" && d.type !== "text") {
    if (o.platform) throw fail("The platform's " + key + " cannot be cleared — set another value");
    return C().end(d.name, { namespace: NS(), scope }, actor || SEED.actor);
  }
  let v = value;
  if (d.type === "integer") { v = Number(value); if (!Number.isInteger(v) || v < 0) throw fail(key + " is a whole number of days, 0 or more"); }
  if (d.choices && !d.choices.includes(v)) throw fail(key + " is one of " + d.choices.join(", "));
  if (key === "fallbackPlan" && v !== "" && !db().get("SELECT id FROM plans WHERE id=? OR name=?", Number(v) || -1, String(v))) throw fail("No plan " + v);
  return C().assign(d.name, v, { namespace: NS(), scope, validFrom: o.from, validTo: o.to }, actor || SEED.actor);
}

/* ---------- the catalogue: everything a store can get ---------- */
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "item";
const planKey = p => "p" + p.id;
const planOf = key => { const m = /^p(\d+)$/.exec(String(key || "")); return m ? db().get("SELECT * FROM plans WHERE id=?", Number(m[1])) : null; };
function catalogue() {
  const out = [];
  for (const m of db().all("SELECT id, name, price, price_type, currency FROM modules ORDER BY position")) out.push({ kind: KINDS.MODULE, key: m.id, name: m.name });
  try { for (const c of require("./capabilities.js").catalog().filter(c => c.enabled !== false)) out.push({ kind: KINDS.CAPABILITY, key: c.key, name: c.label || c.key }); } catch (e) { require("./logger.js").failed("lib/price-book.js", e); }
  for (const p of db().all("SELECT id, name FROM plans ORDER BY position")) out.push({ kind: KINDS.PLAN, key: planKey(p), name: p.name });
  for (const a of SEED.addons) out.push({ kind: KINDS.ADDON, key: a.key, name: a.name });
  return out;
}
const known = (kind, key) => {
  if (!SEED.kinds[kind]) return false;
  if (kind === KINDS.MODULE) return !!db().get("SELECT id FROM modules WHERE id=?", String(key));
  if (kind === KINDS.CAPABILITY) { try { return !!require("./capabilities.js").catalogRow(String(key)); } catch (e) { require("./logger.js").failed("lib/price-book.js", e); return false; } }
  if (kind === KINDS.PLAN) return !!planOf(key);
  return SEED.addons.some(a => a.key === key);
};
/* the group an item belongs to (its category, domain or group), from the item's own record */
function groupOf(kind, key) {
  const by = (SEED.kinds[kind] || {}).groupBy; if (!by) return null;
  if (kind === KINDS.MODULE) { const m = db().get("SELECT category FROM modules WHERE id=?", String(key)); return m && m.category ? slug(m.category) : null; }
  if (kind === KINDS.CAPABILITY) { try { const c = require("./capabilities.js").catalogRow(String(key)); return c && c.domain ? slug(c.domain) : null; } catch (e) { require("./logger.js").failed("lib/price-book.js", e); return null; } }
  const a = SEED.addons.find(x => x.key === key); return a && a.group ? slug(a.group) : null;
}
function groups(kind) {
  if (kind === KINDS.MODULE) return [...new Set(db().all("SELECT category FROM modules").map(r => r.category).filter(Boolean).map(slug))];
  if (kind === KINDS.CAPABILITY) { try { return [...new Set(require("./capabilities.js").catalog().map(c => c.domain).filter(Boolean).map(slug))]; } catch (e) { require("./logger.js").failed("lib/price-book.js", e); return []; } }
  if (kind === KINDS.ADDON) return [...new Set(SEED.addons.map(a => a.group).filter(Boolean).map(slug))];
  return [];
}
/* the price settings an item is priced by, most particular first: the item, its group, its kind */
const levelName = (kind, level, key) => SEED.pricePrefix + "." + kind + "." + (level === "kind" ? "all" : level + "." + slug(key));
const priceSetting = (kind, key) => levelName(kind, "item", key);
function levelsOf(kind, key) {
  const out = [{ level: "item", name: levelName(kind, "item", key) }];
  const g = groupOf(kind, key); if (g) out.push({ level: "group", group: g, name: levelName(kind, "group", g) });
  out.push({ level: "kind", name: levelName(kind, "kind") });
  return out;
}

/* terms checked and normalised: what is free has no amount */
function clean(terms) {
  const t = terms || {};
  if (!MODELS_OF().includes(t.model)) throw fail("model is one of " + MODELS_OF().join(", "));
  if (t.model === M.FREE) return { model: M.FREE };
  const amount = Number(t.amount);
  if (!(amount >= 0)) throw fail("amount is 0 or more");
  const out = { model: t.model, amount: +amount.toFixed(4), currency: String(t.currency || require("./defaults.js").platformCurrency()).toUpperCase() };
  if (t.model === M.RECURRING) { out.interval = t.interval || FALLBACK.INTERVAL;
    if (!(out.interval in intervals())) throw fail("interval is one of " + Object.keys(intervals()).join(", "));
    const trial = Number(t.trial_days || 0); if (!(Number.isInteger(trial) && trial >= 0)) throw fail("trial_days is a whole number of days");
    if (trial) out.trial_days = trial;
  }
  if (t.model === M.USAGE) out.unit = String(t.unit || FALLBACK.UNIT).slice(0, 40);
  return out;
}
/* the item's own catalogue price, where no price is assigned on the kernel */
function catalogueTerms(kind, key) {
  const cur = require("./defaults.js").platformCurrency();
  const from = (SEED.kinds[kind] || {}).listFrom;
  if (from === KINDS.MODULE) {
    const m = db().get("SELECT price, price_type, currency FROM modules WHERE id=?", String(key));
    if (!m || !(Number(m.price) > 0)) return null;
    return m.price_type === M.RECURRING ? { model: M.RECURRING, amount: Number(m.price), currency: m.currency || cur, interval: FALLBACK.INTERVAL } : { model: M.ONE_TIME, amount: Number(m.price), currency: m.currency || cur };
  }
  if (from === KINDS.PLAN) { const p = planOf(key); return p && Number(p.price_month) > 0 ? { model: M.RECURRING, amount: Number(p.price_month), currency: p.currency || cur, interval: FALLBACK.INTERVAL } : null; }
  if (from === KINDS.ADDON) { const a = SEED.addons.find(x => x.key === key); return a && a.listPrice ? { currency: cur, ...a.listPrice } : null; }
  return null;
}
/* what an item costs a store now, and why: from the item, its group or its kind — at each, the
   store's own, a place's or the platform's — else the catalogue's price, else free */
function priceOf(tid, kind, key, o) {
  if (!known(kind, key)) throw fail("Unknown " + kind + ": " + key, 404);
  /* the item's own price, then its own catalogue price (a fact of the item), then its group's, then its kind's */
  let terms = null, origin = null, level = null;
  for (const l of levelsOf(kind, key)) {
    if (l.level !== "item" && !terms) { const c = catalogueTerms(kind, key); if (c) { terms = c; origin = "catalogue"; level = "item"; break; } }
    if (!C().settingOf(l.name, NS())) continue;
    const r = resolveAt(tid, l.name);
    if (r.resolved) { terms = r.value; origin = r.origin; level = l.level; break; }
  }
  if (!terms) { terms = { model: M.FREE }; origin = M.FREE; }
  if (!(o && o.ignoreMode) && tid && settingsFor(tid).mode === M.FREE && terms.model !== M.FREE) return { terms: { model: M.FREE }, list: terms, origin: "mode", level, label: SEED.origins.mode };
  return { terms, origin, level, label: SEED.origins[origin] + (level && level !== "item" ? " (" + (SEED.levels.find(x => x.key === level) || {}).name + ")" : "") };
}
/* sets a price at a level — the item (key), its group (o.level "group", key the group) or the whole
   kind (o.level "kind") — as the platform's list price, a store's own (o.tenant) or a place's
   (o.place), in a window (o.from, o.to); null clears it */
function setPrice(kind, key, terms, o, actor) {
  o = o || {};
  const level = o.level || "item";
  if (!SEED.kinds[kind]) throw fail("Unknown kind " + kind + " — one of " + Object.keys(SEED.kinds).join(", "), 404);
  if (level === "item" && !known(kind, key)) throw fail("Unknown " + kind + ": " + key, 404);
  if (level === "group" && !groups(kind).includes(slug(key))) throw fail("Unknown " + ((SEED.kinds[kind] || {}).groupName || "group") + ": " + key + (groups(kind).length ? " — one of " + groups(kind).join(", ") : ""), 404);
  if (!["item", "group", "kind"].includes(level)) throw fail("level is item, group or kind");
  const name = levelName(kind, level, key);
  if (!C().settingOf(name, NS())) C().declareSetting({ name, owner: SEED.owner, type: "record", label: "Price of " + kind + " " + key, namespace: NS() }, SEED.actor);
  let scope = null;
  if (o.tenant) { scope = storeNode(o.tenant); if (!scope) throw fail("This store is not on the kernel yet", 409); }
  else if (o.place) { const P = require("./places.js"); scope = P.byCode(String(o.place).toUpperCase()); if (!scope) throw fail("Unknown place " + o.place); }
  if (terms === null) {
    if (C().assignedAt(name, { namespace: NS(), scope }) === undefined) return 0;
    return C().end(name, { namespace: NS(), scope, from: o.from }, actor || SEED.actor);
  }
  return C().assign(name, clean(terms), { namespace: NS(), scope, validFrom: o.from, validTo: o.to }, actor || SEED.actor);
}

/* ---------- billing what a store takes ---------- */
const itemRow = (tid, kind, key) => db().get("SELECT * FROM billing_items WHERE tenant_id=? AND kind=? AND item=? AND status<>? ORDER BY id DESC LIMIT 1", Number(tid), kind, String(key), STATUS.ended);
const addMonths = (sqlTime, months) => db().get("SELECT datetime(?, ?) t", sqlTime, "+" + Number(months) + " months").t;
const addDays = (sqlTime, days) => db().get("SELECT datetime(?, ?) t", sqlTime, "+" + Number(days) + " days").t;
const labelOf = (kind, key) => (catalogue().find(c => c.kind === kind && c.key === key) || {}).name || key;
function invoiceItem(tid, row, terms, periodLabel) {
  const units = Math.max(1, Number(row.units) || 1);
  const amount = r2(Number(terms.amount) * units);
  if (!(amount > 0)) return null;
  const inv = require("./billing.js").issueInvoice(Number(tid), { currency: terms.currency, note: labelOf(row.kind, row.item),
    lines: [{ kind: row.kind, description: labelOf(row.kind, row.item) + (periodLabel ? " — " + periodLabel : "") + (units > 1 ? " × " + units : ""), qty: units, unit_amount: Number(terms.amount), amount, ref: "item:" + row.id }] });
  db().run("UPDATE billing_items SET invoice_id=? WHERE id=?", inv.id, row.id);
  return inv;
}
/* a store takes an item: billed by its price now. `units` is how many (an add-on's allowance) */
function acquire(tid, kind, key, o) {
  o = o || {};
  const p = priceOf(tid, kind, key), t = p.terms, now = nowSql();
  const units = Math.max(1, Math.floor(Number(o.units) || 1));
  const ex = itemRow(tid, kind, key);
  if (ex && ex.status !== STATUS.fallback && Number(ex.units) === units) return view(ex);
  if (ex) db().run("UPDATE billing_items SET status=?, ended_at=? WHERE id=?", STATUS.ended, now, ex.id);
  let status = STATUS.active, periodEnd = null;
  if (t.model === M.RECURRING) periodEnd = t.trial_days ? addDays(now, t.trial_days) : addMonths(now, intervals()[t.interval || FALLBACK.INTERVAL] || 1);
  if (t.model === M.RECURRING && t.trial_days) status = STATUS.trial;
  const id = Number(db().run("INSERT INTO billing_items(tenant_id, kind, item, model, amount, currency, interval_key, units, status, period_start, period_end, started_at, origin, note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    Number(tid), kind, String(key), t.model, Number(t.amount || 0), t.currency || "", t.interval || "", units, status, now, periodEnd, now, p.origin, String(o.note || "").slice(0, 200)).lastInsertRowid);
  const row = db().get("SELECT * FROM billing_items WHERE id=?", id);
  if (t.model === M.ONE_TIME) invoiceItem(tid, row, t, M.ONE_TIME_LABEL);
  if (t.model === M.RECURRING && !t.trial_days) invoiceItem(tid, row, t, "first " + (t.interval || FALLBACK.INTERVAL));
  return view(db().get("SELECT * FROM billing_items WHERE id=?", id));
}
/* a store gives an item up: nothing more is billed for it */
function release(tid, kind, key) {
  const ex = itemRow(tid, kind, key); if (!ex) return null;
  db().run("UPDATE billing_items SET status=?, ended_at=? WHERE id=?", STATUS.ended, nowSql(), ex.id);
  return view(db().get("SELECT * FROM billing_items WHERE id=?", ex.id));
}
/* a use of a per-unit item (AI units…): metered at its price now, invoiced with the store's next invoice */
function use(tid, key, qty) {
  const p = priceOf(tid, KINDS.ADDON, key);
  if (p.terms.model !== M.USAGE || !(Number(p.terms.amount) > 0)) return { billed: 0 };
  const q = Number(qty) || 0; if (!(q > 0)) return { billed: 0 };
  require("./billing.js").meter(Number(tid), KINDS.ADDON + ":" + key, labelOf(KINDS.ADDON, key), q, Number(p.terms.amount), { currency: p.terms.currency, ref: key });
  return { billed: r2(q * Number(p.terms.amount)) };
}
/* what an add-on adds to a plan limit (max_products, max_orders_month) for a store now */
function allowance(tid, limit) {
  let n = 0;
  for (const a of SEED.addons.filter(x => x.limit === limit)) {
    const r = itemRow(tid, KINDS.ADDON, a.key);
    if (r && (r.status === STATUS.active || r.status === STATUS.trial || r.status === STATUS.unpaid)) n += Number(r.units || 0) * Number(a.per || 0);
  }
  return n;
}
const view = r => r && { id: r.id, kind: r.kind, item: r.item, name: labelOf(r.kind, r.item), model: r.model, amount: r.amount, currency: r.currency, interval: r.interval_key || null, units: r.units, status: r.status, period_end: r.period_end, invoice_id: r.invoice_id, origin: r.origin, started_at: r.started_at };
const itemsOf = tid => db().all("SELECT * FROM billing_items WHERE tenant_id=? ORDER BY id DESC LIMIT 300", Number(tid)).map(view);

/* ---------- falling back, and coming back ---------- */
function fallBack(tid, row) {
  const k = row.kind, key = row.item;
  try {
    if (k === KINDS.MODULE) { const M = require("./modules.js"), m = M.moduleRow(key); if (m) M.unapplyModule(Number(tid), m); }
    else if (k === KINDS.CAPABILITY) require("./capabilities.js").disable(Number(tid), key);
    else if (k === KINDS.PLAN) {
      const fb = settingsFor(tid).fallbackPlan;
      const plan = fb ? db().get("SELECT * FROM plans WHERE id=? OR name=?", Number(fb) || -1, String(fb)) : db().get("SELECT * FROM plans ORDER BY position, id LIMIT 1");
      if (plan) db().run("UPDATE subscriptions SET plan_id=? WHERE tenant_id=?", plan.id, Number(tid));
    }
  } catch (e) { console.error("billing fallback:", e.message); }
  db().run("UPDATE billing_items SET status=? WHERE id=?", STATUS.fallback, row.id);
}
function comeBack(tid, row) {
  const k = row.kind, key = row.item;
  try {
    if (k === KINDS.MODULE) { const M = require("./modules.js"), m = M.moduleRow(key); if (m) M.applyModule(Number(tid), m, {}); }
    else if (k === KINDS.CAPABILITY) require("./capabilities.js").enable(Number(tid), key);
    else if (k === KINDS.PLAN) { const p = planOf(key); if (p) db().run("UPDATE subscriptions SET plan_id=? WHERE tenant_id=?", p.id, Number(tid)); }
  } catch (e) { console.error("billing restore:", e.message); }
  db().run("UPDATE billing_items SET status=? WHERE id=?", STATUS.active, row.id);
}
const invoiceOf = id => id ? db().get("SELECT * FROM invoices WHERE id=?", Number(id)) : null;
const paid = inv => !!inv && states().is("invoice", inv.status, "success");

/* the sweep (on a cadence, on one server): renewals at the price in force now, trials ending,
   unpaid invoices past their grace falling back, paid ones coming back */
function sweep(at) {
  const now = at || nowSql(), out = { renewed: 0, fellBack: 0, restored: 0, usage: 0 };
  const open = db().all("SELECT * FROM billing_items WHERE status IN (?,?,?,?)", STATUS.trial, STATUS.active, STATUS.unpaid, STATUS.fallback);
  for (const row of open) {
    const tid = row.tenant_id, inv = invoiceOf(row.invoice_id), cfg = settingsFor(tid);
    if (row.status === STATUS.fallback || row.status === STATUS.unpaid) { if (paid(inv)) { if (row.status === STATUS.fallback) comeBack(tid, row); else db().run("UPDATE billing_items SET status=? WHERE id=?", STATUS.active, row.id); out.restored++; } continue; }
    if (inv && !paid(inv) && db().get("SELECT datetime(?, ?) <= ? late", inv.issued_at, "+" + Number(cfg.graceDays) + " days", now).late) {
      if (cfg.onUnpaid === "fallback") { fallBack(tid, row); out.fellBack++; } else db().run("UPDATE billing_items SET status=? WHERE id=?", STATUS.unpaid, row.id);
      continue;
    }
    if (row.model === M.RECURRING && row.period_end && row.period_end <= now) {
      /* renewed at the price in force today: a change of list price or a store's own reaches it here */
      const p = priceOf(tid, row.kind, row.item);
      const t = p.terms;
      const months = intervals()[t.interval || row.interval_key || FALLBACK.INTERVAL] || 1;
      const next = addMonths(row.period_end, months);
      db().run("UPDATE billing_items SET status=?, model=?, amount=?, currency=?, interval_key=?, period_start=?, period_end=?, origin=? WHERE id=?",
        STATUS.active, t.model, Number(t.amount || 0), t.currency || row.currency, t.interval || row.interval_key, row.period_end, t.model === M.RECURRING ? next : null, p.origin, row.id);
      if (t.model === M.RECURRING) invoiceItem(tid, db().get("SELECT * FROM billing_items WHERE id=?", row.id), t, (t.interval || FALLBACK.INTERVAL) + " from " + String(row.period_end).slice(0, 10));
      else if (t.model === M.ONE_TIME) invoiceItem(tid, db().get("SELECT * FROM billing_items WHERE id=?", row.id), t, M.ONE_TIME_LABEL);
      out.renewed++;
    }
  }
  /* metered use from earlier months goes on an invoice of its own */
  const month = now.slice(0, 7);
  for (const t of db().all("SELECT DISTINCT tenant_id FROM usage_records WHERE billed=0 AND kind LIKE 'addon:%' AND period<?", month)) {
    const rows = db().all("SELECT * FROM usage_records WHERE tenant_id=? AND billed=0 AND kind LIKE 'addon:%' AND period<?", t.tenant_id, month);
    const lines = rows.filter(u => u.amount > 0).map(u => ({ kind: M.USAGE, description: u.description + " — " + u.period, qty: u.qty, unit_amount: u.unit_amount, amount: u.amount, ref: M.USAGE + ":" + u.id }));
    if (lines.length) { require("./billing.js").issueInvoice(t.tenant_id, { lines, currency: rows[0].currency, note: "Usage" }); out.usage++; }
    for (const u of rows) db().run("UPDATE usage_records SET billed=1 WHERE id=?", u.id);
  }
  return out;
}
let timer = null;
function start() {
  if (timer) return;
  const tick = () => { timer = setTimeout(async () => { try { await require("./cluster.js").once("billing", 3600000, () => sweep()); } catch (e) { require("./logger.js").failed("lib/price-book.js", e); } tick(); }, 3600000); if (timer.unref) timer.unref(); };
  tick();
}

module.exports = { SEED, groups, groupOf, levelsOf, models, intervals, declare, settingsFor, setSetting, catalogue, priceOf, setPrice, acquire, release, use, allowance, itemsOf, sweep, start, planKey, MODELS };
