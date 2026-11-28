/* The currency a visit is sold in (lib/local-currency.js): a store sells in each place it serves in that
   place's currency, a region in its country's, a shopper may choose among the store's currencies where the
   currency switch is installed, and checkout charges and records what the shopper was shown. A place the
   store does not serve gets the store's currency. Runs a real server on its own throwaway database. */
"use strict";
const path = require("path");
const fs = require("fs");
const DB = path.join(__dirname, "local-currency.db");
/* this process reads the same throwaway database, never the development one */
process.env.LX_DB = DB;
const { spawn } = require("child_process");
const PORT = 8893;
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
const near = (a, b) => Math.abs(a - b) <= 0.02;

(async () => {
  for (const s of ["", "-wal", "-shm"]) { try { fs.rmSync(DB + s, { force: true }); } catch (e) { } }
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT, LX_DB: DB, LX_LOG: "", LX_OFFLINE: "1" }, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = ""; srv.stderr.on("data", d => { stderr += d; });
  for (let i = 0; i < 360 && !(await alive()); i++) await sleep(500);
  if (!(await alive())) { console.error("server failed to boot\n" + stderr); process.exit(1); }
  try {
    const A = mk(); await A("/api/session" + Q);
    ok((await A("/api/auth/login" + Q, "POST", { email: "admin@luxora.shop", password: "admin123" })).status === 200, "store admin signs in");
    const fx = async (from, to) => (await A(`/api/fx?from=${from}&to=${to}&amount=1`)).body.rate;

    console.log("a store with one place sells in one currency");
    const G = mk(); await G("/api/session" + Q);
    const base = (await G("/api/config" + Q)).body;
    const baseCur = base.commerce.currency;
    ok(base.selling && base.selling.current === baseCur && base.selling.why === "store", "the store's currency, said to be the store's", base.selling);
    const pick = (await G("/api/products" + Q + "&limit=3")).body.items.find(p => p.p > 0);
    ok(!!pick, "a product to price");

    console.log("the store serves more places");
    const places0 = (await A("/api/admin/places" + Q)).body;
    const home = places0.jurisdiction;
    ok(places0.places.some(p => p.code === home && p.jurisdiction), "the store serves its jurisdiction", places0);
    const other = ["IN", "DE", "GB", "JP"].find(c => c !== home);
    const added = await A("/api/admin/places" + Q, "POST", { place: other });
    ok(added.status === 200 && added.body.places.some(p => p.code === other && p.currency), "a place is added with its currency", added.body);
    const otherCur = added.body.places.find(p => p.code === other).currency;
    ok(otherCur !== baseCur, "the new place has a currency of its own", { otherCur, baseCur });
    ok((await A("/api/admin/places" + Q, "POST", { place: "NOPE" })).status === 422, "an unknown place is refused");
    ok((await A("/api/admin/places/" + home + Q, "DELETE")).status === 400, "the jurisdiction cannot be dropped");

    console.log("a shopper in that place is sold in its currency");
    const S = mk(); await S("/api/session" + Q);
    const z = await S("/api/zip" + Q, "POST", { zip: "11111", country: other });
    ok(z.status === 200 && z.body.currency.current === otherCur && z.body.currency.why === "place", "saying where they are chooses the currency", z.body.currency);
    ok((await S("/api/zip" + Q, "POST", { zip: "1", country: "ZZZ" })).status === 422, "an unknown place is refused");
    const cfg = (await S("/api/config" + Q)).body;
    ok(cfg.commerce.currency === otherCur && cfg.selling.current === otherCur, "the storefront is priced in it", cfg.selling);
    const rate = await fx(baseCur, otherCur);
    const seen = (await S("/api/products/" + encodeURIComponent(pick.id) + Q)).body;
    const shownPrice = seen.p != null ? seen.p : (seen.product || {}).p;
    ok(near(shownPrice, +(pick.p * rate).toFixed(cfg.commerce.decimals)), "a price is the base price at the exchange rate", { base: pick.p, rate, shownPrice });

    console.log("a region is sold in its country's currency");
    const R = mk(); await R("/api/session" + Q);
    const log = console.log; console.log = () => { };
    const reg = require(path.join(__dirname, "..", "lib", "registry.js"));
    console.log = log;
    const subCode = ((reg.subdivisionsFor(other) || [])[0] || {}).code || null;
    if (subCode) {
      const rz = await R("/api/zip" + Q, "POST", { zip: "2", country: subCode });
      ok(rz.body.currency && rz.body.currency.current === otherCur, "a region inside a served country", rz.body.currency);
    } else console.log("    (no regions listed for " + other + ")");

    console.log("a place the store does not serve gets the store's currency");
    const unserved = ["BR", "MX", "AU", "CA"].find(c => c !== home && c !== other);
    const U = mk(); await U("/api/session" + Q);
    const uz = await U("/api/zip" + Q, "POST", { zip: "3", country: unserved });
    ok(uz.body.currency.current === baseCur && uz.body.currency.why === "store", "not served: the store's currency", uz.body.currency);

    console.log("checkout charges and keeps what the shopper was shown");
    await S("/api/cart" + Q, "POST", { id: pick.id, qty: 1 });
    const q = await S("/api/checkout/quote" + Q, "POST", { name: "Lo Cal", address: "1 Road", city: "Town", zip: "11111", gateway: "cod" });
    ok(q.status === 200 && q.body.total > 0, "a quote in the shopper's currency", q.body);
    const gw = "cod";
    const co = await S("/api/checkout" + Q, "POST", { name: "Lo Cal", address: "1 Road", city: "Town", zip: "11111", gateway: gw });
    if (co.status === 200) {
      const db = require(path.join(__dirname, "..", "lib", "db.js"));
      const o = db.get("SELECT currency, fx, total FROM orders WHERE num=?", co.body.order.num);
      ok(o && o.currency === otherCur && near(o.fx, rate) && near(o.total, q.body.total), "the order keeps the currency, its rate and the quoted total", { o, quoted: q.body.total });
      const pay = db.get("SELECT currency, amount FROM payments WHERE order_id=(SELECT id FROM orders WHERE num=?)", co.body.order.num);
      ok(pay && pay.currency === otherCur && near(pay.amount, q.body.total), "the payment is taken in it", pay);
    } else ok(false, "checkout", co.body);

    console.log("the store may sell in one currency everywhere");
    ok((await A("/api/admin/settings" + Q, "PUT", { commerce: { localCurrency: false } })).status === 200, "local currencies switched off");
    ok((await S("/api/currency" + Q)).body.current === baseCur, "the shopper in that place now sees the store's currency");
    await A("/api/admin/settings" + Q, "PUT", { commerce: { localCurrency: "" } });
    ok((await S("/api/currency" + Q)).body.current === otherCur, "and back on, their place's again");

    console.log("every value is on the kernel: the platform's default, the store's own, each in its window");
    const P0 = mk();
    ok((await P0("/api/platform/login", "POST", { email: "platform@luxora.shop", password: "platform123" })).status === 200, "platform owner signs in");
    const sel0 = (await A("/api/currency/store" + Q)).body;
    ok(sel0.origins.localCurrency === "platform" && sel0.platform.local === true, "a store inherits the platform's default", sel0);
    ok((await P0("/api/platform/currency", "PUT", { localCurrency: false })).status === 200, "the platform switches local currencies off for every store");
    ok((await S("/api/currency" + Q)).body.current === baseCur, "the shopper in that place sees the store's currency");
    ok((await A("/api/currency/store" + Q, "PUT", { localCurrency: true })).status === 200, "the store sets its own value");
    const sel1 = (await A("/api/currency/store" + Q)).body;
    ok(sel1.origins.localCurrency === "store" && sel1.assigned.some(a => a.setting === "value.sell_local" && a.value === true), "the store's own value wins, and is recorded at the store", sel1);
    ok((await S("/api/currency" + Q)).body.current === otherCur, "so its shopper is sold in their place's currency again");
    ok((await A("/api/currency/store" + Q, "PUT", { localCurrency: null })).status === 200 && (await A("/api/currency/store" + Q)).body.origins.localCurrency === "platform", "clearing it inherits the platform's again");
    ok((await S("/api/currency" + Q)).body.current === baseCur, "and the platform's off applies");
    const past = new Date(Date.now() - 2 * 86400e3).toISOString(), ago = new Date(Date.now() - 86400e3).toISOString();
    await A("/api/currency/store" + Q, "PUT", { localCurrency: true, from: past, to: ago });
    ok((await S("/api/currency" + Q)).body.current === baseCur, "a value whose window has ended no longer applies");
    await A("/api/currency/store" + Q, "PUT", { localCurrency: true, from: new Date(Date.now() + 86400e3).toISOString() });
    ok((await S("/api/currency" + Q)).body.current === baseCur, "a value that starts tomorrow does not apply today");
    const sched = (await A("/api/currency/store" + Q)).body.assigned.filter(a => a.setting === "value.sell_local");
    ok(sched.length >= 2, "both windows are kept on record", sched);
    await P0("/api/platform/currency", "PUT", { localCurrency: true });
    ok((await S("/api/currency" + Q)).body.current === otherCur, "the platform's default back on reaches the store");
    ok((await P0("/api/platform/currency", "PUT", { currencies: ["NOPE"] })).status === 400, "the platform's list is checked against the currencies registry");
    const saved = require(path.join(__dirname, "..", "lib", "db.js")).get("SELECT value FROM settings WHERE tenant_id=1 AND key='commerce'");
    ok(!saved || !/localCurrency|"currencies"|"currency"/.test(saved.value), "nothing about what the store sells in is kept in its saved settings", saved);

    console.log("a shopper may choose only where the store lets them, and only its currencies");
    ok((await S("/api/currency" + Q, "POST", { currency: baseCur })).status === 403, "without the currency switch, no choice");
    ok((await A("/api/admin/settings" + Q, "PUT", { commerce: { currencies: ["EUR"] } })).status === 403, "extra currencies need the platform's leave");
    const P = mk();
    ok((await P("/api/platform/login", "POST", { email: "platform@luxora.shop", password: "platform123" })).status === 200, "platform owner signs in");
    await P("/api/platform/config", "PUT", { provisioning: { currencyOverridesAllowed: true } });
    const extra = ["CHF", "SGD", "AUD", "CAD"].find(c => c !== baseCur && c !== otherCur);
    ok((await A("/api/admin/settings" + Q, "PUT", { commerce: { currencies: [extra, "NOPE"] } })).status === 400, "an unknown currency is refused");
    ok((await A("/api/admin/settings" + Q, "PUT", { commerce: { currencies: [extra] } })).status === 200, "an extra currency is listed");
    const tid = (await A("/api/config" + Q)).body.tenant.id;
    const inst = await P("/api/platform/modules/geo-pro/install", "POST", { tenant_id: tid });
    ok(inst.status === 200, "the currency switch is installed", inst.body);
    const b = (await S("/api/currency" + Q)).body;
    ok(b.choose && [baseCur, otherCur, extra].every(c => b.currencies.some(x => x.code === c)), "the choices are the store's, its places' and its extras", b);
    ok((await S("/api/currency" + Q, "POST", { currency: "XAU" })).status === 422, "a currency the store does not sell in is refused");
    const ch = await S("/api/currency" + Q, "POST", { currency: extra });
    ok(ch.status === 200 && ch.body.current === extra && ch.body.why === "chosen", "the shopper's choice wins over their place", ch.body);
    ok((await S("/api/config" + Q)).body.commerce.currency === extra, "and prices the storefront");
    const back = await S("/api/currency" + Q, "POST", { currency: "" });
    ok(back.body.current === otherCur && back.body.why === "place", "clearing the choice returns to the place's", back.body);

    console.log("stopping serving a place returns its shoppers to the store's currency");
    ok((await A("/api/admin/places/" + other + Q, "DELETE")).status === 200, "the place is dropped");
    ok((await S("/api/currency" + Q)).body.current === baseCur, "its shopper now sees the store's currency");
  } catch (e) { failed++; console.log("  ✗ threw: " + (e.stack || e.message)); }
  srv.kill();
  for (const s of ["", "-wal", "-shm"]) { try { fs.rmSync(DB + s, { force: true }); } catch (e) { } }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
