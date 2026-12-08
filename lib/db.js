/* LUXORA Platform - multi-tenant SQLite layer (node:sqlite, zero deps) */
"use strict";

const { DatabaseSync } = require("node:sqlite");
const sec = require("./security.js");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
/* the sample catalogue a store may be seeded with is the backend's own data */
const { products: PRODUCTS, banners: BANNERS, homeCards: HOME_CARDS } = require("./seed/sample-catalogue.json");

const DATA_DIR = path.join(__dirname, "..", "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
/* under the test suite (LX_TEST, set by npm test) every process must name its database: a test
   that forgot booted the default data/luxora.db — the developer's own data — without anyone noticing */
if (process.env.LX_TEST && !process.env.LX_DB) {
  throw new Error("LX_TEST is set but LX_DB is not: a test process must name its own database before loading lib/db.js");
}
const DB_PATH = process.env.LX_DB || path.join(DATA_DIR, "luxora.db");

/* Driver selection at boot: `sqlite` (default) or `postgres` via the synchronous bridge
   (worker + SharedArrayBuffer + Atomics.wait — see lib/pgbridge.js). Choosing postgres means
   the schema+data were already migrated (Platform → Database → apply); SQLite-only DDL/triggers
   are skipped and every run/get/all/exec below speaks Postgres, unchanged for callers.
   H7: resolve from env first, then the stored runtime config (Platform → Runtime → db), so a
   console switch takes effect on the next restart instead of being ignored forever. */
function bootDriver() {
  if (process.env.LX_DB_DRIVER === "postgres" && process.env.LX_PG_URL) return { pg: true, url: process.env.LX_PG_URL };
  /* a fresh install has no database file yet, and a new database has no settings table yet: both
     mean the embedded default. Each is checked for, not discovered by a failing open. */
  if (!require("fs").existsSync(DB_PATH)) return { pg: false, url: "" };
  /* read the stored choice directly — lib/config.js needs this module, so importing it here
     would create a cycle; a one-line raw read avoids that and matches how config stores it. */
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    const hasSettings = raw.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='platform_settings'").get();
    const row = hasSettings ? raw.prepare("SELECT value FROM platform_settings WHERE key='runtime'").get() : null;
    const dbc = (row ? readJson(row.value, {}) : {}).db || {};
    const url = (dbc.params && dbc.params.url) || process.env.LX_PG_URL || "";
    if (dbc.driver === "postgres" && url) return { pg: true, url };
  } finally { raw.close(); }
  return { pg: false, url: "" };
}
const BOOT = bootDriver();
const USE_PG = BOOT.pg;
const PG_URL = BOOT.url;

let db, exec, run, all, get;
if (USE_PG) {
  db = require("./pgbridge.js").open(PG_URL, { timeoutMs: Number(process.env.LX_PG_TIMEOUT || 30000) });
  exec = sql => db.exec(sql);
  run = (sql, ...args) => db.run(sql, ...args);
  all = (sql, ...args) => db.all(sql, ...args);
  get = (sql, ...args) => db.get(sql, ...args);
} else {
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA busy_timeout = 3000;");
  exec = sql => db.exec(sql);
  /* a value stored as SQLite stores it on every supported Node: true/false as 1/0, nothing as NULL.
     Node 22's node:sqlite refuses a boolean or undefined parameter that later versions accept */
  const one = v => v === undefined ? null : v === true ? 1 : v === false ? 0 : v;
  const bind = args => args.length === 1 && args[0] && typeof args[0] === "object" && Object.getPrototypeOf(args[0]) === Object.prototype
    ? [Object.fromEntries(Object.entries(args[0]).map(([k, v]) => [k, one(v)]))] : args.map(one);
  run = (sql, ...args) => db.prepare(sql).run(...bind(args));
  all = (sql, ...args) => db.prepare(sql).all(...bind(args));
  get = (sql, ...args) => db.prepare(sql).get(...bind(args));
}

/* ---------------- schema (SQLite source of truth; PG is created by the migration) ---------------- */
if (!USE_PG) exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, domain TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, price_month REAL NOT NULL DEFAULT 0, currency TEXT,
  max_products INTEGER NOT NULL DEFAULT 100, max_orders_month INTEGER NOT NULL DEFAULT 100,
  features TEXT DEFAULT '{}', position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active', started_at TEXT NOT NULL DEFAULT (datetime('now')),
  renews_at TEXT NOT NULL DEFAULT (datetime('now','+1 month'))
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id), number TEXT NOT NULL UNIQUE,
  period_start TEXT, period_end TEXT, amount REAL NOT NULL, currency TEXT,
  status TEXT NOT NULL DEFAULT 'draft', issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT, note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER, actor_type TEXT NOT NULL DEFAULT 'system',
  actor_id INTEGER, actor_name TEXT, action TEXT NOT NULL,
  entity TEXT, entity_id TEXT, meta TEXT DEFAULT '', ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS platform_admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS platform_sessions (
  ptid TEXT PRIMARY KEY, admin_id INTEGER REFERENCES platform_admins(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL, email TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, email)
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tenant_state (
  sid TEXT NOT NULL, tenant_id INTEGER NOT NULL, zip TEXT NOT NULL DEFAULT '98109',
  gift_balance REAL NOT NULL DEFAULT 0, coupon TEXT DEFAULT '', place TEXT DEFAULT '', currency TEXT DEFAULT '',
  PRIMARY KEY (sid, tenant_id)
);
CREATE TABLE IF NOT EXISTS products (
  tenant_id INTEGER NOT NULL DEFAULT 1, id TEXT NOT NULL,
  title TEXT NOT NULL, brand TEXT NOT NULL, dept TEXT NOT NULL,
  price REAL NOT NULL, list_price REAL, rating REAL, ratings_count INTEGER,
  emoji TEXT, hue INTEGER, priority INTEGER DEFAULT 0, stock INTEGER DEFAULT 0,
  flags TEXT, keywords TEXT, deal_pct INTEGER DEFAULT 0, position INTEGER DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS product_bullets (
  tenant_id INTEGER NOT NULL DEFAULT 1, product_id TEXT NOT NULL, pos INTEGER NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (tenant_id, product_id, pos)
);
CREATE TABLE IF NOT EXISTS cart_items (
  owner TEXT NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, sku_id INTEGER,
  line TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '{}',
  added_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (owner, product_id, line)
);
CREATE TABLE IF NOT EXISTS saved_items (
  owner TEXT NOT NULL, product_id TEXT NOT NULL, added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (owner, product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 1,
  owner TEXT NOT NULL, num TEXT NOT NULL UNIQUE,
  name TEXT, address TEXT, city TEXT, state TEXT, zip TEXT,
  ship_option TEXT, pay_method TEXT,
  sub REAL, ship_fee REAL, gift_used REAL, tax REAL, total REAL,
  eta_days INTEGER DEFAULT 5, status TEXT DEFAULT 'processing',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL, sku_id INTEGER,
  terms TEXT DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 1,
  product_id TEXT NOT NULL, user_id INTEGER, name TEXT NOT NULL,
  rating INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  verified INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS view_history (
  owner TEXT NOT NULL, product_id TEXT NOT NULL, seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (owner, product_id)
);
CREATE TABLE IF NOT EXISTS settings (
  tenant_id INTEGER NOT NULL DEFAULT 1, key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS departments (
  tenant_id INTEGER NOT NULL DEFAULT 1, key TEXT NOT NULL, label TEXT NOT NULL,
  icon TEXT DEFAULT '🏷️', active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS brands (
  tenant_id INTEGER NOT NULL DEFAULT 1, key TEXT NOT NULL, label TEXT NOT NULL,
  icon TEXT, logo TEXT, story TEXT, country TEXT, active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS home_banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL, subtitle TEXT, cta TEXT, hue INTEGER DEFAULT 210, dept TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS home_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL, dept TEXT NOT NULL, tiles TEXT DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tenant_gateways (
  tenant_id INTEGER NOT NULL, provider_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, is_primary INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'sandbox', config TEXT DEFAULT '{}', position INTEGER DEFAULT 0,
  PRIMARY KEY (tenant_id, provider_id)
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'order', order_id INTEGER, invoice_id INTEGER,
  gateway TEXT NOT NULL, method TEXT, amount REAL NOT NULL, currency TEXT,
  fee REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'initiated',
  txn_ref TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS custom_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL DEFAULT 'platform',
  tenant_id INTEGER, kind TEXT NOT NULL, manifest TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS taxonomy (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  parent_id INTEGER, level TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL,
  icon TEXT DEFAULT '', attrs TEXT DEFAULT '{}', active INTEGER DEFAULT 1, position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS attribute_defs (
  tenant_id INTEGER NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, grp TEXT DEFAULT 'General',
  type TEXT DEFAULT 'text', unit TEXT DEFAULT '', options TEXT DEFAULT '[]', validation TEXT DEFAULT '{}',
  industry TEXT DEFAULT '', position INTEGER DEFAULT 0, PRIMARY KEY (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS skus (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  code TEXT NOT NULL, name TEXT DEFAULT '', identity TEXT DEFAULT '{}', variant TEXT DEFAULT '{}',
  price REAL, mrp REAL, stock INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS warehouses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT NOT NULL,
  code TEXT, country TEXT, region TEXT DEFAULT '', active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, sku_id INTEGER NOT NULL,
  warehouse_id INTEGER, qty INTEGER DEFAULT 0, reserved INTEGER DEFAULT 0,
  lot TEXT DEFAULT '', batch TEXT DEFAULT '', expiry TEXT DEFAULT '', serial TEXT DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS relationships (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  from_id TEXT NOT NULL, to_id TEXT NOT NULL, type TEXT NOT NULL
);
/* the projection's natural key: an edge between two products of one store has exactly one
   row. Without this, INSERT OR IGNORE fell back to the rowid and every reconcile pass
   re-inserted the same edge, so the projection accumulated duplicates while the primitive
   stayed single — the two surfaces disagreed by construction. */
CREATE UNIQUE INDEX IF NOT EXISTS ux_relationships_edge ON relationships(tenant_id, from_id, to_id, type);
CREATE TABLE IF NOT EXISTS sellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT NOT NULL,
  role TEXT DEFAULT 'retailer', email TEXT, status TEXT DEFAULT 'active', commission_pct REAL DEFAULT 5
);
CREATE TABLE IF NOT EXISTS rfqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL UNIQUE,
  product_id TEXT, buyer_name TEXT, buyer_email TEXT, qty REAL, target_price REAL, currency TEXT,
  status TEXT DEFAULT 'open', quotes TEXT DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER,
  tracking_ref TEXT UNIQUE, carrier TEXT, warehouse_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', sla_due TEXT, dispatched_at TEXT, delivered_at TEXT,
  meta TEXT DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_shipments_order ON shipments(order_id);
CREATE INDEX IF NOT EXISTS ix_shipments_status ON shipments(status, tenant_id);
CREATE TABLE IF NOT EXISTS shipment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, shipment_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  status TEXT NOT NULL, location TEXT, note TEXT, ref TEXT, actor TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ship_events_ship ON shipment_events(shipment_id);
CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL UNIQUE,
  order_id INTEGER, product_id TEXT, qty INTEGER DEFAULT 1, reason TEXT, status TEXT DEFAULT 'requested',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), note TEXT DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL UNIQUE,
  seller_id INTEGER, order_id INTEGER, gross REAL, commission REAL, net REAL,
  status TEXT DEFAULT 'pending', period TEXT
);
CREATE TABLE IF NOT EXISTS meta_lists (
  name TEXT PRIMARY KEY, label TEXT, items TEXT NOT NULL, seeded_from TEXT
);
/* a country is a place: its code and name. Its currency and locale are settings at its place on
   the kernel, its money symbol and decimals its currency's, its tax the tax engine's (P09) */
CREATE TABLE IF NOT EXISTS countries (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
/* Value's master of every unit of value — an ISO 4217 currency, a colony's credits, carbon
   credits, loyalty points (lib/seed/value.json): its class (Value's class list), whether it can be
   paid out, and its value in the FX base (0 when it has none) */
CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL, decimals INTEGER NOT NULL DEFAULT 2,
  usd REAL NOT NULL DEFAULT 1, position INTEGER DEFAULT 0, active INTEGER DEFAULT 1, class TEXT, settleable INTEGER DEFAULT 1
);
/* Expression's message catalogue: a language's text for each storefront copy key (lib/expression.js) */
CREATE TABLE IF NOT EXISTS messages (
  lang TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (lang, key)
);
CREATE TABLE IF NOT EXISTS tax_modes (
  key TEXT PRIMARY KEY, label TEXT NOT NULL, description TEXT, fields TEXT DEFAULT '[]', position INTEGER DEFAULT 0
);
/* A jurisdiction's tax rates are the TAX ENGINE's own master data, keyed by country — one row
   per country, the single source of truth checkout/invoicing/storefront resolve (lib/tax.js).
   The country master deliberately carries no tax columns: tax is a first-class thing that owns
   tax, so keeping rates here AND on the country would be two sources of truth that drift the
   moment an operator edits one of them. Seeded from the engine's registry (additive; an
   operator's edit is never clobbered) and editable as the tax_rule entity. */
CREATE TABLE IF NOT EXISTS tax_rules (
  country TEXT PRIMARY KEY REFERENCES countries(code),
  mode TEXT NOT NULL DEFAULT 'manual',
  standard REAL NOT NULL DEFAULT 0,
  reduced REAL, digital REAL, zero REAL, note TEXT
);
CREATE TABLE IF NOT EXISTS provider_defs (
  id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, emoji TEXT, description TEXT,
  methods TEXT DEFAULT '[]', fee_pct REAL DEFAULT 0, fee_fixed REAL DEFAULT 0, fields TEXT DEFAULT '[]',
  base_fee REAL DEFAULT 0, eta_min INTEGER, eta_max INTEGER, position INTEGER DEFAULT 0,
  enabled INTEGER DEFAULT 1, currencies TEXT DEFAULT '[]', PRIMARY KEY (id, kind)
);
/* what a store has taken from the price book (lib/price-book.js) and how it is billed */
CREATE TABLE IF NOT EXISTS billing_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL,
  model TEXT NOT NULL, amount REAL DEFAULT 0, currency TEXT DEFAULT '', interval_key TEXT DEFAULT '', units INTEGER DEFAULT 1,
  status TEXT NOT NULL, period_start TEXT, period_end TEXT, invoice_id INTEGER, origin TEXT DEFAULT '', note TEXT DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (datetime('now')), ended_at TEXT
);
/* a jurisdiction's rate changing from a moment: laid over its tax rule from then on (lib/tax.js ruleFor) */
CREATE TABLE IF NOT EXISTS tax_rate_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, country TEXT NOT NULL, field TEXT NOT NULL, value REAL,
  effective_from TEXT NOT NULL, note TEXT DEFAULT '', created_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS provider_availability (
  provider_id TEXT NOT NULL, country_code TEXT NOT NULL REFERENCES countries(code),
  PRIMARY KEY (provider_id, country_code)
);
/* A country's subdivisions (ISO 3166-2) are PLATFORM-LEVEL MASTER DATA, children of the
   country master: no tenant_id, no store binding. They are MATERIALISED, not seeded-once —
   lib/registry.js's reconcileSubdivisions() (run from reconcileDerived on every boot, and from
   the entity engine's propagate() the moment a country is added) inserts each present country's
   subdivisions from the corpus declaration in lib/subdivisions.js, so "add a country and its
   states/provinces appear" holds at write time, not just on first boot. The pass is additive
   and idempotent, so an operator's rename, re-level, re-parent or deactivation survives every
   boot — the master is editable data, not frozen seed. Because country_code REFERENCES
   countries(code), deleting a country requires its subdivisions to be withdrawn FIRST
   (registry.withdrawCountry), which the platform delete path does before the country row goes.
   parent_id allows the tree to grow deeper than one level (state → province → district); the
   top level is NULL. */
CREATE TABLE IF NOT EXISTS subdivisions (
  code TEXT PRIMARY KEY,              /* ISO 3166-2, globally unique: the master key (US-CA, IN-MH) */
  country_code TEXT NOT NULL REFERENCES countries(code),
  name TEXT NOT NULL,                 /* the operator-facing label (California, Maharashtra) */
  level TEXT,                         /* what this level is called: state / province / county / prefecture / emirate / region / territory / district */
  parent_id INTEGER,                  /* a finer division under another division; NULL = directly under the country */
  position INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_subdivisions_country ON subdivisions(country_code, active);
CREATE TABLE IF NOT EXISTS fx_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, currency TEXT NOT NULL, usd REAL NOT NULL,
  source TEXT DEFAULT 'manual', note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT, summary TEXT,
  price_type TEXT DEFAULT 'one_time', price REAL DEFAULT 0, currency TEXT,
  version TEXT DEFAULT '1.0', vendor TEXT DEFAULT 'LUXORA', manifest TEXT DEFAULT '{}',
  status TEXT DEFAULT 'active', position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tenant_modules (
  tenant_id INTEGER NOT NULL, module_id TEXT NOT NULL, status TEXT DEFAULT 'installed',
  config TEXT DEFAULT '{}', installed_at TEXT NOT NULL DEFAULT (datetime('now')), installed_by TEXT DEFAULT '',
  PRIMARY KEY (tenant_id, module_id)
);
CREATE TABLE IF NOT EXISTS wallets (
  tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, balance REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (tenant_id, owner)
);
CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER,
  type TEXT NOT NULL, from_entity TEXT NOT NULL, from_uid TEXT NOT NULL,
  to_entity TEXT NOT NULL, to_uid TEXT NOT NULL, meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS context_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grp TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, type TEXT DEFAULT 'context',
  fields TEXT DEFAULT '[]', position INTEGER DEFAULT 0, UNIQUE(grp, key)
);
CREATE TABLE IF NOT EXISTS entity_defs (
  key TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'tenant', tenant_id INTEGER NOT NULL DEFAULT 0,
  def TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (key, scope, tenant_id)
);
CREATE TABLE IF NOT EXISTS entity_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, entity TEXT NOT NULL,
  data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* the values of fields an operator added to an existing type from Data Studio (an extension,
   lib/entity.js): one row per record, keyed by the record's own key — adding a field is data,
   never a schema change */
/* the knowledge base (lib/rag.js): collections any app keeps, their entries, every version of an
   entry, revisions waiting for review, and feedback on entries and answers */
CREATE TABLE IF NOT EXISTS kb_collections (
  tenant_id INTEGER NOT NULL, key TEXT NOT NULL, label TEXT, mode TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS kb_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, collection TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', lang TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL, source TEXT NOT NULL, confidence REAL, rating_sum REAL NOT NULL DEFAULT 0, rating_n INTEGER NOT NULL DEFAULT 0,
  confirmations INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, author TEXT, approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_entries_coll ON kb_entries(tenant_id, collection, status);
CREATE TABLE IF NOT EXISTS kb_versions (
  entry_id INTEGER NOT NULL, version INTEGER NOT NULL, title TEXT, body TEXT, tags TEXT, status TEXT,
  changed_by TEXT, reason TEXT, at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (entry_id, version)
);
CREATE TABLE IF NOT EXISTS kb_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, entry_id INTEGER NOT NULL,
  title TEXT, body TEXT, tags TEXT, source TEXT NOT NULL, confidence REAL, confirmations INTEGER NOT NULL DEFAULT 0,
  reason TEXT, author TEXT, state TEXT NOT NULL DEFAULT 'open', decided_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS kb_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, entry_id INTEGER, answer_ref TEXT,
  rating INTEGER NOT NULL, correction TEXT, by_whom TEXT, at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* MCP access keys (lib/mcp.js): issued by a store owner, each acting as one store role; only the
   key's hash is kept */
CREATE TABLE IF NOT EXISTS mcp_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT, key_hash TEXT NOT NULL UNIQUE, role_key TEXT NOT NULL,
  created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_used TEXT, revoked INTEGER NOT NULL DEFAULT 0
);
/* the assistant's conversations (lib/assistant.js): each answer is kept so it can be rated and corrected */
CREATE TABLE IF NOT EXISTS assistant_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, conversation TEXT NOT NULL, app TEXT NOT NULL,
  question TEXT, answer TEXT, sources TEXT, tools TEXT, model TEXT, mode TEXT, owner TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS entity_ext (
  tenant_id INTEGER NOT NULL DEFAULT 0, entity TEXT NOT NULL, record_id TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, entity, record_id)
);
/* ---------- the meta-model's platform-wide taxonomy: per-entity types and attributes,
   plus each tenant's per-entity and per-field overrides. Columns match the
   /api/platform/entity-* and /api/platform/tenant-* handlers exactly. */
CREATE TABLE IF NOT EXISTS entity_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, type_key TEXT NOT NULL,
  label TEXT NOT NULL, icon TEXT DEFAULT '📝', fields TEXT NOT NULL DEFAULT '[]',
  config TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entity, type_key)
);
CREATE INDEX IF NOT EXISTS ix_etype_entity ON entity_types(entity);
CREATE TABLE IF NOT EXISTS entity_attributes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, attribute_key TEXT NOT NULL,
  entity TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entity, attribute_key)
);
CREATE INDEX IF NOT EXISTS ix_eattr_entity ON entity_attributes(entity, position);
CREATE TABLE IF NOT EXISTS tenant_entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, entity TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, requirement TEXT NOT NULL DEFAULT 'optional',
  custom_name TEXT, config TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, entity)
);
CREATE INDEX IF NOT EXISTS ix_tent_tenant ON tenant_entities(tenant_id, enabled);
CREATE TABLE IF NOT EXISTS entity_field_config (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, entity TEXT NOT NULL,
  field_key TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, entity, field_key)
);
/* ---------- advanced product-model entities (universal commerce blueprint) ---------- */
CREATE TABLE IF NOT EXISTS serialized_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, warehouse_id INTEGER,
  serial TEXT NOT NULL, imei TEXT, rfid TEXT, asset_tag TEXT,
  batch TEXT DEFAULT '', lot TEXT DEFAULT '', expiry TEXT,
  status TEXT NOT NULL DEFAULT 'in_stock', condition TEXT DEFAULT 'new',
  customer_id INTEGER, order_id INTEGER,
  purchase_date TEXT, warranty_end TEXT, meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS variant_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, name TEXT NOT NULL, axis TEXT DEFAULT 'General',
  attr_key TEXT DEFAULT '', position INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS compliance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'product', ref_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'certificate', code TEXT DEFAULT '', issuer TEXT DEFAULT '',
  jurisdiction TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'valid',
  valid_from TEXT, valid_to TEXT, doc_media TEXT DEFAULT '', notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ============================================================
   COMPLIANCE & PRIVACY — regulations, controls, consent, rights
   Every named regulation the corpus declares is a first-class row set: the control
   catalog (tenant_id NULL = the platform's shared definition), per-tenant control
   verdicts, evidence, the consent ledger, the data-subject-rights workflow and the
   erasure log. Verdicts are COMPUTED by lib/compliance.js, never stored as truth. */
CREATE TABLE IF NOT EXISTS compliance_controls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER,                        /* NULL = platform control template */
  regulation TEXT NOT NULL,                 /* gdpr · pci-dss · … (registry key) */
  control_id TEXT NOT NULL,                 /* the regulation's own control number */
  name TEXT NOT NULL,
  evidence TEXT DEFAULT '',                 /* what proves it (engine + artifact) */
  status TEXT NOT NULL DEFAULT 'pending_evidence',
  updated_at TEXT,
  UNIQUE(tenant_id, regulation, control_id)
);
CREATE INDEX IF NOT EXISTS ix_compliance_controls_reg ON compliance_controls(regulation, control_id);
CREATE TABLE IF NOT EXISTS compliance_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  control_id INTEGER NOT NULL,
  tenant_id INTEGER,
  note TEXT NOT NULL,
  provided_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  subject TEXT NOT NULL,                    /* the data subject's identifier (email) */
  purpose TEXT NOT NULL,                    /* registry key: privacyPurposes */
  status TEXT NOT NULL DEFAULT 'granted',   /* granted · withdrawn · denied */
  lawful_basis TEXT DEFAULT 'consent',
  source TEXT DEFAULT 'console',            /* console · checkout · signup · api */
  ip TEXT DEFAULT '',
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  withdrawn_at TEXT,
  updated_at TEXT,
  UNIQUE(tenant_id, subject, purpose)
);
CREATE INDEX IF NOT EXISTS ix_consents_subject ON consents(tenant_id, subject, status);
CREATE TABLE IF NOT EXISTS privacy_requests (
  id TEXT PRIMARY KEY,                      /* DSR-XXXX */
  tenant_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  kind TEXT NOT NULL,                       /* access · erasure · portability · rectification · objection */
  status TEXT NOT NULL DEFAULT 'received',
  due_at TEXT,
  fulfilled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS privacy_request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT NOT NULL,
  actor TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS erasure_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  removed TEXT NOT NULL DEFAULT '[]',       /* JSON: {table: rows} */
  executed_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* the universal tenancy hierarchy: Platform → Tenant → Organization → Business Unit →
   Brand → Store → Channel. Every node is one row; the materialized path (mirrors GOIP's
   "earth.in.bihar.patna") makes a subtree a LIKE away, and the tree is also the CONFIG
   CASCADE — a setting resolved at a Store inherits Store → Brand → BU → Org → Tenant, so
   deepest wins. tenancy_config holds the per-node overrides (deep-merged on resolve). */
CREATE TABLE IF NOT EXISTS tenancy_nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                       /* organization · business_unit · brand · store · channel · … */
  parent_id INTEGER,                        /* NULL = the tenant root, which is created once and immortal */
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,                       /* root.child.grandchild — UNIQUE within a tenant */
  status TEXT NOT NULL DEFAULT 'active',    /* active · suspended (a suspended node blocks creates beneath it) */
  profile TEXT DEFAULT '{}',                /* free-form JSON: addresses, contacts, legal entity facts */
  config TEXT DEFAULT '{}',                 /* inline config; tenancy_config rows are the typed overrides */
  uid TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, path)
);
CREATE INDEX IF NOT EXISTS ix_tenancy_parent ON tenancy_nodes(tenant_id, parent_id);
CREATE INDEX IF NOT EXISTS ix_tenancy_kind ON tenancy_nodes(tenant_id, kind);
CREATE TABLE IF NOT EXISTS tenancy_config (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  node_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, node_id, key)
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL, party_role TEXT DEFAULT 'manufacturer', tax_id TEXT DEFAULT '',
  country TEXT, region TEXT DEFAULT '', address TEXT DEFAULT '',
  email TEXT DEFAULT '', phone TEXT DEFAULT '', lead_time_days INTEGER DEFAULT 7,
  moq INTEGER DEFAULT 1, currency TEXT, payment_terms TEXT DEFAULT 'net30',
  on_time_pct REAL DEFAULT 0, status TEXT DEFAULT 'active',
  certifications TEXT DEFAULT '[]', price_list TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS localizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  entity TEXT NOT NULL DEFAULT 'product', ref_id TEXT NOT NULL, locale TEXT NOT NULL,
  name TEXT DEFAULT '', description TEXT DEFAULT '', bullets TEXT DEFAULT '[]',
  attrs TEXT DEFAULT '{}', active INTEGER DEFAULT 1,
  UNIQUE (tenant_id, entity, ref_id, locale)
);
CREATE TABLE IF NOT EXISTS product_suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, supplier_id INTEGER NOT NULL, supplier_sku TEXT DEFAULT '',
  price REAL, lead_days INTEGER DEFAULT 7, moq INTEGER DEFAULT 1,
  is_primary INTEGER DEFAULT 0, status TEXT DEFAULT 'active',
  UNIQUE (tenant_id, product_id, supplier_id)
);
CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL,
  buyer_name TEXT NOT NULL, buyer_email TEXT NOT NULL, buyer_org TEXT DEFAULT '',
  supplier_id INTEGER, product_ids TEXT DEFAULT '[]', currency TEXT,
  pricing TEXT DEFAULT '{}', min_qty INTEGER DEFAULT 1, incoterms TEXT DEFAULT 'EXW',
  payment_terms TEXT DEFAULT 'net30', valid_from TEXT, valid_to TEXT,
  status TEXT NOT NULL DEFAULT 'draft', notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, ref)
);
CREATE TABLE IF NOT EXISTS tenders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL,
  title TEXT NOT NULL, buyer_org TEXT DEFAULT '', buyer_email TEXT DEFAULT '', description TEXT DEFAULT '',
  currency TEXT, budget REAL DEFAULT 0, open_at TEXT, close_at TEXT,
  status TEXT NOT NULL DEFAULT 'open', awarded_seller_id INTEGER, awarded_contract_id INTEGER,
  items TEXT DEFAULT '[]', bids TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_serial_tenant ON serialized_items(tenant_id, serial);
CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  capability TEXT NOT NULL, provider TEXT NOT NULL, model TEXT DEFAULT '',
  units INTEGER NOT NULL DEFAULT 1, cost REAL NOT NULL DEFAULT 0, currency TEXT,
  tier TEXT DEFAULT 'free', status TEXT DEFAULT 'ok', actor TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ai_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  capability TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
  params TEXT DEFAULT '{}', result TEXT, cost REAL DEFAULT 0,
  actor TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
/* ---------- subscription / usage billing (line items, metering, credits, dunning) ---------- */
CREATE TABLE IF NOT EXISTS invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'plan', description TEXT NOT NULL, qty REAL DEFAULT 1,
  unit_amount REAL DEFAULT 0, amount REAL DEFAULT 0, tax REAL DEFAULT 0, tax_class TEXT DEFAULT 'standard',
  ref TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS usage_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, kind TEXT NOT NULL,
  ref TEXT DEFAULT '', description TEXT NOT NULL DEFAULT '', qty REAL DEFAULT 1, unit_amount REAL DEFAULT 0,
  amount REAL DEFAULT 0, currency TEXT, period TEXT NOT NULL DEFAULT '', billed INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- Payments & Financial services (disputes · multi-gateway retries · payout runs · reconciliation) ---------- */
CREATE TABLE IF NOT EXISTS payment_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, payment_id INTEGER NOT NULL,
  gateway TEXT, attempt INTEGER DEFAULT 1, status TEXT NOT NULL DEFAULT 'pending',
  txn_ref TEXT, error TEXT, at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_pay_attempts ON payment_attempts(payment_id);
