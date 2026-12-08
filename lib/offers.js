/* LUXORA Platform — Central Offers / Coupons / Discounts / Wallet engine.
   ONE reusable service (like registry.js / ai.js / modules.js) that any surface — storefront cart,
   checkout, platform subscription billing, AI metering, or a client API — calls to compute discounts,
   credits, free-shipping and coupon redemptions. Everything (types, scopes, channels, directions,
   funders, coupon kinds, limits) is DATA in meta_lists; new offer types/scope rules are added without
   code. Every offer is a row of `offers` — the per-store promotions it once read beside them were
   moved into it (portPromotions), so there is one record and one evaluation for every offer. */
"use strict";
/* seed data (lib/seed/offers.json): data, not code — the registries are seeded from it */
const SEED_OFFERS = require("./seed/offers.json");

let _db = null;
const db = () => _db || (_db = require("./db.js"));
const J = (v, d) => require("./db.js").readJson(v, d);
const list = (name, dflt) => J((db().get("SELECT items i FROM meta_lists WHERE name=?", name) || {}).i, dflt);
const today = () => new Date().toISOString().slice(0, 10);
const r2 = n => +Number(n || 0).toFixed(2);

/* ---- registry SEED (INSERT OR IGNORE ⇒ editable in Data Studio, self-heals on upgrade) ---- */
/* notes that lived in the seed literal (now lib/seed/offers.json): */
/* behaviour is declared on the rows: a type's `pro` gate, `cart_wide` (applies without
   scoped items) and `absolute` (currency-bound); a channel that `gates_pro`; how a scope `match`es items; a stacking policy's `blocks`; a coupon kind
   that is `new_customers_only` */
const REGISTRIES = SEED_OFFERS.REGISTRIES;

/* the per-store promotions table, once read beside the offers, moves into them once and is dropped:
   each promotion becomes the store's offer of the same type, scope, code, minimum, dates and state */
