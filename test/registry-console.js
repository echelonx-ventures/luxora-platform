/* The platform console's registry screens: capability changes for many stores, version history,
   and the kernel's kinds, hierarchies and identifier schemes — every endpoint called, every
   screen opened from its menu row. */
"use strict";
const { spawn } = require("child_process");
const { JSDOM, VirtualConsole } = require("jsdom");
const path = require("path");
const PORT = 8837;
const BASE = `http://localhost:${PORT}`;
const jar = new Map();
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x ? " → " + x : ""))); };
const cookies = () => [...jar].map(([k, v]) => k + "=" + v).join("; ");
async function f(p, method = "GET", body) {
  const opt = { method, headers: { Cookie: cookies(), ...(method !== "GET" ? { "x-csrf": jar.get("azc") || "" } : {}) } };
  if (body) { opt.body = JSON.stringify(body); opt.headers["Content-Type"] = "application/json"; }
  let r;
  try { r = await fetch(BASE + p, opt); }
  catch (e) {
    if (method === "GET" || method === "HEAD") r = await fetch(BASE + p, opt);
    else return { error: "network: " + String(e && e.message || e) };
  }
  (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); });
  const j = await r.json().catch(() => ({}));
  return { ...j, status: r.status };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
process.on("unhandledRejection", e => { console.log("  (ignoring unhandled rejection: " + String(e && e.message || e) + ")"); });
const click = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
async function render(p, wait = 1600) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => errs.push(String(e.message)));
  vc.on("error", (...a) => errs.push(a.join(" ")));
  const dom = await JSDOM.fromURL(BASE + p, { resources: "usable", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fetch = (u, o) => { const url = String(u).startsWith("http") ? String(u) : BASE + String(u);
        const headers = Object.assign({ Cookie: cookies() }, o && o.headers);
        if (o && o.method && o.method !== "GET" && !headers["x-csrf"]) headers["x-csrf"] = jar.get("azc") || "";
        return fetch(url, { ...o, headers }).then(res => { (res.headers.getSetCookie ? res.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }); return res; }); };
      w.scrollTo = () => { };
    } });
  await new Promise(r => setTimeout(r, wait));
  return { doc: dom.window.document, win: dom.window, errs: errs.filter(e => !/css|Could not parse CSS/i.test(e)), dom };
}