CREATE TABLE IF NOT EXISTS disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, payment_id INTEGER, order_id INTEGER,
  ref TEXT NOT NULL UNIQUE, reason TEXT, amount REAL, currency TEXT,
  state TEXT NOT NULL DEFAULT 'opened', resolution TEXT, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_disputes_state ON disputes(state, tenant_id);
CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  seller_id INTEGER, kind TEXT NOT NULL DEFAULT 'seller', ref TEXT, period TEXT,
  gross REAL NOT NULL DEFAULT 0, fee REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0,
  currency TEXT, status TEXT NOT NULL DEFAULT 'open',
  disbursed_at TEXT, note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payout_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, payout_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  ref TEXT NOT NULL, kind TEXT, description TEXT, amount REAL, currency TEXT, settled INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recon_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, period TEXT, gateway TEXT,
  source TEXT, lines INTEGER DEFAULT 0, matched INTEGER DEFAULT 0, unmatched INTEGER DEFAULT 0,
  total REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS recon_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  ref TEXT, source TEXT, amount REAL, status TEXT NOT NULL DEFAULT 'matched', note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- Marketplace & Seller ecosystem (ads · bidding · attribution · take-rate) ---------- */
CREATE TABLE IF NOT EXISTS ads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, seller_id INTEGER,
  name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', bid_model TEXT NOT NULL DEFAULT 'cpc',
  bid_amount REAL NOT NULL DEFAULT 0, budget REAL DEFAULT 0, spent REAL DEFAULT 0,
  target TEXT DEFAULT '{}', start_at TEXT, end_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ads ON ads(tenant_id, status, bid_model);
CREATE TABLE IF NOT EXISTS ad_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ad_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'impression', ref TEXT, cost REAL DEFAULT 0,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ad_events ON ad_events(ad_id, kind);
CREATE TABLE IF NOT EXISTS attribution (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  order_id INTEGER, ad_id INTEGER, seller_id INTEGER, model TEXT DEFAULT 'last_click',
  revenue REAL DEFAULT 0, commission REAL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS seller_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, seller_id INTEGER,
  period TEXT, orders INTEGER DEFAULT 0, revenue REAL DEFAULT 0, take_rate REAL DEFAULT 0,
  commission REAL DEFAULT 0, ads_spend REAL DEFAULT 0, ad_roi REAL DEFAULT 0,
  note TEXT DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- Customer Trust & Commerce Content (rich reviews · Q&A · votes · moderation) ---------- */
CREATE TABLE IF NOT EXISTS review_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, review_id INTEGER NOT NULL,
  author TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'seller', body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_review_replies ON review_replies(review_id);
CREATE TABLE IF NOT EXISTS ugc_votes (
  entity TEXT NOT NULL, entity_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, dir TEXT NOT NULL DEFAULT 'up', at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (entity, entity_id, owner)
);
CREATE TABLE IF NOT EXISTS qna_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  owner TEXT, name TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'approved',
  votes_helpful INTEGER DEFAULT 0, votes_total INTEGER DEFAULT 0, answered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_qna_q ON qna_questions(tenant_id, product_id, state);
CREATE TABLE IF NOT EXISTS qna_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, question_id INTEGER NOT NULL,
  owner TEXT, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer', body TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'approved', votes_helpful INTEGER DEFAULT 0, votes_total INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_qna_a ON qna_answers(question_id, state);
/* ---------- Customer Service helpdesk (tickets · notes · SLA · CSAT) ---------- */
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL, reason TEXT NOT NULL DEFAULT 'other', priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'new', assignee TEXT, owner TEXT, owner_name TEXT NOT NULL, owner_email TEXT,
  order_ref TEXT DEFAULT '', product_id TEXT DEFAULT '', body TEXT NOT NULL, channel TEXT DEFAULT 'email',
  sla_response TEXT, sla_resolution TEXT, first_response_at TEXT, resolved_at TEXT,
  csat INTEGER, csat_comment TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_tickets ON tickets(tenant_id, status, priority);
CREATE TABLE IF NOT EXISTS agent_availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, agent_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offline', updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, agent_id)
);
CREATE TABLE IF NOT EXISTS ticket_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ticket_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent', author TEXT NOT NULL, body TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ticket_notes ON ticket_notes(ticket_id);
/* ---------- Retention: address book · Subscribe & Save · membership ---------- */
CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Home', name TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL,
  state TEXT DEFAULT '', zip TEXT DEFAULT '', country TEXT DEFAULT '', phone TEXT DEFAULT '',
  is_default INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_addresses ON addresses(tenant_id, owner);
CREATE TABLE IF NOT EXISTS recurring_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, qty INTEGER DEFAULT 1, frequency_days INTEGER NOT NULL DEFAULT 30,
  discount_pct REAL DEFAULT 0, next_ship_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  cycles_completed INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_rec_sched ON recurring_schedules(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS recurring_cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, schedule_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  order_ref TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'scheduled', at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_rec_cycles ON recurring_cycles(schedule_id, at, status);
CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL,
  tier TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT NOT NULL DEFAULT (datetime('now')), renews_at TEXT, cancelled_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_memberships ON memberships(tenant_id, owner, status);
/* ---------- Risk: order fraud screening (events + blocklist) ---------- */
CREATE TABLE IF NOT EXISTS risk_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT DEFAULT '', ip TEXT DEFAULT '', card_fp TEXT DEFAULT '', addr_fp TEXT DEFAULT '',
  amount REAL DEFAULT 0, score INTEGER DEFAULT 0, action TEXT NOT NULL DEFAULT 'approve',
  signals TEXT DEFAULT '{}', ref TEXT DEFAULT '',
  resolved INTEGER DEFAULT 0, resolution TEXT DEFAULT '', note TEXT DEFAULT '', resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_risk_events ON risk_events(tenant_id, action, resolved, created_at);
CREATE INDEX IF NOT EXISTS ix_risk_velocity ON risk_events(tenant_id, owner, created_at);
CREATE TABLE IF NOT EXISTS risk_blocklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  kind TEXT NOT NULL, value TEXT NOT NULL, note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, kind, value)
);
/* ---------- Experimentation (A/B) ---------- */
CREATE TABLE IF NOT EXISTS experiments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  key TEXT NOT NULL, name TEXT NOT NULL, variants TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft', metric TEXT DEFAULT 'conversion',
  started_at TEXT, ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, key)
);
CREATE TABLE IF NOT EXISTS exp_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, experiment_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  subject TEXT NOT NULL, variant TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (experiment_id, subject)
);
CREATE INDEX IF NOT EXISTS ix_exp_assign ON exp_assignments(experiment_id, variant);
CREATE TABLE IF NOT EXISTS exp_conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, experiment_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL,
  variant TEXT NOT NULL, subject TEXT NOT NULL, value REAL DEFAULT 1,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_exp_conv ON exp_conversions(experiment_id, variant);
/* ---------- Supply-chain planning (forecast · reorder · suggested POs) ---------- */
CREATE TABLE IF NOT EXISTS replenishments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  sku_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  on_hand INTEGER DEFAULT 0, reserved INTEGER DEFAULT 0, available INTEGER DEFAULT 0,
  avg_daily REAL DEFAULT 0, forecast_30d INTEGER DEFAULT 0, trend REAL DEFAULT 0,
  lead_days INTEGER DEFAULT 7, safety_stock INTEGER DEFAULT 0, reorder_point INTEGER DEFAULT 0,
  reorder_qty INTEGER DEFAULT 0, min_qty INTEGER DEFAULT 1, max_qty INTEGER DEFAULT 0,
  supplier_id INTEGER, supplier_name TEXT DEFAULT '', unit_cost REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'suggested', priority TEXT DEFAULT 'normal',
  po_ref TEXT DEFAULT '', po_status TEXT DEFAULT '',
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT, closed_at TEXT,
  UNIQUE (tenant_id, sku_id)
);
CREATE INDEX IF NOT EXISTS ix_replen ON replenishments(tenant_id, status, priority);
CREATE INDEX IF NOT EXISTS ix_replen_sku ON replenishments(tenant_id, sku_id);
CREATE TABLE IF NOT EXISTS credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, number TEXT NOT NULL UNIQUE,
  invoice_id INTEGER, amount REAL NOT NULL, currency TEXT, reason TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'issued', to_wallet INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS billing_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, invoice_id INTEGER,
  kind TEXT NOT NULL, detail TEXT DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_invoice_lines ON invoice_lines(invoice_id);
CREATE INDEX IF NOT EXISTS ix_usage_open ON usage_records(tenant_id, billed);
/* ---------- platform hardening: webhooks, entity metadata, idempotency ---------- */
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, url TEXT NOT NULL,
  secret TEXT DEFAULT '', events TEXT DEFAULT '["*"]', active INTEGER DEFAULT 1,
  description TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, webhook_id INTEGER,
  event TEXT NOT NULL, subject_uid TEXT, payload TEXT DEFAULT '{}', status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER DEFAULT 0, response TEXT DEFAULT '', next_retry_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS entity_meta (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  entity TEXT NOT NULL, ref_uid TEXT NOT NULL, tags TEXT DEFAULT '[]', meta TEXT DEFAULT '{}', notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT,
  UNIQUE (tenant_id, entity, ref_uid)
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY, tenant_id INTEGER, method TEXT, path TEXT, request_hash TEXT,
  status INTEGER, response TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_deliveries ON webhook_deliveries(tenant_id, status);
CREATE INDEX IF NOT EXISTS ix_entity_meta ON entity_meta(tenant_id, entity, ref_uid);
/* ---------- enterprise layer: cutover, identity, regions, observability, domain ---------- */
CREATE TABLE IF NOT EXISTS stock_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  from_warehouse INTEGER, to_warehouse INTEGER, sku_id INTEGER, qty INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft', reference TEXT DEFAULT '', note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS remittance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  period TEXT NOT NULL, jurisdiction TEXT NOT NULL, tax_type TEXT DEFAULT 'vat',
  taxable REAL DEFAULT 0, tax_collected REAL DEFAULT 0, currency TEXT,
  status TEXT NOT NULL DEFAULT 'pending', filed_at TEXT, reference TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS inbound_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, provider TEXT, event TEXT,
  payload TEXT DEFAULT '{}', signature_ok INTEGER DEFAULT 0, processed INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sso_connections (
  tenant_id INTEGER PRIMARY KEY, provider TEXT DEFAULT 'okta', entity_id TEXT DEFAULT '',
  sso_url TEXT DEFAULT '', cert TEXT DEFAULT '', enabled INTEGER DEFAULT 0, domains TEXT DEFAULT '[]',
  mode TEXT DEFAULT 'saml', issuer TEXT DEFAULT '', client_id TEXT DEFAULT '', client_secret TEXT DEFAULT '',
  redirect_uri TEXT DEFAULT '', scope TEXT DEFAULT 'openid email profile', auto_provision INTEGER DEFAULT 0,
  default_role TEXT DEFAULT 'manager', updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sso_states (
  state TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, nonce TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS scim_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, token_hash TEXT NOT NULL,
  label TEXT DEFAULT '', prefix TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- central Offers / Coupons / Wallet engine ---------- */
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  scope_level TEXT NOT NULL DEFAULT 'tenant', channel TEXT NOT NULL DEFAULT 'commerce',
  name TEXT NOT NULL, code TEXT DEFAULT '', type TEXT NOT NULL, direction TEXT NOT NULL DEFAULT 'discount',
  value REAL DEFAULT 0, currency TEXT,
  scope_type TEXT NOT NULL DEFAULT 'store', scope_value TEXT DEFAULT '{}',
  funder TEXT NOT NULL DEFAULT 'self', funder_ref TEXT DEFAULT '', brand_ref TEXT DEFAULT '',
  min_amount REAL DEFAULT 0, min_qty INTEGER DEFAULT 0, max_discount REAL DEFAULT 0,
  usage_limit INTEGER DEFAULT 0, per_owner_limit INTEGER DEFAULT 0, used INTEGER DEFAULT 0,
  stack_group TEXT DEFAULT '', stack_policy TEXT DEFAULT 'stack_with_others', priority INTEGER DEFAULT 0,
  starts TEXT, ends TEXT, status TEXT DEFAULT 'active', rules TEXT DEFAULT '{}', summary TEXT DEFAULT '',
  source TEXT DEFAULT 'offer', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  code TEXT NOT NULL, offer_id INTEGER, funder TEXT DEFAULT 'self', funder_ref TEXT DEFAULT '', brand_ref TEXT DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'single_use', value REAL DEFAULT 0, currency TEXT,
  max_uses INTEGER DEFAULT 1, per_owner_limit INTEGER DEFAULT 1, used INTEGER DEFAULT 0,
  issued_to TEXT DEFAULT '', batch TEXT DEFAULT '', starts TEXT, ends TEXT, status TEXT DEFAULT 'active', note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (tenant_id, code)
);
CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  coupon_id INTEGER, offer_id INTEGER, code TEXT, order_id INTEGER, invoice_id INTEGER,
  owner TEXT, channel TEXT DEFAULT 'commerce', amount REAL DEFAULT 0, qty INTEGER DEFAULT 1,
  funder TEXT DEFAULT 'self', funder_ref TEXT DEFAULT '', brand_ref TEXT DEFAULT '',
  meta TEXT DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* a voucher is an instrument of value issued by someone other than the shop; it travels as a
   code, so it is its own record beside the coupon domain's code */
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  code TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'bank_voucher', issued_by TEXT DEFAULT '', offer_id INTEGER,
  value REAL DEFAULT 0, currency TEXT, issued_to TEXT DEFAULT '', batch TEXT DEFAULT '',
  starts TEXT, ends TEXT, status TEXT DEFAULT 'active', note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (tenant_id, code)
);
CREATE TABLE IF NOT EXISTS wallet_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  owner TEXT NOT NULL, currency TEXT, kind TEXT NOT NULL,
  amount REAL NOT NULL, balance_after REAL DEFAULT 0, ref TEXT DEFAULT '', note TEXT DEFAULT '',
  channel TEXT DEFAULT 'commerce', actor TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- the Universal Wallet's ledger (lib/wallet.js): definitions, wallets and holders are
   kernel nodes; these are the index of its journals (each an event in the kernel's log) — accounts,
   immutable balanced journals in exact minor units — and its holds ---------- */
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, wallet_id TEXT, system_key TEXT, unit TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(wallet_id), UNIQUE(tenant_id, system_key, unit)
);
CREATE TABLE IF NOT EXISTS ledger_journals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, op TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', idem_key TEXT,
  request_hash TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', reverses INTEGER, event_seq INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(tenant_id, idem_key), UNIQUE(reverses)
);
CREATE TABLE IF NOT EXISTS ledger_postings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, journal_id INTEGER NOT NULL, account_id INTEGER NOT NULL, unit TEXT NOT NULL, amount INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ledger_postings_account ON ledger_postings(account_id);
CREATE INDEX IF NOT EXISTS ix_ledger_postings_journal ON ledger_postings(journal_id);
CREATE TABLE IF NOT EXISTS wallet_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, wallet_id TEXT NOT NULL, amount INTEGER NOT NULL, captured INTEGER NOT NULL DEFAULT 0,
  purpose TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', idem_key TEXT, expires_at TEXT, status TEXT NOT NULL, decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(wallet_id, idem_key)
);
CREATE INDEX IF NOT EXISTS ix_wallet_holds ON wallet_holds(wallet_id, status);
/* ---------- GOIP Ω∞ — the four stores no existing table owns (attribution · funding · settlement ·
   entitlement). Everything else GOIP needs already lives in offers/coupons/coupon_redemptions/
   wallets/wallet_entries/links/usage_records/meta_lists/audit_log — see lib/goip.js. ---------- */
CREATE TABLE IF NOT EXISTS goip_touchpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  subject_uid TEXT DEFAULT '', offer_id INTEGER, code TEXT DEFAULT '', kind TEXT NOT NULL DEFAULT 'view',
  party TEXT DEFAULT '', party_type TEXT DEFAULT 'customer', channel TEXT DEFAULT 'commerce', distribution TEXT DEFAULT 'in_app',
  device TEXT DEFAULT '', owner TEXT DEFAULT '', session TEXT DEFAULT '', order_id INTEGER,
  value REAL DEFAULT 0, unit TEXT, context TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS goip_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  domain TEXT NOT NULL DEFAULT 'incentive', funder TEXT NOT NULL DEFAULT 'self', funder_ref TEXT DEFAULT '',
  unit TEXT NOT NULL, allocated REAL DEFAULT 0, reserved REAL DEFAULT 0, consumed REAL DEFAULT 0,
  period TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', policy TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS goip_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  period TEXT NOT NULL DEFAULT '', party TEXT NOT NULL DEFAULT '', party_type TEXT NOT NULL DEFAULT 'merchant',
  unit TEXT NOT NULL, gross REAL DEFAULT 0, fees REAL DEFAULT 0, net REAL DEFAULT 0,
  redemptions REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'accrued', reference TEXT DEFAULT '',
  paid_at TEXT, meta TEXT DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS goip_entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL DEFAULT 0,
  owner TEXT NOT NULL DEFAULT '', benefit TEXT NOT NULL DEFAULT '', unit TEXT DEFAULT '', qty REAL DEFAULT 0,
  tier TEXT DEFAULT '', scope TEXT DEFAULT '{}', starts TEXT, ends TEXT, status TEXT NOT NULL DEFAULT 'active',
  source_offer INTEGER, source_redemption INTEGER, meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- entity usage · capability catalog · policy/identity config stores ----------
   Read/written directly by the platform consoles and the dynamic-policy / identity layers.
   Mirrored in schema.sql for the Postgres migration path — keep both in sync. ---------- */
CREATE TABLE IF NOT EXISTS entity_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  entity TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, entity, action)
);
CREATE TABLE IF NOT EXISTS capabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  key TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'feature', name TEXT NOT NULL,
  description TEXT DEFAULT '', version TEXT DEFAULT '1.0.0', schema TEXT DEFAULT '{}',
  config TEXT DEFAULT '{}', dependencies TEXT DEFAULT '[]', status TEXT DEFAULT 'active',
  enabled INTEGER DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS config_store (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'platform', tenant_id INTEGER, version INTEGER DEFAULT 1,
  value TEXT DEFAULT '{}', active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT,
  UNIQUE (key, scope, tenant_id)
);
/* ---------- UCII (universal composition): the workflow registry, the knowledge graph and
   usage metering. Columns are exactly what the /api/ucii handlers bind. */
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, domain TEXT NOT NULL,
  name TEXT, description TEXT DEFAULT '', trigger TEXT NOT NULL,
  steps TEXT NOT NULL DEFAULT '[]', config TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_workflow_domain ON workflows(domain, status);
CREATE TABLE IF NOT EXISTS knowledge_graph (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source_type TEXT NOT NULL, source_id INTEGER NOT NULL,
  relationship TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0, metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_kg_source ON knowledge_graph(source_type, source_id);
CREATE INDEX IF NOT EXISTS ix_kg_target ON knowledge_graph(target_type, target_id);
CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, entity TEXT NOT NULL,
  entity_id INTEGER, event_type TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'count', metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_usage_tenant ON usage_events(tenant_id, entity, created_at);
/* ---------- the composition ledger: what the platform composed, when, from what ----------
   Append-only by design — recomposition writes a new row, never a delete, so the
   platform's evolution is itself traceable (Article 7 — Evolution Governance). Columns are
   exactly what lib/compose.js binds. */
CREATE TABLE IF NOT EXISTS composition_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,           /* the composed model key (cp_<capability>) — one row per capability */
  capability TEXT NOT NULL,          /* the human label of what was composed */
  source TEXT,                       /* provenance: doc:line / catalog / registry */
  artifacts TEXT NOT NULL DEFAULT '{}',  /* the full manifest (data model, API, workflow, UI, dashboard, security) */
  composed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_composition_key ON composition_ledger(key, composed_at);
/* ---------- UCII domain + policy registries: the vocabulary the console composes
   workflows against. Columns are exactly what the /api/ucii handlers bind. */
CREATE TABLE IF NOT EXISTS domains (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  description TEXT DEFAULT '', parent TEXT DEFAULT '',
  schema TEXT NOT NULL DEFAULT '{}', policies TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_domain_parent ON domains(parent, status);
CREATE TABLE IF NOT EXISTS policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, domain TEXT,
  name TEXT NOT NULL, description TEXT DEFAULT '', type TEXT NOT NULL DEFAULT 'validation',
  priority INTEGER NOT NULL DEFAULT 0, rule TEXT NOT NULL, context TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_policy_domain ON policies(domain, priority, status);
/* a store's access to the platform master is a permission on the master (lib/master-permissions.js) */
CREATE TABLE IF NOT EXISTS identity_providers (
  id TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, provider_type TEXT NOT NULL, name TEXT NOT NULL,
  enabled INTEGER DEFAULT 1, config TEXT DEFAULT '{}', display_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT
);
CREATE TABLE IF NOT EXISTS platform_identity_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
  config TEXT DEFAULT '{}', is_default INTEGER DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
/* ---------- the auth-side identity store: a user's linked methods and the challenge
   ledger for OTP / magic-link / biometric login. Columns are exactly what lib/identity.js
   binds — including is_primary, attempts and verified, which the summary sketch omitted. */
CREATE TABLE IF NOT EXISTS user_identity_methods (
  user_id INTEGER NOT NULL, method_id TEXT PRIMARY KEY, method_type TEXT NOT NULL,
  identifier TEXT NOT NULL, metadata TEXT DEFAULT '{}', is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_uim_user ON user_identity_methods(user_id, is_primary);
CREATE TABLE IF NOT EXISTS identity_otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, identifier TEXT NOT NULL,
  otp TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_otp_user ON identity_otps(user_id, identifier, verified);
CREATE TABLE IF NOT EXISTS identity_magic_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, identifier TEXT NOT NULL,
  token TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_magic_token ON identity_magic_links(token, used_at);
CREATE TABLE IF NOT EXISTS identity_biometric_challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL, verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_bio_challenge ON identity_biometric_challenges(user_id, challenge, verified);
/* the one-time state an external sign-in (SSO/OIDC/OAuth) carries between the authorize
   redirect and the callback: which tenant and which provider this login belongs to, so the
   callback resolves the provider from the state instead of trusting a client claim. */
CREATE TABLE IF NOT EXISTS identity_login_states (
  state TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, provider_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_login_state ON identity_login_states(tenant_id, expires_at);
/* global products live in the platform master (lib/platform-master.js); an install that predates
   it is moved there once by lib/gcatalog.js seed() */
CREATE INDEX IF NOT EXISTS ix_goip_touch ON goip_touchpoints(tenant_id, owner, created_at);
CREATE INDEX IF NOT EXISTS ix_goip_touch_party ON goip_touchpoints(tenant_id, party_type, party);
CREATE INDEX IF NOT EXISTS ix_goip_budget ON goip_budgets(tenant_id, funder, unit, period, status);
CREATE INDEX IF NOT EXISTS ix_goip_settle ON goip_settlements(tenant_id, period, status);
CREATE INDEX IF NOT EXISTS ix_goip_ent ON goip_entitlements(tenant_id, owner, status);
CREATE UNIQUE INDEX IF NOT EXISTS ux_offers_code ON offers(tenant_id, code) WHERE code<>'';
CREATE INDEX IF NOT EXISTS ix_offers_chan ON offers(channel, status, tenant_id);
CREATE INDEX IF NOT EXISTS ix_wallet_tx ON wallet_entries(tenant_id, owner);
CREATE INDEX IF NOT EXISTS ix_products_tenant ON products(tenant_id, dept);
CREATE INDEX IF NOT EXISTS ix_reviews_pid ON reviews(tenant_id, product_id);
CREATE INDEX IF NOT EXISTS ix_orders_tenant ON orders(tenant_id, created_at);
 CREATE INDEX IF NOT EXISTS ix_audit_tenant ON audit_log(tenant_id, created_at);
/* ---------- UCOS Ω∞ constitutional registry (UPIP + UMQSOCR documents) ----------
   The two Architecture documents ARE the canonical source of truth; lib/ucos.js
   parses them into this registry on boot. Nothing about them is hardcoded. */
CREATE TABLE IF NOT EXISTS ucos_documents (
  doc_id TEXT PRIMARY KEY, file TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'architecture',
  parts INTEGER DEFAULT 0, sections INTEGER DEFAULT 0, articles INTEGER DEFAULT 0,
  concepts INTEGER DEFAULT 0, registries INTEGER DEFAULT 0, lines INTEGER DEFAULT 0, chars INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ucos_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL, no INTEGER, label TEXT, title TEXT, line INTEGER
);
CREATE INDEX IF NOT EXISTS ix_ucos_parts ON ucos_parts(doc_id, no);
CREATE TABLE IF NOT EXISTS ucos_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL, qkey TEXT NOT NULL,
  no INTEGER, key TEXT, name TEXT, part_no INTEGER, line INTEGER,
  concepts INTEGER DEFAULT 0, registries INTEGER DEFAULT 0, meta TEXT DEFAULT '{}',
  kind TEXT DEFAULT 'section', doc_block TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ucos_sections ON ucos_sections(doc_id, qkey);
CREATE TABLE IF NOT EXISTS ucos_concepts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL, key TEXT NOT NULL,
  name TEXT NOT NULL, container_kind TEXT, container_key TEXT, container_name TEXT,
  part_no INTEGER, line INTEGER
);
CREATE INDEX IF NOT EXISTS ix_ucos_concepts ON ucos_concepts(doc_id, key);
CREATE INDEX IF NOT EXISTS ix_ucos_concepts_name ON ucos_concepts(doc_id, name);
CREATE TABLE IF NOT EXISTS ucos_registries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL, key TEXT NOT NULL, label TEXT,
  container_kind TEXT, container_key TEXT, items TEXT DEFAULT '[]', item_count INTEGER DEFAULT 0, line INTEGER
);
CREATE INDEX IF NOT EXISTS ix_ucos_reg ON ucos_registries(doc_id, key);
CREATE TABLE IF NOT EXISTS ucos_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL,
  source_type TEXT NOT NULL, source_id TEXT NOT NULL, rel TEXT NOT NULL,
  target_type TEXT NOT NULL, target_id TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ucos_edges ON ucos_edges(doc_id, source_type, source_id, rel, target_type, target_id);
CREATE INDEX IF NOT EXISTS ix_ucos_edges_src ON ucos_edges(doc_id, source_type, source_id);
/* The write path. The Architecture documents are immutable, so operator input lives here as an
   ANNOTATION LAYER keyed to canonical concept/section keys — Knowledge-Once is preserved: the
   document stays the source of truth, this table holds only the commentary attached to it. */
CREATE TABLE IF NOT EXISTS ucos_annotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id TEXT NOT NULL,          /* which constitution the target belongs to */
  target_kind TEXT NOT NULL,     /* concept | section | part */
  target_key TEXT NOT NULL,      /* canonical key from the parse (never a display name) */
  note TEXT NOT NULL,            /* the annotation body */
  pin INTEGER DEFAULT 0,         /* pinned annotations float to the top of the registry view */
  created_by TEXT,               /* platform admin email */
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ucos_ann ON ucos_annotations(doc_id, target_kind, target_key);
CREATE INDEX IF NOT EXISTS ix_ucos_ann_pin ON ucos_annotations(doc_id, target_kind, target_key, pin);
/* ---------- UCOS Ω∞ Foundation Registry (Architecture3 Articles 2-8) ----------
   The operational half of the constitution: every universe, domain and capability the corpus
   declares is registered here as DATA. No foundation may be asserted in code (Article 4.2),
   so this table — not a JS constant — is the source of truth for what exists. */
CREATE TABLE IF NOT EXISTS ucos_foundations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,              /* canonical identity (Article 8.2: globally unique) */
  name TEXT NOT NULL,
  parent TEXT,                           /* parent foundation (derivation, Article 4.1) */
  universe TEXT,                         /* the declared universe this foundation belongs to */
  lifecycle TEXT NOT NULL DEFAULT 'canonical',      /* Article 5.1 states */
  governance TEXT NOT NULL DEFAULT 'Foundation Authority',  /* Article 6 */
  classification TEXT,                   /* universe | domain | foundation | primitive | capability */
  source_doc TEXT,                       /* traceability: which corpus document declares it */
  source_line INTEGER,
  discovery TEXT,                        /* Article 2.2 discovery handle */
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_ucos_foundations_universe ON ucos_foundations(universe, lifecycle);
CREATE INDEX IF NOT EXISTS ix_ucos_foundations_parent ON ucos_foundations(parent);
/* dependency edges — Article 3.1 dependency graph; Article 3.2 requires acyclic */
CREATE TABLE IF NOT EXISTS ucos_foundation_deps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, foundation TEXT NOT NULL, dependency TEXT NOT NULL,
  UNIQUE(foundation, dependency)
);
CREATE INDEX IF NOT EXISTS ix_ucos_foundation_deps_dep ON ucos_foundation_deps(dependency);
/* evolution edges — Article 3.1 evolution graph; Article 8.3: succession, never in-place mutation */
CREATE TABLE IF NOT EXISTS ucos_foundation_evolution (
  id INTEGER PRIMARY KEY AUTOINCREMENT, foundation TEXT NOT NULL, predecessor TEXT NOT NULL,
  UNIQUE(foundation, predecessor)
);
/* composition edges — Article 3.1 composition graph (what composes what) */
CREATE TABLE IF NOT EXISTS ucos_foundation_composition (
  id INTEGER PRIMARY KEY AUTOINCREMENT, parent TEXT NOT NULL, child TEXT NOT NULL,
  UNIQUE(parent, child)
);
CREATE INDEX IF NOT EXISTS ix_ucos_foundation_comp_child ON ucos_foundation_composition(child);
/* Article 6: append-audited ledger of every admission, transition and retirement */
CREATE TABLE IF NOT EXISTS ucos_foundation_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, foundation TEXT NOT NULL, event TEXT NOT NULL,
  detail TEXT DEFAULT '{}', at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ucos_foundation_audit_f ON ucos_foundation_audit(foundation, at);
/* instantiated universes — each declared universe becomes a live, data-defined entity so the
   corpus is operable rather than merely registered (zero per-universe code; Article 4.2) */
CREATE TABLE IF NOT EXISTS ucos_universes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,              /* universe identity = its foundation key */
  name TEXT NOT NULL,
  source_doc TEXT NOT NULL,              /* which corpus document declares it */
  source_line INTEGER,
  entity_key TEXT NOT NULL,              /* the generic entity_def key it instantiates as */
  concepts INTEGER DEFAULT 0,            /* corpus concepts this universe governs */
  instantiated_at TEXT,
  UNIQUE(entity_key)
);
/* per-domain record lifecycle — every universe's records move through the corpus's
   own state machine (UCOS Art. 5.1 states + 5.2 rules + UMQSOCR Art. 10 components).
   The transition ledger is append-audited, like the foundation ledger (Article 6):
   every transition a record undergoes is recorded immutably. */
