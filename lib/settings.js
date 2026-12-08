/* LUXORA Platform - per-tenant settings engine (DB-backed, env-overridable, deep-merged) */
"use strict";
/* seed data (lib/seed/settings.json): data, not code — the registries are seeded from it */
const SEED_SETTINGS = require("./seed/settings.json");

const { all, run } = require("./db.js");
let _adapters = null, _config = null;
const cacheAd = () => { if (!_adapters) { _adapters = require("./adapters.js"); _config = require("./config.js"); } if (!cacheAd._i) cacheAd._i = _adapters.build("cache", _config.get("cache")); return cacheAd._i; };

/* notes that lived in the seed literal (now lib/seed/settings.json): */
/* "fixed" charges the flat fee / the carrier's base fee; "live" asks the connected carrier
   account for a rate from shipFrom to the shopper. A product with no weight of its own
   ships as parcelWeightKg per item. */
const DEFAULTS = SEED_SETTINGS.DEFAULTS;
/* the commerce fields that are Value's settings on the kernel, never saved here */
const SELLING_KEYS = { currency: "own", localCurrency: "local", currencies: "extra" };
const SELLING = Object.keys(SELLING_KEYS);

function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
function deepMerge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = isObj(over[k]) ? deepMerge(base[k], over[k]) : over[k];
  return out;
}
/* FEATURES ARE CAPABILITIES. The `features` block below is the historical default
   and the shape the console renders, but the LIVE value is the tenant's capability
   composition: each settings.features.<key> is answered by the storefront atom of
   the same idea. `featuresOf` merges the atom answer over the settings answer, so a
   feature is switched in exactly one place — Capabilities — and every reader
   (storefront, cart, checkout, console) sees the same bit. The settings row is
   preserved for the migration and for any key not yet an atom. */
function featuresOf(tenantId, base) {
  const out = { ...(base || {}) };
  try {
    const caps = require("./capabilities.js");
    for (const key of caps.STOREFRONT_KEYS) {
      /* the settings contract is camelCase (giftCards, fiscalSelection…), the atom
         keys are snake_case — translate so every existing reader keeps working */
      const camel = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      /* the platform alone: this result is cached for every buyer (buyer-scoped rules are
         applied per request by forBuyer below) */
      if (caps.on(tenantId, key, { buyer: false })) out[camel] = true;
      else out[camel] = false;
    }
  } catch (e) { /* a cold boot before the catalog seeds answers the settings default */ require("./logger.js").failed("lib/settings.js", e); }
  return out;
}
function load(tenantId) {
  const key = tenantId || 1; const C = cacheAd();
  if (C.has(key)) return C.get(key);
  let saved = {};
  try {
    for (const row of all("SELECT key, value FROM settings WHERE tenant_id=?", key)) {
      { const parsed = require("./db.js").readJson(row.value, undefined); if (parsed !== undefined) saved[row.key] = parsed; }
    }
  } catch (e) { require("./logger.js").failed("lib/settings.js", e); }
  /* a store's settings are what its console saved over the defaults — nothing in the
     environment overrides them (BRAND_NAME, CURRENCY_SYMBOL and TAX_RATE used to, silently) */
  const merged = deepMerge(DEFAULTS, saved);
  /* a store's country is the country of its jurisdiction on the kernel (lib/stores.js), never a
     saved copy or a literal, so resetting settings cannot move a store to another country.
     A copy: with nothing saved, merged.commerce IS the shared DEFAULTS object */
  merged.commerce = { ...merged.commerce, country: storeCountry(key) };
  /* what the store sells in is on the kernel, answered live (lib/local-currency.js): no saved copy is served */
  for (const f of SELLING) delete merged.commerce[f];
  merged.features = featuresOf(key, merged.features);
  C.set(key, merged);
  return merged;
}
/* the store's country, once the db module is ready (settings can be read while it boots) */
function storeCountry(key) {
  const D = require("./db.js");
  if (typeof D.get !== "function") return require("./security.js").defaultCountry();
  return require("./stores.js").country(key);
}
function save(tenantId, partial) {
  /* a store's country is its jurisdiction on the kernel: a write of it moves the jurisdiction,
     and the settings row never keeps a copy */
  if (partial.commerce && partial.commerce.country) {
    require("./stores.js").setJurisdiction(tenantId, String(partial.commerce.country).toUpperCase());
    const { country: _c, ...rest } = partial.commerce;
    partial = { ...partial, commerce: rest };
  }
  /* the store's own currency, whether it sells in each place's currency and its extra currencies are
     settings on the kernel at the store's node (lib/local-currency.js): a write of them goes there,
     a blank one clears the store's own value so it inherits the platform's again */
  if (partial.commerce && SELLING.some(f => f in partial.commerce)) {
    const LC = require("./local-currency.js");
    const wanted = Object.entries(SELLING_KEYS).filter(([f]) => f in partial.commerce).map(([f, key]) => { const v = partial.commerce[f]; return [key, Array.isArray(v) && !v.length ? null : v]; });
    /* every value is checked before any is written */
    for (const [key, v] of wanted) LC.check(key, v);
    for (const [key, v] of wanted) LC.set(tenantId, key, v);
    const rest = { ...partial.commerce }; for (const f of SELLING) delete rest[f];
    partial = { ...partial, commerce: rest };
  }
  /* where the store's tax applies is a Tax setting on the kernel (lib/tax.js), never saved here; blank inherits */
  if (partial.commerce && "taxBasis" in partial.commerce) {
    require("./tax.js").setBasis(tenantId, partial.commerce.taxBasis || null);
    const rest = { ...partial.commerce }; delete rest.taxBasis;
    partial = { ...partial, commerce: rest };
  }
  for (const [k, v] of Object.entries(partial)) {
    if (!(k in DEFAULTS)) continue;
    run("INSERT INTO settings(tenant_id,key,value) VALUES(?,?,?) ON CONFLICT(tenant_id,key) DO UPDATE SET value=excluded.value",
      tenantId, k, JSON.stringify(v));
  }
  cacheAd().delete(tenantId); cacheAd().delete(tenantId || 1);
  tell(tenantId || 1);
}
/* fields of a saved settings row that now live elsewhere (on the kernel) are removed from it */
function forgetSaved(tenantId, key, fields) {
  const r = all("SELECT value FROM settings WHERE tenant_id=? AND key=?", tenantId, key)[0]; if (!r) return;
  let v; try { v = JSON.parse(r.value); } catch (e) { require("./logger.js").failed("lib/settings.js", e); return ; }
  if (!v || typeof v !== "object") return;
  for (const f of fields) delete v[f];
  run("UPDATE settings SET value=? WHERE tenant_id=? AND key=?", JSON.stringify(v), tenantId, key);
  cacheAd().delete(tenantId); tell(tenantId);
}
/* reset restores the commerce defaults only — it used to wipe every key, including the store's
   identity/login policy */