(async () => {
  const db = path.join(__dirname, "registry-console.db");
  for (const s of ["", "-wal", "-shm"]) { try { require("fs").rmSync(db + s, { force: true }); } catch (e) { } }
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT, LX_DB: db }, stdio: ["ignore", "ignore", "inherit"] });
  let up = false;
  for (let i = 0; i < 180; i++) { try { const h = await fetch(BASE + "/healthz"); if (h.ok) { up = true; break; } } catch (e) { } await sleep(1000); }
  if (!up) { console.log("server failed to boot"); process.exit(1); }
  try {
    const P = "/api/platform", enc = encodeURIComponent;
    await f("/api/session?store=luxora");
    ok((await f(P + "/kernel/kinds")).status === 403, "the kernel screens refuse an unauthenticated request");
    await f(P + "/login", "POST", { email: "platform@luxora.shop", password: "platform123" });

    console.log("▸ MANY STORES — presets applied, exported and imported");
    const made = await f(P + "/tenants", "POST", { name: "Second", slug: "second", country: "US", mode: "marketplace", owner: { name: "Sec Ond", email: "owner@second.shop", password: "second1234" } });
    ok(!!made.tenant, "a second store is registered", made.error);
    const two = made.tenant.id, one = (await f(P + "/tenants")).tenants.find(t => t.id !== two).id;
    const presets = (await f(P + "/presets")).presets, p1 = presets.find(p => Object.values(p.capabilities).filter(c => c.enabled !== false).length > 1);
    const bulk = await f(P + "/capabilities/bulk-apply-preset", "POST", { tenantIds: [one, two, 999999], presetKey: p1.key });
    ok(bulk.succeeded && bulk.succeeded.length === 2, "a preset lands on every store named", JSON.stringify(bulk).slice(0, 200));
    ok(bulk.failed && bulk.failed.length === 1 && /Unknown store/.test(bulk.failed[0].error), "an unknown store is reported, not skipped silently");
    ok((await f(P + "/capabilities/bulk-apply-preset", "POST", { tenantIds: [one], presetKey: "no_such" })).status === 400, "an unknown preset is refused");
    const file = await f(P + "/capabilities/export?tenantIds=" + one);
    ok(file.succeeded && file.succeeded[0].tenantId === one, "a store's configuration exports", file.error);
    const back = await f(P + "/capabilities/import", "POST", { imports: [{ tenantId: two, config: file.succeeded[0] }], options: { mode: "replace" } });
    ok(back.succeeded && back.succeeded.length === 1, "and imports into another store", JSON.stringify(back).slice(0, 200));
    const pf = await f(P + "/capabilities/presets/export");
    ok(pf.presets && pf.presets.length === presets.length, "every preset exports");
    const pi = await f(P + "/capabilities/presets/import", "POST", { presetData: pf });
    ok(pi.succeeded && pi.succeeded.length === presets.length, "and imports back", pi.error);
    ok((await f(P + "/presets")).presets.length === presets.length, "a merge import loses no preset");

    console.log("▸ VERSION HISTORY — undoing one change touches only that change");
    const comp = async () => (await f(P + "/capabilities/export?tenantIds=" + one)).succeeded[0];
    const lit = c => Object.keys(c.composition.capabilities).filter(k => c.composition.capabilities[k].enabled !== false).sort().join();
    const history = async () => (await f("/api/capabilities/history?limit=1000&tenant_id=" + one)).history || [];
    const before = await comp(), key = Object.keys(p1.capabilities).find(k => p1.capabilities[k].enabled !== false);
    const off = await f("/api/capabilities/disable", "POST", { tenant_id: one, capability: key });
    const hist = await history();
    ok(hist.length && hist[0].tenant_id === one && hist[0].capability_key === key, "switching one atom off is the newest version", off.error || JSON.stringify(hist[0] || null).slice(0, 160));
    ok(lit(await comp()) !== lit(before), "and the atom is off");
    const undo = await f("/api/capabilities/rollback", "POST", { tenant_id: one, version_id: hist[0] && hist[0].id });
    ok(undo.status === 200, "the version rolls back", undo.error);
    const after = await comp();
    ok(lit(after) === lit(before), "the atom is back and every other atom is still on", lit(before) + " → " + lit(after));
    ok(after.preset === before.preset, "the store keeps its preset", before.preset + " → " + after.preset);
    ok((await history()).length === hist.length + 1, "the rollback is itself a version; nothing is erased");
    const pv = await f("/api/capabilities/preview", "POST", { tenant_id: one, capability: key });
    ok(pv.status === 200, "a change can be previewed", pv.error);

    console.log("▸ KERNEL — kinds, hierarchies and identifier schemes");
    const K = P + "/kernel", kinds = await f(K + "/kinds");
    ok(kinds.kinds && kinds.kinds.length > 50 && kinds.types.length && kinds.owners.length, "every kind is listed with what an editor may choose from", kinds.error);
    const w = { owner: kinds.owners[0], label: "Widget", attributes: [{ key: "name", type: "text", required: true }] };
    ok((await f(K + "/kinds/test.widget", "POST", w)).ok, "a kind is declared");
    ok((await f(K + "/kinds/test.widget")).attributes[0].key === "name", "and reads back");
    ok((await f(K + "/kinds/test.widget", "POST", { ...w, attributes: [{ key: "name", type: "no_such" }] })).status === 400, "an unknown value type is refused");
    ok((await f(K + "/kinds/test.widget", "DELETE", {})).ok && (await f(K + "/kinds/test.widget")).status === 404, "an unused kind is withdrawn");
    const used = kinds.kinds.find(k => k.entities > 0 && k.attributes.length && !k.extends);
    ok((await f(K + "/kinds/" + enc(used.kind), "DELETE", {})).status === 400, "a kind with entities is not");
    ok((await f(K + "/kinds/" + enc(used.kind), "POST", { attributes: [] })).status === 400, "and cannot lose an attribute its entities hold");
    const trees = (await f(K + "/hierarchies")).hierarchies || [];
    let big, top, parent;
    for (big of trees.slice().sort((a, b) => b.placements - a.placements)) { top = await f(K + "/hierarchies/" + enc(big.hierarchy)); parent = (top.nodes || []).find(n => n.children); if (parent) break; }
    const T = K + "/hierarchies/" + enc(big.hierarchy), under = async () => f(T + "?under=" + enc(parent.uid));
    ok(top.nodes && top.nodes.length > 0 && top.nodes[0].label, "a hierarchy opens at its top level (" + big.hierarchy + ")", top.error);
    const kids = await under();
    ok(kids.nodes.length === Math.min(500, parent.children), "a node opens to its children");
    const kid = kids.nodes[0], end = await f(T, "DELETE", { uid: kid.uid, under: parent.uid });
    ok(end.ok, "a placement ends", end.error);
    ok((await under()).total === kids.total - 1, "and the node is gone from under its parent");
    const put = await f(T, "POST", { uid: kid.uid, under: parent.uid });
    ok(put.ok && (await under()).total === kids.total, "it is placed back", put.error);
    ok((await f(K + "/hierarchies/no_such")).status === 404, "an unknown hierarchy 404s");
    ok(((await f(K + "/identifiers")).schemes || []).some(x => x.key === "gtin"), "the identifier schemes are listed");
    const check = (scheme, value) => f(K + "/identifiers/test", "POST", { scheme, value });
    ok((await check("gtin", "4006381333931")).valid === true, "a valid code passes");
    ok((await check("gtin", "4006381333932")).valid === false, "a wrong check digit fails");
    ok((await check("no_such", "1")).status === 404, "an unknown scheme is reported, never passed");
    const sch = await f(K + "/identifiers/test_code", "POST", { title: "Test code", pattern: "^T\\d+$" });
    ok(sch.ok && (await check("test_code", "X1")).valid === false && (await check("test_code", "T1")).valid === true, "a declared scheme is checked at once", sch.error);
    ok((await f(K + "/identifiers/test_code", "POST", { pattern: "(" })).status === 400, "a broken pattern is refused");

    console.log("▸ THE SCREENS — each opens from its menu row and shows its data");
    const { doc, win, errs } = await render("/platform.html");
    const screens = [["meta-lists", "[data-mlopen]", "#regAdd"], ["capability-atoms", "[data-atom]", "#atSave"], ["presets", "[data-presetopen]", "#psSave"], ["goip-fabrics", "[data-gfabric]", "#regAdd"],
      ["kernel-kinds", "[data-kind]", "#kindEdit"], ["kernel-hierarchies", `[data-hierarchy="${big.hierarchy}"]`, "[data-node]"], ["kernel-identifiers", "[data-scheme]", "#identTestBtn"], ["capabilities", "[data-captoggle]", null]];
    for (const [v, row, inside] of screens) {
      const nav = [...doc.querySelectorAll("[data-v]")].find(b => b.dataset.v === v);
      ok(!!nav, v + " has a menu row"); if (!nav) continue;
      click(win, nav); await sleep(1300);
      const el = doc.querySelector(row); ok(!!el, v + " shows its entries");
      if (el && inside) { click(win, el); await sleep(1300); ok(!!doc.querySelector(inside), v + " opens an entry"); const x = doc.querySelector("[data-mclose]"); if (x) click(win, x); }
    }
    ok(!errs.length, "no screen raises a JS error", errs.slice(0, 3).join(" | "));

    console.log("▸ THE WIZARD AND THE STORE'S COMPOSER");
    click(win, [...doc.querySelectorAll("[data-v]")].find(b => b.dataset.v === "tenant-wizard")); await sleep(1300);
    click(win, doc.querySelector("[data-regkind]")); await sleep(1300);
    ok(!!doc.querySelector("#rTagline") && doc.querySelector("#rCountry").options.length > 1, "the wizard opens the one registration flow, with its live choices");
    jar.clear(); await f("/api/session?store=luxora"); await f("/api/auth/login", "POST", { email: "admin@luxora.shop", password: "admin123" });
    const shop = await render("/admin.html", 2500), nav = [...shop.doc.querySelectorAll("[data-v]")].find(b => b.dataset.v === "capabilities");
    ok(!!nav, "the store console has its capabilities row");
    if (nav) {
      click(shop.win, nav); await sleep(1800);
      ok(shop.doc.querySelectorAll("#capSort option").length === 4, "the list can be sorted");
      ok(shop.doc.querySelectorAll("#vhFilterType option").length === 8, "the history filters by every event the engine records", shop.doc.querySelectorAll("#vhFilterType option").length);
    }
    const q$ = x => shop.doc.querySelector(x), shows = id => q$(id).style.display !== "none", tab = m => click(shop.win, q$(`.cap-mode-tab[data-mode='${m}']`));
    const all = shop.doc.querySelectorAll("#capList [data-cap-toggle]").length;
    q$("#capSearch").value = "buy_box"; q$("#capSearch").dispatchEvent(new shop.win.Event("input", { bubbles: true })); await sleep(500);
    const some = shop.doc.querySelectorAll("#capList [data-cap-toggle]").length;
    ok(all > 30 && some > 0 && some < all, "the search narrows the list", all + " to " + some);
    tab("version-history"); await sleep(900);
    ok(shows("#capModeVersionHistory") && !shows("#capModeComposer") && Number(q$("#vhTotalCount").textContent) > 0, "the version history opens with the store's versions", q$("#vhTotalCount").textContent);
    tab("preset-builder"); await sleep(600);
    ok(shows("#capModePresetBuilder") && !shows("#capModeVersionHistory") && shop.doc.querySelectorAll("#pbPalette .pb-atom").length > 30, "the preset builder opens with every atom, one panel at a time");
    click(shop.win, q$("[data-pb-preset-load]")); await sleep(900);
    ok(shop.doc.querySelectorAll("#pbNodes > *").length > 0, "a preset loads onto the canvas");
    ok(!shop.errs.length, "the composer raises no JS error", shop.errs.slice(0, 3).join(" | "));

    console.log("\n" + (failed ? failed + " FAILED" : "ALL GREEN") + " — " + passed + " passed" + (failed ? ", " + failed + " failed" : ""));
  } catch (e) { console.log("ABORTED:", e); }
  try { srv.kill("SIGKILL"); } catch (e) { }
  await sleep(400);
  for (const s of ["", "-wal", "-shm"]) { try { require("fs").rmSync(db + s, { force: true }); } catch (e) { } }
  process.exit(failed ? 1 : 0);
})();