CREATE TABLE IF NOT EXISTS ucos_record_transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_key TEXT NOT NULL,              /* which universe's record transitioned */
  record_id INTEGER NOT NULL,
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  rule TEXT,                             /* the corpus rule that authorized it (5.2) */
  actor TEXT,                            /* who fired the transition */
  detail TEXT DEFAULT '{}',
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ucos_record_tr_entity ON ucos_record_transitions(entity_key, record_id, at);
/* ---------- universal theming: themes are DATA, not hardcoded JSON ----------
   A theme is a set of CSS custom properties. The platform ships presets (seeded,
   infinitely extendable — a new theme is one INSERT, never a code change), and any
   scope can override: platform default → tenant → department → product. The
   resolution is a cascade, so a single futuristic preset can dress the whole
   storefront while one product wears its own skin. */
CREATE TABLE IF NOT EXISTS theme_presets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,               /* "quantum-glass", "solar-flare"… */
  name TEXT NOT NULL,
  mood TEXT,                              /* light | dark | futurist | organic… the registry's own vocabulary */
  vars TEXT NOT NULL,                     /* the CSS custom properties, as JSON */
  preview TEXT,                           /* a small gradient/emoji signature for the picker */
  built_in INTEGER DEFAULT 0,             /* shipped presets vs operator-created */
  position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS theme_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,                    /* platform | tenant | dept | product */
  scope_key TEXT NOT NULL,                /* tenant id / dept key / product id ("*" = any) */
  theme_key TEXT NOT NULL,
  UNIQUE(scope, scope_key)
);
CREATE INDEX IF NOT EXISTS ix_theme_assign_lookup ON theme_assignments(scope, scope_key);

/* ------------------------------------------------------------------ *
   UNIVERSAL DASHBOARD & REPORTING ENGINE (Architecture1 §394 / §395)
   A dashboard is a runtime OBJECT, not a screen of code: it is a row below,
   its widgets are rows below, and the engine computes every metric generically
   from the entity a widget points at. Reporting (§395) is the same data flowing
   Data → Analytics → Visualization → Report. Nothing here is per-dashboard code;
   an operator adds a KPI by inserting a widget row.
   ------------------------------------------------------------------ */
CREATE TABLE IF NOT EXISTS dashboards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER,                       /* NULL = platform canonical template */
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT,                               /* §394 dashboard categories */
  audience TEXT DEFAULT 'admin',           /* admin | platform | all */
  description TEXT,
  active INTEGER DEFAULT 1,
  position INTEGER DEFAULT 0,
  UNIQUE(tenant_id, key)
);
CREATE INDEX IF NOT EXISTS ix_dash_lookup ON dashboards(tenant_id, active, position);
CREATE TABLE IF NOT EXISTS dashboard_widgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dashboard_id INTEGER NOT NULL,
  kind TEXT,                               /* kpi | table | bar | line | donut | text */
  label TEXT,
  entity TEXT,                             /* any entity key the engine knows */
  metric TEXT,                             /* count | sum | avg | min | max | distinct */
  column TEXT,                             /* column for sum/avg/min/max/distinct */
  dimension TEXT,                          /* group-by column (table/bar/line/donut) */
  ord TEXT DEFAULT 'desc',                 /* asc | desc — ordering of the aggregate */
  lim INTEGER DEFAULT 10,
  filter TEXT DEFAULT '{}',                /* JSON {field: value} equality predicates */
  position INTEGER DEFAULT 0,
  span INTEGER DEFAULT 3                   /* grid width 1..6 (of 6) */
);
CREATE INDEX IF NOT EXISTS ix_widgets_dash ON dashboard_widgets(dashboard_id, position);
/* §1439 Personalization: each user's own view of a dashboard (widget order/visibility),
   so one shared dashboard wears a different face per operator. Pure data. */
CREATE TABLE IF NOT EXISTS dashboard_prefs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER,
  user_id INTEGER NOT NULL,
  dashboard_id INTEGER NOT NULL,
  widget_id INTEGER,
  hidden INTEGER DEFAULT 0,
  position INTEGER,
  UNIQUE(user_id, dashboard_id, widget_id)
);
/* §395 Reporting Engine: Data → Analytics → Visualization → Report, as a row. */
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER,                       /* NULL = platform canonical template */
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT,                               /* §395: scheduled | event | regulatory | operational | executive | ai */
  entity TEXT NOT NULL,
  metrics TEXT DEFAULT '[]',               /* JSON [{metric,column,alias}] */
  dimensions TEXT DEFAULT '[]',            /* JSON [column] */
  filter TEXT DEFAULT '{}',
  schedule TEXT DEFAULT 'manual',          /* manual | daily | weekly | monthly */
  format TEXT DEFAULT 'table',             /* table | csv | json */
  active INTEGER DEFAULT 1,
  last_run TEXT,
  position INTEGER DEFAULT 0,
  UNIQUE(tenant_id, key)
);
CREATE INDEX IF NOT EXISTS ix_reports_lookup ON reports(tenant_id, active, position);
/* §395 platform templates carry tenant_id NULL, and SQLite treats NULLs as DISTINCT
   under UNIQUE(tenant_id,key) — so INSERT OR IGNORE silently inserted another copy of
   every canonical report on EVERY boot (312 rows for 3 reports on a long-lived DB).
   A sentinel index makes the NULL key comparable, so the constraint finally bites and
   the seed cannot duplicate a row even without a pre-check. Tenant ids are positive, so
   0 is a sentinel that no real tenant can collide with. */
/* self-heal a DB that accumulated duplicates BEFORE the sentinel index existed: the rows
   are already written, so the CREATE below throws "UNIQUE constraint failed" and the boot
   dies outright. Collapse each (key, tenant) group to its oldest row first — idempotent, a
   clean DB deletes nothing — and the platform templates come back to one copy each. */
DELETE FROM reports WHERE id NOT IN (SELECT MIN(id) FROM reports GROUP BY key, ifnull(tenant_id, 0));
CREATE UNIQUE INDEX IF NOT EXISTS ux_reports_platform_key ON reports(key, ifnull(tenant_id, 0));

/* ============================================================
   UNIVERSAL COMMERCE LAYER — every domain below is a set of
   entities + registries (meta_lists). No domain has its own route
   pair beyond the generic entity/catalog APIs and one capability
   router; all statuses/kinds/types are registry rows editable at
   runtime from Data Studio. This is the same constitution the rest
   of the platform already follows (Architecture3 Article 4.2).
   ============================================================ */

/* ---------- Quick-commerce: dark stores, slots,
   serviceability, store-inventory pinning, promise, riders, PoD ---------- */
CREATE TABLE IF NOT EXISTS dark_stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  uid TEXT, code TEXT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'dark_store',
  address TEXT, city TEXT, region TEXT, pincode TEXT, country TEXT,
  lat REAL, lng REAL, service_radius_km REAL DEFAULT 3.0,
  promise_minutes INTEGER DEFAULT 10, prep_minutes INTEGER DEFAULT 4,
  min_order REAL DEFAULT 0, delivery_fee REAL DEFAULT 0,
  service_pincodes TEXT DEFAULT '[]', service_days TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_darkstore_tenant ON dark_stores(tenant_id, status);
CREATE TABLE IF NOT EXISTS delivery_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  store_id INTEGER, day_offset INTEGER DEFAULT 0,
  window_start TEXT NOT NULL, window_end TEXT NOT NULL,
  capacity INTEGER DEFAULT 20, booked INTEGER DEFAULT 0,
  cutoff_minutes INTEGER DEFAULT 0, fee REAL DEFAULT 0,
  promise_minutes INTEGER, status TEXT NOT NULL DEFAULT 'open',
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_slots_tenant ON delivery_slots(tenant_id, store_id, day_offset);
CREATE TABLE IF NOT EXISTS service_areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  store_id INTEGER, pincode TEXT NOT NULL, area_name TEXT,
  serviceable INTEGER DEFAULT 1, eta_minutes INTEGER DEFAULT 10,
  fee REAL DEFAULT 0, min_order REAL DEFAULT 0, cod_available INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_service_tenant ON service_areas(tenant_id, pincode, serviceable);
CREATE TABLE IF NOT EXISTS store_inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  store_id INTEGER NOT NULL, sku_id INTEGER, product_id TEXT,
  qty INTEGER DEFAULT 0, reserved INTEGER DEFAULT 0, safety_stock INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_storeinv ON store_inventory(tenant_id, store_id, product_id);
CREATE TABLE IF NOT EXISTS riders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  uid TEXT, name TEXT NOT NULL, phone TEXT, vehicle TEXT,
  store_id INTEGER, city TEXT, status TEXT NOT NULL DEFAULT 'offline',
  shift_start TEXT, shift_end TEXT, rating REAL, deliveries INTEGER DEFAULT 0,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_riders_tenant ON riders(tenant_id, status);
CREATE TABLE IF NOT EXISTS dispatch_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, store_id INTEGER, slot_id INTEGER, rider_id INTEGER,
  order_ids TEXT DEFAULT '[]', status TEXT NOT NULL DEFAULT 'assigned',
  batch_count INTEGER DEFAULT 0, pod_otp TEXT, pod_at TEXT,
  notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_dispatch_tenant ON dispatch_runs(tenant_id, status);

/* ---------- Fintech: UPI/VPA, QR, links, mandates, escrow,
   split pay, KYC, bank payouts, BBPS, recharge, P2P, BNPL, loans,
   insurance, gift vouchers ---------- */
CREATE TABLE IF NOT EXISTS upi_handles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, vpa TEXT NOT NULL, name TEXT,
  verified INTEGER DEFAULT 0, is_default INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_upi_owner ON upi_handles(tenant_id, owner);
CREATE TABLE IF NOT EXISTS upi_collects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT, payer_vpa TEXT, amount REAL NOT NULL,
  currency TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'initiated',
  txn_ref TEXT, expires_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_collect_tenant ON upi_collects(tenant_id, status);
CREATE TABLE IF NOT EXISTS qr_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, kind TEXT NOT NULL DEFAULT 'upi', payload TEXT NOT NULL,
  label TEXT, amount REAL, owner TEXT, svg TEXT,
  scans INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_qr_tenant ON qr_codes(tenant_id, kind, status);
CREATE TABLE IF NOT EXISTS payment_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, token TEXT NOT NULL, title TEXT, amount REAL NOT NULL,
  currency TEXT, owner TEXT, gateway TEXT, purpose TEXT,
  expires_at TEXT, paid_at TEXT, status TEXT NOT NULL DEFAULT 'issued',
  txn_ref TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_paylinks_tenant ON payment_links(tenant_id, status);
CREATE TABLE IF NOT EXISTS mandates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT NOT NULL, mandate_id TEXT, gateway TEXT,
  max_amount REAL, frequency TEXT, purpose TEXT,
  status TEXT NOT NULL DEFAULT 'registered', next_charge_at TEXT,
  charged_amount REAL DEFAULT 0, charges_done INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_mandates_owner ON mandates(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS escrow_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, buyer TEXT, seller TEXT,
  amount REAL NOT NULL, currency TEXT, held INTEGER DEFAULT 1,
  released_at TEXT, dispute_opened INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'held', meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_escrow_tenant ON escrow_holds(tenant_id, status);
CREATE TABLE IF NOT EXISTS split_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, payment_id INTEGER, order_id INTEGER,
  splits TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pending',
  settled_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_splits_tenant ON split_payments(tenant_id, status);
CREATE TABLE IF NOT EXISTS kyc_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'individual',
  full_name TEXT, dob TEXT, pan TEXT, aadhaar_masked TEXT,
  gstin TEXT, company TEXT, website TEXT,
  doc_type TEXT, doc_ref TEXT, doc_status TEXT NOT NULL DEFAULT 'unverified',
  status TEXT NOT NULL DEFAULT 'pending', verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_kyc_owner ON kyc_profiles(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS bank_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, payee TEXT, amount REAL NOT NULL, currency TEXT,
  account_name TEXT, account_number TEXT, ifsc TEXT, upi_vpa TEXT,
  gateway TEXT, status TEXT NOT NULL DEFAULT 'queued',
  txn_ref TEXT, failure_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_payouts_tenant ON bank_payouts(tenant_id, status);
/* applicability rules (lib/rules.js): where, for whom and for what any registered subject
   applies. tenant_id NULL is the platform owner's layer; a platform's own rows narrow it. */
CREATE TABLE IF NOT EXISTS applicability_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER,
  subject_type TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '*',
  effect TEXT NOT NULL DEFAULT 'allow', priority INTEGER NOT NULL DEFAULT 0,
  scope TEXT NOT NULL DEFAULT '{}', params TEXT NOT NULL DEFAULT '{}',
  note TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_rules_subject ON applicability_rules(subject_type, tenant_id, active);
CREATE TABLE IF NOT EXISTS segment_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, segment TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, owner, segment)
);
CREATE TABLE IF NOT EXISTS billers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL, category TEXT NOT NULL, code TEXT,
  fetch_required INTEGER DEFAULT 1, fields TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active', position INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_billers_tenant ON billers(tenant_id, category, status);
