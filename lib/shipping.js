/* LUXORA Platform - Shipping: live carrier rates, labels and tracking.
   A per-store parcel ledger (package_tracking) plus live carriers, each an adapter of its own
   (lib/carrier-<id>.js, LAW-015): rate a parcel, buy the chosen rate's label, and receive
   signed tracker webhooks. Credentials live sealed on the platform's shipping_providers row
   (configured by a platform admin); with no active carrier, quote/label still say so (501)
   rather than inventing data. This engine names no carrier. */
"use strict";

const db = () => require("./db.js");
const J = (v, d) => { try { return v == null || v === "" ? d : (typeof v === "string" ? JSON.parse(v) : v); } catch (e) { return d || {}; } };
const nowIso = () => new Date().toISOString();
/* the carrier adapters: every lib/carrier-<id>.js, found in the folder, never listed */
let carrierCache = null;
function carriers() {
  if (carrierCache) return carrierCache;
  const fs = require("fs"), path = require("path");
  carrierCache = fs.readdirSync(__dirname).filter(f => /^carrier-[a-z0-9_]+\.js$/.test(f)).sort().map(f => require(path.join(__dirname, f)));
  return carrierCache;
}
const carrierOf = providerId => carriers().find(c => c.row.provider_id === String(providerId || "")) || null;

/* ═══════════════ 1 · TABLES ═══════════════ */
function seed() {
  const run = (sql, ...params) => { try { db().run(sql, ...params); } catch (e) { } };
  
  run(`CREATE TABLE IF NOT EXISTS shipping_providers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id TEXT UNIQUE,
    name TEXT,
    carrier_type TEXT DEFAULT 'api',
    status TEXT DEFAULT 'inactive',
    config TEXT DEFAULT '{}',
    enabled_countries TEXT DEFAULT '[]',
    services TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now')),
    uid TEXT
  )`);
  
  run(`CREATE TABLE IF NOT EXISTS package_tracking (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER REFERENCES orders(id),
    order_num TEXT,
    tracking_number TEXT UNIQUE,
    provider_id TEXT,
    carrier_type TEXT DEFAULT 'api',
    status TEXT DEFAULT 'pending',
    origin_address TEXT DEFAULT '{}',
    destination_address TEXT DEFAULT '{}',
    package_weight REAL,
    package_dimensions TEXT DEFAULT '{}',
    service_type TEXT,
    estimated_delivery TEXT,
    events TEXT DEFAULT '[]',
    current_location TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    uid TEXT
  )`);
  
  /* tracking rows were unscoped — every store read every other store's parcels */
  const D = require("./db.js");
  const trackingCols = D.USE_PG
    ? D.all("SELECT column_name AS name FROM information_schema.columns WHERE table_name='package_tracking'").map(c => c.name)
    : D.all("PRAGMA table_info(package_tracking)").map(c => c.name);
  if (!trackingCols.includes("tenant_id")) run(`ALTER TABLE package_tracking ADD COLUMN tenant_id INTEGER`);
  run(`CREATE INDEX IF NOT EXISTS ix_package_tracking_tenant ON package_tracking(tenant_id, tracking_number)`);

  /* each carrier adapter's provider row: inactive until a platform admin saves an API key */
  for (const c of carriers()) run(`INSERT OR IGNORE INTO shipping_providers(provider_id, name, carrier_type, status, config, enabled_countries, services) VALUES(?,?,?,'inactive','{}',?,?)`,
    c.row.provider_id, c.row.name, c.row.carrier_type, JSON.stringify(c.row.enabled_countries || []), JSON.stringify(c.row.services || []));

  run(`CREATE TABLE IF NOT EXISTS shipping_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER REFERENCES orders(id),
    tracking_id INTEGER REFERENCES package_tracking(id),
    provider_id TEXT,
    service_type TEXT,
    price REAL,
    currency TEXT,
    transit_days INTEGER,
    guaranteed_delivery TEXT,
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now')),
    uid TEXT
  )`);
  const quotesCols = D.USE_PG
    ? D.all("SELECT column_name AS name FROM information_schema.columns WHERE table_name='shipping_quotes'").map(c => c.name)
    : D.all("PRAGMA table_info(shipping_quotes)").map(c => c.name);
  if (!quotesCols.includes("tenant_id")) run(`ALTER TABLE shipping_quotes ADD COLUMN tenant_id INTEGER`);
  if (!quotesCols.includes("shipment_ref")) run(`ALTER TABLE shipping_quotes ADD COLUMN shipment_ref TEXT`);
  if (!quotesCols.includes("rate_ref")) run(`ALTER TABLE shipping_quotes ADD COLUMN rate_ref TEXT`);
  if (!quotesCols.includes("carrier")) run(`ALTER TABLE shipping_quotes ADD COLUMN carrier TEXT`);
  if (!trackingCols.includes("label_url")) run(`ALTER TABLE package_tracking ADD COLUMN label_url TEXT`);
}

