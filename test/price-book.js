/* The price book (lib/price-book.js): every module, capability, plan and add-on has price terms —
   free, one-time, recurring or per unit — derived from the item, its group or its kind, for the
   store, a place it serves or the platform, in a time window; else the item's catalogue price; else
   free. The platform bills it itself: one-time at once, recurring each period at the price in force
   when it renews, usage metered and invoiced; unpaid past the grace days falls back, paid comes back;
   a store on free billing pays nothing. Runs a real server on its own throwaway database. */
"use strict";
const path = require("path");
const fs = require("fs");
const DB = path.join(__dirname, "price-book.db");
process.env.LX_DB = DB;
const { spawn } = require("child_process");
const PORT = 8905;
const BASE = `http://localhost:${PORT}`;
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : ""))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mk = () => {
  const c = new Map();
  const H = () => [...c].map(x => x[0] + "=" + x[1]).join("; ");
  return async (p, m, b) => {
    const o = { method: m || "GET", headers: Object.assign({ Cookie: H() }, m && m !== "GET" ? { "x-csrf": c.get("azc") || "", Origin: BASE, "Content-Type": "application/json" } : {}) };
    if (b !== undefined) o.body = JSON.stringify(b);
    const r = await fetch(BASE + p, o);
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(k => { const kv = k.split(";")[0], i = kv.indexOf("="); c.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); });
    const text = await r.text();
    let body; try { body = JSON.parse(text); } catch (e) { body = { _raw: text }; }
    return { status: r.status, body };
  };
};
const alive = async () => { try { return (await fetch(BASE + "/healthz")).ok; } catch (e) { return false; } };
const Q = "?store=luxora";

