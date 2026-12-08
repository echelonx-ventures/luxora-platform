/* LUXORA Platform — the currency a visit is sold in (Value).
   Every fact is derived, none is a store's saved setting:
     - currencies are Value's master registry (active ones count);
     - the currency in use at a place is Value's setting at the place, answered by the resolver up
       the place tree (lib/places.js facts);
     - the places a store serves are the serves relationship, each with its time window (lib/stores.js);
     - what the store sells in — its own currency, whether it sells in each place's currency, and the
       extra currencies a shopper may choose — are settings on the kernel (lib/seed/local-currency.json),
       assigned with time windows and resolved from the store's node: the store's own value, else one
       set for a place it serves, else the whole namespace's, which is the platform's default set from
       the Master Platform.
   What a visit is shown and charged in, in order:
     1. the shopper's choice, where the store lets shoppers choose (storefront.currency_switch) and sells in it;
     2. the currency of the place the shopper is in, when the store serves it (or a place above it) and
        sells in each place's own currency;
     3. the store's own currency, else its jurisdiction's. */
"use strict";
const SEED = require("./seed/local-currency.json");
const reg = () => require("./registry.js");
const P = () => require("./places.js");
const K = () => require("./kernel.js");
const C = () => require("./kernel-context.js");
const stores = () => require("./stores.js");
const ST = SEED.settings;
const NS = () => stores().NAMESPACE;
const H = () => stores().HIERARCHY;

const up = x => String(x || "").trim().toUpperCase();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* the three settings declared on the kernel, and the platform's defaults assigned once to the whole namespace */
function declare() {
  K().ensureTables(); C().ensureTables();
  for (const d of Object.values(ST)) {
    const cur = C().settingOf(d.name, NS());
    if (!cur || cur.owner !== d.owner || cur.type !== d.type) C().declareSetting({ name: d.name, owner: d.owner, type: d.type, label: d.label, namespace: NS() }, SEED.actor);
    if (d.platformDefault !== undefined && C().assignedAt(d.name, { namespace: NS() }) === undefined) C().assign(d.name, d.platformDefault, { namespace: NS() }, SEED.actor);
  }
}
/* a store from before these settings: its saved own currency is brought onto its node, once */
function importStores() {
  let n = 0;
  const L = ST.own.legacy;
  for (const t of require("./db.js").all("SELECT id FROM tenants")) {
    const uid = storeNode(t.id); if (!uid || C().assignedAt(ST.own.name, { namespace: NS(), scope: uid }) !== undefined) continue;
    let saved = null;
    try { const r = require("./db.js").get("SELECT value FROM settings WHERE tenant_id=? AND key=?", t.id, L.key); saved = r ? (JSON.parse(r.value) || {})[L.field] : null; } catch (e) { require("./logger.js").failed("lib/local-currency.js", e); saved = null; }
    if (saved && reg().currency(up(saved))) { C().assign(ST.own.name, up(saved), { namespace: NS(), scope: uid }, SEED.actor + ".import"); n++; }
    /* the saved copy goes, so a store that later clears its own value is not given it back */
    if (saved != null) require("./settings.js").forgetSaved(t.id, L.key, [L.field]);
  }
  return n;
}
const storeNode = tid => { try { return K().resolveIdentifier(stores().SCHEME, String(tid), {}); } catch (e) { require("./logger.js").failed("lib/local-currency.js", e); return null; } };

/* a setting's answer for a store, and where it came from: the store, a place it serves, the platform */
function resolved(tid, key, o) {
  const d = ST[key], uid = storeNode(tid);
  const r = uid ? C().resolve(d.name, { context: { [H()]: uid }, namespaces: [NS()], at: o && o.at })
    : C().resolve(d.name, { context: {}, namespaces: [NS()], at: o && o.at });
  if (!r.resolved) return { value: d.platformDefault, origin: "none" };
  const origin = !r.from.node ? "platform" : r.from.node === uid ? "store" : "place";
  return { value: r.value, origin, label: SEED.origins[origin] };
}
/* the store's three answers, each with its origin, and what is assigned at the store itself (with windows) */
function forStore(tid, o) {
  const uid = storeNode(tid);
  const own = Object.fromEntries(Object.keys(ST).map(k => [k, resolved(tid, k, o)]));
  const assigned = uid ? C().assignmentsAt(uid).filter(a => a.namespace === NS() && Object.values(ST).some(d => d.name === a.setting)) : [];
  return { currency: own.own.value || null, localCurrency: own.local.value !== false, currencies: Array.isArray(own.extra.value) ? own.extra.value : [], origins: { currency: own.own.origin, localCurrency: own.local.origin, currencies: own.extra.origin }, assigned };
}
const platform = () => Object.fromEntries(Object.entries(ST).map(([k, d]) => [k, C().assignedAt(d.name, { namespace: NS() })]));

/* a value set for the store (or, with scope "platform", the platform's default) in a window; null clears
   the store's own value from `from` so it inherits again (the platform's default is never cleared) */
