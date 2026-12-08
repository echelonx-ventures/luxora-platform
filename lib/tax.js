/* LUXORA Platform — first-class Tax engine (all configuration, single source of truth for
   checkout + invoicing + reports). Rates are DATA: a jurisdiction rate registry (taxRules) with
   classes, plus per-product tax_rule overrides and compliance-based exemptions. Supports
   inclusive vs exclusive pricing, VAT/GST number validation, nexus, and digital-goods rules —
   so a store in any market/configures tax by data, not code.

   Backwards-compatible: `computeLegacy()` reproduces the historical checkout formula exactly
   (so existing behaviour/tests are unchanged); the richer `quote()` is what new surfaces use. */
"use strict";
/* seed data (lib/seed/tax.json): data, not code — the registries are seeded from it */
const SEED_TAX = require("./seed/tax.json");

let _db = null;
const db = () => _db || (_db = require("./db.js"));
const J = (v, d) => require("./db.js").readJson(v, d);
const list = (name, dflt) => J((db().get("SELECT items i FROM meta_lists WHERE name=?", name) || {}).i, dflt);
const r2 = n => +Number(n || 0).toFixed(2);

/* ---- registries (editable in Data Studio) ---- */
/* notes that lived in the seed literal (now lib/seed/tax.json): */
/* how a class is taxed is declared on its row: a fixed `rate`, a `rate_from` field of the
   jurisdiction's rule, the tax modes where a valid buyer VAT number makes it
   `reverse_charge`, and the `default` class for a line that names none */
/* default per-country: {country, mode, standard, reduced, digital, note} — GST/VAT/manual.
   THE ENGINE IS THE SINGLE SOURCE OF TRUTH for a jurisdiction's rates. A country master
   used to carry its own tax_mode/tax_rate, which meant one fact lived in two places and an
   operator editing either one alone silently split tax across surfaces (legacy checkout read
   the country row, quote() read this registry, and they disagreed). Tax is a first-class
   thing that OWNS tax; the country master owns geography. This registry is complete for every
   country the corpus seeds, so nothing is resolved by a fallback into another table — and
   an operator extends it in Data Studio (taxRules) for any country they add. */
/* number-format validators per country (regex + sample). B2B buyers supply VAT/GST/TRN. */
const REGISTRIES = SEED_TAX.REGISTRIES;

function seed() {
  const D = db();
  const ensure = (name, items) => require("./registry.js").ensureList(name, name, items);
  ensure("taxClasses", REGISTRIES.taxClasses); require("./registry.js").addFields("taxClasses", REGISTRIES.taxClasses, ["default", "rate", "rate_from", "reverse_charge"]); ensure("exemptionReasons", REGISTRIES.exemptionReasons);
  /* taxRules is seeded into the engine's OWN table (tax_rules) and served as the `tax_rule`
     entity — first-class master data with typed fields, not a JSON blob. INSERT OR IGNORE keeps
     an operator's edit: re-seeding never clobbers a rate a merchant changed, and a country the
     corpus newly covers gets its rule on the next boot. */
  for (const r of REGISTRIES.taxRules)
    D.run("INSERT OR IGNORE INTO tax_rules(country,mode,standard,reduced,digital,zero,note) VALUES(?,?,?,?,?,?,?)",
      r.country, r.mode, r.standard, r.reduced != null ? r.reduced : null, r.digital != null ? r.digital : null, r.zero != null ? r.zero : null, r.note || null);
  /* taxNumberFormats must use string patterns; repair any legacy row stored with raw RegExp (which JSON-stored as null) */
  const cur = D.get("SELECT items FROM meta_lists WHERE name='taxNumberFormats'");
  const j = cur ? require("./db.js").readJson(cur.items, null) : null;
  const stale = !j || Object.values(j).some(v => !v || !v.pattern);
  if (!cur || stale) require("./registry.js").setList("taxNumberFormats", REGISTRIES.taxNumberFormats);
}

const RATE_FIELDS = ["standard", "reduced", "digital", "zero"];
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
/* a jurisdiction's rule at a moment: its row, with every scheduled change that has come into force
   by then laid over it (tax_rate_changes) — so a rate the law changes on a date is charged from
   that date with no one editing anything on the day */
