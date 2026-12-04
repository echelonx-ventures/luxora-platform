/* LUXORA Platform — advertising domain routes.
   Each handler answers one route of the advertising domain. What it needs from the shared
   HTTP kit (lib/api.js) is passed in as `kit`. */
"use strict";
const AD_DEFAULTS = require("../seed/advertising.json").defaults;

module.exports = { domain: "advertising", routes(kit) {
  const { AD_EVENT_KINDS, T, all, bad, commerceOf, get, isAdmin, json, marketplace, requireAdmin, requireStaff, rl, run, storeView } = kit;

  /* ---- Marketplace & Seller ecosystem (ads · bidding · attribution · take-rate) ---- */
  /* the full ad book (bids, budgets, spend) is staff data; shoppers see ads through ranking */
  function apiMktAds(req, res, url, s) {
    if (!requireStaff(s, res)) return;
    const f = {}; if (url.searchParams.get("status")) f.status = url.searchParams.get("status"); if (url.searchParams.get("seller")) f.seller_id = url.searchParams.get("seller");
    json(res, 200, { ads: marketplace.listAds(T(s), f), bid_models: marketplace.BID_MODELS, surfaces: marketplace.AD_SURFACES });
  }
  function apiMktEvent(req, res, url, s, body, adId) {
    if (!s.user_id) return bad(res, "Sign in required", 401);
    /* which ad events a shopper may report is declared on the adEventKinds rows */
    const kinds = Array.isArray(rl("adEventKinds")) && rl("adEventKinds").length ? rl("adEventKinds") : AD_EVENT_KINDS;
    const self = kinds.filter(k => k.self_reported).map(k => k.key);
    const kind = String(body.kind || self[0] || "");
    if (!self.includes(kind) && !(s.platform_admin || isAdmin(s))) return bad(res, "Only " + self.join(" / ") + " events can be reported", 400);
    const ref = "u" + s.user_id + ":" + new Date().toISOString().slice(0, 10);
    const dup = get("SELECT id FROM ad_events WHERE tenant_id=? AND ad_id=? AND kind=? AND ref=?", T(s), Number(adId), kind, ref);
    if (dup) return json(res, 200, { event_id: dup.id, duplicate: true });
    const ev = marketplace.recordEvent(T(s), Number(adId), kind, (s.platform_admin || isAdmin(s)) && body.ref ? String(body.ref) : ref);
    json(res, 200, { event_id: ev });
  }
  /* sponsored results: the auction's winners for a surface (and a search), as product cards */
  function apiSponsored(req, res, url, s) {
    const cm = commerceOf(s);
    const surface = url.searchParams.get("surface") || require("../defaults.js").of("mktSurfaces");
    const exclude = String(url.searchParams.get("exclude") || "").split(",").filter(Boolean);
    const out = marketplace.sponsored(T(s), surface, { q: url.searchParams.get("q") || "", slots: Number(url.searchParams.get("slots")) || 0, exclude,
      viewer: s.user_id ? "u" + s.user_id : "s" + s.sid });
    json(res, 200, { label: out.label, items: out.items.map(it => ({ ad: it.ad, position: it.position, product: storeView({ ...it.product, about: [] }, cm) })) });
  }


  /* ── Config ───────────────────────────────────────────── */
  function apiAdvertisingConfig(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const row = get('SELECT * FROM advertising_config WHERE store_id=?', T(s));
    if (!row) return json(res, 200, { config: null, message: 'No advertising config found for this store' });
    json(res, 200, { config: {
      id: row.id, enabled: !!row.enabled, revenue_share_pct: row.revenue_share_pct,
      cookie_days: row.cookie_days, attribution_model: row.attribution_model,
      budget_daily: row.budget_daily, budget_total: row.budget_total,
      created_at: row.created_at, updated_at: row.updated_at
    }});
  }
  /* changes the store's advertising settings (admins) */
  function apiAdvertisingConfigUpdate(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    const updates = [];
    const params = [];
    const allowed = ['enabled', 'revenue_share_pct', 'cookie_days', 'attribution_model', 'budget_daily', 'budget_total'];
    for (const k of allowed) {
      if (body[k] !== undefined) {
        updates.push(k + '=?');
        params.push(k === 'enabled' ? (body[k] ? 1 : 0) : body[k]);
      }
    }
    if (!updates.length) return bad(res, 'no fields to update', 400);
    updates.push("updated_at=?");
    params.push(new Date().toISOString());
    params.push(T(s));
    run('UPDATE advertising_config SET ' + updates.join(',') + ' WHERE store_id=?', ...params);
    json(res, 200, { ok: true });
  }

  /* ── Campaigns ────────────────────────────────────────── */
  function apiAdvertisingCampaigns(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const status = url.searchParams.get('status');
    const search = url.searchParams.get('search');
    let q = 'SELECT * FROM ad_campaigns WHERE store_id=?';
    const p = [T(s)];
    if (status) { q += ' AND status=?'; p.push(status); }
    if (search) { q += ' AND (name LIKE ? OR slug LIKE ?)'; p.push('%' + search + '%', '%' + search + '%'); }
    json(res, 200, { campaigns: all(q + ' ORDER BY created_at DESC', ...p) });
  }
  /* starts an ad campaign (admins) */
  function apiAdvertisingCampaignCreate(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    if (!body.name) return bad(res, 'name required', 400);
    const tenantId = T(s);
    const name = body.name;
    const slug = body.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const targeting = body.targeting ? JSON.stringify(body.targeting) : '{}';
    const r = run(
      'INSERT INTO ad_campaigns(store_id,name,slug,status,start_date,end_date,budget,cpc_bid,cpm_bid,targeting_json,creative_url,landing_url,click_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      tenantId, name, slug, body.status || 'draft', body.start_date || new Date().toISOString().slice(0, 10),
      body.end_date || null, body.budget || 0, body.cpc_bid || 0, body.cpm_bid || 0,
      targeting, body.creative_url || '', body.landing_url || '', body.click_url || ''
    );
    json(res, 200, { ok: true, id: Number(r.lastInsertRowid) });
  }
  /* one ad campaign (admins) */
  function apiAdvertisingCampaignGet(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    const row = get('SELECT * FROM ad_campaigns WHERE id=? AND store_id=?', id, T(s));
    if (!row) return bad(res, 'campaign not found', 404);
    json(res, 200, { campaign: row });
  }
  /* changes an ad campaign's budget, bid, dates or creative (admins) */
  function apiAdvertisingCampaignUpdate(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    const updates = [];
    const params = [];
    const allowed = ['name', 'slug', 'status', 'start_date', 'end_date', 'budget', 'cpc_bid', 'cpm_bid', 'targeting_json', 'creative_url', 'landing_url', 'click_url'];
    for (const [k, v] of Object.entries(body)) {
      if (allowed.includes(k)) { updates.push(k + '=?'); params.push(k === 'targeting_json' && typeof v === 'object' ? JSON.stringify(v) : v); }
    }
    if (!updates.length) return bad(res, 'no updatable fields provided', 400);
    updates.push('updated_at=?');
    params.push(new Date().toISOString());
    params.push(id, T(s));
    run('UPDATE ad_campaigns SET ' + updates.join(',') + ' WHERE id=? AND store_id=?', ...params);
    json(res, 200, { ok: true });
  }
  /* stops an ad campaign from serving (admins) */
  function apiAdvertisingCampaignsDisable(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    run('UPDATE ad_campaigns SET status=?, updated_at=? WHERE id=? AND store_id=?', 'disabled', new Date().toISOString(), id, T(s));
    json(res, 200, { ok: true });
  }

  /* ── Placements ───────────────────────────────────────── */
  function apiAdvertisingPlacements(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const zone = url.searchParams.get('zone');
    const status = url.searchParams.get('status');
    let q = 'SELECT * FROM ad_placements WHERE store_id=?';
    const p = [T(s)];
    if (zone) { q += ' AND zone=?'; p.push(zone); }
    if (status) { q += ' AND status=?'; p.push(status); }
    json(res, 200, { placements: all(q + ' ORDER BY id', ...p) });
  }
  /* adds a place on the storefront where ads may show (admins) */
  function apiAdvertisingPlacementCreate(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    if (!body.name) return bad(res, 'name required', 400);
    const tenantId = T(s);
    const r = run(
      'INSERT INTO ad_placements(store_id,name,zone,format,width,height,status,ad_rotation,max_impressions_daily) VALUES(?,?,?,?,?,?,?,?,?)',
      tenantId, body.name, body.zone || AD_DEFAULTS.zone, body.format || AD_DEFAULTS.format,
      body.width || 300, body.height || 250, body.status || 'active', body.ad_rotation || 'random', body.max_impressions_daily || 0
    );
    json(res, 200, { ok: true, id: Number(r.lastInsertRowid) });
  }

  /* ── Tracking (public pixels — scoped by resolved store) ── */
  function apiAdvertisingTrackImpression(req, res, url, s, body) {
    const tenantId = T(s);
    const placementId = body.placement_id;
    const campaignId = body.campaign_id;
    if (!placementId || !campaignId) return bad(res, 'placement_id and campaign_id required', 400);
    const r = run(
      'INSERT INTO ad_impressions(store_id,placement_id,campaign_id,page_url,user_agent_hash,ip_hash) VALUES(?,?,?,?,?,?)',
      tenantId, placementId, campaignId, body.page_url || '', body.user_agent_hash || '', body.ip_hash || ''
    );
    run('UPDATE ad_campaigns SET impressions = impressions + 1, updated_at=? WHERE id=? AND store_id=?', new Date().toISOString(), campaignId, tenantId);
    json(res, 200, { ok: true, impression_id: Number(r.lastInsertRowid) });
  }
  /* records a shopper clicking an ad */
  function apiAdvertisingTrackClick(req, res, url, s, body) {
    const tenantId = T(s);
    const placementId = body.placement_id;
    const campaignId = body.campaign_id;
    if (!placementId || !campaignId) return bad(res, 'placement_id and campaign_id required', 400);
    const r = run(
      'INSERT INTO ad_clicks(store_id,placement_id,campaign_id,impression_id,landing_url,ip_hash) VALUES(?,?,?,?,?,?)',
      tenantId, placementId, campaignId, body.impression_id || null, body.landing_url || '', body.ip_hash || ''
    );
    run('UPDATE ad_campaigns SET clicks = clicks + 1, updated_at=? WHERE id=? AND store_id=?', new Date().toISOString(), campaignId, tenantId);
    json(res, 200, { ok: true, click_id: Number(r.lastInsertRowid) });
  }

  /* ── Reports ──────────────────────────────────────────── */
  function apiAdvertisingReport(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const campaignId = url.searchParams.get('campaign_id');
    const start = url.searchParams.get('start') || new Date().toISOString().slice(0, 10);
    const end = url.searchParams.get('end') || new Date().toISOString().slice(0, 10);
    const where = campaignId ? 'c.id=?' : '1=1';
    const params = campaignId ? [T(s), Number(campaignId)] : [T(s)];
    const rows = all(
      'SELECT c.id, c.name, c.slug, c.status, c.budget, c.cpc_bid, c.cpm_bid, c.spend, COUNT(DISTINCT i.id) as impressions, COUNT(DISTINCT cl.id) as clicks, COUNT(DISTINCT co.id) as conversions, COALESCE(SUM(co.revenue),0) as revenue FROM ad_campaigns c LEFT JOIN ad_impressions i ON i.campaign_id=c.id AND i.store_id=c.store_id AND i.timestamp BETWEEN ? AND ? LEFT JOIN ad_clicks cl ON cl.campaign_id=c.id AND cl.store_id=c.store_id AND cl.timestamp BETWEEN ? AND ? LEFT JOIN ad_conversions co ON co.campaign_id=c.id AND co.store_id=c.store_id AND co.timestamp BETWEEN ? AND ? WHERE c.store_id=? AND ' + where + ' GROUP BY c.id',
      start, end, start, end, start, end, ...params
    );
    const reports = rows.map(r => {
      const impressions = r.impressions || 0;
      const clicks = r.clicks || 0;
      const conversions = r.conversions || 0;
      const spend = +Number(r.spend || 0).toFixed(2);
      const revenue = +Number(r.revenue || 0).toFixed(2);
      const ctr = impressions > 0 ? +Number((clicks / impressions) * 100).toFixed(2) : 0;
      const cpc = clicks > 0 ? +Number(spend / clicks).toFixed(2) : 0;
      const cpv = impressions > 0 ? +Number(spend / impressions).toFixed(2) : 0;
      const roi = spend > 0 ? +Number((revenue - spend) / spend * 100).toFixed(2) : 0;
      return {
        campaign_id: r.id, name: r.name, slug: r.slug, status: r.status,
        budget: +Number(r.budget || 0).toFixed(2), cpc_bid: +Number(r.cpc_bid || 0).toFixed(2), cpm_bid: +Number(r.cpm_bid || 0).toFixed(2),
        period_start: start, period_end: end,
        impressions, clicks, conversions, spend, revenue, ctr, cpc, cpv, roi
      };
    });
    json(res, 200, { period: { start, end }, reports });
  }

  /* ── Conversions ──────────────────────────────────────── */
  function apiAdvertisingConversionRecord(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    const tenantId = T(s);
    if (!body.campaign_id) return bad(res, 'campaign_id required', 400);
    const r = run(
      'INSERT INTO ad_conversions(store_id,campaign_id,order_id,revenue,attribution_type) VALUES(?,?,?,?,?)',
      tenantId, body.campaign_id, body.order_id || null, body.revenue || 0, body.attribution_type || AD_DEFAULTS.attributionType
    );
    run('UPDATE ad_campaigns SET conversions = conversions + 1, spend = spend + ?, updated_at=? WHERE id=? AND store_id=?',
      body.revenue || 0, new Date().toISOString(), body.campaign_id, tenantId);
    json(res, 200, { ok: true, conversion_id: Number(r.lastInsertRowid) });
  }

  return [
    ["GET /api/marketplace/sponsored", apiSponsored],
    ["GET /api/marketplace/ads", apiMktAds],
    ["POST /api/marketplace/ads/:id/event", (r, re, u, s, b, p) => apiMktEvent(r, re, u, s, b, p)],
    ["GET /api/advertising/config", apiAdvertisingConfig],
    ["PUT /api/advertising/config", apiAdvertisingConfigUpdate],
    ["GET /api/advertising/campaigns", apiAdvertisingCampaigns],
    ["POST /api/advertising/campaigns", apiAdvertisingCampaignCreate],
    ["GET /api/advertising/campaigns/:id", apiAdvertisingCampaignGet],
    ["PUT /api/advertising/campaigns/:id", apiAdvertisingCampaignUpdate],
    ["POST /api/advertising/campaigns/:id/disable", apiAdvertisingCampaignsDisable],
    ["GET /api/advertising/placements", apiAdvertisingPlacements],
    ["POST /api/advertising/placements", apiAdvertisingPlacementCreate],
    ["POST /api/advertising/track/impression", apiAdvertisingTrackImpression],
    ["POST /api/advertising/track/click", apiAdvertisingTrackClick],
    ["GET /api/advertising/reports", apiAdvertisingReport],
    ["POST /api/advertising/conversions", apiAdvertisingConversionRecord]
  ];
} };