function reset(tenantId) {
  try { const LC = require("./local-currency.js"); for (const k of Object.keys(LC.SETTINGS)) LC.set(tenantId, k, null); } catch (e) { require("./logger.js").failed("lib/settings.js", e); }
  const keys = Object.keys(DEFAULTS); run("DELETE FROM settings WHERE tenant_id=? AND key IN (" + keys.map(() => "?").join(",") + ")", tenantId, ...keys); cacheAd().delete(tenantId); cacheAd().delete(tenantId || 1); tell(tenantId || 1);
}
/* a capability switch changes the derived `features` block, so the settings cache
   must not serve a pre-switch snapshot. Called by capabilities.enable/disable —
   it cannot require us (we require it), so this is the one direction that compiles.
   A falsy tenantId means "every tenant" (a platform-level switch). */
function bust(tenantId) { dropLocal(tenantId); tell(tenantId); }
/* this server's copy only: what another server's change drops here (lib/cluster.js) */
function dropLocal(tenantId) {
  const C = cacheAd();
  if (!tenantId) { for (const t of all("SELECT id FROM tenants")) C.delete(t.id); C.delete(1); return; }
  C.delete(Number(tenantId)); C.delete(tenantId || 1);
}
/* the other servers drop their copy too */
const tell = tenantId => { try { require("./cluster.js").bump("settings", tenantId ? String(Number(tenantId)) : ""); } catch (e) { require("./logger.js").failed("lib/settings.js", e); } };
/* the cached settings, with the storefront features a buyer-scoped applicability rule turns
   off for THIS request's buyer — the cache itself is never written with a buyer's answer */
function forBuyer(tenantId) {
  const base = load(tenantId);
  let rules; try { rules = require("./rules.js"); } catch (e) { require("./logger.js").failed("lib/settings.js", e); return base; }
  const st = rules.current();
  if (!st || st.staff || !rules.contextualAt("capability.on")) return base;
  st.cfg = st.cfg || {};
  if (st.cfg[tenantId]) return st.cfg[tenantId];
  const caps = require("./capabilities.js");
  const features = { ...base.features };
  for (const key of caps.STOREFRONT_KEYS) {
    const camel = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    if (features[camel] && !caps.on(tenantId, key)) features[camel] = false;
  }
  return (st.cfg[tenantId] = { ...base, features });
}
function get(tenantId, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), load(tenantId));
}

/* ── the platform's own settings (platform_settings, Rules'): the one writer ──
   A value is stored as JSON; o.raw stores a plain string a reader takes as it is (a stamp,
   a digest, a time). setPlatform replaces, initPlatform writes only a key nobody holds yet. */
const platformDb = () => require("./db.js");
const platformValue = (value, o) => (o && o.raw ? String(value) : JSON.stringify(value));
function setPlatform(key, value, o) { platformDb().run("INSERT INTO platform_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, platformValue(value, o)); }
function initPlatform(key, value, o) { platformDb().run("INSERT OR IGNORE INTO platform_settings(key,value) VALUES(?,?)", key, platformValue(value, o)); }
function dropPlatform(key) { platformDb().run("DELETE FROM platform_settings WHERE key=?", key); }
module.exports = { forgetSaved, DEFAULTS, load, forBuyer, save, reset, get, deepMerge, featuresOf, bust, dropLocal, setPlatform, initPlatform, dropPlatform };
