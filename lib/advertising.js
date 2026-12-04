/* LUXORA Platform - Advertising Engine
   Ads, campaigns, placements, impressions, clicks, conversions, and reporting.
   Built on the same multi-tenant model as affiliate.js; every row is scoped by store_id.
*/
"use strict";
/* the defaults are Advertising's declarations (lib/seed/advertising.json), never literals here */
const AD_DEFAULTS = require("./seed/advertising.json").defaults;

const db = () => require("./db.js");
const J = (v, d) => { try { return v == null || v === "" ? d : (typeof v === "string" ? JSON.parse(v) : v); } catch (e) { return d || {}; } };
const r2 = n => +Number(n || 0).toFixed(2);
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

/* ═══════════════ 1 · DATABASE TABLES ═══════════════ */
function seed() {
  const run = (sql, ...params) => { try { db().run(sql, ...params); } catch (e) { } };
  run(`CREATE TABLE IF NOT EXISTS advertising_config (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    enabled INTEGER DEFAULT 1, revenue_share_pct REAL DEFAULT 0, cookie_days INTEGER DEFAULT 30,
    attribution_model TEXT DEFAULT 'last_click', budget_daily REAL DEFAULT 100.0, budget_total REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT )`);
  run(`CREATE TABLE IF NOT EXISTS ad_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    name TEXT NOT NULL, slug TEXT, status TEXT DEFAULT 'draft',
    start_date TEXT, end_date TEXT, budget REAL DEFAULT 0,
    cpc_bid REAL DEFAULT 0, cpm_bid REAL DEFAULT 0,
    targeting_json TEXT DEFAULT '{}', creative_url TEXT, landing_url TEXT, click_url TEXT,
    impressions INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0, conversions INTEGER DEFAULT 0, spend REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT )`);
  run(`CREATE TABLE IF NOT EXISTS ad_placements (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    name TEXT NOT NULL, zone TEXT DEFAULT 'generic', format TEXT DEFAULT 'banner',
    width INTEGER DEFAULT 300, height INTEGER DEFAULT 250,
    status TEXT DEFAULT 'active', ad_rotation TEXT DEFAULT 'random', max_impressions_daily INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')) )`);
  run(`CREATE TABLE IF NOT EXISTS ad_impressions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    placement_id INTEGER, campaign_id INTEGER,
    page_url TEXT, user_agent_hash TEXT, ip_hash TEXT,
    timestamp TEXT DEFAULT (datetime('now')), conversion_id INTEGER )`);
  run(`CREATE TABLE IF NOT EXISTS ad_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    placement_id INTEGER, campaign_id INTEGER,
    impression_id INTEGER REFERENCES ad_impressions(id),
    landing_url TEXT, ip_hash TEXT,
    timestamp TEXT DEFAULT (datetime('now')) )`);
  run(`CREATE TABLE IF NOT EXISTS ad_conversions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    campaign_id INTEGER, order_id INTEGER,
    revenue REAL DEFAULT 0, attribution_type TEXT DEFAULT 'click',
    timestamp TEXT DEFAULT (datetime('now')) )`);
  run(`CREATE TABLE IF NOT EXISTS ad_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL,
    campaign_id INTEGER, period_start TEXT, period_end TEXT,
    impressions INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0, conversions INTEGER DEFAULT 0,
    spend REAL DEFAULT 0, ctr REAL DEFAULT 0, cpc REAL DEFAULT 0,
    cpv REAL DEFAULT 0, roi REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')) )`);
}

/* ═══════════════ 2 · INIT / DEFAULTS ═══════════════ */
function init(storeId) {
  storeId = storeId || 1;
  seed();
  const existing = db().get('SELECT id FROM advertising_config WHERE store_id=?', storeId);
  if (!existing) {
    const defaults = require("./defaults.js");
    db().run('INSERT INTO advertising_config(store_id, enabled, revenue_share_pct, cookie_days, attribution_model, budget_daily, budget_total) VALUES(?,?,?,?,?,?,?)',
      storeId, 1, 10.0, 30, 'last_click', 100.0, 0);
  }
}