CREATE TABLE IF NOT EXISTS bill_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT, biller_id INTEGER, category TEXT,
  account_no TEXT, amount REAL NOT NULL, currency TEXT,
  convenience_fee REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'initiated',
  txn_ref TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_billpay_tenant ON bill_payments(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS recharges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT, number TEXT NOT NULL, operator TEXT,
  circle TEXT, plan_id INTEGER, amount REAL NOT NULL, currency TEXT,
  kind TEXT NOT NULL DEFAULT 'mobile', status TEXT NOT NULL DEFAULT 'initiated',
  txn_ref TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_recharge_tenant ON recharges(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS recharge_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  operator TEXT NOT NULL, circle TEXT, kind TEXT NOT NULL DEFAULT 'mobile',
  amount REAL NOT NULL, currency TEXT, validity TEXT, data TEXT,
  sms TEXT, calls TEXT, description TEXT, popular INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', position INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_plans_tenant ON recharge_plans(tenant_id, operator, kind);
CREATE TABLE IF NOT EXISTS bnpl_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, provider TEXT, credit_limit REAL DEFAULT 0,
  used REAL DEFAULT 0, available REAL DEFAULT 0, tenure_months INTEGER DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'inactive', kyc_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_bnpl_owner ON bnpl_accounts(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS bnpl_emis (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL, order_id INTEGER,
  installment_no INTEGER, amount REAL, due_at TEXT,
  status TEXT NOT NULL DEFAULT 'upcoming', paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_emi_account ON bnpl_emis(tenant_id, account_id, status);
CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT NOT NULL, principal REAL NOT NULL,
  currency TEXT, tenure_months INTEGER, rate REAL,
  emi REAL, processing_fee REAL, disbursed_at TEXT,
  status TEXT NOT NULL DEFAULT 'applied', kyc_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_loans_tenant ON loans(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS insurance_policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT NOT NULL, product_id INTEGER, plan_name TEXT,
  premium REAL NOT NULL, currency TEXT, cover REAL,
  starts_at TEXT, ends_at TEXT, nominees TEXT,
  status TEXT NOT NULL DEFAULT 'quoted', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_insurance_tenant ON insurance_policies(tenant_id, owner, status);

/* ---------- Marketplace: seller onboarding &
   verification, seller portal, buy-box, FBA, performance, A-to-z,
   sponsored brands, smart fulfilment ---------- */
CREATE TABLE IF NOT EXISTS seller_onboarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  seller_id INTEGER, ref TEXT, business_name TEXT NOT NULL,
  business_type TEXT, gstin TEXT, pan TEXT, tan TEXT,
  bank_name TEXT, bank_account TEXT, bank_ifsc TEXT,
  docs TEXT DEFAULT '[]', status TEXT NOT NULL DEFAULT 'submitted',
  submitted_at TEXT, reviewed_at TEXT, reviewed_by TEXT, notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_onb_tenant ON seller_onboarding(tenant_id, status);
CREATE TABLE IF NOT EXISTS seller_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, seller_id INTEGER NOT NULL,
  price REAL NOT NULL, currency TEXT, condition TEXT DEFAULT 'new',
  fulfillment TEXT DEFAULT 'fbm', handling_hours INTEGER,
  shipping_days INTEGER, offer_status TEXT NOT NULL DEFAULT 'active',
  buybox INTEGER DEFAULT 0, buybox_score REAL DEFAULT 0,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_offers_product ON seller_offers(tenant_id, product_id, offer_status, price);
CREATE TABLE IF NOT EXISTS fba_inbound (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, seller_id INTEGER, warehouse_id INTEGER,
  sku_id INTEGER, units INTEGER, status TEXT NOT NULL DEFAULT 'created',
  fee REAL, tracking_ref TEXT, received_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_fba_tenant ON fba_inbound(tenant_id, seller_id, status);
CREATE TABLE IF NOT EXISTS seller_performance (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  seller_id INTEGER NOT NULL, period TEXT NOT NULL,
  orders INTEGER DEFAULT 0, odr REAL DEFAULT 0, odr_targets INTEGER DEFAULT 0,
  late_ship_rate REAL DEFAULT 0, late_shipments INTEGER DEFAULT 0,
  cancel_rate REAL DEFAULT 0, cancellations INTEGER DEFAULT 0,
  valid_tracked_rate REAL DEFAULT 0, health_score REAL DEFAULT 0,
  tier TEXT DEFAULT 'standard', status TEXT NOT NULL DEFAULT 'computed',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_perf_seller ON seller_performance(tenant_id, seller_id, period);
CREATE TABLE IF NOT EXISTS buyer_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, buyer TEXT, seller_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'atoz', reason TEXT,
  amount REAL, currency TEXT, evidence TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'opened', resolution TEXT,
  resolved_at TEXT, resolved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_claims_tenant ON buyer_claims(tenant_id, status);
CREATE TABLE IF NOT EXISTS smart_fulfilment (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  seller_id INTEGER, ref TEXT, grade TEXT DEFAULT 'b',
  sla_hours INTEGER, packed_same_day INTEGER DEFAULT 0,
  score REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'enrolled',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_smartful_tenant ON smart_fulfilment(tenant_id, seller_id);
CREATE TABLE IF NOT EXISTS sponsored_creatives (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ad_id INTEGER, seller_id INTEGER, kind TEXT NOT NULL DEFAULT 'sponsored_product',
  headline TEXT, creative TEXT, landing TEXT,
  bid_model TEXT, bid_amount REAL, budget REAL, spent REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft', start_at TEXT, end_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_creative_tenant ON sponsored_creatives(tenant_id, kind, status);

/* ---------- B2B trust & trade: trade assurance, gold
   supplier, company verification, export docs, LC, RFQ bidding,
   tender bids, segment price lists, MOQ ---------- */
CREATE TABLE IF NOT EXISTS trade_assurance (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, buyer TEXT, seller TEXT,
  amount REAL NOT NULL, currency TEXT, fee REAL,
  milestones TEXT DEFAULT '[]', current_milestone TEXT,
  held INTEGER DEFAULT 1, released_at TEXT,
  status TEXT NOT NULL DEFAULT 'holding', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ta_tenant ON trade_assurance(tenant_id, status);
CREATE TABLE IF NOT EXISTS gold_suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  supplier_id INTEGER NOT NULL, tier TEXT NOT NULL DEFAULT 'gold',
  starts_at TEXT, ends_at TEXT, fee REAL, currency TEXT,
  verified INTEGER DEFAULT 0, verification_level TEXT,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_gold_tenant ON gold_suppliers(tenant_id, supplier_id, status);
CREATE TABLE IF NOT EXISTS company_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  supplier_id INTEGER, ref TEXT, company_name TEXT NOT NULL,
  country TEXT, registration_no TEXT, year_established TEXT,
  employees TEXT, revenue TEXT, export_share TEXT,
  audit_docs TEXT DEFAULT '[]', audit_by TEXT, audit_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending',
  badges TEXT DEFAULT '[]', notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_verif_tenant ON company_verifications(tenant_id, verification_status);
CREATE TABLE IF NOT EXISTS export_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, doc_kind TEXT NOT NULL,
  buyer TEXT, consignee TEXT, shipper TEXT,
  origin_country TEXT, dest_country TEXT, port_loading TEXT, port_discharge TEXT,
  incoterms TEXT, currency TEXT, total_value REAL,
  hs_codes TEXT, packages INTEGER, gross_weight REAL, net_weight REAL,
  marks TEXT, body TEXT, rendered TEXT,
  status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_exportdocs_tenant ON export_documents(tenant_id, doc_kind, status);
CREATE TABLE IF NOT EXISTS letters_of_credit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, buyer TEXT, seller TEXT,
  issuing_bank TEXT, advising_bank TEXT, lc_number TEXT,
  amount REAL NOT NULL, currency TEXT, issue_date TEXT, expiry_date TEXT,
  port_loading TEXT, port_discharge TEXT, latest_shipment TEXT,
  docs_required TEXT DEFAULT '[]', status TEXT NOT NULL DEFAULT 'issued',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_lc_tenant ON letters_of_credit(tenant_id, status);
CREATE TABLE IF NOT EXISTS rfq_quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  rfq_id INTEGER NOT NULL, supplier_id INTEGER, seller_id INTEGER,
  unit_price REAL NOT NULL, currency TEXT, moq INTEGER,
  lead_days INTEGER, payment_terms TEXT, validity_days INTEGER,
  quote_ref TEXT, attachments TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'submitted', rank INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_rfqquotes_tenant ON rfq_quotes(tenant_id, rfq_id, status);
CREATE TABLE IF NOT EXISTS tender_bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  tender_id INTEGER NOT NULL, bidder TEXT NOT NULL,
  amount REAL NOT NULL, currency TEXT, terms TEXT,
  bid_ref TEXT, attachments TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'submitted', rank INTEGER,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_tenderbids_tender ON tender_bids(tender_id, status);
CREATE TABLE IF NOT EXISTS price_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL, currency TEXT, segment TEXT,
  starts_at TEXT, ends_at TEXT, status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_pricelists_tenant ON price_lists(tenant_id, status);
CREATE TABLE IF NOT EXISTS price_list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  price_list_id INTEGER NOT NULL, product_id TEXT, sku_id INTEGER,
  price REAL NOT NULL, min_qty INTEGER DEFAULT 1, max_qty INTEGER,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_plitems_pl ON price_list_items(price_list_id, product_id);

/* ---------- Shopper experience completions:
   registries, notifications, compare, invoice docs ---------- */
CREATE TABLE IF NOT EXISTS gift_registries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, owner TEXT NOT NULL, name TEXT NOT NULL, event TEXT,
  event_date TEXT, shipping_address TEXT, notes TEXT,
  items TEXT DEFAULT '[]', contributors TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_registry_owner ON gift_registries(tenant_id, owner, status);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  link TEXT, read INTEGER DEFAULT 0, meta TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_notif_owner ON notifications(tenant_id, owner, read, created_at);
CREATE TABLE IF NOT EXISTS compare_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  owner TEXT NOT NULL, product_ids TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_compare_owner ON compare_lists(tenant_id, owner);

/* ---------- Shopper lists, price & stock alerts, pickup points, rich product content and
   the brand registry (lib/lists.js, lib/alerts.js, lib/pickup.js, lib/richcontent.js,
   lib/brandreg.js). Kinds, visibilities, module shapes and statuses are registry rows. ---------- */
CREATE TABLE IF NOT EXISTS shopper_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, owner_name TEXT DEFAULT '',
  kind TEXT NOT NULL, name TEXT NOT NULL, visibility TEXT NOT NULL, token TEXT NOT NULL, notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_slist_owner ON shopper_lists(tenant_id, owner);
CREATE UNIQUE INDEX IF NOT EXISTS ux_slist_token ON shopper_lists(token);
CREATE TABLE IF NOT EXISTS shopper_list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, list_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, purchased INTEGER NOT NULL DEFAULT 0,
  priority TEXT, note TEXT DEFAULT '', price_added REAL,
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_slist_item ON shopper_list_items(list_id, product_id);
CREATE TABLE IF NOT EXISTS product_watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL,
  product_id TEXT NOT NULL, kind TEXT NOT NULL, target_price REAL, baseline_price REAL, baseline_stock INTEGER,
  status TEXT NOT NULL DEFAULT 'active', fired_at TEXT, fired_price REAL, fires INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_watch_product ON product_watches(tenant_id, product_id, status);
CREATE INDEX IF NOT EXISTS ix_watch_owner ON product_watches(tenant_id, owner);
CREATE TABLE IF NOT EXISTS pickup_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, code TEXT NOT NULL,
  name TEXT NOT NULL, kind TEXT NOT NULL, address TEXT NOT NULL, city TEXT DEFAULT '', region TEXT DEFAULT '', postcode TEXT DEFAULT '',
  lat REAL, lng REAL, capacity INTEGER NOT NULL DEFAULT 0, hours TEXT DEFAULT '', eta_days INTEGER,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pickup_code ON pickup_points(tenant_id, code);
CREATE TABLE IF NOT EXISTS pickup_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, point_id INTEGER NOT NULL,
  order_id INTEGER NOT NULL, owner TEXT NOT NULL, code TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'reserved',
  hold_until TEXT, ready_at TEXT, collected_at TEXT, closed_at TEXT, attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_pickup_res ON pickup_reservations(tenant_id, point_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pickup_order ON pickup_reservations(tenant_id, order_id);
CREATE TABLE IF NOT EXISTS rich_content (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  seller_id INTEGER, author TEXT DEFAULT '', modules TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft', version INTEGER NOT NULL DEFAULT 1, review_notes TEXT DEFAULT '',
  submitted_at TEXT, reviewed_at TEXT, reviewed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_rich_product ON rich_content(tenant_id, product_id, status);
CREATE TABLE IF NOT EXISTS brand_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, brand TEXT NOT NULL,
  seller_id INTEGER, claimant TEXT DEFAULT '', trademark_number TEXT DEFAULT '', trademark_office TEXT DEFAULT '',
  evidence TEXT DEFAULT '[]', status TEXT NOT NULL DEFAULT 'submitted', notes TEXT DEFAULT '',
  reviewed_by TEXT, reviewed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_brand_claims ON brand_claims(tenant_id, brand, status);
CREATE TABLE IF NOT EXISTS brand_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, brand TEXT NOT NULL, claim_id INTEGER NOT NULL,
  kind TEXT NOT NULL, product_id TEXT, offer_id INTEGER, seller_id INTEGER, details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', outcome TEXT DEFAULT '', reviewed_by TEXT, reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_brand_reports ON brand_reports(tenant_id, brand, status);

/* ---------- one engine per platform type's missing piece: product options, bookings, price
   negotiation, auctions, shopper selling, conversations, group buying, substitutions
   (lib/options.js … lib/substitutions.js). Kinds, modes, policies and statuses are registry
   rows; every lifecycle is a state machine. ---------- */
CREATE TABLE IF NOT EXISTS option_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
  min_select INTEGER NOT NULL DEFAULT 0, max_select INTEGER NOT NULL DEFAULT 1, max_length INTEGER, position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_option_group ON option_groups(tenant_id, code);
CREATE TABLE IF NOT EXISTS option_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, group_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  price_delta REAL NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, extra TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_option_value ON option_values(group_id, code);
/* what a chosen option leaves to be done after the order: a visit to schedule (installation,
   assembly), a plan that runs for months (a warranty), a proof the shopper approves (artwork) */
CREATE TABLE IF NOT EXISTS option_follow_ups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  owner TEXT NOT NULL, group_code TEXT NOT NULL, value_code TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  scheduled_for TEXT, ends_at TEXT, proof_url TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', rounds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_option_follow_ups ON option_follow_ups(tenant_id, order_id);
/* cases: anything someone asks a store to look at and decide (lib/cases.js) */
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, kind TEXT NOT NULL, subject_type TEXT NOT NULL DEFAULT '', subject_id TEXT,
  owner TEXT NOT NULL, fields TEXT NOT NULL DEFAULT '{}', docs TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, amount REAL, valid_until TEXT,
  used_order INTEGER, decided_by TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_cases ON cases(tenant_id, kind, owner);
/* order charges: a store's fee rules, and the tip a shopper keeps with their bag (lib/charges.js) */
CREATE TABLE IF NOT EXISTS order_charge_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, percent REAL NOT NULL DEFAULT 0,
  below_amount REAL, from_hour INTEGER, to_hour INTEGER, waive_for_members INTEGER NOT NULL DEFAULT 0, waive_with_free_shipping INTEGER NOT NULL DEFAULT 0,
  taxable INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, UNIQUE(tenant_id, code)
);
CREATE TABLE IF NOT EXISTS bag_tips (tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (tenant_id, owner));
/* live audio and video sessions, the handshake their two sides exchange, and their metering (lib/media-sessions.js) */
CREATE TABLE IF NOT EXISTS media_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL, guest TEXT NOT NULL, host TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT '', transport TEXT NOT NULL DEFAULT '', room TEXT NOT NULL, rate REAL NOT NULL DEFAULT 0, status TEXT NOT NULL,
  started_at TEXT, ended_at TEXT, seconds INTEGER NOT NULL DEFAULT 0, charged REAL NOT NULL DEFAULT 0, shortfall REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_media_sessions ON media_sessions(tenant_id, subject_type, subject_id);
CREATE TABLE IF NOT EXISTS media_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, side TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_media_signals ON media_signals(session_id, id);
/* items tried before buying (lib/trials.js) */
CREATE TABLE IF NOT EXISTS trials (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL, product_id TEXT NOT NULL, owner TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1,
  unit REAL NOT NULL, deposit REAL NOT NULL DEFAULT 0, charged REAL NOT NULL DEFAULT 0, refunded REAL NOT NULL DEFAULT 0, notified_short INTEGER NOT NULL DEFAULT 0, ends_at TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_trials ON trials(tenant_id, owner);
/* deliverables an order hands over, the pools they come from, and the shopper's vault (lib/deliverables.js) */
CREATE TABLE IF NOT EXISTS deliverables (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL, product_id TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL,
  value TEXT, status TEXT NOT NULL, steps_total INTEGER NOT NULL DEFAULT 0, steps_done INTEGER NOT NULL DEFAULT 0, delivered_at TEXT, delivered_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_deliverables ON deliverables(tenant_id, owner);
CREATE TABLE IF NOT EXISTS deliverable_pool (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, code TEXT NOT NULL, taken_by INTEGER, UNIQUE(tenant_id, product_id, code)
);
CREATE TABLE IF NOT EXISTS vault_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS vault_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, what TEXT NOT NULL, ref INTEGER NOT NULL, party TEXT NOT NULL, until TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS product_option_groups (
  tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, group_id INTEGER NOT NULL, position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, product_id, group_id)
);
CREATE TABLE IF NOT EXISTS booking_resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 1, tz TEXT, hours TEXT NOT NULL DEFAULT '{}', active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_resource ON booking_resources(tenant_id, code);
CREATE TABLE IF NOT EXISTS product_bookings (
  tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, mode TEXT NOT NULL, resource_ids TEXT NOT NULL DEFAULT '[]',
  duration_min INTEGER NOT NULL DEFAULT 60, step_min INTEGER NOT NULL DEFAULT 60, buffer_min INTEGER NOT NULL DEFAULT 0,
  lead_hours INTEGER NOT NULL DEFAULT 0, horizon_days INTEGER NOT NULL DEFAULT 365, min_units INTEGER NOT NULL DEFAULT 1, max_units INTEGER NOT NULL DEFAULT 30,
  PRIMARY KEY (tenant_id, product_id)
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, product_id TEXT NOT NULL, resource_id INTEGER NOT NULL,
  owner TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, units INTEGER NOT NULL DEFAULT 1, qty INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'held', hold_until TEXT, order_id INTEGER, confirmed_at TEXT, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_bookings_resource ON bookings(tenant_id, resource_id, starts_at);
CREATE INDEX IF NOT EXISTS ix_bookings_owner ON bookings(tenant_id, owner);
CREATE TABLE IF NOT EXISTS price_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, owner TEXT NOT NULL, seller TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1, amount REAL NOT NULL, counter_amount REAL, note TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  history TEXT NOT NULL DEFAULT '[]', expires_at TEXT, decided_at TEXT, order_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_price_offers ON price_offers(tenant_id, product_id, status);
CREATE INDEX IF NOT EXISTS ix_price_offers_owner ON price_offers(tenant_id, owner);
CREATE TABLE IF NOT EXISTS auctions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, seller TEXT NOT NULL DEFAULT '',
  start_price REAL NOT NULL, reserve_price REAL, buy_now_price REAL, current_price REAL, leader TEXT, leader_max REAL,
  bids INTEGER NOT NULL DEFAULT 0, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled',
  winner TEXT, final_price REAL, pay_by TEXT, order_id INTEGER, closed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_auctions ON auctions(tenant_id, status, ends_at);
CREATE TABLE IF NOT EXISTS auction_bids (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, auction_id INTEGER NOT NULL, owner TEXT NOT NULL,
  max_amount REAL NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_auction_bids ON auction_bids(auction_id, max_amount);
CREATE TABLE IF NOT EXISTS peer_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, owner_name TEXT DEFAULT '', seller_id INTEGER, product_id TEXT,
  title TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL, qty INTEGER NOT NULL DEFAULT 1, sold INTEGER NOT NULL DEFAULT 0,
  condition TEXT, dept TEXT, images TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'draft', review_notes TEXT DEFAULT '',
  published_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_peer_listings ON peer_listings(tenant_id, status);
CREATE INDEX IF NOT EXISTS ix_peer_listings_owner ON peer_listings(tenant_id, owner);
CREATE TABLE IF NOT EXISTS peer_earnings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, listing_id INTEGER NOT NULL, owner TEXT NOT NULL, order_id INTEGER NOT NULL,
  gross REAL NOT NULL, commission REAL NOT NULL, net REAL NOT NULL, currency TEXT, status TEXT NOT NULL DEFAULT 'pending',
  release_at TEXT, credited_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_peer_earnings ON peer_earnings(tenant_id, status, release_at);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, subject_kind TEXT NOT NULL, subject_ref TEXT NOT NULL,
  buyer TEXT NOT NULL, counterpart TEXT NOT NULL DEFAULT '', title TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  last_at TEXT NOT NULL DEFAULT (datetime('now')), created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_conversations ON conversations(tenant_id, buyer);
CREATE INDEX IF NOT EXISTS ix_conversations_cp ON conversations(tenant_id, counterpart);
CREATE TABLE IF NOT EXISTS conversation_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, conversation_id INTEGER NOT NULL, sender TEXT NOT NULL, side TEXT NOT NULL,
  body TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, read_by_other INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_conversation_messages ON conversation_messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS group_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, title TEXT DEFAULT '', group_price REAL NOT NULL,
  min_members INTEGER NOT NULL, max_members INTEGER, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_group_campaigns ON group_campaigns(tenant_id, status, ends_at);
CREATE TABLE IF NOT EXISTS group_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, campaign_id INTEGER NOT NULL, owner TEXT NOT NULL, order_id INTEGER NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1, paid REAL NOT NULL DEFAULT 0, refunded INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_group_members ON group_members(campaign_id);
CREATE TABLE IF NOT EXISTS order_substitutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL, product_id TEXT NOT NULL, substitute_id TEXT,
  qty INTEGER NOT NULL DEFAULT 1, original_unit REAL NOT NULL DEFAULT 0, substitute_unit REAL, refund REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'proposed', decided_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_order_substitutions ON order_substitutions(tenant_id, order_id);
CREATE TABLE IF NOT EXISTS invoice_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT, order_id INTEGER, owner TEXT,
  doc_kind TEXT NOT NULL, invoice_number TEXT,
  place_of_supply TEXT, gstin TEXT, pan TEXT,
  taxable REAL, tax REAL, total REAL, currency TEXT,
  body TEXT, rendered TEXT, status TEXT NOT NULL DEFAULT 'generated',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_invoicedocs_tenant ON invoice_documents(tenant_id, order_id, doc_kind);

/* ============================================================
   THE CAPABILITY LAYER — the platform's own configuration-over-code
   surface for everything the commerce engines do.
   A capability is one individually switchable, individually
   configurable function ("buy_box", "trade_assurance", "qr_pay"…).
   The engine code holds no business-rule literal: every standard,
   threshold, weight and default is a row here. A tenant composes a
   platform by enabling the capabilities it wants and tuning each one's
   parameters — and every value above is editable at runtime from the
   console. No vendor or brand name appears anywhere in a definition:
   the catalog declares what a capability does, never whose it is.
   (Architecture3 §2.1: No Hard-Coded Business Logic, Registry Driven
   Everything, Infinite Composability.)
   ============================================================ */
CREATE TABLE IF NOT EXISTS platform_capabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,            /* buy_box, trade_assurance, qr_pay … */
  label TEXT NOT NULL,                 /* "Buy-box competition" */
  domain TEXT NOT NULL,                /* marketplace | fintech | qc | trade */
  icon TEXT,                           /* for the console */
  description TEXT,
  params TEXT NOT NULL DEFAULT '{}',   /* the tunables, each {type,default,...} */
  sections TEXT NOT NULL DEFAULT '[]',  /* the store console leaves this atom lights */
  enabled INTEGER DEFAULT 1,           /* platform-level switch */
  position INTEGER DEFAULT 0,
  seeded_from TEXT,                     /* self-heal marker, never clobbers an edit */
  edited INTEGER DEFAULT 0,             /* 1 once an operator owns this row */
  depends_on TEXT NOT NULL DEFAULT '[]', /* JSON array of capability keys this capability depends on */
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_pcap_domain ON platform_capabilities(domain, enabled);
/* capability dependencies: a separate table for the DAG edges */
CREATE TABLE IF NOT EXISTS capability_dependencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  capability TEXT NOT NULL,            /* the dependent capability */
  depends_on TEXT NOT NULL,            /* the capability it depends on */
  type TEXT NOT NULL DEFAULT 'hard',   /* 'hard' (required) | 'soft' (recommended) | 'conflict' (mutually exclusive) */
  UNIQUE(capability, depends_on)
);
CREATE INDEX IF NOT EXISTS ix_capdeps_cap ON capability_dependencies(capability);
CREATE INDEX IF NOT EXISTS ix_capdeps_dep ON capability_dependencies(depends_on);
/* per-tenant composition: one row = one tenant using one capability, with its
   own tuned params. Absent = the capability is off for that tenant. */
CREATE TABLE IF NOT EXISTS capability_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  capability TEXT NOT NULL,
  enabled INTEGER DEFAULT 1,
  params TEXT NOT NULL DEFAULT '{}',   /* overrides merged onto the defaults */
  notes TEXT,
  UNIQUE(tenant_id, capability)
);
CREATE INDEX IF NOT EXISTS ix_capvals_tenant ON capability_values(tenant_id, capability);
/* named, reusable capability sets — a marketplace composition, a quick-commerce
   composition, or a blend nobody has named yet. An assignment is optional
   indirection: a tenant may point at a preset, or be composed
   capability-by-capability. */
CREATE TABLE IF NOT EXISTS capability_presets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  description TEXT,
  capabilities TEXT NOT NULL DEFAULT '{}',  /* {key: {enabled, params}} */
  universes TEXT,                           /* JSON [universe key] a new store opens with; NULL = none declared */
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_cappreset_key ON capability_presets(key);
CREATE TABLE IF NOT EXISTS capability_preset_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  preset_key TEXT NOT NULL,
  UNIQUE(tenant_id, preset_key)
);
/* capability version history: append-only log of every preset assignment and
   capability composition change for a tenant. Enables rollback, audit trail,
   and temporal queries (Constitution Article 7 — Evolution Governance). */
CREATE TABLE IF NOT EXISTS capability_version_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,              /* 'preset_assign' | 'preset_unassign' | 'capability_enable' | 'capability_disable' | 'capability_param' | 'bulk_apply' | 'rollback' */
  preset_key TEXT,                       /* preset involved (if applicable) */
  capability_key TEXT,                   /* capability involved (if applicable) */
  previous_state TEXT,                   /* JSON: previous composition/params */
  new_state TEXT,                        /* JSON: new composition/params */
  actor TEXT,                            /* who made the change (admin email, system, etc.) */
  notes TEXT,                            /* human-readable description */
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_capver_tenant ON capability_version_history(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS ix_capver_type ON capability_version_history(event_type, created_at);
/* Branding system: the platform-wide base (id=1) that stores inherit from, each store's
   overrides, and the per-store grants that decide which fields a store may override. */
CREATE TABLE IF NOT EXISTS platform_branding (
  id INTEGER PRIMARY KEY,
  name TEXT, logo TEXT, tagline TEXT,
  colors TEXT NOT NULL DEFAULT '{}', fonts TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS store_branding (
  tenant_id INTEGER PRIMARY KEY,
  name TEXT, logo TEXT, tagline TEXT,
  colors TEXT NOT NULL DEFAULT '{}', fonts TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS store_branding_perms (
  tenant_id INTEGER PRIMARY KEY,
  can_change_name INTEGER NOT NULL DEFAULT 0,
  can_change_logo INTEGER NOT NULL DEFAULT 0,
  can_change_colors INTEGER NOT NULL DEFAULT 0,
  can_change_fonts INTEGER NOT NULL DEFAULT 0,
  can_change_footer INTEGER NOT NULL DEFAULT 0,
  can_change_nav INTEGER NOT NULL DEFAULT 0
);
/* ---------- E17 · Mobility universe (ride hailing · dispatch · fleet · surge) ----------
   Mirrored in schema.sql for the Postgres migration path — keep both in sync. ---------- */
CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL, email TEXT, phone TEXT, city TEXT DEFAULT '',
  vehicle_kind TEXT NOT NULL DEFAULT 'car',   /* car | suv | bike | auto | van */
  plate TEXT DEFAULT '', license TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'offline',      /* offline | online | busy | suspended */
  rating REAL NOT NULL DEFAULT 5.0, rides_completed INTEGER NOT NULL DEFAULT 0,
  rides_cancelled INTEGER NOT NULL DEFAULT 0, earnings REAL NOT NULL DEFAULT 0,
  city_latency REAL DEFAULT 0,                  /* last reported distance from the city centre, km */
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  deactivated_at TEXT,
  last_lat REAL, last_lng REAL, last_at TEXT,      /* lib/trips.js: where the driver last reported being */
  rating_count INTEGER NOT NULL DEFAULT 0, review INTEGER NOT NULL DEFAULT 0,   /* ratings counted; held for review below the floor */
  UNIQUE (tenant_id, email)
);
CREATE INDEX IF NOT EXISTS ix_drivers ON drivers(tenant_id, status, vehicle_kind);
CREATE TABLE IF NOT EXISTS rides (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT NOT NULL UNIQUE,
  rider TEXT, rider_phone TEXT,
  pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
  pickup_lat REAL, pickup_lng REAL, dropoff_lat REAL, dropoff_lng REAL,
  vehicle_kind TEXT NOT NULL DEFAULT 'car', driver_id INTEGER,
  status TEXT NOT NULL DEFAULT 'requested',     /* requested → accepted → arrived → trip_start → completed | cancelled */
  fare REAL DEFAULT 0, surge REAL NOT NULL DEFAULT 1.0,
  distance_km REAL DEFAULT 0, duration_min REAL DEFAULT 0, eta_min REAL DEFAULT 0,
  payment_method TEXT DEFAULT 'cash',           /* cash | wallet | card | upi */
  rating INTEGER, note TEXT DEFAULT '',
  requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT, arrived_at TEXT, started_at TEXT, completed_at TEXT, cancelled_at TEXT,
  user_id INTEGER, seats INTEGER NOT NULL DEFAULT 1, pool_id INTEGER, schedule_id INTEGER,   /* lib/trips.js: the signed-in rider, seats, a shared ride, a booking for later */
  tip REAL NOT NULL DEFAULT 0, take REAL NOT NULL DEFAULT 0, payout_id INTEGER,              /* the tip from the rider, the platform share of the fare, the payout that paid the driver */
  share_token TEXT, share_until TEXT                                                        /* a trip shared with someone, readable until then */
);
CREATE INDEX IF NOT EXISTS ix_rides ON rides(tenant_id, status, requested_at);
CREATE INDEX IF NOT EXISTS ix_rides_driver ON rides(driver_id, status);
CREATE TABLE IF NOT EXISTS ride_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ride_id INTEGER NOT NULL,
  status TEXT NOT NULL, note TEXT DEFAULT '', at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ride_events ON ride_events(ride_id, at);
CREATE TABLE IF NOT EXISTS surge_zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'geofence',  /* geofence | event | weather */
  multiplier REAL NOT NULL DEFAULT 1.0,
  center_lat REAL, center_lng REAL, radius_km REAL DEFAULT 3,
  active INTEGER NOT NULL DEFAULT 1,
  starts_at TEXT, ends_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_surge ON surge_zones(tenant_id, active);
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  plate TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'car',
  capacity INTEGER NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'active',         /* active | maintenance | retired */
  odometer REAL DEFAULT 0, insurance_until TEXT,
  driver_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_vehicles ON vehicles(tenant_id, status, kind);
/* ---------- trips (lib/trips.js): ratings both ways, rides booked for later, shared rides, safety,
   the live track, and what drivers earn and are paid ---------- */
CREATE TABLE IF NOT EXISTS ride_ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ride_id INTEGER NOT NULL,
  by_role TEXT NOT NULL,                     /* rider (rates the driver) | driver (rates the rider) */
  driver_id INTEGER, user_id INTEGER, stars INTEGER NOT NULL, tags TEXT NOT NULL DEFAULT '[]', comment TEXT DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (ride_id, by_role)
);
CREATE INDEX IF NOT EXISTS ix_ride_ratings ON ride_ratings(tenant_id, by_role, driver_id, user_id, at);
CREATE TABLE IF NOT EXISTS ride_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, user_id INTEGER,
  rider TEXT DEFAULT '', rider_phone TEXT DEFAULT '', pickup TEXT NOT NULL, dropoff TEXT NOT NULL,
  pickup_lat REAL, pickup_lng REAL, dropoff_lat REAL, dropoff_lng REAL,
  vehicle_kind TEXT NOT NULL, payment_method TEXT DEFAULT 'cash', seats INTEGER NOT NULL DEFAULT 1,
  pickup_at TEXT NOT NULL, estimate REAL NOT NULL DEFAULT 0, status TEXT NOT NULL, ride_id INTEGER,
  note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), dispatched_at TEXT, cancelled_at TEXT,
  uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_ride_schedules ON ride_schedules(tenant_id, status, pickup_at);
CREATE TABLE IF NOT EXISTS ride_pools (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, vehicle_kind TEXT NOT NULL, driver_id INTEGER,
  capacity INTEGER NOT NULL, seats_taken INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), closes_at TEXT NOT NULL, closed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_ride_pools ON ride_pools(tenant_id, status, vehicle_kind);
CREATE TABLE IF NOT EXISTS ride_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, driver_id INTEGER NOT NULL, ride_id INTEGER,
  lat REAL NOT NULL, lng REAL NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_ride_locations ON ride_locations(ride_id, id);
CREATE INDEX IF NOT EXISTS ix_ride_locations_driver ON ride_locations(tenant_id, driver_id, id);
CREATE TABLE IF NOT EXISTS ride_safety_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, ride_id INTEGER, kind TEXT NOT NULL,
  by_role TEXT NOT NULL, by_who TEXT DEFAULT '', lat REAL, lng REAL, note TEXT DEFAULT '', status TEXT NOT NULL,
  handled_by TEXT DEFAULT '', outcome TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), acknowledged_at TEXT, resolved_at TEXT,
  uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_ride_safety ON ride_safety_events(tenant_id, status, created_at);
CREATE TABLE IF NOT EXISTS driver_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, driver_id INTEGER NOT NULL, currency TEXT NOT NULL,
  through TEXT NOT NULL, trips INTEGER NOT NULL DEFAULT 0, fares REAL NOT NULL DEFAULT 0, take REAL NOT NULL DEFAULT 0, tips REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL, created_by TEXT DEFAULT '', approved_by TEXT DEFAULT '', approved_at TEXT, paid_at TEXT, voided_at TEXT, pay_ref TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_driver_payouts ON driver_payouts(tenant_id, driver_id, status);
/* ---------- E18 · Operations universe (ERP · HRMS · payroll · procurement ·
   manufacturing · projects · approvals)
   Mirrored in schema.sql for the Postgres migration path — keep both in sync. ---------- */
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  code TEXT NOT NULL, name TEXT NOT NULL, email TEXT,
  department TEXT DEFAULT '', designation TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',     /* active | on_leave | terminated */
  joined_at TEXT NOT NULL DEFAULT (datetime('now')), exited_at TEXT,
  base_salary REAL NOT NULL DEFAULT 0, pay_frequency TEXT NOT NULL DEFAULT 'monthly',
  bank_account TEXT DEFAULT '', tax_id TEXT DEFAULT '',
  manager_id INTEGER,
  bill_rate REAL NOT NULL DEFAULT 0, cost_rate REAL NOT NULL DEFAULT 0, capacity_hours REAL,   /* lib/consulting.js: what an hour is billed and costs, and the hours in a week */
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS ix_employees ON employees(tenant_id, status, department);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
  date TEXT NOT NULL, check_in TEXT, check_out TEXT,
  status TEXT NOT NULL DEFAULT 'present',     /* present | late | half_day | absent | leave */
  hours REAL DEFAULT 0, note TEXT DEFAULT '',
  UNIQUE (tenant_id, employee_id, date)
);
CREATE INDEX IF NOT EXISTS ix_attendance ON attendance(tenant_id, date, status);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  period TEXT NOT NULL,                       /* e.g. 2026-10 */
  status TEXT NOT NULL DEFAULT 'draft',       /* draft | approved | paid */
  gross REAL NOT NULL DEFAULT 0, deductions REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0,
  headcount INTEGER NOT NULL DEFAULT 0,
  run_at TEXT NOT NULL DEFAULT (datetime('now')), approved_at TEXT, paid_at TEXT,
  UNIQUE (tenant_id, period)
);
CREATE TABLE IF NOT EXISTS payroll_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, run_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL, employee_code TEXT, employee_name TEXT,
  base REAL NOT NULL DEFAULT 0, overtime REAL NOT NULL DEFAULT 0,
  deductions REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',     /* pending | paid */
  UNIQUE (run_id, employee_id)
);
CREATE INDEX IF NOT EXISTS ix_payroll_lines ON payroll_lines(run_id);
CREATE TABLE IF NOT EXISTS purchase_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT NOT NULL UNIQUE,
  requested_by TEXT, department TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',       /* draft → submitted → approved → ordered → received | rejected */
  note TEXT DEFAULT '',
  required_by TEXT, approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), approved_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_pr ON purchase_requests(tenant_id, status);
CREATE TABLE IF NOT EXISTS purchase_request_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, request_id INTEGER NOT NULL,
  item TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, unit TEXT DEFAULT 'ea',
  est_unit_cost REAL NOT NULL DEFAULT 0, note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_prl ON purchase_request_lines(request_id);
/* purchasing (lib/purchasing.js): an order to a supplier, the goods received against it, and the
   supplier's bill matched against what was received */
CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL,
  supplier_id INTEGER NOT NULL, warehouse_id INTEGER, request_id INTEGER, currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', total REAL NOT NULL DEFAULT 0, expected_at TEXT, note TEXT DEFAULT '',
  created_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), sent_at TEXT, closed_at TEXT, uid TEXT,
  UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_po ON purchase_orders(tenant_id, status);
CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, po_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, qty INTEGER NOT NULL, unit_cost REAL NOT NULL,
  received INTEGER NOT NULL DEFAULT 0, billed REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_pol ON purchase_order_lines(po_id);
CREATE TABLE IF NOT EXISTS goods_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, po_id INTEGER NOT NULL,
  warehouse_id INTEGER, currency TEXT NOT NULL, value REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'posted',
  note TEXT DEFAULT '', received_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, ref)
);
CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, receipt_id INTEGER NOT NULL, po_line_id INTEGER NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, qty INTEGER NOT NULL, unit_cost REAL NOT NULL,
  lot TEXT DEFAULT '', batch TEXT DEFAULT '', expiry TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_grl ON goods_receipt_lines(receipt_id);
CREATE TABLE IF NOT EXISTS supplier_bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, supplier_id INTEGER NOT NULL,
  po_id INTEGER, supplier_ref TEXT DEFAULT '', currency TEXT NOT NULL,
  net REAL NOT NULL, tax REAL NOT NULL DEFAULT 0, gross REAL NOT NULL, matched REAL NOT NULL DEFAULT 0, variance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL, hold_reason TEXT DEFAULT '', due_at TEXT, paid_at TEXT, released_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, ref), UNIQUE (tenant_id, supplier_id, supplier_ref)
);
CREATE INDEX IF NOT EXISTS ix_sbill ON supplier_bills(tenant_id, status);
/* stock valuation (lib/valuation.js): what each unit on hand cost, as layers, and what each unit
   that left cost — kept in whole minor units so the layers and the books agree to the cent */
CREATE TABLE IF NOT EXISTS cost_layers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, sku_id INTEGER,
  currency TEXT NOT NULL, qty INTEGER NOT NULL, remaining INTEGER NOT NULL, value_minor INTEGER NOT NULL,
  source TEXT NOT NULL, ref TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_cost_layers ON cost_layers(tenant_id, product_id, sku_id, remaining);
CREATE TABLE IF NOT EXISTS cost_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, layer_id INTEGER, move_id INTEGER, kind TEXT NOT NULL,
  product_id TEXT NOT NULL, sku_id INTEGER, currency TEXT, qty INTEGER NOT NULL, value_minor INTEGER NOT NULL DEFAULT 0,
  returned INTEGER NOT NULL DEFAULT 0, ref TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_cost_issues_move ON cost_issues(move_id);
/* customer relationships (lib/crm.js): the companies a store sells to, the people there, the deals in
   its pipeline and everything done about them */
CREATE TABLE IF NOT EXISTS crm_companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT NOT NULL, domain TEXT DEFAULT '', industry TEXT DEFAULT '',
  size TEXT DEFAULT '', country TEXT DEFAULT '', tax_id TEXT DEFAULT '', owner_staff TEXT DEFAULT '', note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT, uid TEXT
);
CREATE INDEX IF NOT EXISTS ix_crm_companies ON crm_companies(tenant_id, name);
CREATE TABLE IF NOT EXISTS crm_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, company_id INTEGER, user_id INTEGER, name TEXT NOT NULL,
  email TEXT DEFAULT '', phone TEXT DEFAULT '', title TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT, uid TEXT
);
CREATE INDEX IF NOT EXISTS ix_crm_contacts ON crm_contacts(tenant_id, email);
CREATE TABLE IF NOT EXISTS crm_deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, title TEXT NOT NULL, company_id INTEGER, contact_id INTEGER,
  case_id INTEGER, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL, stage TEXT NOT NULL, probability INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL, expected_close TEXT, owner_staff TEXT DEFAULT '', lost_reason TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT, uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_crm_deals ON crm_deals(tenant_id, status, stage);
CREATE TABLE IF NOT EXISTS crm_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, body TEXT DEFAULT '',
  company_id INTEGER, contact_id INTEGER, deal_id INTEGER, due_at TEXT, done_at TEXT, outcome TEXT DEFAULT '', owner_staff TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT
);
CREATE INDEX IF NOT EXISTS ix_crm_activities ON crm_activities(tenant_id, deal_id, contact_id, company_id);
/* campaigns (lib/campaigns.js): a message to an audience, and each person it was for */
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, channel TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, audience TEXT NOT NULL DEFAULT '{}', purpose TEXT NOT NULL, status TEXT NOT NULL,
  scheduled_at TEXT, started_at TEXT, finished_at TEXT, link_base TEXT DEFAULT '', created_by TEXT DEFAULT '',
  sent INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_campaigns ON campaigns(tenant_id, status);
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, campaign_id INTEGER NOT NULL, address TEXT NOT NULL, name TEXT DEFAULT '',
  owner TEXT DEFAULT '', token TEXT NOT NULL UNIQUE, status TEXT NOT NULL, reason TEXT DEFAULT '', claimed_at TEXT, sent_at TEXT, unsubscribed_at TEXT,
  opened_at TEXT, clicked_at TEXT, opens INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,   /* counted by lib/campaigns.js track */
  UNIQUE (campaign_id, address)
);
CREATE INDEX IF NOT EXISTS ix_campaign_recipients ON campaign_recipients(campaign_id, status);
/* journeys (lib/journeys.js): messages a store sends on their own when something happens, step by step;
   who is in each and where, and every message sent with its opens and clicks */
CREATE TABLE IF NOT EXISTS journeys (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, trigger_on TEXT NOT NULL,
  steps TEXT NOT NULL DEFAULT '[]', exit_on TEXT NOT NULL DEFAULT '[]', reenter INTEGER NOT NULL DEFAULT 0, segment TEXT DEFAULT '',
  purpose TEXT NOT NULL, status TEXT NOT NULL, link_base TEXT DEFAULT '', created_by TEXT DEFAULT '', started_at TEXT, ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_journeys ON journeys(tenant_id, status, trigger_on);
CREATE TABLE IF NOT EXISTS journey_enrolments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, journey_id INTEGER NOT NULL, person TEXT NOT NULL,
  owner TEXT DEFAULT '', email TEXT DEFAULT '', phone TEXT DEFAULT '', name TEXT DEFAULT '', enrol_key TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0, next_at TEXT, status TEXT NOT NULL, reason TEXT DEFAULT '', source TEXT DEFAULT '',
  entered_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (journey_id, person, enrol_key)
);
CREATE INDEX IF NOT EXISTS ix_journey_enrolments ON journey_enrolments(tenant_id, status, next_at);
CREATE INDEX IF NOT EXISTS ix_journey_enrolments_person ON journey_enrolments(tenant_id, person);
CREATE TABLE IF NOT EXISTS journey_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, journey_id INTEGER NOT NULL, enrolment_id INTEGER NOT NULL, step INTEGER NOT NULL,
  channel TEXT NOT NULL, person TEXT NOT NULL, address TEXT DEFAULT '', token TEXT NOT NULL UNIQUE, links TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL, reason TEXT DEFAULT '', sent_at TEXT, opened_at TEXT, clicked_at TEXT, opens INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
  unsubscribed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_journey_messages ON journey_messages(journey_id, step);
CREATE INDEX IF NOT EXISTS ix_journey_messages_person ON journey_messages(tenant_id, person, sent_at);
/* recommendations (lib/recommendations.js): products viewed or bought together (pairs, both ways round,
   with a weight that fades from its time and how many times they were seen together), how often each is viewed or bought on its own, a shelf click
   remembered until an order or the attribution window, each shelf by day, and each rebuild of the
   purchase pairs. Pairs and counts name no person. */
