/* LUXORA Platform — tax domain routes (moved from lib/api.js; _registry/business-domains.json).
   Each handler answers one route of the tax domain. What it needs from the shared HTTP kit
   (lib/api.js) is passed in as `kit`. */
"use strict";

module.exports = { domain: "tax", routes(kit) {
  const { CFG, T, audit, bad, enterprise, json, logAction, requireAdmin, requirePlatform, requirePlatformSection, requireSection, taxmod } = kit;

  /* the store's tax: its jurisdiction's rule as it stands now, the classes a product or variant may
     name, the store's own rate, and where its tax applies */
  function apiAdminTaxConfig(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const cfg = taxmod.configFor(T(s));
    const q = (url.searchParams.get("country") && url.searchParams.get("number")) ? taxmod.validateNumber(url.searchParams.get("country"), url.searchParams.get("number")) : null;
    json(res, 200, { country: cfg.country, rule: cfg.rule, classes: cfg.classes, storeRate: (CFG(s).commerce || {}).taxRate, taxNumber: q, basis: taxmod.basisFor(T(s)) });
  }
  /* sets where the store's tax applies; an empty value goes back to the platform's (or a served place's) */
  function apiAdminTaxBasis(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    if (!requireSection(s, res, "settings", "write")) return;
    try { taxmod.setBasis(T(s), (body || {}).basis, {}, "user:" + s.user_id); } catch (e) { return bad(res, e.message, e.status || 400); }
    logAction(s, "tax.basis", "settings", null, { basis: (body || {}).basis }, req);
    json(res, 200, { basis: taxmod.basisFor(T(s)) });
  }
  /* the platform's default for where tax applies, and the scheduled rate changes */
  function apiPlatformTax(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    json(res, 200, { basis: taxmod.platformBasis(), choices: taxmod.BASIS.choices.map(c => ({ key: c.key, name: c.name })), changes: taxmod.changes(url.searchParams.get("country") || "") });
  }
  /* the platform owner changes the default every store without its own follows */
  function apiPlatformTaxBasis(req, res, url, s, body) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    try { taxmod.setBasis(0, (body || {}).basis, { platform: true }, "platform:" + s.platform_admin.id); } catch (e) { return bad(res, e.message, e.status || 400); }
    audit(null, "platform", s.platform_admin.id, s.platform_admin.email, "tax.basis", "platform", "defaults", body || {});
    json(res, 200, { basis: taxmod.platformBasis() });
  }
  /* schedules a jurisdiction's rate (`country`, `field`: standard, reduced, digital or zero, `value`)
     to change from `effective_from`; checkout charges it from then on */
  function apiPlatformTaxChange(req, res, url, s, body) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    let c; try { c = taxmod.scheduleChange(body || {}, s.platform_admin.email); } catch (e) { return bad(res, e.message, e.status || 400); }
    audit(null, "platform", s.platform_admin.id, s.platform_admin.email, "tax.rate.scheduled", "tax_rate_change", c.id, c);
    json(res, 200, { change: c });
  }
  /* withdraws a scheduled change that is not yet in force */
  function apiPlatformTaxChangeWithdraw(req, res, url, s, body, id) {
    if (!requirePlatformSection(s, res, "geo", "write")) return;
    try { taxmod.withdrawChange(id); } catch (e) { return bad(res, e.message, e.status || 400); }
    audit(null, "platform", s.platform_admin.id, s.platform_admin.email, "tax.rate.withdrawn", "tax_rate_change", Number(id), {});
    json(res, 200, { ok: true });
  }
  function apiAdminTaxQuote(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, taxmod.quote({ tenantId: T(s), country: body.country, lines: (body.lines || []).map(l => ({ id: l.id, class: l.class, amount: Number(l.amount) || 0, tax_rule: l.tax_rule || {} })), buyerVat: body.vatId, inclusive: !!body.inclusive })); } catch (e) { return bad(res, e.message); }
  }
  function apiTaxReport(req, res, url, s) { if (!requireAdmin(s, res)) return; json(res, 200, enterprise.taxReport(T(s), url.searchParams.get("period"))); }

  return [
    ["GET /api/admin/tax/report", apiTaxReport],
    ["GET /api/admin/tax", apiAdminTaxConfig],
    ["PUT /api/admin/tax/basis", apiAdminTaxBasis],
    ["GET /api/platform/tax", apiPlatformTax],
    ["PUT /api/platform/tax/basis", apiPlatformTaxBasis],
    ["POST /api/platform/tax/changes", apiPlatformTaxChange],
    ["DELETE /api/platform/tax/changes/:id", (r, re, u, s, b, p) => apiPlatformTaxChangeWithdraw(r, re, u, s, b, p)],
    ["POST /api/admin/tax/quote", apiAdminTaxQuote]
  ];
} };