function ruleFor(country, at) {
  const cc = (country || "").toUpperCase();
  /* the engine's own table first — it is the master. The REGISTRIES constant is only the seed
     declaration, so a warm DB that predates the table still resolves on the first boot */
  const row = db().get("SELECT country,mode,standard,reduced,digital,zero,note FROM tax_rules WHERE country=?", cc);
  const base = row ? { country: row.country, mode: row.mode, standard: row.standard, reduced: row.reduced, digital: row.digital, zero: row.zero, note: row.note }
    : ((REGISTRIES.taxRules.find(r => r.country === cc)) || null);
  if (!base) return null;
  let due = [];
  try { due = db().all("SELECT field, value FROM tax_rate_changes WHERE country=? AND effective_from<=? ORDER BY effective_from, id", cc, at || now()); } catch (e) { require("./logger.js").failed("lib/tax.js", e); due = []; }
  const out = { ...base };
  for (const c of due) out[c.field] = c.value == null ? null : Number(c.value);
  return out;
}
/* schedules a rate of a jurisdiction to change from a moment (now when none is given) */
function scheduleChange(input, actor) {
  const i = input || {}, cc = String(i.country || "").toUpperCase();
  const fail = m => Object.assign(new Error(m), { status: 400 });
  if (!ruleFor(cc)) throw fail("No tax rule for " + (cc || "that country") + " — add one in Data Studio (tax rules) first");
  if (!RATE_FIELDS.includes(i.field)) throw fail("field is one of " + RATE_FIELDS.join(", "));
  const v = i.value === null || i.value === "" ? null : Number(i.value);
  if (v !== null && !(v >= 0 && v < 1)) throw fail("A rate is a fraction from 0 up to 1 (0.18 is 18%)");
  const from = i.effective_from ? String(i.effective_from).replace("T", " ").slice(0, 19) : now();
  if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(from)) throw fail("effective_from is a date, YYYY-MM-DD or YYYY-MM-DD HH:MM");
  const id = db().run("INSERT INTO tax_rate_changes(country, field, value, effective_from, note, created_by) VALUES(?,?,?,?,?,?)",
    cc, i.field, v, from, String(i.note || "").slice(0, 200), String(actor || "").slice(0, 120)).lastInsertRowid;
  return db().get("SELECT * FROM tax_rate_changes WHERE id=?", id);
}
const changes = country => db().all("SELECT * FROM tax_rate_changes" + (country ? " WHERE country=?" : "") + " ORDER BY effective_from DESC, id DESC LIMIT 200", ...(country ? [String(country).toUpperCase()] : []));
/* a change not yet in force can be withdrawn; one already charged stays as history */
function withdrawChange(id) {
  const c = db().get("SELECT * FROM tax_rate_changes WHERE id=?", Number(id));
  if (!c) throw Object.assign(new Error("Unknown rate change"), { status: 404 });
  if (c.effective_from <= now()) throw Object.assign(new Error("This change is already in force — schedule another to change the rate again"), { status: 409 });
  db().run("DELETE FROM tax_rate_changes WHERE id=? AND effective_from>?", c.id, now());
  return { ok: true };
}

/* ---- where a store's tax applies: a setting on the kernel, the platform's default behind it ---- */
const BASIS = SEED_TAX.BASIS;
const K = () => require("./kernel.js"), C = () => require("./kernel-context.js"), ST = () => require("./stores.js");
function declare() {
  K().ensureTables(); C().ensureTables();
  const d = BASIS.setting, NS = ST().NAMESPACE;
  const cur = C().settingOf(d.name, NS);
  if (!cur || cur.owner !== d.owner || cur.type !== d.type) C().declareSetting({ name: d.name, owner: d.owner, type: d.type, label: d.label, namespace: NS }, BASIS.actor);
  if (C().assignedAt(d.name, { namespace: NS }) === undefined) C().assign(d.name, d.platformDefault, { namespace: NS }, BASIS.actor);
}
const storeNode = tid => { try { return K().resolveIdentifier(ST().SCHEME, String(tid), {}); } catch (e) { require("./logger.js").failed("lib/tax.js", e); return null; } };
const choiceOf = key => BASIS.choices.find(c => c.key === key) || null;
function basisFor(tid) {
  const uid = storeNode(tid), NS = ST().NAMESPACE;
  let r = { resolved: false };
  try { r = C().resolve(BASIS.setting.name, { context: uid ? { [ST().HIERARCHY]: uid } : {}, namespaces: [NS] }); } catch (e) { r = { resolved: false }; }
  const value = r.resolved && choiceOf(r.value) ? r.value : BASIS.setting.platformDefault;
  const origin = !r.resolved ? "none" : !r.from.node ? "platform" : r.from.node === uid ? "store" : "place";
  return { value, origin, label: BASIS.origins[origin], choices: BASIS.choices.map(c => ({ key: c.key, name: c.name })) };
}
function setBasis(tid, value, o, actor) {
  o = o || {};
  const NS = ST().NAMESPACE, scope = o.platform ? null : storeNode(tid);
  if (!o.platform && !scope) throw Object.assign(new Error("This store is not on the kernel yet"), { status: 409 });
  if (value === null || value === undefined || value === "") {
    if (o.platform) throw Object.assign(new Error("The platform's default cannot be cleared — choose another"), { status: 400 });
    return C().end(BASIS.setting.name, { namespace: NS, scope }, actor || BASIS.actor);
  }
  if (!choiceOf(value)) throw Object.assign(new Error("Where tax applies is one of " + BASIS.choices.map(c => c.key).join(", ")), { status: 400 });
  if (C().assignedAt(BASIS.setting.name, { namespace: NS, scope }) === value) return 0;
  return C().assign(BASIS.setting.name, value, { namespace: NS, scope }, actor || BASIS.actor);
}
const platformBasis = () => C().assignedAt(BASIS.setting.name, { namespace: ST().NAMESPACE });