CREATE TABLE IF NOT EXISTS rec_pairs (
  tenant_id INTEGER NOT NULL, kind TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, weight REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, kind, a, b)
);
CREATE INDEX IF NOT EXISTS ix_rec_pairs ON rec_pairs(tenant_id, kind, a, weight);
CREATE TABLE IF NOT EXISTS rec_items (
  tenant_id INTEGER NOT NULL, kind TEXT NOT NULL, product_id TEXT NOT NULL, weight REAL NOT NULL DEFAULT 0, at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, kind, product_id)
);
CREATE INDEX IF NOT EXISTS ix_rec_items ON rec_items(tenant_id, kind, weight);
CREATE TABLE IF NOT EXISTS rec_clicks (
  tenant_id INTEGER NOT NULL, owner TEXT NOT NULL, product_id TEXT NOT NULL, slot TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, owner, product_id)
);
CREATE TABLE IF NOT EXISTS rec_stats (
  tenant_id INTEGER NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 0, clicked INTEGER NOT NULL DEFAULT 0,
  bought INTEGER NOT NULL DEFAULT 0, revenue REAL NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day, slot)
);
CREATE TABLE IF NOT EXISTS rec_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, at TEXT NOT NULL, orders INTEGER NOT NULL DEFAULT 0,
  pairs INTEGER NOT NULL DEFAULT 0, products INTEGER NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_rec_runs ON rec_runs(tenant_id, id);
/* more than one server (lib/cluster.js): the servers alive, the leases held (a job on a clock, a lock
   across servers), the counters a server raises when it drops a cache, the shared keyring (sealed
   with the key every server is given), and sign-in failures counted for every server at once. Times
   are milliseconds. */
CREATE TABLE IF NOT EXISTS cluster_nodes (
  id TEXT PRIMARY KEY, host TEXT NOT NULL DEFAULT '', pid INTEGER NOT NULL DEFAULT 0, version TEXT NOT NULL DEFAULT '',
  started_at INTEGER NOT NULL, seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cluster_leases (
  name TEXT PRIMARY KEY, holder TEXT NOT NULL, until INTEGER NOT NULL, taken_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cluster_epochs (
  name TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cluster_keyring (
  id INTEGER PRIMARY KEY, sealed TEXT NOT NULL, current TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, until INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
);
/* consultancy (lib/consulting.js): the rates a project sets for its people, timesheets (one person
   and one week) and their entries, expense claims, invoices to clients billed by time, proposals, and the
   resource plan */
CREATE TABLE IF NOT EXISTS project_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, project_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, rate REAL NOT NULL,
  UNIQUE (project_id, employee_id)
);
CREATE TABLE IF NOT EXISTS timesheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, employee_id INTEGER NOT NULL, week TEXT NOT NULL, status TEXT NOT NULL,
  hours REAL NOT NULL DEFAULT 0, billable_hours REAL NOT NULL DEFAULT 0, submitted_by TEXT DEFAULT '', submitted_at TEXT, approved_by TEXT DEFAULT '', approved_at TEXT,
  rejected_reason TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, employee_id, week), UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_timesheets ON timesheets(tenant_id, status, week);
CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, timesheet_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, project_id INTEGER NOT NULL,
  task_id INTEGER, date TEXT NOT NULL, hours REAL NOT NULL, billable INTEGER NOT NULL DEFAULT 0, note TEXT DEFAULT '',
  rate REAL, cost_rate REAL, currency TEXT DEFAULT '', invoice_id INTEGER
);
CREATE INDEX IF NOT EXISTS ix_time_entries ON time_entries(tenant_id, project_id, invoice_id);
CREATE INDEX IF NOT EXISTS ix_time_entries_sheet ON time_entries(timesheet_id);
CREATE TABLE IF NOT EXISTS expense_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, employee_id INTEGER NOT NULL, project_id INTEGER,
  date TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, billable INTEGER NOT NULL DEFAULT 0,
  receipt_ref TEXT DEFAULT '', status TEXT NOT NULL, submitted_by TEXT DEFAULT '', submitted_at TEXT, approved_by TEXT DEFAULT '', approved_at TEXT,
  rejected_reason TEXT DEFAULT '', paid_at TEXT, invoice_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_expense_claims ON expense_claims(tenant_id, status, project_id);
CREATE TABLE IF NOT EXISTS client_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, project_id INTEGER NOT NULL, company_id INTEGER, currency TEXT NOT NULL,
  period_to TEXT, fees REAL NOT NULL DEFAULT 0, expenses REAL NOT NULL DEFAULT 0, tax_pct REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, gross REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL, issued_at TEXT, due_at TEXT, paid_at TEXT, voided_at TEXT, void_reason TEXT DEFAULT '', sent_to TEXT DEFAULT '', note TEXT DEFAULT '',
  created_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_client_invoices ON client_invoices(tenant_id, project_id, status);
CREATE TABLE IF NOT EXISTS client_invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, kind TEXT NOT NULL, description TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1,
  rate REAL NOT NULL DEFAULT 0, amount REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_client_invoice_lines ON client_invoice_lines(invoice_id);
CREATE TABLE IF NOT EXISTS proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, deal_id INTEGER, company_id INTEGER, contact_id INTEGER,
  title TEXT NOT NULL, intro TEXT DEFAULT '', currency TEXT NOT NULL, billing TEXT NOT NULL, lines TEXT NOT NULL DEFAULT '[]',
  net REAL NOT NULL DEFAULT 0, tax_pct REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, valid_until TEXT,
  status TEXT NOT NULL, token TEXT UNIQUE, sent_at TEXT, sent_to TEXT DEFAULT '', answered_at TEXT, answered_by TEXT DEFAULT '', decline_reason TEXT DEFAULT '',
  project_id INTEGER, created_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT,
  UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_proposals ON proposals(tenant_id, status, deal_id);
CREATE TABLE IF NOT EXISTS resource_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, project_id INTEGER NOT NULL, week TEXT NOT NULL, hours REAL NOT NULL,
  UNIQUE (tenant_id, employee_id, project_id, week)
);
CREATE INDEX IF NOT EXISTS ix_resource_allocations ON resource_allocations(tenant_id, week);
/* leave (lib/leave.js): requests for time away and any allowance set for one person and year */
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, employee_id INTEGER NOT NULL, type TEXT NOT NULL,
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, half_day INTEGER NOT NULL DEFAULT 0, days REAL NOT NULL, reason TEXT DEFAULT '', status TEXT NOT NULL,
  submitted_by TEXT DEFAULT '', decided_by TEXT DEFAULT '', decided_at TEXT, decision_note TEXT DEFAULT '', cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_leave_requests ON leave_requests(tenant_id, employee_id, status, from_date);
CREATE TABLE IF NOT EXISTS leave_allowances (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, year INTEGER NOT NULL, type TEXT NOT NULL, days REAL NOT NULL,
  UNIQUE (tenant_id, employee_id, year, type)
);
/* fixed assets (lib/assets.js): the register, and each month of depreciation posted for an asset */
CREATE TABLE IF NOT EXISTS fixed_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, method TEXT NOT NULL,
  currency TEXT NOT NULL, cost REAL NOT NULL, residual REAL NOT NULL DEFAULT 0, life_months INTEGER NOT NULL, acquired_on TEXT NOT NULL, in_service TEXT NOT NULL,
  paid_from TEXT NOT NULL, supplier_id INTEGER, serial TEXT DEFAULT '', location TEXT DEFAULT '', accumulated REAL NOT NULL DEFAULT 0, last_period TEXT,
  status TEXT NOT NULL, disposed_at TEXT, disposal_date TEXT, proceeds REAL, disposal_reason TEXT DEFAULT '', created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_fixed_assets ON fixed_assets(tenant_id, status);
CREATE TABLE IF NOT EXISTS depreciation_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, asset_id INTEGER NOT NULL, period TEXT NOT NULL, amount REAL NOT NULL, journal_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (asset_id, period)
);
/* budgets (lib/budgets.js): a plan for a year per account of the books, month by month */
CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, year INTEGER NOT NULL, currency TEXT NOT NULL,
  status TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, note TEXT DEFAULT '', created_by TEXT DEFAULT '', approved_by TEXT DEFAULT '', approved_at TEXT, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), uid TEXT, UNIQUE (tenant_id, ref)
);
CREATE INDEX IF NOT EXISTS ix_budgets ON budgets(tenant_id, year, status);
CREATE TABLE IF NOT EXISTS budget_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, budget_id INTEGER NOT NULL, account TEXT NOT NULL, month INTEGER NOT NULL, amount REAL NOT NULL,
  UNIQUE (budget_id, account, month)
);
/* material requirements planning (lib/mrp.js): bills of materials, planning settings per item, the
   master schedule, and each run with what it suggests making and buying */
CREATE TABLE IF NOT EXISTS boms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, component_id TEXT NOT NULL, qty REAL NOT NULL, scrap_pct REAL NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, product_id, component_id)
);
CREATE TABLE IF NOT EXISTS mrp_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, lead_days INTEGER, safety_stock INTEGER NOT NULL DEFAULT 0, min_lot INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, product_id)
);
CREATE TABLE IF NOT EXISTS mrp_demand (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL, due_date TEXT NOT NULL, note TEXT DEFAULT '',
  created_by TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_mrp_demand ON mrp_demand(tenant_id, due_date);
CREATE TABLE IF NOT EXISTS mrp_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, ref TEXT NOT NULL, horizon_days INTEGER NOT NULL, through TEXT NOT NULL,
  suggestions INTEGER NOT NULL DEFAULT 0, late INTEGER NOT NULL DEFAULT 0, ran_by TEXT DEFAULT '', ran_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (tenant_id, ref)
);
CREATE TABLE IF NOT EXISTS mrp_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, run_id INTEGER NOT NULL, product_id TEXT NOT NULL, action TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL, gross INTEGER NOT NULL DEFAULT 0, available INTEGER NOT NULL DEFAULT 0, incoming INTEGER NOT NULL DEFAULT 0, safety INTEGER NOT NULL DEFAULT 0,
  need_by TEXT, order_by TEXT, late INTEGER NOT NULL DEFAULT 0, supplier_id INTEGER, unit_cost REAL, status TEXT NOT NULL, made_ref TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_mrp_suggestions ON mrp_suggestions(tenant_id, run_id, status);
CREATE TABLE IF NOT EXISTS work_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  ref TEXT NOT NULL UNIQUE,
  product_id TEXT, sku_id INTEGER,
  qty INTEGER NOT NULL DEFAULT 1, completed_qty INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'planned',     /* planned → released → in_progress → done | scrapped */
  bom TEXT DEFAULT '{}',                        /* the bill of materials, data not code */
  unit_cost REAL NOT NULL DEFAULT 0,
  planned_start TEXT, planned_end TEXT,
  started_at TEXT, completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_wo ON work_orders(tenant_id, status);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  code TEXT NOT NULL, name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planning',    /* planning | active | on_hold | done | cancelled */
  owner TEXT, client TEXT DEFAULT '',
  budget REAL NOT NULL DEFAULT 0, spent REAL NOT NULL DEFAULT 0,
  start_date TEXT, due_date TEXT, completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  company_id INTEGER, deal_id INTEGER, proposal_id INTEGER,   /* the client (crm_companies) and how it was won (lib/consulting.js) */
  billing TEXT NOT NULL DEFAULT 'non_billable', currency TEXT DEFAULT '', bill_rate REAL NOT NULL DEFAULT 0, tax_pct REAL NOT NULL DEFAULT 0, uid TEXT,
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS ix_projects ON projects(tenant_id, status);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, project_id INTEGER,
  title TEXT NOT NULL, description TEXT DEFAULT '',
  assignee TEXT, status TEXT NOT NULL DEFAULT 'todo',    /* todo | in_progress | review | done */
  priority TEXT NOT NULL DEFAULT 'normal',              /* low | normal | high | urgent */
  estimate_hours REAL DEFAULT 0, logged_hours REAL DEFAULT 0,
  due_date TEXT, completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_tasks ON tasks(tenant_id, project_id, status);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                          /* purchase_request | work_order | payroll | custom */
  ref_id INTEGER NOT NULL, ref TEXT DEFAULT '',
  requester TEXT, approver TEXT,
  status TEXT NOT NULL DEFAULT 'pending',      /* pending | approved | rejected */
  level INTEGER NOT NULL DEFAULT 1,
  note TEXT DEFAULT '',
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_approvals ON approvals(tenant_id, status, kind);
`);

/* ---------- column migrations for the parity layer (idempotent) ---------- */
if (!USE_PG) {
  addColumn("attribute_defs", "category TEXT DEFAULT ''");   /* platform attribute registry groups by category; the table only had grp */
  /* each capability atom now declares the console sections it lights. A database that
     predates the column gets the default empty list, then capabilities.seed()'s stamp
     self-heals the declaration onto every row nobody has edited. */
  addColumn("platform_capabilities", "sections TEXT NOT NULL DEFAULT '[]'");
  /* a preset declares the catalogue content a store registered from it opens with —
     data on the preset row, so an operator's own archetype can carry content too */
  addColumn("capability_presets", "universes TEXT");
  addColumn("option_follow_ups", "rounds INTEGER NOT NULL DEFAULT 0");
  /* the composition ledger is one row per capability now: deduplicate any rows an
     earlier release appended (recomposition used to INSERT every time) before the
     UNIQUE index makes the duplicates a hard error on the next compose */
  try {
    db.exec("DELETE FROM composition_ledger WHERE id NOT IN (SELECT MIN(id) FROM composition_ledger GROUP BY key)");
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_composition_key ON composition_ledger(key)");
  } catch (e) { require("./logger.js").failed("lib/db.js", e); }
for (const col of ["uid TEXT", "code TEXT", "kind TEXT DEFAULT 'dark_store'",
  "lat REAL", "lng REAL", "service_radius_km REAL DEFAULT 3.0",
  "promise_minutes INTEGER DEFAULT 10", "prep_minutes INTEGER DEFAULT 4",
  "min_order REAL DEFAULT 0", "delivery_fee REAL DEFAULT 0",
  "service_pincodes TEXT DEFAULT '[]'", "service_days TEXT DEFAULT '[]'",
  "deleted_at TEXT"]) addColumn("dark_stores", col);
for (const col of ["kind TEXT DEFAULT 'warehouse'", "lat REAL", "lng REAL",
  "service_radius_km REAL", "promise_minutes INTEGER", "pincode TEXT",
  "city TEXT", "deleted_at TEXT"]) addColumn("warehouses", col);
for (const col of ["store_id INTEGER", "slot_id INTEGER", "promise_minutes INTEGER",
  "delivery_kind TEXT DEFAULT 'standard'", "cancel_reason TEXT",
  "seller_id INTEGER", "escrow_ref TEXT", "invoice_ref TEXT",
  "gift_wrap INTEGER DEFAULT 0", "gift_message TEXT"]) addColumn("orders", col);
for (const col of ["onboarding_status TEXT DEFAULT 'pending'", "verified INTEGER DEFAULT 0",
  "rating REAL DEFAULT 0", "tier TEXT DEFAULT 'standard'", "health_score REAL DEFAULT 0",
  "deleted_at TEXT"]) addColumn("sellers", col);
for (const col of ["slot_id INTEGER", "store_id INTEGER",
  "gift_wrap INTEGER DEFAULT 0"]) addColumn("cart_items", col);
for (const col of ["moq INTEGER DEFAULT 1", "compare_enabled INTEGER DEFAULT 1",
  "gift_wrap INTEGER DEFAULT 1"]) addColumn("products", col);
for (const col of ["kyc_status TEXT DEFAULT 'unverified'", "bnpl_eligible INTEGER DEFAULT 0",
  "loyalty_points INTEGER DEFAULT 0"]) addColumn("users", col);
}

/* column migrations for existing DBs (SQLite source only; the PG schema is migrated) */
if (!USE_PG) {
addColumn("platform_capabilities", "edited INTEGER DEFAULT 0");
addColumn("tenants", "mode TEXT NOT NULL DEFAULT 'marketplace'");
addColumn("orders", "contexts TEXT DEFAULT '{}'");
/* consultancy (lib/consulting.js): a project's client and billing, a person's rates and week */
for (const col of ["company_id INTEGER", "deal_id INTEGER", "proposal_id INTEGER", "billing TEXT NOT NULL DEFAULT 'non_billable'", "currency TEXT DEFAULT ''", "bill_rate REAL NOT NULL DEFAULT 0", "tax_pct REAL NOT NULL DEFAULT 0", "uid TEXT"]) addColumn("projects", col);
for (const col of ["bill_rate REAL NOT NULL DEFAULT 0", "cost_rate REAL NOT NULL DEFAULT 0", "capacity_hours REAL"]) addColumn("employees", col);
/* trips (lib/trips.js): the rider, seats, pool, booking, tip, share and payout of a ride; the position and ratings of a driver */
for (const col of ["user_id INTEGER", "seats INTEGER NOT NULL DEFAULT 1", "pool_id INTEGER", "schedule_id INTEGER", "tip REAL NOT NULL DEFAULT 0", "take REAL NOT NULL DEFAULT 0", "payout_id INTEGER", "share_token TEXT", "share_until TEXT"]) addColumn("rides", col);
for (const col of ["last_lat REAL", "last_lng REAL", "last_at TEXT", "rating_count INTEGER NOT NULL DEFAULT 0", "review INTEGER NOT NULL DEFAULT 0"]) addColumn("drivers", col);
/* campaigns (lib/campaigns.js): opens and clicks of each message */
for (const col of ["opened_at TEXT", "clicked_at TEXT", "opens INTEGER NOT NULL DEFAULT 0", "clicks INTEGER NOT NULL DEFAULT 0"]) addColumn("campaign_recipients", col);
/* on the new columns, once they exist (an older install gains them just above) */
db.exec("CREATE INDEX IF NOT EXISTS ix_rides_user ON rides(tenant_id, user_id, requested_at); CREATE INDEX IF NOT EXISTS ix_rides_share ON rides(share_token);");
addColumn("tenant_state", "coupon TEXT DEFAULT ''");
/* the place a visit says it is in and the currency it chose (lib/local-currency.js) */
for (const col of ["place TEXT DEFAULT ''", "currency TEXT DEFAULT ''"]) addColumn("tenant_state", col);
addColumn("tenants", "industries TEXT DEFAULT '[]'");
addColumn("tenants", "profile TEXT DEFAULT '{}'");
/* a store's country is not a column: it is its jurisdiction among the places it serves, on the
   kernel (lib/stores.js). An older install keeps the column it had; nothing reads it. */
for (const c of ["users.kdf_version TEXT DEFAULT 'v1'", "users.pwd_history TEXT DEFAULT '[]'", "platform_admins.kdf_version TEXT DEFAULT 'v1'", "platform_admins.role TEXT", "platform_admins.perms TEXT DEFAULT '{}'", "sessions.csrf TEXT", "sessions.auth_at TEXT", "audit_log.prev_hash TEXT", "audit_log.hash TEXT"]) {
  const [tb, col] = c.split("."); addColumn(tb, col);
}
addColumn("orders", "currency TEXT DEFAULT ''");
/* the currencies a provider charges in; an empty list is any (lib/registry.js providerDefs) */
addColumn("provider_defs", "currencies TEXT DEFAULT '[]'");
/* a variant's own tax rule (class, rate or exempt), over its product's */
addColumn("skus", "tax_rule TEXT DEFAULT '{}'");
/* what was decided about a returned item (lib/logistics.js returnDisposition) is kept on the return */
addColumn("returns", "note TEXT DEFAULT '{}'");
addColumn("orders", "fx REAL DEFAULT 1");
for (const col of ["type TEXT DEFAULT 'physical'", "node_id INTEGER", "lifecycle TEXT DEFAULT 'published'", "identity TEXT DEFAULT '{}'", "attrs TEXT DEFAULT '{}'", "vertical TEXT DEFAULT '{}'", "media TEXT DEFAULT '[]'", "seo TEXT DEFAULT '{}'", "tax_rule TEXT DEFAULT '{}'", "geo_rules TEXT DEFAULT '[]'", "pricing_rules TEXT DEFAULT '[]'", "logistics TEXT DEFAULT '{}'", "packaging TEXT DEFAULT '[]'", "docs TEXT DEFAULT '[]'", "supplier_id INTEGER", "uom TEXT DEFAULT '{\"unit\":\"ea\"}'", "tax_profile TEXT DEFAULT ''", "invoice_profile TEXT DEFAULT ''", "payment_profiles TEXT DEFAULT '[]'", "source_universe TEXT", "source_kind TEXT DEFAULT 'seed'", "source_global_id TEXT"]) {
  addColumn("products", col);
}
/* a store's import of a platform global product is provenance-linked back to its origin,
   so re-import is idempotent and an operator can see which listings the platform supplies */
try { db.exec("CREATE INDEX IF NOT EXISTS ix_products_source_global ON products(tenant_id, source_global_id)"); } catch (e) { require("./logger.js").failed("lib/db.js", e); }
addColumn("skus", "group_id INTEGER");
addColumn("cart_items", "sku_id INTEGER");
/* a product may sit in a bag more than once, each line with its own terms — chosen options, a
   negotiated or won price, a booking, a group-buy place (lib/lineterms.js). The key grew from
   (owner, product) to (owner, product, line): a bag from before is rebuilt once, every column
   it had carried across, a plain line keeping line ''. SQLite only — a Postgres install is
   created from the schema above. */
if (!USE_PG) {
  const have = db.prepare("PRAGMA table_info(cart_items)").all().map(c => c.name);
  const LINE_COLUMNS = { line: true, terms: true };
  if (Object.keys(LINE_COLUMNS).some(c => !have.includes(c))) {
    const extra = have.filter(c => !["owner", "product_id", "qty", "sku_id", "added_at"].includes(c));
    const types = Object.fromEntries(db.prepare("PRAGMA table_info(cart_items)").all().map(c => [c.name, (c.type || "TEXT") + (c.dflt_value != null ? " DEFAULT " + c.dflt_value : "")]));
    try {
      db.exec("BEGIN");
      db.exec("CREATE TABLE cart_items_v2 (owner TEXT NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, sku_id INTEGER, line TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '{}', added_at TEXT NOT NULL DEFAULT (datetime('now'))" +
        extra.map(c => ", " + c + " " + types[c]).join("") + ", PRIMARY KEY (owner, product_id, line))");
      const cols = ["owner", "product_id", "qty", "sku_id", "added_at"].concat(extra).join(",");
      db.exec("INSERT INTO cart_items_v2(" + cols + ") SELECT " + cols + " FROM cart_items");
      db.exec("DROP TABLE cart_items");
      db.exec("ALTER TABLE cart_items_v2 RENAME TO cart_items");
      db.exec("COMMIT");
    } catch (e) { try { db.exec("ROLLBACK"); } catch (x) { require("./logger.js").failed("lib/db.js", x); } console.error("cart lines migration failed:", e.message); }
  }
}
addColumn("order_items", "terms TEXT DEFAULT '{}'");
addColumn("media_sessions", "shortfall REAL NOT NULL DEFAULT 0");
addColumn("trials", "notified_short INTEGER NOT NULL DEFAULT 0");
/* a posted journal and its postings are never changed or removed: corrections are linked reversals */
if (!USE_PG) for (const t of ["ledger_journals", "ledger_postings"]) for (const what of ["UPDATE", "DELETE"])
  try { db.exec(`CREATE TRIGGER IF NOT EXISTS ${t}_no_${what.toLowerCase()} BEFORE ${what} ON ${t} BEGIN SELECT RAISE(ABORT, 'posted ledger records are immutable'); END`); } catch (e) { require("./logger.js").failed("lib/db.js", e); }
addColumn("sellers", "owner TEXT");   /* a shopper who sells (lib/listings.js) */
addColumn("provider_defs", "spec TEXT DEFAULT '{}'");
addColumn("audit_log", "trace_id TEXT");
addColumn("orders", "trace_id TEXT");
addColumn("invoices", "trace_id TEXT");
/* an option value's declared extras (a plan's months), for installs that predate them */
addColumn("option_values", "extra TEXT NOT NULL DEFAULT '{}'");
/* an order keeps the fees and tip it was charged (lib/charges.js) */
addColumn("orders", "charges TEXT NOT NULL DEFAULT '[]'");
addColumn("entity_meta", "ref_uid TEXT");
/* registry lists became the source of truth (upserted, no longer INSERT OR IGNORE);
   existing DBs need the provenance column so a console edit is never clobbered by a boot */
addColumn("meta_lists", "seeded_from TEXT");
addColumn("meta_lists", "edited INTEGER DEFAULT 0");
/* a provider declared global ("*") must stay linked to countries added after the first
   boot; the declaration is data now, so reconciliation can re-derive the fan-out without
   re-reading the seed constants (an operator's own provider_defs row carries its own truth) */
addColumn("provider_defs", "global INTEGER DEFAULT 0");
/* §395 repair: canonical reports duplicated once per boot on every DB created before the
   sentinel index existed (INSERT OR IGNORE cannot dedupe a NULL tenant_id). Collapse to
   one row per (tenant, key), keeping the oldest id — the platform template is the first
   insert, so its widgets/ordering are the ones preserved. Safe to re-run: after the first
   pass there is nothing to delete. */
try { db.exec("DELETE FROM reports WHERE id NOT IN (SELECT MIN(id) FROM reports GROUP BY ifnull(tenant_id, 0), key)"); } catch (e) { require("./logger.js").failed("lib/db.js", e); }
addColumn("users", "staff_role TEXT DEFAULT 'owner'");
addColumn("users", "perms TEXT DEFAULT '{}'");
addColumn("users", "last_login TEXT");
addColumn("users", "disabled INTEGER DEFAULT 0");
/* password reset: only the SHA-256 of the emailed token is stored, so a read of this table
   (a backup, a support query) cannot be replayed as a reset */
db.exec(`CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, used_at TEXT, ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
db.exec("CREATE INDEX IF NOT EXISTS ix_pwreset_user ON password_resets(user_id, created_at)");
/* a live payment keeps the provider's own payment id (Stripe's payment_intent behind a
   Checkout session) — the id a refund is issued against */
addColumn("payments", "provider_payment_id TEXT");
addColumn("payments", "live INTEGER DEFAULT 0");
/* the second factor of those who run a platform or a store (lib/mfa.js); a session keeps when ITS
   sign-in was confirmed. An email address is confirmed through a link sent to it. */
db.exec(`CREATE TABLE IF NOT EXISTS mfa_factors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, subject_id INTEGER NOT NULL,
  secret TEXT, pending TEXT, active INTEGER NOT NULL DEFAULT 0, last_step INTEGER NOT NULL DEFAULT 0,
  recovery TEXT NOT NULL DEFAULT '[]', confirmed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(scope, subject_id))`);
