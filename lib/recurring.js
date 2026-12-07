/* LUXORA Platform — Retention & recurring revenue.
   Subscribe & Save: customer recurring delivery schedules (frequency, next shipment,
   pause/skip/cancel, per-cycle ledger that mints a real order each cycle) with a
   subscriber discount. Membership program: paid tiers whose
   benefits (free shipping, early access, bonus rewards, priority support) are data in
   meta_lists and apply at checkout. Renewals charge through the existing payments ledger.
   Feature flags: settings.features.subscribeSave / membership. */
"use strict";

const db = () => require("./db.js");
const { stamp } = require("./db.js");
/* schedules, cycles and memberships are state machines (lib/states.js): this engine asks what
   a state means (live, on hold, pending shipment…) and never names one. SQL values are bound */
const states = require("./states.js");
const inList = (machine, tag) => { const xs = states.tagged(machine, tag); return { sql: "(" + (xs.length ? xs.map(() => "?").join(",") : "NULL") + ")", args: xs }; };
const stHas = (m, st, t) => states.has(m, st) && states.is(m, st, t);
const J = (v, d) => require("./db.js").readJson(v, d == null ? {} : d);
/* Timestamps are stored in SQLite's datetime() shape ('YYYY-MM-DD HH:MM:SS', UTC, space
   separator) so lexicographic comparisons against datetime('now') are correct. Raw ISO
   'T'/'Z' strings sort *after* every same-day space-format string, which silently breaks
   same-day due/overdue detection — so every JS Date is normalised via db.stamp(). */

const FREQUENCIES = [30, 45, 60, 90];
const SCHED_STATUSES = ["active", "paused", "cancelled"];
const CYCLE_STATUSES = ["scheduled", "processing", "shipped", "delivered", "skipped", "failed"];
const MEM_STATUSES = ["active", "past_due", "cancelled"];

const BENEFITS = [{ key: "free_ship", name: "free_ship", effect: "free_shipping" }, { key: "early_access", name: "early_access", effect: "early_access" },
  { key: "priority_support", name: "priority_support", effect: "priority_support" }, { key: "bonus_rewards", name: "bonus_rewards", effect: "bonus_rewards" }, { key: "bonus_pct", name: "bonus_pct" }];
const TIERS = [
  { key: "free", name: "Free", price: 0, benefits: [], bonus_pct: 0 },
  { key: "plus", name: "Plus", price: 9.99, benefits: ["free_ship", "early_access"], bonus_pct: 2 },
  { key: "premier", name: "Premier", price: 14.99, benefits: ["free_ship", "early_access", "priority_support", "bonus_rewards"], bonus_pct: 5 }
];

function seed() {
  const D = db();
  const put = (name, label, items) => require("./registry.js").mergeList(name, label, items);
  put("recFrequencies", "Retention · Delivery frequencies (days)", FREQUENCIES.map(k => ({ key: k, name: "Every " + k + " days" })));
  put("recSchedStatuses", "Retention · Schedule statuses", SCHED_STATUSES.map(k => ({ key: k, name: k })));
  put("recCycleStatuses", "Retention · Cycle statuses", CYCLE_STATUSES.map(k => ({ key: k, name: k })));
  put("membershipTiers", "Retention · Membership tiers", TIERS);
  put("membershipStatuses", "Retention · Membership statuses", MEM_STATUSES.map(k => ({ key: k, name: k })));
  /* a benefit declares the checkout effect it grants (free_shipping, early_access…) */
  put("membershipBenefits", "Retention · Membership benefits", BENEFITS);
  require("./registry.js").addFields("membershipBenefits", BENEFITS, ["effect"]);
}

function tiers() { return J(db().get("SELECT items FROM meta_lists WHERE name='membershipTiers'")?.items, TIERS); }
function tierOf(key) { return tiers().find(t => t.key === key) || tiers()[0]; }

/* ---------------- Subscribe & Save ---------------- */
function createSchedule(tenantId, input) {
  const D = db();
  const freq = FREQUENCIES.includes(Number(input.frequency_days)) ? Number(input.frequency_days) : 30;
  const qty = Math.max(1, Math.min(99, Number(input.qty) || 1));
  const start = stamp(input.start_at || new Date(Date.now() + freq * 86400e3));
  const r = D.run("INSERT INTO recurring_schedules(tenant_id,owner,product_id,sku_id,qty,frequency_days,discount_pct,next_ship_at,status) VALUES(?,?,?,?,?,?,?,?,?)",
    tenantId, String(input.owner), String(input.product_id), input.sku_id ? Number(input.sku_id) : null, qty, freq,
    Number(input.discount_pct) || 0, start, states.initial("subscription_schedule"));
  const id = Number(r.lastInsertRowid);
  D.run("INSERT INTO recurring_cycles(schedule_id,tenant_id,status,at) VALUES(?,?,?,?)", id, tenantId, states.initial("subscription_cycle"), start);
  return scheduleById(D, tenantId, id);
}