function set(tid, key, value, o, actor) {
  const d = ST[key]; if (!d) throw Object.assign(new Error("Unknown currency setting: " + key), { status: 400 });
  o = o || {};
  const scope = o.platform ? null : storeNode(tid);
  if (!o.platform && !scope) throw Object.assign(new Error("This store is not on the kernel yet"), { status: 409 });
  const v = clean(key, value);
  if (v === null) {
    if (o.platform) throw Object.assign(new Error("The platform's default cannot be cleared — set another value"), { status: 400 });
    return C().end(d.name, { namespace: NS(), scope, from: o.from }, actor || SEED.actor);
  }
  /* the same value already holding there from now on, with no window asked for, records nothing new */
  if (!o.from && !o.to && same(C().assignedAt(d.name, { namespace: NS(), scope }), v)) return 0;
  return C().assign(d.name, v, { namespace: NS(), scope, validFrom: o.from, validTo: o.to }, actor || SEED.actor);
}
/* a value checked against its registry: a known currency, a yes or no, a list of active currencies */
function clean(key, value) {
  if (value === null || value === undefined || value === "") return null;
  const bad = m => Object.assign(new Error(m), { status: 400 });
  if (key === "own") { const c = reg().currency(up(value)); if (!c) throw bad("Unknown currency " + up(value) + " — pick from the currencies registry"); return up(c.code); }
  if (key === "local") { if (value === true || value === "true") return true; if (value === false || value === "false") return false; throw bad("Selling in each place's currency is yes or no"); }
  if (!Array.isArray(value)) throw bad("Extra currencies are a list of currency codes");
  const codes = [...new Set(value.map(up).filter(Boolean))];
  const unknown = codes.find(c => !usable(c));
  if (unknown) throw bad("Unknown or inactive currency " + unknown + " — pick from the currencies registry");
  return codes;
}

/* a currency the master holds and has switched on */
function usable(code) {
  const c = code ? reg().currency(up(code)) : null;
  return c && c.active !== false && c.active !== 0 ? c : null;
}
/* the currency in use at a place (a country or a region code), from the resolver */
function atPlace(code) {
  const f = code ? P().facts(up(code)) : {};
  return f && f.currency ? up(f.currency) : null;
}
/* the served place a place lies in: the place itself or the nearest place above it the store serves */
function servedPlace(tid, code) {
  const uid = code ? P().byCode(up(code)) : null;
  if (!uid) return null;
  const served = new Set(stores().served(tid).map(c => P().byCode(c)).filter(Boolean));
  if (served.has(uid)) return up(code);
  for (const a of K().ancestors(P().HIERARCHY, uid, { namespace: P().NAMESPACE })) if (served.has(a)) return P().codeOf(a);
  return null;
}
/* the store's own currency: its own setting, else its jurisdiction's */
function storeCurrency(tid, sel) {
  const own = (sel || forStore(tid)).currency;
  if (own && reg().currency(own)) return up(own);
  return atPlace(stores().jurisdiction(tid)) || require("./defaults.js").platformCurrency();
}
/* every currency the store sells in, each with the places it is the local currency of */
function offered(tid, sel) {
  sel = sel || forStore(tid);
  const out = new Map();
  const add = (code, place) => {
    const c = usable(code); if (!c) return;
    if (!out.has(c.code)) out.set(c.code, { code: c.code, name: c.name, symbol: c.symbol, decimals: c.decimals, places: [] });
    if (place && !out.get(c.code).places.includes(place)) out.get(c.code).places.push(place);
  };
  add(storeCurrency(tid, sel));
  if (sel.localCurrency) for (const code of stores().served(tid)) add(atPlace(code), code);
  for (const code of sel.currencies) add(code);
  return [...out.values()];
}
const canChoose = tid => { try { return require("./gates.js").on(tid, SEED.chooseGate) === true; } catch (e) { require("./logger.js").failed("lib/local-currency.js", e); return false; } };
/* the currency this visit is sold in, and why */
function pick(tid, visit) {
  const v = visit || {}, sel = forStore(tid);
  const list = offered(tid, sel);
  const sells = code => list.some(c => c.code === code);
  const chosen = up(v.currency);
  if (chosen && sells(chosen) && canChoose(tid)) return { code: chosen, why: "chosen", reason: SEED.reasons.chosen };
  if (sel.localCurrency && v.place) {
    const local = servedPlace(tid, v.place) && atPlace(v.place);
    if (local && sells(local)) return { code: local, why: "place", place: up(v.place), reason: SEED.reasons.place };
  }
  return { code: storeCurrency(tid, sel), why: "store", reason: SEED.reasons.store };
}
/* what the storefront is told: what applies, why, whether the shopper may choose, and the choices */
function brief(tid, visit) {
  const p = pick(tid, visit);
  return { current: p.code, why: p.why, reason: p.reason, place: (visit && visit.place) || "", choose: canChoose(tid), currencies: offered(tid) };
}
/* a place a shopper may say they are in: one the place tree knows */
function knownPlace(code) { return !!(code && P().byCode(up(code))); }

module.exports = { check: clean, declare, importStores, forStore, platform, set, pick, brief, offered, servedPlace, storeCurrency, knownPlace, usable, SETTINGS: ST, SEED };