for (const [t, c] of [["sessions", "mfa_at TEXT"], ["platform_sessions", "mfa_at TEXT"], ["users", "email_verified_at TEXT"], ["users", "lang TEXT"]]) addColumn(t, c);
/* the addresses a store answers at, proven by a DNS record (lib/store-domains.js) */
db.exec(`CREATE TABLE IF NOT EXISTS store_domains (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, host TEXT NOT NULL, token TEXT NOT NULL,
  verified_at TEXT, is_primary INTEGER NOT NULL DEFAULT 0, checked_at TEXT, failing_since TEXT, error TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(tenant_id, host))`);
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_store_domains_host ON store_domains(host) WHERE verified_at IS NOT NULL");
db.exec(`CREATE TABLE IF NOT EXISTS email_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, user_id INTEGER NOT NULL, email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
/* refunds: what has been given back of each payment (lib/refunds.js), each refund its own row */
addColumn("payments", "refunded REAL DEFAULT 0");
db.exec(`CREATE TABLE IF NOT EXISTS payment_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, payment_id INTEGER NOT NULL, order_id INTEGER,
  amount REAL NOT NULL, currency TEXT DEFAULT '', reason TEXT DEFAULT '', actor TEXT DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0, gateway_ref TEXT DEFAULT '', error TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
db.exec("CREATE INDEX IF NOT EXISTS ix_payment_refunds_order ON payment_refunds(tenant_id, order_id)");
/* delivery slots, serviceable areas, size guides and pre-orders: each its own engine (lib/) */
db.exec(`CREATE TABLE IF NOT EXISTS delivery_windows (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, weekday INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 0, fee REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`);
db.exec(`CREATE TABLE IF NOT EXISTS delivery_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL UNIQUE, window_id INTEGER NOT NULL,
  day TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, fee REAL NOT NULL DEFAULT 0)`);
db.exec("CREATE INDEX IF NOT EXISTS ix_delivery_bookings_day ON delivery_bookings(tenant_id, window_id, day)");
db.exec(`CREATE TABLE IF NOT EXISTS serviceable_areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT NOT NULL, postcodes TEXT NOT NULL,
  fee REAL NOT NULL DEFAULT 0, extra_days INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`);
db.exec(`CREATE TABLE IF NOT EXISTS size_guides (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL, target TEXT NOT NULL,
  rows TEXT NOT NULL, note TEXT NOT NULL DEFAULT '')`);
db.exec(`CREATE TABLE IF NOT EXISTS preorders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, ships_on TEXT NOT NULL,
  max_qty INTEGER NOT NULL, taken INTEGER NOT NULL DEFAULT 0, UNIQUE(tenant_id, product_id))`);
/* shopper features (lib/features.js): the rows a store keeps for each, and what is made of it */
db.exec(`CREATE TABLE IF NOT EXISTS feature_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, feature TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}')`);
db.exec("CREATE INDEX IF NOT EXISTS ix_feature_rows ON feature_rows(tenant_id, feature)");
db.exec(`CREATE TABLE IF NOT EXISTS feature_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, feature TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
db.exec("CREATE INDEX IF NOT EXISTS ix_feature_records ON feature_records(tenant_id, feature, about)");
db.exec("CREATE INDEX IF NOT EXISTS ix_feature_records_owner ON feature_records(tenant_id, feature, owner)");
db.exec(`CREATE TABLE IF NOT EXISTS seat_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, product_id TEXT NOT NULL, seat TEXT NOT NULL, owner TEXT NOT NULL,
  order_id INTEGER, held_until INTEGER NOT NULL DEFAULT 0, UNIQUE(tenant_id, product_id, seat))`);
/* stock: what each order took off the shelf and how much of it has gone back (lib/stock.js) */
db.exec(`CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, order_id INTEGER NOT NULL, product_id TEXT NOT NULL,
  sku_id INTEGER, qty INTEGER NOT NULL, returned INTEGER NOT NULL DEFAULT 0, promised INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
addColumn("stock_moves", "promised INTEGER NOT NULL DEFAULT 0");
db.exec("CREATE INDEX IF NOT EXISTS ix_stock_moves_order ON stock_moves(tenant_id, order_id)");
/* each store's invoice and credit-note numbers, one unbroken series a fiscal year (lib/invoices.js) */
db.exec("CREATE TABLE IF NOT EXISTS invoice_series (tenant_id INTEGER NOT NULL, series TEXT NOT NULL, next INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (tenant_id, series))");
for (const col of ["delivered_at TEXT", "gift_returned REAL DEFAULT 0", "email TEXT DEFAULT ''", "country TEXT DEFAULT ''", "buyer_tax_id TEXT DEFAULT ''", "lang TEXT DEFAULT ''"]) addColumn("orders", col);
db.exec("CREATE INDEX IF NOT EXISTS ix_payments_ref ON payments(gateway, txn_ref)");
addColumn("tenants", "region TEXT DEFAULT 'global'");
/* a unit of value's class and whether it settles (lib/seed/value.json) */
addColumn("currencies", "class TEXT");
addColumn("currencies", "settleable INTEGER DEFAULT 1");
addColumn("tenants", "sso_provider TEXT DEFAULT ''");
addColumn("tenants", "cdn TEXT DEFAULT ''");
for (const c of ["mode TEXT DEFAULT 'saml'", "issuer TEXT DEFAULT ''", "client_id TEXT DEFAULT ''", "client_secret TEXT DEFAULT ''", "redirect_uri TEXT DEFAULT ''", "scope TEXT DEFAULT 'openid email profile'", "auto_provision INTEGER DEFAULT 0", "default_role TEXT DEFAULT 'manager'"]) {
  addColumn("sso_connections", c);
}
addColumn("webhook_deliveries", "subject_uid TEXT");
/* UGC: rich reviews (helpfulness votes, seller replies, moderation state, media) */
for (const col of ["votes_helpful INTEGER DEFAULT 0", "votes_total INTEGER DEFAULT 0", "state TEXT DEFAULT 'approved'", "media TEXT DEFAULT '[]'"]) {
  addColumn("reviews", col);
}
try { db.exec("UPDATE reviews SET state='approved' WHERE state IS NULL OR state=''"); } catch (e) { require("./logger.js").failed("lib/db.js", e); }
/* governance: soft-delete column on content tables (idempotent; drives Trash + retention) */
for (const t of ["products", "offers", "coupons", "suppliers", "product_suppliers", "contracts", "tenders", "compliance_records", "serialized_items", "variant_groups", "localizations", "reviews", "orders", "warehouses", "departments", "attribute_defs", "taxonomy", "sellers", "home_banners", "home_cards", "returns"]) {
  addColumn(t, "deleted_at TEXT");
}
/* promotions exists only on installs older than the offers domain: lib/offers.js portPromotions()
   reads its live rows (deleted_at IS NULL) into offers, then drops it */
if (tableExists("promotions")) addColumn("promotions", "deleted_at TEXT");
addColumn("order_items", "sku_id INTEGER");
for (const col of ["credits REAL DEFAULT 0", "offer_type TEXT DEFAULT ''", "status TEXT DEFAULT 'redeemed'", "meta TEXT DEFAULT '{}'"]) addColumn("coupon_redemptions", col);
/* GOIP Ω∞ constitutional columns on the value-exchange record (idempotent; self-heals on upgrade) */
for (const col of ["domain TEXT DEFAULT 'incentive'", "benefit TEXT DEFAULT ''", "reality TEXT DEFAULT 'any'", "economic_unit TEXT DEFAULT ''",
  "temporal_spec TEXT DEFAULT '{}'", "spatial_spec TEXT DEFAULT '{}'", "conditions TEXT DEFAULT '{}'", "distribution TEXT DEFAULT '[]'",
  "attribution_model TEXT DEFAULT 'last_touch'", "funding TEXT DEFAULT '{}'", "governance TEXT DEFAULT '{}'", "campaign TEXT DEFAULT ''",
  "version INTEGER DEFAULT 1", "parent_id INTEGER"]) addColumn("offers", col);
addColumn("coupon_redemptions", "settlement_id INTEGER");
addColumn("coupon_redemptions", "unit TEXT DEFAULT ''");
}

/* ---------------- universal unique ids (SQLite triggers; PG uses gen_random_uuid defaults) ---------------- */
if (!USE_PG) require("./uid.js").ensureUids(db, { tableExists, addColumn });

/* ---------------- relationships ---------------- */
function addLink(tenantId, type, fromEntity, fromUid, toEntity, toUid, meta) {
  if (!fromUid || !toUid) return null;
  const r = run("INSERT INTO links(tenant_id,type,from_entity,from_uid,to_entity,to_uid,meta) VALUES(?,?,?,?,?,?,?)",
    tenantId, type, fromEntity, fromUid, toEntity, toUid, JSON.stringify(meta || {}));
  return Number(r.lastInsertRowid);
}
/* the product→product projection the storefront reads, materialised from the primitive for
   one store. Idempotent: INSERT OR IGNORE only, so a warm DB writes nothing and an operator's
   projection row is never clobbered. This is the write-time half of reconcileLinks (which is
   the boot-time, all-stores half) — the seed calls it per product so an edge is live in the
   catalogue the moment it is written, without waiting for a restart. */
function resolveLinks(tenantId) {
  let inserted = 0;
  const uidToId = new Map(all("SELECT uid, id FROM products WHERE tenant_id=? AND uid IS NOT NULL", tenantId).map(r => [r.uid, r.id]));
  for (const l of all("SELECT type, from_uid, to_uid FROM links WHERE from_entity='product' AND to_entity='product' AND (tenant_id=? OR tenant_id IS NULL)", tenantId)) {
    const fromId = uidToId.get(l.from_uid), toId = uidToId.get(l.to_uid);
    if (!fromId || !toId) continue;
    const r = run("INSERT OR IGNORE INTO relationships(tenant_id,from_id,to_id,type) VALUES(?,?,?,?)", tenantId, fromId, toId, l.type);
    if (r.changes) inserted++;
  }
  return inserted;
}

/* ---------------- crypto (delegated to security L3 KDF) ---------------- */
sec.initDb({ get: (s, ...a) => get(s, ...a), run: (s, ...a) => run(s, ...a), all: (s, ...a) => all(s, ...a), readJson });
sec.onRewrap(() => sec.rewrapSecrets(sec.encryptSecret, sec.decryptSecret));
/* L7: backfill the hash chain over pre-existing audit rows */
function seedAuditChain() {
  try { if (get("SELECT COUNT(*) c FROM audit_log WHERE hash IS NOT NULL").c > 0) return; } catch (e) { require("./logger.js").failed("lib/db.js", e); return ; }
  const prev = {};
  for (const row of all("SELECT * FROM audit_log ORDER BY id")) {
    const scope = row.tenant_id == null ? "p" : String(row.tenant_id);
    const payload = { tenant: row.tenant_id, actor: row.actor_name || null, action: row.action, entity: row.entity || null, ref: row.entity_id || null, meta: row.meta, ip: row.ip || "" };
    const prevHash = prev[scope] || "GENESIS";
    const h = sec.chainRow(prevHash, payload);
    run("UPDATE audit_log SET prev_hash=?, hash=? WHERE id=?", prevHash, h, row.id);
    prev[scope] = h;
  }
}
function hashPasswordFor(pw, salt, ver, context) { return sec.kdfHash(pw, salt, ver, context); }
function passwordHistory(pw, saltOld, hashOld, ver, context) { return JSON.stringify([{ salt: saltOld, hash: hashOld, kdf: ver || "v1" }].slice(0, 5)); }
/* async (thread-pool) twins of the credential helpers, for request paths */
async function verifyUserAsync(tenantId, email, pw) {
  const u = get("SELECT * FROM users WHERE tenant_id=? AND email=?", tenantId, String(email).toLowerCase());
  if (!u) { await sec.kdfHashAsync(pw, "00", "v1", ""); return null; }   /* same cost either way: no timing oracle */
  const ver = u.kdf_version || "v1";
  if (!(await sec.kdfVerifyAsync(pw, u.salt, u.hash, ver, ver === "v1" ? "" : email))) return null;
  if (ver !== sec.currentKdf()) {
    const salt = sec.newSalt();
    run("UPDATE users SET salt=?, hash=?, kdf_version=?, pwd_history=? WHERE id=?", salt, await sec.kdfHashAsync(pw, salt, sec.currentKdf(), email), sec.currentKdf(),
      JSON.stringify([{ salt: u.salt, hash: u.hash, kdf: ver }].concat(JSON.parse(u.pwd_history || "[]")).slice(0, 5)), u.id);
    u.upgraded = true;
  }
  return u;
}
async function verifyPlatformAdminAsync(email, pw) {
  const u = get("SELECT * FROM platform_admins WHERE email=?", String(email).toLowerCase());
  if (!u) { await sec.kdfHashAsync(pw, "00", "v1", ""); return null; }
  const ver = u.kdf_version || "v1";
  if (!(await sec.kdfVerifyAsync(pw, u.salt, u.hash, ver, ver === "v1" ? "" : "pa:" + u.email))) return null;
  if (ver !== sec.currentKdf()) { const salt = sec.newSalt(); run("UPDATE platform_admins SET salt=?, hash=?, kdf_version=? WHERE id=?", salt, await sec.kdfHashAsync(pw, salt, sec.currentKdf(), "pa:" + u.email), sec.currentKdf(), u.id); }
  return u;
}
async function newUserAsync(tenantId, name, email, pw, role) {
  const salt = sec.newSalt();
  const ver = sec.currentKdf();
  const hash = await sec.kdfHashAsync(pw, salt, ver, email);
  const r = run("INSERT INTO users(tenant_id,name,email,salt,hash,role,kdf_version,pwd_history) VALUES(?,?,?,?,?,?,?,?)",
    tenantId, name, email.toLowerCase(), salt, hash, role || "customer", ver, JSON.stringify([]));
  return require("./parties.js").created(Number(r.lastInsertRowid));
}
async function setUserPasswordAsync(id, pw, context) {
  const salt = sec.newSalt(); const ver = sec.currentKdf();
  const hash = await sec.kdfHashAsync(pw, salt, ver, context);
  const cur = get("SELECT salt, hash, kdf_version, pwd_history h FROM users WHERE id=?", id) || {};
  let hist = readJson(cur.h || "[]", []);
  if (cur.salt && cur.hash) hist.unshift({ salt: cur.salt, hash: cur.hash, kdf: cur.kdf_version || ver });
  run("UPDATE users SET salt=?, hash=?, kdf_version=?, pwd_history=? WHERE id=?", salt, hash, ver, JSON.stringify(hist.slice(0, 5)), id);
}
async function passwordReusedAsync(tenantId, email, pw) {
  const u = get("SELECT salt, hash, kdf_version, pwd_history FROM users WHERE tenant_id=? AND email=?", tenantId, String(email).toLowerCase());
  if (!u) return false;
  let list = readJson(u.pwd_history || "[]", []);
  for (const h of list) if (await sec.kdfVerifyAsync(pw, h.salt, h.hash, h.kdf, h.kdf === "v1" ? "" : email)) return true;
  return false;
}
function passwordReused(tenantId, email, pw) {
  const u = get("SELECT salt, hash, kdf_version, pwd_history FROM users WHERE tenant_id=? AND email=?", tenantId, String(email).toLowerCase());
  if (!u) return false;
  const list = (() => { return readJson(u.pwd_history || "[]", []); })();
  for (const h of list) if (sec.kdfVerify(pw, h.salt, h.hash, h.kdf, h.kdf === "v1" ? "" : email)) return true;
  return false;
}
function newUser(tenantId, name, email, pw, role) {
  const salt = sec.newSalt();
  const ver = sec.currentKdf();
  const r = run("INSERT INTO users(tenant_id,name,email,salt,hash,role,kdf_version,pwd_history) VALUES(?,?,?,?,?,?,?,?)",
    tenantId, name, email.toLowerCase(), salt, hashPasswordFor(pw, salt, ver, email), role || "customer", ver, JSON.stringify([]));
  return require("./parties.js").created(Number(r.lastInsertRowid));
}
function setKdfVersion(id, ver) { run("UPDATE users SET kdf_version=? WHERE id=?", ver, id); }
function setUserPassword(id, pw, context, oldSalt, oldHash, oldVer) {
  const salt = sec.newSalt(); const ver = sec.currentKdf();
  let hist = []; try { hist = JSON.parse((get("SELECT pwd_history h FROM users WHERE id=?", id).h) || "[]"); } catch (e) { require("./logger.js").failed("lib/db.js", e); }
  if (oldSalt && oldHash) hist.unshift({ salt: oldSalt, hash: oldHash, kdf: oldVer || ver });
  run("UPDATE users SET salt=?, hash=?, kdf_version=?, pwd_history=? WHERE id=?", salt, hashPasswordFor(pw, salt, ver, context), ver, JSON.stringify(hist.slice(0, 5)), id);
}
function verifyUser(tenantId, email, pw) {
  const u = get("SELECT * FROM users WHERE tenant_id=? AND email=?", tenantId, String(email).toLowerCase());
  if (!u) return null;
  const ver = u.kdf_version || "v1";
  if (!sec.kdfVerify(pw, u.salt, u.hash, ver, ver === "v1" ? "" : email)) return null;
  if (ver !== sec.currentKdf()) { /* L3: transparent upgrade on successful login */
    const salt = sec.newSalt();
    run("UPDATE users SET salt=?, hash=?, kdf_version=?, pwd_history=? WHERE id=?", salt, hashPasswordFor(pw, salt, sec.currentKdf(), email), sec.currentKdf(),
      JSON.stringify([{ salt: u.salt, hash: u.hash, kdf: ver }].concat(JSON.parse(u.pwd_history || "[]")).slice(0, 5)), u.id);
    u.upgraded = true;
  }
  return u;
}
function newPlatformAdmin(name, email, pw) {
  const salt = sec.newSalt(); const ver = sec.currentKdf();
  const r = run("INSERT INTO platform_admins(name,email,salt,hash,kdf_version) VALUES(?,?,?,?,?)", name, email.toLowerCase(), salt, hashPasswordFor(pw, salt, ver, "pa:" + email.toLowerCase()), ver);
  return Number(r.lastInsertRowid);
}
function verifyPlatformAdmin(email, pw) {
  const u = get("SELECT * FROM platform_admins WHERE email=?", String(email).toLowerCase());
  if (!u) return null;
  const ver = u.kdf_version || "v1";
  if (!sec.kdfVerify(pw, u.salt, u.hash, ver, ver === "v1" ? "" : "pa:" + u.email)) return null;
  if (ver !== sec.currentKdf()) { const salt = sec.newSalt(); run("UPDATE platform_admins SET salt=?, hash=?, kdf_version=? WHERE id=?", salt, hashPasswordFor(pw, salt, sec.currentKdf(), "pa:" + u.email), sec.currentKdf(), u.id); }
  return u;
}

/* ---------------- review generation (seed) ---------------- */
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const RV_AUTHORS = ["Jennifer M.", "David R.", "Priya S.", "Marcus T.", "Emily Chen", "Carlos D.", "Sarah W.", "Ahmed K.", "Linda O.", "Kevin B.", "Ana G.", "Robert P.", "Mei L.", "Jordan F.", "Rachel N."];
const RV_TITLES = { hi: ["Exactly what I wanted", "Great value for the price", "Buy it, you won't regret it", "Impressive quality", "My favorite purchase this year"], mid: ["Good but not perfect", "Decent for the money", "Nearly five stars", "Solid, with small caveats"], lo: ["Disappointed", "Not as described", "Needs improvement", "Returned it"] };
const RV_BODIES = {
  hi: ["absolutely nailed this one. Setup took under two minutes and it has worked flawlessly since. The build quality feels premium — highly recommend.", "I compared this against three competitors and this was the best by far. Shipping was fast, packaging excellent.", "Been using it daily for three months now. Quality, comfort and finish are all fantastic.", "Bought this as a gift and ended up ordering one for myself too. Worth every penny."],
  mid: ["It's a solid product overall. Docked one star because the manual could be clearer. Performance itself is good.", "Works well for the price. Not perfect, but it delivers on most promises.", "Good product, average packaging. Took a few days to get used to, but happy with it now."],
  lo: ["Expected more at this price. Support was slow. Looked elsewhere after that.", "Not compatible with my setup as advertised. Return was easy though.", "Mediocre experience. Quality control seems inconsistent."]
};
/* SAMPLE CONTENT. The seed catalogue (its products, home banners and cards), and its star
   ratings, review counts and written reviews, are invented: they illustrate a store in
   development and the tests. A live store starts with an empty shelf and no made-up social
   proof (owner decision, 2026-11-21). An operator who wants a demonstration store loads the
   samples into it from the platform console (seedSampleContent below — "Load sample content"),
   choosing separately whether the invented reviews come too; the environment has no switch
   (LUXORA_DEMO_CATALOG / LUXORA_DEMO_REVIEWS used to be one). */
const SAMPLE = { catalog: false, reviews: false };
const DEMO_CATALOG_ON = () => process.env.NODE_ENV !== "production" || SAMPLE.catalog;
const DEMO_SOCIAL_ON = () => process.env.NODE_ENV !== "production" || SAMPLE.reviews;
const demoRating = v => DEMO_SOCIAL_ON() ? v : null;
const demoCount = v => DEMO_SOCIAL_ON() ? v : 0;
function seedReviews(tenantId, p) {
  if (!DEMO_SOCIAL_ON()) return;
  const rnd = mulberry32(hashStr(p.id + "rv"));
  const n = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const roll = rnd();
    const r = roll < 0.68 ? 5 : roll < 0.82 ? 4 : roll < 0.92 ? 3 : roll < 0.97 ? 2 : 1;
    const bucket = r >= 4 ? "hi" : r === 3 ? "mid" : "lo";
    const title = RV_TITLES[bucket][Math.floor(rnd() * RV_TITLES[bucket].length)];
    const author = RV_AUTHORS[Math.floor(rnd() * RV_AUTHORS.length)];
    const body = RV_BODIES[bucket][Math.floor(rnd() * RV_BODIES[bucket].length)].replace("{B}", p.b);
    const days = Math.floor(rnd() * 240 + 3);
    run(`INSERT INTO reviews(tenant_id,product_id,name,rating,title,body,verified,created_at) VALUES(?,?,?,?,?,?,1, datetime('now', ?))`,
      tenantId, p.id, author, r, title, body, `-${days} days`);
  }
}

/* Q&A seed — a couple of flagship products carry questions + answers + seller replies */
function seedUgc(tenantId) {
  if (get("SELECT COUNT(*) c FROM qna_questions WHERE tenant_id=?", tenantId).c) return;
  const mk = (pid, asker, q, aname, arole, a) => {
    const r = run("INSERT INTO qna_questions(tenant_id,product_id,name,body,state,votes_helpful,votes_total) VALUES(?,?,?,?,'approved',?,?)", tenantId, pid, asker, q, 3, 4);
    run("INSERT INTO qna_answers(tenant_id,question_id,name,role,body,state,votes_helpful,votes_total) VALUES(?,?,?,?,?,?,?,?)", tenantId, Number(r.lastInsertRowid), aname, arole, a, "approved", 7, 8);
  };
  if (get("SELECT id FROM products WHERE tenant_id=? AND id='LX-ELS-007'", tenantId))
    mk("LX-ELS-007", "Priya N.", "Is this suitable for a medium room, and how long is the cable?",
      "LUXORA Support", "admin", "Yes — it comfortably covers a medium room. The cable is 1.8 m and the base is stable on any flat surface.");
  if (get("SELECT id FROM products WHERE tenant_id=? AND id='VR-AUTO-01'", tenantId))
    mk("VR-AUTO-01", "Marcus D.", "Do these fit a 2016 320i without modifying the caliper?",
      "Brembo Parts Co", "seller", "Correct — these are a direct fit for the F30 320i (320 mm rotor). No caliper modification needed; shims are included.");
}

/* helpdesk seed — one resolved case with CSAT + one open urgent case (raw SQL: db.js bootstraps
   before module.exports exists, so the helpdesk module cannot be required here yet) */
function seedHelpdesk(tenantId) {
  if (get("SELECT COUNT(*) c FROM tickets WHERE tenant_id=?", tenantId).c) return;
  const iso = h => stamp(new Date(Date.now() + h * 3600e3));
  const mk = (n, name, email, owner, subject, reason, priority, body, slaR, slaX) => {
    const ref = `CASE-${tenantId}-${n}`;
    const r = require("./row-records.js").created("ticket", () => run("INSERT INTO tickets(tenant_id,ref,subject,reason,priority,status,owner_name,owner_email,owner,body,sla_response,sla_resolution) VALUES(?,?,?,?,?,'new',?,?,?,?,?,?)",
      tenantId, ref, subject, reason, priority, name, email, owner, body, iso(slaR), iso(slaX)));
    run("INSERT INTO ticket_notes(tenant_id,ticket_id,role,author,body,visibility) VALUES(?,?,'customer',?,?, 'public')", tenantId, Number(r.lastInsertRowid), name, body);
    return Number(r.lastInsertRowid);
  };
  const t1 = mk(10001, "Dana Whitfield", "dana@example.com", "t" + tenantId + ":seed",
    "Order arrived with a damaged box", "delivery", "normal", "The item works but the packaging was crushed in transit. Can you help?", 8, 48);
  run("INSERT INTO ticket_notes(tenant_id,ticket_id,role,author,body,visibility) VALUES(?,?,'agent','LUXORA Support',?, 'public')",
    tenantId, t1, "So sorry about that — a replacement is on its way, no return needed.");
  require("./row-records.js").change("ticket", t1, () => run("UPDATE tickets SET status='resolved', assignee='LUXORA Support', first_response_at=datetime('now','-1 day'), resolved_at=datetime('now','-20 hours'), csat=5, csat_comment='Wonderful, thank you!' WHERE id=?", t1));
  mk(10002, "Sam Okonkwo", "sam@example.com", "t" + tenantId + ":seed2",
    "Urgent: payment declined twice at checkout", "payment", "urgent", "My card keeps getting declined but the bank says it's fine.", 1, 8);
}

/* retention seed — one active Subscribe & Save schedule + one Plus member, bound to the demo
   customer so the storefront surfaces show real data on first boot. Idempotent. */
function seedRetention(tenantId, owner) {
  if (!owner) return;
  try {
    if (!get("SELECT COUNT(*) c FROM recurring_schedules WHERE tenant_id=? AND owner=?", tenantId, owner).c) {
      const next = stamp(new Date(Date.now() + 28 * 86400e3));
      const r = run("INSERT INTO recurring_schedules(tenant_id,owner,product_id,qty,frequency_days,discount_pct,next_ship_at,status,cycles_completed) VALUES(?,?,?,?,?,?,?,?,?)", tenantId, owner, "LX-ELS-007", 1, 30, 10, next, "active", 2);
      run("INSERT INTO recurring_cycles(schedule_id,tenant_id,status,at) VALUES(?,?,'shipped',?)", Number(r.lastInsertRowid), tenantId, stamp(new Date(Date.now() - 32 * 86400e3)));
      run("INSERT INTO recurring_cycles(schedule_id,tenant_id,status,at) VALUES(?,?,'shipped',?)", Number(r.lastInsertRowid), tenantId, stamp(new Date(Date.now() - 2 * 86400e3)));
    }
    if (!get("SELECT COUNT(*) c FROM memberships WHERE tenant_id=? AND owner=?", tenantId, owner).c)
      run("INSERT INTO memberships(tenant_id,owner,tier,status,renews_at) VALUES(?,?, 'plus', 'active',?)", tenantId, owner, stamp(new Date(Date.now() + 18 * 86400e3)));
    if (!get("SELECT COUNT(*) c FROM addresses WHERE tenant_id=? AND owner=?", tenantId, owner).c)
      { const a = DEMO.shopper.address; run("INSERT INTO addresses(tenant_id,owner,label,name,address,city,state,zip,country,phone,is_default) VALUES(?,?,?,?,?,?,?,?,?,'',1)", tenantId, owner, a.label, a.name, a.address, a.city, a.state, a.zip, a.country); }
   } catch (e) { /* tables may not exist on a mid-upgrade boot; the registries self-heal next start */ require("./logger.js").failed("lib/db.js", e); }
}

/* experimentation seed — one running homepage hero test + a known-bad card on the blocklist */
function seedRiskExp(tenantId) {
  try {
    if (!get("SELECT COUNT(*) c FROM experiments WHERE tenant_id=?", tenantId).c) {
      const variants = JSON.stringify([
        { key: "control", name: "Control", weight: 50, share: 0.5, payload: { hero: "default" } },
        { key: "variant_b", name: "Editorial hero", weight: 50, share: 0.5, payload: { hero: "editorial" } }
      ]);
      run("INSERT INTO experiments(tenant_id,key,name,variants,status,metric,started_at) VALUES(?,?,?,?,'running','checkout_clicks',datetime('now'))",
        tenantId, "hero-copy-2026", "Homepage hero copy", variants);
    }
    if (!get("SELECT COUNT(*) c FROM risk_blocklist WHERE tenant_id=? AND kind='card'", tenantId).c) {
      const fp = crypto.createHash("sha256").update("4111111111111111").digest("hex").slice(0, 32);
      run("INSERT OR IGNORE INTO risk_blocklist(tenant_id,kind,value,note) VALUES(?,'card',?,'Test card — declined issuer list')", tenantId, fp);
    }
  } catch (e) { /* self-heals on next boot once the tables exist */ require("./logger.js").failed("lib/db.js", e); }
}

/* ---------------- tenant catalog seeding ---------------- */
/* opts: { size, price:{min,max} } — size caps how many products are seeded (0 = none),
   the optional price window keeps the demo catalogue inside the store's real range.
   Products are seeded in their declared priority order so a size cap keeps the best
   ones, not an arbitrary prefix. */