function scheduleById(D, tenantId, id) {
  const s = D.get("SELECT * FROM recurring_schedules WHERE id=? AND tenant_id=?", Number(id), tenantId);
  if (!s) return null;
  s.cycles = D.all("SELECT * FROM recurring_cycles WHERE schedule_id=? ORDER BY at", s.id);
  return s;
}

function listSchedules(tenantId, owner) {
  const D = db();
  /* what the customer may do with each schedule is its state's "can:<action>" tags */
  return D.all("SELECT * FROM recurring_schedules WHERE tenant_id=? AND owner=? ORDER BY id DESC", tenantId, owner).map(s => ({
    ...s, cycles: D.all("SELECT * FROM recurring_cycles WHERE schedule_id=? ORDER BY at", s.id),
    can: Object.fromEntries((states.has("subscription_schedule", s.status) ? states.tags("subscription_schedule", s.status) : []).filter(t => t.startsWith("can:")).map(t => [t.slice(4), true]))
  }));
}

/* `owner` (when given) must match: a customer controls only their own Subscribe & Save
   schedule — any id in the store used to be pausable/cancellable by anyone */
function controlSchedule(tenantId, id, action, owner) {
  const D = db();
  const s = scheduleById(D, tenantId, id);
  if (!s || (owner != null && s.owner !== owner)) throw new Error("Unknown subscription " + id);
  /* an action is allowed where the state is tagged can:<action>; a state-changing one moves
     to the target the machine's `actions` declare */
  if (!stHas("subscription_schedule", s.status, "can:" + action) && (states.actionTarget("subscription_schedule", action) || action === "skip")) throw new Error("A " + s.status + " subscription cannot " + action);
  const target = states.actionTarget("subscription_schedule", action);
  if (target) D.run("UPDATE recurring_schedules SET status=? WHERE id=?", target, id);
  else if (stHas("subscription_schedule", s.status, "can:" + action)) {
    /* skip: the pending cycle is skipped and the next one scheduled */
    const next = stamp(new Date(new Date(s.next_ship_at).getTime() + s.frequency_days * 86400e3));
    const pd = inList("subscription_cycle", "pending_ship");
    D.run("UPDATE recurring_cycles SET status=? WHERE schedule_id=? AND status IN " + pd.sql + " AND at=?", states.first("subscription_cycle", "skipped"), id, ...pd.args, s.next_ship_at);
    D.run("UPDATE recurring_schedules SET next_ship_at=?, cycles_completed=cycles_completed+1 WHERE id=?", next, id);
    D.run("INSERT INTO recurring_cycles(schedule_id,tenant_id,status,at) VALUES(?,?,?,?)", id, tenantId, states.initial("subscription_cycle"), next);
  } else throw new Error("Unknown subscription action: " + action);
  return scheduleById(D, tenantId, id);
}

/* due now (or overdue) and still active */
function dueSchedules(tenantId) {
  const D = db();
  const lv = inList("subscription_schedule", "live");
  return D.all("SELECT s.* FROM recurring_schedules s WHERE s.tenant_id=? AND s.status IN " + lv.sql + " AND s.next_ship_at <= datetime('now')", tenantId, ...lv.args);
}

/* process one due cycle: marks it shipped and rolls the next shipment date.
   The order itself is created by the caller (checkout path) or recorded here against
   an existing order id when the platform processes the run. */
function processCycle(tenantId, id, orderRef) {
  const D = db();
  const s = scheduleById(D, tenantId, id);
  if (!s || !stHas("subscription_schedule", s.status, "live")) throw new Error("Schedule not active: " + id);
  const next = stamp(new Date(new Date(s.next_ship_at).getTime() + s.frequency_days * 86400e3));
  const pd = inList("subscription_cycle", "pending_ship");
  D.run("UPDATE recurring_cycles SET status=?, order_ref=? WHERE schedule_id=? AND status IN " + pd.sql + " AND at=?", states.first("subscription_cycle", "dispatched"), String(orderRef || ""), id, ...pd.args, s.next_ship_at);
  D.run("UPDATE recurring_schedules SET next_ship_at=?, cycles_completed=cycles_completed+1 WHERE id=?", next, id);
  return scheduleById(D, tenantId, id);
}