/* ═══════════════ 3 · CONFIG ═══════════════ */
function getAdvertisingConfig(storeId) {
  const row = db().get('SELECT * FROM advertising_config WHERE store_id=?', storeId);
  if (!row) return null;
  return {
    id: row.id,
    store_id: row.store_id,
    enabled: !!row.enabled,
    revenue_share_pct: r2(row.revenue_share_pct),
    cookie_days: row.cookie_days,
    attribution_model: row.attribution_model,
    budget_daily: r2(row.budget_daily),
    budget_total: r2(row.budget_total),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function updateAdvertisingConfig(storeId, data) {
  const updates = [];
  const params = [];
  const allowed = ['enabled', 'revenue_share_pct', 'cookie_days', 'attribution_model', 'budget_daily', 'budget_total'];
  for (const k of allowed) {
    if (data[k] !== undefined) { updates.push(k + '=?'); params.push(k === 'enabled' ? (data[k] ? 1 : 0) : data[k]); }
  }
  if (!updates.length) return { ok: false, error: 'no fields to update' };
  updates.push("updated_at=?");
  params.push(nowIso());
  params.push(storeId);
  db().run('UPDATE advertising_config SET ' + updates.join(',') + ' WHERE store_id=?', ...params);
  return { ok: true };
}

/* ═══════════════ 4 · CAMPAIGNS ═══════════════ */
function createCampaign(storeId, config) {
  const c = config || {};
  const name = c.name || 'Untitled Campaign';
  const slug = c.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const targeting = JSON.stringify(c.targeting || {});
  db().run(
    'INSERT INTO ad_campaigns(store_id, name, slug, status, start_date, end_date, budget, cpc_bid, cpm_bid, targeting_json, creative_url, landing_url, click_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    storeId, name, slug, c.status || 'draft', c.start_date || today(), c.end_date || null,
    r2(c.budget || 0), r2(c.cpc_bid || 0), r2(c.cpm_bid || 0), targeting,
    c.creative_url || '', c.landing_url || '', c.click_url || ''
  );
  return getCampaign(storeId, db().get('SELECT last_insert_rowid() as id').id);
}

function listCampaigns(storeId, filters) {
  const f = filters || {};
  const where = ['store_id=?'], params = [storeId];
  if (f.status) { where.push('status=?'); params.push(f.status); }
  if (f.search) { where.push('(name LIKE ? OR slug LIKE ?)'); params.push('%' + f.search + '%', '%' + f.search + '%'); }
  return db().all('SELECT * FROM ad_campaigns WHERE ' + where.join(' AND ') + ' ORDER BY created_at DESC', ...params);
}

function getCampaign(storeId, campaignId) {
  const row = db().get('SELECT * FROM ad_campaigns WHERE id=? AND store_id=?', campaignId, storeId);
  if (!row) return null;
  return { ...row, targeting_json: J(row.targeting_json, {}) };
}

function updateCampaign(storeId, campaignId, data) {
  const updates = [];
  const params = [];
  const allowed = ['name', 'slug', 'status', 'start_date', 'end_date', 'budget', 'cpc_bid', 'cpm_bid', 'targeting_json', 'creative_url', 'landing_url', 'click_url'];
  for (const k of allowed) {
    if (data[k] !== undefined) {
      updates.push(k + '=?');
      params.push(k === 'targeting_json' ? JSON.stringify(data[k]) : (typeof data[k] === 'number' ? r2(data[k]) : data[k]));
    }
  }
  if (!updates.length) return { ok: false, error: 'no fields to update' };
  updates.push('updated_at=?');
  params.push(nowIso());
  params.push(campaignId, storeId);
  db().run('UPDATE ad_campaigns SET ' + updates.join(',') + ' WHERE id=? AND store_id=?', ...params);
  return { ok: true, campaign: getCampaign(storeId, campaignId) };
}

function disableCampaign(storeId, campaignId) {
  db().run('UPDATE ad_campaigns SET status=?, updated_at=? WHERE id=? AND store_id=?', 'disabled', nowIso(), campaignId, storeId);
  return { ok: true };
}

/* ═══════════════ 5 · PLACEMENTS ═══════════════ */
function createPlacement(storeId, config) {
  const c = config || {};
  db().run(
    'INSERT INTO ad_placements(store_id, name, zone, format, width, height, status, ad_rotation, max_impressions_daily) VALUES(?,?,?,?,?,?,?,?,?)',
    storeId, c.name, c.zone || AD_DEFAULTS.zone, c.format || AD_DEFAULTS.format,
    c.width || 300, c.height || 250, c.status || 'active', c.ad_rotation || 'random', c.max_impressions_daily || 0
  );
  return getPlacement(storeId, db().get('SELECT last_insert_rowid() as id').id);
}

function listPlacements(storeId, filters) {
  const f = filters || {};
  const where = ['store_id=?'], params = [storeId];
  if (f.status) { where.push('status=?'); params.push(f.status); }
  if (f.zone) { where.push('zone=?'); params.push(f.zone); }
  return db().all('SELECT * FROM ad_placements WHERE ' + where.join(' AND ') + ' ORDER BY id', ...params);
}

function getPlacement(storeId, placementId) {
  return db().get('SELECT * FROM ad_placements WHERE id=? AND store_id=?', placementId, storeId) || null;
}

/* ═══════════════ 6 · TRACKING — IMPRESSIONS / CLICKS / CONVERSIONS ═══════════════ */
function trackImpression(storeId, placementId, adId, meta) {
  const m = meta || {};
  const row = db().run(
    'INSERT INTO ad_impressions(store_id, placement_id, campaign_id, page_url, user_agent_hash, ip_hash) VALUES(?,?,?,?,?,?)',
    storeId, placementId, adId, m.page_url || '', m.user_agent_hash || '', m.ip_hash || ''
  );
  // Increment campaign counters
  db().run('UPDATE ad_campaigns SET impressions = impressions + 1, updated_at=? WHERE id=? AND store_id=?', nowIso(), adId, storeId);
  return { impression_id: Number(row.lastInsertRowid) };
}

function trackClick(storeId, placementId, adId, meta) {
  const m = meta || {};
  const impressionId = m.impression_id || null;
  const row = db().run(
    'INSERT INTO ad_clicks(store_id, placement_id, campaign_id, impression_id, landing_url, ip_hash) VALUES(?,?,?,?,?,?)',
    storeId, placementId, adId, impressionId, m.landing_url || '', m.ip_hash || ''
  );
  db().run('UPDATE ad_campaigns SET clicks = clicks + 1, updated_at=? WHERE id=? AND store_id=?', nowIso(), adId, storeId);
  return { click_id: Number(row.lastInsertRowid) };
}

function recordConversion(storeId, campaignId, data) {
  const d = data || {};
  db().run(
    'INSERT INTO ad_conversions(store_id, campaign_id, order_id, revenue, attribution_type) VALUES(?,?,?,?,?)',
    storeId, campaignId, d.order_id || null, r2(d.revenue || 0), d.attribution_type || AD_DEFAULTS.attributionType
  );
  const convId = db().get('SELECT last_insert_rowid() as id').id;
  db().run('UPDATE ad_campaigns SET conversions = conversions + 1, spend = spend + ?, updated_at=? WHERE id=? AND store_id=?',
    r2(d.revenue || 0), nowIso(), campaignId, storeId);
  return { conversion_id: convId };
}

/* ═══════════════ 7 · REPORTS ═══════════════ */
function getReport(storeId, campaignId, period) {
  const p = period || {};
  const start = p.start || today();
  const end = p.end || today();
  const where = campaignId ? 'c.id=?' : '1=1';
  const params = campaignId ? [storeId, Number(campaignId)] : [storeId];

  const rows = db().all(
    'SELECT c.id, c.name, c.slug, c.status, c.budget, c.cpc_bid, c.cpm_bid, c.spend, COUNT(DISTINCT i.id) as impressions, COUNT(DISTINCT cl.id) as clicks, COUNT(DISTINCT co.id) as conversions, COALESCE(SUM(co.revenue),0) as revenue FROM ad_campaigns c LEFT JOIN ad_impressions i ON i.campaign_id=c.id AND i.store_id=c.store_id AND i.timestamp BETWEEN ? AND ? LEFT JOIN ad_clicks cl ON cl.campaign_id=c.id AND cl.store_id=c.store_id AND cl.timestamp BETWEEN ? AND ? LEFT JOIN ad_conversions co ON co.campaign_id=c.id AND co.store_id=c.store_id AND co.timestamp BETWEEN ? AND ? WHERE c.store_id=? AND ' + where + ' GROUP BY c.id',
    ...(params.length === 1 ? [start, end, start, end, start, end, ...params] : [start, end, start, end, start, end, ...params])
  );

  const reports = rows.map(r => {
    const impressions = r.impressions || 0;
    const clicks = r.clicks || 0;
    const conversions = r.conversions || 0;
    const spend = r2(r.spend || 0);
    const revenue = r2(r.revenue || 0);
    const ctr = impressions > 0 ? r2((clicks / impressions) * 100) : 0;
    const cpc = clicks > 0 ? r2(spend / clicks) : 0;
    const cpv = impressions > 0 ? r2(spend / impressions) : 0;
    const roi = spend > 0 ? r2((revenue - spend) / spend * 100) : 0;
    // Persist the report row
    db().run('INSERT INTO ad_reports(store_id, campaign_id, period_start, period_end, impressions, clicks, conversions, spend, ctr, cpc, cpv, roi) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      storeId, r.id, start, end, impressions, clicks, conversions, spend, ctr, cpc, cpv, roi);
    return {
      campaign_id: r.id, name: r.name, slug: r.slug, status: r.status,
      budget: r2(r.budget), cpc_bid: r2(r.cpc_bid), cpm_bid: r2(r.cpm_bid),
      period_start: start, period_end: end,
      impressions, clicks, conversions, spend, revenue, ctr, cpc, cpv, roi
    };
  });

  return { period: { start, end }, reports };
}

module.exports = {
  seed,
  init,
  getAdvertisingConfig,
  updateAdvertisingConfig,
  createCampaign,
  listCampaigns,
  getCampaign,
  updateCampaign,
  disableCampaign,
  createPlacement,
  listPlacements,
  getPlacement,
  trackImpression,
  trackClick,
  recordConversion,
  getReport
};