function seedTenantCatalog(tenantId, industries, opts) {
  const o = opts || {};
  let list = (industries && industries.length) ? PRODUCTS.filter(p => industries.includes(DEPT_TO_INDUSTRY[p.d] || p.d)) : PRODUCTS;
  if (o.price && (o.price.min != null || o.price.max != null))
    list = list.filter(p => (o.price.min == null || p.p >= o.price.min) && (o.price.max == null || p.p <= o.price.max));
  const cap = Number(o.size) || 0;
  if (cap > 0) list = list.slice(0, cap);
  let pos = 0;
  for (const p of list) {
    const dpct = (p.l && p.l > p.p) ? Math.round((1 - p.p / p.l) * 100) : 0;
    const ex = get("SELECT id FROM products WHERE tenant_id=? AND id=?", tenantId, p.id);
    if (ex) continue;
    require("./offerings.js").change(tenantId, p.id, () => run(`INSERT INTO products(tenant_id,id,title,brand,dept,price,list_price,rating,ratings_count,emoji,hue,priority,stock,flags,keywords,deal_pct,position)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      tenantId, p.id, p.t, p.b, DEPT_TO_INDUSTRY[p.d] || p.d, p.p, p.l, demoRating(p.r), demoCount(p.c), p.e, p.h, p.pr, p.st, p.fl, p.kw, dpct, pos++));
    (p.about || []).forEach((a, i) => run("INSERT INTO product_bullets(tenant_id,product_id,pos,text) VALUES(?,?,?,?)", tenantId, p.id, i, a));
    seedReviews(tenantId, p);
  }
  return pos;
}
function seedTenantDepartments(tenantId, industries) {
  const list = require("./registry.js").list("industries").filter(i => !industries || !industries.length || industries.includes(i.key));
  list.forEach((ind, i) => run("INSERT OR IGNORE INTO departments(tenant_id,key,label,icon,position) VALUES(?,?,?,?,?)", tenantId, ind.key, ind.name, ind.icon, i));
}
/* brands became first-class data: every distinct free-text brand string on a product
   is promoted to a brands row once, then the product points at it. Idempotent — a
   warm database with legacy free-text brands is repaired on boot, and an operator's
   brand rows are never overwritten (INSERT OR IGNORE). */
function seedTenantBrands(tenantId) {
  const rows = all("SELECT DISTINCT brand FROM products WHERE tenant_id=? AND brand IS NOT NULL AND brand != ''", tenantId);
  for (const r of rows) {
    const key = String(r.brand).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!key) continue;
    run("INSERT OR IGNORE INTO brands(tenant_id,key,label,icon,position) VALUES(?,?,?,?,?)", tenantId, key, String(r.brand).trim(), "🏷️", 0);
  }
}
function seedTenantHome(tenantId, industries) {
  /* the sample banners and cards advertise offers and products a live store does not have */
  if (!DEMO_CATALOG_ON()) return;
  const inScope = dep => !industries || !industries.length || industries.includes(DEPT_TO_INDUSTRY[dep] || dep);
  if (get("SELECT COUNT(*) c FROM home_banners WHERE tenant_id=?", tenantId).c === 0)
    BANNERS.filter(b => inScope(b.dept)).forEach((b, i) => run("INSERT INTO home_banners(tenant_id,title,subtitle,cta,hue,dept,position) VALUES(?,?,?,?,?,?,?)", tenantId, b.title, b.sub, b.cta, b.hue, DEPT_TO_INDUSTRY[b.dept] || b.dept, i));
  if (get("SELECT COUNT(*) c FROM home_cards WHERE tenant_id=?", tenantId).c === 0)
    HOME_CARDS.filter(c => inScope(c.dept)).forEach((c, i) => run("INSERT INTO home_cards(tenant_id,title,dept,tiles,position) VALUES(?,?,?,?,?)", tenantId, c.title, DEPT_TO_INDUSTRY[c.dept] || c.dept, JSON.stringify(c.tiles), i));
}

/* ---------------- meta-model seeding ---------------- */
const DEPT_TO_INDUSTRY = { electronics: "electronics", computers: "electronics", gaming: "electronics", home: "furniture", kitchen: "furniture", fashion: "fashion", beauty: "retail", toys: "retail", sports: "sports", books: "media", grocery: "grocery", pets: "pets", auto: "automotive", office: "retail", garden: "agriculture", health: "healthcare", tools: "construction", industrial: "industrial", digital: "digital", software: "software", services: "services", media: "media", luxury: "luxury", jewellery: "jewellery", construction: "construction", automotive: "automotive" };

/* a store's category tree is a read model of the platform master: the master's taxonomy under the
   industries it sells in, its own categories and its addenda (lib/store-taxonomy.js). Rows an older
   install kept are linked to master nodes first, so every product filed under one stays filed */
function seedTaxonomy(tenantId) {
  const ST = require("./store-taxonomy.js");
  ST.adopt(tenantId);
  ST.sync(tenantId);
}
/* a store's attribute definitions are a read model of the platform master (lib/store-attributes.js):
   rows an older install kept are moved onto the master first */
function seedAttributes(tenantId) {
  const SA = require("./store-attributes.js");
  SA.adopt(tenantId);
  SA.sync(tenantId);
}
function seedWarehouses(tenantId, list) {
  if (get("SELECT COUNT(*) c FROM warehouses WHERE tenant_id=?", tenantId).c > 0) return;
  list.forEach(w => run("INSERT INTO warehouses(tenant_id,name,code,country,region) VALUES(?,?,?,?,?)", tenantId, w[0], w[1], w[2], w[3]));
}
function addVProduct(tenantId, p) {
  if (get("SELECT id FROM products WHERE tenant_id=? AND id=?", tenantId, p.id)) return;
  const node = get("SELECT id FROM taxonomy WHERE tenant_id=? AND key=?", tenantId, p.nodeKey || "");
  p.dept = DEPT_TO_INDUSTRY[p.dept] || p.dept;
  const dpct = p.list ? Math.round((1 - p.price / p.list) * 100) : 0;
  const pos = get("SELECT COALESCE(MAX(position),0) m FROM products WHERE tenant_id=?", tenantId).m + 1;
  require("./offerings.js").change(tenantId, p.id, () => run(`INSERT INTO products(tenant_id,id,title,brand,dept,price,list_price,rating,ratings_count,emoji,hue,priority,stock,flags,keywords,deal_pct,position,
       type,node_id,lifecycle,identity,attrs,vertical,media,seo,tax_rule,geo_rules,pricing_rules,logistics,packaging,docs,uom,supplier_id)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    tenantId, p.id, p.title, p.brand, p.dept || "retail", p.price, p.list || null, demoRating(p.rating || 4.6), demoCount(p.count || 120), p.emoji, p.hue || 200,
    p.priority === false ? 0 : 1, p.stock != null ? p.stock : 25, p.flags || "", p.kw || p.title.toLowerCase(), dpct, pos,
    p.type || "physical", node ? node.id : null, p.lifecycle || "published",
    JSON.stringify(p.identity || { sku: p.id }), JSON.stringify(p.attrs || {}), JSON.stringify(p.vertical || {}),
    JSON.stringify(p.media || [{ kind: "image", label: "Front", emoji: p.emoji }]), JSON.stringify(p.seo || { title: p.title, description: (p.about || [""])[0] }),
    JSON.stringify(p.tax_rule || { mode: "standard", exempt: false }), JSON.stringify(p.geo_rules || []),
    JSON.stringify(p.pricing_rules || {}), JSON.stringify(p.logistics || { shippingClass: "standard" }),
    JSON.stringify(p.packaging || []), JSON.stringify(p.docs || []), JSON.stringify(p.uom || { unit: "ea" }), p.supplier_id || null));
  (p.about || []).forEach((a, i) => run("INSERT INTO product_bullets(tenant_id,product_id,pos,text) VALUES(?,?,?,?)", tenantId, p.id, i, a));
  (p.skus || [{ code: p.id, name: "Default", price: p.price, stock: p.stock != null ? p.stock : 25 }]).forEach(sk => {
    const r = run("INSERT INTO skus(tenant_id,product_id,code,name,identity,variant,price,mrp,stock) VALUES(?,?,?,?,?,?,?,?,?)",
      tenantId, p.id, sk.code, sk.name || "", JSON.stringify(sk.identity || { sku: sk.code }), JSON.stringify(sk.variant || {}), sk.price, sk.mrp || null, sk.stock);
    const wh = get("SELECT id FROM warehouses WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId);
    run("INSERT INTO inventory(tenant_id,sku_id,warehouse_id,qty,reserved,lot,batch,expiry,serial) VALUES(?,?,?,?,?,?,?,?,?)",
      tenantId, Number(r.lastInsertRowid), wh ? wh.id : null, sk.stock, 0, sk.lot || "", sk.batch || "", sk.expiry || "", JSON.stringify(sk.serial || []));
  });
  /* a seed's product relationships are edges between two products — they belong in the
     relationship PRIMITIVE (`links`), not the projection. Writing them straight into
     `relationships` created rows the primitive never backed, so the typed store stayed empty
     while the store's catalogue looked fine — the two surfaces disagreed by construction.
     Writing here to the primitive once means both surfaces stay true: resolveLinks() below
     (and reconcileLinks on every boot) materialises the projection from these edges.

     A seed may name a target it has not inserted yet — VR-FURN-01 relates to VR-BUND-01, which
     is declared later in the same list — so an edge whose target is absent is DEFERRED, not
     dropped, and the pass after the loop resolves it once the whole catalogue exists. Missing
     it silently deleted forward references from every store's catalogue. */
  for (const [to, type] of (p.rels || [])) {
    const fromUid = (get("SELECT uid FROM products WHERE tenant_id=? AND id=?", tenantId, p.id) || {}).uid;
    const toUid = (get("SELECT uid FROM products WHERE tenant_id=? AND id=?", tenantId, to) || {}).uid;
    if (fromUid && toUid) addLink(tenantId, type, "product", fromUid, "product", toUid, { via: "seed" });
    else if (p.id && to) pendingRels.push([tenantId, p.id, to, type]);
  }
  resolveLinks(tenantId);
  seedReviews(tenantId, { id: p.id, b: p.brand });
}
/* a seed may declare a relationship to a product it lists later (VR-FURN-01 → VR-BUND-01),
   so unresolved edges are buffered here and resolved once the whole catalogue exists.
   Module-level because addVProduct is also called one-at-a-time outside seedVerticalProducts;
   the buffer is drained by whoever finishes a seeding pass. */
const pendingRels = [];
function flushPendingRels() {
  const stillPending = [];
  for (const [tenantId, fromId, toId, type] of pendingRels) {
    const fromUid = (get("SELECT uid FROM products WHERE tenant_id=? AND id=?", tenantId, fromId) || {}).uid;
    const toUid = (get("SELECT uid FROM products WHERE tenant_id=? AND id=?", tenantId, toId) || {}).uid;
    if (fromUid && toUid) addLink(tenantId, type, "product", fromUid, "product", toUid, { via: "seed" });
    else stillPending.push([tenantId, fromId, toId, type]);
  }
  pendingRels.length = 0;
  for (const r of stillPending) pendingRels.push(r);
  for (const tid of new Set(pendingRels.map(r => r[0]))) { try { resolveLinks(tid); } catch (e) { require("./logger.js").failed("lib/db.js", e); } }
  return { resolved: pendingRels.length - stillPending.length, pending: stillPending.length };
}
/* the demonstration fixtures (lib/seed/demo.json) */
const DEMO = require("./seed/demo.json");
function seedVerticalProducts(tenantId, allowed) {
  const V = DEMO.verticalProducts;
  V.forEach(p => {
    if (allowed && allowed.length && !allowed.includes((p.nodeKey || "").split(".")[0])) return;
    addVProduct(tenantId, p);
  });
  /* the catalogue exists now, so every forward reference an addVProduct deferred can resolve.
     This is what makes a seed's bundle relationships real edges instead of silently missing
     ones — a target declared later in the list still gets its edge written to the primitive. */
  flushPendingRels();
}
function seedMarketExtras(tenantId) {
  /* the store's demo offers (offers are one record — lib/offers.js) */
  if (get("SELECT COUNT(*) c FROM offers WHERE tenant_id=? AND code IN ('FRESH10','WELCOME10')", tenantId).c === 0) {
    require("./offers.js").seed();   /* its registries (the offer states among them) come first */
    const live = require("./states.js").first("offer", "live"), ch = require("./defaults.js").of("offerChannels");
    run("INSERT INTO offers(tenant_id,name,code,type,value,currency,channel,scope_type,scope_value,starts,ends,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, "Fresh & Dairy 10%", "FRESH10", "percent", 10, require("./defaults.js").currency(tenantId), ch, "node", JSON.stringify({ node: "grocery" }), date0(), date365(), live);
    run("INSERT INTO offers(tenant_id,name,code,type,value,currency,channel,scope_type,scope_value,starts,ends,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, "Welcome 10% off", "WELCOME10", "percent", 10, require("./defaults.js").currency(tenantId), ch, "store", "{}", date0(), date365(), live);
  }
  if (get("SELECT COUNT(*) c FROM sellers WHERE tenant_id=?", tenantId).c === 0) {
    run("INSERT INTO sellers(tenant_id,name,role,email,commission_pct) VALUES(?,?,?,?,?)", tenantId, "Nordica AB", "manufacturer", "sales@nordica.example", 8);
    run("INSERT INTO sellers(tenant_id,name,role,email,commission_pct) VALUES(?,?,?,?,?)", tenantId, "Alpine Dairy Co", "manufacturer", "orders@alpine.example", 5);
    run("INSERT INTO sellers(tenant_id,name,role,email,commission_pct) VALUES(?,?,?,?,?)", tenantId, "TechVault Inc", "marketplace_seller", "partners@techvault.example", 12);
    run("INSERT INTO sellers(tenant_id,name,role,email,commission_pct) VALUES(?,?,?,?,?)", tenantId, "Fastenal Pro", "distributor", "b2b@fastenal.example", 6);
  }
  if (get("SELECT COUNT(*) c FROM rfqs WHERE tenant_id=?", tenantId).c === 0) {
    run("INSERT INTO rfqs(tenant_id,ref,product_id,buyer_name,buyer_email,qty,target_price,currency,status,quotes) VALUES(?,?,?,?,?,?,?,?,?,?)",
      tenantId, "RFQ-" + tenantId + "-1001", "VR-HARD-01", "BuildRight LLC", "procure@buildright.example", 5000, 10.5, require("./defaults.js").currency(tenantId), "open", JSON.stringify([{ seller: "Fastenal Pro", price: 11.2, lead_days: 12, note: "ex-works" }]));
  }
  const ord = get("SELECT id FROM orders WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId);
  if (ord && get("SELECT COUNT(*) c FROM returns WHERE tenant_id=?", tenantId).c === 0) {
    require("./row-records.js").created("return", () => run("INSERT INTO returns(tenant_id,ref,order_id,product_id,qty,reason,status) VALUES(?,?,?,?,?,?,?)",
      tenantId, "RET-" + tenantId + "-2001", ord.id, "LX-CMP-005", 1, "Arrived damaged", "refunded"));
    const seller = get("SELECT id, commission_pct FROM sellers WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId);
    if (seller) {
      const o = get("SELECT total FROM orders WHERE id=?", ord.id);
      const gross = o.total, comm = +(gross * seller.commission_pct / 100).toFixed(2);
      run("INSERT INTO settlements(tenant_id,ref,seller_id,order_id,gross,commission,net,status,period) VALUES(?,?,?,?,?,?,?,?,?)",
        tenantId, "STL-" + tenantId + "-3001", seller.id, ord.id, gross, comm, +(gross - comm).toFixed(2), "paid", new Date().toISOString().slice(0, 7));
    }
  }
}
function date0() { return new Date().toISOString().slice(0, 10); }
function date365() { const d = new Date(); d.setDate(d.getDate() + 365); return d.toISOString().slice(0, 10); }
/* Timestamps are stored as SQLite datetime() TEXT ('YYYY-MM-DD HH:MM:SS', UTC, space separator)
   so that every `col <= datetime('now')` comparison is a plain lexicographic match. Raw ISO
   'T'/'Z' strings sort *after* all same-day space-format strings and silently break same-day
   due/overdue detection, so normalise any JS Date before writing it to a timestamp column. */
function stamp(d) { return (d instanceof Date ? d : new Date(d || Date.now())).toISOString().replace("T", " ").replace(/\.\d+Z$/, ""); }
/* opts.warehouses / opts.storefront false: a platform whose kind keeps no stock or has no
   shopfront gets no demo warehouses, demo shop products or demo reviews. The demo warehouses
   only land on a tenant that has none (a registration creates its real one first). */
function seedMeta(tenantId, industries, opts) {
  const o = opts || {};
  seedTaxonomy(tenantId, industries);
  seedAttributes(tenantId);
  if (o.warehouses !== false) seedWarehouses(tenantId, DEMO.warehouses);
  /* sample shelf products (and the invented shopper questions on them, seedUgc) only where
     demo content is allowed: never on a live store, the master or a newly registered one */
  if (o.storefront !== false && DEMO_CATALOG_ON()) seedVerticalProducts(tenantId, industries);
  seedMarketExtras(tenantId);
  seedAdvanced(tenantId);
  if (o.storefront !== false) seedUgc(tenantId);
  seedHelpdesk(tenantId);
  seedRiskExp(tenantId);
  /* backfill legacy catalog products with meta defaults */
  for (const p of all("SELECT id, dept FROM products WHERE tenant_id=? AND node_id IS NULL", tenantId)) {
    const ik = DEPT_TO_INDUSTRY[p.dept] || p.dept;
    const node = ik && get("SELECT id FROM taxonomy WHERE tenant_id=? AND key=?", tenantId, ik);
    require("./offerings.js").change(tenantId, p.id, () => run("UPDATE products SET node_id=?, type='physical', lifecycle='published', identity=json_object('sku', id), attrs='{}', vertical='{}', media=json_array(json_object('kind','image','label','Front','emoji',emoji)), seo='{}', tax_rule='{}', geo_rules='[]', pricing_rules='{}', logistics=json_object('shippingClass','standard'), packaging='[]', docs='[]', uom=json_object('unit','ea') WHERE tenant_id=? AND id=?", node ? node.id : null, tenantId, p.id));
  }
  for (const p of all("SELECT id, price, stock FROM products WHERE tenant_id=? AND id NOT IN (SELECT product_id FROM skus WHERE tenant_id=?)", tenantId, tenantId)) {
    const r = run("INSERT INTO skus(tenant_id,product_id,code,name,identity,variant,price,mrp,stock) VALUES(?,?,?,?,?,?,?,NULL,?)", tenantId, p.id, p.id, "Default", JSON.stringify({ sku: p.id }), "{}", p.price, p.stock);
    const wh = get("SELECT id FROM warehouses WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId);
    run("INSERT INTO inventory(tenant_id,sku_id,warehouse_id,qty,reserved) VALUES(?,?,?,?,0)", tenantId, Number(r.lastInsertRowid), wh ? wh.id : null, p.stock);
  }
}

/* advanced universal-model seed: suppliers, serialization, variant groups,
   compliance/certifications, localizations, B2B contracts & tenders. Idempotent. */
function seedAdvanced(tenantId) {
  const wh1 = get("SELECT id FROM warehouses WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId);
  const whId = wh1 ? wh1.id : null;
  const prod = id => get("SELECT * FROM products WHERE tenant_id=? AND id=?", tenantId, id);
  const jv = (s, d) => { try { return JSON.parse(s || JSON.stringify(d == null ? {} : d)); } catch (e) { require("./logger.js").failed("lib/db.js", e); return d; } };
  const firstSku = id => (get("SELECT id FROM skus WHERE tenant_id=? AND product_id=? ORDER BY id LIMIT 1", tenantId, id) || {}).id || null;

  if (get("SELECT COUNT(*) c FROM suppliers WHERE tenant_id=?", tenantId).c === 0) {
    for (const sp of DEMO.suppliers) run(
      "INSERT INTO suppliers(tenant_id,name,party_role,country,email,phone,lead_time_days,moq,currency,payment_terms,status,certifications,price_list) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, sp.name, sp.role, sp.country, "sales@" + sp.name.toLowerCase().replace(/[^a-z0-9]+/g, "") + ".example", sp.phone, sp.lead_days, sp.moq, require("./defaults.js").currency(tenantId), sp.terms, "active",
      JSON.stringify(sp.certifications || []), JSON.stringify(Object.fromEntries(Object.entries(sp.prices || {}).filter(([pid]) => prod(pid)))));
    const supOf = n => (get("SELECT id FROM suppliers WHERE tenant_id=? AND name=?", tenantId, n) || {}).id || null;
    const link = (pid, supName, cost, lead, primary) => { const sid = supOf(supName); if (!sid || !prod(pid)) return; try { run("INSERT INTO product_suppliers(tenant_id,product_id,supplier_id,price,lead_days,is_primary) VALUES(?,?,?,?,?,?)", tenantId, pid, sid, cost, lead, primary ? 1 : 0); } catch (e) { require("./logger.js").failed("lib/db.js", e); } };
    link("VR-AUTO-01", "Brembo Parts Co", 78, 14, true);
    link("VR-IND-01", "Atlas Copco Supply", 1650, 21, true);
    link("VR-HARD-01", "Global Fastener Supply", 9.5, 5, true);
    link("VR-HARD-01", "Atlas Copco Supply", 10.2, 12, false);
  }

  if (get("SELECT COUNT(*) c FROM serialized_items WHERE tenant_id=?", tenantId).c === 0) {
    for (const p of all("SELECT * FROM products WHERE tenant_id=? AND (vertical LIKE '%serial%' OR identity LIKE '%serial%')", tenantId)) {
      const v = jv(p.vertical, {}), idn = jv(p.identity, {});
      if (!(v.serial_required || v.serial_tracked || idn.serial)) continue;
      const base = idn.serial || p.id + "-SN", now = new Date();
      for (let i = 1; i <= 3; i++) {
        const wy = new Date(now.getTime()); wy.setMonth(wy.getMonth() + (v.warranty_months || 24));
        try {
          run("INSERT INTO serialized_items(tenant_id,product_id,sku_id,warehouse_id,serial,imei,batch,lot,expiry,status,condition,warranty_end,purchase_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            tenantId, p.id, firstSku(p.id), whId, base + "-" + String(i).padStart(3, "0"),
            v.imei_required ? "35" + (100000000000 + i) : null, "B-202" + i, "LOT-" + (5100 + i),
            p.type === "consumable" ? date365() : null, i === 3 ? "allocated" : "in_stock", "new", wy.toISOString().slice(0, 10), date0());
        } catch (e) { require("./logger.js").failed("lib/db.js", e); }
      }
    }
  }

  if (get("SELECT COUNT(*) c FROM variant_groups WHERE tenant_id=?", tenantId).c === 0) {
    const addGroup = (p, name, axis, attrKey, options) => {
      const gid = Number(run("INSERT INTO variant_groups(tenant_id,product_id,name,axis,attr_key,active) VALUES(?,?,?,?,?,1)", tenantId, p.id, name, axis, attrKey).lastInsertRowid);
      options.forEach(opt => {
        const code = p.id + "-" + opt.code; if (get("SELECT id FROM skus WHERE tenant_id=? AND code=?", tenantId, code)) return;
        const stock = opt.stock != null ? opt.stock : 20;
        const sr = run("INSERT INTO skus(tenant_id,product_id,code,name,identity,variant,price,mrp,stock,group_id,active) VALUES(?,?,?,?,?,?,?,?,?,?,1)",
          tenantId, p.id, code, opt.label, JSON.stringify({ sku: code }), JSON.stringify(Object.assign({ [attrKey]: opt.variant }, { })), (p.price + (opt.delta || 0)).toFixed(2), p.list_price || null, stock, gid);
        run("INSERT INTO inventory(tenant_id,sku_id,warehouse_id,qty,reserved) VALUES(?,?,?,?,0)", tenantId, Number(sr.lastInsertRowid), whId, stock);
      });
    };
    const sofa = prod("VR-FURN-01"); if (sofa) addGroup(sofa, "Colour", "Colour", "color", [{ code: "SND", label: "Sand", variant: "sand", delta: 0, stock: 8 }, { code: "FOG", label: "Fog", variant: "fog", delta: 40, stock: 5 }, { code: "CLY", label: "Clay", variant: "clay", delta: 60, stock: 4 }]);
    const lap = prod("VR-ELEC-01"); if (lap) addGroup(lap, "Storage", "Storage", "capacity_gb", [{ code: "512", label: "512GB", variant: 512, delta: 0, stock: 15 }, { code: "1TB", label: "1TB", variant: 1024, delta: 200, stock: 9 }]);
  }

  if (get("SELECT COUNT(*) c FROM compliance_records WHERE tenant_id=?", tenantId).c === 0) {
    const put = (p, kind, code, issuer, jur) => { if (!code) return; try { run("INSERT INTO compliance_records(tenant_id,scope,ref_id,kind,code,issuer,jurisdiction,status,valid_from,valid_to) VALUES(?,?,?,?,?,?,?,?,?,?)", tenantId, "product", p.id, kind, String(code), issuer || "", jur || "", "valid", date0(), date365()); } catch (e) { require("./logger.js").failed("lib/db.js", e); } };
    for (const p of all("SELECT id,identity,vertical FROM products WHERE tenant_id=?", tenantId)) {
      const v = jv(p.vertical, {}) || {}, idn = jv(p.identity, {}) || {};
      for (const ci of DEMO.complianceIssuers) put(p, ci.kind, v[ci.field], ci.issuer, ci.jurisdiction);
    }
  }

  if (get("SELECT COUNT(*) c FROM localizations WHERE tenant_id=?", tenantId).c === 0) {
    const loc = (ref, locale, name, desc, bullets) => { if (!prod(ref)) return; try { run("INSERT INTO localizations(tenant_id,entity,ref_id,locale,name,description,bullets) VALUES(?,?,?,?,?,?,?)", tenantId, "product", ref, locale, name, desc, JSON.stringify(bullets || [])); } catch (e) { require("./logger.js").failed("lib/db.js", e); } };
    loc("VR-GROC-01", "fr-FR", "Lait entier biologique des Alpes 1L", "Lait bio d’origine alpine, chaîne du froid garantie.", ["Certifié biologique", "Livré sous 48 h"]);
    loc("VR-GROC-01", "hi-IN", "अल्पाइन जैविक दूध 1L", "प्रमाणित जैविक अल्पाइन दूध।", ["प्रमाणित जैविक"]);
    loc("VR-FURN-01", "es-MX", "Sofá Bouclé Nordica 3 plazas — Arena", "Sofá escandinavo tapizado en bouclé color arena.", ["Estructura de haya", "Garantía de 10 años"]);
  }

  if (prod("VR-HARD-01") && get("SELECT COUNT(*) c FROM contracts WHERE tenant_id=?", tenantId).c === 0) {
    const supId = (get("SELECT id FROM suppliers WHERE tenant_id=? ORDER BY id LIMIT 1", tenantId) || {}).id || null;
    run("INSERT INTO contracts(tenant_id,ref,buyer_name,buyer_email,buyer_org,supplier_id,product_ids,currency,pricing,min_qty,incoterms,payment_terms,valid_from,valid_to,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, "CT-ADV-" + tenantId + "-1001", "Demo Shopper", "demo@luxora.shop", "LUXORA Procurement", supId, JSON.stringify(["VR-HARD-01"]), require("./defaults.js").currency(tenantId), JSON.stringify({ fixed: { "VR-HARD-01": 10.0 } }), 5, "FOB", "net30", date0(), date365(), "active", "Contracted bulk pricing for M8 fasteners.");
  }
  if (prod("VR-HARD-01") && get("SELECT COUNT(*) c FROM tenders WHERE tenant_id=?", tenantId).c === 0) {
    run("INSERT INTO tenders(tenant_id,ref,title,buyer_org,buyer_email,description,currency,budget,open_at,close_at,status,items) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, "TDR-ADV-" + tenantId + "-2001", "Annual fastener supply — M8 hex bolts", "BuildRight LLC", "procure@buildright.example", "Supply of 100,000 M8×40 A2-70 hex bolts over 12 months.", require("./defaults.js").currency(tenantId), 1200000, date0(), date365(), "open", JSON.stringify([{ product_id: "VR-HARD-01", qty: 100000, unit_budget: 12 }]));
  }
}

/* ---------------- bootstrap ---------------- */
function bootstrap() {
  /* Seed bootstrap credentials — one documented default block; override via env, rotate via console. */
  const SEED = {
    platformEmail: (process.env.PLATFORM_EMAIL || "platform@luxora.shop").toLowerCase(),
    platformPw: process.env.PLATFORM_PASSWORD || "platform123",
    adminEmail: (process.env.ADMIN_EMAIL || "admin@luxora.shop").toLowerCase(),
    adminPw: process.env.ADMIN_PASSWORD || "admin123",
    aurumEmail: "admin@aurum.shop", aurumPw: process.env.AURUM_ADMIN_PASSWORD || "aurum123",
    veloraEmail: "admin@velora.shop", veloraPw: process.env.VELORA_ADMIN_PASSWORD || "velora123",
    demoEmail: "demo@luxora.shop", demoPw: process.env.DEMO_PASSWORD || "demo123"
  };
  seedAuditChain();
  /* M6: if Postgres was selected before the migration was applied, the probe below throws a raw
     PG error at module load and the process dies with no hint of the runbook step. Fail loudly
     with the action instead of an unhandled wire-protocol message. */
  try {
    get("SELECT COUNT(*) c FROM tenants");
  } catch (e) {
    if (USE_PG) {
      console.error("\n⚠  Postgres is selected as the primary datastore but is not provisioned yet:\n" +
        "    " + (e.message || e) + "\n" +
        "    Run the cutover first: Platform → Database → apply the migration (or POST /api/platform/db/apply),\n" +
        "    or boot on SQLite with LX_DB_DRIVER unset.\n");
      process.exitCode = 70;
      throw new Error("postgres not migrated yet (Platform → Database → apply)");
    }
    throw e;
  }
  if (get("SELECT COUNT(*) c FROM tenants").c === 0) {
    /* The master is alone: a first boot seeds the platform's own deployment and
       nothing else. The demo brands — aurum the industry marketplace, velora the
       single-brand house — are fixtures, opt-in via LUXORA_DEMO_BRANDS=1. They
       illustrate what the platform composes; they were never the architecture. */
    const DEMO_BRANDS = process.env.LUXORA_DEMO_BRANDS === "1";
    const t1 = Number(run("INSERT INTO tenants(slug,name,domain,mode,industries) VALUES('luxora','LUXORA','luxora.localhost','marketplace','[]')").lastInsertRowid);
    const t2 = DEMO_BRANDS ? Number(run("INSERT INTO tenants(slug,name,domain,status,mode,industries) VALUES('aurum','AURUM ATELIER','aurum.localhost','active','industry','[\"fashion\",\"beauty\",\"home\",\"kitchen\",\"health\"]')").lastInsertRowid) : 0;
    const t3 = DEMO_BRANDS ? Number(run("INSERT INTO tenants(slug,name,domain,status,mode,industries) VALUES('velora','VELORA','velora.localhost','active','brand','[\"jewellery\",\"luxury\"]')").lastInsertRowid) : 0;
    seedTenantDepartments(t1, null);
    seedTenantBrands(t1);
    seedTenantHome(t1, null);
    if (DEMO_CATALOG_ON()) seedTenantCatalog(t1, null);
    seedMeta(t1, null);
    if (t2) {
      seedTenantDepartments(t2, ["fashion", "retail", "furniture", "healthcare", "grocery"]);
      seedTenantHome(t2, ["fashion", "retail", "furniture", "healthcare", "grocery"]);
      seedTenantCatalog(t2, ["fashion", "retail", "furniture", "healthcare", "grocery"]);
      seedMeta(t2, ["fashion", "retail", "grocery", "healthcare", "furniture"]);
    }
    if (t3) {
      seedTenantDepartments(t3, ["jewellery", "luxury"]);
      seedTenantHome(t3, ["jewellery", "luxury"]);
      seedTenantCatalog(t3, ["fashion", "jewellery", "luxury"]);
      seedMeta(t3, ["jewellery", "luxury"]);
      addVProduct(t3, { id: "VL-BGL-01", title: "Aurelia 22K Gold Bangle — Hallmarked", brand: "Velora", dept: "jewellery", nodeKey: "jewellery.fashion_jewellery.bracelets", type: "physical", price: 2890, rating: 4.9, count: 310, emoji: "💍", hue: 45, stock: 6, flags: "bs", priority: false, kw: "gold bangle jewellery hallmark", about: ["BIS hallmarked 22K gold", "Live gold-rate lock at dispatch", "Lifetime polish"], vertical: { purity: "916 / 22K", hallmark: "BIS-916", weight_g: 42, making_charges_pct: 11, live_pricing: true, metal: "gold" }, logistics: { shippingClass: "white_glove" } });
      addVProduct(t3, { id: "VL-RNG-01", title: "Solstice Solitaire Ring — 0.75ct GIA", brand: "Velora", dept: "jewellery", nodeKey: "jewellery.gold.gold_rings", type: "physical", price: 4650, rating: 4.8, count: 120, emoji: "💎", hue: 260, stock: 4, flags: "new", priority: false, kw: "diamond ring solitaire gia jewellery", about: ["GIA certified 0.75ct F/VS1", "Hand-set in 18K white gold", "Complimentary sizing"], vertical: { purity: "18K", hallmark: "BIS-750", stone_cert: "GIA-2141", weight_g: 4.2, making_charges_pct: 14, live_pricing: false, metal: "gold" }, logistics: { shippingClass: "white_glove" } });
      addVProduct(t3, { id: "VL-WCH-01", title: "Meridian Automatic — Sapphire Crystal", brand: "Velora", dept: "luxury", nodeKey: "luxury.luxury_watches", type: "physical", price: 1890, list: 2200, rating: 4.7, count: 240, emoji: "⌚", hue: 210, stock: 9, flags: "ac", priority: false, kw: "watch automatic sapphire luxury", about: ["In-house 42h calibre", "100m water resistance", "Alligator strap + steel bracelet"], vertical: { material: "316L steel", warranty_months: 36 }, logistics: { shippingClass: "white_glove" } });
      for (const [k, v] of Object.entries(DEMO.stores.velora.settings)) run("INSERT INTO settings(tenant_id,key,value) VALUES(?,?,?)", t3, k, JSON.stringify(v));
      run("INSERT INTO capability_values(tenant_id,capability,enabled,params) VALUES(?,?,1,?) ON CONFLICT(tenant_id,capability) DO UPDATE SET params=excluded.params", t3, "gift_cards", JSON.stringify({ denominations: [250, 500, 1000], max_amount: 5000 }));
      seedConnectors(t3, "velora");
      for (const w of DEMO.stores.velora.warehouses) run("INSERT INTO warehouses(tenant_id,name,code,country,region) VALUES(?,?,?,?,?)", t3, ...w);
      newUser(t3, "Velora Concierge", SEED.veloraEmail, SEED.veloraPw, "admin");
      console.log("  🏬 Demo fixture: velora.localhost (AED/UAE, Tabby BNPL)");
    }
    if (t2) {
      for (const [k, v] of Object.entries(DEMO.stores.aurum.settings)) run("INSERT INTO settings(tenant_id,key,value) VALUES(?,?,?)", t2, k, JSON.stringify(v));
      /* its gift cards' values, in its own currency (the gift_cards capability's settings) */
      run("INSERT INTO capability_values(tenant_id,capability,enabled,params) VALUES(?,?,1,?) ON CONFLICT(tenant_id,capability) DO UPDATE SET params=excluded.params", t2, "gift_cards", JSON.stringify({ denominations: [500, 1000, 2500, 5000, 10000], max_amount: 10000 }));
    }
    /* each seeded deployment's starting connectors are seed data */
    seedConnectors(t1, "master");
    if (t2) seedConnectors(t2, "aurum");
    /* shipping carriers */
    /* the demo store ships with every carrier the provider seed declares in-house */
    {
      const P = require("./providers.js");
      P.SHIPPING_PROVIDERS.filter(c => (P.PROVIDER_SPECS["shipping:" + c.id] || {}).in_house).map(c => c.id)
        .forEach((id, i) => run("INSERT INTO tenant_gateways(tenant_id,provider_id,is_primary,mode,config,position) VALUES(?,?,?,'live','{}',?)", t1, "ship:" + id, i === 0 ? 1 : 0, i));
    }

    console.log(`  🏬 Master deployment seeded: luxora (${get("SELECT COUNT(*) c FROM products WHERE tenant_id=?", t1).c} products)` + (t2 ? `, demo fixtures: aurum (${get("SELECT COUNT(*) c FROM products WHERE tenant_id=?", t2).c} products)` : ""));
  }
  /* The master's own deployment is a platform fact, not a convention: one row marks
     which deployment the platform itself is, so a bare-host request, the console and
     every engine resolve to it without enumerating tenants. Self-heals to the seed
     root, then the first tenant — an existing DB upgrades without losing a row. */
  if (!get("SELECT 1 ok FROM platform_settings WHERE key='master_deployment'")) {
    const root = get("SELECT id FROM tenants WHERE slug='luxora'") || get("SELECT id FROM tenants ORDER BY id LIMIT 1");
    if (root) require("./settings.js").initPlatform("master_deployment", root.id);
  }
  if (get("SELECT COUNT(*) c FROM plans").c === 0) {
    const pcur = require("./defaults.js").platformCurrency();
    run("INSERT INTO plans(name,price_month,currency,max_products,max_orders_month,position) VALUES('Starter',0,?,60,100,0)", pcur);
    run("INSERT INTO plans(name,price_month,currency,max_products,max_orders_month,position) VALUES('Growth',49,?,500,2000,1)", pcur);
    run("INSERT INTO plans(name,price_month,currency,max_products,max_orders_month,position) VALUES('Enterprise',299,?,100000,100000,2)", pcur);
    const t1 = get("SELECT id FROM tenants WHERE slug='luxora'").id;
    const t2row = get("SELECT id FROM tenants WHERE slug='aurum'");
    run("INSERT INTO subscriptions(tenant_id,plan_id,status) VALUES(?,2,'active')", t1);
    if (t2row) run("INSERT INTO subscriptions(tenant_id,plan_id,status) VALUES(?,1,'trialing')", t2row.id);
    const t3row = get("SELECT id FROM tenants WHERE slug='velora'");
    if (t3row) run("INSERT INTO subscriptions(tenant_id,plan_id,status) VALUES(?,3,'active')", t3row.id);
    require("./row-records.js").created("invoice", () => run("INSERT INTO invoices(tenant_id,number,period_start,period_end,amount,currency,status,paid_at,note) VALUES(?, 'INV-2026-0001', date('now','-1 month'), date('now'), 49, ?, 'paid', datetime('now','-20 days'), 'Growth plan — monthly')", t1, pcur));
    require("./row-records.js").created("invoice", () => run("INSERT INTO invoices(tenant_id,number,period_start,period_end,amount,currency,status,note) VALUES(?, 'INV-2026-0002', date('now'), date('now','+1 month'), 49, ?, 'draft', 'Growth plan — monthly')", t1, pcur));
    console.log("  💳 Plans, subscriptions & invoices seeded");
  }
  if (!get("SELECT id FROM platform_admins WHERE email=?", SEED.platformEmail)) newPlatformAdmin("Platform Owner", SEED.platformEmail, SEED.platformPw);
  console.log("  🛰  Platform admin: " + SEED.platformEmail + (process.env.NODE_ENV === "production" ? " · credentials stored in database" : process.env.PLATFORM_PASSWORD ? " · password from env" : " · local seed default (override: PLATFORM_PASSWORD)"));
  /* the platform-wide base brand stores inherit from. Seeded once so a GET returns a real
     row (and a console PUT has something to restore to) — mirrors settings.DEFAULTS. */
  if (!get("SELECT id FROM platform_branding WHERE id=1"))
    run(`INSERT INTO platform_branding(id, name, logo, tagline, colors, fonts) VALUES(1, 'LUXORA', '', 'Curated commerce, delivered beautifully.', ?, ?)`,
      JSON.stringify({ accent: "#C6A15B", header: "#0C0E13" }),
      JSON.stringify({ display: "Didot", body: "Inter" }));
  /* the login-screen hint used to probe a stored list of the seed passwords — which held the
     operator's real PLATFORM_PASSWORD / ADMIN_PASSWORD in plaintext whenever they were set
     from the environment, and the public hint endpoint then returned them. The hint now only
     ever tests the published defaults (lib/api.js DEMO_DEFAULT_PASSWORDS); any stored list
     from an earlier boot is purged. */
  require("./settings.js").dropPlatform("demo_passwords");
  const t1 = get("SELECT id FROM tenants WHERE slug='luxora'").id;
  if (!get("SELECT id FROM users WHERE tenant_id=? AND email=?", t1, SEED.demoEmail)) {
    const uid = newUser(t1, "Demo Shopper", SEED.demoEmail, SEED.demoPw, "customer");
    const owner = `t${t1}:u:${uid}`;
    run("INSERT INTO cart_items(owner,product_id,qty) VALUES(?,?,2)", owner, "LX-ELS-001");
    run("INSERT INTO cart_items(owner,product_id,qty) VALUES(?,?,1)", owner, "LX-KIT-001");
    const r = run(`INSERT INTO orders(tenant_id,owner,num,name,address,city,state,zip,ship_option,pay_method,sub,ship_fee,gift_used,tax,total,eta_days,status,created_at)
                   VALUES(?,?,'112-1234567-8901234','Demo Shopper','1219 Second Ave','Seattle','WA','98109','std','card',173.97,0,0,15.44,189.41,2,'delivered',datetime('now','-6 days'))`, t1, owner);
    run("INSERT INTO order_items(order_id,product_id,qty,price) VALUES(?,?,?,?)", Number(r.lastInsertRowid), "LX-CMP-005", 1, 104.90);
    run("INSERT INTO order_items(order_id,product_id,qty,price) VALUES(?,?,?,?)", Number(r.lastInsertRowid), "LX-FAS-001", 1, 69.07);
    require("./order-records.js").change(Number(r.lastInsertRowid), () => null);
    seedRetention(t1, owner);
  }
  if (!get("SELECT id FROM users WHERE tenant_id=? AND email=?", t1, SEED.adminEmail))
    newUser(t1, "Store Admin", SEED.adminEmail, SEED.adminPw, "admin");
  const aurum = get("SELECT id FROM tenants WHERE slug='aurum'");
  if (aurum && !get("SELECT id FROM users WHERE tenant_id=? AND email=?", aurum.id, SEED.aurumEmail))
    newUser(aurum.id, "Aurum Concierge", SEED.aurumEmail, SEED.aurumPw, "admin");
  const velora = get("SELECT id FROM tenants WHERE slug='velora'");
  console.log("  🔑 Master deployment admin: " + SEED.adminEmail + " · fixture admins: " + [aurum && SEED.aurumEmail, velora && SEED.veloraEmail].filter(Boolean).join(" · ") + (process.env.NODE_ENV === "production" ? " · credentials stored in database" : " · local seed defaults where unset (rotate in console)"));
  if (!get("SELECT 1 ok FROM platform_settings WHERE key='demo_hint'"))
    require("./settings.js").initPlatform("demo_hint", { enabled: process.env.LUXORA_DEMO_HINT !== "0", platformEmail: SEED.platformEmail, storeAdminHint: true });
  /* which stores the console refuses to delete is DATA (editable in Data Studio), never a
     slug in code. Seeded from the first-booted store — the platform's own demo tenant — so
     the guard is honest on a warm DB without naming any store. */
  if (!get("SELECT 1 ok FROM platform_settings WHERE key='protectedStores'")) {
    const demo = get("SELECT slug FROM tenants ORDER BY id LIMIT 1");
    if (demo) require("./settings.js").initPlatform("protectedStores", [demo.slug]);
  }
  /* upgrade self-heal: ensure universal-model data (serialization, variant groups, compliance, suppliers, i18n, B2B) exists for every tenant, incl. installs that predate these features. idempotent per tenant. */
  for (const tt of all("SELECT id FROM tenants")) { try { seedAdvanced(tt.id); } catch (e) { console.error("advanced backfill", tt.id, e.message); } }
  audit(null, "system", null, "platform", "boot", "system", null, `tenants=${get("SELECT COUNT(*) c FROM tenants").c}`);
}

/* ---------------- audit ---------------- */
function audit(tenantId, actorType, actorId, actorName, action, entity, entityId, meta, ip, traceId) {
  try {
    /* callers can pass objects for guest actors (e.g. the whole session as the
       "name"); the audit row is typed columns, so coerce before binding — an
       unbindable value used to silently drop the audit entry */
    const nameStr = actorName == null ? "" : (typeof actorName === "object" ? JSON.stringify(actorName) : String(actorName));
    const idVal = actorId == null ? null : (typeof actorId === "object" ? JSON.stringify(actorId) : actorId);
    const scope = tenantId == null ? "p" : String(tenantId);
    /* the last link is read and the next written in one transaction holding the chain's lock, so
       servers sharing the database never both build on the same link */
    require("./kernel.js").internal.tx(() => {
    serialize("audit:" + scope);
    const prev = tenantId == null
      ? get("SELECT hash h FROM audit_log WHERE tenant_id IS NULL ORDER BY id DESC LIMIT 1")
      : get("SELECT hash h FROM audit_log WHERE tenant_id=? ORDER BY id DESC LIMIT 1", Number(tenantId));
    const prevHash = (prev && prev.h) || "GENESIS";
    const ipStr = typeof ip === "string" ? ip : (ip && ip.socket && ip.socket.remoteAddress) || "";
    const trace = traceId || (ip && ip.__trace) || null;
    let metaStr;
    if (typeof meta === "string") metaStr = meta;
    else { try { metaStr = JSON.stringify(meta == null ? {} : meta); } catch (e) { require("./logger.js").failed("lib/db.js", e); metaStr = "{}"; } }
    const payload = { tenant: tenantId, actor: actorName || null, action, entity: entity || null, ref: (entityId == null || entityId === "") ? null : String(entityId), meta: metaStr, ip: ipStr };
    const hash = sec.chainRow(prevHash, payload);
    run("INSERT INTO audit_log(tenant_id,actor_type,actor_id,actor_name,action,entity,entity_id,meta,ip,prev_hash,hash,trace_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tenantId, actorType, idVal, nameStr, action, entity, entityId == null ? null : String(entityId),
      payload.meta, ipStr, prevHash, hash, trace);
    });
  } catch (e) { console.error("audit failed", e.message); }
}
function auditChainVerify(tenantId) {
  const rows = tenantId == null ? all("SELECT * FROM audit_log WHERE tenant_id IS NULL ORDER BY id") : all("SELECT * FROM audit_log WHERE tenant_id=? ORDER BY id", tenantId);
  let prev = "GENESIS";
  for (const row of rows) {
    const payload = { tenant: row.tenant_id, actor: row.actor_name || null, action: row.action, entity: row.entity || null, ref: row.entity_id || null, meta: row.meta, ip: row.ip || "" };
    const want = sec.chainRow(prev, payload);
    if (row.prev_hash !== prev || row.hash !== want) return { ok: false, broken_at: row.id, expected: want, found: row.hash };
    prev = row.hash;
  }
  return { ok: true, checked: rows.length, head: prev };
}

/* ---------------- helpers ---------------- */
/* The master's own deployment: the one tenant row the platform resolves when no
   store is named — the deployment the platform itself IS, as opposed to any
   additional deployment it has provisioned. The mark is the platform_settings
   row written at bootstrap (operator-visible data, works on any datastore);
   the fallbacks keep an unmarked or legacy DB resolving the same way it always
   did: the seed root slug, then the first tenant by id. */
function masterTenant() {
  const marked = get("SELECT value FROM platform_settings WHERE key='master_deployment'");
  if (marked) {
    const id = Number(JSON.parse(marked.value));
    if (id > 0) { const t = get("SELECT * FROM tenants WHERE id=?", id); if (t) return t; }
  }
  return get("SELECT * FROM tenants WHERE slug='luxora' LIMIT 1") ||
    get("SELECT * FROM tenants ORDER BY id LIMIT 1") || null;
}
/* a seeded deployment's starting connectors (lib/seed/providers.json → FIXTURE_CONNECTORS) */
function seedConnectors(tid, which) {
  for (const c of (require("./seed/providers.json").FIXTURE_CONNECTORS || {})[which] || [])
    run("INSERT INTO tenant_gateways(tenant_id,provider_id,is_primary,mode,config,position) VALUES(?,?,?,?,'{}',?)", tid, c.provider_id, c.primary ? 1 : 0, c.mode, c.position);
}
function ownerFor(session) {
  const t = session.tenant ? session.tenant.id : 1;
  return session.user_id ? `t${t}:u:${session.user_id}` : `t${t}:s:${session.sid}`;
}
function tenantState(sid, tenantId) {
  let st = get("SELECT * FROM tenant_state WHERE sid=? AND tenant_id=?", sid, tenantId);
  if (!st) { run("INSERT INTO tenant_state(sid,tenant_id) VALUES(?,?)", sid, tenantId); st = { zip: "98109", gift_balance: 0 }; }
  return st;
}
function setTenantState(sid, tenantId, patch) {
  tenantState(sid, tenantId);
  if (patch.zip != null) run("UPDATE tenant_state SET zip=? WHERE sid=? AND tenant_id=?", patch.zip, sid, tenantId);
  if (patch.gift_balance != null) run("UPDATE tenant_state SET gift_balance=? WHERE sid=? AND tenant_id=?", patch.gift_balance, sid, tenantId);
}
/* Schema-presence checks are used by idempotent migrations and legacy ports.
   Keep the catalog query behind one datastore-neutral helper; SQLite's
   sqlite_master is not available on Postgres. */
function tableExists(name) {
  const n = String(name || "");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return false;
  return USE_PG
    ? !!get("SELECT 1 AS present FROM information_schema.tables WHERE table_schema=current_schema() AND table_name=?", n)
    : !!get("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?", n);
}
/* THE reader of a JSON value kept in a column (one owner per concept; 74 modules each carried a copy
   that swallowed the parse error). Empty (null or "") gives `whenEmpty`; a value that is not a
   string is already parsed and comes back as it is; text that does not parse is reported, never
   hidden, and gives `whenUnreadable` (by default `whenEmpty`), so one damaged row degrades one
   field instead of a page while the fault stays visible in the log. The report names the length
   and a short head of the value, never the whole of it. */
function readJson(value, whenEmpty, whenUnreadable) {
  if (value == null || value === "") return whenEmpty;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); }
  catch (e) {
    console.error("[stored JSON unreadable] " + e.message + " — " + value.length + " chars, starts " + JSON.stringify(value.slice(0, 24)));
    return whenUnreadable === undefined ? whenEmpty : whenUnreadable;
  }
}
/* THE reader of JSON text that comes from outside (an HTTP reply, a webhook body, a request field),
   where text that is not JSON is an ordinary answer, not damage: it gives null for a syntax error,
   and any other failure is raised. Stored values use readJson, which reports. */
function jsonOrNull(text) {
  if (typeof text !== "string" || text === "") return null;
  try { return JSON.parse(text); }
  catch (e) { if (e instanceof SyntaxError) return null; throw e; }
}
/* the columns a table has, read from the catalogue — never by a failing statement, which would
   abort the surrounding transaction on Postgres */
function columnsOf(table) {
  const t = String(table || "");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) throw new Error("columnsOf: not a table name: " + t);
  return USE_PG
    ? all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?", t).map(c => c.name)
    : all("PRAGMA table_info(" + t + ")").map(c => c.name);
}
/* THE one way a column is added to a table an older install created without it (one owner per
   concept): only when the table lacks it, and every other failure is raised. The pattern it
   replaces ran ALTER TABLE and swallowed any error to mean "already there", which also hid a
   misspelt table, a bad declaration or a locked database. A table that does not exist is a fault
   in the boot order, not an install that predates the column, so it is raised too. */
function addColumn(table, declaration) {
  const decl = String(declaration || "").trim();
  const col = decl.split(/\s+/)[0];
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(col)) throw new Error("addColumn: not a column declaration: " + decl);
  if (!tableExists(table)) throw new Error("addColumn: no table " + table + " to add " + col + " to");
  if (columnsOf(table).includes(col)) return false;
  exec("ALTER TABLE " + table + " ADD COLUMN " + decl);
  return true;
}

/* the exports are visible before the bootstrap runs: seeding a store reads the platform master,
   which stands on the kernel, which reads this module (breaks the circular require) */
/* the persistence layer names its own driver (LAW-015): the embedded one, and the one in use */
const EMBEDDED = "sqlite";
const DRIVER = USE_PG ? "postgres" : EMBEDDED;
/* a lock for one hash chain inside the current transaction, held to its end, so two servers adding
   to one chain queue for it instead of both reading the same last link. The embedded database takes
   its one write lock at BEGIN IMMEDIATE and needs no other. */
function serialize(name) {
  if (!USE_PG) return;
  const k = crypto.createHash("sha256").update(String(name)).digest().readInt32BE(0);
  get("SELECT pg_advisory_xact_lock(?) AS held", k);
}
/* loads the sample content into one store on the operator's request (platform console → Stores →
   Load sample content): the sample products, home banners and cards, the store's sample shelf
   products, and — only when asked — their invented ratings and reviews. Idempotent: products and
   banners already there are kept. Works the same in production, because it is an explicit
   choice for one store, never a default. */
function seedSampleContent(tenantId, opts) {
  const o = opts || {};
  const t = get("SELECT id FROM tenants WHERE id=?", Number(tenantId)); if (!t) return { error: "Unknown store" };
  const before = get("SELECT COUNT(*) c FROM products WHERE tenant_id=?", t.id).c;
  SAMPLE.catalog = true; SAMPLE.reviews = !!o.reviews;
  try {
    seedTenantHome(t.id, null);
    seedTenantCatalog(t.id, null);
    seedVerticalProducts(t.id, null);
  } finally { SAMPLE.catalog = false; SAMPLE.reviews = false; }
  const after = get("SELECT COUNT(*) c FROM products WHERE tenant_id=?", t.id).c;
  return { ok: true, added: after - before, products: after, reviews: !!o.reviews };
}
module.exports = { seedSampleContent, DRIVER, EMBEDDED, serialize, verifyUserAsync, verifyPlatformAdminAsync, newUserAsync, setUserPasswordAsync, passwordReusedAsync, db, DB_PATH, USE_PG, DEPT_TO_INDUSTRY, exec, run, all, get, tableExists, columnsOf, addColumn, readJson, jsonOrNull, newUser, verifyUser, newPlatformAdmin, verifyPlatformAdmin, hashPasswordFor, ownerFor, masterTenant, tenantState, setTenantState, addLink, resolveLinks, flushPendingRels, audit, auditChainVerify, passwordReused, setUserPassword, setKdfVersion, seedTenantCatalog, seedTenantDepartments, seedTenantBrands, seedTenantHome, seedMeta, seedTaxonomy, stamp };

/* the bootstrap seeds the platform through modules that read this one. When this module is loaded
   first (server.js does), that runs now, as it always has. When another platform module is still
   loading — it required this one at its top, and the seeding would read its unfinished exports
   (a circular read: undefined vocabularies, "… is not a function") — the bootstrap runs as soon as
   the current synchronous load completes, before any request or timer. */
function boot() {
  bootstrap();

  /* seed geo/provider registries AFTER exports are visible (breaks the circular require) */

  try { require("./registry.js").seedRegistries(); } catch (e) { console.error("registry seed failed:", e.message); }
  /* the consoles' menus are rows (lib/consoles.js) */
  try { require("./consoles.js").sync(); } catch (e) { console.error("console menus failed:", e.message); }
  /* every order is on the kernel with its lines and buyer (lib/order-records.js), then its
     returns and payments (lib/row-records.js) */
  try { require("./order-records.js").importRows(); } catch (e) { console.error("order import failed:", e.message); }
  try { require("./row-records.js").importRows(); } catch (e) { console.error("record import failed:", e.message); }
  /* the books post from payments and invoices from now on; what they never saw gets its entries (lib/books.js) */
  try { require("./books.js").importRows(); } catch (e) { console.error("books import failed:", e.message); }
  /* every product's offering is on the kernel (lib/offerings.js) */
  try { require("./offerings.js").importRows(); } catch (e) { console.error("offering import failed:", e.message); }
  /* every account's person is on the kernel (lib/parties.js) */
  try { require("./parties.js").importRows(); } catch (e) { console.error("party import failed:", e.message); }
  /* every unit of value is on the kernel (lib/value-units.js) */
  try { require("./value-units.js").importRows(); } catch (e) { console.error("value import failed:", e.message); }
  /* every store is on the kernel with its jurisdiction and the places it serves (lib/stores.js) */
  try { require("./stores.js").importStores(); } catch (e) { console.error("store import failed:", e.message); }
  /* what each store sells in is on the kernel, with the platform's defaults (lib/local-currency.js) */
  try { const LC = require("./local-currency.js"); LC.declare(); LC.importStores(); } catch (e) { console.error("currency settings import failed:", e.message); }
  try { require("./parcel-units.js").declare(); } catch (e) { console.error("parcel unit settings failed:", e.message); }
  try { require("./tax.js").declare(); } catch (e) { console.error("tax basis setting failed:", e.message); }
  try { require("./price-book.js").declare(); } catch (e) { console.error("price book settings failed:", e.message); }
  /* a warm DB predating the relationship primitive's unique edge index carries duplicate
     projection rows (each reconcile pass re-inserted the same edge). Deduplicate once, keeping
     the lowest id per edge, so the unique index can be created — and afterwards INSERT OR IGNORE
     actually ignores, which is what makes reconcileLinks idempotent. Guarded: a fresh DB has no
     duplicates and this writes nothing. */
  try {
    const dups = all("SELECT tenant_id, from_id, to_id, type, COUNT(*) n FROM relationships GROUP BY tenant_id, from_id, to_id, type HAVING COUNT(*) > 1");
    if (dups.length) for (const d of dups)
      run("DELETE FROM relationships WHERE tenant_id=? AND from_id=? AND to_id=? AND type=? AND id NOT IN (SELECT MIN(id) FROM relationships WHERE tenant_id=? AND from_id=? AND to_id=? AND type=?)",
        d.tenant_id, d.from_id, d.to_id, d.type, d.tenant_id, d.from_id, d.to_id, d.type);
  } catch (e) { console.error("relationship dedup failed:", e.message); }
  /* registries seeded after exports so the circular require sees the full db module */

  /* brands are first-class data: repair any tenant whose products still carry legacy
     free-text brand strings, promoting each distinct value to a brands row once.
     Idempotent and boot-only — an operator's brand rows are never overwritten. */
  try { for (const t of (all("SELECT id FROM tenants") || [])) seedTenantBrands(t.id); } catch (e) { console.error("brand backfill failed:", e.message); }

  /* the six-platform parity layer seeds its own registries (statuses, kinds, tiers,
     categories — all editable in Data Studio) and a demonstration dark store so the
     quick-commerce capability is live on first boot for the flagship store. Every
     seed here is idempotent and never overwrites an operator's edit. */
  try { require("./parity-registries.js").seed(); } catch (e) { console.error("parity registries seed failed:", e.message); }
  /* RBAC roles follow the code when nobody has edited them, so a new console section
     or role ships without resetting an operator's tuning. */
  try { require("./rbac.js").seed(); } catch (e) { console.error("rbac seed failed:", e.message); }
  /* platform-console roles ship on the same self-heal contract: they follow the code
     until an operator edits them, and the seeded owner keeps full access regardless */
  try { require("./prbac.js").seed(); } catch (e) { console.error("platform rbac seed failed:", e.message); }
  /* the capability layer: the catalog (what is configurable) and the presets
     (named blends) become rows once and are never overwritten thereafter. Each demo
     store is composed as what it IS on FIRST boot only — the presence of a
     capability_values row is the "operator owns this now" marker, so a re-boot never
     resets a parameter someone tuned, and the console surface follows the composition
     (lib/authz.js), not a hardcoded menu:
       luxora  — the flagship marketplace: commerce + B2B trade + quick-commerce
       aurum   — an industry marketplace: commerce + B2B trade, no rapid delivery
       velora  — a single-brand house: no marketplace composition at all */
  try {
    const caps = require("./capabilities.js");
    caps.seed(); caps.seedPresets();
    const DEMO_COMPOSITIONS = { luxora: ["blend_marketplace", "blend_b2b_trade", "blend_quick_commerce"], aurum: ["blend_marketplace", "blend_b2b_trade"] };
    for (const [slug, blends] of Object.entries(DEMO_COMPOSITIONS)) {
      const t = get("SELECT id FROM tenants WHERE slug=?", slug);
       /* A capability row is not a composition marker: feature migration and
          storefront defaults may create one before the demo blend is applied.
          The assignment ledger is the authoritative marker for a composed demo;
          using it keeps the seeded platform shape complete without overwriting
          later operator edits. */
       if (t && !get("SELECT 1 FROM capability_preset_assignments WHERE tenant_id=? LIMIT 1", t.id))
         for (const b of blends) caps.applyPreset(t.id, b);
    }
  } catch (e) { console.error("capability seed failed:", e.message); }
  try {
    /* E17 · the mobility universe — registries the console renders (statuses, legal
       transitions, vehicle kinds, fare rules) plus a worked demo so a ride-hailing
       store is observable on first boot. Seeded ONCE (the presence marker below),
       so an operator's edits survive every reboot. */
    const mob = require("./mobility.js");
    mob.seed();
    const flagship = get("SELECT id FROM tenants WHERE slug='luxora'");
    if (flagship && !get("SELECT 1 FROM drivers WHERE tenant_id=? LIMIT 1", flagship.id))
      mob.seedDemo(flagship.id);
  } catch (e) { console.error("mobility seed failed:", e.message); }
  try {
    /* E18 · the operations universe — registries the console renders (statuses for
       purchase requests, work orders, projects, tasks, approval kinds) plus a worked
       demo so an ERP composition is observable on first boot. Seeded ONCE (the presence
       marker below), so an operator's edits survive every reboot. */
    const ops = require("./operations.js");
    ops.seed();
    const flagship = get("SELECT id FROM tenants WHERE slug='luxora'");
    if (flagship && !get("SELECT 1 FROM employees WHERE tenant_id=? LIMIT 1", flagship.id))
      ops.seedDemo(flagship.id);
  } catch (e) { console.error("operations seed failed:", e.message); }
  try {
    const qc = require("./qcommerce.js");
    const flagship = get("SELECT id FROM tenants WHERE slug='luxora'");
    if (flagship) qc.seedDemo(flagship.id);
  } catch (e) { console.error("qcommerce demo seed failed:", e.message); }
  /* the feature gates: binding point → the capability that opens it (lib/seed/gates.json) */
  try { require("./gates.js").seed(); } catch (e) { console.error("gates seed failed:", e.message); }
  /* every list's declared default row (lib/seed/defaults.json) is flagged once every seeder has run */
  try { require("./defaults.js").seed(); } catch (e) { console.error("defaults seed failed:", e.message); }
  /* the Universal Wallet: its definitions, then the single-balance wallets carried in as opening journals (once) */
  try { require("./wallet.js").seed(); require("./wallet.js").migrate(); } catch (e) { console.error("wallet seed failed:", e.message); }
  /* gift cards: the kernel kind, and the first gift-voucher table's cards moved onto it (once) */
  try { require("./giftcards.js").seed(); } catch (e) { console.error("gift cards seed failed:", e.message); }
  /* the coupon and voucher domains: their kinds, and their writers registered with the offers
     engine and the incentive kernel (each domain owns its own codes and its own grant) */
  try { require("./coupons.js").seed(); require("./coupons.js").register(); } catch (e) { console.error("coupons seed failed:", e.message); }
  try { require("./vouchers.js").seed(); require("./vouchers.js").register(); } catch (e) { console.error("vouchers seed failed:", e.message); }
  try { require("./giftcards.js").register(); } catch (e) { console.error("gift cards register failed:", e.message); }
}
const midLoad = Object.values(require.cache).some(m => m.filename !== __filename && m.filename.startsWith(__dirname + require("path").sep) && !m.loaded);
if (midLoad) setImmediate(boot); else boot();