(async () => {
  for (const s of ["", "-wal", "-shm"]) { try { fs.rmSync(DB + s, { force: true }); } catch (e) { } }
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT, LX_DB: DB, LX_LOG: "", LX_OFFLINE: "1" }, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = ""; srv.stderr.on("data", d => { stderr += d; });
  for (let i = 0; i < 360 && !(await alive()); i++) await sleep(500);
  if (!(await alive())) { console.error("server failed to boot\n" + stderr); process.exit(1); }
  const quiet = console.log; console.log = () => { };
  const db = require("../lib/db.js");
  console.log = quiet;
  try {
    const A = mk(); await A("/api/session" + Q);
    ok((await A("/api/auth/login" + Q, "POST", { email: "admin@luxora.shop", password: "admin123" })).status === 200, "store admin signs in");
    const P = mk(); await P("/api/session");
    ok((await P("/api/platform/login", "POST", { email: "platform@luxora.shop", password: "platform123" })).status === 200, "platform admin signs in");
    const tid = db.get("SELECT id FROM tenants WHERE slug='luxora'").id;
    const price = async (kind, key) => ((await A("/api/admin/billing/pricing" + Q)).body.items || []).find(i => i.kind === kind && i.key === key);
    const set = b => P("/api/platform/billing/pricing/price", "PUT", b);
    const run = () => P("/api/platform/billing/pricing/run", "POST", {});
    const items = () => db.all("SELECT * FROM billing_items WHERE tenant_id=? ORDER BY id", tid);
    const inv = id => db.get("SELECT * FROM invoices WHERE id=?", id);

    console.log("▸ WHAT EVERYTHING COSTS, AND WHY");
    const book = (await P("/api/platform/billing/pricing")).body;
    ok(book.models.map(m => m.key).join() === "free,one_time,recurring,usage" && book.kinds.capability.groups.includes("fintech"), "the models and the groups come from the registry and the items' own records", book.kinds);
    const mod = book.items.find(i => i.kind === "module" && i.key === "tax-perline");
    ok(mod && mod.terms.model === "one_time" && mod.terms.amount === 39 && mod.origin === "catalogue", "a module with no price set costs its catalogue price, once", mod);
    ok(book.items.find(i => i.kind === "capability" && i.key === "escrow").terms.model === "free", "a capability with no price is free");
    ok(book.items.some(i => i.kind === "plan" && i.terms.model === "recurring") && book.items.some(i => i.kind === "addon" && i.key === "ai_units" && i.terms.model === "usage"), "plans are recurring and add-ons carry their own terms, usage included");

    console.log("▸ FROM THE ITEM, ITS GROUP OR ITS KIND — FOR EVERY STORE, A PLACE OR ONE STORE");
    ok((await set({ kind: "capability", key: "fintech", level: "group", terms: { model: "recurring", amount: 10, interval: "month" } })).status === 200, "the platform prices a whole group");
    let esc = await price("capability", "escrow");
    ok(esc.terms.amount === 10 && esc.level === "group" && esc.origin === "platform", "a capability of that group costs the group's price", esc);
    await set({ kind: "capability", key: "escrow", level: "item", terms: { model: "one_time", amount: 25 } });
    esc = await price("capability", "escrow");
    ok(esc.terms.model === "one_time" && esc.terms.amount === 25 && esc.level === "item", "the item's own price is more particular than its group's", esc);
    await set({ kind: "capability", key: "escrow", level: "item", terms: { model: "free" }, tenant_id: tid });
    esc = await price("capability", "escrow");
    ok(esc.terms.model === "free" && esc.origin === "store", "one store can be given its own price", esc);
    await set({ kind: "capability", key: "escrow", level: "item", terms: null, tenant_id: tid });
    ok((await price("capability", "escrow")).terms.amount === 25, "clearing the store's own price returns it to the platform's");
    await set({ kind: "capability", key: "all", level: "kind", terms: { model: "recurring", amount: 1, interval: "year" } });
    const outside = book.items.find(i => i.kind === "capability" && i.group && i.group !== "fintech");
    const other = await price("capability", outside.key);
    ok(other.level === "kind" && other.terms.interval === "year", "a capability with nothing more particular costs its kind's price", other);
    await set({ kind: "capability", key: "all", level: "kind", terms: null });
    const later = await set({ kind: "addon", key: "extra_products", level: "item", terms: { model: "recurring", amount: 9, interval: "month" }, from: "2999-01-01T00:00:00Z" });
    ok(later.status === 200 && (await price("addon", "extra_products")).terms.amount === 5, "a price that starts later does not apply yet");
    ok((await set({ kind: "module", key: "tax-perline", terms: { model: "monthly", amount: 1 } })).status === 400 && (await set({ kind: "widget", key: "x", terms: { model: "free" } })).status === 404, "unknown models and kinds are refused");

    console.log("▸ BILLED BY THE PLATFORM ITSELF");
    const buy = await A("/api/modules/purchase" + Q, "POST", { module_id: "tax-perline" });
    const mi = items().find(r => r.kind === "module" && r.item === "tax-perline");
    ok(buy.status === 200 && mi && mi.model === "one_time" && mi.invoice_id && inv(mi.invoice_id).amount >= 39, "a one-time module is invoiced once when it is taken", { buy: buy.body, mi });
    await set({ kind: "capability", key: "escrow", level: "item", terms: { model: "recurring", amount: 12, interval: "month", trial_days: 14 } });
    await A("/api/capabilities/enable" + Q, "POST", { capability: "escrow" });
    let ci = items().find(r => r.kind === "capability" && r.item === "escrow" && r.status !== "ended");
    ok(ci && ci.status === "trial" && !ci.invoice_id, "a recurring price with a trial starts with the trial, nothing invoiced", ci);
    db.run("UPDATE billing_items SET period_end=datetime('now','-1 minute') WHERE id=?", ci.id);
    await set({ kind: "capability", key: "escrow", level: "item", terms: { model: "recurring", amount: 15, interval: "month" } });
    const r1 = (await run()).body;
    ci = db.get("SELECT * FROM billing_items WHERE id=?", ci.id);
    ok(r1.renewed >= 1 && ci.status === "active" && ci.amount === 15 && ci.invoice_id && inv(ci.invoice_id).amount >= 15, "when the trial ends it renews at the price in force that day", { r1, ci });

    console.log("▸ UNPAID FALLS BACK, PAID COMES BACK");
    db.run("UPDATE invoices SET issued_at=datetime('now','-10 days') WHERE id=?", mi.invoice_id);
    const r2 = (await run()).body;
    const fell = db.get("SELECT * FROM billing_items WHERE id=?", mi.id);
    ok(r2.fellBack >= 1 && fell.status === "fallback" && (db.get("SELECT status FROM tenant_modules WHERE tenant_id=? AND module_id='tax-perline'", tid) || {}).status !== "installed", "an invoice unpaid past the grace days switches what it pays for off", { r2, fell });
    db.run("UPDATE invoices SET status='paid' WHERE id=?", mi.invoice_id);
    await run();
    ok(db.get("SELECT status FROM billing_items WHERE id=?", mi.id).status === "active" && db.get("SELECT status FROM tenant_modules WHERE tenant_id=? AND module_id='tax-perline'", tid).status === "installed", "paying it brings it back");
    await P("/api/platform/billing/pricing/settings", "PUT", { tenant_id: tid, onUnpaid: "keep" });
    db.run("UPDATE invoices SET issued_at=datetime('now','-30 days'), status='draft' WHERE id=?", ci.invoice_id);
    await run();
    ok(db.get("SELECT status FROM billing_items WHERE id=?", ci.id).status === "unpaid" && db.get("SELECT enabled FROM capability_values WHERE tenant_id=? AND capability='escrow'", tid).enabled === 1, "a store set to keep what it has stays on, marked unpaid");
    await P("/api/platform/billing/pricing/settings", "PUT", { tenant_id: tid, onUnpaid: null });

    console.log("▸ ADD-ONS AND USAGE");
    const add = await A("/api/admin/billing/addons" + Q, "POST", { key: "extra_products", units: 2 });
    ok(add.status === 200 && add.body.item.units === 2 && inv(add.body.item.invoice_id).amount >= 10, "two units of an add-on are billed at its price per unit", add.body);
    const PB = require("../lib/price-book.js");
    ok(PB.allowance(tid, "max_products") === 200, "…and raise the plan's limit by what they add");
    PB.use(tid, "ai_units", 1000);
    db.run("UPDATE usage_records SET period='2000-01' WHERE tenant_id=? AND kind='addon:ai_units'", tid);
    const r3 = (await run()).body;
    ok(r3.usage >= 1 && db.get("SELECT COUNT(*) n FROM invoice_lines WHERE tenant_id=? AND kind='usage' AND description LIKE 'AI usage%'", tid).n >= 1, "usage is metered at its unit price and invoiced after its month", r3);
    ok((await A("/api/admin/billing/addons/extra_products" + Q, "DELETE")).status === 200 && PB.allowance(tid, "max_products") === 0, "giving the add-on up takes its allowance away");

    console.log("▸ COMPLETELY FREE");
    await P("/api/platform/billing/pricing/settings", "PUT", { tenant_id: tid, mode: "free" });
    const paidKey = book.items.find(i => i.kind === "module" && i.terms.model !== "free" && i.key !== "tax-perline" && !db.get("SELECT 1 x FROM tenant_modules WHERE tenant_id=? AND module_id=? AND status='installed'", tid, i.key)).key;
    const freeMod = await price("module", paidKey);
    ok(freeMod && freeMod.terms.model === "free" && freeMod.origin === "mode", "a store on free billing is charged nothing for anything", freeMod);
    const n0 = db.get("SELECT COUNT(*) n FROM invoices WHERE tenant_id=?", tid).n;
    await A("/api/modules/purchase" + Q, "POST", { module_id: paidKey });
    ok(db.get("SELECT COUNT(*) n FROM invoices WHERE tenant_id=?", tid).n === n0, "…and a paid module it takes raises no invoice");
    ok((await P("/api/platform/billing/pricing/settings", "PUT", { mode: "gratis" })).status === 400, "a billing mode that is not on the list is refused");
    await P("/api/platform/billing/pricing/settings", "PUT", { tenant_id: tid, mode: null });
    ok((await price("module", paidKey)).origin !== "mode", "clearing the store's own mode returns it to the platform's");
    ok((await A("/api/platform/billing/pricing")).status >= 400, "a store admin cannot read or set the platform's price book");
  } catch (e) { failed++; console.log("  ✗ threw: " + (e.stack || e.message)); }
  srv.kill();
  for (const s of ["", "-wal", "-shm"]) { try { fs.rmSync(DB + s, { force: true }); } catch (e) { } }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