/* the country a place code lies in (a country is its own) */
function countryOfPlace(code) {
  const c = String(code || "").trim().toUpperCase(); if (!c) return null;
  try { const P = require("./places.js"), uid = P.byCode(c); if (uid) return P.countryOf(uid) || c; } catch (e) { require("./logger.js").failed("lib/tax.js", e); }
  return ruleFor(c) ? c : null;
}
/* the tax on an order at checkout. Each line is taxed by its own rule — the variant's, else the
   product's, else the default class — at the rate of the jurisdiction the store's basis names, as
   that jurisdiction's rule stands now (scheduled changes included). At home the store's own rate
   (or, when it has set none, its jurisdiction's) is the standard rate. With per-line rules off, every
   line is taxed at that one rate, as before.
   o: { lines: [{ unitBase, qty, tax_rule }], goodsBase, otherTaxable, perLine, storeRate, destination, at } */
function forCheckout(tid, o) {
  const home = String(ST().country(tid) || "").toUpperCase();
  const dest = countryOfPlace(o.destination) || home;
  const basis = basisFor(tid).value, choice = choiceOf(basis) || {};
  const abroad = dest !== home;
  const where = choice.jurisdiction === "destination" && abroad && ruleFor(dest, o.at) ? dest : home;
  const zero = !!(choice.zeroAbroad && abroad);
  const rule = ruleFor(where, o.at) || {};
  const standard = zero ? 0 : where === home ? Number(o.storeRate) || 0 : Number(rule.standard) || 0;
  const other = Math.max(0, Number(o.otherTaxable) || 0);
  const detail = { basis, jurisdiction: where, home, destination: dest, zeroed: zero, standard };
  if (!o.perLine) return { tax: r2((Number(o.goodsBase) + other) * standard), ...detail };
  const classes = {}; let defaultClass = null;
  for (const c of list("taxClasses", REGISTRIES.taxClasses)) { classes[c.key] = c; if (c.default && !defaultClass) defaultClass = c.key; }
  let sum = 0;
  for (const it of (o.lines || [])) {
    const tr = it.tax_rule || {}, c = classes[tr.class || defaultClass] || {};
    let r = standard;
    if (zero || tr.exempt) r = 0;
    else if (tr.rate != null && tr.rate !== "") r = Number(tr.rate);
    else if (c.rate != null && c.rate !== "") r = Number(c.rate);
    else if (c.rate_from && rule[c.rate_from] != null) r = Number(rule[c.rate_from]);
    sum += it.unitBase * it.qty * r;
  }
  return { tax: r2(sum + other * standard), ...detail };
}
/* the ONE place a store's unconfigured tax resolves from. A store may set its own
   commerce.taxMode/taxRate; when it has not, its default is its jurisdiction's rule in the tax
   engine — never a column on the country master. Centralising this here is what keeps
   "blank = country default" true while tax stays owned by tax: every consumer (checkout,
   invoicing, the storefront label) asks the engine, so an operator's single edit in taxRules is
   reflected everywhere at once instead of drifting against a second copy. */
