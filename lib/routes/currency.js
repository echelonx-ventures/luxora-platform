/* LUXORA Platform — currency domain routes (moved from lib/api.js; _registry/business-domains.json).
   Each handler answers one route of the currency domain. What it needs from the shared HTTP kit
   (lib/api.js) is passed in as `kit`. */
"use strict";

module.exports = { domain: "currency", routes(kit) {
  const { CFG, T, all, applyRates, audit, bad, fxRate, httpGetJson, json, meta, platGet, platSet, registry, requirePlatform, requirePlatformSection, rl, setTenantState } = kit;
  const LC = () => require("../local-currency.js");
  const VALUE = require("../seed/value.json");

  function apiFxConvert(req, res, url, s) {
    const from = (url.searchParams.get("from") || "").toUpperCase(), to = (url.searchParams.get("to") || "").toUpperCase();
    const amount = Number(url.searchParams.get("amount") != null ? url.searchParams.get("amount") : 1);
    const r = fxRate(from, to);
    if (!r) return bad(res, "Unknown currency pair — both codes must exist in the currencies registry", 404);
    json(res, 200, { from, to, amount, rate: r.rate, result: +(amount * r.rate).toFixed(r.to.decimals), decimals: r.to.decimals, asOf: new Date().toISOString() });
  }
  function apiPlatformFx(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    const fxs = rl("fxSources").length ? rl("fxSources") : meta.FX_SOURCES;
    json(res, 200, { currencies: registry.currencies(), sources: fxs, provider: platGet("fx_provider", { provider: (fxs.find(x => x.default) || fxs[0] || {}).key, url: "" }), history: all("SELECT * FROM fx_rates ORDER BY id DESC LIMIT 60"), lastSync: platGet("fx_last_sync", null) });
  }
  function apiPlatformFxRates(req, res, url, s, body) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    if (!body || typeof body.rates !== "object") return bad(res, "rates object required, e.g. { \"EUR\": 1.08 }");
    const r = applyRates(body.rates, "manual", body.note, s);
    json(res, 200, { ...r, currencies: registry.currencies() });
  }
  function apiPlatformFxProvider(req, res, url, s, body) {
    if (!requirePlatform(s, res)) return;
    const fxs = rl("fxSources").length ? rl("fxSources") : meta.FX_SOURCES;
    const src = fxs.find(x => x.key === body.provider) || fxs.find(x => x.default) || fxs[0] || {};
    const provider = src.key;
    if (src.fetches && !/^https?:\/\//.test(String(body.url || ""))) return bad(res, (src.name || provider) + " needs an http(s) URL");
    platSet("fx_provider", { provider, url: String(body.url || "").slice(0, 300) });
    audit(null, "platform", s.platform_admin.id, s.platform_admin.email, "fx.provider", "fx", provider, { url: String(body.url || "") });
    json(res, 200, { ok: true, provider: { provider, url: String(body.url || "") } });
  }
  async function apiPlatformFxSync(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    const fxs = rl("fxSources").length ? rl("fxSources") : meta.FX_SOURCES;
    const cfg = platGet("fx_provider", { provider: (fxs.find(x => x.default) || fxs[0] || {}).key, url: "" });
    if (!(fxs.find(x => x.key === cfg.provider) || {}).fetches || !cfg.url) return bad(res, "No feed provider configured — set it under FX feed first");
    try {
      const data = await httpGetJson(cfg.url);
      const rates = (data && data.rates) || data;
      if (!rates || typeof rates !== "object" || Array.isArray(rates)) return bad(res, "Feed JSON must be {CODE: usdValue} or {rates:{…}}");
      rates.USD = 1;
      const r = applyRates(rates, "feed", cfg.url, s);
      const stamp = new Date().toISOString();
      platSet("fx_last_sync", { at: stamp, applied: r.applied, skipped: r.skipped });
      json(res, 200, { ok: true, ...r, at: stamp });
    } catch (e) { bad(res, e.message, 502); }
  }

  /* the currency this visit is sold in, why, and the currencies the shopper may choose from */
  function apiCurrency(req, res, url, s) {
    json(res, 200, LC().brief(T(s), { place: s.place, currency: s.currency }));
  }
  /* the shopper chooses a currency the store sells in; an empty choice returns to the place's or the store's */
  function apiCurrencyChoose(req, res, url, s, body) {
    const code = String((body && body.currency) || "").trim().toUpperCase().slice(0, 12);
    const tid = T(s);
    if (code) {
      const b = LC().brief(tid, { place: s.place });
      if (!b.choose) return bad(res, "This store does not let shoppers choose a currency", 403);
      if (!b.currencies.some(c => c.code === code)) return bad(res, "This store does not sell in " + code, 422);
    }
    require("../stores.js").setVisit(s.sid, tid, { currency: code }); s.currency = code;
    json(res, 200, LC().brief(tid, { place: s.place, currency: code }));
  }

  /* what the store sells in: each value, where it comes from (the store, a place it serves, the
     platform), and what is set at the store with its window */
  function apiStoreSelling(req, res, url, s) {
    if (!kit.requireAdmin(s, res)) return;
    json(res, 200, { ...LC().forStore(T(s)), platform: LC().platform(), offered: LC().offered(T(s)) });
  }
  /* the store sets, schedules (from, to) or clears (null) its own values; a cleared one inherits again */
  function apiStoreSellingSet(req, res, url, s, body) {
    if (!kit.requireAdmin(s, res)) return;
    const b = body || {}, o = { from: b.from || undefined, to: b.to || undefined };
    try {
      if (Array.isArray(b.currencies) && b.currencies.length && !require("../security.js").policy().provisioning.currencyOverridesAllowed) return bad(res, "Extra currencies are disabled by platform policy (allow under Platform → Provisioning)", 403);
      for (const [f, key] of [["currency", "own"], ["localCurrency", "local"], ["currencies", "extra"]]) if (f in b) LC().set(T(s), key, b[f], o, "store:" + T(s));
    } catch (e) { return bad(res, e.message, e.status || 400); }
    require("../settings.js").bust(T(s));
    kit.logAction(s, "currency.selling", "store", T(s), b);
    json(res, 200, { ...LC().forStore(T(s)), platform: LC().platform(), offered: LC().offered(T(s)) });
  }
  /* the platform's defaults every store inherits unless it sets its own (Master Platform) */
  function apiPlatformSelling(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    json(res, 200, { defaults: LC().platform(), settings: LC().SETTINGS });
  }
  /* the platform owner sets or schedules (from, to) the defaults every store inherits */
  function apiPlatformSellingSet(req, res, url, s, body) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    const b = body || {}, o = { platform: true, from: b.from || undefined, to: b.to || undefined };
    try { for (const [f, key] of [["localCurrency", "local"], ["currencies", "extra"]]) if (f in b) LC().set(0, key, b[f], o, "platform:" + s.platform_admin.id); }
    catch (e) { return bad(res, e.message, e.status || 400); }
    require("../settings.js").bust(0);
    audit(null, "platform", s.platform_admin.id, s.platform_admin.email, "currency.selling", "platform", "defaults", b);
    json(res, 200, { defaults: LC().platform() });
  }

  /* ---------- FX Anchor Unit (Value's base for all rate math) ---------- */
  function apiPlatformAnchor(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    json(res, 200, { anchor: VALUE.anchorUnit || "USD", available: registry.units().map(u => u.code) });
  }
  function apiPlatformAnchorSet(req, res, url, s, body) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    const code = String(body && body.anchor || "").toUpperCase();
    if (!code) return bad(res, "anchor code required", 400);
    const available = registry.units().map(u => u.code);
    if (!available.includes(code)) return bad(res, "Anchor must be one of: " + available.join(", "), 422);
    VALUE.anchorUnit = code;
    json(res, 200, { ok: true, anchor: code });
  }

  return [
    ["GET /api/currency/store", apiStoreSelling],
    ["PUT /api/currency/store", apiStoreSellingSet],
    ["GET /api/platform/currency", apiPlatformSelling],
    ["PUT /api/platform/currency", apiPlatformSellingSet],
    ["GET /api/currency", apiCurrency],
    ["POST /api/currency", apiCurrencyChoose],
    ["GET /api/fx", apiFxConvert],
    ["GET /api/platform/fx", apiPlatformFx],
    ["POST /api/platform/fx/rates", apiPlatformFxRates],
    ["PUT /api/platform/fx/provider", apiPlatformFxProvider],
    ["POST /api/platform/fx/sync", (r, re, u, s, b) => apiPlatformFxSync(r, re, u, s)],
    ["GET /api/platform/fx/anchor", apiPlatformAnchor],
    ["PUT /api/platform/fx/anchor", apiPlatformAnchorSet]
  ];
} };