/* ═══════════════ 2 · PROVIDER CONFIG ═══════════════ */
/* provider rows hold carrier API credentials — a listing never returns the config itself,
   only whether one is present */
function publicProvider(p) {
  if (!p) return null;
  const cfg = J(p.config, {});
  const { config, ...rest } = p;
  return { ...rest, configured: !!(cfg.apiKey || cfg.token || cfg.key), enabled_countries: J(p.enabled_countries, []), services: J(p.services, []) };
}
function getProviders(tenantId) {
  return db().all('SELECT * FROM shipping_providers WHERE status=? ORDER BY name', 'active').map(publicProvider);
}

function getProvider(providerId) {
  return db().get('SELECT * FROM shipping_providers WHERE provider_id=? AND status=?', providerId, 'active') || null;
}

/* configuring a provider is how it becomes active — so the lookup cannot require it to be
   active already (it did, so no provider could ever be configured). Secret values are
   sealed at rest; a masked or empty value on save keeps the stored one. */
const SECRET_KEYS = ['apiKey', 'webhookSecret', 'token', 'key', 'secret'];
const sec = () => require('./security.js');
function updateProviderConfig(providerId, config) {
  const provider = db().get('SELECT * FROM shipping_providers WHERE provider_id=?', String(providerId || ''));
  if (!provider) return { error: 'Provider not found', code: 404 };
  if (!config || typeof config !== 'object' || Array.isArray(config)) return { error: 'config object required', code: 400 };
  /* the adapter says which of its fields are secret and which it cannot work without */
  const fields = ((carriers().find(c => c.row.provider_id === provider.provider_id) || {}).setup || {}).fields || [];
  const secret = k => SECRET_KEYS.includes(k) || fields.some(f => f.key === k && f.secret);
  const merged = { ...J(provider.config, {}) };
  for (const [k, v] of Object.entries(config)) {
    if (v == null || v === '' || String(v).startsWith('••••')) continue;
    merged[k] = secret(k) ? sec().encryptSecret(String(v), '0|ship:' + provider.provider_id + '|' + k) : v;
  }
  db().run('UPDATE shipping_providers SET config=?, status=? WHERE provider_id=?',
    JSON.stringify(merged), (fields.length ? fields.filter(f => f.required).every(f => merged[f.key]) : merged.apiKey) ? 'active' : 'inactive', provider.provider_id);
  return publicProvider(db().get('SELECT * FROM shipping_providers WHERE provider_id=?', provider.provider_id));
}
/* the platform console's view: every carrier, active or not, with which credentials are
   on file (never their values) */
