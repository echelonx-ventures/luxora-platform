/* LUXORA Platform - Universal Unique IDs: every row in every table gets a UUIDv4
   at insert time via SQLite triggers (covers seeds, API, entity engine, manual SQL). */
"use strict";

const TABLES = [
  "tenants", "plans", "subscriptions", "invoices", "audit_log", "platform_admins", "platform_sessions",
  "tokens", "users", "sessions", "tenant_state", "products", "product_bullets", "cart_items", "saved_items",
  "orders", "order_items", "reviews", "view_history", "settings", "departments", "home_banners", "home_cards",
  "skus", "inventory", "warehouses",
  "entity_defs", "entity_data", "countries", "tax_modes", "currencies", "provider_defs", "provider_availability",
  "meta_lists", "tenant_gateways", "custom_providers", "payments", "fx_rates", "platform_settings",
  "links", "context_types", "modules", "tenant_modules", "wallets",
  "serialized_items", "variant_groups", "compliance_records", "suppliers", "product_suppliers", "localizations", "contracts", "tenders",
  "ai_usage", "ai_tasks", "offers", "coupons", "coupon_redemptions", "wallet_entries",
  "invoice_lines", "usage_records", "credit_notes", "billing_events",
  "webhooks", "webhook_deliveries", "entity_meta", "idempotency_keys",
  "stock_transfers", "remittance_records", "inbound_events", "sso_connections", "scim_tokens",
  "goip_touchpoints", "goip_budgets", "goip_settlements", "goip_entitlements",
  "review_replies", "ugc_votes", "qna_questions", "qna_answers",
  "tickets", "ticket_notes",
  "addresses", "recurring_schedules", "recurring_cycles", "memberships",
  "risk_events", "risk_blocklist", "experiments", "exp_assignments", "exp_conversions",
  "rides", "ride_events", "drivers", "vehicles", "surge_zones",
  "employees", "attendance", "payroll_runs", "payroll_lines",
  "purchase_requests", "purchase_request_lines", "work_orders",
  "projects", "tasks", "approvals"
];
/* every table whose rows are records on the master (lib/seed/row-records.json) has a universal ID too */
const RECORD_TABLES = () => Object.values(require("./seed/row-records.json").records).map(r => r.table);
const all = () => [...new Set([...TABLES, ...RECORD_TABLES()])];

const UUID_SQL = `lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',abs(random())%4+1,1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))`;

/* called from lib/db.js during its own boot, before its exports exist: it hands over the catalogue
   helpers it owns (tableExists, addColumn) instead of this module requiring them */
function ensureUids(db, D) {
  for (const t of all()) {
    /* a table listed here may not exist yet on this boot: a module seed that runs later creates
       it. It is skipped by name, not by catching whatever error an ALTER on it would raise. */
    if (!D.tableExists(t)) continue;
    D.addColumn(t, "uid TEXT");
    try { db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_uid ON ${t}(uid)`); } catch (e) { console.error("uid index", t, e.message); }
    try {
      db.exec(`CREATE TRIGGER IF NOT EXISTS trg_${t}_uid AFTER INSERT ON ${t}
               BEGIN UPDATE ${t} SET uid = ${UUID_SQL} WHERE rowid = NEW.rowid; END;`);
    } catch (e) { console.error("uid trigger", t, e.message); }
    /* rows that predate the trigger get their universal ID now */
    const rows = db.prepare(`SELECT rowid FROM ${t} WHERE uid IS NULL`).all();
    if (rows.length) {
      const upd = db.prepare(`UPDATE ${t} SET uid = ${UUID_SQL} WHERE rowid = ?`);
      for (const r of rows) upd.run(r.rowid);
    }
  }
  return all().length;
}

module.exports = { ensureUids, TABLES, UUID_SQL, all };
