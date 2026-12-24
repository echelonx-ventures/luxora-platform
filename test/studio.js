/* Data Studio: the diagram, the query builder, the checked import, the comparison of two stores'
   definitions and the timeline of a record — each over the API and on its screen. */
"use strict";
const { spawn } = require("child_process");
const { JSDOM, VirtualConsole } = require("jsdom");
const path = require("path");
const PORT = 8838;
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
  const db = path.join(__dirname, "studio.db");
  for (const s of ["", "-wal", "-shm"]) { try { require("fs").rmSync(db + s, { force: true }); } catch (e) { } }
  const srv = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT, LX_DB: db }, stdio: ["ignore", "ignore", "inherit"] });
  let up = false;
  for (let i = 0; i < 180; i++) { try { const h = await fetch(BASE + "/healthz"); if (h.ok) { up = true; break; } } catch (e) { } await sleep(1000); }
  if (!up) { console.log("server failed to boot"); process.exit(1); }
  try {
    const S = "/api/platform/studio";
    await f("/api/session?store=luxora");
    ok((await f(S + "/graph")).status === 403, "the studio refuses an unauthenticated request");
    await f("/api/platform/login", "POST", { email: "platform@luxora.shop", password: "platform123" });
    const store = (await f("/api/platform/tenants")).tenants[0].id;

    console.log("▸ DIAGRAM — how the types refer to each other");
    const g = await f(S + "/graph");
    ok(g.edges.some(e => e.from === "sku" && e.to === "product"), "a reference field is a link", g.error);
    ok(g.nodes.every(n => g.edges.some(e => e.from === n.key || e.to === n.key)) && g.total > g.nodes.length, "only linked types are drawn, and the rest are counted");

    console.log("▸ QUERY — every record is read, and only what may be read is answered");
    const Q = (k, b) => f(S + "/query/" + k, "POST", b), c = (field, op, value) => ({ field, op, value });
    const every = await Q("product", { limit: 500 }), dear = await Q("product", { conditions: [c("price", "more", "100")], sort: "price", desc: true, limit: 500 });
    ok(every.whole && every.total === every.read && every.total > 500, "a query reads past the browsing cap (" + every.total + " products)", every.error);
    ok(dear.total > 1 && dear.total < every.total && dear.rows.every((r, i) => r.price > 100 && (!i || dear.rows[i - 1].price >= r.price)), "numbers compare and sort as numbers");
    const not = await Q("product", { conditions: [c("price", "at_most", "100")] }), none = await Q("product", { conditions: [c("price", "empty")] });
    ok(dear.total + not.total + none.total === every.total, "a condition and its opposite cover every record");
    const [a, b] = [c("price", "more", "100"), c("title", "contains", "volt")], both = await Q("product", { conditions: [a, b] }), either = await Q("product", { any: true, conditions: [a, b] }), volt = await Q("product", { conditions: [b] });
    ok(either.total === dear.total + volt.total - both.total, "all and any mean what they say", [either.total, dear.total, volt.total, both.total].join());
    const p1 = await Q("product", { sort: "title", limit: 5 }), p2 = await Q("product", { sort: "title", limit: 5, offset: 5 });
    ok(p1.rows.length === 5 && !p1.rows.some(r => p2.rows.some(x => x.id === r.id)), "pages do not overlap");
    ok((await Q("product", { conditions: [c("nope", "is", "1")] })).status === 400 && (await Q("product", { conditions: [c("price", "constructor", "1")] })).status === 400 && (await Q("product", { conditions: [c("price", "more", "abc")] })).status === 400, "an unknown field, operator or a word for a number is refused");
    ok((await Q("no_such", {})).status === 404, "an unknown dataset 404s");
    const sv = await f(S + "/queries", "POST", { name: "Dear", entity: "product", conditions: [a] });
    ok(sv.ok && (await f(S + "/datasets")).queries.some(q => q.id === sv.id && q.conditions[0].value === "100"), "a query is saved for the studio", sv.error);
    ok((await f(S + "/queries/" + sv.id, "DELETE", {})).ok && !(await f(S + "/datasets")).queries.length, "and removed");

    console.log("▸ IMPORT — checked before anything is written");
    const D = "/api/platform/data", imp = (key, body) => f(D + "/" + key + "/import", "POST", body), count = async k => (await Q(k, {})).total;
    const wh = { key: "studio_a", name: "Studio A" };
    const w0 = await count("dashboard"), chk = await imp("dashboard", { check: true, tenant_id: store, rows: [wh, {}] });
    ok(chk.checked === 2 && chk.failed.length === 1 && chk.failed[0].index === 2 && /required/.test(chk.failed[0].error), "the check names the refused row and why", JSON.stringify(chk).slice(0, 200));
    ok(await count("dashboard") === w0, "and writes nothing");
    const real = await imp("dashboard", { tenant_id: store, rows: [wh, {}] });
    ok(real.imported === 1 && JSON.stringify(real.failed) === JSON.stringify(chk.failed) && await count("dashboard") === w0 + 1, "the import then does exactly what the check said", JSON.stringify(real).slice(0, 200));

    console.log("▸ COMPARE — two definitions of one type");
    const extend = keys => f("/api/meta/entity-def", "POST", { extends: "supplier", fields: keys.map(k => ({ key: k, label: "Studio " + k, type: "text" })) });
    const ext = await extend(["note"]), own = await f("/api/meta/entity-def/ext_supplier/enable?tenant_id=" + store, "POST", {});
    ok(ext.status === 200 && own.status === 200 && (await extend(["note", "grade"])).status === 200, "a store keeps its copy of a type the platform then changes", ext.error || own.error);
    const d0 = (await f(S + "/diff?from=&to=")).changes, d1 = (await f(S + `/diff?from=${store}&to=`)).changes, d2 = (await f(S + `/diff?from=&to=${store}`)).changes, note = x => (x.find(y => y.key === "supplier") || { fields: [] }).fields.find(y => y.key === "grade");
    ok(d0.length === 0, "a definition does not differ from itself");
    ok((note(d1) || {}).change === "added" && (note(d2) || {}).change === "removed", "the added field shows, and reads as removed the other way round", JSON.stringify(d1).slice(0, 300));

    console.log("▸ TIMELINE — what a record said, and when");
    const us = await f(S + "/timeline/country/US");
    ok(us.times === 2 && us.versions.length && /^\d{4}-/.test(us.versions[0].recordedFrom), "a place answers in both times", us.error);
    const one = (await Q("dashboard", { conditions: [c("tenant_id", "is", "1")] })).status === 400 ? (await Q("dashboard", { tenant_id: store, limit: 1 })).rows[0] : null;
    const edit = v => f(D + "/dashboard/" + one.id, "PUT", { tenant_id: store, name: v });
    const e1 = await edit("First name"); await edit("Second name");
    const tl = await f(S + `/timeline/dashboard/${one.id}?tenant_id=${store}`), last = (tl.versions || [])[(tl.versions || []).length - 1] || {};
    ok(tl.times === 1 && tl.versions.length >= 2 && last.values.name === "Second name" && tl.versions[tl.versions.length - 2].values.name === "First name", "another record's edits are read from the audit trail", e1.error || JSON.stringify(tl).slice(0, 200));
    ok(tl.versions.every(v => !("scope" in v.values)), "only declared fields are shown");
    ok((await f(S + "/timeline/dashboard/99999999?tenant_id=" + store)).status === 404, "an unknown record 404s");

    console.log("▸ THE SCREENS");
    const share = encodeURIComponent(JSON.stringify({ entity: "product", conditions: [a], sort: "price", desc: true }));
    const { doc, win, errs } = await render("/platform.html?view=studio&studio=" + share, 3500), $ = x => doc.querySelector(x), until = async (t, n = 30) => { while (n-- && !t()) await sleep(200); return t(); };
    if (!await until(() => $("#stBody"))) { click(win, [...doc.querySelectorAll("[data-v]")].find(x => x.dataset.v === "studio")); }
    ok(await until(() => /records match/.test(($("#stOut") || {}).textContent || "")) && $("#stOut").textContent.includes(dear.total + " of "), "a shared link opens the query and runs it", ($("#stOut") || {}).textContent);
    click(win, $("[data-sttime]")); ok(await until(() => $("[data-mclose]")), "a record's history opens from its row"); click(win, $("[data-mclose]"));
    click(win, $("#stAdd")); ok(doc.querySelectorAll("[data-cond]").length === 2, "a condition is added");
    const tab = async (k, sel) => { click(win, $(`[data-sttab="${k}"]`)); return until(() => $(sel)); };
    ok(await tab("graph", "[data-ernode]") && doc.querySelectorAll("[data-ernode]").length === g.nodes.length, "the diagram draws every linked type");
    ok([...doc.querySelectorAll("[data-ernode]")].every(n => !/NaN|Infinity/.test(n.getAttribute("transform"))) && !/NaN|Infinity/.test($("#erWorld").getAttribute("transform")), "each has a place");
    click(win, $('[data-ernode="product"]')); ok(/sku\./.test($("#erInfo").textContent), "a type shows what refers to it");
    ok(await tab("diff", "#dfOut div") && /Studio grade/.test($("#dfOut").textContent), "the comparison shows the added field");
    ok(await tab("import", "#stImport"), "the import tab opens"); $("#stEntity").value = "dashboard"; click(win, $("#stImport"));
    if (await until(() => $("#giCheck"))) {
      $("#giTenant").value = String(store); const heads = Object.keys(wh);
      $("#giBody").value = heads.join(",") + "\n" + heads.map(h => h === "key" ? "studio_b" : '"Quoted, name"').join(",") + "\n" + heads.map(() => "").join(",") + ",x\n";
      click(win, $("#giCheck")); ok(await until(() => /of \d+ rows can be imported/.test($("#giOut").textContent)), "a file is checked first", $("#giOut").textContent);
      const before = await count("dashboard"); click(win, $("#giGo"));
      ok(await until(() => /\d+ imported/.test($("#giOut").textContent)) && await count("dashboard") === before + 1, "and the good rows are imported", $("#giOut").textContent);
    } else ok(false, "the import form opens");
    ok(!errs.length, "no screen raises a JS error", errs.slice(0, 3).join(" | "));

    console.log("\n" + (failed ? failed + " FAILED" : "ALL GREEN") + " — " + passed + " passed" + (failed ? ", " + failed + " failed" : ""));
  } catch (e) { console.log("ABORTED:", e); }
  try { srv.kill("SIGKILL"); } catch (e) { }
  await sleep(400);
  for (const s of ["", "-wal", "-shm"]) { try { require("fs").rmSync(db + s, { force: true }); } catch (e) { } }
  process.exit(failed ? 1 : 0);
})();