function portPromotions() {
  const D = db();
  if (!D.tableExists("promotions")) return 0;
  const scopeOf = sc => { const rows = listRows("offerScopes"); const hit = rows.find(r => r.match !== "all" && (r.scope || []).some(f => sc && sc[f] != null && sc[f] !== "")); return hit ? hit.key : (rows.find(r => r.match === "all") || {}).key; };
  const states = require("./states.js");
  let n = 0;
  const hasRules = D.tableExists("applicability_rules");
  /* an offer's rule subject type is the one the cart's offer decision point declares */
  const offerSubject = (require("./rules.js").binding("offers.apply") || {}).subject_type;
  for (const p of D.all("SELECT * FROM promotions WHERE deleted_at IS NULL")) {
    const sc = J(p.scope, {}), rules = J(p.rules, {});
    /* promotions and offers share the state vocabulary: a promotion in the offer's live state stays live, any other is off */
    const running = p.status === states.first("offer", "live");
    D.run(`INSERT INTO offers(tenant_id,name,code,type,value,currency,channel,scope_type,scope_value,rules,min_amount,starts,ends,status)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, p.tenant_id, p.name, p.code || "", p.type, Number(p.value) || 0, require("./defaults.js").currency(p.tenant_id), require("./defaults.js").of("offerChannels"),
      scopeOf(sc), JSON.stringify(sc), JSON.stringify(rules), Number(rules.min) || 0, p.starts, p.ends, states.first("offer", running ? "live" : "off"));
    /* rules that applied to the promotion apply to the offer it became */
    const oid = D.get("SELECT last_insert_rowid() id").id;
    if (hasRules && offerSubject) D.run("UPDATE applicability_rules SET subject_type=?, subject=? WHERE subject_type='promotion' AND subject=?", offerSubject, String(oid), String(p.id));
    n++;
  }
  if (hasRules && offerSubject) D.run("UPDATE applicability_rules SET subject_type=? WHERE subject_type='promotion'", offerSubject);
  D.run("DROP TABLE promotions");
  return n;
}
function seed() {
  const D = db();
  const ensure = (name, items) => require("./registry.js").ensureList(name, name, items);
  for (const [k, v] of Object.entries(REGISTRIES)) ensure(k, v);
  /* existing installs: plain-name lists become rows that carry their behaviour; new fields
     reach rows that lack them (an operator's own values are never overwritten) */
  try {
    const reg = require("./registry.js");
    for (const n of ["offerChannels", "offerScopes", "stackingPolicies"]) { reg.upgradeShape(n, REGISTRIES[n]); reg.addFields(n, REGISTRIES[n], ["gates_pro", "match", "item", "scope", "blocks", "new_customers_only", "single"]); }
    /* the stacking value "any" was renamed "others" (it collided with a channel key) */
    const RENAMED = { any: "others" };
    try { const sp = reg.list("stackingPolicies"); if (Array.isArray(sp) && sp.some(r => r && RENAMED[r.blocks])) reg.setList("stackingPolicies", (sp.map(r => (r && RENAMED[r.blocks] ? { ...r, blocks: RENAMED[r.blocks] } : r)))); } catch (e) { require("./logger.js").failed("lib/offers.js", e); }
    reg.addFields("offerTypes", REGISTRIES.offerTypes, ["pro", "cart_wide", "absolute", "percentage", "uncapped_risk", "rank_weight"]);
  } catch (e) { require("./logger.js").failed("lib/offers.js", e); }
  try { portPromotions(); } catch (e) { console.error("promotion port:", e.message); }
}

/* ---- eligible offers: the store's and the platform's ---- */
function eligible(tenantId, channel, coupon, allowGlobal) {
  const C = db(); const now = today(); const up = String(coupon || "").trim().toUpperCase();
  const anyCode = up === "*"; /* discovery reads the whole eligible catalogue, coded exchanges included */
  /* lifecycle sweep: activate scheduled offers whose start has passed; expire those past end */
  try { C.run("UPDATE offers SET status='active' WHERE status IN ('scheduled','draft') AND starts IS NOT NULL AND starts<=? AND (ends IS NULL OR ends>=?)", now, now); C.run("UPDATE offers SET status='expired' WHERE status='active' AND ends IS NOT NULL AND ends<?", now); } catch (e) { require("./logger.js").failed("lib/offers.js", e); }
  const out = [];
  const rows = C.all(`SELECT * FROM offers WHERE status='active' AND channel IN (?, 'any')
    AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>=?) AND (tenant_id=? ${allowGlobal ? "OR tenant_id=0" : ""})
    ORDER BY priority DESC, value DESC`, channel, now, now, tenantId);
  for (const o of rows) {
    if (o.code && !anyCode && o.code.toUpperCase() !== up) continue;
    out.push({ id: o.id, _src: "offer", _row: o, code: o.code || null, type: o.type, direction: o.direction || "discount", channel: o.channel,
      value: Number(o.value) || 0, currency: o.currency, scope_type: o.scope_type || "store", scope: J(o.scope_value, {}),
      rules: J(o.rules, {}), funder: o.funder || require("./defaults.js").of("offerFunders"), funder_ref: o.funder_ref, brand_ref: o.brand_ref,
      min_amount: Number(o.min_amount) || 0, min_qty: Number(o.min_qty) || 0, max_discount: Number(o.max_discount) || 0,
      usage_limit: Number(o.usage_limit) || 0, used: Number(o.used) || 0, per_owner_limit: Number(o.per_owner_limit) || 0,
      stack_group: o.stack_group || "", stack_policy: o.stack_policy || "stack_with_others", name: o.name, owner: null });
  }
  return out;
}

/* how a scope matches items is its row's: `all`, `in` (the item field is in the scope's
   listed values) or `taxonomy` (the item sits under the scope's node) */
function scopeItems(offer, items, C, tenantId) {
  const row = rowOf("offerScopes", offer.scope_type) || { match: "all" }, sc = offer.scope || {};
  const vals = [].concat(...(row.scope || []).map(f => (sc[f] == null ? [] : [].concat(sc[f]))));
  if (row.match === "in") return items.filter(i => vals.includes(i[row.item]));
  if (row.match === "taxonomy") {
    const nodeKey = vals[0]; if (!nodeKey) return [];
    const node = C.get("SELECT id FROM taxonomy WHERE tenant_id=? AND key=?", tenantId, nodeKey); if (!node) return [];
    const ids = [node.id]; let grew = true;
    const allNodes = C.all("SELECT id,parent_id FROM taxonomy WHERE tenant_id=?", tenantId);
    while (grew) { grew = false; for (const n of allNodes) if (ids.includes(n.parent_id) && !ids.includes(n.id)) { ids.push(n.id); grew = true; } }
    return items.filter(i => i.node_id && ids.includes(i.node_id));
  }
  return items;
}
const lineTotal = i => Number(i.price) * Number(i.qty);
const subOf = its => its.reduce((n, i) => n + lineTotal(i), 0);
const qtyOf = its => its.reduce((n, i) => n + Number(i.qty), 0);

/* ---- type handlers (data-driven math; unknown type ⇒ skipped ⇒ extensible at registry level) ---- */
const HANDLERS = {
  percent: (o, its) => ({ discount: subOf(its) * o.value / 100 }),
  flash_percent: (o, its) => ({ discount: subOf(its) * o.value / 100 }),
  fixed: (o, its) => ({ discount: Math.min(o.value, subOf(its)) }),
  fixed_per_item: (o, its) => ({ discount: Math.min(o.value * qtyOf(its), subOf(its)) }),
  free_ship: () => ({ freeShip: true }),
  threshold_free_ship: (o, its, amt) => (amt >= o.value ? { freeShip: true } : {}),
  bogo: (o, its) => { let d = 0; for (const i of its) { const free = Math.floor(i.qty / 2) * (o.value || 1); d += Math.min(free, Math.max(0, i.qty - 1)) * lineTotal(i) / i.qty; } return { discount: d }; },
  buy_x_get_y: (o, its) => { const x = Number(o.rules.x || 1), y = Number(o.rules.y || 1); let d = 0; for (const i of its) { const sets = Math.floor(i.qty / (x + y)); d += sets * y * lineTotal(i) / i.qty; } return { discount: d }; },
  x_for_y: (o, its) => { const x = Number(o.rules.x || 2), y = Number(o.rules.y || 1); let d = 0; for (const i of its) { const sets = Math.floor(i.qty / x); d += sets * (x - y) * lineTotal(i) / i.qty; } return { discount: d }; },
  multi_buy: (o, its) => { let d = 0; for (const i of its) { let price = i.price; (o.rules.tiers || []).forEach(t => { if (i.qty >= t.qty) price = t.price; }); d += Math.max(0, (i.price - price)) * i.qty; } return { discount: d }; },
  bundle_price: (o, its) => { const req = o.scope.products || []; if (!req.length || !req.every(id => its.some(i => i.id === id))) return {}; const bundle = its.filter(i => req.includes(i.id)); return { discount: Math.max(0, subOf(bundle) - o.value) }; },
  tier_qty: (o, its) => { let priceRate = 1; (o.rules.tiers || []).forEach(t => { if (qtyOf(its) >= t.qty) priceRate = t.rate != null ? t.rate : (1 - (t.pct || 0) / 100); }); return { discount: subOf(its) * (1 - priceRate) }; },
  cashback: (o, its) => ({ credits: subOf(its) * o.value / 100 }),
  spend_get_credit: (o, its, amt) => (amt >= (o.rules.min || o.min_amount) ? { credits: o.rules.credit != null ? Number(o.rules.credit) : o.value } : {})
};

/* the offer types other domains own: a gift card, a voucher, a coupon — each domain
   registers its own math (lib/grants.js), and this engine asks for it by type. A domain
   that has not registered is simply a type this engine does not know, and an offer of that
   type is skipped, never mis-priced. */
function handlerFor(type) {
  const own = HANDLERS[type];
  if (own) return own;
  const reg = require("./grants.js").handlers().get(String(type));
  if (reg) HANDLERS[type] = reg;
  return reg;
}

/* ---- evaluate: the one entry every surface uses ---- */
/* the vocabularies' behaviour rows, read per call (an operator's edit is live at once) */
const rowOf = (name, key) => (listRows(name).find(r => r.key === String(key)) || null);
function listRows(name) { const reg = require("./registry.js"); const l = reg.list(name); const seedRows = REGISTRIES[name] || []; return (Array.isArray(l) && l.length ? l : seedRows).map(x => (typeof x === "string" ? Object.assign({ key: x }, seedRows.find(sd => sd && sd.key === x) || {}) : x)); }
const typeIs = (type, flag) => !!(rowOf("offerTypes", type) || {})[flag];
function evaluate(ctx) {
  const D = db();
  const channel = ctx.channel || require("./defaults.js").of("offerChannels");
  const amount = Number(ctx.amount != null ? ctx.amount : subOf(ctx.items || []));
  const coupon = ctx.coupon;
  const currency = ctx.currency ? String(ctx.currency).toUpperCase() : null;
  const owner = ctx.owner || null;
  const items = (ctx.items || []).map(i => ({ id: i.id, dept: i.dept, brand: i.brand, node_id: i.node_id, price: Number(i.price != null ? i.price : i.p) || 0, qty: Number(i.qty) || 1 }));
  if (!items.length && amount > 0) items.push({ id: "__base", dept: "", brand: "", node_id: null, price: amount, qty: 1 });
  const maxStack = ctx.stackMax != null ? ctx.stackMax : 5;
  /* GOIP hooks: an outer engine may supply the candidate pool (already gated by the constitutional
     eligibility engine), filter it, and impose an order (ranking objective). All three are optional —
     without them this is exactly the classic offers engine. */
  let offs = Array.isArray(ctx.pool) ? ctx.pool : eligible(ctx.tenantId, channel, coupon, ctx.allowGlobal !== false);
  if (typeof ctx.filter === "function") offs = offs.filter(o => { try { return !!ctx.filter(o); } catch (e) { require("./logger.js").failed("lib/offers.js", e); return false; } });
  const requireOffersPro = !!(rowOf("offerChannels", channel) || {}).gates_pro;
  const mods = require("./modules.js");
  const hasPro = require("./gates.js").on(ctx.tenantId, "offers.pro");
  let discount = 0, credits = 0, freeShip = false; const applied = [], redemptions = []; const usedGroups = {};
  offs = typeof ctx.rank === "function" ? offs.slice().sort(ctx.rank) : offs.sort((a, b) => (b.type && a.type ? 0 : 0) || (b.min_amount - a.min_amount));
  for (const o of offs) {
    /* a type that needs the Offers Pro module waits for it, wherever the offer came from */
    if (typeIs(o.type, "pro") && requireOffersPro && !hasPro) continue;
    /* currency guard: absolute-value types are only valid in their own currency; % / ratio / ship are currency-agnostic */
    if (typeIs(o.type, "absolute") && o.currency && currency && String(o.currency).toUpperCase() !== currency) continue;
    if (o.usage_limit && o.used >= o.usage_limit) continue;
    if (o.per_owner_limit && owner && o._src === "offer") { const n = D.get("SELECT COUNT(*) c FROM coupon_redemptions WHERE offer_id=? AND owner=? AND status='redeemed'", o.id, owner).c; if (n >= o.per_owner_limit) continue; }
    if (o.min_amount && amount < o.min_amount) continue;
    if (o.min_qty && qtyOf(items) < o.min_qty) continue;
    const blocks = (rowOf("stackingPolicies", o.stack_policy) || {}).blocks;
    if (blocks === "others" && applied.length) continue;
    if (blocks === "group" && o.stack_group && usedGroups[o.stack_group]) continue;
    if (applied.length >= maxStack) break;
    const its = scopeItems(o, items, D, ctx.tenantId);
    if (!its.length && !typeIs(o.type, "cart_wide")) continue;
    const h = handlerFor(o.type); if (!h) continue;
    let res = {}; try { res = h(o, its, amount) || {}; } catch (e) { require("./logger.js").failed("lib/offers.js", e); continue; }
    let d = r2(res.discount || 0); if (o.max_discount) d = Math.min(d, o.max_discount); d = Math.min(d, r2(amount - discount));
    if (d > 0) { discount += d; }
    if (res.credits) credits += Number(res.credits);
    if (res.freeShip) freeShip = true;
    if (d > 0 || res.credits || res.freeShip || res.grant) {
      const offerId = o._src === "offer" ? o.id : null;
      applied.push({ id: o.id, src: o._src, name: o.name, type: o.type, direction: o.direction, code: o.code || undefined, amount: d || 0, credits: r2(res.credits || 0), freeShip: !!res.freeShip, funder: o.funder, unit: res.unit || undefined, grant: res.grant || undefined });
      /* track every code- or central-offer-based application (usage/limits/analytics/clawback); legacy promos only when a code */
      if (offerId || o.code) redemptions.push({ offer_id: offerId, coupon_id: null, code: o.code || null, amount: d || 0, credits: r2(res.credits || 0), type: o.type, funder: o.funder, funder_ref: o.funder_ref, brand_ref: o.brand_ref, unit: res.unit || null, grant: res.grant || null, defer: res.defer || 0 });
      if (o.stack_group) usedGroups[o.stack_group] = 1;
    }
  }
  return { discount: r2(discount), credits: r2(credits), freeShip, applied, redemptions, netBase: r2(amount - discount) };
}

/* ---- coupons: the Coupon domain owns the codes ----
   A code a shopper types at the cart is a coupon; it belongs to lib/coupons.js, which owns
   the `coupons` table, the kinds, the validation and the redemption ledger. This engine
   asks that domain whether a code is good — it never validates one itself. */
const couponDomain = () => require("./coupons.js");
const findCoupon = (tenantId, code) => couponDomain().find(tenantId, code);
const validateCoupon = (tenantId, code, owner) => couponDomain().validate(tenantId, code, owner);
function redeem(ctx, result, ref) {
  const D = db();
  const owner = ctx.owner || "", tid = ctx.tenantId, oid = ref && ref.order_id, iid = ref && ref.invoice_id;
  for (const rd of (result.redemptions || [])) {
    const cp = rd.code ? findCoupon(tid, rd.code) : null;
    const offerId = rd.offer_id || (cp && cp.offer_id) || null;
    /* the redemption is the Coupon domain's ledger — this engine names what was redeemed */
    couponDomain().recordRedemption(tid, { coupon_id: cp ? cp.id : null, offer_id: offerId, code: rd.code, order_id: oid, invoice_id: iid, owner,
      channel: ctx.channel || require("./defaults.js").of("offerChannels"), amount: r2(rd.amount || 0), credits: r2(rd.credits || 0),
      offer_type: rd.type || "", funder: rd.funder || require("./defaults.js").of("offerFunders"), funder_ref: rd.funder_ref || "", brand_ref: rd.brand_ref || "",
      unit: String(rd.unit || ctx.currency || require("./defaults.js").currency(ctx.tenantId)).toUpperCase() });
  }
  /* credits are paid in their declared economic unit: money moves the wallet balance, everything else
     (points, coins, tokens, colonial credits…) is a ledger-only entry in that unit. Deferred value is
     not paid here at all — the GOIP hook schedules it and releases it on its due date. */
  const byUnit = {}; let legacy = 0;
  for (const rd of (result.redemptions || [])) {
    const c = Number(rd.credits) || 0; if (c <= 0 || rd.defer) continue;
    const u = String(rd.unit || "").toUpperCase();
    if (!u) legacy += c; else byUnit[u] = (byUnit[u] || 0) + c;
  }
  const deferred = (result.redemptions || []).reduce((n, rd) => n + (rd.defer ? Number(rd.credits) || 0 : 0), 0);
  if (!result.redemptions || !result.redemptions.length) legacy = Number(result.credits) || 0;
  const cur = (ctx.currency || require("./defaults.js").currency(ctx.tenantId)).toUpperCase();
  if (legacy > 0) credit(tid, owner, legacy, "reward", (ref && (ref.order_num || ref.note)) || "offer-credit", cur, ctx.channel || require("./defaults.js").of("offerChannels"), "offers");
  for (const [u, amt] of Object.entries(byUnit)) {
    if (u === cur || moneyUnit(u)) credit(tid, owner, amt, "cashback", (ref && (ref.order_num || ref.note)) || "offer-credit", u, ctx.channel || require("./defaults.js").of("offerChannels"), "offers");
    else ledgerEntry(tid, owner, u, "reward", amt, (ref && (ref.order_num || ref.note)) || "offer-credit", ctx.channel || require("./defaults.js").of("offerChannels"), "offers");
  }
  for (const fn of REDEEM_HOOKS) { try { fn(ctx, result, ref); } catch (e) { console.error("offers redeem hook:", e.message); } }
  return { ok: true, credited: { money: r2(legacy), units: byUnit, deferred: r2(deferred) } };
}
/* claw back coupons + offer usage + wallet reward credits when an order is refunded */
function reverseRedemption(tenantId, ref) {
  const D = db(); const oid = ref && ref.order_id; if (!oid) return { ok: false, reason: "no order" };
  /* the coupon's use is taken back by the Coupon domain, which owns that ledger */
  const voided = couponDomain().voidOrder(tenantId, oid, "refund");
  /* the rewards and cashback this order credited are reversed — each a reversal linked to its journal */
  if (ref && ref.order_num) {
    const owner = (D.get("SELECT owner FROM orders WHERE id=?", oid) || {}).owner;
    const ins = require("./seed/wallet.json").operations.filter(o => o.direction === "in" && o.counter === "issuance").map(o => o.key);
    const accounts = owner ? W().walletsOf(tenantId, owner).map(w => (D.get("SELECT id FROM ledger_accounts WHERE wallet_id=?", w.id) || {}).id).filter(Boolean) : [];
    const js = accounts.length ? D.all(`SELECT DISTINCT j.id FROM ledger_journals j JOIN ledger_postings p ON p.journal_id=j.id
      WHERE j.tenant_id=? AND p.account_id IN (${accounts.map(() => "?").join(",")}) AND j.ref=? AND j.reverses IS NULL AND j.op IN (${ins.map(() => "?").join(",")}) AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses=j.id)`, tenantId, ...accounts, String(ref.order_num), ...ins) : [];
    for (const j of js) { try { W().reverse(tenantId, j.id, "offers", "clawback: refund of " + ref.order_num); } catch (e) { console.error("offer clawback:", e.message); } }
  }
  for (const fn of REVERSE_HOOKS) { try { fn(tenantId, ref); } catch (e) { console.error("offers reverse hook:", e.message); } }
  return { ok: true, voided: voided.voided };
}
/* the redemption ledger is the Coupon domain's — its analytics are asked there */
function analytics(tenantId) { return couponDomain().analytics(tenantId); }

/* ---- hooks: one post-redemption / post-reversal notification point (GOIP registers here, so the
   plain storefront checkout path grants entitlements, burns budget and accrues settlement too) ---- */
const REDEEM_HOOKS = [], REVERSE_HOOKS = [];
function onRedeem(fn) { if (typeof fn === "function") REDEEM_HOOKS.push(fn); return REDEEM_HOOKS.length; }
function onReverse(fn) { if (typeof fn === "function") REVERSE_HOOKS.push(fn); return REVERSE_HOOKS.length; }

/* ---- grants: a grant is issued by the domain that owns the thing granted ----
   A voucher is a voucher, a gift card is a card, a membership tier is an entitlement —
   each of those domains registers the writer that turns a grant into the thing it names
   (lib/grants.js). The incentive kernel asks for the writer of the kind it was given and
   never branches on what that kind is, so a new kind of grant is a new domain and no
   new condition in this engine. A kind with no writer is issued as an entitlement row
   (the generic home); a writer that refuses returns its own refusal, not a fallback. */
const grants = () => require("./grants.js");
function registerGrant(kind, fn) { return grants().registerGrant(kind, fn); }
function grantTo(kind, tenantId, owner, grant, src) { return grants().grantTo(kind, tenantId, owner, grant, src); }
/* units that move the money balance; everything else is ledger-only (points/coins/tokens/credits) */
/* a unit is money when its Value class says so (lib/registry.js isMoney) */
const moneyUnit = u => require("./registry.js").isMoney(u);

/* ---- money: every credit and debit is a journal on the owner's wallet (lib/wallet.js owns the
   ledger; these are its callers' older names). `kind` is the wallet operation it posts under; a
   debit beyond what is available is refused, never clamped. ---- */
const W = () => require("./wallet.js");
/* a kind the wallet declares for this direction posts as itself; any other (a label from an older
   caller, or a kind of the other direction) as the wallet's default for the direction */
const opFor = (kind, dir) => (require("./seed/wallet.json").operations.some(o => o.key === kind && (o.direction === dir || o.direction === "either")) ? kind : W().defaultOp(dir));
function _bal(D, tid, owner) { const r = D.get("SELECT balance b FROM wallets WHERE tenant_id=? AND owner=?", tid, owner); return r ? +Number(r.b) : 0; }
function credit(tid, owner, amount, kind, ref, currency, channel, actor) {
  const amt = Number(amount) || 0; if (amt === 0) return { balance: _bal(db(), tid, owner) };
  if (!(amt > 0)) throw new Error("Credit amount must be positive");
  const w = W().walletFor(tid, owner, currency, opFor(kind, "in"));
  const out = W().post(tid, { op: opFor(kind, "in"), wallet: w.id, amount: amt.toFixed(W().unitOf(w.unit).decimals), ref, channel: channel || require("./defaults.js").of("offerChannels"), actor });
  return { balance: out.wallet.posted };
}
function debit(tid, owner, amount, kind, ref, currency, channel, actor) {
  const amt = Number(amount) || 0; if (amt === 0) return { balance: _bal(db(), tid, owner) };
  /* a debit only ever takes money out */
  if (!(amt > 0)) throw new Error("Debit amount must be positive");
  const w = W().walletFor(tid, owner, currency, opFor(kind, "out"));
  const out = W().post(tid, { op: opFor(kind, "out"), wallet: w.id, amount: amt.toFixed(W().unitOf(w.unit).decimals), ref, channel: channel || require("./defaults.js").of("offerChannels"), actor });
  return { balance: out.wallet.posted };
}
/* a non-money unit (points, coins, credits) moves in the owner's wallet for that unit */
function ledgerEntry(tid, owner, unit, kind, amount, ref, channel, actor) {
  const amt = Number(amount) || 0; if (!amt) return { balance: unitBalance(tid, owner, unit) };
  const code = String(unit || require("./defaults.js").currency(tid)).toUpperCase();
  const op = amt > 0 ? opFor(kind, "in") : opFor(kind, "out");
  const w = W().walletFor(tid, owner, code, op);
  const out = W().post(tid, { op, wallet: w.id, amount: Math.abs(amt).toFixed(W().unitOf(code).decimals), ref, channel: channel || require("./defaults.js").of("offerChannels"), actor });
  return { balance: out.wallet.posted, unit: code };
}
function unitBalance(tid, owner, unit) {
  return W().balanceOf(tid, owner, String(unit || require("./defaults.js").currency(tid)).toUpperCase());
}
function ledger(tenantId, owner) { const D = db(); return D.all("SELECT * FROM wallet_entries WHERE tenant_id=? AND owner=? ORDER BY id DESC LIMIT 200", tenantId, owner); }

/* the funder breakdown of the redemption ledger is the Coupon domain's */
function stats(tenantId) { return couponDomain().stats(tenantId); }

function discountFor(channel, tenantId, amount, opts) {
  const res = evaluate(Object.assign({ channel, tenantId, amount: Number(amount) || 0, items: [] }, opts || {}));
  return res;
}

module.exports = { REGISTRIES, seed, evaluate, eligible, validateCoupon, findCoupon, redeem, reverseRedemption, analytics, credit, debit, ledger, ledgerEntry, unitBalance, onRedeem, onReverse, registerGrant, grantTo, handlerFor, stats, discountFor, J, HANDLERS };