/* ---------------- Membership ---------------- */
function membershipOf(tenantId, owner) {
  const D = db();
  const m = D.get("SELECT * FROM memberships WHERE tenant_id=? AND owner=? ORDER BY id DESC LIMIT 1", tenantId, owner);
  if (!m) return { tier: "free", tier_detail: tierOf("free"), status: "none", benefits: [] };
  const t = tierOf(m.tier);
  if (!stHas("membership", m.status, "live")) return { ...m, tier_detail: t, benefits: [] };
  return { ...m, tier_detail: t, benefits: t.benefits || [] };
}

/* a paid tier is paid for: the price comes out of the member's wallet before the membership
   is activated. It used to record a 'captured' payment with no charge at all, and a
   client-sent `renew` flag skipped even that. */
function subscribeMembership(tenantId, owner, tierKey) {
  const D = db();
  const t = tierOf(tierKey);
  if (!t || !(Number(t.price) > 0)) throw new Error("Pick a paid tier");
  if (t.price > 0) {
    /* the wallet refuses a spend beyond what is available — that refusal is the check */
    try { require("./offers.js").debit(tenantId, owner, Number(t.price), "redeem", "membership:" + t.key, require("./defaults.js").currency(tenantId), "membership"); }
    catch (e) {
      /* Some storage adapters preserve a structured failure as `message` rather
         than an Error string. Normalize that boundary before deciding whether
         the membership charge failed for lack of funds. */
      const detail = e && typeof e.message === "object"
        ? (e.message.error || e.message.message || JSON.stringify(e.message))
        : String(e && e.message || e || "");
      const status = e && (e.status || (e.message && e.message.status));
      if (e && (e.code === "insufficient_available" || status === 402 || /not enough available|insufficient/i.test(detail)))
        throw new Error("Insufficient wallet balance for the " + (t.name || t.key) + " membership");
      throw e;
    }
    require("./row-records.js").created("payment", () => D.run("INSERT INTO payments(tenant_id,kind,order_id,invoice_id,gateway,method,amount,currency,fee,status,txn_ref) VALUES(?,'membership',NULL,NULL,'wallet','membership',?,?,0,?,'MEM-' || datetime('now'))", tenantId, t.price, require("./defaults.js").currency(tenantId), require("./states.js").first("payment", "settled")));
  }
  const renews = stamp(new Date(Date.now() + 30 * 86400e3));
  const lv = inList("membership", "live"), live = states.first("membership", "live");
  const ex = D.get("SELECT id FROM memberships WHERE tenant_id=? AND owner=? AND status IN " + lv.sql, tenantId, owner, ...lv.args);
  if (ex) D.run("UPDATE memberships SET tier=?, status=?, renews_at=? WHERE id=?", t.key, live, renews, ex.id);
  else D.run("INSERT INTO memberships(tenant_id,owner,tier,status,renews_at) VALUES(?,?,?,?,?)", tenantId, owner, t.key, live, renews);
  return membershipOf(tenantId, owner);
}

function cancelMembership(tenantId, owner) {
  const D = db();
  const lv = inList("membership", "live");
  D.run("UPDATE memberships SET status=? WHERE tenant_id=? AND owner=? AND status IN " + lv.sql, states.first("membership", "ended"), tenantId, owner, ...lv.args);
  return membershipOf(tenantId, owner);
}

function listMemberships(tenantId) {
  const D = db();
  return D.all("SELECT * FROM memberships WHERE tenant_id=? ORDER BY id DESC LIMIT 200", tenantId).map(m => ({ ...m, tier_detail: tierOf(m.tier) }));
}

/* benefits applied at checkout: free shipping overrides the carrier fee */
function checkoutBenefits(tenantId, owner) {
  const m = membershipOf(tenantId, owner);
  const active = stHas("membership", m.status, "live");
  /* the tier's benefits, as the effects their rows declare */
  const rows = J(db().get("SELECT items FROM meta_lists WHERE name='membershipBenefits'")?.items, BENEFITS);
  const effects = active ? m.benefits.map(b => ((rows.find(r => r && r.key === b) || {}).effect)).filter(Boolean) : [];
  return { effects, free_ship: effects.includes("free_shipping"), early_access: effects.includes("early_access"), bonus_pct: active ? ((m.tier_detail && m.tier_detail.bonus_pct) || 0) : 0, tier: m.tier };
}

module.exports = {
  seed, FREQUENCIES, SCHED_STATUSES, CYCLE_STATUSES, MEM_STATUSES, TIERS,
  tiers, tierOf,
  createSchedule, scheduleById, listSchedules, controlSchedule, dueSchedules, processCycle,
  membershipOf, subscribeMembership, cancelMembership, listMemberships, checkoutBenefits
};