function listProviders() {
  return db().all('SELECT * FROM shipping_providers ORDER BY name').map(p => {
    const cfg = J(p.config, {});
    const a = carriers().find(c => c.row.provider_id === p.provider_id);
    return { ...publicProvider(p), setup: (a && a.setup) || null, keys: Object.fromEntries(Object.keys(cfg).map(k => [k, !!cfg[k]])) };
  });
}
/* disconnecting forgets the sealed credentials and takes the carrier out of service */
function disconnectProvider(providerId) {
  const provider = db().get('SELECT * FROM shipping_providers WHERE provider_id=?', String(providerId || ''));
  if (!provider) return { error: 'Provider not found', code: 404 };
  db().run("UPDATE shipping_providers SET config='{}', status='inactive' WHERE provider_id=?", provider.provider_id);
  return publicProvider(db().get('SELECT * FROM shipping_providers WHERE provider_id=?', provider.provider_id));
}
function providerSecrets(providerId) {
  const p = getProvider(providerId); if (!p) return null;
  const cfg = J(p.config, {}), out = {};
  for (const [k, v] of Object.entries(cfg)) out[k] = String(v).startsWith('lux.v1.') ? (sec().safeDecrypt(String(v), '0|ship:' + p.provider_id + '|' + k) || '') : v;
  return out;
}

/* ═══════════════ 3 · TRACKING ═══════════════ */
/* every tracking row belongs to one store; reads and writes are scoped by tenant */
function createTracking(tenantId, input) {
  const t = input || {};
  const trackingNumber = String(t.tracking_number || '').trim();
  if (!trackingNumber) return { error: 'tracking_number required', code: 400 };
  if (db().get('SELECT id FROM package_tracking WHERE tracking_number=?', trackingNumber)) return { error: 'tracking number already registered', code: 409 };
  if (t.order_id != null && !db().get('SELECT id FROM orders WHERE id=? AND tenant_id=?', Number(t.order_id), tenantId)) return { error: 'Unknown order', code: 404 };
  db().run(
    'INSERT INTO package_tracking(tenant_id, order_id, order_num, tracking_number, provider_id, origin_address, destination_address, package_weight, package_dimensions) VALUES(?,?,?,?,?,?,?,?,?)',
    tenantId, t.order_id == null ? null : Number(t.order_id), t.order_num == null ? null : String(t.order_num), trackingNumber,
    t.provider_id == null ? null : String(t.provider_id), JSON.stringify(t.origin || {}), JSON.stringify(t.destination || {}),
    t.weight == null ? null : Number(t.weight), JSON.stringify(t.dimensions || {})
  );
  return track(tenantId, trackingNumber);
}

function track(tenantId, trackingNumber) {
  const existing = db().get('SELECT * FROM package_tracking WHERE tracking_number=? AND tenant_id=?', String(trackingNumber || ''), tenantId);
  if (!existing) return { error: 'Tracking number not found', code: 404 };
  const provider = getProvider(existing.provider_id);
  /* status/events advance through carrier webhooks (handleWebhook) or staff updates;
     there is no polling integration with carrier APIs */
  return {
    tracking_number: existing.tracking_number,
    provider: provider ? { id: provider.provider_id, name: provider.name } : null,
    order_id: existing.order_id,
    status: existing.status || 'pending',
    origin: J(existing.origin_address, {}),
    destination: J(existing.destination_address, {}),
    estimated_delivery: existing.estimated_delivery,
    events: J(existing.events, []),
    current_location: J(existing.current_location, {}),
    created_at: existing.created_at
  };
}

const TRACKING_EDITABLE = ['status', 'estimated_delivery', 'service_type', 'package_weight'];
function updateTracking(tenantId, trackingId, updates) {
  const existing = db().get('SELECT * FROM package_tracking WHERE id=? AND tenant_id=?', Number(trackingId), tenantId);
  if (!existing) return { error: 'Tracking not found', code: 404 };
  const cols = [], vals = [];
  for (const [key, value] of Object.entries(updates || {})) {
    if (!TRACKING_EDITABLE.includes(key)) continue;
    cols.push(key + '=?'); vals.push(value == null ? null : String(value));
  }
  db().run('UPDATE package_tracking SET ' + cols.concat('updated_at=?').join(', ') + ' WHERE id=?', ...vals, nowIso(), existing.id);
  return track(tenantId, existing.tracking_number);
}