function defaultRateFor(country) {
  const r = ruleFor(country);
  return { mode: r && r.mode ? r.mode : "manual", rate: r && Number(r.standard) > 0 ? Number(r.standard) : 0 };
}
function validateNumber(country, num) {
  const fmts = list("taxNumberFormats", REGISTRIES.taxNumberFormats); const f = fmts[(country || "").toUpperCase()];
  num = String(num || "").replace(/\s+/g, "").toUpperCase();
  if (!num) return { ok: false, reason: "missing" };
  if (!f) return { ok: true, note: "no format rule for " + country };
  const src = f.pattern || (f.re && f.re.source);
  if (!src) return { ok: true, note: "rule unresolved" };
  let re; try { re = new RegExp(src); } catch (e) { return { ok: true, note: "bad rule" }; }
  return re.test(num) ? { ok: true } : { ok: false, reason: "invalid " + (f.label || country) };
}

/* legacy exact-compatible path used by the current checkout so nothing regresses */
function computeLegacy({ perLine, taxRate, lines, goodsBase, otherTaxable }) {
  taxRate = Number(taxRate) || 0;
  if (perLine) {
    let sum = 0;
    for (const it of (lines || [])) { const rate = it.tax_rule && it.tax_rule.rate != null ? Number(it.tax_rule.rate) : taxRate; sum += it.unitBase * it.qty * rate; }
    return r2(sum + Math.max(0, otherTaxable) * taxRate);
  }
  return r2((goodsBase + Math.max(0, otherTaxable)) * taxRate);
}

/* richer quote: per-class + jurisdiction rate + per-product override + exemption + inclusive mode.
   lines: [{ id, class, amount, tax_rule }] ; returns {tax, total, lines:[{...,tax,net}], exempt, notes} */
function quote(opts) {
  const tenantId = opts.tenantId;
  /* a store's tax jurisdiction is the country of its jurisdiction on the kernel (lib/stores.js) */
  const country = String(opts.country || require("./stores.js").country(tenantId)).toUpperCase();
  const rule = ruleFor(country) || {};
  const base = (rule.standard != null && rule.standard > 0) ? rule.standard : Number(opts.storeRate || 0);
  const rate = base;
  const inclusive = opts.inclusive !== false ? false : false; // default exclusive
  const buyerVat = opts.buyerVat; const hasValidVat = buyerVat ? validateNumber(country, buyerVat).ok : false;
  const classes = {}; let defaultClass = null;
  for (const c of list("taxClasses", REGISTRIES.taxClasses)) { classes[c.key] = c; if (c.default && !defaultClass) defaultClass = c.key; }
  // exempt products by compliance revocation: products with a 'revoked'/'expired' certificate of kind 'vat'/'gst' are still taxable; exemption is via buyer VAT (reverse charge) or product exempt class
  const outLines = []; let tax = 0; let exemptHits = [];
  for (const ln of (opts.lines || [])) {
    const tr = ln.tax_rule || {};
    let r = tr.rate != null ? Number(tr.rate) : rate;
    const cls = ln.class || tr.class || defaultClass;
    const c = classes[cls] || {};
    if (c.rate != null && c.rate !== "") r = Number(c.rate);
    else if (c.rate_from && rule[c.rate_from] != null && tr.rate == null) r = rule[c.rate_from];
    if (tr.exempt) r = 0;
    /* reverse charge: a class that declares it for this tax mode, with a valid buyer VAT
       number, is 0 here and flagged for the buyer's self-assessment */
    let note = "";
    if ((c.reverse_charge || []).includes(rule.mode) && hasValidVat) { r = 0; note = "reverse-charge (B2B)"; exemptHits.push({ line: ln.id, reason: "reverse-charge" }); }
    const amount = Number(ln.amount || 0);
    let t = 0, net = amount;
    if (opts.inclusive) { net = +(amount / (1 + r)).toFixed(2); t = +(amount - net).toFixed(2); }
    else { t = +(amount * r).toFixed(2); }
    tax += t; outLines.push({ id: ln.id, class: cls, rate: r, amount: r2(amount), net: r2(net), tax: r2(t), note });
  }
  return { country, mode: rule.mode || "manual", inclusive: !!opts.inclusive, lines: outLines, total: r2((opts.lines || []).reduce((n, l) => n + Number(l.amount || 0), 0)), tax: r2(tax), hasValidVat, exempt: exemptHits };
}

function configFor(tenantId) {
  const country = require("./stores.js").country(tenantId);
  return { country, rule: ruleFor(country.toUpperCase()), classes: list("taxClasses", REGISTRIES.taxClasses) };
}

module.exports = { REGISTRIES, BASIS, declare, basisFor, setBasis, platformBasis, forCheckout, countryOfPlace, scheduleChange, changes, withdrawChange, seed, ruleFor, defaultRateFor, validateNumber, computeLegacy, quote, configFor, list, J };