function listTracking(tenantId, orderId) {
  return db().all('SELECT * FROM package_tracking WHERE tenant_id=? AND order_id=? ORDER BY created_at DESC', tenantId, Number(orderId));
}

/* ═══════════════ 4 · RATE QUOTES + LABELS (through the active carrier) ═══════════════ */
const NOT_INTEGRATED = { error: 'No live carrier is configured — a platform admin adds a carrier API key under Shipping providers', code: 501 };
const connect = () => require('./connect.js');
/* the active carrier: the first adapter whose provider row a platform admin activated */
const liveCarrier = () => carriers().find(c => getProvider(c.row.provider_id)) || null;
/* a carrier call with its sealed credentials, or why it cannot be made */
async function viaCarrier(c, op, input) {
  const cfg = c && providerSecrets(c.row.provider_id);
  if (!cfg || !cfg.apiKey) return { error: NOT_INTEGRATED.error, code: 501 };
  if (connect().offline()) return { error: 'Outbound calls are offline', code: 503 };
  return c[op](connect(), cfg, input);
}
const ADDR_KEYS = ['name', 'company', 'street1', 'street2', 'city', 'state', 'zip', 'country', 'phone', 'email'];
function address(a) {
  const o = {}; for (const k of ADDR_KEYS) if (a && a[k] != null && String(a[k]).trim()) o[k] = String(a[k]).trim().slice(0, 120);
  return o.street1 && o.city && o.zip && o.country ? o : null;
}
/* rate a parcel from the store's origin to the order's (or a given) destination */
async function getQuote(tenantId, input) {
  const t = input || {};
  const carrier = liveCarrier();
  if (!carrier) return NOT_INTEGRATED;
  const from = address(t.from), to = address(t.to);
  /* entered in the store's units (or the ones given), sent in the carrier's */
  let pc; try { pc = require('./parcel-units.js').toCarrier(tenantId, t.parcel, carrier); } catch (e) { return { error: e.message, code: e.status || 400 }; }
  if (!from) return { error: "Set the store's ship-from address (street1, city, zip, country)", code: 400 };
  if (!to) return { error: 'Destination address needs street1, city, zip and country', code: 400 };
  if (t.order_id != null && !db().get('SELECT id FROM orders WHERE id=? AND tenant_id=?', Number(t.order_id), tenantId)) return { error: 'Unknown order', code: 404 };
  const q = await viaCarrier(carrier, 'quote', { from, to, parcel: pc });
  if (q.error) return q;
  for (const x of q.rates) db().run('INSERT INTO shipping_quotes(tenant_id, order_id, provider_id, service_type, price, currency, transit_days, status, shipment_ref, rate_ref, carrier) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    tenantId, t.order_id == null ? null : Number(t.order_id), carrier.row.provider_id, x.service, x.price, x.currency || require("./defaults.js").currency(tenantId), x.days, 'quoted', String(q.shipment_id), x.id, x.carrier);
  return { shipment_id: q.shipment_id, rates: q.rates, messages: q.messages };
}
/* buy the label for a rate THIS store was quoted; registers the parcel for tracking */
async function saveLabel(tenantId, input) {
  const t = input || {};
  const q = db().get("SELECT * FROM shipping_quotes WHERE tenant_id=? AND shipment_ref=? AND rate_ref=?", tenantId, String(t.shipment_id || ''), String(t.rate_id || ''));
  const carrier = q ? carrierOf(q.provider_id) : null;
  if (!q || !carrier) return { error: 'Unknown quote — rate the parcel first and buy one of the returned rates', code: 404 };
  if (q.status === 'purchased') return { error: 'This shipment already has a label', code: 409 };
  const claim = db().run("UPDATE shipping_quotes SET status='purchasing' WHERE id=? AND status='quoted'", q.id);
  if (!claim.changes) return { error: 'This shipment already has a label', code: 409 };
  const r = await viaCarrier(carrier, 'buy', { shipment_ref: q.shipment_ref, rate_ref: q.rate_ref });
  if (r.error) { db().run("UPDATE shipping_quotes SET status='quoted' WHERE id=?", q.id); return r; }
  const tracking = r.tracking;
  const label = r.label;
  if (!tracking || !label) { db().run("UPDATE shipping_quotes SET status='quoted' WHERE id=?", q.id); return { error: 'Carrier returned no label', code: 502 }; }
  db().run("UPDATE shipping_quotes SET status='purchased' WHERE shipment_ref=? AND tenant_id=?", q.shipment_ref, tenantId);
  const order = q.order_id ? db().get('SELECT id, num FROM orders WHERE id=? AND tenant_id=?', q.order_id, tenantId) : null;
  if (!db().get('SELECT id FROM package_tracking WHERE tracking_number=?', tracking))
    db().run("INSERT INTO package_tracking(tenant_id, order_id, order_num, tracking_number, provider_id, carrier_type, status, service_type, label_url) VALUES(?,?,?,?,?,?,?,?,?)",
      tenantId, order ? order.id : null, order ? order.num : null, tracking, carrier.row.provider_id, q.carrier || 'api', 'pre_transit', q.service_type, label);
  return { ok: true, tracking_number: tracking, label_url: label, carrier: q.carrier, service: q.service_type, price: q.price, currency: q.currency, order_id: order ? order.id : null, order_num: order ? order.num : null };
}

/* ═══════════════ 5 · WEBHOOKS ═══════════════ */
/* each carrier signs its webhooks its own way (its adapter's verify). Without a configured
   secret, an unknown carrier or a bad signature, nothing changes. */
function verifyWebhook(providerId, rawBody, headers) {
  const c = carrierOf(providerId), cfg = providerSecrets(String(providerId || ''));
  if (!c || !cfg || !cfg.webhookSecret) return false;
  return c.verify(cfg, rawBody, headers);
}
/* a carrier's tracker event in the engine's shape, or the generic {tracking_number, status} one */
function normalizeEvent(providerId, payload) {
  const c = carrierOf(providerId);
  return c ? c.normalize(payload) : (payload || {});
}
function handleWebhook(providerId, payload) {
  const p = normalizeEvent(providerId, payload);
  const trackingNumber = p.tracking_number || p.trackingNumber;
  const status = String(p.status || p.currentStatus || '').toLowerCase();
  if (!trackingNumber || !status) return { error: 'tracking_number and status required', code: 400 };
  const tracking = db().get('SELECT * FROM package_tracking WHERE tracking_number=? AND provider_id=?', String(trackingNumber), String(providerId || ''));
  if (!tracking) return { error: 'Tracking not found', code: 404 };
  const events = J(tracking.events, []);
  events.push({ status, location: p.location || {}, description: String(p.description || '').slice(0, 300), timestamp: p.timestamp || nowIso() });
  db().run('UPDATE package_tracking SET status=?, events=?, current_location=?, updated_at=? WHERE id=?', status, JSON.stringify(events.slice(-100)), JSON.stringify(p.location || {}), nowIso(), tracking.id);
  return { ok: true, tracking_id: tracking.id, tenant_id: tracking.tenant_id, order_id: tracking.order_id, status };
}

module.exports = {
  seed,
  /* providers */ getProviders, getProvider, updateProviderConfig, listProviders, disconnectProvider,
  /* tracking */ createTracking, track, updateTracking, listTracking,
  /* quotes */ getQuote, saveLabel,
  /* webhooks */ handleWebhook, verifyWebhook
};
