/* LUXORA Platform - super-admin console: tenants, plans, billing, providers, monitoring, audit */
"use strict";

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function __csrf() { const m = /(?:^|; )azc=([^;]+)/.exec(document.cookie || ""); return m ? m[1] : ""; }
async function api(path, method = "GET", body) {
  let url = "/api" + path;
  const opt = { method, headers: { "Content-Type": "application/json", "x-csrf": __csrf() }, credentials: "same-origin" };
  if (method === "GET" && body) {
    const params = new URLSearchParams(body);
    url += "?" + params.toString();
  } else if (body) {
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
  return data;
}

function linkify(m) {
  return esc(m).replace(/\/(platform|admin)\.html(\?store=[A-Za-z0-9-]+)?/g, function (s) {
    return '<a href="' + s + '" style="text-decoration:underline">' + (s.indexOf("platform") >= 0 ? "Platform console" : "Store console") + " →</a>";
  });
}
/* the platform's amounts in the platform's currency and locale, which /platform/me and
   /auth/me serve (window.LX_MONEY) — never a symbol or locale written here */
function money(n) {
  const m = (typeof window !== "undefined" && window.LX_MONEY) || {};
  try { return new Intl.NumberFormat(m.locale || undefined, { style: "currency", currency: m.currency }).format(+n); }
  catch (e) { console.error("[tolerated failure] js/platform.js", e); return (+n).toFixed(2) + (m.currency ? " " + m.currency : ""); }
}
let toastT;
function toast(msg, type = "info") {
  /* re-query after the fallback create: render() may have replaced the shell, leaving
     the earlier lookup stale — appending to a detached node silently swallows the toast
     (and, in newer engines, throws). */
  let container = document.getElementById("toastContainer");
  if (!container) { container = document.createElement("div"); container.id = "toastContainer"; document.body.appendChild(container); }
  const toastEl = document.createElement("div");
  toastEl.className = "toast " + (type === "error" ? "error" : "success");
  toastEl.textContent = msg;
  container.appendChild(toastEl);
  setTimeout(() => toastEl.remove(), 3000);
  let t = $("#ptoast");
  if (!t) { t = document.createElement("div"); t.id = "ptoast"; t.className = "p-toast"; document.body.appendChild(t); }
  t.innerHTML = `<div class="toast $type"><span>✅</span> </div>`; t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3200);
}
/* Grouped by function (Stores, Constitution, Identity…) so a platform operator
   navigates by domain, not by a 30-item flat list. Keys are unchanged; NAVFLAT
   drives the title lookup. */
/* ╔════════════════════════════════════════════════════════════════════╗
   ║  UCOS Ω∞ — THE SINGLE CANONICAL NAVIGATION MODEL                     ║
   ╚════════════════════════════════════════════════════════════════════╝
   The constitution declares one canonical home for every capability. This tree IS
   that declaration, rendered as navigation: 12 sections → capability groups → leaves.
   Order is the constitutional flow — existence first (Foundation), then knowledge,
   then the business of commerce, then the architecture that governs it all.

   ZERO-GAP RESOLUTION. Every leaf carries a resolver, so navigation can never dead-end:
     v:<key>    → a dedicated console view
     e:<entity> → the generic cross-entity dataset reader (any of ~3000 entities)
     u:<uv>     → a universe registry record (any of 2831 instantiated universes)
   The menu is not a hand-maintained list that can drift from the platform — a leaf with
   no dedicated view resolves through the same metadata-driven readers the Data Studio
   uses, so nothing is orphaned and nothing is duplicated.

   ALIASES. A leaf whose resolver carries a: <key> opens the same screen as that key. It
   stays a leaf — its key is a grant section and a deep link that stored roles and the
   route map name — but the menu shows it only when the identity cannot see <key>, so
   no one meets the same screen twice. */
/* the menu is the database's (console_screens, lib/consoles.js), served with this script */
const NAV = LX_CONSOLE.nav;
/* NAVFLAT keeps the O(1) leaf lookup the shell's title bar needs — one pass, no per-render
   tree walks, and the canonical home of any key is discoverable in both directions. */
const NAVFLAT = [];
const NAVKEY = {};
for (const sec of NAV) for (const grp of sec.g) for (const [k, l, res] of grp.l) {
  NAVFLAT.push([k, l, res, sec.n + " · " + grp.g]);
  NAVKEY[k] = { label: l, res, home: sec.n + " · " + grp.g };
}
/* configured apps (composed capabilities, platform-level Data Studio entities) join the
   nav as their own leaves — "app_<key>", each its own grant — in one section the console
   fills from the identity's allowed apps; each renders through the generic dataset reader */
function registerApps(apps) {
  const i = NAV.findIndex(sec => sec.apps);
  if (i >= 0) NAV.splice(i, 1);
  for (let j = NAVFLAT.length - 1; j >= 0; j--) if (/^app_/.test(NAVFLAT[j][0])) NAVFLAT.splice(j, 1);
  for (const k of Object.keys(NAVKEY)) if (/^app_/.test(k)) delete NAVKEY[k];
  const list = (apps || []).filter(a => a && /^app_[A-Za-z0-9_-]+$/.test(a.section));
  if (!list.length) return;
  const sec = { n: "Configured apps", apps: true, g: [{ g: "Apps", l: list.map(a => [a.section, (a.icon || "🧩") + " " + a.label, { e: a.key }]) }] };
  NAV.push(sec);
  for (const [k, l, res] of sec.g[0].l) { NAVFLAT.push([k, l, res, sec.n + " · Apps"]); NAVKEY[k] = { label: l, res, home: sec.n + " · Apps" }; }
}
/* the console opens on the constitutional dashboard — the platform's front door is the
   command view, not any single store's setup */
let view = "dash";
const P = { user: null, tenants: [], plans: [] };

/* RBAC: a leaf is visible when its key is in the admin's grants ('*' = owner). The nav
   is generated from the same NAV the back-end section map names, so a hidden leaf is
   also a refused API call — the two cannot disagree. */
const canSee = k => { if (!P.allowed || P.allowed.includes("*")) return true; if (k === "dash") return true; return P.allowed.includes(k); };

/* the open-section memory: a section stays expanded while the operator works inside it,
   so navigating between a group's leaves never collapses the tree on them. */
const NAVOPEN = new Set();
function navTree() {
  return NAV.map(sec => {
    const groups = sec.g.map(grp => {
      const items = grp.l.filter(([k]) => canSee(k));
      return items.length ? `<div class="p-nav-grp"><small>${esc(grp.g)}</small>${items.map(([k, l]) => `<button data-v="${k}" class="${view === k ? "on" : ""}">${l}</button>`).join("")}</div>` : "";
    }).join("");
    if (!groups) return "";
    const inSec = sec.g.some(grp => grp.l.some(([k]) => k === view));
    if (inSec) NAVOPEN.add(sec.n);
    const open = NAVOPEN.has(sec.n);
    return `<details class="p-nav-sec" ${open ? "open" : ""}>
      <summary>${esc(sec.n)}</summary>${groups}
    </details>`;
  }).join("");
}
function shell(content) {
  const meta = NAVKEY[view];
  $("#app").innerHTML = `
  <div class="p-shell">
    <aside class="p-side" id="pSide">
      <div class="p-logo"><b>LUXORA</b><small>Platform Console</small>
        <button class="p-side-close" id="pSideClose" aria-label="Close navigation">✕</button></div>
      <nav class="p-nav">${navTree()}</nav>
    </aside>
    <div class="p-scrim" id="pScrim"></div>
    <main class="p-main"><div class="p-top"><button class="p-hamburger" id="pBurger" aria-label="Open navigation">☰</button><h1 id="vTitle">${meta ? meta.label.replace(/^\S+\s/, "") : view}</h1><span class="spacer"></span>
      ${meta ? `<span class="p-tag">${esc(meta.home)}</span>` : ""}
      <span class="p-chip">platform</span><span class="p-user">${esc(P.user.email)}</span>
      <span class="p-tag">${esc((P.user && P.user.role) || "owner")}</span>
      <span data-lxlang></span><button class="p-btn sm" id="logoutBtn">Sign out</button></div>
      <div id="vBody">${content}</div></main>
  </div>`;
  $$(".p-nav button").forEach(b => b.onclick = () => { view = b.dataset.v; render(); });
  $("#logoutBtn").onclick = async () => { await api("/platform/logout", "POST"); location.reload(); };
  wireDrawer();
}
/* the touch drawer: on tablet/phone the sidebar is off-canvas and opened by the hamburger.
   Wired once per render (the shell is re-written each time) and closes on navigation or a
   tap on the scrim, so a phone user never has to hunt for a close button. */
function wireDrawer() {
  const side = $("#pSide"), scrim = $("#pScrim"), burger = $("#pBurger"), close = $("#pSideClose");
  if (burger) burger.onclick = () => { if (side) side.classList.add("p-side-open"); if (scrim) scrim.style.display = "block"; };
  const shut = () => { if (side) side.classList.remove("p-side-open"); if (scrim) scrim.style.display = "none"; };
  if (close) close.onclick = shut;
  if (scrim) scrim.onclick = shut;
  $$(".p-nav button").forEach(b => b.addEventListener("click", shut));
}

async function vDash() {
  const [rev, mon, tenants] = await Promise.all([api("/platform/revenue"), api("/platform/monitor"), api("/platform/tenants")]);
  const max = Math.max(1, ...rev.byMonth.map(m => m.paid));
  return `
  <div class="p-cards">
    <div class="p-stat"><em>MRR</em><b>${money(rev.mrr)}</b><small>recurring</small></div>
    <div class="p-stat"><em>Collected</em><b>${money(rev.collected)}</b></div>
    <div class="p-stat"><em>Outstanding</em><b>${money(rev.outstanding)}</b><small style="color:var(--p-red)">unpaid</small></div>
    <div class="p-stat"><em>Platform GMV</em><b>${money(rev.gmv)}</b><small>gateway fees ${money(rev.gatewayFees)}</small></div>
    <div class="p-stat"><em>Stores</em><b>${tenants.tenants.length}</b></div>
    <div class="p-stat"><em>Requests</em><b>${mon.totals.req}</b><small>${mon.totals.err} errors · ${mon.totals.avgMs}ms avg</small></div>
  </div>
  <div class="p-grid2">
    <div class="p-panel"><h2>Billing by month</h2><div class="p-chart">${rev.byMonth.map(m => `<div class="bar" style="height:${Math.max(4, m.paid / max * 100)}%" data-tip="${esc(m.m)}: ${money(m.paid)}"></div>`).join("") || '<div class="p-empty">No invoices</div>'}</div></div>
    <div class="p-panel"><h2>Stores</h2><table class="p-table"><thead><tr><th>Store</th><th>Mode</th><th class="num">Products</th><th class="num">GMV</th><th>Plan</th></tr></thead>
      <tbody>${tenants.tenants.map(t => `<tr><td><a href="/index.html?store=${esc(t.slug)}" target="_blank">${esc(t.name)}</a></td><td>${esc(t.mode)}</td><td class="num">${t.products}</td><td class="num">${money(t.gmv)}</td><td>${esc(t.plan || "—")}</td></tr>`).join("")}</tbody></table></div>
  </div>
  <div class="p-panel"><h2>System</h2><div class="p-kv"><em>Uptime</em><span>${Math.floor(mon.system.uptimeSec / 60)} min</span><em>Memory</em><span>${mon.system.rssMB} MB</span><em>Database</em><span>${mon.system.dbKB} KB</span><em>Node</em><span>${esc(mon.system.node)}</span></div></div>`;
}
/* the kinds of platform this platform launches — each a registry row an operator adds or
   edits here, launched any number of times. What a kind is called, the blend it starts
   from, what it is provisioned with and which console sections apply all live on the row. */
function kindsPanel(kd) {
  const pre = Object.fromEntries((kd.presets || []).map(p => [p.key, p.label]));
  const PROV = { payments: "payments", shipping: "shipping", warehouse: "warehouse", storefront: "shopfront" };
  return `<div class="p-panel" id="kindsPanel"><div style="display:flex;align-items:center;gap:12px;margin-bottom:6px">
    <h2 style="margin:0">Platform kinds (${kd.kinds.length})</h2><span style="flex:1"></span>
    <button class="p-btn sm" id="newKind">＋ New kind</button></div>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">Every kind of platform you can launch, and how many of each exist. A kind sets what one is called, the capability blend it starts with, what is provisioned for it and which console sections it gets. Launch as many of each as you need.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Kind</th><th>One is a…</th><th>Starts with</th><th>Provisioned</th><th>Console</th><th class="num">Platforms</th><th></th></tr></thead>
    <tbody>${kd.kinds.map(k => `<tr><td><b>${esc(k.name)}</b><br><span class="p-tag">${esc(k.desc || "")}</span></td><td>${esc(k.noun)}</td>
      <td>${k.archetype ? esc(pre[k.archetype] || k.archetype) : '<span class="p-tag">composed by hand</span>'}</td>
      <td>${Object.entries(PROV).filter(([x]) => k.provision[x]).map(([, l]) => `<span class="a-chip">${l}</span>`).join(" ") || '<span class="p-tag">nothing</span>'}</td>
      <td class="p-tag">${k.sections ? k.sections.length + " sections + its capabilities" : "every section"}</td>
      <td class="num">${k.platforms}</td>
      <td style="white-space:nowrap"><button class="p-btn sm primary" data-klaunch="${esc(k.key)}">＋ Launch one</button>
        <button class="p-btn sm" data-kedit="${esc(k.key)}">Edit</button>
        <button class="p-btn sm danger" data-kdel="${esc(k.key)}" ${k.platforms ? 'disabled title="Platforms of this kind exist"' : ""}>✕</button></td></tr>`).join("")}</tbody></table></div></div>`;
}
/* add or edit one kind. Sections a capability owns are not on the list — the platform's
   capabilities decide those — so the form offers the rest, all on for "every section". */
function kindModal(kd, key) {
  const k = key ? kd.kinds.find(x => x.key === key) : null;
  const d = k || { key: "", name: "", desc: "", noun: kd.defaults.noun, nounPlural: kd.defaults.nounPlural, archetype: "", needsIndustries: false, provision: kd.defaults.provision, sections: null };
  const free = kd.sections.filter(x => !x.capabilities.length), owned = kd.sections.filter(x => x.capabilities.length);
  const on = x => !d.sections || d.sections.includes(x);
  const PROV = [["payments", "Payment gateways"], ["shipping", "Shipping carriers"], ["warehouse", "A warehouse"], ["storefront", "A shopfront (departments, home page, demo shop products)"]];
  const m = modal(`<div class="p-modal-head"><h3>${k ? "Edit kind · " + esc(k.name) : "New platform kind"}</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <div class="row"><label><span>Name *</span><input id="kdName" value="${esc(d.name)}" placeholder="Healthcare Network"></label>
        <label><span>Key *</span><input id="kdKey" value="${esc(d.key)}" placeholder="healthcare" ${k ? "disabled" : ""}></label></div>
      <label><span>Description</span><input id="kdDesc" value="${esc(d.desc)}" placeholder="Clinics, appointments and patient billing"></label>
      <div class="row"><label><span>One is called a…</span><input id="kdNoun" value="${esc(d.noun)}" placeholder="clinic"></label>
        <label><span>Many are called…</span><input id="kdNouns" value="${esc(d.nounPlural)}" placeholder="clinics"></label></div>
      <label><span>Starts with this capability blend</span><select id="kdArch"><option value="">None — composed by hand in Capabilities</option>
        ${kd.presets.map(p => `<option value="${esc(p.key)}" ${d.archetype === p.key ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label>
      <label class="checkbox-group"><input type="checkbox" id="kdInd" ${d.needsIndustries ? "checked" : ""}> Registration must name the industries its catalogue covers</label>
      <p class="p-tag" style="margin:8px 0 2px">Provisioned when one is registered</p>
      ${PROV.map(([x, l]) => `<label class="checkbox-group"><input type="checkbox" data-kprov="${x}" ${d.provision[x] ? "checked" : ""}> ${esc(l)}</label>`).join("")}
      <p class="p-tag" style="margin:8px 0 2px">Console sections · <a href="#" id="kdAll">all</a> · <a href="#" id="kdNone">none</a></p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:2px 10px">${free.map(x => `<label class="checkbox-group"><input type="checkbox" data-ksec="${esc(x.key)}" ${on(x.key) ? "checked" : ""}> ${esc(x.label)}</label>`).join("")}</div>
      <p class="p-tag" style="margin:8px 0 2px">These follow the platform's capabilities, not the kind: ${owned.map(x => esc(x.label)).join(", ")}</p>
      <button class="p-btn primary" id="kdSave">${k ? "Save kind" : "Add kind"}</button></div>`);
  const all = v => m.querySelectorAll("[data-ksec]").forEach(c => c.checked = v);
  m.querySelector("#kdAll").onclick = e => { e.preventDefault(); all(true); };
  m.querySelector("#kdNone").onclick = e => { e.preventDefault(); all(false); };
  m.querySelector("#kdName").oninput = e => { const kk = m.querySelector("#kdKey"); if (!k && !kk.dataset.touched) kk.value = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40); };
  m.querySelector("#kdKey").oninput = e => { e.target.dataset.touched = "1"; };
  m.querySelector("#kdSave").onclick = async () => {
    const boxes = [...m.querySelectorAll("[data-ksec]")];
    const picked = boxes.filter(c => c.checked).map(c => c.dataset.ksec);
    const kind = {
      key: m.querySelector("#kdKey").value.trim(), name: m.querySelector("#kdName").value.trim(), desc: m.querySelector("#kdDesc").value.trim(),
      noun: m.querySelector("#kdNoun").value.trim(), nounPlural: m.querySelector("#kdNouns").value.trim(), archetype: m.querySelector("#kdArch").value,
      needsIndustries: m.querySelector("#kdInd").checked,
      provision: Object.fromEntries([...m.querySelectorAll("[data-kprov]")].map(c => [c.dataset.kprov, c.checked])),
      /* every box ticked is "every section" — a section added to the console later joins it too */
      sections: picked.length === boxes.length ? null : picked
    };
    if (!kind.name || !kind.key) return toast("A kind needs a name and a key");
    try { await api("/platform/kinds", "POST", { kind }); m.innerHTML = ""; toast((k ? "Saved " : "Added ") + kind.name); render(); }
    catch (e) { toast(e.message); }
  };
}
async function vTenants() {
  const [{ tenants }, kd] = await Promise.all([api("/platform/tenants"), api("/platform/kinds").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; })]);
  P.tenants = tenants; P.kinds = kd;
  return `${kd ? kindsPanel(kd) : ""}
  <div class="p-panel"><div style="display:flex;align-items:center;gap:12px;margin-bottom:6px">
    <h2 style="margin:0">Platforms (${tenants.length})</h2><span style="flex:1"></span>
    <button class="p-btn primary sm" id="newTenant">＋ Register platform</button></div>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">Every platform launched on this one, of every kind. Each runs its own console — click <b>Manage</b> to open it.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Platform</th><th>Slug</th><th>Jurisdiction</th><th>Owner</th><th>Kind</th><th>Industries</th><th class="num">Products</th><th class="num">Orders</th><th class="num">GMV</th><th>Plan</th><th>Status</th><th></th></tr></thead>
    <tbody>${tenants.map(t => `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.slug)}</td><td>${esc(t.country || "—")}</td><td class="p-tag">${esc((t.profile && t.profile.ownerEmail) || "—")}</td><td>${esc(t.kind ? t.kind.name : t.mode)}</td>
      <td class="p-tag">${esc((t.industries || "[]").replace(/["[\]]/g, "").slice(0, 40))}</td>
      <td class="num">${t.products}</td><td class="num">${t.orders}</td><td class="num">${money(t.gmv)}</td>
      <td>${esc(t.plan || "—")}</td><td><span class="badge ${esc(t.status)}">${esc(t.status)}</span></td>
      <td style="white-space:nowrap"><button class="p-btn sm" data-open="${t.id}">Open</button>
        <button class="p-btn sm" data-tedit="${t.id}" title="Edit this tenant's identity">Edit</button>
        <button class="p-btn sm primary" data-imp="${t.id}" title="Open this ${esc(t.kind ? t.kind.noun : "platform")}'s own console">Manage</button>
        <button class="p-btn sm" data-susp="${t.id}">${t.operating ? "Suspend" : "Resume"}</button>
        <button class="p-btn sm" data-sample="${t.id}" title="Fill this store with sample products and banners, for a demonstration">Load sample content</button>
        <button class="p-btn sm" data-inv="${t.id}">Invoice</button>
        <button class="p-btn sm danger" data-del="${t.id}">✕</button></td></tr>`).join("")}</tbody></table></div></div>`;
}
/* platform registration: ONE guided pass that composes a whole platform — a marketplace,
   a ride-hailing service, an ERP — from the registries themselves. Every option below is
   enumerated from a live registry (/api/meta, the capability presets, the identity
   templates, the plan catalogue), so a new industry, archetype, auth policy or country
   appears here the moment it is added anywhere; nothing in this walk is a hard-coded list
   that can drift from the platform. Identity is part of the same pass — never deferred to
   a separate screen — so a platform is registered complete: type, capabilities, catalogue
   AND authentication policy.
   The console remains the place to TUNE a platform; this is the place to REGISTER one. */
async function registerModal(kindKey) {
  const [meta, capd, pland, idtd, pcfg] = await Promise.all([api("/meta"), api("/capabilities"), api("/platform/plans"), api("/platform/identity-templates"), api("/platform/config").catch(() => ({}))]);
  const industries = meta.industries || [], countries = (meta.countries || []).filter(c => c.active), modes = meta.deployModes || [];
  const presets = (capd.presets || []).filter(p => p.key !== "blend_mixed" || true);
  const plans = pland.plans || [];
  /* identity policies are enumerated from the identity registry exactly like archetypes
     from the capability registry — the default template is pre-chosen so a platform is
     never registered without a deliberate authentication policy */
  const idTemplates = (idtd.templates || []).slice().sort((a, b) => (b.is_default || 0) - (a.is_default || 0));
  const defTmpl = idTemplates.find(t => t.is_default) || idTemplates[0];
  const polProv = pcfg && pcfg.policy && pcfg.policy.provisioning ? pcfg.policy.provisioning : {};
  const polMode = polProv.defaultMode || null;
  const polCountry = countries.some(c => c.code === polProv.defaultCountry) ? polProv.defaultCountry : (countries[0] ? countries[0].code : "");
  /* launched from a kind's row, the walk opens on that kind; otherwise on the policy default */
  const firstMode = modes.some(x => x.key === kindKey) ? kindKey : (modes.some(x => x.key === polMode) ? polMode : (modes[0] ? modes[0].key : ""));
  const R = { name: "", slug: "", country: polCountry, mode: firstMode, ownerName: "", ownerEmail: "", ownerPassword: "",
    legalName: "", taxId: "", language: "", archetype: "", industries: [], seedUniverses: true, seedCatalog: false,
    identityTemplate: defTmpl ? defTmpl.id : null, planId: plans[0] ? plans[0].id : 1 };
  const kindOf = () => modes.find(x => x.key === R.mode) || {};
  /* the blend follows the kind until the operator picks one themselves */
  let archPicked = false;
  const followKind = () => { if (!archPicked) R.archetype = presets.some(p => p.key === kindOf().archetype) ? kindOf().archetype : ""; };
  followKind();
  const needInd = () => !!kindOf().needsIndustries;
  const shopfront = () => !kindOf().provision || kindOf().provision.storefront !== false;
  let step = 0;
  const m = modal(`<div class="p-modal-head"><h3>Register a platform</h3><button data-mclose>✕</button></div>
    <div id="regBody"></div>`);
  const body = () => m.querySelector("#regBody");
  const STEPS = ["Registration", "Identity & language", "Platform type", "Services & products", "Review"];
  const sync = () => {
    const g = id => { const el = m.querySelector("#" + id); return el ? el.value.trim() : undefined; };
    const had = { name: R.name, slug: R.slug, country: R.country, mode: R.mode, language: R.language };
    if (step > 0 || had.name !== undefined) {
      R.name = g("rName") !== undefined ? g("rName") : R.name;
      R.slug = g("rSlug") !== undefined ? g("rSlug") : R.slug;
      R.country = g("rCountry") || R.country;
      const wasMode = R.mode;
      R.mode = g("rMode") || R.mode;
      if (R.mode !== wasMode) followKind();
      R.ownerName = g("rOwnerName") !== undefined ? g("rOwnerName") : R.ownerName;
      R.ownerEmail = g("rOwnerEmail") !== undefined ? g("rOwnerEmail") : R.ownerEmail;
      R.ownerPassword = g("rOwnerPass") !== undefined ? g("rOwnerPass") : R.ownerPassword;
      R.legalName = g("rLegal") !== undefined ? g("rLegal") : R.legalName;
      R.taxId = g("rTax") !== undefined ? g("rTax") : R.taxId;
      R.language = g("rLang") !== undefined ? g("rLang") : R.language;
      R.planId = m.querySelector("#rPlan") ? Number(m.querySelector("#rPlan").value) : R.planId;
      const arch = m.querySelector("input[name='rArch']:checked"); if (arch) { if (arch.value !== R.archetype) archPicked = true; R.archetype = arch.value; }
      const idt = m.querySelector("input[name='rIdTmpl']:checked"); if (idt) R.identityTemplate = idt.value ? Number(idt.value) : null;
      m.querySelectorAll("[data-ind]").forEach(c => { const k = c.dataset.ind; const on = c.classList.contains("on"); R.industries = R.industries.includes(k) ? (on ? R.industries : R.industries.filter(x => x !== k)) : (on ? R.industries.concat(k) : R.industries); });
      const su = m.querySelector("#rSeedUv"); if (su) R.seedUniverses = su.checked;
      const sc = m.querySelector("#rSeedCat"); if (sc) R.seedCatalog = sc.checked;
    }
  };
  const stepHtml = () => {
    const dots = STEPS.map((s, i) => `<span class="a-chip" style="${i === step ? "background:var(--p-accent);color:#111" : "opacity:.5"}">${i + 1}. ${s}</span>`).join(" ");
    if (step === 0) return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${dots}</div><div class="p-form">
      <label><span>Platform name *</span><input id="rName" value="${esc(R.name)}" placeholder="Acme Commerce"></label>
      <label><span>Kind of platform *</span><select id="rMode">${modes.map(x => `<option value="${x.key}" ${R.mode === x.key ? "selected" : ""}>${esc(x.name)} — ${esc(x.desc)}</option>`).join("")}</select></label>
      <label><span>Slug (web address) *</span><input id="rSlug" value="${esc(R.slug)}" placeholder="acme"></label>
      <label><span>Country / jurisdiction *</span><select id="rCountry">${countries.map(c => `<option value="${c.code}" ${R.country === c.code ? "selected" : ""}>${esc(c.name)} · ${c.currency}</option>`).join("")}</select></label>
      <label><span>Admin name *</span><input id="rOwnerName" value="${esc(R.ownerName)}" placeholder="Ava One"></label>
      <label><span>Admin email *</span><input id="rOwnerEmail" value="${esc(R.ownerEmail)}" placeholder="admin@acme.com"></label>
      <label><span>Admin password *</span><input id="rOwnerPass" type="password" value="${esc(R.ownerPassword)}" placeholder="meets the platform password policy"></label>
      <label><span>Legal name (optional)</span><input id="rLegal" value="${esc(R.legalName)}" placeholder="Acme Commerce Pvt Ltd"></label>
      <label><span>Tax ID (optional)</span><input id="rTax" value="${esc(R.taxId)}" placeholder="GSTIN / EIN"></label></div>`;
    if (step === 1) { const ctry = countries.find(c => c.code === R.country);
      /* a template's config arrives as a JSON string from the list endpoint */
      const cfgOf = t => { try { return typeof t.config === "string" ? JSON.parse(t.config || "{}") : (t.config || {}); } catch (e) { console.error("[tolerated failure] js/platform.js", e); return {}; } };
      const pwOf = t => { const p = cfgOf(t).password || {}; return (p.minLength || 10) + "+ chars"
        + (p.requireUppercase ? " · mixed case" : "") + (p.requireSpecialChars ? " · symbols" : "")
        + (p.expiryDays ? " · expires " + p.expiryDays + "d" : " · never expires"); };
      const mfOf = t => { const c = cfgOf(t), m = c.mfa || {}; return m.enabled ? "MFA on" + (m.requireForStaff ? " · required for all staff" : m.requireForAdmin ? " · required for admins" : "") : "no MFA"; };
      return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${dots}</div><div class="p-form">
      <label><span>Language / locale</span><input id="rLang" value="${esc(R.language || (ctry && ctry.locale) || (window.LX_MONEY || {}).locale || "")}" placeholder="${esc((window.LX_MONEY || {}).locale || "")}"></label>
      <p class="p-tag" style="margin:4px 0 2px">The locale defaults from the chosen jurisdiction (${esc(R.country)} → ${ctry ? ctry.locale : "—"}). The authentication policy is picked here from the identity registry (${idTemplates.length} templates) — a platform is never registered without one. Tune it later from <b>01 · Foundation → Identity</b>.</p>
      <div style="display:grid;gap:8px">${idTemplates.map(t => `<label style="display:flex;gap:10px;align-items:flex-start;border:1px solid var(--p-border);border-radius:10px;padding:10px;cursor:pointer;${R.identityTemplate === t.id ? "border-color:var(--p-accent)" : ""}">
        <input type="radio" name="rIdTmpl" value="${t.id}" ${R.identityTemplate === t.id ? "checked" : ""} style="margin-top:3px">
        <span><b>${esc(t.name)}</b>${t.is_default ? ' <span class="a-chip">default</span>' : ""}<br>
        <span class="p-tag">${esc(t.description || "")}</span><br>
        <code style="font-size:10px">${pwOf(t)} · ${mfOf(t)}</code></span></label>`).join("") || '<p class="p-empty">No identity templates registered — the engine defaults will apply. Create one from 01 · Foundation → Identity Templates.</p>'}</div></div>`; }
    if (step === 2) return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${dots}</div>
      <p class="p-tag">A blend switches on the platform's capabilities in one go${kindOf().archetype ? " — the <b>" + esc(kindOf().name || "") + "</b> kind starts with the one pre-selected" : ""}. Tuning afterwards is kept.</p>
      <div style="display:grid;gap:8px">${presets.map(p => `<label style="display:flex;gap:10px;align-items:flex-start;border:1px solid var(--p-border);border-radius:10px;padding:10px;cursor:pointer;${R.archetype === p.key ? "border-color:var(--p-accent)" : ""}">
        <input type="radio" name="rArch" value="${esc(p.key)}" ${R.archetype === p.key ? "checked" : ""} style="margin-top:3px">
        <span><b>${esc(p.label)}</b> <code style="font-size:10px">${esc(p.key)}</code><br><span class="p-tag">${esc(p.description || "")}</span></span></label>`).join("")}
      <label style="display:flex;gap:10px;align-items:center;border:1px solid var(--p-border);border-radius:10px;padding:10px;cursor:pointer;${R.archetype === "" ? "border-color:var(--p-accent)" : ""}">
        <input type="radio" name="rArch" value="" ${R.archetype === "" ? "checked" : ""}>
        <span><b>No archetype</b><br><span class="p-tag">Register an empty platform and compose it capability-by-capability in ⚙️ Capabilities.</span></span></label></div>`;
    if (step === 3) return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${dots}</div>
      <p class="p-tag">Industries scope the catalogue${needInd() ? " — required for this mode" : ""}. Picked from the registry (${industries.length} registered).</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${industries.map(i => `<button class="p-btn sm ${R.industries.includes(i.key) ? "primary on" : ""}" data-ind="${esc(i.key)}" type="button">${esc(i.icon || "▪")} ${esc(i.name)}</button>`).join("")}</div>
      <div class="p-form">
      <label class="checkbox-group"><input type="checkbox" id="rSeedUv" ${R.seedUniverses ? "checked" : ""}> Activate the archetype's catalog content (universes publish products, SKUs and inventory)</label>
      ${shopfront() ? `<label class="checkbox-group"><input type="checkbox" id="rSeedCat" ${R.seedCatalog ? "checked" : ""}> Also seed the demo product catalogue</label>` : ""}</div>`;
    const arch = presets.find(p => p.key === R.archetype);
    return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${dots}</div>
      <div class="p-form">
      <label><span>Subscription plan</span><select id="rPlan">${plans.map(p => `<option value="${p.id}" ${R.planId === p.id ? "selected" : ""}>${esc(p.name)} — ${money(p.price_month)}/mo · ${p.max_products.toLocaleString()} products</option>`).join("")}</select></label></div>
      <div class="a-tablewrap" style="margin-top:10px"><table class="p-table"><tbody>
      <tr><td>Platform</td><td><b>${esc(R.name)}</b> <code>${esc(R.slug)}</code></td></tr>
      <tr><td>Jurisdiction</td><td>${esc(R.country)}${R.legalName ? " · " + esc(R.legalName) : ""}${R.taxId ? " · " + esc(R.taxId) : ""}</td></tr>
      <tr><td>Admin</td><td>${esc(R.ownerEmail)}</td></tr>
      <tr><td>Kind</td><td>${esc(kindOf().name || R.mode)}${kindOf().noun ? " · one " + esc(kindOf().noun) : ""}</td></tr>
      <tr><td>Language</td><td>${esc(R.language)}</td></tr>
      <tr><td>Identity policy</td><td>${(() => { const t = idTemplates.find(x => x.id === R.identityTemplate); return t ? "<b>" + esc(t.name) + "</b> · password &amp; MFA policy" : "engine defaults"; })()}</td></tr>
      <tr><td>Platform type</td><td>${arch ? "<b>" + esc(arch.label) + "</b> · " + Object.keys(arch.capabilities || {}).length + " capabilities" : "no archetype — composed by hand"}</td></tr>
      <tr><td>Industries</td><td>${R.industries.length ? R.industries.map(k => { const i = industries.find(x => x.key === k); return esc(i ? i.name : k); }).join(", ") : "—"}</td></tr>
      <tr><td>Catalogue</td><td>${R.seedUniverses ? "universe content activated" : "no universe content"}${R.seedCatalog ? " + demo products" : ""}</td></tr>
      </tbody></table></div>`;
  };
  const paint = () => {
    body().innerHTML = stepHtml()
      + `<div style="display:flex;gap:8px;margin-top:14px;align-items:center">
         ${step > 0 ? '<button class="p-btn sm" id="regBack">← Back</button>' : ""}
         ${step < STEPS.length - 1 ? '<button class="p-btn primary" id="regNext">Next →</button>' : '<button class="p-btn primary" id="regGo">⚡ Register platform</button>'}
         <span class="p-tag">Step ${step + 1} of ${STEPS.length}</span></div>`;
    const back = m.querySelector("#regBack"); if (back) back.onclick = () => { sync(); step--; paint(); };
    const next = m.querySelector("#regNext"); if (next) next.onclick = () => { sync(); step++; paint(); };
    m.querySelectorAll("[data-ind]").forEach(c => c.onclick = () => { c.classList.toggle("on"); c.classList.toggle("primary"); });
    const go = m.querySelector("#regGo");
    if (go) go.onclick = async () => {
      sync();
      if (!R.name || !R.slug) return toast("Name and slug are required");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(R.ownerEmail) || !R.ownerPassword) return toast("Admin needs a valid email and a password");
      if (needInd() && !R.industries.length) return toast("Pick at least one industry for this mode");
      go.disabled = true; go.textContent = "Registering…";
      try {
        const r = await api("/platform/tenants", "POST", {
          name: R.name, slug: R.slug, country: R.country, mode: R.mode,
          owner: { name: R.ownerName, email: R.ownerEmail, password: R.ownerPassword },
          jurisdiction: { legalName: R.legalName, taxId: R.taxId, country: R.country },
          /* "" is an explicit "no blend" — omitting it would apply the kind's own */
          language: R.language, archetype: R.archetype, identity_template: R.identityTemplate || undefined,
          industries: R.industries, seedUniverses: R.seedUniverses, seedCatalog: shopfront() && R.seedCatalog,
          plan_id: R.planId
        });
        if (r.error) { go.disabled = false; go.textContent = "⚡ Register platform"; return toast(r.error); }
        m.innerHTML = "";
        toast(`Registered ${r.tenant.name}${r.archetype ? " · " + r.archetype : ""}${r.identity ? " · " + r.identity.name + " identity" : ""}${(r.activated || []).length ? " · " + r.activated.length + " catalogue offerings published" : ""}`);
        render();
      } catch (e) { go.disabled = false; go.textContent = "⚡ Register platform"; toast(e.message); }
    };
  };
  paint();
}
/* tenant authoring: a single form for EDIT only — registration is the guided flow above;
   the constitutional model treats a tenant as an identity record the platform provisions */
async function tenantModal(id) {
  const t = id ? P.tenants.find(x => x.id === id) : null;
  const [tmeta, tcfg] = await Promise.all([api("/meta").catch(() => ({})), api("/platform/config").catch(() => ({}))]);
  const modes = (tmeta.deployModes || []).map(x => x.key);
  const tCountries = (tmeta.countries || []).filter(c => c.active);
  const tCountry = t ? (t.country || "") : ((tcfg.policy && tcfg.policy.provisioning && tcfg.policy.provisioning.defaultCountry) || "");
  if (tCountry && !tCountries.some(c => c.code === tCountry)) tCountries.unshift({ code: tCountry, name: tCountry });
  const isEdit = !!t;
  const m = modal(`<div class="p-modal-head"><h3>${isEdit ? "Edit · " + esc(t.name) : "New tenant"}</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <label><span>Name</span><input id="tnName" value="${t ? esc(t.name) : ""}" placeholder="Acme Commerce"></label>
      <label><span>Slug</span><input id="tnSlug" value="${t ? esc(t.slug) : ""}" placeholder="acme" ${isEdit ? "disabled" : ""}></label>
      <label><span>Country</span><select id="tnCountry">${tCountries.map(c => `<option value="${esc(c.code)}" ${c.code === tCountry ? "selected" : ""}>${esc(c.name)} (${esc(c.code)})</option>`).join("")}</select></label>
      <label><span>Owner name</span><input id="tnOwnerName" value="${t && t.profile ? esc(t.profile.ownerName || "") : ""}" placeholder="Ava One"></label>
      <label><span>Owner email</span><input id="tnOwner" value="${t && t.profile ? esc(t.profile.ownerEmail || "") : ""}" placeholder="owner@acme.com"></label>
      ${isEdit ? "" : '<label><span>Owner password</span><input id="tnPass" type="password" placeholder="meets the platform password policy"></label>'}
      <label><span>Domain</span><input id="tnDomain" value="${t ? esc(t.domain || "") : ""}" placeholder="shop.example.com"></label>
      <label><span>Mode</span><select id="tnMode">${modes.map(x => `<option ${t && t.mode === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
      <button class="p-btn primary" id="tnSave">${isEdit ? "Save changes" : "Create tenant"}</button>
    </div>`);
  m.querySelector("#tnSave").onclick = async () => {
    const body = {
      name: m.querySelector("#tnName").value.trim(),
      slug: m.querySelector("#tnSlug").value.trim().toLowerCase(),
      country: m.querySelector("#tnCountry").value.trim().toUpperCase(),
      ownerName: m.querySelector("#tnOwnerName").value.trim(),
      ownerEmail: m.querySelector("#tnOwner").value.trim(),
      mode: m.querySelector("#tnMode").value,
      domain: m.querySelector("#tnDomain").value.trim()
    };
    const pass = m.querySelector("#tnPass");
    if (pass) body.ownerPassword = pass.value;
    if (!body.name || !body.slug) return toast("Name and slug are required");
    try {
      if (isEdit) await api("/platform/tenants/" + t.id, "PUT", body);
      else await api("/platform/tenants", "POST", body);
      m.innerHTML = ""; toast(isEdit ? "Tenant updated" : "Tenant created"); render();
    } catch (e) { toast(e.message); }
  };
}

/* the price book: what everything a store can get costs — from the item, its group or its kind, for
   every store, a place or one store — and the platform's own billing settings */
const termsText = t => !t || t.model === "free" ? "Free" : t.model === "one_time" ? money(t.amount) + " once" : t.model === "recurring" ? money(t.amount) + " / " + (t.interval || "month") + (t.trial_days ? " · " + t.trial_days + "-day trial" : "") : money(t.amount) + " per " + (t.unit || "unit");
async function vPriceBook() {
  const [pb, tenants] = await Promise.all([api("/platform/billing/pricing").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; }), api("/platform/tenants").catch(() => ({ tenants: [] }))]);
  if (!pb) return "";
  P.pb = pb;
  const st = pb.settings, sh = pb.settingsShape, tl = (tenants.tenants || tenants || []);
  const opt = (vals, cur) => vals.map(v => `<option value="${esc(v)}" ${String(cur) === String(v) ? "selected" : ""}>${esc(v)}</option>`).join("");
  return `<div class="p-panel" id="priceBook"><h2>💲 Price book</h2>
    <p class="p-tag">Every module, capability, plan and add-on is free, one-time, recurring or per unit. A price is found from the item, then its own catalogue price, then its group, then its whole kind — for one store, a place it serves, or every store — else it is free. Recurring prices renew at the price in force on the day.</p>
    <div class="row3" style="display:grid;grid-template-columns:repeat(5,1fr) auto;gap:12px;align-items:end">
      <label><span>Settings for</span><select id="pbsStore"><option value="">Every store</option>${tl.map(t => `<option value="${t.id}">${esc(t.name || t.slug)}</option>`).join("")}</select></label>
      <label><span>Billing</span><select id="pbsMode">${opt(sh.mode.choices, st.mode)}</select></label>
      <label><span>Grace days</span><input id="pbsGrace" type="number" min="0" value="${esc(st.graceDays)}"></label>
      <label><span>When unpaid</span><select id="pbsUnpaid">${opt(sh.onUnpaid.choices, st.onUnpaid)}</select></label>
      <label><span>Fall back to plan (blank: the first)</span><input id="pbsPlan" value="${esc(st.fallbackPlan)}"></label>
      <button class="p-btn sm primary" id="pbsSave">Save settings</button></div>
    <div class="row3" style="display:grid;grid-template-columns:repeat(6,1fr);gap:10px;align-items:end;margin-top:14px">
      <label><span>Kind</span><select id="pbKind">${Object.entries(pb.kinds).map(([k, d]) => `<option value="${k}">${esc(d.name)}</option>`).join("")}</select></label>
      <label><span>Level</span><select id="pbLevel">${pb.levels.map(l => `<option value="${l.key}">${esc(l.key)}</option>`).join("")}</select></label>
      <label><span>Item or group</span><input id="pbKey" placeholder="item key, or group"></label>
      <label><span>For</span><select id="pbStore"><option value="">Every store (list price)</option>${tl.map(t => `<option value="${t.id}">${esc(t.name || t.slug)}</option>`).join("")}</select></label>
      <label><span>Model</span><select id="pbModel">${pb.models.map(m => `<option value="${esc(m.key)}">${esc(m.name || m.key)}</option>`).join("")}</select></label>
      <label><span>Amount</span><input id="pbAmount" type="number" step="any" min="0"></label>
      <label><span>Currency (blank: platform's)</span><input id="pbCur" maxlength="3"></label>
      <label><span>Every</span><select id="pbInterval">${Object.keys(pb.intervals).map(k => `<option>${esc(k)}</option>`).join("")}</select></label>
      <label><span>Trial days</span><input id="pbTrial" type="number" min="0"></label>
      <label><span>From (blank: now)</span><input id="pbFrom" type="datetime-local"></label>
      <label><span>Until (blank: no end)</span><input id="pbTo" type="datetime-local"></label>
      <span style="display:flex;gap:6px"><button class="p-btn sm primary" id="pbSave">Set price</button><button class="p-btn sm" id="pbClear">Clear</button></span></div>
    <div class="p-scroll-x" style="margin-top:12px"><table class="p-table"><thead><tr><th>Kind</th><th>Item</th><th>Group</th><th>Price</th><th>From</th><th></th></tr></thead><tbody>${pb.items.map(i => `<tr><td>${esc(i.kind)}</td><td><b>${esc(i.name)}</b><br><code style="font-size:11px">${esc(i.key)}</code></td><td class="p-tag">${esc(i.group || "")}</td><td>${esc(termsText(i.terms))}</td><td class="p-tag">${esc(i.label || i.origin)}</td><td><button class="p-btn sm" data-pbedit="${esc(i.kind + "|" + i.key)}">Edit</button></td></tr>`).join("")}</tbody></table></div></div>`;
}
async function vPlans() {
  const { plans } = await api("/platform/plans");
  P.plans = plans;
  return await vPriceBook() + `<div class="p-panel"><div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
    <h2 style="margin:0">Plans</h2><span style="flex:1"></span><button class="p-btn primary sm" id="newPlan">+ New plan</button></div>
    <table class="p-table"><thead><tr><th>Name</th><th class="num">Price/mo</th><th>Currency</th><th class="num">Max products</th><th class="num">Max orders/mo</th><th></th></tr></thead>
    <tbody>${plans.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="num">${money(p.price_month)}</td><td>${esc(p.currency)}</td><td class="num">${p.max_products.toLocaleString()}</td><td class="num">${p.max_orders_month.toLocaleString()}</td>
      <td><button class="p-btn sm" data-editplan="${p.id}">Edit</button></td></tr>`).join("")}</tbody></table></div>`;
}
async function vSubs() {
  const [subs, tenants, plans] = await Promise.all([api("/meta/entity/subscription"), api("/platform/tenants"), api("/platform/plans")]);
  const tn = Object.fromEntries(tenants.tenants.map(t => [t.id, t.name]));
  const pn = Object.fromEntries(plans.plans.map(p => [p.id, p.name]));
  return `<div class="p-panel"><div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
    <h2 style="margin:0">Subscriptions</h2><span style="flex:1"></span><button class="p-btn primary sm" id="newSub">+ Assign plan</button></div>
    <table class="p-table"><thead><tr><th>Store</th><th>Plan</th><th>Status</th><th>Started</th><th>Renews</th></tr></thead>
    <tbody>${subs.rows.map(s => `<tr><td>${esc(tn[s.tenant_id] || s.tenant_id)}</td><td>${esc(pn[s.plan_id] || s.plan_id)}</td>
      <td><span class="badge ${esc(s.status)}">${esc(s.status)}</span></td><td>${esc(s.started_at)}</td><td>${esc(s.renews_at)}</td></tr>`).join("")}</tbody></table></div>`;
}
async function vInvoices() {
  /* collectable is what the invoice machine's states mean, served by /api/meta */
  const SMV = ((await api("/meta").catch(() => ({}))).stateMachines || {}).invoice || { states: {} };
  const { invoices } = await api("/platform/invoices");
  return `<div class="p-panel"><h2>Invoices</h2>
    <table class="p-table"><thead><tr><th>Number</th><th>Store</th><th>Period</th><th class="num">Amount</th><th>Status</th><th>Issued</th><th></th></tr></thead>
    <tbody>${invoices.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(i.tenant_name)}</td><td>${esc(i.period_start)} → ${esc(i.period_end || "")}</td>
      <td class="num">${money(i.amount)}</td><td><span class="badge ${esc(i.status)}">${esc(i.status)}</span></td><td class="p-tag">${esc(i.issued_at)}</td>
      <td>${!((SMV.states[i.status] || {}).tags || []).includes("success") ? `<button class="p-btn sm primary" data-payinv="${i.id}">Collect</button>` : "✓"}</td></tr>`).join("")}</tbody></table></div>`;
}
/* live carrier accounts: the credentials every store's rates and labels use. Keys are
   sealed on save and never come back — the form shows only whether one is on file, and a
   blank field keeps the stored value. */
async function vCarrierAccounts() {
  const { providers, public_url } = await api("/platform/shipping/providers").catch(() => ({ providers: [] }));
  const onFile = has => has ? '<span class="badge active">on file</span>' : '<span class="badge inactive">not set</span>';
  const local = !public_url && /localhost|127\.0\.0\.1/.test(location.hostname);
  /* each carrier's adapter declares what it asks for; whichever carriers exist are drawn */
  return providers.filter(p => p.setup).map(p => {
    const su = p.setup, k = p.keys || {}, hook = su.webhook ? (public_url || location.origin) + su.webhook.path : "";
    return `<div class="p-panel" id="carrierAccounts" data-carrier="${esc(p.provider_id)}"><h2>🚚 Carrier account · ${esc(su.name)} <span class="badge ${esc(p.status)}">${p.status === "active" ? "connected" : "not connected"}</span></h2>
    <p class="p-tag">${esc(su.intro || "")}</p>
    <div class="p-form"><div class="row">${su.fields.map(f => `<label><span>${esc(f.label)} ${onFile(k[f.key])}</span><input data-crfield="${esc(f.key)}" data-pattern="${esc(f.pattern || "")}" data-note="${esc(f.patternNote || "")}" type="${f.secret ? "password" : "text"}" autocomplete="off" placeholder="${k[f.key] ? "•••• leave blank to keep" : esc(f.hint || "")}"></label>`).join("")}</div>
      ${hook ? `<label><span>Webhook URL — ${esc(su.webhook.where)}</span><input data-crhook readonly value="${esc(hook)}"></label>${local ? `<p class="p-tag">${esc(su.name)} can't reach localhost. Locally, tracking updates won't arrive unless you expose the server with a tunnel; rates and labels still work.</p>` : ""}` : ""}
      <div style="display:flex;gap:8px"><button class="p-btn primary" data-crsave>Save</button>
      ${hook ? '<button class="p-btn" data-crcopy>Copy webhook URL</button>' : ""}
      ${p.status === "active" || Object.values(k).some(Boolean) ? '<button class="p-btn danger" data-crdisconnect>Disconnect</button>' : ""}</div>
    </div></div>`;
  }).join("") + await vParcelUnits();
}
/* the parcel units every store starts with; a store or a place it serves may set its own */
async function vParcelUnits() {
  const r = await api("/platform/shipping/units").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; });
  if (!r) return "";
  const sel = (k, title) => `<label><span>${esc(title)}</span><select data-punit="${k}">${(r.choices[k] || []).map(c => `<option value="${esc(c.key)}" ${c.key === r.defaults[k] ? "selected" : ""}>${esc(c.name)} (${esc(c.symbol || c.key)})</option>`).join("")}</select></label>`;
  return `<div class="p-panel" id="parcelUnits"><h2>📏 Parcel units — the platform's defaults</h2>
    <p class="p-tag">What stores weigh and measure parcels in unless they set their own. Each carrier is sent its own units.</p>
    <div class="p-form"><div class="row">${sel("mass", "Weight")}${sel("length", "Size")}</div><button class="p-btn primary" data-punitsave>Save defaults</button></div></div>`;
}
async function vProviders() {
  const { custom, availability } = await api("/platform/custom-providers");
  const { providerKinds } = await api("/meta");
  const [pay, ship, not] = await Promise.all([api("/meta/entity/provider_def"), api("/meta/entity/country")]);
  const byCountry = {};
  availability.forEach(a => { (byCountry[a.provider_id] = byCountry[a.provider_id] || []).push(a.country_code); });
  const kindTable = (kind, title) => {
    const rows = pay.rows.filter(x => x.kind === kind);
    return `<div class="p-panel"><h2>${title} (${rows.length})</h2>
      <table class="p-table"><thead><tr><th></th><th>Provider</th><th>Countries (availability relation)</th><th>Methods</th><th class="num">Fee</th><th></th></tr></thead>
      <tbody>${rows.map(p => `<tr><td class="t-emoji">${esc(p.emoji)}</td><td><b>${esc(p.name)}</b><br><span class="p-tag">${esc(p.description || "")}</span></td>
        <td class="p-tag">${(byCountry[p.id] || []).length >= 13 ? "🌍 global · " + (byCountry[p.id] || []).length : esc((byCountry[p.id] || []).join(" "))}</td>
        <td class="p-tag">${esc((JSON.parse(p.methods || "[]")).join(", "))}</td><td class="num">${p.fee_pct}%</td>
        <td style="white-space:nowrap"><button class="p-btn sm" data-pedit="${p.id}">Edit</button>
        <button class="p-btn sm" data-pavail="${p.id}">Countries</button></td></tr>`).join("")}</tbody></table></div>`;
  };
  return `
  <p class="p-tag" style="margin:0 0 14px">Provider catalogue is entity data — provider_def + provider_availability (countries) + country + tax_mode. Edit here or via the entity APIs; every storefront and checkout reads these live.</p>
  ${await vCarrierAccounts()}
  ${kindTable("payment", "Payment providers")}
  <div class="p-grid2">${kindTable("shipping", "Shipping carriers")}${kindTable("notification", "Notification channels")}</div>
  <div class="p-panel"><h2>Custom providers (${custom.length})</h2>
    <table class="p-table"><thead><tr><th>Kind</th><th>ID</th><th>Name</th><th></th></tr></thead>
    <tbody>${custom.map(c => { const m = JSON.parse(c.manifest); return `<tr><td>${esc(c.kind)}</td><td>${esc(m.id)}</td><td>${esc(m.name)}</td><td><button class="p-btn sm danger" data-delprov="${c.id}">✕</button></td></tr>`; }).join("") || '<tr><td colspan="4" class="p-empty">None</td></tr>'}</tbody></table>
    <h2 style="margin-top:18px">Register a new provider</h2>
    <p class="p-tag">Fill in the form below to register a provider. ID is auto-generated.</p>
    <div class="p-form">
      <div class="row"><label><span>Kind</span><select id="cpKind">${(providerKinds || []).map(k => `<option>${esc(k)}</option>`).join("")}</select></label>
      <label><span>ID (auto)</span><input id="cpId" placeholder="Auto-generated UUID" readonly style="background:var(--p-bg)"></label>
      <label><span>Name (required)</span><input id="cpName" placeholder="e.g. My Payment Gateway"></label>
      <label><span>Emoji</span><input id="cpEmoji" placeholder="🔌" value="🔌"></label></div>
      <div class="row"><label><span>Description</span><input id="cpDesc" placeholder="Short description of what this provider does"></label></div>
      <div class="row"><label><span>Countries</span><input id="cpCountries" placeholder="* for all, or comma-separated codes (e.g. US,IN,CN)"></label>
      <label><span>Fee %</span><input id="cpFeePct" type="number" step="0.1" value="0"></label>
      <label><span>Fee (fixed)</span><input id="cpFeeFixed" type="number" step="0.01" value="0"></label></div>
       <div class="row"><label><span>Methods</span><input id="cpMethods" placeholder="Comma-separated (e.g. card,upi,netbanking)"></label>
       <button class="p-btn sm" id="cpAddField">+ Add credential field</button></div>
       <div id="cpFieldsContainer"></div>
       <label><span>Integration spec (JSON)</span><textarea id="cpSpec" rows="12" spellcheck="false">${esc(JSON.stringify({ url: "https://api.example.com/v1/payments", method: "POST", auth: { type: "bearer", token: "{{cfg.apiKey}}" }, body: { amount: "{{amountCents}}", currency: "{{currencyLower}}", reference: "{{idempotency}}" }, idPath: "id", statusPath: "status", statusMap: { succeeded: "captured", pending: "pending", failed: "failed" }, webhook: { typePath: "type", refPath: "data.id", events: { "payment.succeeded": { status: "captured" } } } }, null, 2))}</textarea></label>
       <p class="p-tag">The spec is the provider's protocol: endpoint, authentication, request mapping, response mapping, and webhook events. Credentials stay in each store's encrypted gateway configuration.</p>
       <button class="p-btn primary" id="cpSave">Register provider</button>
      <div id="cpError" class="p-tag" style="display:none;background:var(--p-red);color:#fff"></div>
    </div></div>`;
}
 async function vUCII() {
  const [caps, domains, policies, workflows, configs, entityTypes] = await Promise.all([
    api("/ucii/capabilities"),
    api("/ucii/domains"),
    api("/ucii/policies"),
    api("/ucii/workflows"),
    api("/ucii/config", "GET", { scope: "platform" }),
    api("/meta/entity-def")
  ]);
  
  const configCategories = {
    'identity': ['sso', 'mfa', 'auth'],
    'commerce': ['product', 'cart', 'order', 'payment'],
    'integrations': ['payments', 'shipping', 'tax']
  };
  
  const configByCategory = Object.fromEntries(
    Object.entries(configCategories).map(([cat, keys]) => [
      cat, 
      configs.config ? Object.keys(configs.config).filter(k => keys.some(key => k.includes(key))) : []
    ])
  );
  
  return `
  <div class="p-panel"><h2>UCII Ω∞ Registry</h2>
    <p class="p-tag">Zero duplicates, zero overlapping, zero gaps through registry-first design.</p>
    
    <div style="margin-top:14px">
      <h3>🧩 Capabilities</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:8px 0">
        ${caps.capabilities.map(c => `
          <div class="p-card" style="padding:12px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div>
                <b>${esc(c.name)}</b>
                <div class="p-tag" style="font-size:12px">${esc(c.category || 'uncategorized')}</div>
              </div>
              <span class="badge ${esc(c.status)}">${esc(c.status)}</span>
            </div>
          </div>
        `).join('') || '<p class="p-tag">No capabilities defined.</p>'}
      </div>
      <button class="p-btn sm" data-action="newCap">+ New Capability</button>
    </div>
    
    <div style="margin-top:14px">
      <h3>🌐 Domains</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0">
        ${domains.domains.map(d => `
          <div class="p-tag" style="padding:8px 12px"><b>${esc(d.name)}</b></div>
        `).join('') || '<p class="p-tag">No domains defined.</p>'}
      </div>
      <button class="p-btn sm" data-action="newDomain">+ New Domain</button>
    </div>
    
    <div style="margin-top:14px">
      <h3>📜 Configuration</h3>
      ${Object.entries(configByCategory).map(([cat, items]) => `
        <div style="margin:10px 0">
          <h4 style="margin:0 0 5px">${esc(cat)}</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${items.map(k => `<div class="p-tag" style="font-size:12px">${esc(k)}</div>`).join('') || '<span class="p-tag">No config</span>'}
          </div>
        </div>
      `).join('')}
    </div>
    
    <div style="margin-top:14px">
      <h3>📋 Entity Schemas</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0">
        ${(entityTypes.rows || []).map(e => `
          <div class="p-tag" style="padding:8px 12px">
            <b>${esc(e.key)}</b>
            <div class="p-tag" style="font-size:12px">${e.isBuiltIn ? 'Built-in' : 'Custom'}</div>
          </div>
        `).join('') || '<p class="p-tag">No entity schemas.</p>'}
      </div>
    </div>
    
    <div style="margin-top:14px">
      <h3>⚙️ Workflows & Policies</h3>
      <div style="display:flex;gap:20px;margin:8px 0">
        <div>
          <div class="p-tag"><b>${workflows.workflows.length}</b> workflows</div>
          <button class="p-btn sm" data-action="newWorkflow">+ New</button>
        </div>
        <div>
          <div class="p-tag"><b>${policies.policies.length}</b> policies</div>
          <button class="p-btn sm" data-action="newPolicy">+ New</button>
        </div>
      </div>
    </div>
  </div>`;
}
 async function vStudio(preset) {
  const tenants = await api("/platform/tenants");
  const { rows: entityDefs } = await api("/meta/entity-def");
  const entities = entityDefs.map(e => ({ ...e, ...JSON.parse(e.def || "{}") }));
  /* a universe's Records button passes the entity to open — mark it selected in the
     markup itself so nothing has to mutate the freshly-parsed DOM to preselect it */
  const sel = (preset && entities.some(e => e.key === preset)) ? preset : (entities[0] && entities[0].key);
  return `
  <div class="p-panel"><h2>Platform Data Studio</h2>
    <p class="p-tag">Browse all entity data across all stores.</p>
    <div style="margin:14px 0">
      <label><span>Store</span><select id="studioTenant">${tenants.tenants.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.slug)})</option>`).join("")}</select></label>
      <label><span>Entity</span><select id="studioEntity">${entities.map(e => `<option value="${esc(e.key)}" ${e.key === sel ? "selected" : ""}>${esc(e.label)}</option>`).join("")}</select></label>
      <button class="p-btn primary" id="studioLoad">Load</button>
    </div>
    <div id="studioBody"></div>
  </div>`;
 }
 async function vDefinitions() {
  const data = await api("/meta/entity-def");
  /* the designer's choices — field types, roles, actions, existing types — come from the platform */
  const V = window.__schemaVocab = data.vocab || {};
  const rows = data.rows || [];
  const defs = rows.map(e => ({ 
    ...e, 
    ...JSON.parse(e.def || "{}"),
    isBuiltIn: e.isBuiltIn
  }));
  const tenants = await api("/platform/tenants");
  return `
  <div class="p-panel"><h2>Global Entity Definitions</h2>
    <p class="p-tag">Built-in entities (read-only) + custom entities you define. Stores only use what Platform enables.</p>
    <div style="display:flex;gap:10px;margin-bottom:14px">
      <button class="p-btn primary" id="newDef">+ Define Custom Entity</button>
    </div>
    <div class="p-scroll-x">
      <table class="p-table">
         <thead><tr><th>Key</th><th>Label</th><th>Icon</th><th>Enabled For</th><th></th></tr></thead>
         <tbody>${defs.map(e => {
           const enabledTenants = (tenants.tenants || []).filter(t => t.custom_entities && t.custom_entities.includes(e.key));
           if (e.isBuiltIn) {
             return `<tr><td><b>${esc(e.key)}</b><span class="p-tag" style="margin-left:8px">Built-in</span></td><td>${esc(e.label)}</td><td>${esc(e.icon)}</td><td><span class="p-tag">N/A</span></td><td><span class="p-tag">Read-only</span></td></tr>`;
           }
           const allTenants = (tenants.tenants || []).map(t => ({
             ...t,
             enabled: enabledTenants.some(et => et.id === t.id)
           }));
           const toggleBtns = allTenants.map(t => 
             `<button class="p-btn sm ${t.enabled ? 'primary' : ''}" data-toggle-entity="${e.key}" data-tenant="${t.id}">${t.enabled ? '✕' : '+'}</button>`
           ).join(" ");
           return `<tr><td><b>${esc(e.key)}</b></td><td>${esc(e.label)}</td><td>${esc(e.icon)}</td><td>${enabledTenants.length > 0 ? enabledTenants.map(t => `<span class="badge">${esc(t.slug)}</span>`).join(" ") : '<span class="p-tag">None</span>'}</td><td>${toggleBtns} <button class="p-btn sm" data-edit="${e.key}">Edit</button></td></tr>`;
         }).join("")}</tbody>
      </table>
    </div>
    <div class="p-modal" id="defModal" style="display:none">
      <div class="p-modal-box">
        <h3 id="defTitle">Define Entity</h3>
        <div class="p-form">
          <div class="row">
            <label><span>Key</span><input id="defKey" placeholder="service_contract"></label>
            <label><span>Label</span><input id="defLabel" placeholder="Service Contracts"></label>
          </div>
          <label><span>Icon</span><input id="defIcon" placeholder="🧾"></label>
          <label><span>What are you defining?</span><select id="defExtends"><option value="">A new type of record</option>
            ${(V.types || []).map(t => `<option value="${esc(t.key)}">Extra fields for: ${esc(t.label)}</option>`).join("")}</select></label>
          <p class="p-tag">Who may do what. A role named here is granted it directly; “All store staff” still follows each role's sections in the store's Team screen. For extra fields, this is who may use the added fields.</p>
          <div class="p-scroll-x"><table class="p-table" id="defAccess"><thead><tr><th>Role</th>${(V.actions || []).map(a => `<th>${esc(a)}</th>`).join("")}</tr></thead>
            <tbody>${(V.roles || []).map(r => `<tr><td>${esc(r.label)}</td>${(V.actions || []).map(a => `<td><input type="checkbox" data-acc="${esc(r.key)}|${esc(a)}"></td>`).join("")}</tr>`).join("")}</tbody></table></div>
          <h4 style="margin:14px 0 6px">Fields</h4>
          <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Required</th><th>In list</th><th>Choices (comma-separated)</th><th>Who can see</th><th>Who can change</th><th></th></tr></thead>
            <tbody id="defFieldRows"></tbody></table></div>
          <button class="p-btn sm" id="defAddField" type="button">+ Add field</button>
          <div style="display:flex;gap:10px;margin-top:8px">
            <button class="p-btn primary" id="saveDef">Save</button>
            <button class="p-btn" id="cancelDef">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}
async function vGeo() {
  const [cs, tm, pv, cy, fx, rules] = await Promise.all([api("/meta/entity/country"), api("/meta/entity/tax_mode"), api("/meta/entity/provider_availability"), api("/meta/entity/currency"), api("/platform/fx"), api("/meta/entity/tax_rule")]);
  const sell = await api("/platform/currency").catch(() => ({ defaults: {} }));
  const taxp = await api("/platform/tax").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; });
  P.fx = fx;
  const cnt = {}; pv.rows.forEach(r => cnt[r.provider_id] = (cnt[r.provider_id] || 0) + 1);
  /* tax is owned by the tax engine, so a country's rate is looked up from the engine's own
     registry (taxRules) — never read off the country row, which would show a stale second copy
     that drifts the moment an operator edits the rule */
  const ruleOf = {};
  for (const r of ((rules && rules.rows) || [])) ruleOf[r.country] = r;
  const taxCell = code => { const r = ruleOf[code]; if (!r) return '<span class="p-tag">no rule</span>'; return `<span class="badge published">${esc(r.mode)}</span>`; };
  const rateCell = code => { const r = ruleOf[code]; const v = r && Number(r.standard); return (v != null && v > 0) ? (v * 100).toFixed(2) + "%" : '<span class="p-tag">store rate</span>'; };
  return `
  <div class="p-panel"><h2>Countries &amp; currencies (entity: country)</h2>
    <p class="p-tag">Storefronts derive currency, symbol, locale and decimals from these rows. Tax is owned by the tax engine (taxRules), not the country — add a country and it instantly appears in every store's settings and provider availability.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Code</th><th>Name</th><th>Currency</th><th>Symbol</th><th>Locale</th><th class="num">Decimals</th><th>Tax mode <em class="p-tag">(from taxRules)</em></th><th class="num">Rate</th><th class="num">Providers</th></tr></thead>
    <tbody>${cs.rows.map(c => `<tr><td><b>${esc(c.code)}</b></td><td>${esc(c.name)}</td><td>${esc(c.currency)}</td><td class="t-emoji" style="font-size:16px">${esc(c.symbol)}</td><td class="p-tag">${esc(c.locale)}</td><td class="num">${c.decimals}</td><td>${taxCell(c.code)}</td><td class="num">${rateCell(c.code)}</td><td class="num">${new Set(pv.rows.filter(x => x.country_code === c.code).map(x => x.provider_id)).size}</td></tr>`).join("")}</tbody></table></div>
    <button class="p-btn primary sm" id="addCountry">+ Add country</button></div>
  <div class="p-panel"><h2>Currencies &amp; FX (entity: currency)</h2>
    <p class="p-tag">Jurisdiction sets the default; stores may override to any currency here — storefront prices, cart and checkout totals convert at these rates and snapshot them per order.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Code</th><th>Name</th><th>Symbol</th><th class="num">Decimals</th><th class="num">1 unit = USD</th><th>Countries</th><th></th></tr></thead>
    <tbody>${cy.rows.map(x => `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name)}</td><td class="t-emoji" style="font-size:15px">${esc(x.symbol)}</td><td class="num">${x.decimals}</td><td class="num">${x.usd}</td>
      <td class="p-tag">${cs.rows.filter(c => c.currency === x.code).map(c => c.code).join(" ") || "—"}</td>
      <td style="white-space:nowrap"><button class="p-btn sm" data-cedit="${esc(x.code)}">Edit</button> <button class="p-btn sm danger" data-cdel="${esc(x.code)}">✕</button></td></tr>`).join("")}</tbody></table></div>
    <button class="p-btn primary sm" id="addCur">+ Add currency</button></div>
  <div class="p-panel"><h2>What stores sell in — the platform's defaults</h2>
    <p class="p-tag">Every store inherits these unless it sets its own. A value can start and end at a time you choose.</p>
    <div class="row3" style="display:grid;grid-template-columns:1fr 2fr 1fr 1fr auto;gap:12px;align-items:end">
      <label><span>Sell in each served place's own currency</span><select id="psLocal"><option value="true" ${sell.defaults.local !== false ? "selected" : ""}>Yes</option><option value="false" ${sell.defaults.local === false ? "selected" : ""}>No</option></select></label>
      <label><span>Extra currencies shoppers may choose</span><select id="psExtra" multiple size="3">${cy.rows.map(x => `<option value="${esc(x.code)}" ${(sell.defaults.extra || []).includes(x.code) ? "selected" : ""}>${esc(x.code)}</option>`).join("")}</select></label>
      <label><span>From (blank: now)</span><input id="psFrom" type="datetime-local"></label>
      <label><span>Until (blank: no end)</span><input id="psTo" type="datetime-local"></label>
      <button class="p-btn sm primary" id="psSave">Save defaults</button></div></div>
  ${taxp ? `<div class="p-panel"><h2>Where tax applies, and rate changes</h2>
    <p class="p-tag">Every store follows this unless it sets its own. A rate change takes effect on its date by itself; until then it can be withdrawn.</p>
    <div class="row3" style="display:grid;grid-template-columns:2fr auto;gap:12px;align-items:end">
      <label><span>Where tax applies — the platform's default</span><select id="txBasis">${taxp.choices.map(c => `<option value="${esc(c.key)}" ${taxp.basis === c.key ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
      <button class="p-btn sm primary" id="txBasisSave">Save default</button></div>
    <div class="row3" style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr 2fr auto;gap:12px;align-items:end;margin-top:12px">
      <label><span>Country</span><select id="txCountry">${cs.rows.map(x => `<option value="${esc(x.code)}">${esc(x.code)} · ${esc(x.name)}</option>`).join("")}</select></label>
      <label><span>Rate</span><select id="txField"><option>standard</option><option>reduced</option><option>digital</option><option>zero</option></select></label>
      <label><span>New rate (0.18 = 18%)</span><input id="txValue" type="number" step="any" min="0" max="1"></label>
      <label><span>From</span><input id="txFrom" type="datetime-local"></label>
      <label><span>Note</span><input id="txNote" maxlength="200" placeholder="e.g. budget change"></label>
      <button class="p-btn sm primary" id="txSchedule">Schedule</button></div>
    <table class="p-table" style="margin-top:12px"><thead><tr><th>Country</th><th>Rate</th><th class="num">New rate</th><th>From</th><th>Note</th><th></th></tr></thead><tbody>${(taxp.changes || []).map(c => `<tr><td>${esc(c.country)}</td><td>${esc(c.field)}</td><td class="num">${c.value == null ? "—" : esc((c.value * 100).toFixed(2)) + "%"}</td><td>${esc(c.effective_from)}</td><td class="p-tag">${esc(c.note || "")}</td><td>${c.effective_from > new Date().toISOString().slice(0, 19).replace("T", " ") ? `<button class="p-btn sm danger" data-txw="${c.id}">Withdraw</button>` : '<span class="p-tag">in force</span>'}</td></tr>`).join("") || '<tr><td colspan="6" class="p-empty">No rate changes scheduled</td></tr>'}</tbody></table></div>` : ""}
  <div class="p-panel"><h2>Conversions &amp; FX feed</h2>
    <div class="row3" style="display:grid;grid-template-columns:1fr 2fr auto;gap:12px;align-items:end">
      <label><span>Rate source</span><select id="fxProv">${(fx.sources || []).map(x => `<option value="${esc(x.key)}" ${fx.provider.provider === x.key ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label><span>Feed URL — JSON of {"CODE": usdValue}</span><input id="fxUrl" value="${esc(fx.provider.url||"")}" placeholder="https://your-fx-provider.example/rates.json"></label>
      <span><button class="p-btn sm" id="fxProvSave">Save</button> <button class="p-btn sm primary" id="fxSync">⟳ Sync now</button></span></div>
    <p class="p-tag">Last sync: ${fx.lastSync ? esc(fx.lastSync.at)+" — applied "+fx.lastSync.applied.length+(fx.lastSync.skipped.length?" skipped "+fx.lastSync.skipped.join(","):"") : "never"} · USD is always the 1.0 anchor.</p>
    <details style="margin:10px 0"><summary class="p-tag" style="cursor:pointer">Bulk update rates (manual)</summary>
      <textarea id="fxBulk" rows="4" style="width:100%;background:var(--p-bg);border:1px solid var(--p-line);border-radius:10px;color:var(--p-text);padding:10px;font-family:monospace">${esc(JSON.stringify(Object.fromEntries(cy.rows.filter(x => Number(x.usd) !== 1).slice(0, 3).map(x => [x.code, Number(x.usd)]))))}</textarea>
      <button class="p-btn sm primary" id="fxBulkGo">Apply rates</button></details>
    <div class="row3" style="display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:10px;align-items:end;margin-bottom:10px">
      <label><span>Convert amount</span><input id="cxAmount" type="number" step="any" value="100"></label>
      <label><span>From</span><select id="cxFrom">${cy.rows.map(x => `<option>${x.code}</option>`).join("")}</select></label>
      <label><span>To</span><select id="cxTo">${cy.rows.map(x => `<option value="${x.code}" ${x.code === (cy.rows[1] || cy.rows[0] || {}).code ? "selected" : ""}>${x.code}</option>`).join("")}</select></label>
      <button class="p-btn sm" id="cxGo">Convert →</button><div class="p-tag" id="cxOut"></div></div>
    <table class="p-table"><thead><tr><th>When</th><th>Currency</th><th class="num">USD value</th><th>Source</th><th>Detail</th></tr></thead>
    <tbody>${fx.history.slice(0, 25).map(h => `<tr><td class="p-tag">${esc(h.created_at)}</td><td><b>${esc(h.currency)}</b></td><td class="num">${h.usd}</td><td><span class="badge ${h.source==="feed"?"published":"draft"}">${esc(h.source)}</span></td><td class="p-tag">${esc((h.note||"").slice(0,48))}</td></tr>`).join("") || '<tr><td colspan="5" class="p-empty">No rate changes recorded yet — edit a rate or sync a feed</td></tr>'}</tbody></table></div>
  <div class="p-panel"><h2>Tax modes (entity: tax_mode)</h2>
    <table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Description</th><th></th></tr></thead>
    <tbody>${tm.rows.map(t => `<tr><td><b>${esc(t.key)}</b></td><td>${esc(t.label)}</td><td class="p-tag">${esc(t.description || "")}</td><td><span class="p-tag">${tm.rows.filter(x => x.tax_mode === t.key).length ? "" : ""}</span></td></tr>`).join("")}</tbody></table>
    <button class="p-btn primary sm" id="addTax">+ Add tax mode</button></div>`;
}
async function wireGeoFx() {
  const d = document;
  const g = id => d.getElementById(id);
  if (!g("fxSync")) return;
  g("fxProvSave").onclick = async () => { try { await api("/platform/fx/provider", "PUT", { provider: g("fxProv").value, url: g("fxUrl").value }); toast("FX provider saved"); render(); } catch (e) { toast(e.message); } };
  const iso = v => v ? new Date(v).toISOString() : undefined;
  if (g("txBasisSave")) {
    g("txBasisSave").onclick = async () => { try { await api("/platform/tax/basis", "PUT", { basis: g("txBasis").value }); toast("Default saved"); } catch (e) { toast(e.message); } };
    g("txSchedule").onclick = async () => { try { await api("/platform/tax/changes", "POST", { country: g("txCountry").value, field: g("txField").value, value: g("txValue").value === "" ? null : Number(g("txValue").value), effective_from: g("txFrom").value ? g("txFrom").value.replace("T", " ") : undefined, note: g("txNote").value }); toast("Rate change scheduled"); render(); } catch (e) { toast(e.message); } };
    d.querySelectorAll("[data-txw]").forEach(b => b.onclick = async () => { try { await api("/platform/tax/changes/" + b.dataset.txw, "DELETE"); toast("Withdrawn"); render(); } catch (e) { toast(e.message); } });
  }
  g("psSave").onclick = async () => { try { await api("/platform/currency", "PUT", { localCurrency: g("psLocal").value === "true", currencies: [...g("psExtra").selectedOptions].map(o => o.value), from: iso(g("psFrom").value), to: iso(g("psTo").value) }); toast("Defaults saved"); render(); } catch (e) { toast(e.message); } };
  g("fxSync").onclick = async () => { try { const r = await api("/platform/fx/sync", "POST", {}); toast("Synced " + r.applied.length + " rates" + (r.skipped.length ? " (skipped " + r.skipped.join(",") + ")" : "")); render(); } catch (e) { toast(e.message); } };
  const bg = g("fxBulkGo"); if (bg) bg.onclick = async () => { try { const rates = JSON.parse(g("fxBulk").value); const r = await api("/platform/fx/rates", "POST", { rates, note: "platform bulk" }); toast("Applied " + r.applied.length + (r.skipped.length ? ", skipped " + r.skipped.join(",") : "")); render(); } catch (e) { toast(e.message); } };
  g("cxGo").onclick = async () => { try { const r = await api("/fx?amount=" + encodeURIComponent(g("cxAmount").value || 1) + "&from=" + g("cxFrom").value + "&to=" + g("cxTo").value); g("cxOut").textContent = `= ${r.result.toLocaleString()} ${r.to} (rate ${r.rate})`; } catch (e) { g("cxOut").textContent = e.message; } };
}
/* ============ GLOBAL PRODUCTS: platform-level master catalog tenants subscribe to ============ */
let gpFilter = "", gpUniverse = "", gpUniverses = [], gpKinds = [], gpTaxClasses = [], gpCategories = [], gpProfileFields = [], gpLifecycles = [];
/* universe → product type, from the registry's own map (universeProductTypes) — the form
   shows the type as a consequence of the universe instead of a checkbox that can
   contradict it. Filled once from the list response. */
let gpTypeMap = null;
function universeTypeMap() {
  if (gpTypeMap) return gpTypeMap;
  const rows = (window.__universeProductTypes || []);
  gpTypeMap = Object.fromEntries(rows.map(r => [r.key, r.type]));
  return gpTypeMap;
}
async function vGproducts() {
  const q = new URLSearchParams();
  if (gpFilter) q.set("category", gpFilter);
  if (gpUniverse) q.set("universe", gpUniverse);
  const { products, universes, kinds, taxClasses, categories, universeProductTypes, profileFields, lifecycles } = await api("/platform/global-products" + (q.toString() ? "?" + q.toString() : ""));
  gpUniverses = universes || [];
  gpKinds = kinds || [];
  gpTaxClasses = taxClasses || [];
  gpCategories = categories || [];
  gpProfileFields = profileFields || [];
  gpLifecycles = lifecycles || [];
  gpTypeMap = null; window.__universeProductTypes = universeProductTypes || [];
  const cats = [...new Set(products.map(p => p.category).filter(Boolean))];
  const uOf = p => (gpUniverses.find(u => u.key === p.universe) || {});
  return `
  <div class="p-panel"><div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap">
    <h2 style="margin:0">Global Products (${products.length})</h2>
    <select id="gpCat" style="padding:6px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)">
      <option value="">All categories</option>${cats.map(c => `<option value="${esc(c)}" ${c === gpFilter ? "selected" : ""}>${esc(c)}</option>`).join("")}
    </select>
    <select id="gpUniv" style="padding:6px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)" title="The product universes the constitution declares (UPIP §1 VISION)">
      <option value="">All universes</option>${gpUniverses.map(u => `<option value="${esc(u.key)}" ${u.key === gpUniverse ? "selected" : ""}>${esc(u.icon || "🧩")} ${esc(u.name)}</option>`).join("")}
    </select>
    <span style="flex:1"></span>
    <button class="p-btn primary sm" id="gpNew">+ New global product</button></div>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">Every product and service in the platform master, described once: its taxonomy, its product universe, its codes and the profile stores receive. Stores may import one into their own catalogue only when you permit it — <b>Store access</b> below is that gate (the "if the Global Platform permits" clause, as data).</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>SKU</th><th>Name</th><th>Category</th><th>Universe</th><th class="num">Price</th><th>Tax class</th><th>Type</th><th>Status</th><th>Store access</th><th></th></tr></thead>
    <tbody>${products.map(p => `<tr><td><b>${esc(p.sku)}</b></td><td>${esc(p.name)}</td><td class="p-tag">${esc(p.category || "—")}</td>
      <td><span title="${esc(p.universe || "physical_products")}">${esc(uOf(p).icon || "🧩")} ${esc(uOf(p).name || p.universe)}</span></td>
      <td class="num">${money(p.price)}</td><td>${esc(p.tax_class)}</td><td>${esc(universeTypeMap()[p.universe] || (p.is_service ? "service" : "physical"))}</td>
      <td><span class="badge ${esc(p.status)}">${esc(p.status)}</span></td>
      <td><button class="p-btn sm" data-gpacc="${p.id}" title="Grant or revoke which stores may list this product">${(p.permissions || []).length} store${(p.permissions || []).length === 1 ? "" : "s"}</button></td>
      <td style="white-space:nowrap"><button class="p-btn sm" data-gpedit="${p.id}">Edit</button>
        <button class="p-btn sm danger" data-gpdel="${p.id}">✕</button></td></tr>`).join("") || '<tr><td colspan="10" class="p-empty">No global products yet</td></tr>'}</tbody></table></div></div>`;
}
function wireGproducts() {
  const cat = document.getElementById("gpCat");
  if (cat) cat.onchange = () => { gpFilter = cat.value; render(); };
  const univ = document.getElementById("gpUniv");
  if (univ) univ.onchange = () => { gpUniverse = univ.value; render(); };
  document.getElementById("gpNew").onclick = () => gpModal(null);
  $$("[data-gpedit]").forEach(b => b.onclick = () => {
    api("/platform/global-products").then(({ products, universes, kinds, taxClasses, categories, universeProductTypes, profileFields, lifecycles }) => {
      gpUniverses = universes || [];
      gpKinds = kinds || [];
      gpTaxClasses = taxClasses || [];
      gpCategories = categories || [];
      gpProfileFields = profileFields || [];
      gpLifecycles = lifecycles || [];
      gpTypeMap = null; window.__universeProductTypes = universeProductTypes || [];
      const p = products.find(x => String(x.id) === b.dataset.gpedit);
      if (p) gpModal(p);
    }).catch(e => toast(e.message));
  });
  $$("[data-gpdel]").forEach(b => b.onclick = async () => {
    if (!confirm("Delete this global product?")) return;
    try { await api("/platform/global-products/" + b.dataset.gpdel, "DELETE", {}); toast("Deleted"); render(); }
    catch (e) { toast(e.message); }
  });
  $$("[data-gpacc]").forEach(b => b.onclick = async () => {
    try { gpAccessModal(b.dataset.gpacc); } catch (e) { toast(e.message); }
  });
}
/* the platform side of "if the Global Platform permits": grant or revoke a store's
   access to a global product. Pure data — a permission on the platform master at one of the
   master's access levels — and the store console reads the consequence on its next render. */
async function gpAccessModal(productId) {
  const [{ products, accessLevels }, { tenants }] = await Promise.all([
    api("/platform/global-products"), api("/platform/tenants")]);
  const levels = accessLevels || [];
  const none = (levels.find(l => !l.actions.length) || {}).key;
  const p = products.find(x => String(x.id) === String(productId));
  if (!p) return toast("Product not found");
  const perms = (p.permissions || []);
  const m = modal(`
    <h3 style="margin:0 0 6px">Store access — ${esc(p.name)}</h3>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">A store admin can import this product into their catalogue only when granted <b>list</b> or <b>sell</b> below. Read-only lets them see it; revoking removes the grant (already-listed copies stay, as the merchant's own data).</p>
    <div class="p-scroll-x" style="max-height:46vh;overflow:auto"><table class="p-table"><thead><tr><th>Store</th><th>Permission</th><th></th></tr></thead>
    <tbody>${(tenants || []).map(t => {
      const row = perms.find(x => Number(x.tenant_id) === Number(t.id));
      return `<tr><td><b>${esc(t.name)}</b> <span style="color:var(--p-muted);font-size:12px">${esc(t.slug)}</span></td>
        <td><select data-accsel="${t.id}" style="padding:4px 8px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg)">
          ${levels.map(l => `<option value="${esc(l.key)}" ${row ? (row.permissions === l.key ? "selected" : "") : (l.key === none ? "selected" : "")}>${esc(l.name)}</option>`).join("")}
        </select></td>
        <td>${row ? '<span class="badge active">granted</span>' : '<span class="badge">—</span>'}</td></tr>`;
    }).join("") || '<tr><td colspan="3" class="p-empty">No stores provisioned</td></tr>'}</tbody></table></div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px">
      <button class="p-btn" id="gpaCancel">Close</button></div>`);
  m.querySelector("#gpaCancel").onclick = () => { m.innerHTML = ""; };
  m.querySelectorAll("[data-accsel]").forEach(sel => sel.onchange = async () => {
    const tenantId = sel.dataset.accsel, level = sel.value;
    try {
      if (level === none) await api("/platform/store-product-config/" + tenantId + "/" + encodeURIComponent(productId), "DELETE", {});
      else await api("/platform/store-product-config", "POST", { tenant_id: Number(tenantId), global_product_id: String(productId), permissions: level, enabled: 1 });
      toast(level === none ? "Access revoked" : "Granted " + level);
      m.innerHTML = ""; render();
    } catch (e) { toast(e.message); }
  });
}
/* the product form adapts to the universe the operator picks: the corpus declares the
   configuration fields for each universe (lib/api.js::apiUniverseFields reads them
   structurally), so "Insurance" shows insurance's fields and "Streaming" shows
   streaming's — no per-industry form code anywhere. `draft` carries values across a
   universe switch so nothing an operator typed is lost. */
/* harvest the visible profile fields; a JSON block that won't parse rides along raw —
   the save handler re-parses and reports the error to the operator */
function collectProfile(m) {
  const out = {};
  m.querySelectorAll("[data-pf]").forEach(el => {
    const k = el.dataset.pf;
    if (el.dataset.pfjson) { try { out[k] = JSON.parse(el.value); } catch (e) { console.error("[tolerated failure] js/platform.js", e); out[k] = el.value; } }
    else out[k] = el.value;
  });
  return out;
}
async function gpModal(p, draft = {}) {
  const isEdit = !!p;
  const universe = draft.universe || (p ? p.universe : "physical_products");
  const attrs = Object.assign({}, p ? (p.attributes || {}) : {}, draft.attrs || {});
  const media = (p ? (p.media || []) : []).concat(draft.media || []);
  /* the platform authors the WHOLE product: `profile` carries every authorable field of
     the store product (declared once, in the products entity, and shipped by the API as
     profileFields — so this form can never offer a field the validator would refuse) */
  const prof = Object.assign({}, p ? (p.profile || {}) : {}, draft.profile || {});
  const pfScalar = (gpProfileFields || []).filter(f => f.type !== "json");
  const pfJson = (gpProfileFields || []).filter(f => f.type === "json");
  const pfVal = f => { const v = prof[f.key]; return v == null ? "" : (typeof v === "string" ? v : JSON.stringify(v, null, 1)); };
  const pfScalarHtml = pfScalar.map(f => {
    const isNum = f.type === "number" || f.type === "money";
    return `<label><span>${esc(f.label)}</span><input data-pf="${esc(f.key)}" ${isNum ? 'type="number" step="any"' : 'type="text"'} value="${esc(f.type === "number" || f.type === "money" ? (pfVal(f) === "" ? "" : pfVal(f)) : pfVal(f))}"></label>`;
  }).join("");
  const pfJsonHtml = pfJson.map(f => `<label><span>${esc(f.label)}</span><textarea data-pf="${esc(f.key)}" data-pfjson="1" rows="3" placeholder="{} or []">${esc(pfVal(f))}</textarea>${f.hint ? `<small class="medit-hint">${esc(f.hint)}</small>` : ""}</label>`).join("");
  let fields = [];
  try { fields = (await api("/platform/universe-fields/" + encodeURIComponent(universe))).fields || []; }
  catch (e) { /* unknown universe → no declared configuration, the editor still works */ console.error("[tolerated failure] js/platform.js", e); }
  const uName = (gpUniverses.find(u => u.key === universe) || {}).name || universe;
  const declaredKeys = new Set(fields.map(f => f.key));
  const customAttrs = Object.fromEntries(Object.entries(attrs).filter(([k]) => !declaredKeys.has(k)));
  const typeMap = universeTypeMap();
  const catVal = draft.category != null ? draft.category : (p ? p.category : "");
  const taxVal = draft.tax_class != null ? draft.tax_class : (p ? p.tax_class : "standard");
  const typeName = typeMap[universe] || "service";
  const m = modal(`
    <h3 style="margin:0 0 14px">${isEdit ? "Edit" : "New"} global product</h3>
    <div class="p-form" style="display:grid;gap:10px">
      <label><span>SKU *</span><input id="gpSku" value="${esc(draft.sku != null ? draft.sku : (p ? p.sku : ""))}" placeholder="e.g. GPU-001"></label>
      <label><span>Name *</span><input id="gpName" value="${esc(draft.name != null ? draft.name : (p ? p.name : ""))}"></label>
      <label><span>Description</span><textarea id="gpDesc" rows="2">${esc(draft.description != null ? draft.description : (p ? p.description : ""))}</textarea></label>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
        <label><span>Category</span><select id="gpCatSel">${gpCategories.map(c => `<option value="${esc(c.key)}" ${catVal === c.key ? "selected" : ""}>${c.icon ? esc(c.icon) + " " : ""}${esc(c.name)}</option>`).join("")}</select></label>
        <label><span>Price</span><input id="gpPrice" type="number" step="0.01" min="0" value="${draft.price != null ? draft.price : (p ? p.price : 0)}"></label>
        <label><span>Tax class</span><select id="gpTax">${gpTaxClasses.map(t => `<option value="${esc(t.key)}" ${taxVal === t.key ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>
      </div>
      <label><span>Product universe</span><select id="gpUnivSel">${gpUniverses.map(u => `<option value="${esc(u.key)}" ${universe === u.key ? "selected" : ""}>${esc(u.icon || "🧩")} ${esc(u.name)}</option>`).join("")}</select>
        <small class="medit-hint">Sets the product's type and the configuration section below — the universe is the authority on both.</small></label>
      <div class="gp-derived"><span>Product type</span><b id="gpTypeBadge">${esc(typeName)}</b><small>· derived from the universe, never hand-set</small></div>
      <label><span>Status</span><select id="gpStatus">${gpLifecycles.map((s, i) => `<option value="${esc(s.key)}" ${(draft.status != null ? draft.status : (p ? p.status : (gpLifecycles[0] || {}).key)) === s.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <div class="gp-sec"><h4>Configuration <small>· declared by the ${esc(uName)} universe</small></h4>
        ${fields.length ? fields.map(f => `<label><span>${esc(f.label)}${f.required ? " *" : ""}</span>
          ${f.type === "select" ? `<select data-uf="${esc(f.key)}">${(f.options || []).map(o => `<option ${String(attrs[f.key] || "") === String(o) ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
            : `<input data-uf="${esc(f.key)}" value="${esc(attrs[f.key] != null ? attrs[f.key] : "")}" ${f.required ? "required" : ""}>`}</label>`).join("")
          : '<p class="medit-hint">This universe declares no extra fields — the corpus keeps it open. Use custom attributes below.</p>'}</div>
      <div class="gp-sec"><h4>Store catalogue details <small>· what every importing store receives</small></h4>
        <p class="medit-hint">The platform defines the product completely — these are the store product's own fields, written onto the store row at import. The store keeps only its operations: stock, ratings, lifecycle and its sales copy.</p>
        <div class="row3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${pfScalarHtml}</div>
        ${pfJson.length ? `<details class="gp-deep"><summary>Deep configuration · ${pfJson.length} profile${pfJson.length === 1 ? "" : "s"}</summary><div class="gp-deep-grid">${pfJsonHtml}</div></details>` : ""}</div>
      <div class="gp-sec"><h4>Media <small>· images, videos, documents</small></h4><div id="gpMedia"></div></div>
      <div class="gp-sec"><h4>Custom attributes <small>· anything else shoppers should know</small></h4><div id="gpAttrs"></div></div>
      <div class="p-err hidden" id="gpErr" style="color:var(--p-red);font-size:13px"></div>
      <div style="display:flex;gap:10px;justify-content:flex-end">
        <button class="p-btn" id="gpCancel">Cancel</button>
        <button class="p-btn primary" id="gpSave">${isEdit ? "Save changes" : "Create product"}</button></div>
    </div>`);
  const getMedia = mediaEditor(m.querySelector("#gpMedia"), media, gpKinds);
  const getAttrs = kvEditor(m.querySelector("#gpAttrs"), customAttrs);
  m.querySelector("#gpUnivSel").onchange = e => {
    /* swap the configuration section to the new universe, preserving everything typed */
    const d = { sku: m.querySelector("#gpSku").value, name: m.querySelector("#gpName").value, description: m.querySelector("#gpDesc").value,
      category: m.querySelector("#gpCatSel").value, price: m.querySelector("#gpPrice").value, tax_class: m.querySelector("#gpTax").value,
      status: m.querySelector("#gpStatus").value, universe: e.target.value,
      attrs: Object.assign(getAttrs(), Object.fromEntries(Array.from(m.querySelectorAll("[data-uf]")).map(el => [el.dataset.uf, el.value]))),
      media: getMedia(), profile: collectProfile(m) };
    m.innerHTML = ""; gpModal(p, d);
  };
  m.querySelector("#gpCancel").onclick = () => { m.innerHTML = ""; };
  m.querySelector("#gpSave").onclick = async () => {
    const err = m.querySelector("#gpErr");
    const val = id => m.querySelector(id).value;
    if (!val("#gpSku").trim() || !val("#gpName").trim()) { err.textContent = "SKU and name are required"; err.classList.remove("hidden"); return; }
    const declared = {};
    m.querySelectorAll("[data-uf]").forEach(el => { declared[el.dataset.uf] = el.value; });
    /* the profile is the store product's full definition — invalid JSON is caught here so
      the operator fixes the field instead of the server rejecting the whole save */
    const profOut = {};
    let profErr = "";
    m.querySelectorAll("[data-pf]").forEach(el => {
      const k = el.dataset.pf, raw = String(el.value || "");
      if (el.dataset.pfjson) { if (!raw.trim()) return; try { profOut[k] = JSON.parse(raw); } catch (e) { console.error("[tolerated failure] js/platform.js", e); profErr = k + " is not valid JSON"; } }
      else if (raw !== "") profOut[k] = raw;
    });
    if (profErr) { err.textContent = profErr; err.classList.remove("hidden"); return; }
    /* is_service is deliberately NOT in the body — the API derives it from the universe,
       so the record can never contradict its own archetype */
    const body = { sku: val("#gpSku").trim(), name: val("#gpName").trim(), description: val("#gpDesc"), category: val("#gpCatSel"),
      universe: val("#gpUnivSel"), price: Number(val("#gpPrice")) || 0, tax_class: val("#gpTax"),
      attributes: Object.assign(getAttrs(), declared), media: getMedia(), profile: profOut, status: val("#gpStatus") };
    try {
      if (isEdit) await api("/platform/global-products/" + p.id, "PUT", body);
      else await api("/platform/global-products", "POST", body);
      toast(isEdit ? "Product updated" : "Product created"); m.innerHTML = ""; render();
    } catch (e) { err.textContent = e.message; err.classList.remove("hidden"); }
  };
}
/* ============ THE PLATFORM MASTER: review what platforms propose, grant what they may do ============
   Every contribution a platform makes is reviewed here: approved with a placement (applied to the
   master, added as new, attached as an addendum for the platforms named) or rejected with a reason.
   The placements, actions, objects and review modes are the master's vocabularies, read from the API. */
const titleOf = t => (t && t.title && (t.title.en || Object.values(t.title)[0])) || (t && t.name) || "";
let mrHolder = "";
async function vMasterReview() {
  const [{ contributions, placements }, all] = await Promise.all([api("/platform/master/contributions?awaiting=1"), api("/platform/master/contributions")]);
  const pending = contributions || [];
  const row = c => `<tr><td><b>${esc(c.holder)}</b><div style="color:var(--p-muted);font-size:12px">${esc(c.by || "")}</div></td><td>${esc(c.action)}</td>
    <td><code>${esc(c.target || "—")}</code></td><td><code style="white-space:pre-wrap">${esc(JSON.stringify(c.patch || c.proposal || {}, null, 1).slice(0, 300))}</code></td><td>${esc(c.review || "")}</td>
    <td style="white-space:nowrap"><select data-mr-place="${esc(c.uid)}">${(placements || []).filter(p => (p.for || []).includes(c.action)).map(p => `<option value="${esc(p.name)}">${esc(titleOf(p))}</option>`).join("")}</select>
      <button class="p-btn sm primary" data-mr-approve="${esc(c.uid)}">Approve</button>
      <input data-mr-reason="${esc(c.uid)}" placeholder="reason to reject" style="width:160px"> <button class="p-btn sm danger" data-mr-reject="${esc(c.uid)}">Reject</button></td></tr>`;
  const done = (all.contributions || []).filter(c => !c.awaiting).slice(0, 50);
  return `<div class="p-panel"><h2 style="margin:0 0 6px">Master Review (${pending.length})</h2>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">What platforms propose to the master. Nothing a platform proposes changes the master until it is approved here, and only where you place it.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Platform</th><th>Proposal</th><th>On</th><th>Change</th><th>Review</th><th>Decision</th></tr></thead>
    <tbody>${pending.map(row).join("") || '<tr><td colspan="6" class="p-empty">Nothing awaits review</td></tr>'}</tbody></table></div>
    <h3 style="margin:18px 0 8px">Decided</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Platform</th><th>Proposal</th><th>State</th><th>Landed as</th><th>Reason</th></tr></thead>
    <tbody>${done.map(c => `<tr><td>${esc(c.holder)}</td><td>${esc(c.action)}</td><td><span class="badge">${esc(c.state && c.state.label)}</span></td><td>${esc(c.placement || "")}</td><td>${esc(c.reason || "")}</td></tr>`).join("") || '<tr><td colspan="5" class="p-empty">None yet</td></tr>'}</tbody></table></div></div>`;
}
function wireMasterReview() {
  const decide = async (uid, body, msg) => { try { await api("/platform/master/contributions/" + encodeURIComponent(uid) + "/review", "POST", body); toast(msg); render(); } catch (e) { toast(e.message); } };
  $$("[data-mr-approve]").forEach(b => b.onclick = () => decide(b.dataset.mrApprove, { action: "approve", placement: (document.querySelector(`[data-mr-place="${b.dataset.mrApprove}"]`) || {}).value }, "Approved"));
  $$("[data-mr-reject]").forEach(b => b.onclick = () => decide(b.dataset.mrReject, { action: "reject", reason: (document.querySelector(`[data-mr-reason="${b.dataset.mrReject}"]`) || {}).value }, "Rejected"));
}
async function vMasterPermissions() {
  const { tenants } = await api("/platform/tenants");
  if (!mrHolder && (tenants || []).length) mrHolder = "tenant:" + tenants[0].id;
  const d = await api("/platform/master/permissions" + (mrHolder ? "?holder=" + encodeURIComponent(mrHolder) : ""));
  const top = await api("/platform/master/tree?depth=2");
  const scopes = (top.nodes || []).flatMap(dm => [dm, ...(dm.children || [])]);
  const check = (name, list) => list.map(t => `<label style="display:inline-flex;gap:4px;margin-right:10px"><input type="checkbox" data-${name}="${esc(t.name)}" ${t.default ? "checked" : ""}> ${esc(titleOf(t))}</label>`).join("");
  return `<div class="p-panel"><h2 style="margin:0 0 6px">Master Permissions</h2>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">What each platform may see and do with the platform master: the parts it covers (each with everything under it), the actions, the attributes it sees and when its changes are reviewed. Revoking keeps the history of what it allowed.</p>
    <label>Platform <select id="mpHolder">${(tenants || []).map(t => `<option value="tenant:${t.id}" ${mrHolder === "tenant:" + t.id ? "selected" : ""}>${esc(t.name)} (${esc(t.slug)})</option>`).join("")}</select></label>
    <div class="p-scroll-x" style="margin-top:12px"><table class="p-table"><thead><tr><th>Covers</th><th>Objects</th><th>Actions</th><th>Visible</th><th>Review</th><th></th></tr></thead>
    <tbody>${(d.permissions || []).map(p => `<tr><td>${esc((p.scope || []).length ? p.scope.length + " node(s)" : "the whole master")}</td><td>${esc((p.objects || []).join(", "))}</td><td>${esc((p.actions || []).join(", "))}</td><td>${esc((p.visible || []).join(", ") || "all")}</td><td>${esc(p.review || "")}</td>
      <td><button class="p-btn sm danger" data-mp-revoke="${esc(p.uid)}">Revoke</button></td></tr>`).join("") || '<tr><td colspan="6" class="p-empty">No permissions</td></tr>'}</tbody></table></div>
    <h3 style="margin:18px 0 8px">Grant</h3>
    <div style="display:grid;gap:10px">
      <label>Covers <select id="mpScope" multiple size="8">${scopes.map(n => `<option value="${esc(n.key)}">${esc(n.attributes && (n.attributes.icon || ""))} ${esc(titleOf({ title: n.attributes && n.attributes.title }))}</option>`).join("")}</select></label>
      <div>Objects: ${check("mp-obj", d.objects || [])}</div>
      <div>Actions: ${check("mp-act", d.actions || [])}</div>
      <label>Review <select id="mpReview">${(d.reviews || []).map(t => `<option value="${esc(t.name)}" ${t.default ? "selected" : ""}>${esc(titleOf(t))}</option>`).join("")}</select></label>
      <label>Visible attributes (comma separated, empty for all) <input id="mpVisible"></label>
      <div><button class="p-btn primary" id="mpGrant">Grant</button></div></div></div>`;
}
function wireMasterPermissions() {
  const h = document.getElementById("mpHolder");
  if (h) h.onchange = () => { mrHolder = h.value; render(); };
  $$("[data-mp-revoke]").forEach(b => b.onclick = async () => { try { await api("/platform/master/permissions/" + encodeURIComponent(b.dataset.mpRevoke), "DELETE", {}); toast("Revoked"); render(); } catch (e) { toast(e.message); } });
  const g = document.getElementById("mpGrant");
  if (g) g.onclick = async () => {
    const picked = attr => $$(`[data-${attr}]`).filter(x => x.checked).map(x => x.dataset[attr.replace(/-([a-z])/g, (m, c) => c.toUpperCase())]);
    const body = { holder: mrHolder, scope: Array.from(document.getElementById("mpScope").selectedOptions).map(o => o.value),
      objects: picked("mp-obj"), actions: picked("mp-act"), review: document.getElementById("mpReview").value,
      visible: document.getElementById("mpVisible").value.split(",").map(x => x.trim()).filter(Boolean) };
    try { await api("/platform/master/permissions", "POST", body); toast("Granted"); render(); } catch (e) { toast(e.message); }
  };
}
/* ============ PLATFORM SETUP: a platform configured by answering the setup steps ============
   The steps, their options, the discovery classes and the requests all come from the API (the
   master's vocabularies); every answer takes effect from the minute chosen. */
let psTenant = null;
async function vPlatformSetup() {
  const { tenants } = await api("/platform/tenants");
  if (!psTenant && (tenants || []).length) psTenant = tenants[0].id;
  const [{ steps }, st] = await Promise.all([api("/platform/setup/steps"), psTenant ? api("/platform/tenants/" + psTenant + "/blueprint") : Promise.resolve({ answers: {}, discovery: [] })]);
  const a = st.answers || {};
  const field = s => {
    const cur = a[s.answer];
    const has = v => s.many ? (cur || []).map(String).includes(String(v)) : String(cur || "") === String(v);
    const opts = (s.options || []).map(o => typeof o === "string" ? { key: o } : o).map(o => `<option value="${esc(o.key)}" ${has(o.key) ? "selected" : ""}>${esc(o.name || o.key)}</option>`).join("");
    const extra = s.many ? (cur || []).filter(v => !(s.options || []).some(o => String(o.key) === String(v))) : [];
    return `<label style="display:grid;gap:4px"><span><b>${esc(s.title)}</b>${s.required ? " *" : ""}</span>
      ${s.many ? `<select data-ps="${esc(s.answer)}" multiple size="${Math.min(8, Math.max(3, (s.options || []).length))}">${opts}${extra.map(v => `<option value="${esc(v)}" selected>${esc(v)}</option>`).join("")}</select>`
        : `<select data-ps="${esc(s.answer)}"><option value="">—</option>${opts}</select>`}
      ${s.many ? `<input data-ps-more="${esc(s.answer)}" placeholder="others, comma separated">` : ""}</label>`;
  };
  const classes = [...new Set((st.discovery || []).map(d => d.class))];
  return `<div class="p-panel"><h2 style="margin:0 0 6px">Platform Setup</h2>
    <p style="margin:0 0 14px;color:var(--p-muted);font-size:13px">A platform is configured by its answers. Each answer is kept on its own and takes effect from the minute you choose; discovery derives every capability from them, with its reasons.</p>
    <label>Platform <select id="psTenant">${(tenants || []).map(t => `<option value="${t.id}" ${Number(psTenant) === t.id ? "selected" : ""}>${esc(t.name)} (${esc(t.slug)})</option>`).join("")}</select></label>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:14px">${(steps || []).map(field).join("")}</div>
    <div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap">
      <label>Takes effect <input type="datetime-local" id="psAt"></label>
      <button class="p-btn" id="psPreview">Preview discovery</button>
      <button class="p-btn primary" id="psApply">Apply answers</button></div>
    <div id="psFound">${foundTable(st.discovery || [], classes)}</div></div>`;
}
function foundTable(found, classes) {
  const cls = classes.length ? classes : [...new Set(found.map(d => d.class))];
  return cls.map(c => `<h3 style="margin:16px 0 6px">${esc(c)} (${found.filter(d => d.class === c).length})</h3>
    <div class="p-scroll-x"><table class="p-table"><tbody>${found.filter(d => d.class === c).map(d => `<tr><td><b>${esc(d.key)}</b>${d.available ? "" : ' <span class="badge">not built yet</span>'}</td><td style="color:var(--p-muted)">${esc((d.reasons || []).join(" · "))}</td></tr>`).join("")}</tbody></table></div>`).join("");
}
function psAnswers() {
  const out = {};
  $$("[data-ps]").forEach(el => {
    const k = el.dataset.ps;
    if (el.multiple) {
      const more = (document.querySelector(`[data-ps-more="${k}"]`) || {}).value || "";
      out[k] = Array.from(el.selectedOptions).map(o => o.value).concat(more.split(",").map(x => x.trim()).filter(Boolean));
    } else if (el.value) out[k] = el.value;
  });
  return out;
}
function wirePlatformSetup() {
  const t = document.getElementById("psTenant");
  if (t) t.onchange = () => { psTenant = Number(t.value); render(); };
  const pv = document.getElementById("psPreview");
  if (pv) pv.onclick = async () => { try { const r = await api("/platform/setup/discover", "POST", { answers: psAnswers() }); document.getElementById("psFound").innerHTML = foundTable(r.discovery || [], []); } catch (e) { toast(e.message); } };
  const ap = document.getElementById("psApply");
  if (ap) ap.onclick = async () => {
    const at = document.getElementById("psAt").value;
    try {
      const r = await api("/platform/tenants/" + psTenant + "/blueprint", "POST", { answers: psAnswers(), at: at ? new Date(at).toISOString() : undefined });
      toast(r.applied ? "Applied" : "Scheduled from " + new Date(r.from).toLocaleString()); render();
    } catch (e) { toast(e.message); }
  };
}

/* ============ PROVISIONING: platform-wide defaults for new tenant registration ============
   This screen manages the defaults that are applied when a new tenant is registered.
   The policy is stored in config_store as policy.provisioning and read by the
   registration flow (lib/provisioning.js) to pre-fill the registration wizard. */
async function vProvisioning() {
  const res = await api("/platform/policies/provisioning").catch(() => ({ policy: null }));
  const pol = res.policy || {};
  const value = pol.value ? JSON.parse(pol.value) : {};
  const [tmeta, modes, countries, identities, plans, archetypes] = await Promise.all([
    api("/meta").catch(() => ({})),
    api("/platform/setup/steps").catch(() => ({ steps: [] })),
    api("/meta/entity/country").catch(() => ({ rows: [] })),
    api("/platform/identity-templates").catch(() => ({ templates: [] })),
    api("/platform/plans").catch(() => ({ plans: [] })),
    api("/capabilities/presets").catch(() => ({ presets: [] }))
  ]);
  const tCountries = (tmeta.countries || []).filter(c => c.active);
  const deployModes = (tmeta.deployModes || []).map(x => x.key);
  const identityTemplates = (identities.templates || []).map(t => ({ key: t.id, label: t.name }));
  const availablePlans = (plans.plans || []).map(p => ({ key: p.id, label: p.name + " (" + money(p.price_month) + "/" + p.currency + ")" }));
  const availableArchetypes = (archetypes.presets || []).map(a => ({ key: a.key, label: a.label }));
  const defaultCountry = value.defaultCountry || (tCountries[0]?.code || "US");
  const defaultMode = value.defaultMode || deployModes[0] || "standalone";
  const defaultLanguage = value.defaultLanguage || "en";
  const defaultIdentityTemplate = value.defaultIdentityTemplate || "";
  const defaultPlan = value.defaultPlan || "";
  const defaultArchetype = value.defaultArchetype || "";
  const seedUniverses = value.seedUniverses !== false;
  const seedCatalog = value.seedCatalog !== false;
  const requireIdentity = value.requireIdentity !== false;
  const requireJurisdiction = value.requireJurisdiction !== false;
  const requireOwner = value.requireOwner !== false;
  const maxTenants = value.maxTenants || 0;
  const allowedDomains = (value.allowedDomains || []).join(", ");
  const blockedEmails = (value.blockedEmails || []).join(", ");
  const opt = (items, cur) => items.map(i => `<option value="${esc(i.key)}" ${cur === i.key ? "selected" : ""}>${esc(i.label)}</option>`).join("");
  const sel = (id, items, cur) => `<label><span>${id}</span><select id="${id}"><option value="">—</option>${opt(items, cur)}</select></label>`;
  return `<div class="p-panel"><h2>🛡️ Provisioning Defaults</h2>
    <p class="p-tag">Defaults applied by the registration wizard (vPlatformSetup). Every field here is optional — the wizard will use these as pre-filled values but the operator can override each one per registration.</p>
    <div class="p-form" style="max-width:720px">
      <h3>Defaults</h3>
      <div class="row">${sel("defCountry", tCountries.map(c => ({ key: c.code, label: c.name + " (" + c.code + ")" })), defaultCountry)}${sel("defMode", deployModes.map(m => ({ key: m, label: m })), defaultMode)}</div>
      <div class="row">${sel("defLanguage", [{ key: "en", label: "English" }, { key: "es", label: "Spanish" }, { key: "fr", label: "French" }, { key: "de", label: "German" }, { key: "ja", label: "Japanese" }, { key: "zh", label: "Chinese" }], defaultLanguage)}${sel("defIdentityTemplate", identityTemplates, defaultIdentityTemplate)}</div>
      <div class="row">${sel("defPlan", availablePlans, defaultPlan)}${sel("defArchetype", availableArchetypes, defaultArchetype)}</div>
      <div class="row">
        <label><span>Max tenants (0 = unlimited)</span><input type="number" id="defMaxTenants" min="0" value="${maxTenants}"></label>
      </div>
      <h3 style="margin-top:18px">Behaviour</h3>
      <div class="row">
        <label class="chk"><input type="checkbox" id="defSeedUniverses" ${seedUniverses ? "checked" : ""}><span>Seed universe content</span></label>
        <label class="chk"><input type="checkbox" id="defSeedCatalog" ${seedCatalog ? "checked" : ""}><span>Seed demo catalog</span></label>
      </div>
      <div class="row">
        <label class="chk"><input type="checkbox" id="defRequireIdentity" ${requireIdentity ? "checked" : ""}><span>Require identity template</span></label>
        <label class="chk"><input type="checkbox" id="defRequireJurisdiction" ${requireJurisdiction ? "checked" : ""}><span>Require jurisdiction</span></label>
      </div>
      <div class="row">
        <label class="chk"><input type="checkbox" id="defRequireOwner" ${requireOwner ? "checked" : ""}><span>Require owner details</span></label>
      </div>
      <h3 style="margin-top:18px">Access Control</h3>
      <div class="row">
        <label><span>Allowed domains (comma-separated)</span><input type="text" id="defAllowedDomains" value="${esc(allowedDomains)}" placeholder="example.com, corp.example.com"></label>
      </div>
      <div class="row">
        <label><span>Blocked email domains (comma-separated)</span><input type="text" id="defBlockedEmails" value="${esc(blockedEmails)}" placeholder="tempmail.com, mailinator.com"></label>
      </div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="p-btn primary" id="provSave">Save defaults</button>
        <button class="p-btn" id="provReset">Reset to defaults</button>
      </div>
      <div class="p-tag" style="margin-top:8px">Changes take effect immediately for new registrations.</div>
    </div></div>`;
}
async function wireProvisioning() {
  const save = document.getElementById("provSave");
  if (save) save.onclick = async () => {
    const value = {
      defaultCountry: document.getElementById("defCountry").value,
      defaultMode: document.getElementById("defMode").value,
      defaultLanguage: document.getElementById("defLanguage").value,
      defaultIdentityTemplate: document.getElementById("defIdentityTemplate").value || undefined,
      defaultPlan: document.getElementById("defPlan").value || undefined,
      defaultArchetype: document.getElementById("defArchetype").value || undefined,
      seedUniverses: document.getElementById("defSeedUniverses").checked,
      seedCatalog: document.getElementById("defSeedCatalog").checked,
      requireIdentity: document.getElementById("defRequireIdentity").checked,
      requireJurisdiction: document.getElementById("defRequireJurisdiction").checked,
      requireOwner: document.getElementById("defRequireOwner").checked,
      maxTenants: parseInt(document.getElementById("defMaxTenants").value) || 0,
      allowedDomains: document.getElementById("defAllowedDomains").value.split(",").map(s => s.trim()).filter(Boolean),
      blockedEmails: document.getElementById("defBlockedEmails").value.split(",").map(s => s.trim()).filter(Boolean)
    };
    try {
      await api("/platform/policies/provisioning", "PUT", value);
      toast("Provisioning defaults saved");
    } catch (e) { toast(e.message); }
  };
  const reset = document.getElementById("provReset");
  if (reset) reset.onclick = async () => {
    if (!confirm("Reset provisioning defaults to platform seed values?")) return;
    try {
      await api("/platform/policies/provisioning", "DELETE");
      toast("Provisioning defaults reset");
      render();
    } catch (e) { toast(e.message); }
  };
}

/* ============ TENANT PROVISIONING WIZARD: guided registration with provisioning defaults ============
   This wizard walks an operator through registering a new tenant, pre-filling from
   platform provisioning defaults (policy.provisioning) and allowing per-registration overrides. */
async function vTenantWizard() {
  // Fetch provisioning defaults and all registries needed for the wizard
  const [provRes, meta, modes, countries, identities, plans, archetypes, providers] = await Promise.all([
    api("/platform/policies/provisioning").catch(() => ({ policy: null })),
    api("/meta").catch(() => ({})),
    api("/platform/setup/steps").catch(() => ({ steps: [] })),
    api("/meta/entity/country").catch(() => ({ rows: [] })),
    api("/platform/identity-templates").catch(() => ({ templates: [] })),
    api("/platform/plans").catch(() => ({ plans: [] })),
    api("/capabilities/presets").catch(() => ({ presets: [] })),
    api("/providers").catch(() => ({ payment: [], shipping: [], notify: [] }))
  ]);

  const pol = provRes.policy || {};
  const value = pol.value ? JSON.parse(pol.value) : {};

  const tCountries = (meta.countries || []).filter(c => c.active);
  const deployModes = (meta.deployModes || []).map(x => x.key);
  const identityTemplates = (identities.templates || []).map(t => ({ key: t.id, label: t.name }));
  const availablePlans = (plans.plans || []).map(p => ({ key: p.id, label: p.name + " (" + money(p.price_month) + "/" + p.currency + ")" }));
  const availableArchetypes = (archetypes.presets || []).map(a => ({ key: a.key, label: a.label }));

  // Provisioning defaults as fallback
  const defCountry = value.defaultCountry || (tCountries[0]?.code || "US");
  const defMode = value.defaultMode || deployModes[0] || "standalone";
  const defLanguage = value.defaultLanguage || "en";
  const defIdentityTemplate = value.defaultIdentityTemplate || "";
  const defPlan = value.defaultPlan || "";
  const defArchetype = value.defaultArchetype || "";
  const defSeedUniverses = value.seedUniverses !== false;
  const defSeedCatalog = value.seedCatalog !== false;

  // Helper to build select options
  const opt = (items, cur) => items.map(i => `<option value="${esc(i.key)}" ${cur === i.key ? "selected" : ""}>${esc(i.label)}</option>`).join("");
  const sel = (id, items, cur, required = false) => `<label><span>${id}${required ? " *" : ""}</span><select id="${id}"><option value="">—</option>${opt(items, cur)}</select></label>`;
  const selFromRegistry = (id, label, items, cur, required = false, itemKey = "code", itemLabel = "name") => {
    const mapped = items.map(i => ({ key: i[itemKey], label: i[itemLabel] + (i.code ? " (" + i.code + ")" : "") }));
    return `<label><span>${label}${required ? " *" : ""}</span><select id="${id}"><option value="">—</option>${opt(mapped, cur)}</select></label>`;
  };

  // Multi-step wizard state (handled in wire function)
  return `<div class="p-panel"><h2>🧙 Tenant Provisioning Wizard</h2>
    <p class="p-tag">Register a new tenant with guided steps. Values pre-filled from platform provisioning defaults — override any field as needed.</p>

    <div class="wizard-steps" style="display:flex;gap:8px;margin-bottom:16px;padding:8px;background:var(--p-surface);border-radius:8px">
      <span class="wizard-step active" data-step="1">1. Basics</span>
      <span class="wizard-step" data-step="2">2. Deploy Mode</span>
      <span class="wizard-step" data-step="3">3. Gateways & Carriers</span>
      <span class="wizard-step" data-step="4">4. Currency & Catalog</span>
      <span class="wizard-step" data-step="5">5. Identity & Owner</span>
      <span class="wizard-step" data-step="6">6. Review & Create</span>
    </div>

    <form id="wizardForm">
      <!-- Step 1: Basics -->
      <div class="wizard-pane" data-pane="1">
        <h3>Basic Information</h3>
        <div class="p-form" style="max-width:720px">
          <div class="row">
            <label><span>Store Name *</span><input type="text" id="wizName" required placeholder="My Store"></label>
            <label><span>Slug *</span><input type="text" id="wizSlug" required placeholder="my-store" pattern="[a-z0-9-]+"></label>
          </div>
          <div class="row">
            ${selFromRegistry("wizCountry", "Country *", tCountries, defCountry, true, "code", "name")}
            ${sel("wizLanguage", [{ key: "en", label: "English" }, { key: "es", label: "Spanish" }, { key: "fr", label: "French" }, { key: "de", label: "German" }, { key: "ja", label: "Japanese" }, { key: "zh", label: "Chinese" }], defLanguage)}
          </div>
          <div class="row">
            ${sel("wizPlan", availablePlans, defPlan, true)}
          </div>
          <div class="row">
            <label><span>Custom Domain</span><input type="text" id="wizDomain" placeholder="store.example.com (optional)"></label>
            <label><span>Tagline</span><input type="text" id="wizTagline" placeholder="A short description"></label>
          </div>
        </div>
      </div>

      <!-- Step 2: Deploy Mode -->
      <div class="wizard-pane" data-pane="2" style="display:none">
        <h3>Deploy Mode & Archetype</h3>
        <p class="p-tag">The deploy mode determines the store's selling model. An archetype pre-loads capabilities and content.</p>
        <div class="p-form" style="max-width:720px">
          <div class="row">
            ${sel("wizMode", deployModes.map(m => ({ key: m, label: m })), defMode, true)}
            ${sel("wizArchetype", availableArchetypes, defArchetype)}
          </div>
          <div class="row">
            <label class="chk"><input type="checkbox" id="wizSeedUniverses" ${defSeedUniverses ? "checked" : ""}><span>Seed universe content</span></label>
            <label class="chk"><input type="checkbox" id="wizSeedCatalog" ${defSeedCatalog ? "checked" : ""}><span>Seed demo catalog</span></label>
          </div>
          <div id="wizModeInfo" class="p-tag" style="margin-top:8px">Select a mode to see its requirements.</div>
        </div>
      </div>

      <!-- Step 3: Gateways & Carriers -->
      <div class="wizard-pane" data-pane="3" style="display:none">
        <h3>Payment Gateways & Shipping Carriers</h3>
        <p class="p-tag">Select gateways and carriers available in the chosen country. Defaults from provisioning policy.</p>
        <div class="p-form" style="max-width:720px">
          <div class="row">
            <label><span>Payment gateways from country</span><input type="number" id="wizPayGateways" min="0" max="10" value="${value.paymentGatewaysPerStore || 2}"></label>
            <label><span>Cash/offline gateway</span><select id="wizCashGateway"><option value="">None</option>${(providers.payment || []).map(p => `<option value="${esc(p.provider_id)}${value.cashGateway === p.provider_id ? '" selected' : ""}">${esc(p.provider_id)}</option>`).join("")}</select></label>
          </div>
          <div class="row">
            <label><span>Carriers from country</span><input type="number" id="wizCarriers" min="0" max="10" value="${value.carriersPerStore || 2}"></label>
            <label><span>House shipping method</span><select id="wizHouseShipping"><option value="">None</option>${(providers.shipping || []).map(p => `<option value="${esc(p.provider_id)}${value.houseShipping === p.provider_id ? '" selected' : ""}">${esc(p.provider_id)}</option>`).join("")}</select></label>
          </div>
          <div class="row">
            <label><span>Priority delivery (days)</span><input type="number" id="wizShipPriority" min="0" max="30" value="${value.shipDaysPriority || 2}"></label>
            <label><span>Standard delivery (days)</span><input type="number" id="wizShipStandard" min="0" max="60" value="${value.shipDaysStandard || 5}"></label>
          </div>
          <div class="row">
            <label><span>Free shipping threshold</span><input type="number" id="wizFreeShip" min="0" step="0.01" placeholder="0 = disabled"></label>
            <label><span>Flat shipping fee</span><input type="number" id="wizShipFee" min="0" step="0.01" placeholder="0 = disabled"></label>
          </div>
        </div>
      </div>

      <!-- Step 4: Currency & Catalog -->
      <div class="wizard-pane" data-pane="4" style="display:none">
        <h3>Currency, Country & Catalog</h3>
        <p class="p-tag">Configure settlement currency, catalog settings, and industry categories (required for some deploy modes).</p>
        <div class="p-form" style="max-width:720px">
          <div class="row">
            ${selFromRegistry("wizSettleCurrency", "Settlement Currency *", (meta.currencies || []).filter(c => c.active), (meta.currencies || []).find(c => c.code === defCountry)?.code || "USD", true, "code", "name")}
            <label class="chk"><input type="checkbox" id="wizCurrencyOverride" ${value.currencyOverridesAllowed ? "checked" : ""}><span>Allow store to override</span></label>
          </div>
          <div class="row">
            <label><span>Industries (categories)</span>
              <select id="wizIndustries" multiple size="6">
                ${(meta.industries || []).map(i => `<option value="${esc(i.key)}">${esc(i.name)}</option>`).join("")}
              </select>
              <em class="p-tag">Required for marketplace/industry modes. Hold Ctrl/Cmd to select multiple.</em>
            </label>
          </div>
          <div class="row">
            <label class="chk"><input type="checkbox" id="wizCoupons" ${value.couponsAllowed !== false ? "checked" : ""}><span>Allow promo codes</span></label>
            <label class="chk"><input type="checkbox" id="wizGlobalOffers" ${value.globalOffersAllowed !== false ? "checked" : ""}><span>Apply platform global offers</span></label>
          </div>
          <div class="row">
            <label class="chk"><input type="checkbox" id="wizFiscalContexts" ${value.fiscalContextsAllowed ? "checked" : ""}><span>Allow fiscal context pickers</span></label>
            <label class="chk"><input type="checkbox" id="wizSandboxGateways" ${value.sandboxGatewaysByDefault !== false ? "checked" : ""}><span>Gateways start in sandbox mode</span></label>
          </div>
        </div>
      </div>

      <!-- Step 5: Identity & Owner -->
      <div class="wizard-pane" data-pane="5" style="display:none">
        <h3>Identity Template & Owner</h3>
        <p class="p-tag">Choose authentication policy and provide owner credentials. Owner password must meet platform credential policy.</p>
        <div class="p-form" style="max-width:720px">
          <div class="row">
            ${sel("wizIdentityTemplate", identityTemplates, defIdentityTemplate)}
          </div>
          <div class="row">
            <label class="chk"><input type="checkbox" id="wizRequireIdentity" ${value.requireIdentity !== false ? "checked" : ""}><span>Require identity template</span></label>
            <label class="chk"><input type="checkbox" id="wizRequireJurisdiction" ${value.requireJurisdiction !== false ? "checked" : ""}><span>Require jurisdiction details</span></label>
          </div>
          <h4 style="margin:16px 0 8px">Owner Account</h4>
          <div class="row">
            <label><span>Owner Name *</span><input type="text" id="wizOwnerName" required placeholder="John Doe"></label>
            <label><span>Owner Email *</span><input type="email" id="wizOwnerEmail" required placeholder="owner@example.com"></label>
          </div>
          <div class="row">
            <label><span>Owner Password *</span><input type="password" id="wizOwnerPassword" required placeholder="Min 8 chars, letter + digit"></label>
            <label><span>Owner Phone</span><input type="tel" id="wizOwnerPhone" placeholder="+1 555 123 4567"></label>
          </div>
          <div class="row">
            <label class="chk"><input type="checkbox" id="wizRequireOwner" ${value.requireOwner !== false ? "checked" : ""}><span>Require owner details (platform policy)</span></label>
          </div>
        </div>
      </div>

      <!-- Step 6: Review & Create -->
      <div class="wizard-pane" data-pane="6" style="display:none">
        <h3>Review & Create Tenant</h3>
        <p class="p-tag">Review all settings before creating the tenant. Click Create to provision.</p>
        <div id="wizReview" class="p-form" style="max-width:720px"></div>
      </div>

      <!-- Navigation -->
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;padding-top:12px;border-top:1px solid var(--p-border)">
        <button type="button" class="p-btn" id="wizPrev" style="display:none">← Back</button>
        <button type="button" class="p-btn" id="wizNext">Next →</button>
        <button type="button" class="p-btn primary" id="wizCreate" style="display:none">Create Tenant</button>
        <button type="button" class="p-btn" id="wizCancel">Cancel</button>
      </div>
    </form>
  </div>`;
}

async function wireTenantWizard() {
  let currentStep = 1;
  const totalSteps = 6;

  const steps = document.querySelectorAll(".wizard-step");
  const panes = document.querySelectorAll(".wizard-pane");
  const prevBtn = document.getElementById("wizPrev");
  const nextBtn = document.getElementById("wizNext");
  const createBtn = document.getElementById("wizCreate");
  const cancelBtn = document.getElementById("wizCancel");
  const form = document.getElementById("wizardForm");

  function showStep(step) {
    currentStep = step;
    steps.forEach((s, i) => {
      s.classList.toggle("active", i + 1 === step);
      s.classList.toggle("completed", i + 1 < step);
    });
    panes.forEach(p => p.style.display = parseInt(p.dataset.pane) === step ? "block" : "none");
    prevBtn.style.display = step > 1 ? "inline-flex" : "none";
    nextBtn.style.display = step < totalSteps ? "inline-flex" : "none";
    createBtn.style.display = step === totalSteps ? "inline-flex" : "none";

    // Update review pane on last step
    if (step === totalSteps) updateReview();
  }

  function validateStep(step) {
    const pane = document.querySelector(`.wizard-pane[data-pane="${step}"]`);
    const required = pane.querySelectorAll("[required]");
    for (const el of required) {
      if (!el.value.trim()) {
        el.focus();
        toast("Please fill in all required fields");
        return false;
      }
    }
    // Step 5: validate email format
    if (step === 5) {
      const email = document.getElementById("wizOwnerEmail");
      if (email.value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value)) {
        email.focus();
        toast("Please enter a valid email address");
        return false;
      }
      const pwd = document.getElementById("wizOwnerPassword");
      if (pwd.value && pwd.value.length < 8) {
        pwd.focus();
        toast("Password must be at least 8 characters");
        return false;
      }
    }
    // Step 2: check if mode needs industries
    if (step === 2) {
      const mode = document.getElementById("wizMode").value;
      if (mode) {
        // We'll check this when creating
      }
    }
    return true;
  }

  function updateReview() {
    const review = document.getElementById("wizReview");
    const data = collectFormData();
    review.innerHTML = `
      <div class="row"><label><span>Store Name</span><strong>${esc(data.name)}</strong></label><label><span>Slug</span><strong>${esc(data.slug)}</strong></label></div>
      <div class="row"><label><span>Country</span><strong>${esc(data.country)}</strong></label><label><span>Language</span><strong>${esc(data.language)}</strong></label></div>
      <div class="row"><label><span>Plan</span><strong>${esc(data.plan)}</strong></label><label><span>Domain</span><strong>${esc(data.domain || "auto-assigned")}</strong></label></div>
      <div class="row"><label><span>Deploy Mode</span><strong>${esc(data.mode)}</strong></label><label><span>Archetype</span><strong>${esc(data.archetype || "none")}</strong></label></div>
      <div class="row"><label><span>Payment Gateways</span><strong>${data.paymentGateways}</strong></label><label><span>Cash Gateway</span><strong>${esc(data.cashGateway || "none")}</strong></label></div>
      <div class="row"><label><span>Carriers</span><strong>${data.carriers}</strong></label><label><span>House Shipping</span><strong>${esc(data.houseShipping || "none")}</strong></label></div>
      <div class="row"><label><span>Settlement Currency</span><strong>${esc(data.settleCurrency)}</strong></label><label><span>Industries</span><strong>${esc(data.industries.join(", ") || "none")}</strong></label></div>
      <div class="row"><label><span>Identity Template</span><strong>${esc(data.identityTemplate || "platform default")}</strong></label><label><span>Owner</span><strong>${esc(data.ownerName)} &lt;${esc(data.ownerEmail)}&gt;</strong></label></div>
      <div class="p-tag">Click Create Tenant to provision with these settings.</div>
    `;
  }

  function collectFormData() {
    return {
      name: document.getElementById("wizName").value.trim(),
      slug: document.getElementById("wizSlug").value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
      domain: document.getElementById("wizDomain").value.trim() || null,
      tagline: document.getElementById("wizTagline").value.trim() || null,
      country: document.getElementById("wizCountry").value,
      language: document.getElementById("wizLanguage").value,
      plan: document.getElementById("wizPlan").value,
      mode: document.getElementById("wizMode").value,
      archetype: document.getElementById("wizArchetype").value || null,
      seedUniverses: document.getElementById("wizSeedUniverses").checked,
      seedCatalog: document.getElementById("wizSeedCatalog").checked,
      paymentGateways: parseInt(document.getElementById("wizPayGateways").value) || 0,
      cashGateway: document.getElementById("wizCashGateway").value || null,
      carriers: parseInt(document.getElementById("wizCarriers").value) || 0,
      houseShipping: document.getElementById("wizHouseShipping").value || null,
      shipDaysPriority: parseInt(document.getElementById("wizShipPriority").value) || 2,
      shipDaysStandard: parseInt(document.getElementById("wizShipStandard").value) || 5,
      freeShipThreshold: parseFloat(document.getElementById("wizFreeShip").value) || 0,
      shipFee: parseFloat(document.getElementById("wizShipFee").value) || 0,
      settleCurrency: document.getElementById("wizSettleCurrency").value,
      currencyOverride: document.getElementById("wizCurrencyOverride").checked,
      industries: Array.from(document.getElementById("wizIndustries").selectedOptions).map(o => o.value),
      coupons: document.getElementById("wizCoupons").checked,
      globalOffers: document.getElementById("wizGlobalOffers").checked,
      fiscalContexts: document.getElementById("wizFiscalContexts").checked,
      sandboxGateways: document.getElementById("wizSandboxGateways").checked,
      identityTemplate: document.getElementById("wizIdentityTemplate").value || null,
      requireIdentity: document.getElementById("wizRequireIdentity").checked,
      requireJurisdiction: document.getElementById("wizRequireJurisdiction").checked,
      ownerName: document.getElementById("wizOwnerName").value.trim(),
      ownerEmail: document.getElementById("wizOwnerEmail").value.trim(),
      ownerPassword: document.getElementById("wizOwnerPassword").value,
      ownerPhone: document.getElementById("wizOwnerPhone").value.trim() || null,
      requireOwner: document.getElementById("wizRequireOwner").checked
    };
  }

  function buildPayload(data) {
    const payload = {
      name: data.name,
      slug: data.slug,
      domain: data.domain,
      country: data.country,
      mode: data.mode,
      planId: data.plan,
      language: data.language,
      archetype: data.archetype,
      seedUniverses: data.seedUniverses,
      seedCatalog: data.seedCatalog,
      seedBrands: false,
      shipping: {
        freeShipThreshold: data.freeShipThreshold,
        shipFee: data.shipFee,
        daysPriority: data.shipDaysPriority,
        daysStandard: data.shipDaysStandard
      },
      brand: data.tagline ? { tagline: data.tagline } : {},
      features: {
        coupons: data.coupons,
        globalOffers: data.globalOffers,
        fiscalContexts: data.fiscalContexts
      },
      capabilities: {}, // Could add explicit capabilities here
      identity_template: data.identityTemplate ? parseInt(data.identityTemplate) : null,
      universes: [], // Will be auto-filled from archetype
      gateways: [], // Will be provisioned from country
      shippingCarriers: [], // Will be provisioned from country
      owner: data.ownerName && data.ownerEmail ? {
        name: data.ownerName,
        email: data.ownerEmail,
        password: data.ownerPassword,
        phone: data.ownerPhone
      } : null,
      // Setup answers for platform-setup
      answers: {
        deploy_mode: data.mode,
        country: data.country,
        language: data.language,
        settlement_currency: data.settleCurrency,
        industries: data.industries
      }
    };

    if (data.archetype) {
      payload.answers.archetype = data.archetype;
    }

    return payload;
  }

  prevBtn.onclick = () => {
    if (currentStep > 1) showStep(currentStep - 1);
  };

  nextBtn.onclick = () => {
    if (validateStep(currentStep)) {
      showStep(currentStep + 1);
    }
  };

  createBtn.onclick = async () => {
    if (!validateStep(currentStep)) return;

    const data = collectFormData();
    const payload = buildPayload(data);

    createBtn.disabled = true;
    createBtn.textContent = "Creating...";

    try {
      const res = await api("/platform/tenants", "POST", payload);
      toast("Tenant created: " + res.tenant.slug);
      // Navigate to the new tenant's console
      window.location.href = "/console.html?scope=store&store=" + res.tenant.slug;
    } catch (e) {
      toast(e.message);
      createBtn.disabled = false;
      createBtn.textContent = "Create Tenant";
    }
  };

  cancelBtn.onclick = () => {
    history.pushState(null, "", "?name=platform-setup");
    render();
  };

  // Mode change handler - show info about mode requirements
  const modeSelect = document.getElementById("wizMode");
  if (modeSelect) {
    modeSelect.onchange = async () => {
      const mode = modeSelect.value;
      const info = document.getElementById("wizModeInfo");
      if (mode) {
        try {
          const meta = await api("/meta");
          const modeDef = (meta.deployModes || []).find(m => m.key === mode);
          if (modeDef) {
            let msg = modeDef.description || "";
            if (modeDef.needsIndustries) msg += " <strong>Requires industry selection.</strong>";
            if (modeDef.needsPayment) msg += " <strong>Requires payment gateway.</strong>";
            if (modeDef.needsShipping) msg += " <strong>Requires shipping carrier.</strong>";
            info.innerHTML = msg;
          } else {
            info.textContent = "No additional info available.";
          }
        } catch (e) {
          info.textContent = "Could not load mode info.";
        }
      } else {
        info.textContent = "Select a mode to see its requirements.";
      }
    };
  }

  // Country change - update settlement currency default
  const countrySelect = document.getElementById("wizCountry");
  if (countrySelect) {
    countrySelect.onchange = async () => {
      const countryCode = countrySelect.value;
      try {
        const meta = await api("/meta");
        const country = (meta.countries || []).find(c => c.code === countryCode);
        if (country && country.currency) {
          const currencySelect = document.getElementById("wizSettleCurrency");
          if (currencySelect) currencySelect.value = country.currency;
        }
      } catch (e) { /* ignore */ }
    };
  }

  // Initialize mode info
  const modeSelectInit = document.getElementById("wizMode");
  if (modeSelectInit && modeSelectInit.value) {
    modeSelectInit.dispatchEvent(new Event("change"));
  }
}

/* ============ MODULE MARKETPLACE: every capability is a purchasable product ============ */
async function vModules() {
  const { modules, installs, tenants } = await api("/platform/modules");
  P.mods = { modules, installs, tenants };
  const installedSet = new Set(installs.filter(i => i.status === "installed").map(i => i.tenant_id + "|" + i.module_id));
  const cats = {};
  modules.forEach(m => { (cats[m.category] = cats[m.category] || []).push(m); });
  return `
  <p class="p-tag" style="margin:0 0 14px">Modules are products: buying one creates a paid invoice (MOD-*) and applies its manifest — features, payment rails, catalog ranges, engine capabilities — instantly. Every store auto-purchases the free baselines (identity, gid, geo, cart, listing, checkout, seo, reco, billing).</p>
  ${Object.entries(cats).map(([cat, ms]) => `
  <div class="p-panel"><h2>${esc(cat)}</h2><div class="mod-grid">${ms.map(m => {
    const caps = (m.manifest.capabilities || []).join(", ");
    return `<div class="mod-card"><div class="mod-head"><b>${esc(m.name)}</b><span class="price">${m.price > 0 ? money(m.price) : "free"}</span></div>
      <p class="p-tag">${esc(m.summary || "")}</p><p class="p-tag"><code>${esc(caps || m.id)}</code></p>
      <div class="mod-installs">${tenants.map(t => {
        const on = installedSet.has(t.id + "|" + m.id);
        return `<span class="mi ${on ? "on" : ""}" data-mod="${esc(m.id)}" data-tid="${t.id}" title="${esc(m.name)} → ${esc(t.name)}">${esc(t.slug)}</span>`;
      }).join("")}</div></div>`;
  }).join("")}</div></div>`).join("")}`;
}
async function wireModules() {
  document.querySelectorAll("[data-mod]").forEach(el => {
    el.onclick = async () => {
      const { modules, tenants } = P.mods;
      const m = modules.find(x => x.id === el.dataset.mod); const t = tenants.find(x => String(x.id) === el.dataset.tid);
      const installed = el.classList.contains("on");
      const fields = (m.manifest.fields || []);
      const mm = modal(`<div class="p-modal-head"><h3>${esc(m.name)} → ${esc(t.name)}</h3><button data-mclose>✕</button></div>
        <div class="p-form">
        ${installed ? `<p class="p-tag">${m.price > 0 ? "Purchased (invoice on record)." : "Baseline — auto-purchased at provisioning."}</p><button class="p-btn danger" id="mUn">Uninstall / disable</button>` :
          `<p class="p-tag">${m.price > 0 ? "Price: " + money(m.price) + " — a paid invoice will be created and marked collected." : "Free — installs instantly."}</p>
           ${fields.map(f => `<label><span>${esc(f.label || f.key)}</span><input data-cfg="${esc(f.key)}" placeholder="e.g. ${esc(f.placeholder || (f.type === "bool" ? "true" : "…"))}"></label>`).join("")}
           <button class="p-btn primary" id="mBuy">Purchase & install</button>`}
        </div>`);
      if (installed) mm.querySelector("#mUn").onclick = async () => {
        try { await api("/platform/modules/" + encodeURIComponent(m.id) + "/uninstall", "POST", { tenant_id: t.id }); mm.innerHTML = ""; toast("Module disabled"); render(); } catch (e) { toast(e.message); }
      };
      else mm.querySelector("#mBuy").onclick = async () => {
        const cfg = {};
        mm.querySelectorAll("[data-cfg]").forEach(i => { if (i.value) cfg[i.dataset.cfg] = (i.value === "true" || i.value === "false") ? i.value === "true" : (isNaN(+i.value) ? i.value : +i.value); });
        try {
          const r = await api("/platform/modules/" + encodeURIComponent(m.id) + "/install", "POST", { tenant_id: t.id, config: cfg });
          mm.innerHTML = ""; toast(r.invoice ? "Installed · invoice " + r.invoice : "Installed"); render();
        } catch (e) { toast(e.message); }
      };
    };
  });
}

async function vMonitor() {
  const m = await api("/platform/monitor");
  const max = Math.max(1, ...m.series.map(x => x.req));
  return `
  <div class="p-cards">
    <div class="p-stat"><em>Total requests</em><b>${m.totals.req}</b><small>${m.totals.err} errors</small></div>
    <div class="p-stat"><em>Avg latency</em><b>${m.totals.avgMs}ms</b></div>
    <div class="p-stat"><em>Uptime</em><b>${Math.floor(m.system.uptimeSec / 60)}m</b></div>
    <div class="p-stat"><em>Memory</em><b>${m.system.rssMB}MB</b></div>
    <div class="p-stat"><em>DB size</em><b>${m.system.dbKB}KB</b></div>
  </div>
  <div class="p-panel"><h2>Live traffic · all tenants · last 30 min</h2>
    <div class="p-chart">${m.series.map(x => `<div class="bar" style="height:${Math.max(3, x.req / max * 100)}%" data-tip="${new Date(x.t).toLocaleTimeString()}: ${x.req}"></div>`).join("")}</div></div>
  <div class="p-grid2">
    <div class="p-panel"><h2>Top endpoints</h2><table class="p-table"><thead><tr><th>Endpoint</th><th class="num">Calls</th><th class="num">Err</th><th class="num">ms</th></tr></thead>
      <tbody>${m.endpoints.map(x => `<tr><td>${esc(x.endpoint)}</td><td class="num">${x.count}</td><td class="num">${x.err}</td><td class="num">${x.avgMs}</td></tr>`).join("")}</tbody></table></div>
    <div class="p-panel"><h2>Stores</h2><table class="p-table"><thead><tr><th>Slug</th><th>Name</th><th>Status</th></tr></thead>
      <tbody>${m.tenants.map(t => `<tr><td>${esc(t.slug)}</td><td>${esc(t.name)}</td><td><span class="badge ${esc(t.status)}">${esc(t.status)}</span></td></tr>`).join("")}</tbody></table></div>
  </div>`;
}
async function vAudit() {
  const { entries } = await api("/platform/audit");
  return `<div class="p-panel"><h2>Global audit trail</h2>
    <input class="p-search" placeholder="Filter…" id="auditQ" style="margin-bottom:12px">
    <div class="p-scroll-x"><table class="p-table" id="auditTbl"><thead><tr><th>When</th><th>Store</th><th>Actor</th><th>Action</th><th>Entity</th><th>Ref</th><th>Detail</th></tr></thead>
    <tbody>${entries.map(e => `<tr><td>${esc(e.created_at)}</td><td>${esc(e.tenant_id || "—")}</td><td>${esc(e.actor_type)} · ${esc(e.actor_name || "")}</td>
      <td><b>${esc(e.action)}</b></td><td>${esc(e.entity || "")}</td><td>${esc(e.entity_id || "")}</td><td class="p-tag">${esc((e.meta || "").slice(0, 80))}</td></tr>`).join("")}</tbody></table></div></div>`;
}

function modal(html) {
  let m = $("#modal");
  if (!m) { m = document.createElement("div"); m.id = "modal"; document.body.appendChild(m); }
  m.innerHTML = `<div class="p-modal"><div class="p-modal-box">${html}</div></div>`;
  /* the console shell creates #modal hidden (the forms that open it un-hide it), so opening must too */
  m.classList.remove("hidden");
  m.querySelector(".p-modal").addEventListener("click", e => { if (e.target.classList.contains("p-modal")) m.innerHTML = ""; });
  return m;
}
document.addEventListener("click", async e => {
  try {
    const open = e.target.closest("[data-open]"), imp = e.target.closest("[data-imp]"), susp = e.target.closest("[data-susp]"),
      del = e.target.closest("[data-del]"), inv = e.target.closest("[data-inv]"), pay = e.target.closest("[data-payinv]"),
      editp = e.target.closest("[data-editplan]"), delprov = e.target.closest("[data-delprov]"), sample = e.target.closest("[data-sample]");
    if (sample) {
      /* sample content is for a demonstration store; the invented reviews are a separate, explicit choice */
      if (!confirm("Add the sample products, home banners and cards to this store? Use this only for a demonstration store.")) return;
      const reviews = confirm("Also add invented star ratings and reviews? These are not from real customers — never use them on a live store.");
      const r = await api(`/platform/tenants/${sample.dataset.sample}/sample-content`, "POST", { reviews });
      toast(`Sample content loaded: ${r.added} products added${r.reviews ? ", with invented reviews" : ""}`); render(); return;
    }
    if (open) window.open("/index.html?store=" + P.tenants.find(t => t.id == open.dataset.open).slug, "_blank");
    if (imp) { const r = await api(`/platform/tenants/${imp.dataset.imp}/impersonate`, "POST", {}); window.open(r.url, "_blank"); }
    if (susp) {
      /* suspend / resume moves between the tenant machine's "operating" and "blocked" states */
      const t = P.tenants.find(x => x.id == susp.dataset.susp);
      const tm = ((await api("/meta")).stateMachines || {}).tenant || { states: {} };
      const pick = tag => Object.keys(tm.states).find(k => (tm.states[k].tags || []).includes(tag));
      await api("/platform/tenants/" + t.id, "PUT", { status: pick(t.operating ? "blocked" : "operating") }); render();
    }
    if (del) { if (confirm("Delete store and ALL its data?")) { await api("/platform/tenants/" + del.dataset.del, "DELETE", {}); render(); } }
    if (inv) { await api(`/platform/tenants/${inv.dataset.inv}/invoice`, "POST", {}); toast("Invoice generated"); render(); }
    if (pay) {
      const m = modal(`<div class="p-modal-head"><h3>Collect invoice</h3><button data-mclose>✕</button></div>
        <div class="p-form"><label><span>Gateway</span><select id="payGw"><option>stripe</option><option>paypal</option><option>razorpay</option><option>adyen</option><option>bank</option></select></label>
        <button class="p-btn primary" id="payGo">Charge</button></div>`);
      m.querySelector("#payGo").onclick = async () => {
        const r = await api(`/platform/invoices/${pay.dataset.payinv}/pay`, "POST", { gateway: m.querySelector("#payGw").value });
        m.innerHTML = ""; toast("Paid · txn " + r.txn_ref); render();
      };
    }
    if (editp) {
      const p = P.plans.find(x => x.id == editp.dataset.editplan);
      const m = modal(`<div class="p-modal-head"><h3>${esc(p.name)}</h3><button data-mclose>✕</button></div>
        <div class="p-form"><div class="row"><label><span>Name</span><input id="plnName" value="${esc(p.name)}"></label><label><span>Price/mo</span><input id="plnPrice" type="number" step="any" value="${p.price_month}"></label></div>
        <div class="row"><label><span>Max products</span><input id="plnP" type="number" value="${p.max_products}"></label><label><span>Max orders/mo</span><input id="plnO" type="number" value="${p.max_orders_month}"></label></div>
        <button class="p-btn primary" id="plnSave">Save</button></div>`);
      m.querySelector("#plnSave").onclick = async () => {
        await api("/platform/plans/" + p.id, "PUT", { name: m.querySelector("#plnName").value, price_month: Number(m.querySelector("#plnPrice").value), max_products: Number(m.querySelector("#plnP").value), max_orders_month: Number(m.querySelector("#plnO").value) });
        m.innerHTML = ""; toast("Plan updated"); render();
      };
    }
    if (delprov) { await api("/platform/custom-providers/" + delprov.dataset.delprov, "DELETE", {}); render(); }
    if (e.target.id === "newTenant") return registerModal();
    if (e.target.id === "newKind") return kindModal(P.kinds || await api("/platform/kinds"), null);
    const klaunch = e.target.closest("[data-klaunch]");
    if (klaunch) return registerModal(klaunch.dataset.klaunch);
    const kedit = e.target.closest("[data-kedit]");
    if (kedit) return kindModal(P.kinds || await api("/platform/kinds"), kedit.dataset.kedit);
    const kdel = e.target.closest("[data-kdel]");
    if (kdel && !kdel.disabled) {
      if (!confirm("Remove the kind " + kdel.dataset.kdel + "?")) return;
      try { await api("/platform/kinds/" + encodeURIComponent(kdel.dataset.kdel), "DELETE", {}); toast("Kind removed"); render(); } catch (err) { toast(err.message); }
      return;
    }
    const regopen = e.target.closest("[data-regopen]");
    if (regopen) return registryEditor(regopen.dataset.regopen);
    const mlopen = e.target.closest("[data-mlopen]");
    if (mlopen) return metaListEditor(mlopen.dataset.mlopen);
    const edit = e.target.closest("[data-tedit]");
    if (edit) return tenantModal(Number(edit.dataset.tedit));
    if (e.target.id === "newPlan") {
      const mm = modal(`<div class="p-modal-head"><h3>New plan</h3><button data-mclose>✕</button></div>
        <div class="p-form"><div class="row"><label><span>Name</span><input id="npName"></label><label><span>Price/mo</span><input id="npPrice" type="number" step="any"></label></div>
        <div class="row"><label><span>Max products</span><input id="npP" type="number" value="500"></label><label><span>Max orders/mo</span><input id="npO" type="number" value="2000"></label></div>
        <button class="p-btn primary" id="npGo">Create</button></div>`);
      mm.querySelector("#npGo").onclick = async () => {
        await api("/platform/plans", "POST", { name: mm.querySelector("#npName").value, price_month: Number(mm.querySelector("#npPrice").value), max_products: Number(mm.querySelector("#npP").value), max_orders_month: Number(mm.querySelector("#npO").value) });
        mm.innerHTML = ""; toast("Plan created"); render();
      };
    }
    if (e.target.id === "newSub") {
      const [tenants, plans] = await Promise.all([api("/platform/tenants"), api("/platform/plans")]);
      const mm = modal(`<div class="p-modal-head"><h3>Assign plan</h3><button data-mclose>✕</button></div>
        <div class="p-form"><label><span>Store</span><select id="sbT">${tenants.tenants.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label>
        <label><span>Plan</span><select id="sbP">${plans.plans.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label>
        <button class="p-btn primary" id="sbGo">Assign</button></div>`);
      mm.querySelector("#sbGo").onclick = async () => {
        await api(`/platform/tenants/${mm.querySelector("#sbT").value}/subscribe`, "POST", { plan_id: Number(mm.querySelector("#sbP").value) });
        mm.innerHTML = ""; toast("Subscription updated"); render();
      };
    }
    const cpFields = [];
    function renderCpFields() {
      const container = $("#cpFieldsContainer");
      if (!container) return;
      container.innerHTML = cpFields.map((f, i) => `
        <div style="display:flex;gap:8px;align-items:flex-end;margin-top:8px">
          <input placeholder="Key" value="${esc(f.key)}" style="flex:1" data-cpfkey="${i}">
          <input placeholder="Label" value="${esc(f.label)}" style="flex:1" data-cpflabel="${i}">
          <label style="font-size:12px"><input type="checkbox" ${f.secret ? "checked" : ""} data-cpfsecret="${i}"> Secret</label>
          <button class="p-btn sm danger" data-cpfdel="${i}">✕</button>
        </div>`).join("");
      $$("[data-cpfdel]").forEach(b => b.onclick = () => { cpFields.splice(Number(b.dataset.cpfdel), 1); renderCpFields(); });
      $$("[data-cpfkey]").forEach(inp => inp.oninput = () => { cpFields[inp.dataset.cpfkey].key = inp.value; });
      $$("[data-cpflabel]").forEach(inp => inp.oninput = () => { cpFields[inp.dataset.cpflabel].label = inp.value; });
      $$("[data-cpfsecret]").forEach(inp => inp.onchange = () => { cpFields[inp.dataset.cpfsecret].secret = inp.checked; });
    }
    // UUID generator
    const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
    // Generate UUID for ID field
    if ($("#cpId")) $("#cpId").value = uuid();
    // Initialize with default field
    cpFields.push({key:"apiKey",label:"API Key",secret:true});
    renderCpFields();
    if ($("#cpAddField")) $("#cpAddField").onclick = () => { cpFields.push({key:"",label:"",secret:false}); renderCpFields(); };
    // Validate UUID
    const validateUUID = (id) => {
      if (!id) return { valid: false, error: "ID is required" };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return { valid: false, error: "ID must be a valid UUID format" };
      return { valid: true };
    };
    // Validate provider name
    const validateName = (name) => {
      if (!name) return { valid: false, error: "Name is required" };
      if (name.length < 3 || name.length > 100)
        return { valid: false, error: "Name must be 3-100 characters" };
      return { valid: true };
    };
    // Validate methods
    const validateMethods = (methods) => {
      if (!methods || methods.length === 0)
        return { valid: false, error: "At least one method is required" };
      for (let i = 0; i < methods.length; i++) {
        if (!/^[a-z0-9_]+$/.test(methods[i]))
          return { valid: false, error: `Method ${i+1} must be lowercase alphanumeric with underscores` };
        if (methods[i].length < 2 || methods[i].length > 50)
          return { valid: false, error: `Method ${i+1} must be 2-50 characters` };
      }
      return { valid: true };
    };
    // Validate credential fields
    const validateFields = (fields) => {
      if (fields.length === 0) return { valid: false, error: "At least one credential field is required" };
      const seenKeys = new Set();
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        if (!f.key) return { valid: false, error: `Field ${i+1} is missing key` };
        if (!f.label) return { valid: false, error: `Field ${i+1} is missing label` };
        if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(f.key))
          return { valid: false, error: `Field ${i+1} key must start with letter, alphanumeric only` };
        if (seenKeys.has(f.key))
          return { valid: false, error: `Duplicate field key: ${f.key}` };
        seenKeys.add(f.key);
      }
      return { valid: true };
    };
    /* the price book: settings, a price set or cleared, a row picked into the editor */
    if (e.target.matches && e.target.matches("#pbsSave")) {
      const v = id => document.getElementById(id).value, t = v("pbsStore");
      try { await api("/platform/billing/pricing/settings", "PUT", { tenant_id: t ? Number(t) : undefined, mode: v("pbsMode"), graceDays: Number(v("pbsGrace")), onUnpaid: v("pbsUnpaid"), fallbackPlan: v("pbsPlan") }); toast("Billing settings saved"); } catch (x) { toast(x.message); }
      return;
    }
    if (e.target.matches && (e.target.matches("#pbSave") || e.target.matches("#pbClear"))) {
      const v = id => document.getElementById(id).value, clear = e.target.id === "pbClear";
      const iso = x => x ? new Date(x).toISOString() : undefined;
      const terms = clear ? null : { model: v("pbModel"), amount: v("pbAmount") === "" ? 0 : Number(v("pbAmount")), currency: v("pbCur") || undefined, interval: v("pbInterval"), trial_days: v("pbTrial") ? Number(v("pbTrial")) : undefined };
      try { await api("/platform/billing/pricing/price", "PUT", { kind: v("pbKind"), level: v("pbLevel"), key: v("pbKey"), tenant_id: v("pbStore") ? Number(v("pbStore")) : undefined, terms, from: iso(v("pbFrom")), to: iso(v("pbTo")) }); toast(clear ? "Price cleared" : "Price set"); render(); } catch (x) { toast(x.message); }
      return;
    }
    const pbe = e.target.closest && e.target.closest("[data-pbedit]");
    if (pbe && P.pb) {
      const [kind, key] = pbe.dataset.pbedit.split("|"), it = P.pb.items.find(i => i.kind === kind && i.key === key) || {}, t = it.terms || {};
      const put = (id, val) => { const el = document.getElementById(id); if (el) el.value = val == null ? "" : val; };
      put("pbKind", kind); put("pbLevel", "item"); put("pbKey", key); put("pbModel", t.model || "free"); put("pbAmount", t.amount); put("pbCur", t.currency); put("pbInterval", t.interval || "month"); put("pbTrial", t.trial_days);
      document.getElementById("pbKey").scrollIntoView({ block: "center" });
      return;
    }
    if (e.target.matches && e.target.matches("[data-punitsave]")) {
      const body = {}; document.querySelectorAll("[data-punit]").forEach(x => { body[x.dataset.punit] = x.value; });
      try { await api("/platform/shipping/units", "PUT", body); toast("Parcel unit defaults saved"); } catch (x) { toast(x.message); }
      return;
    }
    const cr = e.target.closest && e.target.closest("[data-carrier]");
    if (cr && e.target.matches("[data-crsave]")) {
      const id = cr.dataset.carrier, config = {}, name = cr.querySelector("h2").innerText.split("·").pop().replace(/(not )?connected/, "").trim();
      for (const i of cr.querySelectorAll("[data-crfield]")) {
        const v = i.value.trim(); if (!v) continue;
        if (i.dataset.pattern && !new RegExp(i.dataset.pattern).test(v) && !confirm((i.dataset.note || "This does not look right.") + " Save it anyway?")) return;
        config[i.dataset.crfield] = v;
      }
      if (!Object.keys(config).length) return toast("Enter something to save", "error");
      const r = await api("/shipping/providers/config", "POST", { provider_id: id, config });
      toast(r.provider && r.provider.status === "active" ? name + " connected — every store can rate and buy labels" : "Saved — fill in the rest to connect"); render();
    }
    if (cr && e.target.matches("[data-crcopy]")) { const h = cr.querySelector("[data-crhook]"); h.select(); try { await navigator.clipboard.writeText(h.value); toast("Webhook URL copied"); } catch (x) { toast("Select the URL and copy it"); } }
    if (cr && e.target.matches("[data-crdisconnect]")) {
      if (!confirm("Disconnect this carrier? The stored keys are deleted and no store can rate or buy labels with it until it is connected again.")) return;
      await api("/platform/shipping/providers/" + encodeURIComponent(cr.dataset.carrier) + "/disconnect", "POST", {});
      toast("Disconnected"); render();
    }
    if (e.target.id === "cpSave") {
      const kind = $("#cpKind").value;
      const id = $("#cpId").value.trim();
      const name = $("#cpName").value.trim();
      const emoji = $("#cpEmoji").value.trim() || "🔌";
      const desc = $("#cpDesc").value.trim();
      const countries = $("#cpCountries").value.trim() || "*";
      const feePct = parseFloat($("#cpFeePct").value) || 0;
      const feeFixed = parseFloat($("#cpFeeFixed").value) || 0;
       const methods = $("#cpMethods").value.split(",").map(s => s.trim()).filter(Boolean);
      const error = $("#cpError");
      const fail = msg => { error.textContent = msg; error.style.display = "block"; };
      let spec;
      try { spec = JSON.parse($("#cpSpec").value); } catch (x) { return fail("Integration spec must be valid JSON"); }
      // Validate
      const idVal = validateUUID(id);
      if (!idVal.valid) return fail(idVal.error);
      const nameVal = validateName(name);
      if (!nameVal.valid) return fail(nameVal.error);
      const methodsVal = validateMethods(methods);
      if (!methodsVal.valid) return fail(methodsVal.error);
      const fieldsVal = validateFields(cpFields.filter(f => f.key));
      if (!fieldsVal.valid) return fail(fieldsVal.error);
      error.style.display = "none";
      const manifest = {
        id, name, emoji, desc,
        countries: countries.split(",").map(s => s.trim()).filter(Boolean),
        methods,
         fields: cpFields.filter(f => f.key).map(f => ({key:f.key,label:f.label,secret:f.secret})),
         spec,
        feePct, feeFixed
      };
      await api("/platform/custom-providers", "POST", { kind, manifest });
      toast("Provider registered platform-wide"); render();
    }
    const pe = e.target.closest("[data-pedit]"), pa = e.target.closest("[data-pavail]");
    if (pe) {
      const { rows } = await api("/meta/entity/provider_def");
      const r = rows.find(x => x.id === pe.dataset.pedit);
         const m = modal(`<div class="p-modal-head"><h3>${esc(r.name)}</h3><button data-mclose>✕</button></div>
         <div class="p-form"><div class="row3"><label><span>Name</span><input id="pvName" value="${esc(r.name)}"></label><label><span>Emoji</span><input id="pvEmoji" value="${esc(r.emoji || "")}"></label><label><span>Fee %</span><input id="pvFee" type="number" step="any" value="${r.fee_pct}"></label></div>
         <label><span>Methods (JSON)</span><input id="pvM" value="${esc(r.methods)}"></label>
         <label><span>Credential fields (JSON)</span><textarea id="pvF" rows="3">${esc(r.fields)}</textarea></label>
         <label><span>Integration spec (JSON)</span><textarea id="pvSpec" rows="10" spellcheck="false">${esc(r.spec || "{}")}</textarea></label>
         <button class="p-btn primary" id="pvSave">Save</button></div>`);
       m.querySelector("#pvSave").onclick = async () => {
         let spec; try { spec = JSON.parse(m.querySelector("#pvSpec").value || "{}"); } catch (x) { toast("Integration spec must be valid JSON", "error"); return; }
         const saved = await api("/meta/entity/provider_def/" + encodeURIComponent(r.id + "|" + r.kind), "PUT", { name: m.querySelector("#pvName").value, emoji: m.querySelector("#pvEmoji").value, fee_pct: Number(m.querySelector("#pvFee").value), methods: JSON.parse(m.querySelector("#pvM").value || "[]"), fields: JSON.parse(m.querySelector("#pvF").value || "[]"), spec });
         if (saved.error) return toast(saved.error, "error");
         m.innerHTML = ""; toast("Provider updated — live everywhere"); render();
      };
    }
    if (pa) {
      const [all0, av] = await Promise.all([api("/meta/entity/country"), api("/meta/entity/provider_availability")]);
      const have = new Set(av.rows.filter(x => x.provider_id === pa.dataset.pavail).map(x => x.country_code));
      const m = modal(`<div class="p-modal-head"><h3>Availability · ${esc(pa.dataset.pavail)}</h3><button data-mclose>✕</button></div>
        <div class="p-form">${all0.rows.map(c => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-cc="${c.code}" ${have.has(c.code) ? "checked" : ""}> ${esc(c.name)} (${c.code} · ${esc(c.currency)})</label>`).join("")}
        <button class="p-btn primary" id="avSave">Save availability</button></div>`);
      m.querySelector("#avSave").onclick = async () => {
        const cur = new Set([...m.querySelectorAll("[data-cc]:checked")].map(x => x.dataset.cc));
        for (const c of m.querySelectorAll("[data-cc]")) {
          const key = c.dataset.cc;
          if (c.checked && !have.has(key)) await api("/meta/entity/provider_availability", "POST", { provider_id: pa.dataset.pavail, country_code: key });
          if (!c.checked && have.has(key)) await api("/meta/entity/provider_availability/" + encodeURIComponent(pa.dataset.pavail + "|" + key), "DELETE", {});
        }
        m.innerHTML = ""; toast("Availability saved"); render();
      };
    }
    if (e.target.id === "addCountry") {
      const m = modal(`<div class="p-modal-head"><h3>New country</h3><button data-mclose>✕</button></div>
        <div class="p-form"><div class="row3"><label><span>Code</span><input id="ncCode" maxlength="4" placeholder="CH"></label><label><span>Name</span><input id="ncName"></label><label><span>Currency</span><input id="ncCur" placeholder="CHF"></label></div>
        <div class="row3"><label><span>Symbol</span><input id="ncSym"></label><label><span>Locale</span><input id="ncLoc" placeholder="de-CH"></label><label><span>Decimals</span><input id="ncDec" type="number" value="2"></label></div>
        <p class="p-tag">A country is geography only — currency, symbol, locale, decimals. It carries no tax: set the jurisdiction's rates in the Tax engine (taxRules), and configure each store's tax in its Commerce settings.</p>
        <button class="p-btn primary" id="ncGo">Add</button></div>`);
      m.querySelector("#ncGo").onclick = async () => {
        const q = x => m.querySelector(x).value;
        await api("/meta/entity/country", "POST", { code: q("#ncCode").value.toUpperCase(), name: q("#ncName").value, currency: q("#ncCur").value, symbol: q("#ncSym").value, locale: q("#ncLoc").value, decimals: Number(q("#ncDec").value) });
        m.innerHTML = ""; toast("Country entity created — now assignable to providers"); render();
      };
    }
    if (e.target.id === "addCur" || e.target.closest("[data-cedit]")) {
      const code = e.target.dataset ? e.target.dataset.cedit : null;
      const { rows } = await api("/meta/entity/currency");
      const x = code ? rows.find(r => r.code === code) : null;
      const mm = modal(`<div class="p-modal-head"><h3>${x ? "Edit " + esc(x.code) : "New currency"}</h3><button data-mclose>✕</button></div>
        <div class="p-form"><div class="row3"><label><span>Code *</span><input id="cyCode" value="${x ? esc(x.code) : ""}" ${x ? "disabled" : ""}></label><label><span>Name *</span><input id="cyName" value="${x ? esc(x.name) : ""}"></label><label><span>Symbol *</span><input id="cySym" value="${x ? esc(x.symbol) : ""}"></label></div>
        <div class="row3"><label><span>Decimals</span><input id="cyDec" type="number" value="${x ? x.decimals : 2}"></label><label><span>1 unit = USD</span><input id="cyUsd" type="number" step="0.000001" value="${x ? x.usd : 1}"></label><label><span>Active</span><select id="cyAct"><option value="1">yes</option><option value="0" ${x && !x.active ? "selected" : ""}>no</option></select></label></div>
        <button class="p-btn primary" id="cyGo">Save</button></div>`);
      mm.querySelector("#cyGo").onclick = async () => {
        const q = i => mm.querySelector(i).value;
        const body = { code: q("#cyCode").value.toUpperCase(), name: q("#cyName").value, symbol: q("#cySym").value, decimals: Number(q("#cyDec").value), usd: Number(q("#cyUsd").value), active: Number(q("#cyAct").value) };
        try { await api(x ? "/meta/entity/currency/" + encodeURIComponent(x.code) : "/meta/entity/currency", x ? "PUT" : "POST", body); mm.innerHTML = ""; toast("Currency saved"); render(); } catch (e2) { toast(e2.message); }
      };
    }
    const cdel = e.target.closest("[data-cdel]");
    if (cdel) { try { await api("/meta/entity/currency/" + encodeURIComponent(cdel.dataset.cdel), "DELETE", {}); toast("Currency removed"); render(); } catch (e2) { toast(e2.message); } }
    if (e.target.id === "addTax") {
      const key = prompt("Tax mode key (e.g. sales_tax)"); if (!key) return;
      const label = prompt("Label") || key;
      await api("/meta/entity/tax_mode", "POST", { key: key.toLowerCase().replace(/\W/g, "_"), label, description: "", fields: [] });
      toast("Tax mode created"); render();
    }
    if (e.target.id === "auditQ") {
      const q = e.target.value.toLowerCase();
      $$("#auditTbl tbody tr").forEach(tr => tr.style.display = tr.textContent.toLowerCase().includes(q) ? "" : "none");
    }
  } catch (err) { toast(err.message); }
});

/* --- Capability & Preset click handlers (attached once, survive view changes) --- */
document.addEventListener("click", e => {
  if (e.target.id === "capNew") return capabilityNewModal();
  if (e.target.id === "psNew") return presetNewModal();
  const capedit = e.target.closest("[data-capedit]");
  if (capedit) return capabilityEditor(capedit.dataset.capedit);
  const capdel = e.target.closest("[data-capdel]");
  if (capdel) {
    if (!confirm("Delete this operator-authored capability? It must not be enabled on any store.")) return;
    api("/platform/capabilities/" + encodeURIComponent(capdel.dataset.capdel), "DELETE").then(() => {
      toast("Capability deleted"); show("capabilities");
    }).catch(err => toast(err.message));
    return;
  }
  const psedit = e.target.closest("[data-psedit]");
  if (psedit) return presetEditor(psedit.dataset.psedit);
  const psdel = e.target.closest("[data-psdel]");
  if (psdel) {
    if (!confirm("Delete this preset?")) return;
    api("/platform/presets/" + encodeURIComponent(psdel.dataset.psdel), "DELETE").then(() => {
      toast("Preset deleted"); show("presets");
    }).catch(err => toast(err.message));
    return;
  }
});

async function vAI() {
  const d = await api("/platform/ai");
  const cap = d.capabilities || [], prov = d.providers || [], plans = d.plans || [], tiers = d.tierByTenant || [];
  const usedBy = {}; (d.usage || []).forEach(u => usedBy[u.slug] = u);
  return `<div class="p-panel"><h2>🧠 AI · Providers, Capabilities & Plans</h2>
    <p style="color:var(--p-muted);font-size:13px">AI is a product on this platform: providers, capabilities, plans and pricing are all <b>editable data</b> (Provider Registry kind “ai”, Data Studio registries). Every store gets the <b>free built-in engine</b> automatically; premium models unlock only for <b>paid</b> stores (active paid plan or the AI Premium module).</p>
    <div class="p-grid"><div class="p-card"><h3>AI Providers (${prov.length})</h3><table class="p-table"><thead><tr><th></th><th>Provider</th><th>Cost / unit</th><th>Capabilities</th></tr></thead><tbody>
      ${prov.map(p => `<tr><td>${esc(p.emoji)}</td><td><b>${esc(p.name)}</b><br><code>${esc(p.id)}</code></td><td>${Number(p.feePct) === 0 && (!p.feeFixed) ? "<span class='badge published'>free</span>" : money(p.feeFixed || 0)}</td><td class="p-tag">${esc((p.methods || []).join(", "))}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="p-card"><h3>Plans</h3>${plans.map(pl => `<div class="p-stat"><b>${esc(pl.name)}</b> · ${pl.price ? money(pl.price) + "/" + esc(pl.billing) : "free"}<div class="p-tag">${esc(pl.note)}</div></div>`).join("")}
    </div></div>
    <h3>Capabilities</h3><div class="p-grid">${cap.map(c => `<div class="p-card"><b>${esc(c.icon)} ${esc(c.name)}</b><div class="p-tag">${esc(c.unit)} · premium: ${(c.premiumProviders || []).join(", ") || "—"}</div><div style="font-size:12px">${esc(c.desc)}</div><div class="p-tag">free/day ${c.freeLimit.perDay} · premium/day ${c.premiumLimit.perDay}</div></div>`).join("")}</div>
    <h3>Store tiers & usage</h3><table class="p-table"><thead><tr><th>Store</th><th>AI tier</th><th>Why</th><th class="num">Calls</th><th class="num">Accrued</th></tr></thead><tbody>
      ${tiers.map(t => { const u = usedBy[t.slug] || {}; return `<tr><td>${esc(t.name)}</td><td><span class="badge ${t.premium ? "published" : "processing"}">${t.premium ? "premium" : "free"}</span></td><td class="p-tag">${t.hasPaidPlan ? "paid plan" : ""}${t.hasAiPro ? (t.hasPaidPlan ? " + " : "") + "AI Pro" : ""}${!t.premium ? "trial/free plan" : ""}</td><td class="num">${u.calls || 0}</td><td class="num">${money(u.cost || 0)}</td></tr>`; }).join("")}
    </tbody></table>
    <p class="p-tag">Manage providers in <b>🔌 Provider Registry</b> (add/enable “ai” kind). Editing capabilities/plans/limits = change the <code>aiCapabilities</code>/<code>aiPlans</code> registries in Data Studio — no code.</p></div>`;
}
/* ═══ GOIP Ω∞ — GLOBAL OFFER INFRASTRUCTURE PLATFORM · platform control plane ═══
   Nine surfaces over one constitution: the 8-stage chain, the 22 capabilities (live-invokable),
   the 67 domains, the value-exchange register, every registry, funding→settlement→payout,
   attribution, intelligence and commercialization. Nothing here is hardcoded: every list is a
   meta_lists registry served by /api/goip, editable in Data Studio. */
let goipTab = "constitution";
const GOIP_TABS = [["constitution", "Ω Constitution"], ["capabilities", "⚡ Capabilities"], ["domains", "🌐 67 Domains"],
["exchanges", "💠 Value Exchanges"], ["registries", "📚 Registries"], ["funding", "🏦 Funding · Settlement"],
["attribution", "🔗 Attribution · Graph"], ["intelligence", "🧠 Intelligence"], ["commercial", "💳 Commercialization"]];
const GOIP = { manifest: null, platform: null };
function gTabs() { return `<div class="p-nav" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px">${GOIP_TABS.map(([k, l]) => `<button class="p-btn sm ${goipTab === k ? "primary" : ""}" data-gt="${k}">${l}</button>`).join("")}</div>`; }
function pj(v, d) { try { return v ? JSON.parse(v) : (d || {}); } catch (e) { console.error("[tolerated failure] js/platform.js", e); return d || {}; } }
function gRow(k, v) { return `<tr><td class="p-tag">${esc(k)}</td><td>${v}</td></tr>`; }
function gCount(n, label, ok) { return `<div class="p-stat"><em>${esc(label)}</em><b>${n}</b><small style="color:${ok === false ? "var(--p-red)" : "var(--p-muted)"}">${ok === false ? "gap" : "complete"}</small></div>`; }

async function vGlobalOffers() {
  const [m, d] = await Promise.all([api("/goip"), api("/platform/offers")]);
  GOIP.manifest = m; GOIP.platform = d;
  const c = m.coverage;
  const head = `<div class="p-panel"><h2>Ω∞ GOIP — GLOBAL OFFER INFRASTRUCTURE PLATFORM</h2>
    <p style="color:var(--p-muted);font-size:13px;margin:0 0 10px">${esc(m.subtitle)} — a constitutional platform for <b>any</b> incentive, offer, promotion, benefit, entitlement, subsidy, commission, loyalty construct or future value-exchange model, across any industry, organization, country, planet, economy, calendar, governance model or reality. Consumers call <b>capabilities</b>; they never learn the words coupon, cashback or gift card.</p>
    <div class="p-cards">
      ${gCount(c.capabilities.bound + "/" + c.capabilities.declared, "Capabilities bound", c.capabilities.gap.length === 0)}
      ${gCount(c.domains.declared, "Constitutional domains", c.domains.overlapping === 0)}
      ${gCount(c.benefits.handled + "/" + c.benefits.declared, "Benefits with math", c.benefits.gap.length === 0)}
      ${gCount(c.contexts.declared, "Context dimensions", true)}
      ${gCount(c.engines.declared, "Decision engines", true)}
      ${gCount(c.economic.units, "Economic units", true)}
    </div></div>`;
  return head + gTabs() + `<div id="goipBody">` + (await gView()) + `</div>`;
}
async function gView() {
  const m = GOIP.manifest, d = GOIP.platform;
  if (goipTab === "constitution") return gConstitution(m, d);
  if (goipTab === "capabilities") return gCapabilities(m);
  if (goipTab === "domains") return gDomains(m, d);
  if (goipTab === "exchanges") return gExchanges(m, d);
  if (goipTab === "registries") return gRegistries(m);
  if (goipTab === "funding") return gFunding(m, d);
  if (goipTab === "attribution") return await gAttribution(m, d);
  if (goipTab === "intelligence") return await gIntelligence(m);
  if (goipTab === "commercial") return gCommercial(m, d);
  return "";
}
function gConstitution(m, d) {
  const c = m.coverage;
  return `<div class="p-grid">
    <div class="p-card"><h3>The chain every value exchange walks</h3>
      <table class="p-table"><tbody>${m.constitution.map(x => `<tr><td><b>${x.step}. ${esc(x.name)}</b><div class="p-tag">${esc(x.question)}</div></td><td class="p-tag">owner <code>${esc(x.owner)}</code><br>engine <code>${esc(x.engine)}</code></td></tr>`).join("")}</tbody></table></div>
    <div class="p-card"><h3>Zero-gap scorecard</h3><table class="p-table"><tbody>
      ${gRow("Capabilities declared → bound", c.capabilities.bound + " / " + c.capabilities.declared + (c.capabilities.gap.length ? ' <span class="badge draft">' + esc(c.capabilities.gap.join(",")) + "</span>" : ' <span class="badge published">no gap</span>'))}
      ${gRow("Benefits declared → with math", c.benefits.handled + " / " + c.benefits.declared + (c.benefits.gap.length ? ' <span class="badge draft">' + esc(c.benefits.gap.join(",")) + "</span>" : ' <span class="badge published">no gap</span>'))}
      ${gRow("Domains → distinct owners", c.domains.declared + " / " + c.domains.distinct_owners + (c.domains.overlapping ? ' <span class="badge draft">' + c.domains.overlapping + " overlapping</span>" : ' <span class="badge published">zero overlap</span>'))}
      ${gRow("Intelligence implemented", c.intelligence.implemented + " / " + c.intelligence.declared)}
      ${gRow("Fabrics", Object.entries(c.fabrics).map(([k, v]) => `${esc(k)} <b>${v}</b>`).join(" · "))}
      ${gRow("Temporal", c.temporal.calendars + " calendars · " + c.temporal.chronologies + " chronologies · " + c.temporal.units + " units")}
      ${gRow("Spatial", c.spatial.systems + " systems · " + c.spatial.coordinate_systems + " coordinate systems · " + c.spatial.nodes + " nodes")}
      ${gRow("Economic · reality", c.economic.units + " units · " + c.economic.classes + " classes · " + c.reality.models + " reality models")}
      ${gRow("Graph", c.graph.nodes + " node kinds · " + c.graph.edges + " relationships")}
      ${gRow("Surfaces · protocols", c.experience.surfaces + " experience surfaces · " + c.access.protocols + " access protocols")}
      ${gRow("Commercial", c.commercial.deployments + " deployment models · " + c.commercial.billing_models + " billing models · " + c.commercial.meters + " meters")}
    </tbody></table></div></div>
    <div class="p-panel"><h3>Experience fabric</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Surface</th><th>Bound to</th><th>State</th></tr></thead><tbody>
      ${m.experience.map(x => `<tr><td>${esc(x.name)}</td><td class="p-tag"><code>${esc(x.binding)}</code></td><td><span class="badge ${x.state === "live" ? "published" : "draft"}">${esc(x.state)}</span></td></tr>`).join("")}
    </tbody></table></div></div>
    <div class="p-panel"><h3>Universal access fabric</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Protocol</th><th>Bound to</th><th>State</th></tr></thead><tbody>
      ${m.access.map(x => `<tr><td>${esc(x.name)}</td><td class="p-tag"><code>${esc(x.binding)}</code></td><td><span class="badge ${x.state === "live" ? "published" : "draft"}">${esc(x.state)}</span></td></tr>`).join("")}
    </tbody></table></div></div>`;
}
function gCapabilities(m) {
  return `<div class="p-panel"><h3>Universal capability layer — the only vocabulary a consumer needs</h3>
    <p class="p-tag">Every call is <code>POST /api/goip/&lt;capability&gt;</code>. Scope decides who may call it: <b>any</b> = a shopper session, <b>tenant</b> = store admin, <b>platform</b> = this console. Each capability writes exactly one store and bills exactly one meter.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Capability</th><th>Stage</th><th>Engine</th><th>Writes</th><th>Meter</th><th>Scope</th><th></th></tr></thead><tbody>
      ${m.capabilities.map(c => `<tr><td><b>${esc(c.name)}</b><br><code>${esc(c.key)}</code></td><td class="p-tag">${esc(c.stage)}</td><td class="p-tag">${esc(c.engine)}</td><td class="p-tag">${esc(c.writes || "—")}</td><td class="p-tag">${esc(c.meter)}</td><td><span class="badge ${c.scope === "platform" ? "draft" : "published"}">${esc(c.scope)}</span></td>
        <td style="text-align:right"><button class="p-btn sm" data-gcap="${esc(c.key)}">invoke</button></td></tr>`).join("")}
    </tbody></table></div>
    <div class="p-panel" style="margin-top:10px"><h3>Capability console</h3>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
        <label><span>Capability</span><select id="gcSel">${m.capabilities.map(c => `<option value="${esc(c.key)}">${esc(c.key)} — ${esc(c.name)}</option>`).join("")}</select></label>
        <button class="p-btn primary sm" id="gcRun">Invoke</button>
      </div>
      <label style="display:block;margin-top:8px"><span>Input (JSON)</span><textarea id="gcBody" rows="5" style="width:100%;font-family:ui-monospace,monospace;font-size:12px">{ "amount": 250 }</textarea></label>
      <pre id="gcOut" class="p-scroll-x" style="background:var(--p-bg2,#0b1020);color:#9ae6b4;padding:10px;border-radius:8px;max-height:320px;overflow:auto;font-size:12px">—</pre>
    </div>
    <div class="p-panel"><h3>Decision fabric — 18 engines, one job each</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Engine</th><th>Owns</th><th>Implementation</th></tr></thead><tbody>
      ${m.engines.map(e => `<tr><td><b>${esc(e.name)}</b></td><td>${esc(e.owns)}</td><td class="p-tag"><code>${esc(e.impl)}</code></td></tr>`).join("")}
    </tbody></table></div></div>
    <div class="p-panel"><h3>Context fabric — 25 dimensions resolved on every decision</h3><div class="p-grid">
      ${m.contexts.map(x => `<div class="p-card" style="padding:8px 10px"><b>${esc(x.name)}</b><div class="p-tag">${esc(x.source)}</div></div>`).join("")}
    </div></div>`;
}
function gDomains(m, d) {
  const counts = {}; (d.domains || []).forEach(x => counts[x.domain] = x.n);
  return `<div class="p-panel"><h3>67 constitutional domains — each with exactly one owner and one discriminator</h3>
    <p class="p-tag">The discriminator is what makes overlap impossible: no two domains select the same rows from the same store. Live counts are value-exchange records currently in each domain.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>#</th><th>Domain</th><th>Owner (store)</th><th>Discriminator</th><th>Fabric</th><th class="num">Records</th></tr></thead><tbody>
      ${m.domains.map(x => `<tr><td class="p-tag">${String(x.n).padStart(2, "0")}</td><td><b>${esc(x.name)}</b><br><code>${esc(x.key)}</code></td><td class="p-tag"><code>${esc(x.owner)}</code></td><td style="font-size:12px">${esc(x.discriminator)}</td><td><span class="badge ${x.fabric === "capability" ? "published" : "draft"}">${esc(x.fabric)}</span></td><td class="num">${counts[x.key] || 0}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}
function gExchanges(m, d) {
  const opt = (arrx, val) => (arrx || []).map(x => `<option value="${esc(x.key || x)}" ${val === (x.key || x) ? "selected" : ""}>${esc(x.name || x)}</option>`).join("");
  const benefits = m.benefits, domains = m.domains, dDomain = ((m.domains || []).find(x => x.default) || (m.domains || [])[0] || {}).key, units = m.economic.units, places = m.spatial.nodes, cals = m.temporal.calendars, dist = m.fabrics.distribution;
  return `<div class="p-panel"><h3>Publish a global value exchange</h3>
    <p class="p-tag">Scope = <b>global</b> — every store inherits it (bank cashbacks, brand vouchers, government subsidies, marketplace-wide sales, partner benefits). Stores honour global exchanges only while <b>Provisioning → global offers</b> allows it.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;align-items:end">
      <label><span>Name</span><input id="gName" placeholder="Platform-wide 2% credit"></label>
      <label><span>Benefit</span><select id="gBenefit">${opt(benefits, "percentage_discount")}</select></label>
      <label><span>Value</span><input id="gValue" type="number" step="0.01" value="10"></label>
      <label><span>Code (optional)</span><input id="gCode" placeholder="GLOBAL10"></label>
      <label><span>Domain</span><select id="gDomain">${opt(domains, dDomain)}</select></label>
      <label><span>Channel</span><select id="gChan"><option>commerce</option><option>subscription</option><option>ai</option><option>any</option></select></label>
      <label><span>Funder</span><select id="gFunder">${opt(m.fabrics.funding.filter(f => f.selectable).map(f => ({ key: f.funder || f.key, name: f.name })))}</select></label>
      <label><span>Funder ref</span><input id="gFunderRef" placeholder="HDFC / Nike / Ministry"></label>
      <label><span>Economic unit</span><select id="gUnit"><option value="">store currency</option>${opt(units)}</select></label>
      <label><span>Reality</span><select id="gReality">${opt(m.realities, "any")}</select></label>
      <label><span>Calendar</span><select id="gCal"><option value="">any</option>${opt(cals)}</select></label>
      <label><span>Place (prefix)</span><select id="gPlace"><option value="">anywhere</option>${opt(places)}</select></label>
      <label><span>Usage limit</span><input id="gUse" type="number" value="0"></label>
      <label><span>Governance</span><select id="gGov">${opt(m.governance_states.map(x => ({ key: x, name: x })), "published")}</select></label>
    </div>
    <label style="display:block;margin-top:8px"><span>Distribution channels</span>
      <div style="display:flex;flex-wrap:wrap;gap:8px">${dist.map(c => `<label style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" data-gdist="${esc(c.key)}"> ${esc(c.name)}</label>`).join("")}</div></label>
    <label style="display:block;margin-top:8px"><span>Declared conditions (JSON over the resolved context)</span><input id="gCond" placeholder='{ "audience.orders": { "gte": 1 }, "cart.amount": { "gte": 100 } }'></label>
    <label style="display:block;margin-top:8px"><span>Funding split (JSON, multi-party)</span><input id="gFund" placeholder='{ "parties": [{ "party": "HDFC", "party_type": "bank", "share": 0.6 }, { "party": "NIKE", "party_type": "brand", "share": 0.4 }] }'></label>
    <div style="margin-top:8px"><button class="p-btn primary sm" id="gSave">Publish value exchange</button> <span class="p-tag" id="gSaveMsg"></span></div>
  </div>
  <div class="p-panel"><h3>Global value exchanges</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Name</th><th>Domain · Benefit</th><th>Context</th><th>Funder</th><th class="num">Value</th><th class="num">Used/Limit</th><th>State</th><th></th></tr></thead>
    <tbody>${(d.global || []).map(o => `<tr><td><b>${esc(o.name)}</b>${o.code ? ` <code>${esc(o.code)}</code>` : ""}${o.version > 1 ? ` <span class="p-tag">v${o.version}</span>` : ""}</td>
      <td class="p-tag">${esc(o.domain || dDomain)}<br>${esc(o.benefit || o.type)}</td>
      <td class="p-tag">${esc(o.reality || "any")} · ${esc((pj(o.spatial_spec).include || []).join(",") || "anywhere")} · ${esc(pj(o.temporal_spec).calendar || "any calendar")} · ${esc(o.economic_unit || o.currency)}</td>
      <td>${esc(o.funder)}${o.funder_ref ? " " + esc(o.funder_ref) : ""}</td><td class="num">${esc(o.value)}</td><td class="num">${o.used}/${o.usage_limit || "∞"}</td>
      <td><span class="badge ${(pj(o.governance).state || o.status) === "published" || o.status === "active" ? "published" : "draft"}">${esc(pj(o.governance).state || o.status)}</span></td>
      <td style="text-align:right;white-space:nowrap"><button class="p-btn sm" data-ggov="publish" data-gid="${o.id}">publish</button> <button class="p-btn sm" data-ggov="suspend" data-gid="${o.id}">suspend</button> <button class="p-btn sm" data-ggov="version" data-gid="${o.id}">version</button></td></tr>`).join("") || '<tr><td colspan="8">No global value exchanges yet.</td></tr>'}</tbody></table></div></div>
  <div class="p-panel"><h3>Benefit fabric — 25 constructs, one math engine</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Benefit</th><th>Handler (offers.HANDLERS)</th><th>Direction</th><th>Unit</th><th>Grants</th></tr></thead><tbody>
    ${m.benefits.map(b => `<tr><td><b>${esc(b.name)}</b><br><code>${esc(b.key)}</code></td><td class="p-tag"><code>${esc(b.type)}</code></td><td>${esc(b.direction)}</td><td class="p-tag">${esc(b.unit || "—")}</td><td class="p-tag">${esc(b.grants || "—")}</td></tr>`).join("")}
  </tbody></table></div></div>`;
}
function gRegistries(m) {
  const tbl = (title, rows, cols) => `<div class="p-panel"><h3>${esc(title)}</h3><div class="p-scroll-x"><table class="p-table"><thead><tr>${cols.map(c => `<th>${esc(c[0])}</th>`).join("")}</tr></thead><tbody>${(rows || []).map(r => `<tr>${cols.map(c => `<td>${esc(typeof c[1] === "function" ? c[1](r) : r[c[1]])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`;
  return `<p class="p-tag">Every row below is a <code>meta_lists</code> registry — add a calendar, a planet, an economic unit, a benefit, a channel, an attribution model or an entire civilization in <b>Data Studio → Registries</b> and the engines obey it on the next request. No code, no redeploy, no redesign.</p>
  ${tbl("Temporal authority · calendars", m.temporal.calendars, [["Calendar", "name"], ["Key", "key"], ["Chronology", "chronology"], ["Epoch", "epoch"], ["Day (s)", "day_seconds"], ["Year (days)", "year_days"], ["Authority", "authority"]])}
  ${tbl("Chronologies", m.temporal.chronologies, [["Chronology", "name"], ["Base unit", "base_unit"], ["Rotation (s)", "rotation_seconds"]])}
  ${tbl("Temporal measurement", m.temporal.units, [["Unit", "name"], ["Key", "key"], ["Seconds", "seconds"]])}
  ${tbl("Spatial systems", m.spatial.systems, [["System", "name"], ["Body", "body"], ["Levels", r => (r.levels || []).join(" → ")], ["Coordinates", "coordinate"]])}
  ${tbl("Coordinate systems", m.spatial.coordinates, [["System", "name"], ["Axes", r => (r.axes || []).join(", ") || "—"], ["Unit", "unit"]])}
  ${tbl("Spatial hierarchy", m.spatial.nodes, [["Path", "key"], ["Name", "name"], ["System", "system"], ["Level", "level"], ["Parent", r => r.parent || "—"]])}
  ${tbl("Economic units", m.economic.units, [["Unit", "name"], ["Key", "key"], ["Class", "class"], ["Decimals", "decimals"], ["Rate → USD", r => r.base_rate || "declared"], ["Settleable", r => r.settleable ? "yes" : "no"]])}
  ${tbl("Reality models", m.realities, [["Reality", "name"], ["Key", "key"]])}
  ${tbl("Distribution fabric", m.fabrics.distribution, [["Channel", "name"], ["Bound to", "binding"], ["State", "state"]])}
  ${tbl("Attribution fabric", m.fabrics.attribution, [["Attribution", "name"], ["Basis", "basis"], ["Default model", "model"]])}
  ${tbl("Funding fabric", m.fabrics.funding, [["Funding", "name"], ["Party type", r => r.party_type || "—"], ["Kind", "kind"]])}
  ${tbl("Settlement fabric", m.fabrics.settlement, [["Element", "name"], ["Store", "store"], ["Stage", "stage"]])}
  ${tbl("Governance fabric", m.fabrics.governance, [["Engine", "name"], ["Action", "action"], ["Store", "store"]])}`;
}
function gFunding(m, d) {
  const t = d.treasury || { positions: [], burn: { monthly: [] } };
  const byFunder = (d.stats && d.stats.byFunder) || [];
  return `<div class="p-cards">
      ${(t.positions || []).map(p => `<div class="p-stat"><em>${esc(p.unit)} treasury</em><b>${p.available}</b><small>allocated ${p.allocated} · consumed ${p.consumed}</small></div>`).join("") || '<div class="p-stat"><em>Treasury</em><b>—</b><small>no budgets funded yet</small></div>'}
      <div class="p-stat"><em>Avg monthly burn</em><b>${money((t.burn && t.burn.average) || 0)}</b><small>last ${(t.burn && t.burn.monthly || []).length} periods</small></div>
    </div>
    <div class="p-panel"><h3>Fund a budget</h3>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
        <label><span>Funder</span><select id="fFunder">${(m.fabrics.funding.filter(f => f.kind === "source")).map(f => `<option value="${esc(f.party_type === "split" ? "split" : f.key)}">${esc(f.name)}</option>`).join("")}</select></label>
        <label><span>Funder ref</span><input id="fRef" placeholder="HDFC"></label>
        <label><span>Unit</span><select id="fUnit">${m.economic.units.map(u => `<option value="${esc(u.key)}">${esc(u.key)}</option>`).join("")}</select></label>
        <label><span>Domain</span><select id="fDomain">${m.domains.map(x => `<option value="${esc(x.key)}" ${x === m.domains[0] ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        <label><span>Amount</span><input id="fAmount" type="number" value="1000"></label>
        <button class="p-btn primary sm" id="fGo">Allocate</button>
      </div></div>
    <div class="p-panel"><h3>Budgets</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Funder</th><th>Domain</th><th>Unit</th><th>Period</th><th class="num">Allocated</th><th class="num">Reserved</th><th class="num">Consumed</th><th class="num">Available</th><th class="num">Burn</th><th>Status</th></tr></thead><tbody>
      ${(d.budgets || []).map(b => `<tr><td>${esc(b.funder)}${b.funder_ref ? " " + esc(b.funder_ref) : ""}</td><td class="p-tag">${esc(b.domain)}</td><td>${esc(b.unit)}</td><td class="p-tag">${esc(b.period)}</td><td class="num">${b.allocated}</td><td class="num">${b.reserved}</td><td class="num">${b.consumed}</td><td class="num">${b.available}</td><td class="num">${b.burn_pct}%</td><td><span class="badge ${b.status === "open" ? "published" : "draft"}">${esc(b.status)}</span></td></tr>`).join("") || '<tr><td colspan="10">No budgets — allocate one above.</td></tr>'}
    </tbody></table></div></div>
    <div class="p-panel"><h3>Settlement &amp; payout</h3>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-bottom:8px">
        <label><span>Period</span><input id="sPeriod" value="${esc(d.period || "")}" placeholder="YYYY-MM"></label>
        <button class="p-btn primary sm" id="sRun">Run settlement</button>
        <span class="p-tag">Each redeemed-but-unsettled redemption is attributed to its funding parties exactly once — re-running settles nothing twice.</span>
      </div>
      <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Period</th><th>Party</th><th>Type</th><th>Unit</th><th class="num">Gross</th><th class="num">Fees</th><th class="num">Net</th><th class="num">Redemptions</th><th>Status</th><th></th></tr></thead><tbody>
        ${(d.settlements || []).map(x => `<tr><td class="p-tag">${esc(x.period)}</td><td><b>${esc(x.party)}</b></td><td class="p-tag">${esc(x.party_type)}</td><td>${esc(x.unit)}</td><td class="num">${x.gross}</td><td class="num">${x.fees}</td><td class="num">${x.net}</td><td class="num">${x.redemptions}</td><td><span class="badge ${x.status === "paid" || x.status === "reconciled" ? "published" : "draft"}">${esc(x.status)}</span>${x.reference ? `<br><code>${esc(x.reference)}</code>` : ""}</td>
          <td style="text-align:right;white-space:nowrap">${(x.can || {}).approve ? `<button class="p-btn sm" data-sapprove="${x.id}" data-stenant="${x.tenant_id}">approve</button> ` : ""}${(x.can || {}).pay ? `<button class="p-btn sm primary" data-spay="${x.id}" data-stenant="${x.tenant_id}">pay</button>` : ""}${(x.can || {}).reconcile ? `<button class="p-btn sm" data-srec="${x.id}" data-stenant="${x.tenant_id}">reconcile</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="10">Nothing accrued yet — run a settlement.</td></tr>'}
      </tbody></table></div></div>
    <div class="p-panel"><h3>Redemption split by funder (all stores)</h3>${byFunder.length ? `<table class="p-table"><thead><tr><th>Funder</th><th class="num">Value granted</th><th class="num">Redemptions</th></tr></thead><tbody>${byFunder.map(f => `<tr><td>${esc(f.funder)}</td><td class="num">${money(f.amount)}</td><td class="num">${f.redemptions}</td></tr>`).join("")}</tbody></table>` : '<p class="p-tag">No redemptions yet.</p>'}</div>`;
}
async function gAttribution(m, d) {
  let tp = { touchpoints: [] };
  try { tp = await api("/goip/touchpoints"); } catch (e) { console.error("[tolerated failure] js/platform.js", e); }
  return `<div class="p-panel"><h3>Attribution fabric</h3>
    <p class="p-tag">Touchpoints are captured by <code>POST /api/goip/track</code> from any surface; <code>POST /api/goip/attribute</code> replays a subject's path through any declared model (${m.fabrics.attribution_models.join(", ")}) and splits revenue and commission across the parties that earned it.</p>
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <label><span>Subject (owner)</span><input id="aOwner" placeholder="t1:u:2"></label>
      <label><span>Model</span><select id="aModel">${m.fabrics.attribution_models.map(x => `<option>${esc(x)}</option>`).join("")}</select></label>
      <label><span>Revenue</span><input id="aValue" type="number" value="0"></label>
      <label><span>Commission %</span><input id="aRate" type="number" value="10"></label>
      <button class="p-btn primary sm" id="aRun">Attribute</button>
    </div>
    <pre id="aOut" class="p-scroll-x" style="background:var(--p-bg2,#0b1020);color:#9ae6b4;padding:10px;border-radius:8px;margin-top:8px;max-height:260px;overflow:auto;font-size:12px">—</pre>
  </div>
  <div class="p-panel"><h3>Recent touchpoints</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>When</th><th>Kind</th><th>Party</th><th>Channel</th><th>Subject</th><th class="num">Value</th></tr></thead><tbody>
    ${(tp.touchpoints || []).slice(-25).reverse().map(t => `<tr><td class="p-tag">${esc(String(t.created_at || "").slice(0, 19))}</td><td><span class="badge ${t.carries_value ? "published" : "draft"}">${esc(t.kind)}</span></td><td>${esc(t.party)}<div class="p-tag">${esc(t.party_type)}</div></td><td class="p-tag">${esc(t.channel)} · ${esc(t.distribution)}</td><td class="p-tag">${esc((t.owner || "").slice(0, 22))}</td><td class="num">${t.value}</td></tr>`).join("") || '<tr><td colspan="6">No touchpoints recorded yet.</td></tr>'}
  </tbody></table></div></div>
  <div class="p-panel"><h3>Universal incentive graph</h3>
    <p class="p-tag">${m.graph.nodes.length} node kinds · ${m.graph.edges.length} relationships, projected onto the platform's existing <code>links</code> table — every edge is queryable with <code>GET /api/goip/exchanges/:id</code>.</p>
    <div class="p-grid">${m.graph.nodes.map(n => `<div class="p-card" style="padding:6px 10px"><b>${esc(n.key)}</b><div class="p-tag">${esc(n.store)}</div></div>`).join("")}</div>
    <p style="margin-top:8px">${m.graph.edges.map(e => `<code style="margin-right:6px">${esc(e)}</code>`).join("")}</p></div>`;
}
async function gIntelligence(m) {
  return `<div class="p-panel"><h3>Intelligence fabric — 15 readings over live data</h3>
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <label><span>Reading</span><select id="iSel">${m.fabrics.intelligence.map(x => `<option value="${esc(x.key)}">${esc(x.name)}</option>`).join("")}</select></label>
      <button class="p-btn primary sm" id="iRun">Read</button>
      <span class="p-tag">Generation readings propose drafts; nothing publishes without the governance engine.</span>
    </div>
    <pre id="iOut" class="p-scroll-x" style="background:var(--p-bg2,#0b1020);color:#9ae6b4;padding:10px;border-radius:8px;margin-top:8px;max-height:420px;overflow:auto;font-size:12px">Pick a reading.</pre>
  </div>`;
}
function gCommercial(m, d) {
  const meters = d.meters || [], installs = d.installs || [];
  return `<div class="p-panel"><h3>Deployment models</h3><div class="p-grid">
      ${m.commercialization.deployments.map(x => `<div class="p-card" style="padding:8px 10px"><b>${esc(x.name)}</b><div class="p-tag"><code>${esc(x.key)}</code></div></div>`).join("")}
    </div></div>
    <div class="p-panel"><h3>Billing models — every capability bills a meter</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Model</th><th>Meter</th><th>Unit</th><th class="num">Rate</th><th class="num">Metered qty</th><th class="num">Accrued</th></tr></thead><tbody>
      ${m.commercialization.billing_models.map(b => { const live = meters.find(x => x.kind === b.meter) || { qty: 0, amount: 0 }; return `<tr><td><b>${esc(b.name)}</b></td><td class="p-tag"><code>${esc(b.meter)}</code></td><td class="p-tag">${esc(b.unit)}</td><td class="num">${b.rate}</td><td class="num">${live.qty || 0}</td><td class="num">${money(live.amount || 0)}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p class="p-tag">Meters are written through <code>billing.meter()</code> into <code>usage_records</code> — they ride the existing invoice run, so GOIP usage appears as billed lines on the store's next invoice. Rates apply only to stores that purchased the GOIP module; everyone else is metered at zero.</p></div>
    <div class="p-panel"><h3>Stores entitled to GOIP</h3><table class="p-table"><thead><tr><th>Store</th><th>Status</th></tr></thead><tbody>
      ${installs.map(i => `<tr><td>${esc(i.slug)}</td><td><span class="badge ${i.status === "installed" ? "published" : "draft"}">${esc(i.status)}</span></td></tr>`).join("") || '<tr><td colspan="2">No store has purchased GOIP yet — sell it in <b>🧩 Module Marketplace</b>.</td></tr>'}
    </tbody></table></div>`;
}
function wireGlobalOffers() {
  const $id = i => document.getElementById(i);
  const gval = i => { const el = $id(i); return el ? el.value : ""; };
  const jparse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (e) { console.error("[tolerated failure] js/platform.js", e); return d; } };
  document.querySelectorAll("[data-gt]").forEach(b => b.onclick = async () => {
    goipTab = b.dataset.gt;
    document.querySelectorAll("[data-gt]").forEach(x => x.classList.toggle("primary", x.dataset.gt === goipTab));
    const body = $id("goipBody"); if (body) { body.innerHTML = '<div class="p-empty">Loading…</div>'; body.innerHTML = await gView(); wireGlobalOffers(); }
  });
  if ($id("gSave")) $id("gSave").onclick = async () => {
    const dist = [...document.querySelectorAll("[data-gdist]")].filter(c => c.checked).map(c => c.dataset.gdist);
    const place = gval("gPlace"), cal = gval("gCal");
    try {
      const r = await api("/goip/create", "POST", {
        name: gval("gName"), benefit: gval("gBenefit"), value: Number(gval("gValue")), code: gval("gCode"),
        domain: gval("gDomain"), channel: gval("gChan"), funder: gval("gFunder"), funder_ref: gval("gFunderRef"),
        economic_unit: gval("gUnit"), reality: gval("gReality"), usage_limit: Number(gval("gUse")) || 0,
        temporal: cal ? { calendar: cal } : {}, spatial: place ? { include: [place] } : {},
        conditions: jparse(gval("gCond"), {}), funding: jparse(gval("gFund"), {}), distribution: dist,
        governance: { state: gval("gGov") }, scope_level: "global", scope_type: "store", status: "active"
      });
      toast("Value exchange published (#" + (r.result && r.result.id) + ")"); render();
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll("[data-ggov]").forEach(b => b.onclick = async () => {
    try { const r = await api("/goip/govern", "POST", { id: Number(b.dataset.gid), action: b.dataset.ggov }); toast(b.dataset.ggov + " → " + ((r.result && r.result.state) || (r.result && r.result.id) || "ok")); render(); }
    catch (e) { toast(e.message); }
  });
  if ($id("gcRun")) $id("gcRun").onclick = async () => {
    const out = $id("gcOut"); out.textContent = "…";
    try { const r = await api("/goip/" + gval("gcSel"), "POST", jparse(gval("gcBody"), {})); out.textContent = JSON.stringify(r, null, 2); }
    catch (e) { out.textContent = "⚠️ " + e.message; }
  };
  document.querySelectorAll("[data-gcap]").forEach(b => b.onclick = () => { const sel = $id("gcSel"); if (sel) { sel.value = b.dataset.gcap; sel.scrollIntoView({ block: "center" }); } });
  if ($id("fGo")) $id("fGo").onclick = async () => {
    try { await api("/goip/fund", "POST", { funder: gval("fFunder"), funder_ref: gval("fRef"), unit: gval("fUnit"), domain: gval("fDomain"), amount: Number(gval("fAmount")) || 0 }); toast("Budget allocated"); render(); }
    catch (e) { toast(e.message); }
  };
  if ($id("sRun")) $id("sRun").onclick = async () => {
    try { const r = await api("/goip/settle", "POST", { period: gval("sPeriod"), all: true }); toast((r.result.redemptions_settled || 0) + " redemptions settled across all stores"); render(); }
    catch (e) { toast(e.message); }
  };
  document.querySelectorAll("[data-spay]").forEach(b => b.onclick = async () => {
    const fees = prompt("Payout fees (blank = 0)"); if (fees === null) return;
    try { const r = await api("/goip/pay", "POST", { id: Number(b.dataset.spay), fees: Number(fees) || 0, tenant_id: Number(b.dataset.stenant || 0) || undefined }); toast("Paid " + r.result.net + " " + r.result.unit + " · " + r.result.reference); render(); }
    catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-sapprove]").forEach(b => b.onclick = async () => {
    try { await api("/goip/settle", "POST", { approve: Number(b.dataset.sapprove), tenant_id: Number(b.dataset.stenant || 0) || undefined }); toast("Settlement approved"); render(); }
    catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-srec]").forEach(b => b.onclick = async () => {
    const ref = prompt("External reference (bank statement id)"); if (ref === null) return;
    try { await api("/goip/settle", "POST", { reconcile: Number(b.dataset.srec), external_ref: ref, tenant_id: Number(b.dataset.stenant || 0) || undefined }); toast("Reconciled"); render(); }
    catch (e) { toast(e.message); }
  });
  if ($id("aRun")) $id("aRun").onclick = async () => {
    const out = $id("aOut"); out.textContent = "…";
    try { const r = await api("/goip/attribute", "POST", { owner: gval("aOwner"), model: gval("aModel"), value: Number(gval("aValue")) || 0, commission_rate: Number(gval("aRate")) || 0 }); out.textContent = JSON.stringify(r.result, null, 2); }
    catch (e) { out.textContent = "⚠️ " + e.message; }
  };
  if ($id("iRun")) $id("iRun").onclick = async () => {
    const out = $id("iOut"); out.textContent = "…";
    try { const r = await api("/goip/intelligence/" + gval("iSel")); out.textContent = JSON.stringify(r.result, null, 2); }
    catch (e) { out.textContent = "⚠️ " + e.message; }
  };
}
function wireDefinitions() {
  const $id = i => document.getElementById(i);
  const modal = $id("defModal");
  const V = window.__schemaVocab || {};
  const roleOpts = sel => (V.roles || []).map(r => `<option value="${esc(r.key)}" ${(sel || []).includes(r.key) ? "selected" : ""}>${esc(r.label)}</option>`).join("");
  const typeOpts = sel => (V.fieldTypes || []).map(t => `<option value="${esc(t.key)}" ${t.key === sel ? "selected" : ""}>${esc(t.label)}</option>`).join("");
  const fieldRow = f => `<tr data-frow>
    <td><input data-f="key" value="${esc(f.key || "")}" placeholder="field_key" size="12"></td>
    <td><input data-f="label" value="${esc(f.label || "")}" placeholder="Label" size="14"></td>
    <td><select data-f="type">${typeOpts(f.type || "text")}</select></td>
    <td><input type="checkbox" data-f="required" ${f.required ? "checked" : ""}></td>
    <td><input type="checkbox" data-f="list" ${f.list ? "checked" : ""}></td>
    <td><input data-f="options" value="${esc((f.options || []).join(", "))}" size="14"></td>
    <td><select multiple size="3" data-f="read" title="None selected: follows the type">${roleOpts((f.perm || {}).read)}</select></td>
    <td><select multiple size="3" data-f="write" title="None selected: follows the type">${roleOpts((f.perm || {}).write)}</select></td>
    <td><button class="p-btn sm" type="button" data-fdel>✕</button></td></tr>`;
  const wireRows = () => document.querySelectorAll("[data-fdel]").forEach(b => { b.onclick = () => { const tr = b.closest("tr"); tr.parentNode.removeChild(tr); }; });
  const setAccess = perm => document.querySelectorAll("[data-acc]").forEach(cb => { const [r, a] = cb.dataset.acc.split("|"); const p = perm || {}; cb.checked = (p[a] || (a !== "read" ? p.write : null) || []).includes(r); });
  const openDef = (def, key) => {
    $id("defKey").value = key || ""; $id("defKey").disabled = !!key;
    $id("defLabel").value = def.label || ""; $id("defIcon").value = def.icon || "";
    $id("defExtends").value = def.extends || ""; $id("defExtends").disabled = !!key;
    setAccess(def.perm || (def.extends ? null : { read: ["admin", "platform"], write: ["admin", "platform"] }));
    $id("defFieldRows").innerHTML = (def.fields && def.fields.length ? def.fields : [{ type: "text" }]).map(fieldRow).join("");
    wireRows(); modal.style.display = "block";
  };
  $id("defAddField").onclick = () => { $id("defFieldRows").insertAdjacentHTML("beforeend", fieldRow({ type: "text" })); wireRows(); };
  $id("newDef").onclick = () => { $id("defTitle").textContent = "Define a type or extra fields"; openDef({}, ""); };
  $id("cancelDef").onclick = () => { modal.style.display = "none"; };
  $id("saveDef").onclick = async () => {
    const extendsKey = $id("defExtends").value || undefined;
    const perm = {};
    document.querySelectorAll("[data-acc]").forEach(cb => { if (!cb.checked) return; const [r, a] = cb.dataset.acc.split("|"); (perm[a] = perm[a] || []).push(r); });
    const picked = el => [...el.selectedOptions].map(o => o.value);
    const fields = [...document.querySelectorAll("[data-frow]")].map(tr => {
      const g = k => tr.querySelector(`[data-f="${k}"]`);
      const f = { key: g("key").value.trim(), label: g("label").value.trim(), type: g("type").value, required: g("required").checked, list: g("list").checked };
      const opts = g("options").value.split(",").map(x => x.trim()).filter(Boolean); if (opts.length) f.options = opts;
      const fp = {}; if (picked(g("read")).length) fp.read = picked(g("read")); if (picked(g("write")).length) fp.write = picked(g("write"));
      if (Object.keys(fp).length) f.perm = fp;
      return f;
    }).filter(f => f.key);
    const body = { key: $id("defKey").value.trim() || undefined, label: $id("defLabel").value.trim(), icon: $id("defIcon").value.trim() || undefined, extends: extendsKey, fields };
    if (Object.keys(perm).length) body.perm = perm;
    try { await api("/meta/entity-def", "POST", body); toast("Definition saved"); modal.style.display = "none"; render(); }
    catch (e) { toast(e.message); }
  };
  $$("[data-edit]").forEach(b => b.onclick = async () => {
    const key = b.dataset.edit;
    const row = (await api("/meta/entity-def")).rows.find(r => r.key === key);
    if (!row) return;
    $id("defTitle").textContent = "Edit " + key;
    openDef(JSON.parse(row.def || "{}"), key);
  });
  $$("[data-toggle-entity]").forEach(b => b.onclick = async () => {
    const key = b.dataset.toggleEntity;
    const tenantId = b.dataset.tenant;
    const enabled = b.textContent === '✕';
    try {
      if (enabled) {
        await api(`/meta/entity-def/${key}/disable?tenant_id=${tenantId}`, "POST");
      } else {
        await api(`/meta/entity-def/${key}/enable?tenant_id=${tenantId}`, "POST");
      }
      toast(enabled ? "Entity disabled for store" : "Entity enabled for store");
      render();
    } catch (e) { toast(e.message); }
  });
 }
function wireStudio() {
  /* getElementById is unreliable in the moment right after this view's 1,900-option
     select is parsed (jsdom's id map lags one tick); querySelector sees the live tree
     immediately, so every binding here resolves through it */
  const $ = s => document.querySelector(s);
  if ($("#studioLoad")) $("#studioLoad").onclick = async () => {
    const tenantId = $("#studioTenant").value;
    const entity = $("#studioEntity").value;
    try {
      const { rows } = await api(`/meta/entity/${entity}?tenant_id=${tenantId}`);
      const def = (await api("/meta/entity-def")).rows.find(r => r.key === entity);
      const schema = JSON.parse(def.def || "{}");
      const fields = schema.fields || [];
      const tbody = rows.map(r => {
        const cells = fields.filter(f => f.list).map(f => `<td>${esc(r[f.key] || "")}</td>`).join("");
        return `<tr>${cells}<td><button class="p-btn sm" data-view="${r.id}">View</button></td></tr>`;
      }).join("") || '<tr><td colspan="5" class="p-empty">No data</td></tr>';
      $("#studioBody").innerHTML = `<div class="p-panel"><h3>${esc(schema.label || entity)} Data</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>${fields.filter(f => f.list).map(f => `<th>${esc(f.label)}</th>`).join("")}<th>Actions</th></tr></thead><tbody>${tbody}</tbody></table></div></div>`;
    } catch (e) { toast(e.message); }
  };
}
function wireUCII() {
  const $ = s => document.querySelector(s);
  $$("[data-action]").forEach(b => b.onclick = async () => {
    const action = b.dataset.action;
    try {
      if (action === "newCap") {
        const key = prompt("Capability key (e.g., offer_engine):");
        if (!key) return;
        const name = prompt("Name:", key);
        await api("/ucii/capabilities", "POST", { key, name, category: "custom", status: "active" });
        toast("Capability created"); render();
      } else if (action === "newDomain") {
        const key = prompt("Domain key (e.g., commerce):");
        if (!key) return;
        await api("/ucii/domains", "POST", { key, status: "active" });
        toast("Domain created"); render();
      } else if (action === "newPolicy") {
        const key = prompt("Policy key (e.g., max_discount_limit):");
        if (!key) return;
        const domain = prompt("Domain:", "commerce");
        await api("/ucii/policies", "POST", { key, domain, rule: "{}", status: "active" });
        toast("Policy created"); render();
      } else if (action === "newWorkflow") {
        const key = prompt("Workflow key (e.g., order_fulfillment):");
        if (!key) return;
        const domain = prompt("Domain:", "commerce");
        await api("/ucii/workflows", "POST", { key, domain, trigger: "event", steps: "[]", status: "active" });
        toast("Workflow created"); render();
      } else if (action === "newSchema") {
        const key = prompt("Entity schema key (e.g., customer_extension):");
        if (!key) return;
        const label = prompt("Label:", key);
        await api("/meta/entity-def", "POST", { key, label, icon: "📋", fields: [] });
        toast("Schema created"); render();
      }
    } catch (e) { toast(e.message); }
  });
  
  // Click on capability to configure
  $$("[data-cap]").forEach(b => b.onclick = async () => {
    const capKey = b.dataset.cap;
    try {
      const [cap, config] = await Promise.all([
        api("/ucii/capabilities"),
        api("/ucii/config", "GET", { key: capKey, scope: "platform" })
      ]);
      const capability = cap.capabilities.find(c => c.key === capKey);
      if (!capability) { toast("Capability not found"); return; }
      
      const configData = config.config || {};
      const configStr = JSON.stringify(configData, null, 2);
      
      const configBody = `
        <div class="p-panel"><h3>Configure ${esc(capability.name)}</h3>
          <textarea id="capConfig" rows="12" style="width:100%;font-family:monospace">${esc(configStr)}</textarea>
          <div style="margin-top:10px">
            <button class="p-btn primary" id="saveCapConfig">Save Configuration</button>
            <button class="p-btn" id="cancelCapConfig">Cancel</button>
          </div>
        </div>`;
      
      const modal = document.createElement("div");
      modal.className = "p-modal";
      modal.id = "capConfigModal";
      modal.innerHTML = configBody;
      document.body.appendChild(modal);
      modal.style.display = "block";
      
      document.getElementById("saveCapConfig").onclick = async () => {
        try {
          const newConfig = JSON.parse(document.getElementById("capConfig").value);
          await api("/ucii/config", "POST", { key: capKey, value: newConfig, scope: "platform" });
          toast("Configuration saved");
          modal.remove();
          render();
        } catch (e) {
          alert("Invalid JSON: " + e.message);
        }
      };
      
      document.getElementById("cancelCapConfig").onclick = () => { modal.remove(); };
    } catch (e) { toast(e.message); }
  });
}
/* UCOS Ω∞ Constitution — the two Architecture documents parsed into a canonical registry.
   The console only ever READS the seeded tables; the documents remain the single truth. */
async function vUCOS() {
  const [man, docs, h] = await Promise.all([api("/ucos/manifest"), api("/ucos/docs"), api("/ucos/health").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; })]);
  const stat = k => k.toLocaleString();
  const hc = h || {};
  const badge = hc.ok
    ? '<span class="badge published">healthy</span>'
    : '<span class="badge failed">' + esc(hc.status || "unknown") + '</span>';
  const probs = (hc.problems || []).map(p2 => '<div class="p-tag" style="margin:3px 0">' + esc(p2.severity || "warn") + " · " + esc(p2.code) + " — " + esc(p2.detail || "") + '</div>').join("");
  return `
  <div class="p-panel"><h2>♾️ UCOS Ω∞ · Constitutional Registry</h2>
    <p class="p-tag">Knowledge-Once · Configuration-Over-Code · Registry-First — the Architecture documents are parsed, never transcribed. Every row points back to its source line.</p>
    <div style="display:flex;align-items:center;gap:8px;margin:10px 0;flex-wrap:wrap">
      ${badge}
      <span class="p-tag">sections ${stat((hc.counts || {}).sections || 0)} · articles ${stat((hc.counts || {}).articles || 0)} · concepts ${stat((hc.counts || {}).concepts || 0)} · edges ${stat((hc.counts || {}).edges || 0)}</span>
      <button class="p-btn sm" id="ucosHealthBtn">↻ Health</button>
      <button class="p-btn sm" id="ucosDriftBtn">Drift check</button>
    </div>
    ${probs ? '<div class="p-card" style="padding:10px;margin-bottom:10px">' + probs + '</div>' : ""}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;margin-top:14px">
      ${(docs.documents || []).map(d => `
        <div class="p-card" style="padding:14px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div><b>${esc(d.code)} Ω∞</b><div class="p-tag" style="font-size:12px">${esc(d.kind)}</div></div>
            <span class="badge active">${stat(d.sections + d.articles)} containers</span>
          </div>
          <div style="font-size:13px;margin:8px 0;color:var(--p-fg)">${esc(d.name)}</div>
          <div class="p-tag">📄 ${esc(d.file)} · ${stat(d.lines)} lines</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            <span class="p-tag">Parts ${stat(d.parts)}</span>
            <span class="p-tag">Sections ${stat(d.sections)}</span>
            <span class="p-tag">Articles ${stat(d.articles)}</span>
            <span class="p-tag">Concepts ${stat(d.concepts)}</span>
            <span class="p-tag">Registries ${stat(d.registries)}</span>
          </div>
          <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
            <button class="p-btn sm" data-browse="${esc(d.doc_id)}" data-kind="sections">Sections</button>
            <button class="p-btn sm" data-browse="${esc(d.doc_id)}" data-kind="articles">Articles</button>
            <button class="p-btn sm" data-browse="${esc(d.doc_id)}" data-kind="concepts">Concepts</button>
            <button class="p-btn sm" data-browse="${esc(d.doc_id)}" data-kind="registries">Registries</button>
          </div>
        </div>`).join("")}
    </div>
    <div style="margin-top:16px">
      <h3>🔎 Search the constitution</h3>
        <div style="display:flex;gap:8px">
          <input id="ucosQ" placeholder="e.g. quantum, entitlement, quantity…" class="p-form" style="flex:1;padding:10px 12px;border-radius:10px;border:1px solid var(--p-line);background:var(--p-bg);color:var(--p-text);font-size:13.5px">
          <button class="p-btn primary" id="ucosGo">Search</button>
        </div>
      <div id="ucosResults" style="margin-top:10px"></div>
      <div id="ucosPager" style="margin-top:6px;display:flex;gap:8px;align-items:center"></div>
    </div>
    <div style="margin-top:16px">
      <button class="p-btn" data-action="ucosReparse">↻ Re-parse documents (idempotent)</button>
      <span class="p-tag" style="margin-left:8px">Re-reads the source files; duplicates are prevented by unique keys</span>
    </div>
  </div>`;
}
function wireUCOS() {
  const stat2 = n => Number(n || 0).toLocaleString();
  /* registry list items render as chips, not a raw JSON blob */
  const renderItems = items => (Array.isArray(items) ? items : [])
    .map(i => '<span class="p-tag" style="margin:2px">' + esc(typeof i === "string" ? i : (i && i.name) || JSON.stringify(i)) + '</span>').join(" ");
  /* a page of rows: sections/articles/concepts/registries share this renderer */
  const renderResults = (rows, kind) => {
    const el = document.getElementById("ucosResults");
    if (!el) return;
    if (!rows.length) { el.innerHTML = '<p class="p-tag">No matches.</p>'; return; }
    el.innerHTML = rows.map(r => {
      if (kind === "registries") return '<div class="p-card" style="padding:10px;margin:6px 0;font-size:13px">' +
        '<b>' + esc(r.name) + '</b> <span class="p-tag">' + esc(r.container_name || "") + ' · line ' + stat2(r.line) + '</span>' +
        '<div style="margin-top:5px">' + renderItems(r.items) + '</div></div>';
      return '<div class="p-card" style="padding:10px;margin:6px 0;font-size:13px">' +
        '<b>' + esc(r.name) + '</b> <span class="p-tag">' + esc(kind) + ' · line ' + stat2(r.line) + '</span>' +
        (r.container ? '<div class="p-tag">in ' + esc(r.container) + '</div>' : "") +
        '<button class="p-btn sm" style="margin-left:6px" data-graph="' + esc(r.doc || "") + '" data-gtype="' + esc(kind === "concepts" ? "concept" : "section") + '" data-gid="' + esc(r.qkey || r.key || "") + '" data-gname="' + esc((r.name || "").slice(0, 40)) + '" data-gcontainer="' + esc(r.container || "") + '">⌘ graph</button>' +
        '<button class="p-btn sm" data-ann="' + esc(r.doc || "") + '" data-akind="' + esc(kind === "concepts" ? "concept" : "section") + '" data-akey="' + esc(r.qkey || r.key || "") + '">✎ annotate</button>' +
        '<div class="ucos-ann-list" data-annlist="' + esc(r.doc || "") + '|' + esc(kind === "concepts" ? "concept" : "section") + '|' + esc(r.qkey || r.key || "") + '"></div>' +
        '</div>';
    }).join("");
    wireGraph();
    wireAnnotate();
  };
  /* annotation layer: inline notes per row, plus a composer; the documents stay read-only */
  const wireAnnotate = () => {
    $('[data-annlist]').forEach(el => loadAnnotations(el));
    $('[data-ann]').forEach(b => b.onclick = () => {
      const doc = b.dataset.ann, kind = b.dataset.akind, key = b.dataset.akey;
      const list = document.querySelector('[data-annlist="' + doc + '|' + kind + '|' + key + '"]');
      if (!list) return;
      if (list.dataset.open === '1') { list.dataset.open = '0'; list.innerHTML = ''; return; }
      list.dataset.open = '1';
      const boxId = 'annTxt_' + key.replace(/[^A-Za-z0-9_-]/g, '_');
      list.innerHTML = '<div style="margin-top:6px;padding:8px;border:1px dashed var(--p-line);border-radius:8px">' +
        '<textarea id="' + boxId + '" rows="2" placeholder="Add an operator note (the document itself is never edited)…" style="width:100%;padding:6px;border-radius:6px;border:1px solid var(--p-line);background:var(--p-bg);color:var(--p-text);font-size:12.5px"></textarea>' +
        '<label style="font-size:12px;margin:4px 0;display:inline-block"><input type="checkbox" id="annPin_' + key.replace(/[^A-Za-z0-9_-]/g, '_') + '"> pin to top</label>' +
        '<button class="p-btn sm primary" data-annsave="' + doc + '|' + kind + '|' + key + '">Save</button></div>';
      const save = list.querySelector('[data-annsave]');
      if (save) save.onclick = async () => {
        const txt = (list.querySelector('textarea') || {}).value;
        const pin = !!(list.querySelector('input[type=checkbox]') || {}).checked;
        if (!txt || !txt.trim()) { toast('note is required'); return; }
        try {
          const r = await api('/ucos/' + doc + '/annotations', 'POST', { kind, key, note: txt, pin });
          if (!r.ok) { toast(r.error); return; }
          toast('Annotation saved');
          loadAnnotations(list);
        } catch (e) { toast(e.message); }
      };
    });
  };
  const loadAnnotations = async el => {
    const parts = (el.dataset.annlist || '').split('|');
    if (parts.length < 3) return;
    const doc = parts[0], kind = parts[1], key = parts.slice(2).join('|');
    const wasOpen = el.dataset.open === '1';
    if (!wasOpen) return;
    try {
      const r = await api('/ucos/' + doc + '/annotations', 'GET', { kind, key, limit: 20 });
      el.innerHTML = (r.rows || []).map(a => '<div class="p-card" style="padding:6px 8px;margin:4px 0;font-size:12px">' +
        (a.pin ? '<span class="badge published">pinned</span> ' : '') +
        esc(a.note) + '<span class="p-tag">' + esc(a.created_by || '') + ' · ' + esc((a.updated_at || '').slice(0, 10)) + '</span>' +
        '<button class="p-btn sm danger" data-anndel="' + a.id + '" data-anndoc="' + doc + '" style="margin-left:4px">✕</button></div>').join('') +
        ((r.total || 0) > (r.rows || []).length ? '<div class="p-tag">' + ((r.total) - (r.rows || []).length) + ' more…</div>' : '');
      el.querySelectorAll('[data-anndel]').forEach(d => d.onclick = async () => {
        try { const rr = await api('/ucos/' + d.dataset.anndoc + '/annotations/' + d.dataset.anndel, 'DELETE'); if (!rr.ok) { toast(rr.error); return; } toast('Annotation removed'); loadAnnotations(el); }
        catch (e) { toast(e.message); }
      });
    } catch (e) { /* reads are best-effort; the row still renders */ console.error("[tolerated failure] js/platform.js", e); }
  };
  /* paginated browser: keeps a cursor so Next/Prev walk the real total */
  let cursor = { doc: "", kind: "", offset: 0, limit: 25, part: null, q: null };
  const renderPager = (total, offset, limit) => {
    const el = document.getElementById("ucosPager");
    if (!el) return;
    const pages = Math.ceil(total / limit) || 1;
    const cur = Math.floor(offset / limit) + 1;
    el.innerHTML = '<span class="p-tag">' + stat2(total) + ' rows · page ' + cur + ' / ' + pages + '</span> ' +
      (offset > 0 ? '<button class="p-btn sm" data-pg="prev">← Prev</button>' : "") +
      (offset + limit < total ? '<button class="p-btn sm" data-pg="next">Next →</button>' : "");
    el.querySelectorAll("[data-pg]").forEach(b => b.onclick = () => loadPage(b.dataset.pg === "next" ? cursor.offset + cursor.limit : Math.max(0, cursor.offset - cursor.limit)));
  };
  const loadPage = async offset => {
    const c = cursor;
    try {
      const params = { limit: c.limit, offset: offset == null ? c.offset : offset };
      if (c.part != null) params.part = c.part;
      if (c.q) params.q = c.q;
      const r = await api(`/ucos/${c.doc}/${c.kind}`, "GET", params);
      c.offset = offset == null ? c.offset : offset;
      const rows = r[c.kind] || [];
      renderResults(rows.map(x => Object.assign({ doc: c.doc }, x, { name: x.name || x.label || x.qkey, container: x.container_name || x.container || x.title || "" })), c.kind);
      renderPager(Number(r.total || rows.length), Number(r.offset || 0), Number(r.limit || c.limit));
    } catch (e) { toast(e.message); }
  };
  $$("[data-browse]").forEach(b => b.onclick = () => {
    cursor = { doc: b.dataset.browse, kind: b.dataset.kind, offset: 0, limit: 25, part: null, q: null };
    loadPage(0);
  });
  const go = async () => {
    const q = (document.getElementById("ucosQ") || {}).value;
    if (!q) return;
    try { const r = await api("/ucos/search", "GET", { q, limit: 30 }); renderResults(r.results || [], "search"); }
    catch (e) { toast(e.message); }
  };
  const btn = document.getElementById("ucosGo");
  if (btn) btn.onclick = go;
  const inp = document.getElementById("ucosQ");
  if (inp) inp.onkeydown = e => { if (e.key === "Enter") go(); };
  $$("[data-action='ucosReparse']").forEach(b => b.onclick = async () => {
    try { const r = await api("/ucos/reparse", "POST", {}); toast(`Re-parsed: ${r.stats.sections} sections, ${r.stats.concepts} concepts, ${r.stats.edges} edges`); render(); }
    catch (e) { toast(e.message); }
  });
  const hb = document.getElementById("ucosHealthBtn");
  if (hb) hb.onclick = () => render();
  const dbtn = document.getElementById("ucosDriftBtn");
  if (dbtn) dbtn.onclick = async () => {
    try { const r = await api("/ucos/drift", "GET", {}); toast(r.drifted ? "⚠ " + r.message : "✓ " + r.message); }
    catch (e) { toast(e.message); }
  };
  /* graph explorer: a node and its immediate neighbourhood as radial SVG */
  const wireGraph = () => {
    $$("[data-graph]").forEach(b => b.onclick = async () => {
      const doc = b.dataset.graph, type = b.dataset.gtype, id = b.dataset.gid;
      if (!doc || !id) return;
      try {
        const r = await api(`/ucos/${doc}/neighbours`, "GET", { type, id, limit: 60 });
        drawGraph(doc, type, id, b.dataset.gname || id, b.dataset.gcontainer || "", r);
      } catch (e) { toast(e.message); }
    });
  };
  const drawGraph = (doc, type, id, name, container, r) => {
    const el = document.getElementById("ucosResults");
    if (!el) return;
    const edges = r.edges || [], names = r.names || {};
    const cx = 220, cy = 180, R = 120;
    const label = (t, i2) => names[t + "|" + i2] || i2;
    const pts = edges.map((e, i2) => {
      const isSrc = e.source_type === type && String(e.source_id) === String(id);
      const other = isSrc ? { t: e.target_type, id: e.target_id, rel: e.rel } : { t: e.source_type, id: e.source_id, rel: e.rel };
      const ang = (i2 / Math.max(1, edges.length)) * Math.PI * 2 - Math.PI / 2;
      return { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang), t: other.t, id: other.id, rel: other.rel, name: label(other.t, other.id) };
    });
    el.innerHTML = '<div class="p-card" style="padding:12px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center"><b>⌘ Knowledge graph · ' + esc(name) + '</b>' +
      '<button class="p-btn sm" id="ucosGraphClose">close</button></div>' +
      '<div class="p-tag">' + esc(type) + ' · ' + esc(container || doc) + ' · ' + edges.length + ' edge(s)</div>' +
      '<svg viewBox="0 0 440 360" style="width:100%;max-width:560px;margin-top:8px">' +
      pts.map(p2 => '<line x1="' + cx + '" y1="' + cy + '" x2="' + (+p2.x.toFixed(1)) + '" y2="' + (+p2.y.toFixed(1)) + '" stroke="var(--p-line)" stroke-width="1"/>').join("") +
      pts.map(p2 => '<g data-node="' + esc(p2.t + "|" + p2.id) + '" style="cursor:pointer"><circle cx="' + (+p2.x.toFixed(1)) + '" cy="' + (+p2.y.toFixed(1)) + '" r="5" fill="' + (p2.t === "concept" ? "#6b8cff" : p2.t === "section" ? "#37b24d" : "#868e96") + '"/><text x="' + (+p2.x.toFixed(1)) + '" y="' + (+p2.y.toFixed(1) - 9) + '" font-size="9" text-anchor="middle" fill="var(--p-text)">' + esc((p2.name || p2.id || "").slice(0, 26)) + '</text></g>').join("") +
      '<circle cx="' + cx + '" cy="' + cy + '" r="9" fill="var(--p-accent)"/><text x="' + cx + '" y="' + (cy - 14) + '" font-size="10" font-weight="bold" text-anchor="middle" fill="var(--p-text)">' + esc((name || id).slice(0, 30)) + '</text>' +
      '</svg></div>';
    const cl = document.getElementById("ucosGraphClose");
    if (cl) cl.onclick = () => { el.innerHTML = ""; };
    el.querySelectorAll("[data-node]").forEach(g => g.onclick = () => {
      const parts = g.dataset.node.split("|");
      const t = parts[0], nid = parts.slice(1).join("|");
      if (!t || !nid) return;
      api(`/ucos/${doc}/neighbours`, "GET", { type: t, id: nid, limit: 60 })
        .then(rr => drawGraph(doc, t, nid, names[t + "|" + nid] || nid, "", rr))
        .catch(e2 => toast(e2.message));
    });
  };
}

/* UCOS Registry Browser wire functions — read-only views, minimal wiring */
function wireUcosDomains() {
  $$("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
}
function wireUcosPrimitives() {
  $$("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
}
function wireUcosTerms() {
  $$("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
}
function wireUcosAlignment() {
  $$("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
}
function wireUcosRegistry() {
  $$("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
}

/* Universes — every universe the corpus declares, instantiated as a live, data-defined
   entity. Coverage is the measurable answer to "is everything implemented?" */
const stat2 = n => Number(n || 0).toLocaleString();
async function vUniverses() {
  const d = await api("/ucos/universes");
  const st = d.stats || {};
  const cov = st.coverage || 0;
  const badge = cov === 100 ? '<span class="badge published">100% instantiated</span>'
    : '<span class="badge failed">' + cov + '% instantiated</span>';
  const rows = (d.universes || []).map(u => `
    <tr>
      <td><b>${esc(u.name)}</b><div class="p-tag" style="font-size:11px">${esc(u.entity_key)}</div></td>
      <td>${esc(u.source_doc)}:${u.source_line || "?"}</td>
      <td>${stat2(u.concepts || 0)}</td>
      <td>${stat2(u.records || 0)}</td>
      <td><span class="badge ${u.lifecycle === "canonical" ? "active" : "failed"}">${esc(u.lifecycle || "—")}</span></td>
      <td style="text-align:right;white-space:nowrap">
        <button class="p-btn sm" data-uv="${esc(u.entity_key)}">Records</button>
        <button class="p-btn sm primary" data-uvpub="${esc(u.entity_key)}">→ Storefront</button>
        ${u.records ? '<button class="p-btn sm danger" data-uvwd="' + esc(u.entity_key) + '">Withdraw</button>' : ""}
      </td>
    </tr>`).join("");
  /* activation publishes into ONE store's catalog — the platform console must say which.
     No silent default: the selector remembers the operator's choice and the actions read it. */
  if (!window.__tenantId && P.tenants.length) window.__tenantId = P.tenants[0].id;
  const tidOpts = P.tenants.map(t => `<option value="${t.id}" ${Number(window.__tenantId) === t.id ? "selected" : ""}>${esc(t.name)} (${esc(t.slug)})</option>`).join("");
  return `
  <div class="p-panel"><h2>🧬 Universes · instantiated from the constitution</h2>
    <p class="p-tag">Each universe the Architecture documents declare is registered as a foundation and instantiated as a live, data-defined entity — zero per-universe code (Article 4.2). Fields are derived from the corpus itself.</p>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap">
      ${badge}
      <span class="p-tag">${stat2(st.declared || 0)} declared · ${stat2(st.instantiated || 0)} instantiated · ${stat2(st.live || 0)} canonical · ${stat2(st.records || 0)} records created</span>
      <label class="p-tag" style="display:flex;align-items:center;gap:6px">Target store
        <select id="uvTenant" style="min-width:170px">${tidOpts}</select>
      </label>
      <button class="p-btn sm" id="uvRefresh">↻ Re-instantiate</button>
      <button class="p-btn sm primary" id="uvActivateAll">⚡ Activate all → storefront</button>
    </div>
    <div style="max-height:60vh;overflow:auto;border:1px solid var(--p-line);border-radius:10px">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="text-align:left;color:var(--p-fg)"><th style="padding:8px">Universe</th><th>Source</th><th>Concepts</th><th>Records</th><th>Lifecycle</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="p-tag">No universes instantiated yet — run Re-instantiate.</td></tr>'}</tbody>
      </table>
    </div>
  </div>`;
}
function wireUniverses() {
  /* the target store is the operator's explicit choice — never a hardcoded tenant. The
     selector is the single source; every activation/publish/withdraw reads it here. */
  const sel = document.getElementById("uvTenant");
  if (sel) { sel.onchange = () => { window.__tenantId = Number(sel.value); }; window.__tenantId = Number(sel.value); }
  const target = () => { const t = Number(window.__tenantId); if (!t) { toast("Select a target store first"); return null; } return t; };
  const refresh = document.getElementById("uvRefresh");
  if (refresh) refresh.onclick = async () => {
    try {
      const r = await api("/ucos/universes/instantiate", "POST", {});
      toast((r.stats && r.stats.coverage === 100) ? "All " + stat2(r.stats.instantiated) + " universes instantiated" : "Instantiated " + r.instantiated + " of " + r.discovered);
      render();
    } catch (e) { toast(e.message); }
  };
  /* ACTIVATE ALL: materialize every universe's canonical offering and publish it into the
     selected tenant's catalog, so the whole constitution becomes shopper-
     transactable in one action. Bounded and idempotent — a warm pass skips what is
     already on the shelf. */
  const actAll = document.getElementById("uvActivateAll");
  if (actAll) actAll.onclick = async () => {
    const tid = target(); if (tid === null) return;
    if (!confirm("Publish a canonical offering for every universe into this store's catalog? Existing records are kept; already-published universes are skipped.")) return;
    try {
      const r = await api("/ucos/catalog/activate?tenant_id=" + tid, "POST", { limit: 250 });
      if (r.ok) toast("Activated " + stat2(r.activated) + " universes · " + stat2(r.published) + " offerings published" + (r.remaining ? " · " + stat2(r.remaining) + " remain (activate again)" : " · complete"));
      else toast("Activated " + stat2(r.activated) + " · " + stat2(r.failed) + " failed");
      render();
    } catch (e) { toast(e.message); }
  };
  /* publish a universe's records into the selected tenant's storefront — the record
     becomes shopper-transactable through the standard catalog/cart/checkout path */
  /* open this universe's records in the Data Studio, pre-selected and auto-loaded —
     the Studio is the console's record browser; the definitions view only lists shapes */
  document.querySelectorAll("[data-uv]").forEach(b => b.onclick = () => {
    window.__entityJump = b.dataset.uv;
    view = "studio";
    render();
  });
  document.querySelectorAll("[data-uvpub]").forEach(b => b.onclick = async () => {
    const tid = target(); if (tid === null) return;
    const key = b.dataset.uvpub;
    try {
      /* activate, not just publish: if the universe has no offering yet, its canonical
         one is materialized first, so the button is never a silent no-op */
      const r = await api("/ucos/catalog/" + key + "/activate?tenant_id=" + tid, "POST", {});
      toast(r.ok ? "Published " + r.published + " record(s) to the storefront" + (r.materialized ? " (canonical offering created)" : "") : (r.error || "publish failed"));
      render();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-uvwd]").forEach(b => b.onclick = async () => {
    const tid = target(); if (tid === null) return;
    const key = b.dataset.uvwd;
    try {
      const r = await api("/ucos/catalog/" + key + "/withdraw?tenant_id=" + tid, "POST", {});
      toast(r.ok ? "Withdrew " + r.removed + " record(s) from the storefront" : (r.error || "withdraw failed"));
      render();
    } catch (e) { toast(e.message); }
  });
}
/* Foundations — the UCOS Article 2-8 registry: canonical form, five graphs,
   lifecycle, admission rules and the append-only audit ledger. */
async function vFoundations() {
  const [man, v] = await Promise.all([api("/ucos/foundations/manifest"), api("/ucos/foundations/verify").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; })]);
  const byU = man.byUniverse || [];
  const byL = man.byLifecycle || {};
  const checkRow = (label, ok2) => `<div class="p-tag" style="margin:3px 0">${ok2 ? "✓" : "✗"} ${esc(label)}</div>`;
  return `
  <div class="p-panel"><h2>🏛️ Foundations · the operational registry</h2>
    <p class="p-tag">Architecture3 Articles 2-8, executed: canonical form, the five graphs, admission, lifecycle and the audit ledger — all enforced in code.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;align-items:center">
      <span class="badge ${(v && v.ok) ? "published" : "failed"}">${(v && v.ok) ? "all invariants hold" : "invariant violations"}</span>
      <span class="p-tag">${stat2((man.populations || {}).foundations || 0)} foundations · ${stat2((man.populations || {}).dependencies || 0)} dependency edges</span>
      <button class="p-btn sm" id="fdVerify">↻ Verify invariants</button>
      <button class="p-btn sm" id="fdLedger">Audit ledger</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">
      <div class="p-card" style="padding:12px">
        <b>Article 3.2 / 8.2 invariants</b>
        <div style="margin-top:6px">
          ${v ? ["identitiesUnique", "dependenciesResolve", "acyclic", "noOrphans"].map(k => checkRow(k + " — " + (v.checks[k] ? "ok" : "VIOLATED"), v.checks[k])).join("") : '<div class="p-tag">unavailable</div>'}
        </div>
      </div>
      <div class="p-card" style="padding:12px">
        <b>Article 5.1 lifecycle</b>
        <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
          ${man.lifecycle.map(s => '<span class="p-tag">' + esc(s) + " " + stat2(byL[s] || 0) + '</span>').join("")}
        </div>
      </div>
      <div class="p-card" style="padding:12px">
        <b>Article 3.1 graphs</b>
        <div style="margin-top:6px">${Object.entries(man.graphs || {}).map(([k, d]) => '<div class="p-tag" style="margin:3px 0">' + esc(k) + " — " + esc(d) + '</div>').join("")}</div>
      </div>
    </div>
    <h3 style="margin-top:16px">Largest universes</h3>
    <div style="max-height:34vh;overflow:auto;border:1px solid var(--p-line);border-radius:10px">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="text-align:left"><th style="padding:8px">Universe</th><th>Foundations</th></tr></thead>
        <tbody>${byU.slice(0, 40).map(u => `<tr><td style="padding:6px 8px">${esc(u.universe || "(universe)")}</td><td>${stat2(u.n)}</td></tr>`).join("") || '<tr><td class="p-tag">none</td></tr>'}</tbody>
      </table>
    </div>
  </div>`;
}
function wireFoundations() {
  const verify = document.getElementById("fdVerify");
  if (verify) verify.onclick = async () => { try { const r = await api("/ucos/foundations/verify"); toast(r.ok ? "Invariants hold · " + stat2(r.populations.foundations) + " foundations" : "VIOLATIONS: " + JSON.stringify(r.violations)); render(); } catch (e) { toast(e.message); } };
  const ledger = document.getElementById("fdLedger");
  if (ledger) ledger.onclick = async () => {
    try {
      const r = await api("/ucos/foundations/ledger?limit=60");
      const evs = (r.events || []).map(e => `<tr><td style="padding:6px 8px">${esc(e.at || "")}</td><td><b>${esc(e.event)}</b></td><td>${esc(e.foundation)}</td></tr>`).join("");
      alert("Append-only audit ledger (Article 6)\n\n" + (r.events || []).slice(0, 20).map(e => e.at + "  " + e.event + "  " + e.foundation).join("\n"));
    } catch (e) { toast(e.message); }
  };
}
/* Traceability — where is each corpus declaration implemented? The matrix at a
   glance, and a per-key trace through every runtime layer. */
let trKey = "";
async function vTrace() {
  const m = await api("/ucos/matrix");
  const t = trKey ? await api("/ucos/trace?key=" + encodeURIComponent(trKey)).catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; }) : null;
  const docRows = (m.perDocument || []).map(d => `<tr><td><b>${esc(d.doc)}</b></td><td class="p-tag">${esc(d.file)}</td><td class="num">${stat2(d.concepts)}</td><td class="num">${stat2(d.foundations)}</td><td class="num">${stat2(d.universes)}</td><td class="num">${d.conceptCoverage}%</td></tr>`).join("");
  const layerRow = l => `<tr><td style="padding:6px 8px">${l.present ? "✓" : "✗"}</td><td><b>${esc(l.layer)}</b></td><td class="num">${stat2(l.n)}</td>
    <td class="p-tag" style="max-width:420px;word-break:break-word">${esc(JSON.stringify(l.artifacts).slice(0, 300))}</td></tr>`;
  return `
  <div class="p-panel"><h2>🧭 Traceability · corpus → runtime</h2>
    <p class="p-tag">Every declaration maps to runtime artifacts: registry concept → foundation → universe → live entity → records → catalog projection → API → console. Absent layers are reported, not hidden.</p>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap">
      <span class="badge published">${stat2((m.corpus || {}).concepts || 0)} concepts · ${stat2((m.corpus || {}).documents || 0)} documents</span>
      <span class="badge published">${stat2((m.implementation || {}).universes || 0)} universes · ${stat2((m.implementation || {}).liveEntities || 0)} live entities</span>
      <span class="badge ${((m.implementation || {}).catalogProjections || 0) ? "published" : "draft"}">${stat2((m.implementation || {}).catalogProjections || 0)} catalog projections</span>
    </div>
    <div class="p-scroll-x" style="margin-bottom:14px"><table class="p-table"><thead><tr><th>Doc</th><th>File</th><th>Concepts</th><th>Foundations</th><th>Universes</th><th>Concept→foundation</th></tr></thead>
      <tbody>${docRows || '<tr><td colspan="6" class="p-empty">no documents</td></tr>'}</tbody></table></div>
    ${(m.notes || []).map(x2 => `<p class="p-tag" style="margin:2px 0">· ${esc(x2)}</p>`).join("")}
    <h3 style="margin-top:16px">Trace a key</h3>
    <div style="display:flex;gap:8px;margin:8px 0">
      <input id="trKey" value="${esc(trKey)}" placeholder="e.g. Insurance, uv_streaming_product, Streaming Product" style="flex:1;padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)">
      <button class="p-btn primary sm" id="trGo">Trace</button>
    </div>
    ${t ? `<p style="margin:6px 0"><b>${esc(t.key)}</b> — ${esc(t.verdict)}</p>
      <div class="p-scroll-x"><table class="p-table"><thead><tr><th></th><th>Layer</th><th>n</th><th>Artifacts</th></tr></thead>
      <tbody>${(t.layers || []).map(layerRow).join("")}</tbody></table></div>`
      : '<p class="p-tag">Enter a key to see every runtime layer it resolves to.</p>'}
  </div>`;
}
function wireTrace() {
  const go = document.getElementById("trGo");
  if (go) go.onclick = () => { trKey = document.getElementById("trKey").value.trim(); render(); };
  const inp = document.getElementById("trKey");
  if (inp) inp.onkeydown = e => { if (e.key === "Enter") { trKey = inp.value.trim(); render(); } };
}
/* Domains — every universe's records move through the corpus's own state machine
   (UCOS 5.1 states + 5.2 rules, UMQSOCR Art. 10 components). Rendered as a board:
   one column per state, records advance by rule-gated transitions. Zero per-domain
   code — the machine is derived from the constitution for all 1,877 universes. */
let dmKey = "";
async function vDomains() {
  const all = await api("/ucos/domains");
  const list = all.domains || [];
  if (!dmKey && list.length) dmKey = list[0].entityKey;
  const d = dmKey ? await api("/ucos/domain/" + encodeURIComponent(dmKey)).catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; }) : null;
  const cols = (d ? d.states : []).map(st => {
    const n = (d && d.byState && d.byState[st]) || 0;
    return `<div style="flex:1;min-width:110px;background:var(--p-bg);border:1px solid var(--p-line);border-radius:10px;padding:8px">
      <div style="font-size:12px;font-weight:600;color:var(--p-fg)">${esc(st)}</div>
      <div style="font-size:20px;font-weight:700;margin:4px 0;color:var(--p-fg)">${n}</div>
      <div style="height:4px;border-radius:2px;background:var(--p-line);overflow:hidden"><div style="height:100%;width:${d && d.records ? Math.min(100, Math.round(n / d.records * 100)) : 0}%;background:var(--p-accent)"></div></div>
    </div>`;
  }).join("");
  const recRows = d ? (d.records_ || []) : [];
  return `
  <div class="p-panel"><h2>🔀 Domains · corpus-declared state machines</h2>
    <p class="p-tag">Each universe is a domain: its records advance through the lifecycle the constitution declares — states (UCOS 5.1), rules (5.2), and the Art. 10 transition grammar. Transitions are refused unless the rule holds, and every move is append-audited (Art. 6). No per-domain code.</p>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap">
      <select id="dmSel" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);max-width:340px">
        ${list.map(x => `<option value="${esc(x.entityKey)}" ${x.entityKey === dmKey ? "selected" : ""}>${esc(x.universe)} · ${x.records} records</option>`).join("")}
      </select>
      <span class="p-tag">${d ? stat2(d.records) + " records · " + stat2(d.transitions) + " transitions logged" : ""}</span>
      <span class="p-tag">source ${d ? esc(d.source) : "—"}</span>
    </div>
    <div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:8px">${cols || '<div class="p-empty">No universe selected</div>'}</div>
    <h3 style="margin-top:12px">Records</h3>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Record</th><th>State</th><th>Next transition</th><th>Rule</th><th></th></tr></thead>
    <tbody>${recRows.length ? recRows.map(r => {
      const av = r.available ? r.available[0] : null;
      return `<tr><td><b>${esc(r.name)}</b><div class="p-tag" style="font-size:11px">#${r.id}</div></td>
        <td><span class="badge ${esc(String(r.status || d.states[0]).toLowerCase())}">${esc(r.status || d.states[0])}</span></td>
        <td class="p-tag">${av ? esc(av.from) + " → " + esc(av.to) : "terminal"}</td>
        <td class="p-tag">${av && av.blocked ? '<span style="color:var(--p-red)">⛔ ' + esc(av.blocked) + '</span>' : (av && av.condition ? '<span style="color:var(--p-green)">✓ ' + esc(av.condition) + '</span>' : "—")}</td>
        <td>${av ? `<button class="p-btn sm ${av.blocked ? "" : "primary"}" data-dmfire="${r.id}">${av.blocked ? "Blocked" : "Advance"}</button>` : ""}</td></tr>`;
    }).join("") : '<tr><td colspan="5" class="p-empty">No records yet — create some in the Data Studio, or activate the universe.</td></tr>'}</tbody></table></div>
    <p class="p-tag" style="margin-top:10px">Transition grammar (UMQSOCR Art. 10): ${d ? d.grammar.map(g => "<code>" + esc(g) + "</code>").join(" · ") : ""}</p>
  </div>`;
}
function wireDomains() {
  const sel = document.getElementById("dmSel");
  if (sel) sel.onchange = () => { dmKey = sel.value; render(); };
  document.querySelectorAll("[data-dmfire]").forEach(b => b.onclick = async () => {
    const rid = b.dataset.dmfire;
    try {
      const r = await api("/ucos/domain/" + encodeURIComponent(dmKey) + "/fire", "POST", { record_id: Number(rid) });
      if (r.ok) toast((r.from || "") + " → " + (r.to || "") + (r.rule ? "  [" + r.rule + "]" : ""));
      else toast(r.error || "transition refused");
      render();
    } catch (e) { toast(e.message); }
  });
}
async function vRuntime() {
  const d = await api("/platform/runtime"); const [eNv, fL, cl] = await Promise.all([api("/platform/environments"), api("/platform/flags"), api("/platform/cluster").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; })]);
  const rt = d.runtime, cat = d.catalog, active = d.active;
  const concerns = Object.keys(cat.catalog);
  const envRows = (eNv.environments || []).map(e => `<tr><td><b>${esc(e.label)}</b>${e.active ? ' <span class="badge published">ACTIVE</span>' : ""}<br><code>${esc(e.name)}</code></td><td>${esc(e.region || "—")}</td><td class="p-tag">${e.tenants && e.tenants.length ? e.tenants.join(",") : "base"}</td><td>${(e.flags || []).length ? e.flags.map(f => `<code>${esc(f)}</code>`).join(" ") : "—"}</td><td class="p-tag">${Object.entries(e.runtime || {}).map(([k, v]) => `${k}:${v.driver}`).join(" ") || "defaults"}</td>
    <td style="text-align:right;white-space:nowrap"><button class="p-btn sm primary" data-envact="${esc(e.name)}">Activate</button> <button class="p-btn sm" data-envedit="${esc(e.name)}">Edit</button> <button class="p-btn sm danger" data-envdel="${esc(e.name)}">✕</button></td></tr>`).join("");
  const flagRows = Object.entries(fL.flags || {}).map(([k, f]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(f.description || "")}</td><td><span class="badge ${f.default ? "published" : "draft"}">${f.default ? "on" : "off"}</span></td><td class="num">${f.rollout}%</td><td><button class="p-btn sm" data-flagedit="${esc(k)}" data-r="${f.rollout}" data-d="${f.default ? 1 : 0}">edit</button> <button class="p-btn sm danger" data-flagdel="${esc(k)}">✕</button></td></tr>`).join("");
  return `<div class="p-panel"><h2>🧩 Runtime · Infra</h2>
    <p style="color:var(--p-muted);font-size:13px;margin:0 0 12px">Every backend is a <b>config choice</b>. Define unlimited <b>named environments</b> (bundles of driver choices + secrets + feature flags), activate one to swap the whole topology, or set <code>LX_ENV=prod</code> at boot.</p>
    ${d.offline ? '<p class="badge processing" style="display:inline-block;padding:6px 10px;border-radius:8px;margin-bottom:8px">LX_OFFLINE=1 — outbound forced to simulated</p>' : ""}
    ${cl ? `<h3>Servers</h3><p class="p-tag">The servers sharing this database. Jobs on a clock run on one of them per period; a change one server makes to settings, the search index, the keyring or the drivers reaches the others within seconds.${cl.versions.length > 1 ? ` <b>${cl.versions.length} versions are running — finish the rollout.</b>` : ""}</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Server</th><th>Version</th><th>Started</th><th>Last heard</th></tr></thead><tbody>${cl.nodes.map(n => `<tr><td><code>${esc(n.id)}</code>${n.self ? ` <span class="badge published">${esc("this one")}</span>` : ""}</td><td><code>${esc(n.version)}</code></td><td>${esc(n.startedAt.slice(0, 19).replace("T", " "))}</td><td>${esc(n.seenAt.slice(11, 19))}</td></tr>`).join("")}</tbody></table></div>
    ${cl.leases.length ? `<p class="p-tag">Held now: ${cl.leases.map(l => `<code>${esc(l.name)}</code> by ${esc(l.holder.split(":").slice(0, 2).join(":"))}`).join(" · ")}</p>` : ""}` : ""}
    <h3>Environments</h3>
    ${envRows ? `<div class="p-scroll-x"><table class="p-table"><thead><tr><th>Environment</th><th>Region</th><th>Tenants</th><th>Flags</th><th>Runtime overlay</th><th></th></tr></thead><tbody>${envRows}</tbody></table></div>` : '<p class="p-tag">No environments yet — the base runtime below is active.</p>'}
    <div class="p-panel" style="margin-top:10px"><b>New environment</b>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-top:6px">
        <label><span>Name</span><input id="envName" placeholder="prod-eu"></label>
        <label><span>Region</span><input id="envRegion" placeholder="eu-west-1"></label>
        <label><span>Tenant ids (CSV)</span><input id="envTenants" placeholder="1,4"></label>
        <button class="p-btn sm primary" id="envCreate">Create</button>
        <button class="p-btn sm" id="envExport">Export JSON</button>
        <label style="font-size:12px"><span>Import (JSON)</span><input type="file" id="envImportFile" accept="application/json" style="display:inline-block"></label>
      </div></div>
    <h3 style="margin-top:16px">Feature flags</h3>
    ${flagRows ? `<table class="p-table"><thead><tr><th>Flag</th><th>What</th><th>Default</th><th class="num">Rollout</th><th></th></tr></thead><tbody>${flagRows}</tbody></table>` : '<p class="p-tag">No flags.</p>'}
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin-top:6px"><label><span>New flag</span><input id="flagName" placeholder="checkout.upsells"></label><label><span>Rollout %</span><input id="flagRollout" type="number" value="0" min="0" max="100"></label><label><span>Default on</span><input id="flagDefault" type="checkbox"></label><button class="p-btn sm primary" id="flagSave">Add</button></div>
    <h3 style="margin-top:16px">Base runtime (active now)</h3>
    <table class="p-table"><thead><tr><th>Concern</th><th>Default</th><th>Active</th><th>Driver</th><th>Connection</th></tr></thead><tbody>
      ${concerns.map(k => { const c = cat.catalog[k], cur = rt[k], kinds = c.drivers.map(dr => `<option ${dr === cur.driver ? "selected" : ""}>${dr}</option>`).join(""); const fields = cat.driverFields[cur.driver] || []; const params = cur.params || {}; const inp = fields.map(f => `<label style="display:block;font-size:11px"><span>${esc(f.label)}</span><input data-rtp="${k}.${f.key}" type="${f.secret ? "password" : "text"}" value="${esc(f.secret ? "••••" : (params[f.key] || ""))}" placeholder="${esc(f.key)}"></label>`).join("") || '<span class="p-tag">none</span>'; return `<tr><td><b>${esc(c.label)}</b><br><code>${k}</code></td><td><code>${c.default}</code></td><td><span class="p-tag">${esc(active[k] || cur.driver)}</span></td><td><select data-rt="${k}">${kinds}</select></td><td>${inp}</td></tr>`; }).join("")}
    </tbody></table>
    <div style="margin-top:12px"><button class="p-btn primary sm" id="rtSave">Apply base runtime</button> <button class="p-btn sm" id="rtTest">Test connections</button> <span id="rtTestOut" class="p-tag"></span></div></div>
    <div class="p-panel"><h2>🐘 Database (Postgres cutover)</h2>
      <p style="color:var(--p-muted);font-size:13px;margin:0 0 10px">Set driver <b>postgres</b> + connection string above and save, then dry-run / verify / apply. SQLite is the default; nothing changes until you switch.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="p-btn sm" id="dbPing">Test connection</button><button class="p-btn sm" id="dbDry">Dry-run migration</button><button class="p-btn sm primary" id="dbApply">Apply migration</button><button class="p-btn sm danger" id="dbBack">Revert to SQLite</button></div>
      <pre id="dbOut" style="background:#0b0d12;color:#cfe;padding:10px;border-radius:10px;font-size:12px;max-height:220px;overflow:auto">Status loading…</pre>
      <h3 style="margin-top:12px">Regions &amp; Edge / CDN</h3><div id="regWrap" class="p-tag">loading…</div>
    </div>`;
}
function wireRuntime() {
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const baseBody = () => { const body = {}; $$("[data-rt]").forEach(sel => { body[sel.dataset.rt] = { driver: sel.value }; }); $$("[data-rtp]").forEach(inp => { const [k, field] = inp.dataset.rtp.split("."); body[k] = body[k] || {}; body[k].params = body[k].params || {}; if (inp.value && !inp.value.startsWith("••••")) body[k].params[field] = inp.value; }); return body; };
  const save = async () => { try { await api("/platform/runtime", "PUT", baseBody()); toast("Base runtime applied"); render(); } catch (e) { toast(e.message); } };
  if ($("#rtSave")) $("#rtSave").onclick = save;
  if ($("#rtTest")) $("#rtTest").onclick = async () => { const out = []; for (const c of ["cache", "ratelimit", "queue", "storage", "db"]) { try { const r = await api("/platform/runtime/test", "POST", { concern: c }); out.push(c + "=" + (r.ok ? "ok" : "FAIL") + (r.error ? ":" + r.error : "")); } catch (e) { out.push(c + "=err"); } } $("#rtTestOut").textContent = out.join(" · "); };
  const dbLog = obj => { const el = document.getElementById("dbOut"); if (el) el.textContent = JSON.stringify(obj, null, 1).slice(0, 4000); };
  (async () => { try { dbLog(await api("/platform/db")); } catch (e) { dbLog({ error: e.message }); } })();
  if ($("#dbPing")) $("#dbPing").onclick = async () => { try { dbLog(await api("/platform/db/ping", "POST", {})); } catch (e) { dbLog({ error: e.message }); } };
  if ($("#dbDry")) $("#dbDry").onclick = async () => { try { dbLog(await api("/platform/db/apply", "POST", { dryRun: true })); } catch (e) { dbLog({ error: e.message }); } };
  if ($("#dbApply")) $("#dbApply").onclick = async () => { if (!confirm("Apply migration to the configured Postgres? Runs DDL + data copy.")) return; try { dbLog(await api("/platform/db/apply", "POST", {})); } catch (e) { dbLog({ error: e.message }); } };
  if ($("#dbBack")) $("#dbBack").onclick = async () => { try { await api("/platform/db/switch", "POST", { driver: "sqlite" }); toast("Reverted to SQLite"); render(); } catch (e) { toast(e.message); } };
  let REG = { list: [], cdn: "" };
  const renderReg = () => { const el = document.getElementById("regWrap"); if (!el) return; el.innerHTML = `${REG.list.map((r, i) => `<span class="p-tag"><input data-regk="${i}" value="${esc(r.key)}" size="8"> <input data-regl="${i}" value="${esc(r.label)}" size="10"> <button class="p-btn sm danger" data-regdel="${i}">✕</button></span>`).join(" ")}<div style="margin-top:6px"><label>CDN base URL <input id="cdn" value="${esc(REG.cdn || "")}" placeholder="https://cdn.example (blank = off)" style="min-width:280px"></label> <button class="p-btn sm" id="regAdd">+ region</button> <button class="p-btn sm primary" id="regSave">Save regions</button></div>`; };
  (async () => { try { REG = await api("/platform/regions"); renderReg(); } catch (e) { const el = document.getElementById("regWrap"); if (el) el.textContent = "regions error: " + e.message; } })();
  const regWrap = document.getElementById("regWrap"); if (regWrap) regWrap.onclick = e => {
    if (e.target.id === "regAdd") { REG.list.push({ key: "", label: "" }); renderReg(); }
    else if (e.target.dataset && e.target.dataset.regdel) { REG.list.splice(Number(e.target.dataset.regdel), 1); renderReg(); }
    else if (e.target.id === "regSave") { document.querySelectorAll("[data-regk]").forEach(x => { REG.list[Number(x.dataset.regk)] = REG.list[Number(x.dataset.regk)] || {}; REG.list[Number(x.dataset.regk)].key = x.value; }); document.querySelectorAll("[data-regl]").forEach(x => { REG.list[Number(x.dataset.regl)].label = x.value; }); REG.cdn = (document.getElementById("cdn") || {}).value || ""; api("/platform/regions", "PUT", REG).then(() => toast("Regions saved")).catch(er => toast(er.message)); }
  };
  if ($("#envCreate")) $("#envCreate").onclick = async () => { try { await api("/platform/environments?name=" + encodeURIComponent($("#envName").value), "POST", { name: $("#envName").value, label: $("#envName").value, region: $("#envRegion").value, tenants: $("#envTenants").value.split(",").map(x => Number(x)).filter(Boolean), runtime: baseBody() }); toast("Environment created"); render(); } catch (e) { toast(e.message); } };
  $$("[data-envact]").forEach(b => b.onclick = async () => { try { await api("/platform/environments/" + encodeURIComponent(b.dataset.envact) + "/activate", "POST", {}); toast("Environment activated"); render(); } catch (e) { toast(e.message); } });
  $$("[data-envdel]").forEach(b => b.onclick = async () => { if (!confirm("Delete environment?")) return; try { await api("/platform/environments/" + encodeURIComponent(b.dataset.envdel), "DELETE", {}); render(); } catch (e) { toast(e.message); } });
  $$("[data-envedit]").forEach(b => b.onclick = async () => { const e = (await api("/platform/environments/" + encodeURIComponent(b.dataset.envedit))).environment; $("#envName").value = e.name; $("#envRegion").value = e.region || ""; $("#envTenants").value = (e.tenants || []).join(","); /* load its overlay into selects */ for (const [k, cfg] of Object.entries(e.runtime || {})) { const sel = $(`[data-rt="${k}"]`); if (sel) sel.value = cfg.driver; } toast("Loaded " + e.name + " into the base form — Create to update"); });
  if ($("#envExport")) $("#envExport").onclick = async () => { const r = await api("/platform/environments-export"); const blob = new Blob([JSON.stringify(r.bundle, null, 1)], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "luxora-environments.json"; a.click(); };
  if ($("#envImportFile")) $("#envImportFile").onchange = e => { const file = e.target.files[0]; if (!file) return; const fr = new FileReader(); fr.onload = async () => { try { const bundle = JSON.parse(fr.result); await api("/platform/environments-import", "POST", { bundle }); toast("Environments imported"); render(); } catch (err) { toast(err.message); } }; fr.readAsText(file); };
  if ($("#flagSave")) $("#flagSave").onclick = async () => { try { await api("/platform/flags/" + encodeURIComponent($("#flagName").value), "PUT", { name: $("#flagName").value, rollout: Number($("#flagRollout").value) || 0, default: $("#flagDefault").checked }); toast("Flag set"); render(); } catch (e) { toast(e.message); } };
  $$("[data-flagedit]").forEach(b => b.onclick = async () => { const r = Number(prompt("Rollout % (0-100)", b.dataset.r)); if (r == null) return; const d = confirm("Default ON?"); await api("/platform/flags/" + encodeURIComponent(b.dataset.flagedit), "PUT", { rollout: r, default: d }); render(); });
  $$("[data-flagdel]").forEach(b => b.onclick = async () => { await api("/platform/flags/" + encodeURIComponent(b.dataset.flagdel), "DELETE", {}); render(); });
}
async function vBillingOps() {
  const d = await api("/platform/billing/aging"); const tenants = (await api("/platform/tenants")).tenants;
  const ag = d.aging, inv = (d.all && d.all.invoices) || [], notes = (d.all && d.all.notes) || [], events = (d.all && d.all.events) || [];
  /* an invoice's badge is its state's tone (the invoice machine's display data) */
  const SMI = ((await api("/meta").catch(() => ({}))).stateMachines || {}).invoice || { states: {} };
  const bStatus = s => `<span class="badge ${esc((SMI.states[s] || {}).tone || "processing")}">${esc((SMI.states[s] || {}).label || s)}</span>`;
  return `<div class="p-panel"><h2>💳 Billing Ops</h2>
    <p style="color:var(--p-muted);font-size:13px;margin:0 0 12px">Line-item subscription + usage invoicing, tax (via the Tax engine), credit notes / refunds-to-wallet (via the Offers wallet), dunning, and receivables aging.</p>
    <div class="p-cards" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">
      <div class="p-stat"><b>${money(ag.current)}</b> current</div><div class="p-stat"><b>${money(ag.d30)}</b> 1–30d</div><div class="p-stat"><b>${money(ag.d60)}</b> 31–60d</div><div class="p-stat"><b>${money(ag.d90)}</b> 60d+</div>
      <div class="p-stat"><b>${money(ag.total)}</b> receivable</div>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px"><button class="p-btn sm primary" id="runDunning">Run dunning sweep</button>
      <span id="dunOut" class="p-tag"></span></div>
    <h3>Generate invoice</h3>
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><label><span>Store</span><select id="biTenant">${tenants.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label><button class="p-btn sm" id="biGo">Issue monthly + usage invoice</button></div>
    <h3>Record metered usage</h3>
    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
      <label><span>Store</span><select id="usTenant">${tenants.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label>
      <label><span>Kind</span><select id="usKind"><option>ai</option><option>orders</option><option>storage</option><option>api</option><option>manual</option></select></label>
      <label><span>Description</span><input id="usDesc" placeholder="AI premium units"></label>
      <label><span>Qty</span><input id="usQty" type="number" value="1"></label>
      <label><span>Unit</span><input id="usUnit" type="number" step="0.01" value="0"></label>
      <button class="p-btn sm" id="usGo">Add usage</button></div>
    <h3>Invoices (all stores)</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>#</th><th class="num">Amount</th><th>Status</th><th>Period</th><th>Lines</th><th></th></tr></thead><tbody>
      ${inv.map(i => `<tr><td><code>${esc(i.number)}</code></td><td class="num">${money(i.amount)}</td><td>${bStatus(i.status)}</td><td>${esc(i.period_start || "")}→${esc(i.period_end || "")}</td><td class="p-tag">${(i.lines || []).map(l => `${l.kind} ${money(l.amount)}`).join(", ")}</td>
        <td style="text-align:right"><button class="p-btn sm danger" data-ref="${i.id}">Credit/Refund</button></td></tr>`).join("") || '<tr><td colspan="6">None.</td></tr>'}
    </tbody></table></div>
    <h3>Credit notes</h3>${notes.length ? `<table class="p-table"><thead><tr><th>#</th><th class="num">Amount</th><th>Wallet</th><th>Reason</th></tr></thead><tbody>${notes.map(n => `<tr><td><code>${esc(n.number)}</code></td><td class="num">${money(n.amount)}</td><td>${n.to_wallet ? "yes" : "no"}</td><td>${esc(n.reason || "")}</td></tr>`).join("")}</tbody></table>` : '<p class="p-tag">None.</p>'}
    <h3>Billing events</h3><div class="p-tag" style="max-height:220px;overflow:auto">${events.slice(0, 20).map(e => { let d = {}; try { d = JSON.parse(e.detail || "{}"); } catch (x) { console.error("[tolerated failure] js/platform.js", x); } return `${esc((e.created_at || "").slice(0, 16))} · ${esc(e.kind)} · ${esc(JSON.stringify(d))}`; }).join("<br>") || "—"}</div>
    </div>`;
}
function wireBillingOps() {
  const $ = s => document.querySelector(s);
  if ($("#runDunning")) $("#runDunning").onclick = async () => { try { const r = await api("/platform/billing/dunning", "POST", {}); $("#dunOut").textContent = (r.actions.length) + " overdue actions"; render(); } catch (e) { toast(e.message); } };
  if ($("#biGo")) $("#biGo").onclick = async () => { try { await api("/platform/tenants/" + $("#biTenant").value + "/invoice", "POST", {}); toast("Invoice issued"); render(); } catch (e) { toast(e.message); } };
  if ($("#usGo")) $("#usGo").onclick = async () => { try { await api("/platform/usage", "POST", { tenant_id: Number($("#usTenant").value), kind: $("#usKind").value, description: $("#usDesc").value || $("#usKind").value, qty: Number($("#usQty").value) || 1, unit_amount: Number($("#usUnit").value) || 0 }); toast("Usage recorded"); render(); } catch (e) { toast(e.message); } };
  document.querySelectorAll("[data-ref]").forEach(b => b.onclick = async () => { const amt = prompt("Refund amount (blank = full)"); try { await api("/platform/invoices/" + b.dataset.ref + "/refund", "POST", { amount: amt ? Number(amt) : undefined, to_wallet: confirm("Credit to the store's customer wallet? (OK) or log a credit note only (Cancel)") }); toast("Credit note issued"); render(); } catch (e) { toast(e.message); } });
}
/* ============================================================
   GLOBAL OPERATIONS — every store capability, read across ALL stores
   ------------------------------------------------------------
   The Store Console edits ONE store; this surface watches every store at once. Two
   generic primitives back every view, so no capability is re-implemented and none is
   missing:
     • gTable(key)    — the generic cross-tenant entity reader (/api/platform/data/:key),
                        built on the same definitions the Store Console uses
     • gFan(path)     — the fan-out that runs the store's OWN read-only handler once per
                        store and merges, so the business logic lives exactly once
   The store keeps read+write; the platform gets oversight — zero overlap, zero duplicate. */
const G = { entities: null, tmap: {}, q: "", tenantId: "", entity: "order" };
async function gMeta() {
  if (!G.entities) {
    const m = await api("/platform/data");
    G.entities = m.entities || [];
    G.tmap = {};
    for (const t of (m.tenants || [])) G.tmap[String(t.id)] = t;
  }
  return G;
}
const gStore = id => { const t = G.tmap[String(id)]; return t ? esc(t.name) : ("store " + esc(id)); };
function gCell(v, f) {
  if (v == null) return "";
  if (f.type === "bool") return v ? "✓" : "—";
  if (f.type === "money") return money(v);
  /* a field declares how it shows (`display`): a badge column renders its value as a tone */
  if (f.display === "badge") return `<span class="badge ${esc(v)}">${esc(v)}</span>`;
  return esc(String(v).slice(0, 64));
}
/* the shared store-filter + search bar. Both apply to every dataset on the view, and the
   search re-renders debounced with focus restored, so typing never fights the console. */
function gBar(title, icon, sub, datasets) {
  const opts = Object.values(G.tmap).map(t => `<option value="${t.id}" ${String(G.tenantId) === String(t.id) ? "selected" : ""}>${esc(t.name)}</option>`).join("");
  return `<div class="p-head"><h2>${icon} ${esc(title)}</h2><p class="p-sub">${sub}</p></div>
  <div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
    <label style="font-size:13px;color:var(--p-muted)">Tenant</label>
    <select id="gTenant" style="min-width:170px"><option value="">All tenants</option>${opts}</select>
    <input class="p-search" id="gQ" placeholder="Search across tenants…" value="${esc(G.q)}" style="flex:1;min-width:220px">
    <span class="p-tag">${datasets} dataset${datasets === 1 ? "" : "s"} · platform-level oversight</span>
  </div>`;
}
function wireG() {
  const t = $("#gTenant");
  if (t) t.onchange = () => { G.tenantId = t.value; render(); };
  const q = $("#gQ");
  if (q) {
    let tm;
    q.oninput = () => { G.q = q.value; clearTimeout(tm); const pos = q.selectionStart; tm = setTimeout(() => { render().then(() => { const n = $("#gQ"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { console.error("[tolerated failure] js/platform.js", e); } } }); }, 400); };
    q.onkeydown = e => { if (e.key === "Enter") { clearTimeout(tm); render(); } };
  }
}
/* one cross-tenant table per entity — columns come straight from the entity's own
   list-visible fields (the same defs the Store Console renders), never hardcoded here.
   The toolbar is the platform's dataset surface, present wherever a dataset renders (a
   universe's records, a capability leaf, the Global Operations views): a per-table filter,
   New / Edit / Delete through the platform write endpoints, and CSV / JSON import-export.
   A dataset the identity may not write hides its write buttons — the endpoints refuse the
   same writes, so the toolbar and the API can never disagree. */
const gq = {}, gCache = {}, gDefs = {};
function gFilterRows(key, rows, fields) {
  const q = String(gq[key] || "").trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(r => fields.some(f => String(r[f.key] ?? "").toLowerCase().includes(q)) || String(r.id ?? "").toLowerCase().includes(q));
}
function gRowHtml(r, def, fields) {
  const id = r[def.pk] != null ? r[def.pk] : r.id;
  return `<tr>${def.tenantScoped ? `<td>${gStore(r.tenant_id)}</td>` : ""}${fields.map(f => `<td>${gCell(r[f.key], f)}</td>`).join("")}
    <td style="text-align:right;white-space:nowrap"><button class="p-btn sm" data-gedit="${esc(def.key)}" data-id="${esc(id)}">Edit</button>
    <button class="p-btn sm danger" data-gdel="${esc(def.key)}" data-id="${esc(id)}">✕</button></td></tr>`;
}
async function gTable(key, opts = {}) {
  await gMeta();
  const def = (G.entities || []).find(e => e.key === key);
  if (!def) return `<div class="p-empty">Dataset <code>${esc(key)}</code> is not served by the platform registry.</div>`;
  const p = new URLSearchParams();
  if (G.q) p.set("q", G.q);
  if (G.tenantId) p.set("tenant_id", G.tenantId);
  if (opts.trash) p.set("trash", "1");
  const qs = p.toString();
  let rows = [];
  try { rows = (await api("/platform/data/" + encodeURIComponent(key) + (qs ? "?" + qs : ""))).rows || []; }
  catch (e) { return `<div class="p-empty">⚠️ ${esc(e.message)}</div>`; }
  const listFields = (def.fields || []).slice(0, 7);
  const canWrite = def.writable !== false;
  gDefs[key] = def; gCache[key] = rows;
  const shown = gFilterRows(key, rows, listFields);
  const span = listFields.length + (def.tenantScoped ? 1 : 0) + (canWrite ? 1 : 0) || 1;
  return `<div class="p-panel" data-gtable="${esc(key)}"><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
    <h2 style="margin:0">${esc(def.name || key)}</h2><span class="p-tag" data-gcount>${shown.length}${def.tenantScoped ? " across tenants" : ""}</span>
    <input class="p-search" data-gq="${esc(key)}" placeholder="Filter ${esc(String(def.name || key).toLowerCase())}…" value="${esc(gq[key] || "")}" style="min-width:150px;max-width:260px">
    <span style="flex:1"></span>
    ${canWrite ? `<button class="p-btn sm primary" data-gnew="${esc(key)}">+ New</button>
    <button class="p-btn sm" data-gimport="${esc(key)}" title="Paste CSV or JSON records">⇪ Import</button>` : ""}
    <button class="p-btn sm" data-gexport="${esc(key)}" title="Export — every format the platform can render, and the scope of the export">⇩ Export</button></div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr>${def.tenantScoped ? "<th>Store</th>" : ""}${listFields.map(f => `<th>${esc(f.label)}</th>`).join("")}${canWrite ? "<th></th>" : ""}</tr></thead>
    <tbody>${shown.slice(0, 200).map(r => gRowHtml(r, def, listFields)).join("") || `<tr><td colspan="${span}" class="p-empty">No records${canWrite ? " — add one with + New or ⇪ Import" : ""}</td></tr>`}</tbody></table></div></div>`;
}
/* ---------- the record form: built from the entity's own declaration, the same defs the
   Store Console's editor renders — the platform never carries a second copy of a schema.
   A platform-level registry (countries, currencies, the uv_* universes…) writes at scope
   0 so every store inherits the row; a store-scoped dataset makes the operator name the
   store rather than silently filing the record under whichever one was open */
/* a field the platform manages, or one given only when its record is created (createOnly), is
   shown but not edited */
const gLocked = (f, editing) => f.readonly || (f.createOnly && editing);
async function gFieldInput(f, val, editing) {
  const fid = "gf_" + f.key;
  const req = f.required ? ' <em style="color:var(--p-red)" title="required">*</em>' : "";
  if (f.type === "bool") return `<label class="p-check"><input type="checkbox" id="${fid}" ${val ? "checked" : ""}> <span>${esc(f.label)}${req}</span></label>`;
  if (f.type === "textarea") return `<label><span>${esc(f.label)}${req}</span><textarea id="${fid}" rows="3">${esc(val == null ? "" : val)}</textarea></label>`;
  if (f.type === "json" || f.type === "multi") return `<label><span>${esc(f.label)}${req} <small>(JSON)</small></span><textarea id="${fid}" rows="3" placeholder="{}">${esc(typeof val === "string" ? val : (val == null ? "" : JSON.stringify(val, null, 1)))}</textarea></label>`;
  if (f.type === "select") {
    const opts = Array.isArray(f.options) ? f.options : (f.choices || []);
    return `<label><span>${esc(f.label)}${req}</span><select id="${fid}"><option value="">—</option>${opts.map(o => `<option ${String(o) === String(val) ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  }
  if (String(f.type || "").startsWith("ref:")) {
    const refKey = f.type.slice(4);
    const refDef = (G.entities || []).find(e => e.key === refKey) || {};
    const pk = refDef.pk || "id";
    let opts = [];
    try { opts = (await api("/platform/data/" + encodeURIComponent(refKey))).rows || []; } catch (e) { console.error("[tolerated failure] js/platform.js", e); opts = []; }
    const items = opts.map(r => ({ v: r[pk] != null ? r[pk] : (r.code || r.id), l: r.title || r.name || r.label || r.code || String(r[pk] != null ? r[pk] : r.id) }));
    /* a value the registry no longer lists must still be representable, or a required ref
       renders empty and blocks every save of that record (the value survives, unseen) */
    const unmatched = val != null && val !== "" && !items.some(o => String(o.v) === String(val));
    return `<label><span>${esc(f.label)}${req}</span><select id="${fid}"><option value="">—</option>${unmatched ? `<option value="${esc(val)}" selected>${esc(val)}</option>` : ""}${items.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(val) ? "selected" : ""}>${esc(o.l)}</option>`).join("")}</select></label>`;
  }
  if (gLocked(f, editing)) return `<label><span>${esc(f.label)}${req}</span><input id="${fid}" type="text" value="${esc(val == null ? "" : val)}" disabled title="${f.readonly ? "managed by the platform" : "given when the record is created"}"></label>`;
  const t = f.type === "money" || f.type === "number" ? "number" : f.type === "date" ? "date" : "text";
  return `<label><span>${esc(f.label)}${req}</span><input id="${fid}" type="${t}" step="any" value="${esc(val == null ? "" : val)}"></label>`;
}
function gCollect(def, m, editing) {
  const row = {};
  for (const f of def.fields) {
    if (gLocked(f, editing)) continue;
    const el = m.querySelector("#gf_" + f.key);
    if (!el) continue;
    if (f.type === "bool") { row[f.key] = el.checked ? 1 : 0; continue; }
    let v = el.value;
    if (f.type === "json" || f.type === "multi") {
      if (String(v).trim() === "") { row[f.key] = null; continue; }
      try { v = JSON.parse(v); } catch (e) { toast("Invalid JSON in " + f.label); throw e; }
      row[f.key] = v; continue;
    }
    if (f.type === "money" || f.type === "number") { row[f.key] = v === "" ? null : Number(v); continue; }
    row[f.key] = v;
  }
  return row;
}
function gScopeSelect(def, id) {
  /* platformLevel is the /def answer; the index carries the same fact as tenantScoped
     (inverted) — either shape decides whether a store needs naming */
  const level = def.platformLevel != null ? def.platformLevel : !def.tenantScoped;
  if (level) return "";
  const tenants = Object.values(G.tmap || {});
  const json = def.storage === "json";
  return `<label style="max-width:280px"><span>Store ${json ? "<small>(blank = platform level)</small>" : "*"}</span>
    <select id="${id}"><option value="">${json ? "Platform level (all stores)" : "— pick a store —"}</option>
    ${tenants.map(t => `<option value="${t.id}" ${String(G.tenantId) === String(t.id) ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>`;
}
async function gRecordForm(key, id) {
  const def = await api("/platform/data/" + encodeURIComponent(key) + "/def");
  if (!def || def.error) { toast((def && def.error) || "Dataset unavailable"); return; }
  let row = {};
  if (id != null) {
    const { rows } = await api("/platform/data/" + encodeURIComponent(key));
    row = (rows || []).find(r => String(r[def.pk] ?? r.id) === String(id)) || {};
  }
  const m = modal(`<div class="p-modal-head"><h3>${id != null ? "Edit" : "New"} · ${esc(def.label || def.name || key)}</h3><button data-mclose>✕</button></div>
    <div class="p-form">${gScopeSelect(def, "gf_tenant")}
      ${(await Promise.all(def.fields.map(f => gFieldInput(f, row[f.key], id != null)))).join("")}
      <div style="display:flex;gap:10px;margin-top:8px"><button class="p-btn primary" id="gfSave">${id != null ? "Save" : "Create"}</button><button class="p-btn" data-mclose>Cancel</button></div></div>`);
  m.querySelector("#gfSave").onclick = async () => {
    try {
      const body = gCollect(def, m, id != null);
      const tidEl = m.querySelector("#gf_tenant");
      if (tidEl) body.tenant_id = tidEl.value ? Number(tidEl.value) : "";
      if (!def.platformLevel && def.storage !== "json" && !body.tenant_id) { toast("Pick a store — this dataset is store-scoped"); return; }
      if (id != null) await api("/platform/data/" + encodeURIComponent(key) + "/" + encodeURIComponent(id), "PUT", body);
      else await api("/platform/data/" + encodeURIComponent(key), "POST", body);
      m.innerHTML = ""; toast(id != null ? "Saved" : "Created"); render();
    } catch (e) { toast(e.message); }
  };
}
/* import: one box, CSV or JSON (auto-detected); every row is validated exactly like a
   hand-entered one, and each rejection comes back with its row number so the operator
   fixes the data instead of guessing which line the engine refused */
async function gImportForm(key) {
  /* the formats an import reads, from the export registry */
  const fmts = ((await api("/platform/data/" + encodeURIComponent(key) + "/export?format=formats").catch(() => ({}))).formats || []).filter(f => f.importable).map(f => ({ key: f.key, name: f.key.toUpperCase() }));
  /* the store-required guard needs the entity's scope and storage kind, and the index the
     toolbar renders from carries neither — so the declaration is read from /def (the same
     answer the record form uses), falling back to the index if the def call fails */
  let def = await api("/platform/data/" + encodeURIComponent(key) + "/def");
  if (!def || def.error) def = (G.entities || []).find(e => e.key === key) || {};
  const cols = (def.fields || []).filter(f => !f.readonly).map(f => f.key).join(", ");
  const m = modal(`<div class="p-modal-head"><h3>⇪ Import · ${esc(def.name || key)}</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <p class="p-tag" style="margin:0 0 8px">Paste a JSON array, or CSV whose first row is the column headers. Only declared columns are kept; each row is validated like a hand-entered record.</p>
      <label><span>Records</span><textarea id="giBody" rows="9" style="font-family:monospace" placeholder="${esc(cols)}&#10;…"></textarea></label>
      <label><span>Columns</span><input value="${esc(cols)}" readonly title="the fields this entity declares"></label>
      <div class="p-sample"><span class="p-tag" style="flex:1">Don't know the shape? Download a sample file — these exact columns plus one example row.</span>
        <select id="giSampleFmt" style="min-height:30px">${(fmts).map(o => typeof o === "string" ? { key: o } : o).map(o => `<option value="${esc(o.key)}">${esc(o.name || o.label || o.key)}</option>`).join("")}</select>
        <button class="p-btn sm" id="giSample" title="Download a sample file with this dataset's current columns">⇩ Sample file</button></div>
      ${gScopeSelect(def, "giTenant")}
      <div style="display:flex;gap:10px;margin-top:8px"><button class="p-btn primary" id="giGo">Import</button><button class="p-btn" data-mclose>Cancel</button></div>
      <div id="giOut" style="margin-top:8px"></div></div>`);
  /* the sample file: the endpoint answers this dataset's own current columns with one
     example row, in the same CSV/JSON shape the importer accepts — so an operator fills
     in a file they downloaded rather than guessing which headers the engine will take */
  m.querySelector("#giSample").onclick = async () => {
    const fmt = m.querySelector("#giSampleFmt").value;
    try { await gDownload("/api/platform/data/" + encodeURIComponent(key) + "/sample?format=" + fmt, key + "-sample." + fmt); toast("Sample downloaded"); }
    catch (e) { toast(e.message); }
  };
  m.querySelector("#giGo").onclick = async () => {
    const body = { text: m.querySelector("#giBody").value };
    const tid = m.querySelector("#giTenant");
    if (tid) body.tenant_id = tid.value ? Number(tid.value) : "";
    if (!def.platformLevel && def.storage !== "json" && !body.tenant_id) { toast("Pick a store — this dataset is store-scoped"); return; }
    const out = m.querySelector("#giOut");
    out.innerHTML = '<p class="p-tag">Importing…</p>';
    try {
      const r = await api("/platform/data/" + encodeURIComponent(key) + "/import", "POST", body);
      out.innerHTML = `<p class="p-tag">✅ ${r.imported} imported${r.failed.length ? " · ⚠️ " + r.failed.length + " rejected" : ""}</p>`
        + (r.failed.length ? `<div class="p-scroll-x" style="max-height:180px"><table class="p-table"><thead><tr><th>Row</th><th>Why rejected</th></tr></thead>
          <tbody>${r.failed.slice(0, 50).map(f => `<tr><td class="num">${f.index}</td><td>${esc(f.error)}</td></tr>`).join("")}</tbody></table></div>` : "");
      if (!r.failed.length) { m.innerHTML = ""; toast("Imported " + r.imported); render(); }
    } catch (e) { out.innerHTML = `<p class="p-tag" style="color:var(--p-red)">⚠️ ${esc(e.message)}</p>`; }
  };
}
/* the export menu: one button, every format + every scope. The format list is fetched
   from the export endpoint itself (?format=formats), so a format registered server-side
   appears here with no client change — the menu never carries a second list that could
   drift from what the server can actually emit */
const gFmtCache = {};
/* the format list plus the reason it came back empty, so an operator is told what to fix
   rather than just "unavailable" — the usual cause is a platform service running code older
   than this page (it answers the export with a file instead of the registry) */
async function gFormats(key) {
  if (!gFmtCache[key]) {
    let formats = [], reason = "";
    try {
      const r = await api("/platform/data/" + encodeURIComponent(key) + "/export?format=formats");
      formats = r.formats || [];
      if (!formats.length) reason = r.error || "the platform service did not answer a format list — it may be running older code than this page; restart it and retry";
    } catch (e) { reason = e.message; }
    gFmtCache[key] = { formats, reason };
  }
  return gFmtCache[key];
}
/* a blob download — the same path the sample file and the export use, so every format
   lands in the downloads folder through one code path */
function gDownload(url, filename) {
  return fetch(url, { headers: { "x-csrf": __csrf() }, credentials: "same-origin" })
    .then(r => { if (!r.ok) return r.json().catch(() => ({})).then(j => { throw new Error(j.error || ("HTTP " + r.status)); }); return r.blob(); })
    .then(blob => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
}
function gMenuClose() { const m = document.querySelector("[data-gmenu]"); if (m) m.remove(); }
async function gExportMenu(btn, key) {
  gMenuClose();
  const def = gDefs[key] || {};
  const fmts = await gFormats(key);
  if (!fmts.formats.length) { toast(fmts.reason || "Export unavailable for this dataset"); return; }
  const formats = fmts.formats;
  const listFields = (def.fields || []).slice(0, 7);
  const allRows = gCache[key] || [];
  /* the visible page is exactly what the table is showing, so its rows are identified by
     their primary keys and the export cannot drift from what the operator is looking at */
  const visIds = gFilterRows(key, allRows, listFields).slice(0, 200)
    .map(r => r[def.pk] != null ? r[def.pk] : r.id);
  const dateCols = (def.fields || []).filter(f => f.type === "date");
  const base = new URLSearchParams();
  if (G.q) base.set("q", G.q);
  if (G.tenantId) base.set("tenant_id", G.tenantId);
  const m = document.createElement("div");
  m.className = "p-menu";
  m.setAttribute("data-gmenu", "1");
  m.innerHTML = `<div class="p-menu-sec">Format</div>
    <div class="p-fmts">${formats.map((f, i) => `<button type="button" class="p-btn sm${i === 0 ? " primary" : ""}" data-gfmt="${esc(f.key)}" title="${esc(f.label)}">${esc(f.label)}</button>`).join("")}</div>
    <div class="p-menu-sec">Scope</div>
    <label class="p-check"><input type="radio" name="gscope" value="all" checked><span>All matching (${allRows.length})</span></label>
    <label class="p-check"><input type="radio" name="gscope" value="page" ${visIds.length ? "" : "disabled"}><span>Current page (${visIds.length})</span></label>
    <label class="p-check"><input type="radio" name="gscope" value="range"><span>Rows</span>
      <input type="number" class="p-mini" id="gxFrom" min="1" value="1" aria-label="from row"> – <input type="number" class="p-mini" id="gxTo" min="1" value="${allRows.length}" aria-label="to row"></label>
    <label class="p-check"><input type="radio" name="gscope" value="date" ${dateCols.length ? "" : "disabled"}>
      <span>Date</span><select class="p-mini" id="gxCol" ${dateCols.length ? "" : "disabled"} aria-label="date column">${dateCols.map(c => `<option value="${esc(c.key)}">${esc(c.label || c.key)}</option>`).join("")}</select>
      <input type="date" class="p-mini" id="gxFromD" aria-label="from date"><input type="date" class="p-mini" id="gxToD" aria-label="to date"></label>
    ${dateCols.length ? "" : `<span class="p-tag">no date columns on this dataset</span>`}
    <div class="p-menu-foot"><button class="p-btn primary" id="gxGo">⇩ Download</button></div>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 12)) + "px";
  m.style.top = Math.min(r.bottom + 6, window.innerHeight - m.offsetHeight - 12) + "px";
  /* a format pill selects, but does not start, the export — the scope stays the operator's */
  m.querySelectorAll("[data-gfmt]").forEach(b => b.onclick = () => {
    m.querySelectorAll("[data-gfmt]").forEach(x => x.classList.remove("primary"));
    b.classList.add("primary");
  });
  /* touching a scope's inputs selects that scope, so the operator never exports a range
     they set up but then forgot to pick */
  const pickScope = s => { const x = m.querySelector(`input[name=gscope][value="${s}"]`); if (x && !x.disabled) x.checked = true; };
  ["#gxFrom", "#gxTo"].forEach(s => { const el = m.querySelector(s); if (el) el.oninput = () => pickScope("range"); });
  ["#gxCol", "#gxFromD", "#gxToD"].forEach(s => { const el = m.querySelector(s); if (el) el.oninput = () => pickScope("date"); });
  m.querySelector("#gxGo").onclick = async () => {
    const fmtEl = m.querySelector("[data-gfmt].primary");
    const fmt = fmtEl ? fmtEl.dataset.gfmt : "csv";
    const scope = (m.querySelector("input[name=gscope]:checked") || {}).value || "all";
    const extra = { format: fmt };
    if (scope === "page") extra.ids = visIds.join(",");
    else if (scope === "range") { extra.from = m.querySelector("#gxFrom").value; extra.to = m.querySelector("#gxTo").value; }
    else if (scope === "date") { extra.date_col = m.querySelector("#gxCol").value; extra.date_from = m.querySelector("#gxFromD").value; extra.date_to = m.querySelector("#gxToD").value; }
    const p = new URLSearchParams(base);
    for (const [k, v] of Object.entries(extra)) if (v != null && v !== "") p.set(k, v);
    const ext = (formats.find(x => x.key === fmt) || {}).ext || fmt;
    try {
      await gDownload("/api/platform/data/" + encodeURIComponent(key) + "/export?" + p.toString(), key + "." + ext);
      toast("Exported " + key + "." + ext);
      gMenuClose();
    } catch (e) { toast(e.message); }
  };
}
/* the menu closes on any click outside itself (the export button itself is exempt — it
   re-opens) and on Escape, so a menu can never be left dangling over a re-rendered view */
document.addEventListener("click", e => {
  if (!e.target.closest) return;
  if (e.target.closest("[data-gmenu]") || e.target.closest("[data-gexport]")) return;
  gMenuClose();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") gMenuClose(); });
async function gDelete(key, id) {
  const def = (G.entities || []).find(e => e.key === key) || {};
  const label = String(def.name || key).toLowerCase().replace(/s$/, "");
  if (!confirm("Delete this " + label + " record?")) return;
  const p = new URLSearchParams();
  if (G.tenantId) p.set("tenant_id", G.tenantId);
  try {
    const r = await api("/platform/data/" + encodeURIComponent(key) + "/" + encodeURIComponent(id) + (p.toString() ? "?" + p.toString() : ""), "DELETE", {});
    toast(r.trashed ? "Moved to trash" : "Deleted"); render();
  } catch (e) { toast(e.message); }
}
/* the toolbar's wiring is delegated at document level (like the store console's entity
   buttons) so it survives every re-render without each view re-attaching it; the data-g*
   prefixes keep these buttons clear of the store bundle's data-new/edit/del handlers when
   the unified console has both bundles loaded */
document.addEventListener("click", async e => {
  const nb = e.target.closest("[data-gnew]"), eb = e.target.closest("[data-gedit]"),
    db = e.target.closest("[data-gdel]"), ib = e.target.closest("[data-gimport]"),
    xb = e.target.closest("[data-gexport]");
  try {
    if (nb) return await gRecordForm(nb.dataset.gnew, null);
    if (eb) return await gRecordForm(eb.dataset.gedit, eb.dataset.gedit && eb.dataset.id);
    if (db) return await gDelete(db.dataset.gdel, db.dataset.id);
    if (ib) return gImportForm(ib.dataset.gimport);
    if (xb) return await gExportMenu(xb, xb.dataset.gexport);
  } catch (err) { toast(err.message); }
});
/* a per-table filter re-filters the rows already in hand and rewrites only its own tbody —
   no re-render, no refetch, so typing in one table never disturbs the rest of the page */
document.addEventListener("input", e => {
  const q = e.target.closest && e.target.closest("[data-gq]");
  if (!q) return;
  const key = q.dataset.gq, def = gDefs[key], box = q.closest("[data-gtable]");
  gq[key] = q.value;
  if (!def || !box) return;
  const listFields = (def.fields || []).slice(0, 7);
  const rows = gFilterRows(key, gCache[key] || [], listFields);
  const cnt = box.querySelector("[data-gcount]");
  if (cnt) cnt.textContent = rows.length + (def.tenantScoped ? " across tenants" : "");
  const tbody = box.querySelector("tbody");
  if (tbody) tbody.innerHTML = rows.slice(0, 200).map(r => gRowHtml(r, def, listFields)).join("")
    || `<tr><td colspan="${listFields.length + (def.tenantScoped ? 1 : 0) + 1}" class="p-empty">No records match “${esc(q.value)}”</td></tr>`;
});
/* a fan-out panel: when columns are omitted they are derived from the payload itself, so a
   view stays correct even if the store handler's shape grows (zero hard-coding, zero partial) */
async function gFan(path) {
  const p = new URLSearchParams({ path, flat: "1" });
  if (G.tenantId) p.set("tenant_id", G.tenantId);
  try { return await api("/platform/fanout?" + p.toString()); } catch (e) { return { results: [], merged: {} }; }
}
function gRows(title, icon, rows, cols, opts = {}) {
  const r = rows || [];
  const c = cols || (r.length ? Object.keys(r[0]).filter(k => k !== "tenant_id" && k !== "store").slice(0, 7).map(k => ({ l: k, k })) : []);
  const f = x => c.map(col => `<td>${col.f ? col.f(x) : esc(String(x[col.k] ?? "").slice(0, 60))}</td>`).join("");
  return `<div class="p-panel"><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
    <h2 style="margin:0">${icon} ${esc(title)}</h2><span class="p-tag">${r.length} across tenants</span></div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Store</th>${c.map(col => `<th>${esc(col.l)}</th>`).join("")}</tr></thead>
    <tbody>${r.slice(0, opts.cap || 150).map(x => `<tr><td>${gStore(x.tenant_id)}</td>${f(x)}</tr>`).join("") || `<tr><td colspan="${c.length + 1}" class="p-empty">No records</td></tr>`}</tbody></table></div></div>`;
}
/* ---------- the views ---------- */
async function vGops() {
  await gMeta();
  const st = await gFan("/api/admin/stats");
  const m = st.merged || {};
  const per = (st.results || []).filter(r => r.ok && r.data).map(r => ({
    tenant_id: r.tenant_id, store: r.name, revenue: r.data.revenue, orders: r.data.orders,
    pending: r.data.pending, customers: r.data.customers, products: r.data.products,
    plan: (r.data.plan || {}).name
  }));
  return gBar("Operations Hub", "🧭", "Platform health from each tenant's own stats handler — one fan-out, zero duplicated logic.", 4)
    + `<div class="p-cards">
      <div class="p-stat"><em>Platform GMV</em><b>${money(m.revenue || 0)}</b><small>summed across tenants</small></div>
      <div class="p-stat"><em>Orders</em><b>${m.orders || 0}</b><small>${m.pending || 0} open</small></div>
      <div class="p-stat"><em>Customers</em><b>${m.customers || 0}</b></div>
      <div class="p-stat"><em>Products</em><b>${(m.products || 0).toLocaleString()}</b><small>platform-wide</small></div>
    </div>`
    + gRows("Tenant comparison", "🏬", per, [
      { l: "Store", k: "store" }, { l: "Revenue", k: "revenue", f: x => money(x.revenue || 0) },
      { l: "Orders", k: "orders" }, { l: "Open", k: "pending" }, { l: "Customers", k: "customers" },
      { l: "Products", k: "products" }, { l: "Plan", k: "plan" }
    ])
    + gRows("Low stock — platform-wide", "⚠️", m.lowStock, [
      { l: "Product", f: x => esc(String(x.title || x.id).slice(0, 56)) }, { l: "Stock", k: "stock" }
    ])
    + gRows("Recent orders — platform-wide", "🧾", m.recent, [
      { l: "Order #", k: "num" }, { l: "Customer", k: "name" }, { l: "Total", k: "total", f: x => money(x.total) },
      { l: "Status", k: "status", f: x => `<span class="badge ${esc(x.status)}">${esc(x.status)}</span>` }
    ]);
}
async function vGorders() {
  await gMeta();
  const ships = await gFan("/api/shipments");
  return gBar("Orders · Returns · RFQs", "🧾", "Orders, returns, B2B requests, fulfilment, serialized goods and quick-commerce dispatch — the same records each tenant's console edits, read platform-wide.", 3)
    + await gTable("order") + await gTable("ret") + await gTable("rfq")
    + gRows("Shipments & fulfilment", "🚚", (ships.merged || {}).shipments, [
      { l: "Ref", k: "tracking_ref" }, { l: "Order", k: "order_id" }, { l: "Carrier", k: "carrier" },
      { l: "Status", k: "status" }, { l: "Warehouse", k: "warehouse_id" }
    ])
    + await gTable("serialized")
    + gRows("Quick-commerce dispatch runs", "⚡", await gFanRows("/api/qc/runs"))
    + gRows("Riders", "🛵", await gFanRows("/api/qc/riders"));
}
/* helper for the quick-commerce fan-out lists (the store endpoint returns its rows under a
   domain key, so the auto-column renderer just needs the merged payload's array) */
async function gFanRows(path, key) {
  const j = await gFan(path);
  const m = j.merged || {};
  return m[key] || m.runs || m.riders || m.rows || [];
}
async function vGcatalog() {
  await gMeta();
  const plan = await gFan("/api/admin/planning");
  return gBar("Catalog · Products · SKUs", "📦", "Products, variants/SKUs, inventory, warehousing and replenishment planning platform-wide — inventory counts are the platform's goods view.", 5)
    + await gTable("product") + await gTable("sku") + await gTable("inventory") + await gTable("variant_group") + await gTable("warehouse")
    + gRows("Replenishment plan", "📦", (plan.merged || {}).replenishments)
    + gRows("Planning stats — per tenant", "📈", (plan.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...(r.data.stats || {}) })));
}
async function vGb2b() {
  await gMeta();
  return gBar("Sellers · Suppliers · B2B", "🤝", "Marketplace sellers & onboarding, suppliers and procurement, B2B contracts/tenders, FBA and smart fulfilment, buyer claims, and trade trust (assurance, verification, letters of credit) — platform-wide.", 11)
    + await gTable("seller") + await gTable("supplier") + await gTable("product_supplier")
    + await gTable("contract") + await gTable("tender")
    + await gTable("seller_onboarding") + await gTable("seller_offer") + await gTable("seller_performance")
    + await gTable("fba_inbound") + await gTable("smart_fulfilment") + await gTable("buyer_claim")
    + await gTable("trade_assurance") + await gTable("company_verification") + await gTable("letter_of_credit");
}
async function vGmarket() {
  await gMeta();
  const [ads, kpi] = await Promise.all([gFan("/api/marketplace/ads"), gFan("/api/admin/marketplace/metrics")]);
  return gBar("Ads · Marketplace", "📣", "Sponsored inventory, auctions and seller KPIs — GSP bidding, take rate and settlement, platform-wide.", 2)
    + gRows("Ad inventory", "📣", (ads.merged || {}).ads, [
      { l: "Name", k: "name" }, { l: "Seller", k: "seller_id" }, { l: "Model", k: "bid_model" },
      { l: "Bid", k: "bid_amount", f: x => money(x.bid_amount) }, { l: "Spent", k: "spent", f: x => money(x.spent) },
      { l: "Status", k: "status" }
    ])
    + gRows("Seller KPIs", "📊", (kpi.merged || {}).sellers, [
      { l: "Seller", k: "seller_id" }, { l: "Orders", k: "orders" }, { l: "Revenue", k: "revenue", f: x => money(x.revenue) },
      { l: "Take", k: "take_rate", f: x => ((x.take_rate || 0) * 100).toFixed(0) + "%" },
      { l: "Commission", k: "commission", f: x => money(x.commission) }, { l: "Ad spend", k: "ads_spend", f: x => money(x.ads_spend) },
      { l: "Ad ROI", k: "ad_roi" }
    ]);
}
async function vGfinance() {
  await gMeta();
  const [disp, pays, bill, xfer, paym, gw] = await Promise.all([
    gFan("/api/admin/fin/disputes"), gFan("/api/admin/fin/payouts"), gFan("/api/admin/billing"),
    gFan("/api/admin/transfers"), gFan("/api/admin/payments"), gFan("/api/admin/gateways")
  ]);
  return gBar("Finance · Payments", "💸", "Disputes, payout runs, billing, wallets, gateway turnover and each store's configured payment/shipping/notify providers — plus the fintech rails (UPI, escrow, splits, mandates, BNPL, KYC).", 5)
    + gRows("Disputes / chargebacks", "⚖️", (disp.merged || {}).disputes, [
      { l: "Ref", k: "ref" }, { l: "Amount", k: "amount", f: x => money(x.amount) + " " + esc(x.currency || "") }, { l: "State", k: "state" }
    ])
    + gRows("Payout runs", "🏦", (pays.merged || {}).payouts, [
      { l: "Ref", k: "ref" }, { l: "Kind", k: "kind" }, { l: "Gross", k: "gross", f: x => money(x.gross) },
      { l: "Net", k: "net", f: x => money(x.net) }, { l: "Status", k: "status" }
    ])
    + gRows("Billing — per tenant", "🧮", (bill.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...r.data })))
    + gRows("Wallet transfers", "🔁", (xfer.merged || {}).transfers || (xfer.merged || {}).rows || (xfer.merged || {}).entries)
    + gRows("Gateway turnover", "💳", (paym.merged || {}).payments, [
      { l: "Gateway", k: "gateway" }, { l: "Count", k: "c" }, { l: "Amount", k: "amt", f: x => money(x.amt) }, { l: "Fee", k: "fee", f: x => money(x.fee) }
    ])
    + gRows("Configured providers — per tenant", "🔌", (gw.results || []).filter(r => r.ok && r.data).map(r => {
      const d = r.data;
      return { tenant_id: r.tenant_id, store: r.name, gateways: (d.gateways || []).map(x => x.id).join(", "), carriers: (d.carriers || []).map(x => x.id).join(", "), notifiers: (d.notifiers || []).map(x => x.id).join(", "), country: (d.country || {}).code };
    }))
    + await gTable("settlement")
    + await gTable("upi_handle") + await gTable("escrow_hold") + await gTable("split_payment")
    + await gTable("mandate") + await gTable("bnpl_account") + await gTable("kyc_profile");
}
async function vGoffers() {
  await gMeta();
  const [promos, ret, rec, mem, aff, affPayout] = await Promise.all([
    gFan("/api/offers"), gFan("/api/admin/retention"), gFan("/api/admin/recurring"), gFan("/api/admin/memberships"),
    gFan("/api/affiliate/affiliates"), gFan("/api/affiliate/payouts")
  ]);
  return gBar("Offers · Subscriptions · Affiliates", "🏷️", "Promotions, retention policy, recurring/membership programmes and the affiliate network, platform-wide.", 4)
    + gRows("Offers and coupons", "🏷️", (promos.merged || {}).offers, [
      { l: "Name", k: "name" }, { l: "Type", k: "type" }, { l: "Value", k: "value" }, { l: "Code", k: "code" },
      { l: "Status", k: "status", f: x => `<span class="badge ${esc(x.status)}">${esc(x.status)}</span>` }
    ])
    + gRows("Recurring schedules", "🔁", (rec.merged || {}).recurring || (rec.merged || {}).schedules)
    + gRows("Memberships", "🏅", (mem.merged || {}).memberships)
    + gRows("Retention policy — per tenant", "🗑️", (ret.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...(r.data.retention || r.data.defaults || {}) })))
    + gRows("Affiliates & influencers", "🤝", (aff.merged || {}).affiliates)
    + gRows("Affiliate payouts", "💸", (affPayout.merged || {}).payouts);
}
async function vGsupport() {
  await gMeta();
  const [tk, sla] = await Promise.all([gFan("/api/admin/helpdesk/tickets"), gFan("/api/admin/helpdesk/sla")]);
  return gBar("Support · SLA", "🎧", "The platform's support queue and SLA health — cases, agents and breaches, cross-store.", 2)
    + gRows("Support queue", "🎧", (tk.merged || {}).tickets, [
      { l: "Ref", k: "ref" }, { l: "Subject", k: "subject" }, { l: "Customer", k: "owner_name" },
      { l: "Priority", k: "priority" }, { l: "Status", k: "status" }, { l: "Agent", k: "assignee" }, { l: "CSAT", k: "csat" }
    ])
    + gRows("SLA health", "⏱️", (sla.merged || {}).health || (sla.merged || {}).breaches, [
      { l: "Ref", k: "ref" }, { l: "Priority", k: "priority" }, { l: "Status", k: "status" },
      { l: "Breach", k: "breach", f: x => x.breach ? `<span class="badge suspended">⚠ ${esc(x.breach)}</span>` : "on schedule" }
    ]);
}
async function vGcontent() {
  await gMeta();
  const [rev, queue] = await Promise.all([gFan("/api/admin/reviews"), gFan("/api/admin/ugc/queue")]);
  return gBar("Content · Brands · UGC", "🖼️", "Home content (banners/cards/departments), brands, taxonomy, the EAV attribute catalogue, and reviews/Q&A moderation, platform-wide.", 6)
    + await gTable("brand") + await gTable("banner") + await gTable("card") + await gTable("department")
    + await gTable("taxonomy") + await gTable("attribute")
    + gRows("Latest reviews", "⭐", (rev.merged || {}).reviews, [
      { l: "Product", k: "product_id" }, { l: "Author", k: "name" }, { l: "Rating", k: "rating" },
      { l: "State", k: "state" }, { l: "Helpful", k: "votes_helpful" }
    ])
    + gRows("Moderation queue", "🧹", (queue.merged || {}).reviews
      ? [...(queue.merged || {}).reviews, ...(queue.merged || {}).questions, ...(queue.merged || {}).answers]
      : (queue.merged || {}).queue);
}
async function vGrisk() {
  await gMeta();
  const [risk, trash, tax] = await Promise.all([gFan("/api/admin/risk/queue"), gFan("/api/admin/trash"), gFan("/api/admin/tax/report")]);
  return gBar("Risk · Compliance · Trash", "🛡️", "Fraud queue, soft-delete/retention and tax exposure, plus compliance & localization records — platform-wide.", 3)
    + gRows("Risk / fraud queue", "🛡️", (risk.merged || {}).queue)
    + gRows("Trash — per tenant", "🗑️", (trash.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...(r.data.counts || {}) })))
    + gRows("Tax report", "🧾", (tax.merged || {}).rows || (tax.merged || {}).report || (tax.merged || {}).lines)
    + await gTable("compliance") + await gTable("localization");
}
async function vGteam() {
  await gMeta();
  const [staff, roles, sso, hooks, set] = await Promise.all([
    gFan("/api/admin/staff"), gFan("/api/admin/roles"), gFan("/api/admin/sso"), gFan("/api/admin/webhooks"), gFan("/api/admin/settings")
  ]);
  return gBar("Team · SSO · Webhooks · Settings", "👥", "Staff & RBAC roles, SSO configuration, webhook deliveries and tenant settings — platform-wide.", 4)
    + gRows("Staff", "👥", (staff.merged || {}).staff, [
      { l: "Name", k: "name" }, { l: "Email", k: "email" }, { l: "Role", k: "staff_role" },
      { l: "Disabled", k: "disabled", f: x => x.disabled ? "✓" : "—" }
    ])
    + gRows("RBAC roles", "🔐", (roles.merged || {}).roles)
    + gRows("SSO — per tenant", "🔑", (sso.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...r.data })))
    + gRows("Webhooks", "🔗", (hooks.merged || {}).webhooks)
    + gRows("Webhook deliveries", "📨", (hooks.merged || {}).deliveries)
    + gRows("Tenant settings — per tenant", "⚙️", (set.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...r.data })));
}
async function vGanalytics() {
  await gMeta();
  const [an, mon] = await Promise.all([gFan("/api/admin/analytics"), gFan("/api/admin/monitor")]);
  const a = an.merged || {};
  return gBar("Analytics", "📊", "Revenue mix, top products, funnel and inventory value aggregated platform-wide.", 2)
    + `<div class="p-cards">
      <div class="p-stat"><em>Inventory value</em><b>${money(a.invValue || 0)}</b><small>platform-wide</small></div>
      <div class="p-stat"><em>Funnel views</em><b>${((a.funnel || {}).views) || 0}</b></div>
      <div class="p-stat"><em>Funnel carts</em><b>${((a.funnel || {}).carts) || 0}</b></div>
      <div class="p-stat"><em>Funnel orders</em><b>${((a.funnel || {}).orders) || 0}</b></div>
    </div>`
    + gRows("Top products", "🛒", a.topProducts, [
      { l: "Product", f: x => esc(String(x.title || x.product_id).slice(0, 56)) }, { l: "Units", k: "units" }, { l: "Revenue", k: "rev", f: x => money(x.rev) }
    ])
    + gRows("Revenue by industry", "🏭", a.byIndustry, [{ l: "Industry", k: "industry" }, { l: "Revenue", k: "rev", f: x => money(x.rev) }])
    + gRows("Product types", "🗂️", a.byType, [{ l: "Type", k: "type" }, { l: "Count", k: "c" }])
    + gRows("Experiments (A/B)", "🧪", ((await gFan("/api/admin/experiments")).merged || {}).experiments)
    + gRows("Monitoring — per tenant", "📈", (mon.results || []).filter(r => r.ok && r.data).map(r => ({ tenant_id: r.tenant_id, store: r.name, ...r.data })));
}
async function vGdata() {
  await gMeta();
  const entities = G.entities || [];
  const opts = entities.map(e => `<option value="${esc(e.key)}" ${G.entity === e.key ? "selected" : ""}>${esc(e.key)}</option>`).join("");
  return gBar("Data Explorer", "🧬", "Every entity the platform serves — pick a dataset and filter. The menu is generated from live entity metadata, not a fixed list.", 1)
    + `<div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
      <label style="font-size:13px;color:var(--p-muted)">Dataset</label>
      <select id="gEntity" style="min-width:220px">${opts}</select>
      <span class="p-tag">${entities.length} entities available</span></div>`
    + await gTable(G.entity);
}
function wireGdata() {
  const sel = $("#gEntity");
  if (sel) sel.onchange = () => { G.entity = sel.value; render(); };
}
/* ---------- end Global Operations ---------- */

/* ════════════════════════ THE ZERO-GAP RESOLVERS ════════════════════════
   Any NAV leaf without a dedicated view resolves here. Both reuse the same
   metadata-driven readers the rest of the console uses, so a leaf is NEVER a dead
   link: an entity-backed capability renders as a cross-entity dataset table, a
   universe-backed one renders as its registry record plus its live records. This is
   what "nothing is orphaned" means in practice — the tree is complete by construction,
   and the data is served by the platform, never re-declared in the front-end. */

/* { e: <entityKey> } → the generic platform dataset reader. Falls back to the universe
   entity of the same name when the core registry does not serve the key, so a leaf
   always finds its data wherever it lives. */
async function vEntityLeaf(key, meta) {
  await gMeta();
  const served = (G.entities || []).some(e => e.key === key);
  if (served) {
    return gBar(meta.label.replace(/^\S+\s/, ""), meta.label.match(/^\S+/)?.[0] || "◈",
      "The " + esc(meta.home) + " registry — every record the platform holds for this capability, read through the generic dataset reader.", 1)
      + await gTable(key);
  }
  return vUniverseLeaf(key, meta);
}
/* { u: <universeKey> } → the constitutional registry record for the universe: its
   declaration, its lifecycle state, and its instantiated records. When a universe has
   not been instantiated, the console says so plainly and offers the instantiation path
   rather than rendering an empty table with no explanation. */
/* a screen the master itself answers (lib/seed/screens.json): a kind of entity, a vocabulary, a
   registry, a dataset or the screen that already shows it */
let mScreens = null;
async function vMasterLeaf(key, meta) {
  mScreens = mScreens || (await api("/platform/records/screens")).screens;
  const b = mScreens[key];
  if (!b) return null;
  const name = esc(meta.label.replace(/^\S+\s/, "")), icon = meta.label.match(/^\S+/)?.[0] || "◈";
  const head = sub => `<div class="p-head"><h2>${icon} ${name}</h2><p class="p-sub">${sub}</p></div>`;
  if (b.view && VIEWFNS[b.view]) { const home = Object.values(NAVKEY).find(n => n.res && n.res.v === b.view); return head("Answered by " + esc(home ? home.label : b.view) + ".") + await VIEWFNS[b.view](); }
  if (b.entity) { await gMeta(); return gBar(meta.label.replace(/^\S+\s/, ""), icon, "The " + esc(b.entity) + " records of every platform.", 1) + await gTable(b.entity); }
  if (b.registry) return head("From the platform master.") + mRegistry((await api("/platform/records/registry/" + b.registry)).rows);
  if (b.vocabulary) {
    const t = (await api("/platform/master/vocabulary/" + encodeURIComponent(b.vocabulary))).terms.filter(x => Object.entries(b.where || {}).every(([k, v]) => x[k] === v));
    return head("A vocabulary of the platform master.") + mRegistry(t.map(x => ({ key: x.name, label: (x.title || {}).en || Object.values(x.title || {})[0] || x.name, owner: "", detail: x.kind || "" })));
  }
  if (b.kind) return head("Entities of the platform master.") + await mEntities(b.kind, b);
  return head("Declared, not built yet.") + `<div class="p-panel"><div class="p-empty">Nothing runs here yet. It is on the roadmap of the ${esc(b.planned || "")} domain.</div></div>`;
}
const mRegistry = rows => `<div class="p-panel"><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Name</th><th>Owner</th><th>Detail</th></tr></thead><tbody>${rows.map(r => `<tr><td><code>${esc(r.key)}</code></td><td>${esc(r.label || "")}</td><td>${esc(r.owner || "")}</td><td>${esc(r.detail || "")}</td></tr>`).join("") || '<tr><td colspan="4" class="p-empty">Nothing yet</td></tr>'}</tbody></table></div></div>`;
const mText = v => v == null ? "" : typeof v === "object" ? (v.en && Object.keys(v).length < 12 ? v.en : JSON.stringify(v)) : String(v);
const mq = {};
async function mEntities(kind, b) {
  b = b || {};
  const p = new URLSearchParams();
  for (const k of ["hierarchy", "under"]) if (b[k]) p.set(k, b[k]);
  if (mq[kind]) p.set("q", mq[kind]);
  if (mAt) p.set("at", mAt);
  if (mHidden) p.set("hidden", "1");
  const d = await api("/platform/records/kind/" + encodeURIComponent(kind) + "?" + p), cols = d.attributes.filter(a => !["name", "title"].includes(a.key)).slice(0, 4);
  return `<div class="p-panel" data-mkind="${esc(kind)}" data-mhier="${esc(b.hierarchy || "")}" data-munder="${esc(b.under || "")}"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><h2 style="margin:0">${esc(d.label)}</h2><span class="p-tag">${d.total}${d.total > d.rows.length ? " (first " + d.rows.length + ")" : ""} · owner ${esc(d.owner)}</span>
    <input class="p-search" data-mq placeholder="Search…" value="${esc(mq[kind] || "")}" style="max-width:220px"><label class="p-check"><input type="checkbox" data-mhid ${mHidden ? "checked" : ""}> <span>hidden too</span></label><span style="flex:1"></span>${d.editable ? '<button class="p-btn sm primary" data-mnew>+ New</button>' : '<span class="p-tag">changed on its owner\'s own screen</span>'}</div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Name</th>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th></th></tr></thead><tbody>${d.rows.map(r => `<tr><td><b>${esc(r.title)}</b>${r.listed ? "" : ' <span class="badge inactive">hidden</span>'}</td>${cols.map(c => `<td>${esc(mText(r.attributes[c.key]).slice(0, 60))}</td>`).join("")}<td style="text-align:right"><button class="p-btn sm" data-mopen="${esc(r.uid)}">Open</button></td></tr>`).join("") || `<tr><td colspan="${cols.length + 2}" class="p-empty">None yet</td></tr>`}</tbody></table></div></div>`;
}
/* the platform master: how much it holds, and every kind in it */
let mKind = "", mAt = "", mHidden = false;
async function vMasterPlatform() {
  const d = await api("/platform/records"), o = d.overview, n = x => esc(Number(x || 0).toLocaleString());
  if (!mKind || !d.kinds.some(k => k.kind === mKind)) mKind = (d.kinds.find(k => k.entities) || d.kinds[0]).kind;
  return `<div class="p-head"><h2>🧬 Master Platform</h2><p class="p-sub">One master: what exists (Registry), what it is (Entity), where and for whom it applies (Context), when (Temporal), and how it connects (Relationship). Every platform is configured from it in Platform Setup.</p></div>
  <div class="p-cards"><div class="p-stat"><em>Registry · kinds</em><b>${n(o.kinds)}</b></div><div class="p-stat"><em>Entities</em><b>${n(o.entities)}</b></div><div class="p-stat"><em>Context · values</em><b>${n(o.context)}</b></div><div class="p-stat"><em>Temporal · events</em><b>${n(o.events.count)}</b></div><div class="p-stat"><em>Relationships</em><b>${n(o.relationships)}</b></div></div>
  <div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label>Kind <select id="mKind">${d.kinds.map(k => `<option value="${esc(k.kind)}" ${k.kind === mKind ? "selected" : ""}>${esc(k.label)} · ${esc(k.kind)} (${k.entities})</option>`).join("")}</select></label>
    <label>As it stood at <input type="datetime-local" id="mAt" value="${esc(mAt ? new Date(new Date(mAt).getTime() - new Date(mAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "")}"></label><span style="flex:1"></span>
    <span class="badge ${o.events.ok ? "active" : "inactive"}">${o.events.ok ? "history verified" : "history broken at " + esc(o.events.brokenAt)}</span><button class="p-btn sm" id="mDeclare">+ New kind of record</button></div>` + await mEntities(mKind);
}
/* how a fact of each value type is asked for, and read from what was typed */
const M_INPUT = { number: "number", integer: "number", instant: "datetime-local", boolean: "checkbox" };
const M_PARSE = { number: Number, integer: Number, list: v => v.split(",").map(x => x.trim()).filter(Boolean), instant: v => new Date(v).toISOString() };
function mForm(heading, attrs, vals, save) {
  const mm = modal(`<div class="p-modal-head"><h3>${esc(heading)}</h3><button data-mclose>✕</button></div><div class="p-form">${attrs.map(a => a.type === "boolean" ? `<label class="p-check"><input type="checkbox" data-ma="${esc(a.key)}" ${vals[a.key] ? "checked" : ""}> <span>${esc(a.label)}</span></label>`
    : `<label><span>${esc(a.label)}${a.required ? " *" : ""}</span><input data-ma="${esc(a.key)}" type="${M_INPUT[a.type] || "text"}" step="any" value="${esc(mText(vals[a.key]))}" placeholder="${{ list: "one, two, three", node: "identity (uid)" }[a.type] || ""}"></label>`).join("")}
    <label><span>Effective from (now when empty)</span><input type="datetime-local" data-mfrom></label><button class="p-btn primary" data-msave>Save</button></div>`);
  const box = mm || document.getElementById("modal");
  box.querySelector("[data-msave]").onclick = async () => {
    const out = {};
    for (const a of attrs) {
      const e = box.querySelector(`[data-ma="${a.key}"]`), v = a.type === "boolean" ? e.checked : e.value.trim();
      if (v === "") { if (vals[a.key] != null) out[a.key] = null; continue; }
      out[a.key] = M_PARSE[a.type] ? M_PARSE[a.type](v) : v;
    }
    const f = box.querySelector("[data-mfrom]").value;
    try { await save({ attributes: out, from: f ? new Date(f).toISOString() : undefined }); box.innerHTML = ""; toast("Saved"); render(); } catch (e) { toast(e.message, "error"); }
  };
}
async function mOpen(uid) {
  const d = await api("/platform/records/entity/" + encodeURIComponent(uid) + (mAt ? "?at=" + encodeURIComponent(mAt) : "")), kv = o => Object.entries(o || {}).map(([k, v]) => `<div><span class="p-tag">${esc(k)}</span> ${esc(mText(v).slice(0, 200))}</div>`).join("") || '<span class="p-tag">—</span>';
  const hiers = d.editable ? (await api("/platform/records")).hierarchies.filter(h => /^party\.|^org\./.test(h.key)) : [];
  modal(`<div class="p-modal-head"><h3>${esc(d.entity.title)}</h3><button data-mclose>✕</button></div>
    <h4>Registry</h4><div>${esc(d.registry.label)} <span class="p-tag">${esc(d.registry.kind)} · owner ${esc(d.registry.owner)} · ${esc(d.registry.namespace)}</span></div>${kv(d.registry.identifiers)}<div class="p-tag">${esc(d.entity.uid)}</div>
    <h4>Entity <span class="badge ${esc(d.entity.state)}">${esc(d.entity.state)}</span></h4>${kv(d.entity.attributes)}
    <h4>Context</h4>${d.context.map(c => `<div><span class="p-tag">${esc(c.namespace)}</span> ${esc(c.setting)} = <b>${esc(mText(c.value).slice(0, 80))}</b></div>`).join("") || '<span class="p-tag">no setting is assigned here</span>'}
    <h4>Temporal</h4>${d.temporal.versions.slice(-8).map(v => `<div><span class="p-tag">${esc(v.validFrom.slice(0, 16))} → ${esc(v.validTo ? v.validTo.slice(0, 16) : "now")}${v.recordedTo ? " · superseded" : ""}</span> ${esc(JSON.stringify(v.attributes).slice(0, 140))}</div>`).join("")}
    <h4>Relationships</h4>${d.relationship.map(r => `<div><span class="p-tag">${esc(r.label)}</span> ${r.above.map(x => "in <b>" + esc(x.title) + "</b>").join(", ")}${r.below.length ? " · holds " + r.below.slice(0, 12).map(x => esc(x.title)).join(", ") + (r.below.length > 12 ? " …" : "") : ""}</div>`).join("") || '<span class="p-tag">none</span>'}
    ${d.editable ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="p-btn sm primary" data-medit>Edit</button><button class="p-btn sm" data-mhide>${d.entity.state === "active" ? "Hide" : "Show again"}</button><select data-mhsel>${hiers.map(h => `<option value="${esc(h.key)}">${esc(h.label)}</option>`).join("")}</select><input data-mparent placeholder="under: key or identity" style="max-width:200px"><button class="p-btn sm" data-mrelate>Relate</button></div>` : ""}`);
  const box = document.getElementById("modal"), put = async b => { try { await api("/platform/records/entity/" + encodeURIComponent(uid), "PUT", b); toast("Saved"); await render(); mOpen(uid); } catch (e) { toast(e.message, "error"); } };
  if (!d.editable || !box) return;
  box.querySelector("[data-medit]").onclick = () => mForm("Edit " + d.entity.title, d.registry.declared, d.entity.attributes, b => api("/platform/records/entity/" + encodeURIComponent(uid), "PUT", b));
  box.querySelector("[data-mhide]").onclick = () => put({ listed: d.entity.state !== "active" });
  box.querySelector("[data-mrelate]").onclick = () => put({ relate: { hierarchy: box.querySelector("[data-mhsel]").value, parent: box.querySelector("[data-mparent]").value.trim() } });
}
function wireMaster() {
  const k = $("#mKind"), a = $("#mAt"), dc = $("#mDeclare");
  if (k) k.onchange = () => { mKind = k.value; render(); };
  if (a) a.onchange = () => { mAt = a.value ? new Date(a.value).toISOString() : ""; render(); };
  if (dc) dc.onclick = async () => {
    const { owners, kinds } = await api("/platform/records");
    const mm = modal(`<div class="p-modal-head"><h3>New kind of record</h3><button data-mclose>✕</button></div><div class="p-form"><label><span>Key — like clinic.ward *</span><input id="mdKey"></label><label><span>Name *</span><input id="mdLabel"></label>
      <label><span>Owner</span><select id="mdOwner">${owners.map(o => `<option>${esc(o)}</option>`).join("")}</select></label><label><span>Extends</span><select id="mdExt"><option value="">Record</option>${kinds.filter(x => x.record).map(x => `<option value="${esc(x.kind)}">${esc(x.label)}</option>`).join("")}</select></label>
      <label><span>Facts, one per line — key : type (text, number, integer, boolean, instant, list, node)</span><textarea id="mdAttrs" rows="4" placeholder="beds : integer"></textarea></label><button class="p-btn primary" id="mdSave">Declare</button></div>`);
    (mm || document).querySelector("#mdSave").onclick = async () => {
      const q = id => document.getElementById(id).value.trim();
      const attributes = q("mdAttrs").split("\n").map(l => l.split(":").map(x => x.trim())).filter(x => x[0]).map(([key, type]) => ({ key, type: type || "text" }));
      try { await api("/platform/records/kinds", "POST", { kind: q("mdKey"), label: q("mdLabel"), owner: q("mdOwner"), extends: q("mdExt") || undefined, attributes }); mKind = q("mdKey"); document.getElementById("modal").innerHTML = ""; toast("Declared — a platform can now be set up to keep it"); render(); } catch (e) { toast(e.message, "error"); }
    };
  };
  document.querySelectorAll("[data-mopen]").forEach(b => b.onclick = () => mOpen(b.dataset.mopen));
  document.querySelectorAll("[data-mkind]").forEach(p => {
    const q = p.querySelector("[data-mq]"), n = p.querySelector("[data-mnew]"), hd = p.querySelector("[data-mhid]");
    if (hd) hd.onchange = () => { mHidden = hd.checked; render(); };
    if (q) q.onchange = () => { mq[p.dataset.mkind] = q.value; render(); };
    if (n) n.onclick = async () => { const d = await api("/platform/records/kind/" + encodeURIComponent(p.dataset.mkind)); mForm("New " + d.label, d.attributes, {}, b => api("/platform/records/kind/" + encodeURIComponent(p.dataset.mkind), "POST", { ...b, hierarchy: p.dataset.mhier || undefined, under: p.dataset.munder || undefined })); };
  });
}
async function vUniverseLeaf(key, meta) {
  const own = await vMasterLeaf(key, meta); if (own != null) return own;
  await gMeta();
  const d = await api("/ucos/universes").catch(err => { console.error("[tolerated failure] js/platform.js", err); return null; });
  const uni = d && (d.universes || []).find(x => x.key === key || x.entity_key === key);
  const title = meta.label.replace(/^\S+\s/, "");
  const icon = meta.label.match(/^\S+/)?.[0] || "◈";
  if (!uni) {
    return gBar(title, icon, "This capability is declared in the constitutional corpus but is not yet bound to a registry record. Nothing is broken — the leaf is reached, and the platform reports the gap honestly instead of faking empty data.", 0)
      + `<div class="p-panel"><div class="p-empty">Not instantiated in this registry.
        <div style="margin-top:10px"><button class="p-btn sm primary" data-uvinst="1">⚡ Instantiate universes from the constitution</button></div></div></div>`;
  }
  const head = gBar(title, icon, "The " + esc(uni.name) + " universe — declared in " + esc(uni.source_doc) + " line " + (uni.source_line || "?") + ", registered as a foundation and instantiated as a live entity (Article 4.2). Fields are derived from the corpus itself; no per-universe code exists.", 1)
    + `<div class="p-cards">
      <div class="p-stat"><em>Concepts</em><b>${stat2(uni.concepts || 0)}</b></div>
      <div class="p-stat"><em>Records</em><b>${stat2(uni.records || 0)}</b></div>
      <div class="p-stat"><em>Lifecycle</em><b>${esc(uni.lifecycle || "—")}</b></div>
      <div class="p-stat"><em>Entity</em><b style="font-size:13px">${esc(uni.entity_key)}</b></div>
    </div>`;
  const served = (G.entities || []).some(e => e.key === uni.entity_key);
  return head
    + (served ? await gTable(uni.entity_key)
      : `<div class="p-panel"><div class="p-empty">Universe entity <code>${esc(uni.entity_key)}</code> holds ${stat2(uni.records || 0)} record(s). Browse them in Data Studio.</div>
         <div style="margin-top:8px"><button class="p-btn sm primary" data-uv="${esc(uni.entity_key)}">Open in Data Studio →</button></div></div>`);
}
function wireLeaf(key) {
  wireMaster(); wireG();
  const b = key && mScreens && mScreens[key];
  if (b && b.view && WIREFNS[b.view]) WIREFNS[b.view]();
  document.querySelectorAll("[data-uv]").forEach(b => b.onclick = () => { window.__entityJump = b.dataset.uv; view = "studio"; render(); });
  const inst = document.querySelector("[data-uvinst]");
  if (inst) inst.onclick = async () => {
    try { const r = await api("/ucos/universes/instantiate", "POST", {}); toast((r.stats && r.stats.coverage === 100) ? "All universes instantiated" : "Instantiated " + r.instantiated + " of " + r.discovered); render(); }
    catch (e) { toast(e.message); }
  };
}

/* 02 · Knowledge — the industry/category tree. The taxonomy endpoint returns a nested
   tree (industry → category → subcategory), so the view walks it recursively rather than
   flattening the hierarchy: an operator sees the taxonomy the way it is declared. */
async function vTaxonomy() {
  await gMeta();
  const t = await api("/taxonomy");
  const renderNode = (n, d) => `<details class="p-node" ${d < 1 ? "open" : ""} style="margin-left:${d * 14}px">
    <summary><span class="p-ico">${esc(n.icon || "📂")}</span> <b>${esc(n.name)}</b>
      <span class="p-tag">${esc(n.level || "—")}${n.key ? " · " + esc(n.key) : ""}</span>
      ${n.active ? "" : '<span class="p-tag" style="background:var(--p-red);color:#fff">inactive</span>'}</summary>
    ${(n.children || []).map(c => renderNode(c, d + 1)).join("")}</details>`;
  const root = ((t.levels || []).find(l => l.root) || {}).key;
  const roots = (t.tree || []).filter(n => n.level === root);
  return gBar("Industry · Categories", "🗂️", "The platform's canonical industry → category tree. Every store inherits this taxonomy; nothing here is per-store.", roots.length)
    + `<div class="p-panel">${roots.map(n => renderNode(n, 0)).join("") || '<div class="p-empty">No taxonomy seeded</div>'}</div>`
    + await gTable("taxonomy");
}
/* 02 · Knowledge — brands & manufacturers across stores, through the generic
   platform-data reader (both are standard entities, so no bespoke handler is needed). */
async function vBrands() {
  await gMeta();
  return gBar("Brands · Manufacturers", "🏷️", "The brand and manufacturer registry — the knowledge layer a catalog's provenance resolves against, platform-wide.", 2)
    + await gTable("brand") + await gTable("supplier");
}
/* 09 · Platform — the capability tree: every capability and its sub-capabilities grouped
   by domain, showing which are enabled for the chosen tenant. The constitutional "one
   canonical home" view of what the platform composes from. */
async function vCapabilityTree() {
  capData = await api("/capabilities" + (capTenant ? "?tenant_id=" + encodeURIComponent(capTenant) : ""));
  capTenant = capData.tenant_id;
  const d = capData;
  const byDomain = {};
  for (const c of d.catalog) (byDomain[c.domain] = byDomain[c.domain] || []).push(c);
  const DOMAINS = Object.fromEntries((capData.domains || []).map(x => [x.key, x.name]));
  const tenantOpts = (d.tenants || []).map(t => `<option value="${t.id}" ${t.id === capTenant ? "selected" : ""}>${t.master ? "★ Master platform" : "deployment · " + esc(t.name)} · ${esc(t.slug)}</option>`).join("");
  const domHtml = Object.keys(byDomain).map(dom => {
    const caps = byDomain[dom];
    const on = caps.filter(c => c.on).length;
    /* a capability's params ARE its sub-capabilities — each a tunable facet the platform
       composes, so the tree nests them under their parent capability. */
    const capHtml = caps.map(c => `<details class="p-node" ${c.on ? "open" : ""}>
      <summary><span class="p-ico">${c.on ? "✅" : "⚪"}</span> <b>${esc(c.label || c.key)}</b>
        <code style="font-size:11px">${esc(c.key)}</code>
        <span class="p-tag">${Object.keys(c.params || {}).length} sub-capabilities</span></summary>
      <div style="padding:6px 0 6px 18px;display:flex;flex-direction:column;gap:4px">
        ${Object.entries(c.params || {}).map(([k, p]) => `<div class="p-tag">${esc(p.label || k)} <code style="font-size:10px">${esc(p.type)}${p.unit ? " · " + esc(p.unit) : ""}</code>${p.description ? " — " + esc(p.description) : ""}</div>`).join("") || '<div class="p-empty">No sub-capabilities declared</div>'}
        ${c.description ? `<div style="font-size:12px;color:var(--p-muted)">${esc(c.description)}</div>` : ""}
      </div></details>`).join("");
    return `<div class="p-panel"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <h2 style="margin:0">${DOMAINS[dom] ? esc(DOMAINS[dom]) : "◈ " + esc(dom)}</h2>
      <span class="p-tag">${on}/${caps.length} enabled</span></div>${capHtml}</div>`;
  }).join("");
  return gBar("Capability Tree", "🌳", "Every capability in the constitutional registry and its sub-capabilities, grouped by domain. Toggle and tune in Capabilities; this is the map of what composes.", d.catalog.length)
    + `<div class="p-panel"><label style="font-size:12px">Tenant scope
        <select id="capTenant">${tenantOpts}</select></label></div>`
    + (domHtml || '<div class="p-empty">No capabilities registered</div>');
}
function wireCapabilityTree() {
  const sel = $("#capTenant");
  if (sel) sel.onchange = () => { capTenant = sel.value; render(); };
}
/* 09 · Platform — the composition engine. Application = Capability Composition: any
   declared capability (a universe, a catalog capability, a dataset) is materialized as a
   data model + API + workflow + UI + dashboard + security policy, derived from its own
   declaration. This view is the platform's build surface — an operator picks a declared
   capability and the platform composes it, never the reverse. Every row resolves to real
   machinery; nothing here is a mock. */
let composeFilter = "";
async function vCompose() {
  const c = await api("/compose/candidates");
  const led = await api("/compose/ledger").catch(() => ({ ledger: [] }));
  const ledger = led.ledger || [];
  const k = composeFilter || "";
  const match = x => !k || (x.label + " " + x.key + " " + (x.home || "") + " " + (x.source || "")).toLowerCase().includes(k.toLowerCase());
  const CAP = 120;
  const group = (title, icon, list, note) => {
    const rows = list.filter(match);
    return `<div class="p-panel"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
      <h2 style="margin:0">${icon} ${esc(title)}</h2><span class="p-tag">${rows.length}${rows.length > CAP ? " shown of " + list.length : " · all"}</span>
      ${note ? `<span style="font-size:12px;color:var(--p-muted)">${note}</span>` : ""}</div>
      <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Capability</th><th>Key</th><th>Declared in</th><th>Home</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.slice(0, CAP).map(x => `<tr>
        <td><b>${esc(x.label)}</b>${x.concepts ? ` <span class="p-tag">${x.concepts} concepts</span>` : ""}</td>
        <td><code style="font-size:11px">${esc(x.key)}</code></td>
        <td><span class="p-tag">${esc(x.source || "—")}</span></td>
        <td style="font-size:12px">${esc(x.home || "—")}</td>
        <td>${x.composed ? '<span class="badge canonical">composed</span>' : '<span class="p-tag">declared</span>'}</td>
        <td style="white-space:nowrap">${x.composed
          ? `<button class="p-btn sm" data-recomp="${esc(x.key)}" title="Re-derive from the current declaration">Recompose</button>
             <button class="p-btn sm" data-manifest="${esc(x.key)}" title="Every artifact the composition produced">Manifest</button>`
          : `<button class="p-btn sm primary" data-comp="${esc(x.key)}" title="Materialize this capability's full application surface">Compose</button>`}</td></tr>`).join("")
        || `<tr><td colspan="6" class="p-empty">${k ? "No match for “" + esc(k) + "”" : "Nothing declared"}</td></tr>`}</tbody></table></div></div>`;
  };
  return `<div class="p-head"><h2>🧬 Composition Engine</h2>
    <p class="p-sub">The constitution's central claim, made mechanical — <b>Application = Capability Composition</b>. Compose any declared capability and the platform materializes its data model, REST API, lifecycle workflow, console UI, dashboard and security policy from the declaration itself. This path contains no per-capability code, so a capability the corpus adds tomorrow composes with no new code anywhere.</p></div>
  <div class="p-cards">
    <div class="p-stat"><em>Universes</em><b>${stat2(c.counts.universe)}</b><small>declared in the corpus</small></div>
    <div class="p-stat"><em>Capabilities</em><b>${stat2(c.counts.capability)}</b><small>in the catalog</small></div>
    <div class="p-stat"><em>Datasets</em><b>${stat2(c.counts.entity)}</b><small>declared entities</small></div>
    <div class="p-stat"><em>Composed</em><b>${stat2(c.counts.composed)}</b><small>materialized so far</small></div>
  </div>
  <div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
    <input class="p-search" id="compQ" placeholder="Filter capabilities by name, key or source…" value="${esc(k)}" style="flex:1;min-width:240px">
    <span class="p-tag">${stat2(ledger.length)} composition${ledger.length === 1 ? "" : "s"} in the ledger</span>
  </div>
  ${group("Universes", "🧬", c.universes, "the constitutional corpus's own declarations")}
  ${group("Capabilities", "⚙️", c.capabilities, "the configurable platform's catalog")}
  ${group("Datasets", "🧱", c.entities, "the platform's declared entities")}
  <div class="p-panel"><h2>🧾 Composition ledger</h2>
    <p style="margin:0 0 10px;color:var(--p-muted);font-size:13px">Append-only — every composition and recomposition is recorded with its provenance, so the platform's evolution is itself traceable (Article 7 — Evolution Governance).</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Capability</th><th>Model</th><th>Declared in</th><th class="num">Records</th><th>Composed</th></tr></thead>
    <tbody>${ledger.map(e => `<tr>
      <td><b>${esc(e.capability)}</b></td>
      <td><code style="font-size:11px">${esc(e.key)}</code></td>
      <td><span class="p-tag">${esc(e.source || "—")}</span></td>
      <td class="num">${stat2(e.records || 0)}</td>
      <td>${esc(String(e.composed_at || "").replace("T", " ").slice(0, 19))}</td></tr>`).join("")
      || `<tr><td colspan="5" class="p-empty">Nothing composed yet — compose a capability above.</td></tr>`}</tbody></table></div></div>`;
}
function wireCompose() {
  const q = $("#compQ");
  if (q) {
    let tm;
    q.oninput = () => { clearTimeout(tm); const pos = q.selectionStart; tm = setTimeout(() => { render().then(() => { const n = $("#compQ"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { console.error("[tolerated failure] js/platform.js", e); } } }); }, 400); };
    q.onkeydown = e => { if (e.key === "Enter") { clearTimeout(tm); render(); } };
  }
  const act = async (key, path, ok) => {
    try { const r = await api(path, "POST", {}); toast(ok + ": " + ((r.model && r.model.label) || key)); render(); }
    catch (e) { toast(e.message); }
  };
  $$("#vBody [data-comp]").forEach(b => b.onclick = () => act(b.dataset.comp, "/compose/" + encodeURIComponent(b.dataset.comp), "Composed"));
  $$("#vBody [data-recomp]").forEach(b => b.onclick = () => act(b.dataset.recomp, "/compose/" + encodeURIComponent(b.dataset.recomp) + "/recompose", "Recomposed"));
  $$("#vBody [data-manifest]").forEach(b => b.onclick = async () => {
    try {
      const m = await api("/compose/" + encodeURIComponent(b.dataset.manifest));
      const a = m.artifacts || {};
      const row = (label, v) => `<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px solid var(--p-border);font-size:13px"><span style="min-width:130px;color:var(--p-muted)">${label}</span><span>${v}</span></div>`;
      modal(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><h3 style="margin:0">🧬 ${esc(m.capability)}</h3>
        <span class="p-tag">${esc(m.key)}</span><span style="flex:1"></span>
        <button class="p-btn sm" data-mclose>✕</button></div>
        ${row("Declared in", `<span class="p-tag">${esc(m.source || "—")}</span>`)}
        ${row("Records", `<b>${stat2(m.records || 0)}</b> in the composed dataset`)}
        ${row("Data model", `<code>${esc((a.dataModel || {}).key || "—")}</code> · ${((a.dataModel || {}).fields || 0)} fields · <code>${esc((a.dataModel || {}).endpoint || "")}</code>`)}
        ${row("API", (((a.api || {}).rest || []).map(x => `<code style="font-size:11px">${esc(x)}</code>`).join(" ") || "—"))}
        ${row("Workflow", `<code>${esc((a.workflow || {}).key || "—")}</code> · ${(((a.workflow || {}).steps || []).length)} states · ${(((a.workflow || {}).config || {}).grammar || []).length} grammar tokens`)}
        ${row("UI", `${(((a.ui || {}).listFields || []).length)} list fields · ${(((a.ui || {}).formFields || []).length)} form fields · ${(((a.ui || {}).surfaces || []).join(", ") || "")}`)}
        ${row("Dashboard", `<code>${esc((a.dashboard || {}).key || "—")}</code> · ${(((a.dashboard || {}).widgets || []).length)} widgets`)}
        ${row("Security", `read: ${esc((((a.security || {}).roles || {}).read || []).join(", "))} · write: ${esc((((a.security || {}).roles || {}).write || []).join(", "))}`)}
        ${row("Composed", esc(String(m.composed_at || "").replace("T", " ").slice(0, 19)))}`);
    } catch (e) { toast(e.message); }
  });
}
/* the dedicated views — the console's purpose-built surfaces. Every leaf whose resolver
   is { v: ... } lands here; the generic paths below never re-implement them. */
/* the dedicated views — the console's purpose-built surfaces. Every leaf whose resolver
   is { v: ... } lands here. VIEWFNS produces the HTML; WIREFNS attaches the behaviour and
   runs strictly AFTER innerHTML is assigned, so a wiring pass never looks up a detached
   DOM node (the order bug that made gproducts throw on a null #gpNew). */
const VIEWFNS = {
  dash: () => vDash(),
  "master-platform": () => vMasterPlatform(),
  /* where, for whom and for what anything applies — the shared rules screen (js/rules-ui.js) */
  applicability: () => `<div id="rulesRoot"></div>`,
  tenants: () => vTenants(),
  plans: () => vPlans(),
  subs: () => vSubs(),
  invoices: () => vInvoices(),
  billing: () => vBillingOps(),
  gproducts: () => vGproducts(),
  "master-review": () => vMasterReview(),
  "platform-setup": () => vPlatformSetup(),
  "tenant-wizard": () => vTenantWizard(),
  "master-permissions": () => vMasterPermissions(),
  modules: () => vModules(),
  providers: () => vProviders(),
  ucii: () => vUCII(),
  ucos: () => vUCOS(),
  universes: () => vUniverses(),
  domains: () => vDomains(),
  foundations: () => vFoundations(),
  trace: () => vTrace(),
  ai: () => vAI(),
  offers: () => vGlobalOffers(),
  runtime: () => vRuntime(),
  capabilities: () => vCapabilities(),
  compose: () => vCompose(),
  policies: () => vPolicies(),
  identity: () => viewIdentity(),
  "identity-templates": () => viewIdentityTemplates(),
  themes: () => vThemes(),
  dashboards: () => vDashboards(),
  definitions: () => vDefinitions(),
  geo: () => vGeo(),
  monitor: () => vMonitor(),
  audit: () => vAudit(),
  gops: () => vGops(),
  gorders: () => vGorders(),
  gcatalog: () => vGcatalog(),
  gb2b: () => vGb2b(),
  gmarket: () => vGmarket(),
  gfinance: () => vGfinance(),
  goffers: () => vGoffers(),
  gsupport: () => vGsupport(),
  gcontent: () => vGcontent(),
  grisk: () => vGrisk(),
  gteam: () => vGteam(),
  ganalytics: () => vGanalytics(),
  gdata: () => vGdata(),
  taxonomy: () => vTaxonomy(),
  brands: () => vBrands(),
  "capability-tree": () => vCapabilityTree(),
  "meta-lists": () => vMetaLists(),
  presets: () => vPresets(),
  "goip-fabrics": () => vGoipFabrics(),
  "goip-registry": () => vGoipRegistry(),
  "kernel-kinds": () => vKernelKinds(),
  "kernel-kind": () => vKernelKind(),
  "kernel-hierarchies": () => vKernelHierarchies(),
  "kernel-hierarchy": () => vKernelHierarchy(),
  "kernel-identifiers": () => vKernelIdentifiers(),
  "kernel-identifier": () => vKernelIdentifier(),
  "ucos-domains": () => vUcosDomains(),
  "ucos-primitives": () => vUcosPrimitives(),
  "ucos-terms": () => vUcosTerms(),
  "ucos-alignment": () => vUcosAlignment(),
  "ucos-registry": () => vUcosRegistry(),
  /* the Data Studio: a universe's Records button hands the entity over through
     __entityJump; consume it here and replay the preset click in WIREFNS, once the
     Load button actually exists in the DOM. */
  studio: () => { window.__studioPreset = window.__entityJump; window.__entityJump = null; return vStudio(window.__studioPreset); },
  provisioning: () => vProvisioning(),
  registries: () => vRegistries(),
  padmins: () => vPAdmins(),
  roles: () => vRoles(),
  users: () => vUsers(),
  manual: () => { window.open("/docs/user-manual.html", "_blank"); return Promise.resolve('<div class="p-empty">Opened the User Manual in a new tab.</div>'); },
  architecture: () => { window.open("/docs/architecture.html", "_blank"); return Promise.resolve('<div class="p-empty">Opened the Architecture reference in a new tab.</div>'); },
};
const WIREFNS = {
  applicability: () => LXRulesUI.mount($("#rulesRoot"), { api, base: "/platform/rules", scope: "platform" }),
  billing: () => wireBillingOps(),
  gproducts: () => wireGproducts(),
  "master-review": () => wireMasterReview(),
  "platform-setup": () => wirePlatformSetup(),
  "tenant-wizard": () => wireTenantWizard(),
  "master-permissions": () => wireMasterPermissions(),
  modules: () => wireModules(),
  ucii: () => wireUCII(),
  ucos: () => wireUCOS(),
  "ucos-domains": () => wireUcosDomains(),
  "ucos-primitives": () => wireUcosPrimitives(),
  "ucos-terms": () => wireUcosTerms(),
  "ucos-alignment": () => wireUcosAlignment(),
  "ucos-registry": () => wireUcosRegistry(),
  universes: () => wireUniverses(),
  domains: () => wireDomains(),
  foundations: () => wireFoundations(),
  trace: () => wireTrace(),
  offers: () => wireGlobalOffers(),
  runtime: () => wireRuntime(),
  capabilities: () => wireCapabilities(),
  compose: () => wireCompose(),
  policies: () => wirePolicies(),
  provisioning: () => wireProvisioning(),
  identity: () => wireIdentity(),
  "identity-templates": () => wireIdentityTemplates(),
  themes: () => wireThemes(),
  dashboards: () => wireDashboards(),
  definitions: () => wireDefinitions(),
  geo: () => wireGeoFx(),
  "master-platform": () => wireMaster(),
  "capability-tree": () => wireCapabilityTree(),
  studio: () => { wireStudio(); if (window.__studioPreset) { const b = document.querySelector("#studioLoad"); if (b) b.click(); } },
  gops: () => wireG(),
  gorders: () => wireG(),
  gcatalog: () => wireG(),
  gb2b: () => wireG(),
  gmarket: () => wireG(),
  gfinance: () => wireG(),
  goffers: () => wireG(),
  gsupport: () => wireG(),
  gcontent: () => wireG(),
  grisk: () => wireG(),
  gteam: () => wireG(),
  ganalytics: () => wireG(),
  gdata: () => { wireG(); wireGdata(); },
  padmins: () => wirePAdmins(),
  roles: () => wireRoles(),
  users: () => { wireG(); wireUsers(); },
  "goip-fabrics": () => wireGoipFabrics(),
  "kernel-kinds": () => wireKernelKinds(),
  "kernel-kind": () => wireKernelKind(),
  "kernel-hierarchies": () => wireKernelHierarchies(),
  "kernel-hierarchy": () => wireKernelHierarchy(),
  "kernel-identifiers": () => wireKernelIdentifiers(),
  "kernel-identifier": () => wireKernelIdentifier(),
};

function wireGoipFabrics() {
  document.querySelectorAll("[data-gfabric]").forEach(card => {
    card.onclick = () => { view = "goip-registry"; history.pushState(null, "", "?name=" + encodeURIComponent(card.dataset.gfabric)); render(); };
  });
}
function wireKernelKinds() {
  document.querySelectorAll("[data-kind]").forEach(card => {
    card.onclick = () => { view = "kernel-kind"; history.pushState(null, "", "?kind=" + encodeURIComponent(card.dataset.kind)); render(); };
  });
}
function wireKernelKind() {
  const btn = document.querySelector("#kindEdit");
  if (btn) btn.onclick = () => toast("Kind editing coming soon — use API directly");
}
function wireKernelHierarchies() {
  document.querySelectorAll("[data-hierarchy]").forEach(card => {
    card.onclick = () => { view = "kernel-hierarchy"; history.pushState(null, "", "?hierarchy=" + encodeURIComponent(card.dataset.hierarchy)); render(); };
  });
}
function wireKernelHierarchy() {
  const refreshBtn = document.querySelector("#hierRefresh");
  if (refreshBtn) refreshBtn.onclick = () => render();
  const addRootBtn = document.querySelector("#hierAddRoot");
  if (addRootBtn) addRootBtn.onclick = () => toast("Add root node coming soon — use API directly");
  document.querySelectorAll("[data-place]").forEach(btn => {
    btn.onclick = () => toast("Place under… coming soon — use API directly");
  });
}
function wireKernelIdentifiers() {
  document.querySelectorAll("[data-scheme]").forEach(card => {
    card.onclick = () => { view = "kernel-identifier"; history.pushState(null, "", "?scheme=" + encodeURIComponent(card.dataset.scheme)); render(); };
  });
}
function wireKernelIdentifier() {
  const testBtn = document.querySelector("#identTestBtn");
  const testInput = document.querySelector("#identTest");
  const resultEl = document.querySelector("#identResult");
  if (testBtn && testInput) {
    testBtn.onclick = async () => {
      const scheme = new URLSearchParams(window.location.search).get("scheme");
      const value = testInput.value.trim();
      if (!value) return;
      const { valid, error } = await api("/platform/kernel/identifiers/test", "POST", { scheme, value }).catch(() => ({ valid: false, error: "Request failed" }));
      resultEl.textContent = valid ? "✅ Valid" : "❌ " + (error || "Invalid");
      resultEl.className = valid ? "p-tag ok" : "p-tag danger";
    };
  }
  const saveBtn = document.querySelector("#identSave");
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const scheme = new URLSearchParams(window.location.search).get("scheme");
      const payload = {
        title: document.querySelector("#identTitle")?.value || "",
        pattern: document.querySelector("#identPattern")?.value || "",
        check: document.querySelector("#identCheck")?.value || "",
        authority: document.querySelector("#identAuthority")?.value || "",
        places: (document.querySelector("#identPlaces")?.value || "").split(",").map(s => s.trim()).filter(Boolean)
      };
      const r = await api("/platform/kernel/identifiers/" + encodeURIComponent(scheme), "POST", payload).catch(e => ({ error: String(e) }));
      if (r.error) return toast("Failed: " + r.error);
      toast("Scheme saved");
      render();
    };
  }
}
let gOn = "";
async function render() {
  /* a search belongs to the screen it was typed on */
  if (gOn !== view) { gOn = view; G.q = ""; }
  shell('<div class="p-empty">Loading…</div>');
  const body = $("#vBody");
  try {
    const meta = NAVKEY[view];
    if (!meta) { body.innerHTML = await vDash(); return; }
    /* a leaf the admin's role does not grant never renders, even by direct URL — the
       back-end refuses the same call, so this is defence in depth, not the gate itself */
    if (view !== "dash" && !canSee(view)) {
      const r = meta.res || {};
      body.innerHTML = `<div class="p-empty">🔒 Your platform role does not grant access to “${esc(meta.label.replace(/^\S+\s/, ""))}”.${P.user && P.user.role ? ` <span class="p-tag">role: ${esc(P.user.role)}</span>` : ""}</div>`;
      return;
    }
    const r = meta.res || {};
    if (r.v && VIEWFNS[r.v]) { body.innerHTML = await VIEWFNS[r.v](); if (WIREFNS[r.v]) WIREFNS[r.v](); }
    else if (r.e) { body.innerHTML = await vEntityLeaf(r.e, meta); wireLeaf(); }
    else if (r.u) { body.innerHTML = await vUniverseLeaf(r.u, meta); wireLeaf(r.u); }
    else body.innerHTML = await vDash();
  } catch (e) { body.innerHTML = `<div class="p-empty">⚠️ ${esc(e.message)}</div>`; }
}
document.addEventListener("click", e => { if (e.target.closest("[data-mclose]")) { const mm = document.getElementById("modal"); if (mm) mm.innerHTML = ""; } }); /* __mclose */
(async function boot() {
  /* the unified console (/console.html) loads this bundle inside its own scope and
     drives the views itself; a guest-loaded bundle must not paint #app or it would
     clobber the one shell. LX_GUEST is set by that console's bundle wrapper */
  if (typeof LX_GUEST !== "undefined" && LX_GUEST) return;
  try {
    const me = await api("/platform/me");
    if (me.money) window.LX_MONEY = me.money;
    if (!me.admin) {
      $("#app").innerHTML = `<div class="p-login"><div class="p-login-box"><h1>LUXORA</h1><p>Platform Console</p>
        <form id="pf" class="p-form"><label><span>Email</span><input id="pe" type="email" required></label>
        <label><span>Password</span><input id="pp" type="password" required></label>
        <button class="p-btn primary" style="width:100%">Sign in</button></form>
        <p class="p-err hidden" id="pfErr" style="color:var(--p-red);font-size:13px;margin:10px 0 0"></p>
        <p class="hint" id="pfHint"></p>
        <p class="hint" id="pfStores">Store consoles: loading…</p></div></div>`;
      api("/stores").then(st => { const el = document.getElementById("pfStores"); if (el) el.innerHTML = "Store consoles: " + (st.stores || []).map(x => `<a href="/console.html?scope=store&store=${esc(x.slug)}">${esc(x.name)}</a>`).join(" · ") + " · <a href='/index.html'>Storefronts</a>"; }).catch(err => console.error("[tolerated failure] js/platform.js", err));
      api("/platform/hint").then(h => { const el = document.getElementById("pfHint"); if (el && h.demo && h.email) el.innerHTML = "Owner sign-in: <code>" + esc(h.email) + "</code>" + (h.password ? " / <code>" + esc(h.password) + "</code>" : "") + " — set via env PLATFORM_EMAIL / PLATFORM_PASSWORD."; }).catch(err => console.error("[tolerated failure] js/platform.js", err));
      $("#pf").onsubmit = async e => {
        e.preventDefault();
        try { await api("/platform/login", "POST", { email: $("#pe").value, password: $("#pp").value }); boot(); }
        catch (err) { const b = document.getElementById("pfErr"); if (b) { b.innerHTML = "⚠️ " + linkify(err.message); b.classList.remove("hidden"); } toast(err.message); }
      };
      return;
    }
    P.user = me.admin;
    /* the platform console's own RBAC: the admin's grants filter the nav, and a view
       outside them is refused with the same voice the store console uses. An owner's
       grant arrives as ['*'] and everything stays visible. */
    P.allowed = Array.isArray(me.allowed) ? me.allowed : ["*"];
    render();
  } catch (e) { console.error(e); }
})();

async function vDocs() {
  return `<div class="p-head">
    <h2>📄 Architecture & User Manual</h2>
    <p class="p-sub">Documentation for LUXORA Platform</p>
  </div>
  <div class="p-card">
    <h3>📘 User Manual</h3>
    <p>Comprehensive guide for all platform roles (Platform Admin, Store Admin, Customers).</p>
    <p><a href="/docs/user-manual.html" target="_blank">View User Manual</a></p>
    
    <h3>🏛️ Architecture Documentation</h3>
    <p>Technical architecture, data models, and API specifications.</p>
    <p><a href="/docs/architecture.html" target="_blank">View Architecture</a></p>
    
    <h3>📚 Quick Links</h3>
    <ul>
      <li><a href="/docs/user-manual.html" target="_blank">User manual</a></li>
      <li><a href="/docs/platform-reference.html" target="_blank">Platform reference</a></li>
    </ul>
  </div>
  <div class="p-card">
    <h3>🔗 API Reference</h3>
    <p>See the platform API endpoints for integration.</p>
    <ul>
      <li><code>POST /api/goip/:capability</code> - GOIP value exchange capabilities</li>
      <li><code>GET /api/platform/security</code> - Security scorecard</li>
      <li><code>GET /healthz</code> - Health check</li>
    </ul>
  </div>`;
}

function wireDocs() {
  // Add click handlers if needed for docs page
}

/* Platform Policies — dynamic, data-driven platform behaviour. Each policy is a
   config_store row keyed policy.<category>; the console edits them live (no restart).
   The table keys on the BARE category (the store strips the policy. prefix), so edit and
   delete address the row the operator actually clicked. */
async function vPolicies() {
  const res = await api("/platform/policies");
  const list = res.policies || [];
  const rows = list.map(p => {
    let cfg = null;
    try { cfg = JSON.parse(p.value || "{}"); } catch (e) { console.error("[tolerated failure] js/platform.js", e); cfg = null; }
    const cat = String(p.key).replace(/^policy\./, "");
    return `<tr>
      <td><code>${esc(cat)}</code></td>
      <td>${cfg == null ? '<span class="badge failed">invalid JSON</span>'
        : `<pre style="max-width:560px;max-height:180px;overflow:auto;margin:0;font-size:12px">${esc(JSON.stringify(cfg, null, 1))}</pre>`}</td>
      <td style="white-space:nowrap">
        <button class="p-btn sm" data-poledit="${esc(cat)}">Edit</button>
        <button class="p-btn sm danger" data-poldel="${esc(cat)}">✕</button>
      </td>
    </tr>`;
  }).join("") || '<tr><td colspan="3" class="p-empty">No policies configured — add one above, or PUT /api/platform/policies/&lt;category&gt; from an integration.</td></tr>';
  return `<div class="p-panel"><h2>🔒 Platform Policies</h2>
    <p class="p-tag">Runtime-configurable platform behaviour — identity, SEO, reviews, search, checkout, features, provisioning. Edits take effect immediately; no restart.</p>
    <div style="margin:10px 0"><button class="p-btn primary" id="polAdd">+ Add Policy</button></div>
    <div class="p-tablewrap"><table class="p-table"><thead>
      <tr><th>Category</th><th>Configuration</th><th>Actions</th></tr>
    </thead><tbody>${rows}</tbody></table></div>
  </div>`;
}

/* one modal serves add and edit: category + a JSON editor seeded with the live value */
function policyModal(category, current) {
  const editing = !!category;
  const m = modal(`<div class="p-modal-head"><h3>${editing ? "Edit policy · " + esc(category) : "Add policy"}</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <label><span>Category</span><input type="text" id="polCat" ${editing ? "disabled" : ""} value="${esc(category || "")}" placeholder="seo · reviews · features · checkout…"></label>
      <label><span>Configuration (JSON)</span><textarea id="polJson" rows="10" style="font-family:ui-monospace,monospace;font-size:12px">${esc(current != null ? JSON.stringify(current, null, 2) : "{\n  \n}")}</textarea></label>
      <div class="p-err hidden" id="polErr" style="color:var(--p-red);font-size:13px;margin:6px 0"></div>
      <button class="p-btn primary" id="polSave">${editing ? "Save changes" : "Create policy"}</button>
    </div>`);
  m.querySelector("#polSave").onclick = async () => {
    const cat = m.querySelector("#polCat").value.trim().replace(/^policy\./, "");
    const err = m.querySelector("#polErr");
    if (!cat) { err.textContent = "Category required"; err.classList.remove("hidden"); return; }
    let cfg;
    try { cfg = JSON.parse(m.querySelector("#polJson").value || "{}"); }
    catch (e) { err.textContent = "Invalid JSON: " + e.message; err.classList.remove("hidden"); return; }
    try {
      await api(`/platform/policies/${encodeURIComponent(cat)}`, "PUT", cfg);
      m.innerHTML = ""; toast("Policy saved"); render();
    } catch (e) { err.textContent = e.message; err.classList.remove("hidden"); }
  };
}

function deletePolicy(key) {
  if (!confirm("Delete the " + key + " policy?")) return;
  api(`/platform/policies/${encodeURIComponent(key)}`, "DELETE")
    .then(() => { toast("Policy deleted"); render(); })
    .catch(e => toast(e.message));
}

async function wirePolicies() {
  const add = $("#polAdd");
  if (add) add.onclick = () => policyModal("", null);
  document.querySelectorAll("[data-poledit]").forEach(b => b.onclick = async () => {
    const cat = b.dataset.poledit;
    try { const r = await api(`/platform/policies/${encodeURIComponent(cat)}`); policyModal(cat, r.policy || {}); }
    catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-poldel]").forEach(b => b.onclick = () => deletePolicy(b.dataset.poldel));
}

/* Themes — every skin the storefront can wear. Presets are data (infinitely
   extendable: an operator dials a hue and names it, and it becomes a reusable
   theme), and any scope can override: platform → tenant → department → product. */
let thHue = 210, thDark = true;
async function vThemes() {
  const d = await api("/themes");
  const presets = d.presets || [];
  const assigns = (d.assignments || []).filter(a => a.scope !== "platform" || a.scope_key === "*");
  const swatch = p => `<div style="width:34px;height:34px;border-radius:9px;background:${p.preview || "linear-gradient(135deg,#999,#333)"};border:1px solid var(--p-line);flex:none"></div>`;
  const presetRows = presets.map(p => `<tr>
    <td>${swatch(p)}</td>
    <td><b>${esc(p.name)}</b><div class="p-tag" style="font-size:11px">${esc(p.key)} · ${p.built_in ? "built-in" : "operator"}</div></td>
    <td><span class="badge ${p.mood === "futurist" ? "failed" : "published"}">${esc(p.mood || "—")}</span></td>
    <td class="p-tag">${Object.keys(p.vars || {}).length} vars</td>
    <td style="white-space:nowrap">
      <button class="p-btn sm" data-thprev="${esc(p.key)}">Preview vars</button>
      <button class="p-btn sm primary" data-thassign="${esc(p.key)}">Assign…</button>
    </td></tr>`).join("");
  const assignRows = assigns.map(a => `<tr>
    <td><span class="badge published">${esc(a.scope)}</span></td>
    <td class="p-tag">${esc(a.scope_key)}</td>
    <td>${esc(a.theme_name || a.theme_key || "—")}</td>
    <td><button class="p-btn sm danger" data-thun="${a.scope}|${esc(a.scope_key)}">Clear</button></td></tr>`).join("");
  const live = await api("/themes/resolve").catch(() => ({}));
  return `
  <div class="p-panel"><h2>🎨 Themes · universal, data-driven skins</h2>
    <p class="p-tag">Every theme is a row in a registry — create one from any hue and it is live, no deploy. Assignments cascade: <b>product → department → tenant → platform</b>; the most specific wins. A live store's own settings remain the default unless a preset is assigned.</p>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap">
      <span class="badge published">live skin: ${esc((live.theme && live.theme.name) || "store settings")}</span>
      <span class="p-tag">${live.via ? "via " + esc(live.via) : "tenant settings.theme"}</span>
    </div>
    <div class="p-scroll-x" style="margin-bottom:14px"><table class="p-table"><thead><tr><th></th><th>Theme</th><th>Mood</th><th>Vars</th><th></th></tr></thead>
      <tbody>${presetRows || '<tr><td colspan="5" class="p-empty">No themes seeded yet</td></tr>'}</tbody></table></div>
    <h3>Generative studio — dial a hue, name it, keep it</h3>
    <p class="p-tag">The palette is a function of a hue, so the theme space is unbounded: the gallery above is finite, this dial is not. Preview live, then save the result as a permanent preset.</p>
    <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin:10px 0">
      <label style="display:flex;flex-direction:column;gap:4px"><span class="p-tag">Hue <b id="thHueVal">${thHue}°</b></span>
        <input type="range" id="thHue" min="0" max="359" value="${thHue}" style="width:220px;accent-color:var(--p-accent)"></label>
      <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="thDark" ${thDark ? "checked" : ""}> Dark mode</label>
      <button class="p-btn sm" id="thPreview">⚡ Preview</button>
      <span style="flex:1"></span>
      <input id="thName" placeholder="Theme name…" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:200px">
      <button class="p-btn sm primary" id="thSave">★ Save as preset</button>
    </div>
    <div id="thVars" class="p-tag" style="margin-top:6px">— press Preview —</div>
    <h3 style="margin-top:16px">Active assignments</h3>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Scope</th><th>Key</th><th>Theme</th><th></th></tr></thead>
      <tbody>${assignRows || '<tr><td colspan="4" class="p-empty">No overrides — the store wears its own settings.theme</td></tr>'}</tbody></table></div>
  </div>`;
}
function wireThemes() {
  const hue = document.getElementById("thHue");
  if (hue) hue.oninput = () => { document.getElementById("thHueVal").textContent = hue.value + "°"; thHue = Number(hue.value); };
  const dk = document.getElementById("thDark");
  if (dk) dk.onchange = () => { thDark = dk.checked; };
  const prev = document.getElementById("thPreview");
  if (prev) prev.onclick = async () => {
    try {
      const r = await api("/themes/preview?hue=" + thHue + (thDark ? "" : "&light=1"));
      const v = r.vars || {};
      document.getElementById("thVars").innerHTML = Object.keys(v).slice(0, 10)
        .map(k => "<code>" + k + "</code>=" + String(v[k]).slice(0, 28)).join(" · ") + " …";
      /* live-dress this console so the operator sees the skin in situ */
      const root = document.documentElement.style;
      for (const [k, val] of Object.entries(v)) if (k.startsWith("--")) root.setProperty(k, val);
    } catch (e) { toast(e.message); }
  };
  const save = document.getElementById("thSave");
  if (save) save.onclick = async () => {
    const name = document.getElementById("thName").value.trim();
    if (!name) return toast("name the theme first");
    try {
      const r = await api("/themes", "POST", { key: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"), name, hue: thHue, dark: thDark });
      if (r.ok) { toast("Theme '" + name + "' saved — assignable everywhere"); render(); }
      else toast(r.error || "save failed");
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll("[data-thassign]").forEach(b => b.onclick = async () => {
    const key = b.dataset.thassign;
    const scope = prompt("Scope for '" + key + "': platform | tenant | dept | product", "tenant");
    if (!scope) return;
    const scopeKey = prompt("Scope key (tenant id / dept key / product id; '*' for platform)", scope === "platform" ? "*" : String(window.__tenantId || 1));
    if (scopeKey == null) return;
    try {
      const r = await api("/themes/assign", "POST", { scope, scope_key: scopeKey, theme_key: key });
      toast(r.ok ? "Assigned " + key + " to " + scope + ":" + scopeKey : (r.error || "assign failed"));
      render();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-thprev]").forEach(b => b.onclick = () => {
    const p = (document.__presets || []).find(x => x.key === b.dataset.thprev);
    if (!p) return;
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(p.vars || {})) if (k.startsWith("--")) root.setProperty(k, v);
    toast("Previewing " + p.name + " on this console");
  });
  document.querySelectorAll("[data-thun]").forEach(b => b.onclick = async () => {
    const [scope, scopeKey] = b.dataset.thun.split("|");
    try { await api("/themes/unassign", "POST", { scope, scope_key: scopeKey }); toast("Override cleared"); render(); }
    catch (e) { toast(e.message); }
  });
}

/* Capabilities — the configuration layer. A store IS the set of capabilities it
   has switched on; every standard, quality, feature and functionality below is a
   row, tuned live from this console, and an archetype is a named reusable blend.
   No vendor or brand name is baked into any definition — parity with any platform
   is a consequence of the composition, never a label. */
let capData = null, capTenant = null;
async function vCapabilities() {
  capData = await api("/capabilities" + (capTenant ? "?tenant_id=" + encodeURIComponent(capTenant) : ""));
  capTenant = capData.tenant_id;
  const d = capData;
  const byDomain = {};
  for (const c of d.catalog) (byDomain[c.domain] = byDomain[c.domain] || []).push(c);
  const onCount = d.catalog.filter(c => c.on).length;
  const tenantOpts = (d.tenants || []).map(t => `<option value="${t.id}" ${t.id === capTenant ? "selected" : ""}>${t.master ? "★ Master platform" : "deployment · " + esc(t.name)} · ${esc(t.slug)}</option>`).join("");
  const presetRows = (d.presets || []).map(p => `<tr>
    <td><b>${esc(p.label)}</b><br><code>${esc(p.key)}</code></td>
    <td class="p-tag">${esc(p.description || "—")}</td>
    <td class="num">${Object.keys(p.capabilities || {}).length}</td>
    <td class="p-tag">${(p.universes || []).length ? (p.universes || []).map(u => `<code>${esc(u)}</code>`).join(" ") : "—"}</td>
    <td style="white-space:nowrap">
      <button class="p-btn sm primary" data-cappreset="${esc(p.key)}">Apply</button>
      <button class="p-btn sm danger" data-cappdel="${esc(p.key)}">✕</button></td></tr>`).join("");
  const DOMAINS = Object.fromEntries((capData.domains || []).map(x => [x.key, x.name]));
  const domLabel = dom => DOMAINS[dom] ? esc(DOMAINS[dom]) : "◈ " + esc(dom).replace(/^\w/, c => c.toUpperCase());
  const catHtml = Object.keys(byDomain).map(dom => {
    const rows = byDomain[dom].map(c => {
      const ps = c.params || {}, pkeys = Object.keys(ps);
      const pIn = pkeys.map(k => {
        const def = ps[k], v = (c.effective && c.effective[k] !== undefined) ? c.effective[k] : def.default;
        const lab = `<label style="display:flex;flex-direction:column;gap:2px;font-size:12px"><span class="p-tag">${esc(def.label || k)} <code style="font-size:10px">${esc(def.type)}${def.unit ? " · " + esc(def.unit) : ""}</code></span>`;
        if (def.type === "bool") return lab + `<input type="checkbox" data-capinp="${esc(c.key)}|${esc(k)}" ${v ? "checked" : ""}></label>`;
        if (def.type === "json") return lab + `<textarea data-capinp="${esc(c.key)}|${esc(k)}" rows="2" style="min-width:180px;font-family:monospace;font-size:12px">${esc(typeof v === "string" ? v : JSON.stringify(v))}</textarea></label>`;
        if (def.type === "number") return lab + `<input type="number" step="any" data-capinp="${esc(c.key)}|${esc(k)}" value="${esc(v)}"></label>`;
        return lab + `<input type="text" data-capinp="${esc(c.key)}|${esc(k)}" value="${esc(v)}"></label>`;
      }).join("");
      return `<tr>
        <td style="font-size:17px">${esc(c.icon || "▪")}</td>
        <td><b>${esc(c.label)}</b> ${c.edited ? '<span class="badge draft">edited</span>' : ""}<br><code>${esc(c.key)}</code></td>
        <td class="p-tag">${esc(c.description || "")}</td>
        <td style="white-space:nowrap">
          <span class="badge ${c.enabled ? "published" : "draft"}">${c.enabled ? "platform on" : "platform off"}</span><br>
          <button class="p-btn sm ${c.on ? "primary" : ""}" data-captoggle="${esc(c.key)}">${c.on ? "● ON for store" : "○ off"}</button></td>
        <td>${pkeys.length ? `<button class="p-btn sm" data-capcfg="${esc(c.key)}">⚙ ${pkeys.length}</button>` : '<span class="p-tag">no params</span>'}
          ${c.seeded_from === "operator" ? `<button class="p-btn sm danger" data-capdel="${esc(c.key)}" title="delete authored capability">✕</button>` : ""}</td></tr>
        ${pkeys.length ? `<tr class="capcfg" id="capcfg-${esc(c.key)}" style="display:none"><td colspan="5" style="background:var(--p-bg);padding:10px">
          <div style="display:flex;gap:14px;flex-wrap:wrap">${pIn}</div>
          <button class="p-btn sm primary" style="margin-top:8px" data-capsave="${esc(c.key)}">Save tuning</button>
          <span class="p-tag">defaults come from the catalog; your values override them for this store</span></td></tr>` : ""}`;
    }).join("");
    return `<h4 style="margin:16px 0 6px">${domLabel(dom)}</h4>
      <div class="p-scroll-x"><table class="p-table"><thead><tr><th></th><th>Capability</th><th>What it governs</th><th>State</th><th>Tuning</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
  }).join("");
  const checkList = d.catalog.map(c => `<label style="display:flex;gap:5px;align-items:center;font-size:12px;min-width:160px"><input type="checkbox" data-capnew="${esc(c.key)}"> ${esc(c.icon || "▪")} ${esc(c.label)}</label>`).join("");
  return `
  <div class="p-panel"><h2>⚙️ Capabilities · the configurable platform</h2>
    <p class="p-tag">A platform is not a template and no vendor name defines one — it is <b>the set of capabilities the master has switched on</b>. Everything below is a row: switch a capability on, tune its standards (weights, thresholds, fees, SLAs), and the master becomes that platform — an e-commerce platform, an ERP, a ride-hailing platform, a consultancy platform, or a type no one has named yet. The engines read this table at runtime and are inert while a capability is off, so changing a row is the whole deploy.</p>
    <div style="display:flex;gap:10px;align-items:center;margin:12px 0;flex-wrap:wrap">
      <label style="display:flex;gap:6px;align-items:center"><span class="p-tag">Composing</span>
        <select id="capTenant" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)">${tenantOpts}</select></label>
      <span class="badge published">${onCount} of ${d.catalog.length} on</span>
      ${d.composition && d.composition.preset ? `<span class="p-tag">archetype: <b>${esc(d.composition.preset)}</b></span>` : '<span class="p-tag">composed capability-by-capability</span>'}
    </div>
    <h3>Archetypes — named, reusable compositions</h3>
    <p class="p-tag">An archetype is a starter set. Applying one writes capability rows for the store; from that moment the store owns them and any tuning is kept.</p>
    <div class="p-scroll-x" style="margin-bottom:14px"><table class="p-table"><thead><tr><th>Archetype</th><th>Intent</th><th>Caps</th><th>Opens with content</th><th></th></tr></thead>
      <tbody>${presetRows || '<tr><td colspan="5" class="p-empty">No archetypes defined</td></tr>'}</tbody></table></div>
    <details><summary class="p-tag" style="cursor:pointer">＋ Define a new archetype (custom platform or service)</summary>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0">
        <input id="capNewKey" placeholder="key (e.g. blend_luxury)" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:210px">
        <input id="capNewLabel" placeholder="Label" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:180px">
        <input id="capNewDesc" placeholder="What it is for" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);flex:1;min-width:200px">
        <button class="p-btn sm primary" id="capNewSave">Create archetype</button>
      </div>
      <label style="display:flex;gap:6px;align-items:center;margin:4px 0 8px" class="p-tag"><input type="checkbox" id="capNewFromStore"> Take the capabilities <b>and their tuning</b> from the store being composed above (the ticks below are ignored)</label>
      <label style="display:flex;flex-direction:column;gap:3px;margin-bottom:8px"><span class="p-tag">Catalogue content a new store opens with — universe keys, comma-separated (see 12 · Architecture → Universes)</span>
        <input id="capNewUv" placeholder="uv_marketplace, uv_commerce_product" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)"></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">${checkList}</div></details>
    <details><summary class="p-tag" style="cursor:pointer">＋ Define a new capability (the catalog is open-ended — any platform, any domain)</summary>
      <p class="p-tag" style="margin:8px 0">The seeded catalog covers commerce. A platform beyond that — mobility, streaming, ERP, CRM, anything not yet named — is built by <b>defining its capabilities here</b> with typed parameters. Engines read them through the same <code>cap()</code> call, so a new domain is live the moment it is saved.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0">
        <input id="capDefKey" placeholder="key (e.g. surge_pricing)" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:190px">
        <input id="capDefLabel" placeholder="Label (e.g. Surge pricing)" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:180px">
        <input id="capDefDomain" placeholder="domain (e.g. mobility)" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:160px">
        <input id="capDefIcon" placeholder="🚗" maxlength="3" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:60px">
        <input id="capDefDesc" placeholder="what it governs" style="padding:7px 10px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);flex:2;min-width:220px">
        <button class="p-btn sm primary" id="capDefSave">Create capability</button>
      </div>
      <div id="capDefParams" style="display:flex;flex-direction:column;gap:6px;margin:6px 0 4px"></div>
      <button class="p-btn sm" id="capDefAddParam">＋ add parameter</button>
      <span class="p-tag"> each parameter is typed: number · bool · text · json — the type governs the form and the coercion </span>
    </details>
    ${catHtml}
  </div>`;
}
function wireCapabilities() {
  const sel = document.getElementById("capTenant");
  if (sel) sel.onchange = () => { capTenant = Number(sel.value); render(); };
  document.querySelectorAll("[data-captoggle]").forEach(b => b.onclick = async () => {
    const key = b.dataset.captoggle, on = /ON/.test(b.textContent);
    try {
      if (on) { await api("/capabilities/disable", "POST", { capability: key, tenant_id: capTenant }); toast(key + " switched off"); }
      else { await api("/capabilities/enable", "POST", { capability: key, tenant_id: capTenant }); toast(key + " switched on"); }
      render();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-capcfg]").forEach(b => b.onclick = () => {
    const row = document.getElementById("capcfg-" + b.dataset.capcfg);
    if (row) row.style.display = row.style.display === "none" ? "" : "none";
  });
  document.querySelectorAll("[data-capsave]").forEach(b => b.onclick = async () => {
    const key = b.dataset.capsave;
    const all = Array.from(document.querySelectorAll("[data-capinp]")).filter(el => el.dataset.capinp.startsWith(key + "|"));
    if (!all.length) return toast("no parameters to save");
    let saved = 0;
    for (const el of all) {
      const [, param] = el.dataset.capinp.split("|");
      const val = el.type === "checkbox" ? el.checked : el.value;
      try { await api("/capabilities/param", "POST", { capability: key, param, value: val, tenant_id: capTenant }); saved++; }
      catch (e) { toast(key + "." + param + ": " + e.message); return; }
    }
    toast(saved + " parameter" + (saved > 1 ? "s" : "") + " saved for " + key);
    render();
  });
  document.querySelectorAll("[data-cappreset]").forEach(b => b.onclick = async () => {
    try {
      const r = await api("/capabilities/preset/apply", "POST", { preset: b.dataset.cappreset, tenant_id: capTenant });
      toast("Archetype applied: " + Object.keys(r.capabilities || {}).length + " capabilities");
      render();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-cappdel]").forEach(b => b.onclick = async () => {
    if (!confirm("Delete archetype '" + b.dataset.cappdel + "'?")) return;
    try { await api("/capabilities/preset/delete", "POST", { preset: b.dataset.cappdel }); toast("Archetype deleted"); render(); }
    catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-capdel]").forEach(b => b.onclick = async () => {
    if (!confirm("Delete capability '" + b.dataset.capdel + "'? A store using it must switch it off first.")) return;
    try { await api("/capabilities/catalog/" + encodeURIComponent(b.dataset.capdel), "DELETE"); toast("Capability deleted"); render(); }
    catch (e) { toast(e.message); }
  });
  const ns = document.getElementById("capNewSave");
  if (ns) ns.onclick = async () => {
    const key = document.getElementById("capNewKey").value.trim();
    if (!key) return toast("give the archetype a key");
    /* from the store: every capability it has on, with the values it is tuned to */
    const fromStore = document.getElementById("capNewFromStore").checked;
    const capObj = {};
    if (fromStore) (capData.catalog || []).filter(c => c.on).forEach(c => { capObj[c.key] = { enabled: true, params: c.effective || {} }; });
    else Array.from(document.querySelectorAll("[data-capnew]")).filter(c => c.checked).forEach(c => { capObj[c.dataset.capnew] = { enabled: true, params: {} }; });
    if (!Object.keys(capObj).length) return toast(fromStore ? "that store has no capabilities switched on" : "select at least one capability");
    const universes = document.getElementById("capNewUv").value.split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
    try {
      await api("/capabilities/preset", "POST", { key, label: document.getElementById("capNewLabel").value.trim() || key, description: document.getElementById("capNewDesc").value.trim(), capabilities: capObj, universes });
      toast("Archetype '" + key + "' created — apply it to any store");
      render();
    } catch (e) { toast(e.message); }
  };
  /* ── capability authoring: the open-ended catalog ── */
  const paramRow = (i) => `<div style="display:flex;gap:6px;flex-wrap:wrap" data-capdefrow="${i}">
    <input placeholder="param key" data-capdef-pk style="padding:6px 9px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:150px">
    <input placeholder="label" data-capdef-pl style="padding:6px 9px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:150px">
    <select data-capdef-pt style="padding:6px 9px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)">
      ${((capData && capData.paramTypes) || []).map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}</select>
    <input placeholder="default value" data-capdef-pd style="padding:6px 9px;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg);width:150px"></div>`;
  let paramRows = 0;
  const addP = document.getElementById("capDefAddParam");
  if (addP) addP.onclick = () => {
    paramRows++;
    const host = document.getElementById("capDefParams");
    const wrap = document.createElement("div");
    wrap.innerHTML = paramRow(paramRows);
    host.appendChild(wrap.firstElementChild);
  };
  const ds = document.getElementById("capDefSave");
  if (ds) ds.onclick = async () => {
    const key = document.getElementById("capDefKey").value.trim();
    const label = document.getElementById("capDefLabel").value.trim();
    if (!key || !label) return toast("give the capability a key and a label");
    const params = {};
    document.querySelectorAll("[data-capdefrow]").forEach(row => {
      const pk = row.querySelector("[data-capdef-pk]").value.trim();
      if (!pk) return;
      const t = row.querySelector("[data-capdef-pt]").value;
      const raw = row.querySelector("[data-capdef-pd]").value;
      let d = raw;
      if (t === "number") d = raw === "" ? 0 : Number(raw);
      else if (t === "bool") d = /^(1|true|yes|on)$/i.test(raw);
      else if (t === "json") { try { d = raw === "" ? {} : JSON.parse(raw); } catch (e) { return toast("param '" + pk + "': invalid JSON default"); } }
      params[pk] = { type: t, default: d, label: row.querySelector("[data-capdef-pl]").value.trim() || pk };
    });
    try {
      await api("/capabilities/catalog", "POST", {
        key, label, domain: document.getElementById("capDefDomain").value.trim() || "custom",
        icon: document.getElementById("capDefIcon").value.trim() || "▪",
        description: document.getElementById("capDefDesc").value.trim(), params
      });
      toast("Capability '" + key + "' defined — switch it on for any store");
      render();
    } catch (e) { toast(e.message); }
  };
}

/* Dashboards & Reports — Architecture1 §394/§395 made visible. A dashboard is a runtime
    object: pick one and the engine renders every widget it declares, computed live from the
   entity each widget points at. The picker below is derived from the engine itself
   (entities, metrics, visualization kinds), and the "＋ widget" action is one row — the
   operator never writes code to get a new KPI. Reports (§395) run the same data through
   Data → Analytics → Visualization → Report on demand. */
let dbSel = null, dbEntities = [], dbWidgetDash = null;
async function vDashboards() {
  const [listRes, entRes, repRes] = await Promise.all([
    api("/dashboards").catch(() => ({ dashboards: [] })),
    api("/dashboards/entities").catch(() => ({ entities: [], metrics: [], kinds: [] })),
    api("/reports").catch(() => ({ reports: [] }))
  ]);
  const ds = listRes.dashboards || [];
  dbEntities = entRes.entities || [];
  const metrics = entRes.metrics || [], kinds = entRes.kinds || [];
  if (!dbSel || !ds.some(d => d.key === dbSel)) dbSel = ds.length ? ds[0].key : null;
  const active = dbSel ? await api("/dashboards/" + encodeURIComponent(dbSel)).catch(() => ({ widgets: [] })) : { widgets: [] };
  const renderWidget = w => {
    if (w.error) return `<div class="db-card" style="grid-column:span ${w.span || 3}"><div class="db-kpi-label">${esc(w.label)}</div><div class="p-tag" style="color:var(--p-danger)">⚠ ${esc(w.error)}</div></div>`;
    if (w.kind === "kpi") return `<div class="db-card" style="grid-column:span ${w.span || 3}">
      <div class="db-kpi-label">${esc(w.label)}</div>
      <div class="db-kpi-value">${fmtNum(w.value)}</div>
      <div class="p-tag">${esc(w.metric)}${w.column ? " · " + esc(w.column) : ""} · ${esc(w.entity)}</div></div>`;
    const buckets = w.buckets || [];
    const max = Math.max(1, ...buckets.map(b => Math.abs(Number(b.value) || 0)));
    if (w.kind === "bar") return `<div class="db-card" style="grid-column:span ${w.span || 3}">
      <div class="db-kpi-label">${esc(w.label)}</div>
      <div class="db-bars">${buckets.map(b => `<div class="db-bar-row"><span class="db-bar-k">${esc(String(b.key).slice(0, 22))}</span>
        <div class="db-bar-track"><div class="db-bar-fill" style="width:${Math.max(2, Math.abs(Number(b.value) || 0) / max * 100)}%"></div></div>
        <span class="db-bar-v">${fmtNum(b.value)}</span></div>`).join("") || '<div class="p-empty">no data</div>'}</div></div>`;
    if (w.kind === "donut") { const tot = buckets.reduce((a, b) => a + (Number(b.value) || 0), 0) || 1;
      let acc = 0;
      const segs = buckets.map((b, i) => { const frac = (Number(b.value) || 0) / tot; const seg = `<circle cx="32" cy="32" r="26" fill="none" stroke="hsl(${(i * 67 + 190) % 360} 70% 55%)" stroke-width="12" stroke-dasharray="${(frac * 163).toFixed(1)} 163" stroke-dashoffset="${(-acc * 163).toFixed(1)}" transform="rotate(-90 32 32)"></circle>`; acc += frac; return seg; }).join("");
      return `<div class="db-card" style="grid-column:span ${w.span || 3}"><div class="db-kpi-label">${esc(w.label)}</div>
        <div style="display:flex;gap:14px;align-items:center"><svg width="64" height="64" viewBox="0 0 64 64">${segs || '<circle cx="32" cy="32" r="26" fill="none" stroke="var(--p-line)" stroke-width="12"/>'}</svg>
        <div style="flex:1;min-width:0">${buckets.slice(0, 6).map((b, i) => `<div style="display:flex;justify-content:space-between;font-size:12px;padding:1px 0"><span style="color:var(--p-muted)"><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:hsl(${(i * 67 + 190) % 360} 70% 55%);margin-right:5px"></i>${esc(String(b.key).slice(0, 18))}</span><b>${fmtNum(b.value)}</b></div>`).join("") || '<div class="p-empty">no data</div>'}</div></div></div>`; }
    if (w.kind === "line") { const vals = buckets.map(b => Number(b.value) || 0); const mx = Math.max(1, ...vals), mn = Math.min(0, ...vals);
      const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1) * 100).toFixed(1)},${(100 - (v - mn) / Math.max(1, mx - mn) * 92).toFixed(1)}`).join(" ");
      return `<div class="db-card" style="grid-column:span ${w.span || 3}"><div class="db-kpi-label">${esc(w.label)}</div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:120px">${vals.length > 1 ? `<polyline points="${pts}" fill="none" stroke="var(--p-accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` : '<text x="50" y="50" text-anchor="middle" fill="var(--p-muted)" font-size="9">need 2+ points</text>'}</svg>
        <div class="p-tag">${buckets.length} groups · ${esc(w.dimension || "")}</div></div>`; }
    /* table */
    return `<div class="db-card" style="grid-column:span ${w.span || 3}"><div class="db-kpi-label">${esc(w.label)}</div>
      <table class="p-table" style="font-size:12px"><thead><tr><th>${esc(w.dimension || "group")}</th><th style="text-align:right">${esc(w.metric)}${w.column ? "(" + esc(w.column) + ")" : ""}</th></tr></thead>
      <tbody>${buckets.map(b => `<tr><td>${esc(String(b.key).slice(0, 30))}</td><td style="text-align:right"><b>${fmtNum(b.value)}</b></td></tr>`).join("") || '<tr><td colspan="2" class="p-empty">no data</td></tr>'}</tbody></table></div>`;
  };
  const entOpts = dbEntities.map(e => `<option value="${esc(e.key)}">${esc(e.icon || "🧩")} ${esc(e.label)}</option>`).join("");
  const widgetForm = `<details style="margin-top:14px"><summary style="cursor:pointer;padding:8px 0"><b>＋ Add a widget</b> <span class="p-tag">— a KPI is one row, computed by the engine</span></summary>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;padding:12px 0">
      <label><span class="p-tag">Label</span><input id="dwLabel" class="p-input" placeholder="e.g. Revenue this month"></label>
      <label><span class="p-tag">Visualization</span><select id="dwKind" class="p-input">${kinds.map(k => `<option value="${k}">${k}</option>`).join("")}</select></label>
      <label><span class="p-tag">Entity</span><select id="dwEntity" class="p-input">${entOpts}</select></label>
      <label><span class="p-tag">Metric</span><select id="dwMetric" class="p-input">${metrics.map(m => `<option value="${m}">${m}</option>`).join("")}</select></label>
      <label><span class="p-tag">Column (sum/avg/…)</span><input id="dwColumn" class="p-input" placeholder="total"></label>
      <label><span class="p-tag">Group by</span><input id="dwDim" class="p-input" placeholder="status"></label>
      <label><span class="p-tag">Span (1-6)</span><input id="dwSpan" class="p-input" type="number" min="1" max="6" value="3"></label>
      <button class="p-btn primary" id="dwAdd" style="align-self:end">＋ Add widget</button>
    </div>
    <div id="dwFields" class="p-tag"></div></details>`;
  const tabs = ds.map(d => `<button class="p-btn sm ${d.key === dbSel ? "primary" : ""}" data-dbtab="${esc(d.key)}">${esc(d.icon || "📊")} ${esc(d.name)}</button>`).join("")
    || '<span class="p-empty">No dashboards yet</span>';
  const reps = repRes.reports || [];
  const repRows = reps.map(r => `<tr>
    <td><b>${esc(r.name)}</b><div class="p-tag">${esc(r.key)} · ${esc(r.entity)}</div></td>
    <td><span class="badge ${r.kind === "Regulatory" ? "failed" : "published"}">${esc(r.kind)}</span></td>
    <td class="p-tag">${esc(r.schedule)}</td>
    <td class="p-tag">${esc(r.last_run ? String(r.last_run).slice(0, 16) : "never")}</td>
    <td style="white-space:nowrap"><button class="p-btn sm" data-reprun="${esc(r.key)}">▶ Run</button>
      <button class="p-btn sm danger" data-repdel="${esc(r.key)}">Delete</button></td></tr>`).join("");
  return `
  <div class="p-panel"><h2>📊 Dashboards · the universal dashboard engine (Architecture1 §394)</h2>
    <p class="p-tag">A dashboard is a <b>runtime object</b>: each widget below is a row pointing at an entity and a metric, computed live by one generic engine — no per-dashboard code, no deploy. Add a KPI with the form under any board; a new dashboard is a POST to <code>/api/dashboards</code>. Every visualization here (KPI · bars · donut · line · table) is drawn from the same two engine outputs: a scalar <code>value</code> or a list of <code>buckets</code>.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">${tabs}</div>
    ${active.widgets && active.widgets.length ? `<div class="db-grid" style="display:grid;grid-template-columns:repeat(6,1fr);gap:12px">${(active.widgets || []).map(renderWidget).join("")}</div>`
      : '<div class="p-empty" style="padding:20px">This dashboard has no widgets yet — add the first one below.</div>'}
    ${widgetForm}
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
      <button class="p-btn sm" id="dbNew">＋ New dashboard</button>
      ${dbSel ? `<button class="p-btn sm danger" id="dbDel">Delete this dashboard</button>` : ""}
    </div>
  </div>
  <div class="p-panel" style="margin-top:14px"><h2>📄 Reports · the reporting engine (Architecture1 §395)</h2>
    <p class="p-tag">A report is the pipeline the constitution names — <b>Data → Analytics → Visualization → Report</b> — declared as a row: entity, metrics, dimensions, cadence. Scheduled reports run when read; run any report on demand. Output is columns + rows, so a downstream tool or the <b>Data Studio</b> can dress it.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Report</th><th>Kind</th><th>Schedule</th><th>Last run</th><th></th></tr></thead>
      <tbody>${repRows || '<tr><td colspan="5" class="p-empty">No reports declared</td></tr>'}</tbody></table></div>
    <div id="repOut" style="margin-top:10px"></div>
  </div>`;
}
function fmtNum(v) { const n = Number(v); if (!isFinite(n)) return "—"; return Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 1 }) : String(Math.round(n * 100) / 100); }
function wireDashboards() {
  document.querySelectorAll("[data-dbtab]").forEach(b => b.onclick = () => { dbSel = b.dataset.dbtab; render(); });
  document.querySelectorAll("[data-reprun]").forEach(b => b.onclick = async () => {
    try {
      const r = await api("/reports/" + encodeURIComponent(b.dataset.reprun) + "/run");
      const el = document.getElementById("repOut");
      if (r.error) { el.innerHTML = '<div class="p-tag" style="color:var(--p-danger)">⚠ ' + esc(r.error) + '</div>'; return; }
      const cols = r.columns || [];
      el.innerHTML = `<h3 style="margin:10px 0 4px">${esc(r.report.name)} <span class="p-tag">${r.rows.length} rows · ${esc(new Date(r.generatedAt).toLocaleString())}</span></h3>
        <div class="p-scroll-x"><table class="p-table" style="font-size:12px"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>
        <tbody>${r.rows.slice(0, 25).map(row => `<tr>${cols.map(c => `<td>${esc(fmtNum(row[c]))}</td>`).join("")}</tr>`).join("") || '<tr><td colspan="' + cols.length + '" class="p-empty">no rows</td></tr>'}</tbody></table></div>`;
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-repdel]").forEach(b => b.onclick = async () => {
    try { await api("/reports/" + encodeURIComponent(b.dataset.repdel), "DELETE"); toast("Report deleted"); render(); }
    catch (e) { toast(e.message); }
  });
  const add = document.getElementById("dwAdd");
  if (add) add.onclick = async () => {
    const g = id => (document.getElementById(id) || {}).value || "";
    try {
      const r = await api("/dashboards/" + encodeURIComponent(dbSel) + "/widgets", "POST",
        { label: g("dwLabel") || "New KPI", kind: g("dwKind"), entity: g("dwEntity"), metric: g("dwMetric"), column: g("dwColumn"), dimension: g("dwDim"), span: Number(g("dwSpan")) || 3 });
      if (r.ok) { toast("Widget added — engine is computing it now"); render(); } else toast(r.error || "add failed");
    } catch (e) { toast(e.message); }
  };
  const ent = document.getElementById("dwEntity");
  if (ent) ent.onchange = () => {
    const e = dbEntities.find(x => x.key === ent.value);
    const el = document.getElementById("dwFields");
    if (el && e) el.textContent = "fields: " + e.fields.map(f => f.col || f.key).join(", ");
  };
  const nw = document.getElementById("dbNew");
  if (nw) nw.onclick = async () => {
    const name = prompt("Dashboard name", "My Dashboard");
    if (!name) return;
    try {
      const r = await api("/dashboards/new", "POST", { name, type: "Operational", audience: "admin" });
      if (r.ok) { dbSel = r.key; toast("Dashboard created — add widgets"); render(); } else toast(r.error || "create failed");
    } catch (e) { toast(e.message); }
  };
  const del = document.getElementById("dbDel");
  if (del) del.onclick = async () => {
    if (!confirm("Delete this dashboard and its widgets?")) return;
    try { await api("/dashboards/" + encodeURIComponent(dbSel), "DELETE"); dbSel = null; toast("Deleted"); render(); }
    catch (e) { toast(e.message); }
  };
}

async function viewIdentity() {
  try {
    const [settingsRes, providersRes, templatesRes, typesRes] = await Promise.all([
      api("/admin/identity-settings").catch(() => ({ settings: {} })),
      api("/admin/identity-providers").catch(() => ({ providers: [] })),
      api("/platform/identity-templates").catch(() => ({ templates: [] })),
      api("/admin/identity-provider-types").catch(() => ({ types: [] }))
    ]);
    const settings = settingsRes.settings || {};
    const providers = providersRes.providers || [];
    const templates = templatesRes.templates || [];
    const pTypes = typesRes.types || [];
    
    const password = settings.password || {};
    const mfa = settings.mfa || {};
    const session = settings.session || {};
    const login = settings.login || {};
    
    return `<div class="card">
      <h3>🔐 Identity & Authentication Configuration</h3>
      <div class="form-group">
        <label>Password Policy</label>
        <div class="grid grid-2">
          <input type="number" id="minLen" value="${password.minLength || 8}" min="6" max="64" placeholder="Min Length">
          <input type="number" id="expiryDays" value="${password.expiryDays || 0}" min="0" max="365" placeholder="Expiry Days">
        </div>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
          <label class="checkbox-group"><input type="checkbox" id="reqUpper" ${password.requireUppercase ? 'checked' : ''}> Require Uppercase</label>
          <label class="checkbox-group"><input type="checkbox" id="reqNumbers" ${password.requireNumbers ? 'checked' : ''}> Require Numbers</label>
          <label class="checkbox-group"><input type="checkbox" id="reqSpecial" ${password.requireSpecialChars ? 'checked' : ''}> Require Special Chars</label>
        </div>
      </div>
      
      <div class="form-group">
        <label>Multi-Factor Authentication</label>
        <label class="checkbox-group"><input type="checkbox" id="mfaEnabled" ${mfa.enabled ? 'checked' : ''}> Enable MFA</label>
        <label class="checkbox-group"><input type="checkbox" id="mfaAdmin" ${mfa.requireForAdmin ? 'checked' : ''}> Require for Admins</label>
      </div>
      
      <div class="form-group">
        <label>Session Settings</label>
        <div class="grid grid-3">
          <input type="number" id="sessTimeout" value="${session.timeoutMinutes || 120}" min="5" max="1440" placeholder="Timeout (min)">
          <input type="number" id="sessMax" value="${session.maxConcurrent || 3}" min="1" max="10" placeholder="Max Concurrent">
          <input type="number" id="sessRemember" value="${session.rememberMeDays || 30}" min="1" max="365" placeholder="Remember Me">
        </div>
      </div>
      
      <div class="form-group">
        <label>Login Settings</label>
        <div class="grid grid-2">
          <input type="number" id="maxAttempts" value="${login.maxAttempts || 5}" min="1" max="20" placeholder="Max Attempts">
          <input type="number" id="lockout" value="${login.lockoutMinutes || 30}" min="1" max="240" placeholder="Lockout (min)">
        </div>
        <label class="checkbox-group" style="margin-top:8px"><input type="checkbox" id="guestCheckout" ${login.allowGuestCheckout ? 'checked' : ''}> Allow Guest Checkout</label>
      </div>
      
      <button class="btn" data-act="save-identity">Save Settings</button>
    </div>
    
    <div class="card" style="margin-top:16px">
      <h3>🔌 Identity Providers</h3>
      <div id="providersList" class="grid" style="grid-template-columns:1fr">
        ${providers.map(p => `
          <div class="card" style="border:1px solid var(--border-color);margin-bottom:8px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div>
                <b>${esc(p.name)}</b>
                <span class="badge" style="margin-left:8px">${esc(p.provider_type)}</span>
                <span class="badge ${p.enabled ? 'badge-success' : ''}" style="margin-left:8px">${p.enabled ? 'Enabled' : 'Disabled'}</span>
              </div>
              <div>
                <button class="btn-icon" data-act="edit-provider" data-id="${esc(p.id)}">✎</button>
                <button class="btn-icon" style="color:var(--danger)" data-act="delete-provider" data-id="${esc(p.id)}">✕</button>
              </div>
            </div>
          </div>
        `).join('') || '<p class="alert alert-info">No providers configured. Click + Add Provider below.</p>'}
      </div>
      <button class="btn" style="margin-top:12px" data-act="add-provider">+ Add Provider</button>
    </div>
    
    <div class="card" style="margin-top:16px">
      <h3>📋 Apply Global Template</h3>
      <div class="grid grid-2">
        <select id="tmplSelect" class="form-group">
          <option value="">-- Select a template --</option>
          ${templates.map(t => `<option value="${t.id}">${esc(t.name)}${t.is_default ? ' (Default)' : ''}</option>`).join('')}
        </select>
        <select id="tmplTenant" class="form-group">
          ${P.tenants.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.slug)})</option>`).join('')}
        </select>
      </div>
      <button class="btn btn-outline" id="applyTmplBtn">Apply template to store</button>
    </div>
    
    <div class="card" style="margin-top:16px">
      <h3>🔧 Provider Types</h3>
      <p class="p-tag">The vocabulary of authentication kinds is registry data — the flow each row names is how the login engine routes it. Add one and the Add-Provider form can use it.</p>
      ${pTypes.map(t => `
        <div class="card" style="border:1px solid var(--border-color);margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div><b>${esc(t.label || t.key)}</b> <span class="badge" style="margin-left:8px">${esc(t.key)}</span>${t.flow ? ` <span class="badge" style="margin-left:4px">${esc(t.flow)} flow</span>` : ""}${t.delivery ? ` <span class="badge" style="margin-left:4px">${esc(t.delivery)}</span>` : ""}</div>
            <span class="p-tag">${(t.fields || []).length} config field(s): ${(t.fields || []).map(esc).join(", ") || "—"}</span>
          </div>
        </div>
      `).join("") || '<p class="alert alert-info">No provider types registered.</p>'}
      <button class="btn" style="margin-top:12px" id="ptAddBtn">+ New provider type</button>
    </div>`;
  } catch (e) {
    return `<div class="card" style="color:var(--danger)">Error: ${esc(e.message)}</div>`;
  }
}

async function saveIdentity() {
  const body = {
    password: {
      minLength: parseInt(document.getElementById("minLen").value) || 8,
      requireUppercase: !!document.getElementById("reqUpper").checked,
      requireNumbers: !!document.getElementById("reqNumbers").checked,
      requireSpecialChars: !!document.getElementById("reqSpecial").checked,
      expiryDays: parseInt(document.getElementById("expiryDays").value) || 0
    },
    mfa: {
      enabled: !!document.getElementById("mfaEnabled").checked,
      requireForAdmin: !!document.getElementById("mfaAdmin").checked
    },
    session: {
      timeoutMinutes: parseInt(document.getElementById("sessTimeout").value) || 120,
      maxConcurrent: parseInt(document.getElementById("sessMax").value) || 3,
      rememberMeDays: parseInt(document.getElementById("sessRemember").value) || 30
    },
    login: {
      maxAttempts: parseInt(document.getElementById("maxAttempts").value) || 5,
      lockoutMinutes: parseInt(document.getElementById("lockout").value) || 30,
      allowGuestCheckout: !!document.getElementById("guestCheckout").checked
    }
  };
  try {
    await api("/admin/identity-settings", "PUT", body);
    toast("Settings saved");
    viewIdentity();
  } catch (e) {
    toast("Error: " + e.message);
  }
}

/* Apply a global identity template to a store — the target is ALWAYS an explicit tenant id
   chosen in the console (a platform store selector), never a hardcoded store. Shared by the
   Identity view's apply control and the Identity Templates view's per-row Apply action. */
async function applyIdentityTemplate(templateId, tenantId) {
  if (!templateId) return toast("Select a template");
  if (!tenantId) return toast("Select a target store");
  try {
    const r = await api(`/platform/identity-templates/${templateId}/apply`, "POST", { tenant_id: Number(tenantId) });
    toast(`Template applied to ${esc(r.slug)}${r.providers ? ` · ${r.providers} provider(s)` : ""}`);
    render();
  } catch (e) { toast("Error: " + e.message); }
}

/* the provider type list and the per-type config form are both DERIVED from the registry
   (identity-provider-types), so a type created in the Provider Types card — including its
   own config fields and the flow it routes through — is immediately selectable here with no
   second place to maintain. The types the last render fetched are cached; a caller that
   arrives cold (the button is on the same page) falls back to a fetch. */
let _idpTypes = null;
async function _providerTypes() {
  if (_idpTypes && _idpTypes.length) return _idpTypes;
  try { const r = await api("/admin/identity-provider-types"); _idpTypes = r.types || []; } catch (e) { console.error("[tolerated failure] js/platform.js", e); _idpTypes = []; }
  return _idpTypes;
}
const SECRET_FIELD_RE = /secret|password|cert/i;
function _providerFieldInput(key) {
  const secret = SECRET_FIELD_RE.test(key);
  return `<div class="form-group"><label>${esc(key)}${secret ? " (sealed at rest)" : ""}</label>
    <input type="${secret ? "password" : "text"}" id="pf_${esc(key)}" placeholder="${esc(key)}"></div>`;
}
/* add — or, given an existing provider, edit — an identity provider. On edit the type is
   fixed, non-secret fields are prefilled, and a secret left blank keeps its sealed value. */
async function addProvider(existing) {
  const types = await _providerTypes();
  if (!types.length) return toast("Create a provider type first");
  let cur = {};
  if (existing) { try { cur = typeof existing.config === "string" ? JSON.parse(existing.config || "{}") : (existing.config || {}); } catch (e) { console.error("[tolerated failure] js/platform.js", e); cur = {}; } }
  const modal = document.createElement("div");
  modal.className = "modal-overlay";
  modal.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3 class="modal-title">${existing ? "Edit" : "Add"} Identity Provider</h3>
        <button class="btn-icon" data-act="close-overlay">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>Provider Type</label>
          <select id="provTypeAdd">
            ${types.map(t => `<option value="${esc(t.key)}">${esc(t.label || t.key)} · ${esc(t.flow || "external")} flow</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label>Name</label>
          <input type="text" id="provNameAdd" placeholder="e.g., Company SSO">
        </div>
        <div id="provFieldsAdd"></div>
        <div class="form-group checkbox-group">
          <input type="checkbox" id="provEnabledAdd" checked>
          <label>Enabled</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" data-act="close-overlay">Cancel</button>
        <button class="btn" data-act="save-provider">Save</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const typeSelect = modal.querySelector("#provTypeAdd");
  const fieldsDiv = modal.querySelector("#provFieldsAdd");

  const renderFields = () => {
    const type = types.find(t => t.key === typeSelect.value) || {};
    const fields = type.fields || [];
    fieldsDiv.innerHTML = fields.length
      ? fields.map(_providerFieldInput).join("")
      : `<p class="p-tag">This type takes no configuration fields.</p>`;
  };
  typeSelect.onchange = renderFields;
  if (existing) {
    typeSelect.value = existing.provider_type; typeSelect.disabled = true;
    modal.querySelector("#provNameAdd").value = existing.name || "";
    modal.querySelector("#provEnabledAdd").checked = !!existing.enabled;
  }
  renderFields();
  if (existing) for (const [k, v] of Object.entries(cur)) {
    const el = modal.querySelector("#pf_" + CSS.escape(k));
    if (el && !SECRET_FIELD_RE.test(k) && typeof v !== "object") el.value = v;
  }

  window.saveProviderAdd = async () => {
    const type = typeSelect.value;
    const name = document.getElementById("provNameAdd")?.value.trim();
    const enabled = document.getElementById("provEnabledAdd")?.checked;
    if (!name) return toast("Enter provider name");

    const config = {};
    const t = types.find(x => x.key === type) || {};
    for (const f of (t.fields || [])) {
      const el = document.getElementById("pf_" + f);
      if (el && el.value !== "") config[f] = el.value;
    }

    try {
      await api("/admin/identity-providers", "PUT", existing ? { id: existing.id, provider_type: type, name, enabled, config } : { provider_type: type, name, enabled, config });
      toast(existing ? "Provider updated" : "Provider added");
      modal.remove();
      viewIdentity();
    } catch (e) {
      toast("Error: " + e.message);
    }
  };
}
async function editProvider(id) {
  const r = await api("/admin/identity-providers").catch(() => ({ providers: [] }));
  const p = (r.providers || []).find(x => String(x.id) === String(id));
  if (!p) return toast("Provider not found");
  return addProvider(p);
}
async function deleteProvider(id) {
  if (!confirm("Delete this identity provider? Users who sign in with it will need another method.")) return;
  const r = await api("/admin/identity-providers/" + encodeURIComponent(id), "DELETE");
  if (r && r.error) return toast("Error: " + r.error);
  toast("Provider deleted");
  viewIdentity();
}
/* the identity view's buttons are wired by delegation (data-act) — inline onclick
   attributes need CSP 'unsafe-inline', which the platform no longer allows */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  if (act === "save-identity") saveIdentity();
  else if (act === "add-provider") addProvider();
  else if (act === "edit-provider") editProvider(b.dataset.id);
  else if (act === "delete-provider") deleteProvider(b.dataset.id);
  else if (act === "close-overlay") { const o = b.closest(".modal-overlay"); if (o) o.remove(); }
  else if (act === "save-provider") { if (window.saveProviderAdd) window.saveProviderAdd(); }
});
async function addProviderType() {
  const flows = (await api("/meta").catch(() => ({}))).identityFlows || [];
  /* the modal() helper owns the markup (the hand-rolled version's ✕ targeted a class the
     overlay never had, so it could never close). The registry shape is {key, label, fields[]};
     fields are config keys an instance of this type carries. */
  const m = modal(`<div class="p-modal-head"><h3>Create provider type</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <label><span>Key (e.g. ldap, saml)</span><input type="text" id="ptKey" placeholder="custom"></label>
      <label><span>Label (e.g. LDAP, SAML)</span><input type="text" id="ptLabel" placeholder="Custom Provider"></label>
      <label><span>Flow — how this kind proves the claim</span><select id="ptFlow">
        ${flows.map(f => `<option value="${esc(f.key)}">${esc(f.key)} — ${esc(f.name)}</option>`).join("")}
      </select></label>
      <label><span>Config fields — one key per line (e.g. url, cert, ttl)</span><textarea id="ptFields" rows="4" placeholder="url&#10;cert&#10;domains"></textarea></label>
      <div class="p-err hidden" id="ptErr" style="color:var(--p-red);font-size:13px;margin:6px 0"></div>
      <button class="p-btn primary" id="ptGo">Create</button>
    </div>`);
  m.querySelector("#ptGo").onclick = async () => {
    const key = m.querySelector("#ptKey").value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const label = m.querySelector("#ptLabel").value.trim();
    const flow = m.querySelector("#ptFlow").value;
    const err = m.querySelector("#ptErr");
    if (!key || !label) { err.textContent = "Key and label are required"; err.classList.remove("hidden"); return; }
    const fields = m.querySelector("#ptFields").value.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    try {
      await api("/admin/identity-provider-types", "POST", { key, label, flow, fields });
      _idpTypes = null;   /* the new type is pickable in the Add-Provider form immediately */
      m.innerHTML = ""; toast("Provider type created"); render();
    } catch (e) { err.textContent = e.message; err.classList.remove("hidden"); }
  };
}
/* the identity-template form's configuration fields, rendered for create AND edit so the
   two cannot drift; p is the prefix that separates the two sets of inputs */
function tmplConfigFields(p, c) {
  c = c || {};
  const pw = c.password || {}, mfa = c.mfa || {}, se = c.session || {}, lg = c.login || {};
  return `
  <h4>Password Policy</h4>
  <label><span>Min Length</span><input type="number" id="${p}PwdMin" value="${pw.minLength || 12}" min="6" max="64"></label>
  <label><span>Require Uppercase</span><input type="checkbox" id="${p}PwdUpper" ${pw.requireUppercase ? "checked" : ""}></label>
  <label><span>Require Numbers</span><input type="checkbox" id="${p}PwdNum" ${pw.requireNumbers ? "checked" : ""}></label>
  <label><span>Require Special</span><input type="checkbox" id="${p}PwdSpec" ${pw.requireSpecialChars ? "checked" : ""}></label>
  <label><span>Expiry (days)</span><input type="number" id="${p}PwdExpiry" value="${pw.expiryDays != null ? pw.expiryDays : 90}" min="0" max="365"></label>
  <h4>MFA</h4>
  <label><span>Enable MFA</span><input type="checkbox" id="${p}MfaEnabled" ${mfa.enabled ? "checked" : ""}></label>
  <label><span>Require for Admins</span><input type="checkbox" id="${p}MfaAdmin" ${mfa.requireForAdmin ? "checked" : ""}></label>
  <h4>Session</h4>
  <label><span>Timeout (minutes)</span><input type="number" id="${p}SessTimeout" value="${se.timeoutMinutes || 120}" min="5" max="1440"></label>
  <label><span>Max Concurrent</span><input type="number" id="${p}SessMax" value="${se.maxConcurrent || 3}" min="1" max="10"></label>
  <h4>Login</h4>
  <label><span>Max Attempts</span><input type="number" id="${p}LoginMax" value="${lg.maxAttempts || 5}" min="1" max="20"></label>
  <label><span>Lockout (minutes)</span><input type="number" id="${p}LoginLockout" value="${lg.lockoutMinutes || 30}" min="1" max="240"></label>`;
}
function collectTmplConfig(p) {
  return {
    password: {
      minLength: parseInt($(`#${p}PwdMin`).value) || 12,
      requireUppercase: !!$(`#${p}PwdUpper`).checked,
      requireNumbers: !!$(`#${p}PwdNum`).checked,
      requireSpecialChars: !!$(`#${p}PwdSpec`).checked,
      expiryDays: parseInt($(`#${p}PwdExpiry`).value) || 0
    },
    mfa: { enabled: !!$(`#${p}MfaEnabled`).checked, requireForAdmin: !!$(`#${p}MfaAdmin`).checked },
    session: { timeoutMinutes: parseInt($(`#${p}SessTimeout`).value) || 120, maxConcurrent: parseInt($(`#${p}SessMax`).value) || 3 },
    login: { maxAttempts: parseInt($(`#${p}LoginMax`).value) || 5, lockoutMinutes: parseInt($(`#${p}LoginLockout`).value) || 30 }
  };
}

async function viewIdentityTemplates() {
  const res = await api("/platform/identity-templates");
  /* the apply modal lists every tenant the platform operates — ensure the list is loaded
     even when the operator arrives here without visiting the tenants view first */
  if (!P.tenants.length) P.tenants = (await api("/platform/tenants")).tenants || [];
  const templates = res.templates || [];
  const rows = templates.map(t => `<tr>
      <td><b>${esc(t.name)}</b> ${t.is_default ? '<span class="badge published">★ default</span>' : ""}<div class="p-tag" style="font-size:11px">${esc(t.description || "")}</div></td>
      <td style="white-space:nowrap">
        <button class="p-btn sm primary" data-tmplapply="${t.id}">Apply →</button>
        <button class="p-btn sm" data-tmpledit="${t.id}">Edit</button>
        <button class="p-btn sm danger" data-tmpldel="${t.id}">✕</button>
      </td>
    </tr>`).join("") || '<tr><td colspan="2" class="p-empty">No templates yet — create one above.</td></tr>';
  return `<div class="p-panel"><h2>📋 Global Identity Templates</h2>
    <p class="p-tag">Centralized identity configurations. Apply one to ANY store from the table — the target store is chosen per action, never assumed.</p>
    <div class="p-form" style="max-width:520px">
      <h3>Create Template</h3>
      <label><span>Name</span><input type="text" id="tmplName" placeholder="e.g., Enterprise SSO"></label>
      <label><span>Description</span><input type="text" id="tmplDesc" placeholder="SSO + MFA + strong passwords"></label>
      <label><span>Set as default</span><input type="checkbox" id="tmplDefault"></label>
      ${tmplConfigFields("tmpl", {})}
      <button class="p-btn primary" id="tmplSave">Create Template</button>
    </div>
    <h3 style="margin-top:18px">Saved Templates</h3>
    <div class="p-tablewrap"><table class="p-table"><thead>
      <tr><th>Template</th><th>Actions</th></tr>
    </thead><tbody>${rows}</tbody></table></div>
  </div>`;
}

async function saveTemplate() {
  const name = $("#tmplName").value.trim();
  if (!name) return toast("Enter template name");
  try {
    await api("/platform/identity-templates", "POST", {
      name, description: $("#tmplDesc").value, config: collectTmplConfig("tmpl"), is_default: !!$("#tmplDefault").checked
    });
    toast("Template created");
    render();
  } catch (e) { toast("Error: " + e.message); }
}

/* real edit: the PUT route exists, so edit in place — never the old delete-and-recreate
   hack that silently discarded the template and its apply history */
async function editTemplate(id) {
  try {
    const res = await api(`/platform/identity-templates/${id}`);
    const t = res.template;
    const cfg = t.config || {};
    const m = modal(`<div class="p-modal-head"><h3>Edit · ${esc(t.name)}</h3><button data-mclose>✕</button></div>
      <div class="p-form" style="max-width:520px">
        <label><span>Name</span><input type="text" id="edName" value="${esc(t.name)}"></label>
        <label><span>Description</span><input type="text" id="edDesc" value="${esc(t.description || "")}"></label>
        <label><span>Set as default</span><input type="checkbox" id="edDefault" ${t.is_default ? "checked" : ""}></label>
        ${tmplConfigFields("ed", cfg)}
        <button class="p-btn primary" id="edSave">Save changes</button>
      </div>`);
    m.querySelector("#edSave").onclick = async () => {
      const name = m.querySelector("#edName").value.trim();
      if (!name) return toast("Name required");
      try {
        await api(`/platform/identity-templates/${id}`, "PUT", {
          name, description: m.querySelector("#edDesc").value, config: collectTmplConfig("ed"), is_default: !!m.querySelector("#edDefault").checked
        });
        m.innerHTML = ""; toast("Template updated"); render();
      } catch (e) { toast("Error: " + e.message); }
    };
  } catch (e) { toast("Error: " + e.message); }
}

async function deleteTemplate(id) {
  if (!confirm("Delete this template?")) return;
  try {
    await api(`/platform/identity-templates/${id}`, "DELETE");
    toast("Template deleted");
    render();
  } catch (e) { toast("Error: " + e.message); }
}

/* apply a template to a store: the target is an explicit per-action choice (any store the
   platform operates), so no template is ever welded to one store */
function applyTemplateModal(id) {
  const m = modal(`<div class="p-modal-head"><h3>Apply identity template</h3><button data-mclose>✕</button></div>
    <div class="p-form">
      <label><span>Target store</span>
        <select id="atTenant">${P.tenants.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.slug)})</option>`).join("")}</select>
      </label>
      <p class="p-tag">The store's identity settings and providers are replaced by the template.</p>
      <button class="p-btn primary" id="atGo">Apply template</button>
    </div>`);
  m.querySelector("#atGo").onclick = () => { const tid = m.querySelector("#atTenant").value; m.innerHTML = ""; applyIdentityTemplate(id, tid); };
}

async function wireIdentityTemplates() {
  const save = $("#tmplSave");
  if (save) save.onclick = () => saveTemplate();
  document.querySelectorAll("[data-tmplapply]").forEach(b => b.onclick = () => applyTemplateModal(b.dataset.tmplapply));
  document.querySelectorAll("[data-tmpledit]").forEach(b => b.onclick = () => editTemplate(b.dataset.tmpledit));
  document.querySelectorAll("[data-tmpldel]").forEach(b => b.onclick = () => deleteTemplate(b.dataset.tmpldel));
}

/* ═══════════════════ PLATFORM ADMIN ACCOUNTS + ROLES ═══════════════════
   The console's own user base, each carrying a ROLE that decides what this
   console shows them and what the API accepts from them (lib/prbac.js).
   The seed creates one platform owner with full access; this view is the
   only way to add more operators and to scope what they may do.
   Mirrors the store console's Team & Roles page: a role table (data), a
   member table with an inline role picker, a create form, an edit modal
   and confirm-on-delete. Self-deletion and deleting the last admin are
   refused server-side; the UI greys them out too. */
async function vPAdmins() {
  const res = await api("/platform/admins");
  const admins = res.admins || [];
  const roles = res.roles || [];
  const me = (P.user && P.user.id) || null;
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("padmins");
  const roleTag = a => a.role ? `<span class="badge">${esc(a.role)}</span>` : '<span class="badge published">owner</span>';
  const rows = admins.map(a => `<tr>
      <td><b>${esc(a.name)}</b> ${a.id === me ? '<span class="badge published">you</span>' : ""}</td>
      <td>${esc(a.email)}</td>
      <td>${canWrite && a.id !== me
        ? `<select data-parole="${a.id}">${roles.map(r => `<option value="${esc(r.key)}" ${a.role === r.key ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>`
        : roleTag(a)}</td>
      <td class="p-tag">${esc(String(a.created_at || "").slice(0, 19))}</td>
      <td style="white-space:nowrap">
        <button class="p-btn sm" data-paedit="${a.id}">Edit</button>
        <button class="p-btn sm" data-pamfa="${a.id}" ${a.id === me ? "disabled" : ""} title="For someone who lost their phone and recovery codes">Reset two-step</button>
        <button class="p-btn sm danger" data-padel="${a.id}" ${a.id === me ? "disabled title='You cannot delete your own account'" : ""}>✕</button>
      </td>
    </tr>`).join("") || '<tr><td colspan="5" class="p-empty">No platform admins.</td></tr>';
  const roleRows = roles.map(r => `<tr><td><b>${esc(r.name)}</b> <code>${esc(r.key)}</code><br><span class="p-tag">${esc(r.desc || "")}</span></td>
      <td class="p-tag">${Object.entries(r.sections || {}).map(([k, v]) => `${esc(k)}=${esc(v)}`).join(" · ")}</td></tr>`).join("");
  return `<div class="p-panel"><h2>🛡️ Platform Admins <span class="p-tag">${admins.length}</span></h2>
    <p class="p-tag">Accounts that can sign in to this console, scoped by role. The platform must always keep at least one.</p>
    <h3>Roles</h3>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Role</th><th>Grants (section: access)</th></tr></thead>
      <tbody>${roleRows || '<tr><td colspan="2" class="p-empty">No roles.</td></tr>'}</tbody></table></div>
    <h3 style="margin-top:18px">Administrators</h3>
    <div class="p-scroll-x"><table class="p-table"><thead>
      <tr><th>Name</th><th>Email</th><th>Role</th><th>Created</th><th>Actions</th></tr>
    </thead><tbody>${rows}</tbody></table></div>
    ${canWrite ? `<div class="p-form" style="max-width:520px;margin-top:14px">
      <h3>Add platform admin</h3>
      <label><span>Name</span><input type="text" id="paName" placeholder="Support Lead"></label>
      <label><span>Email</span><input type="email" id="paEmail" placeholder="support@luxora.shop"></label>
      <label><span>Password</span><input type="password" id="paPass" placeholder="6+ characters, letter + digit" minlength="6"></label>
      <label><span>Role</span><select id="paRole">${roles.filter(r => r.key !== "owner").map(r => `<option value="${esc(r.key)}">${esc(r.name)}</option>`).join("")}</select></label>
      <button class="p-btn primary" id="paSave">Create admin</button>
    </div>` : '<p class="p-tag">Your role is read-only here.</p>'}
  </div>`;
}
function wirePAdmins() {
  const save = $("#paSave");
  if (save) save.onclick = async () => {
    const name = $("#paName").value.trim();
    const email = $("#paEmail").value.trim();
    const password = $("#paPass").value;
    const role = $("#paRole") ? $("#paRole").value : "support";
    if (!name || !email || !password) return toast("Name, email and password are required");
    try {
      await api("/platform/admins", "POST", { name, email, password, role });
      toast("Platform admin created — they can sign in at /console.html");
      render();
    } catch (e) { toast("Error: " + e.message); }
  };
  /* inline role change — the back-end re-checks the role exists, so a stale
     option can never write an unknown key */
  document.querySelectorAll("[data-parole]").forEach(sel => sel.onchange = async () => {
    try { await api("/platform/admins/" + sel.dataset.parole, "PUT", { role: sel.value }); toast("Role updated — effective on their next sign-in"); }
    catch (e) { toast(e.message); render(); }
  });
  document.querySelectorAll("[data-paedit]").forEach(b => b.onclick = () => editPAdmin(b.dataset.paedit));
  document.querySelectorAll("[data-pamfa]").forEach(b => b.onclick = async () => { if (!confirm("Reset this admin's two-step sign-in? They are signed out and set it up again.")) return; try { await api("/platform/admins/" + b.dataset.pamfa + "/mfa-reset", "POST", {}); toast("Two-step sign-in reset"); } catch (e) { toast(e.message, "error"); } });
  document.querySelectorAll("[data-padel]").forEach(b => b.onclick = () => deletePAdmin(b.dataset.padel));
}
async function editPAdmin(id) {
  try {
    const res = await api("/platform/admins");
    const admins = res.admins || [];
    const roles = res.roles || [];
    const a = admins.find(x => x.id === Number(id));
    if (!a) return toast("Admin not found");
    const m = modal(`<div class="p-modal-head"><h3>Edit · ${esc(a.name)}</h3><button data-mclose>✕</button></div>
      <div class="p-form" style="max-width:520px">
        <label><span>Name</span><input type="text" id="edName" value="${esc(a.name)}"></label>
        <label><span>Email</span><input type="email" id="edEmail" value="${esc(a.email)}"></label>
        <label><span>Role</span><select id="edRole">${roles.map(r => `<option value="${esc(r.key)}" ${(a.role || "owner") === r.key ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></label>
        <label><span>New password <span class="p-tag">leave blank to keep</span></span><input type="password" id="edPass" placeholder="6+ characters" minlength="6"></label>
        <button class="p-btn primary" id="edSave">Save changes</button>
      </div>`);
    m.querySelector("#edSave").onclick = async () => {
      const name = m.querySelector("#edName").value.trim();
      const email = m.querySelector("#edEmail").value.trim();
      const password = m.querySelector("#edPass").value;
      const role = m.querySelector("#edRole").value;
      if (!name || !email) return toast("Name and email are required");
      try {
        await api(`/platform/admins/${id}`, "PUT", { name, email, role, password: password || undefined });
        m.innerHTML = ""; toast("Platform admin updated" + (password ? " — sessions signed out" : "")); render();
      } catch (e) { toast("Error: " + e.message); }
    };
  } catch (e) { toast("Error: " + e.message); }
}
async function deletePAdmin(id) {
  if (!confirm("Delete this platform admin? Their console sessions are revoked immediately.")) return;
  try {
    await api(`/platform/admins/${id}`, "DELETE", {});
    toast("Platform admin deleted");
    render();
  } catch (e) { toast("Error: " + e.message); }
}
/* ═══════════════════ USERS ═════════════════
   Every account across every store, read through the generic dataset reader — and
   creation. An account belongs to exactly one store, so the operator picks the store
   (the domain) and a role: a store admin's authority is a staff role from the store
   surface (rbac), a customer carries none. Writes go to the platform endpoint, which
   runs the same password policy the storefront signup enforces. */
async function vUsers() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("users");
  const staff = await gFan("/api/admin/roles").catch(() => ({}));
  const srow = (staff.results || []).find(r => r.ok && r.data);
  window.__userStaffRoles = srow ? (srow.data.roles || []) : [];
  window.__userStaffDefault = srow ? srow.data.defaultRole : null;
  return gBar("Users", "👤", "Every account the platform holds across every store — read through the generic dataset reader.", 1)
    + (canWrite ? `<div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
        <button class="p-btn sm primary" data-unew="1">＋ New user</button>
        <span class="p-tag">a user belongs to one store — a store admin's authority is the staff role you assign</span>
      </div>` : "")
    + await gTable("customer");
}
async function userFormModal() {
  const roles = (await api("/meta").catch(() => ({}))).customerRoles || [];
  const tenants = Object.values(G.tmap || {});
  const staffRoles = window.__userStaffRoles || [];
  const m = modal(`<div class="p-modal-head"><h3>New user</h3><button data-mclose>✕</button></div>
    <p class="p-tag">An account belongs to one store. A store admin's authority is the staff role you pick; a customer has none.</p>
    <div class="p-form" style="max-width:560px">
      <label><span>Store</span><select id="unTenant">${tenants.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label>
      <div class="row">
        <label><span>Name</span><input type="text" id="unName" placeholder="Alex Rao"></label>
        <label><span>Email</span><input type="email" id="unEmail" placeholder="alex@store.shop"></label>
      </div>
      <label><span>Password <span class="p-tag">blank to generate</span></span><input type="password" id="unPw" placeholder="6+ characters, letter + digit"></label>
      <label><span>Role</span><select id="unRole">${(roles).map(o => typeof o === "string" ? { key: o } : o).map(o => `<option value="${esc(o.key)}">${esc(o.name || o.label || o.key)}</option>`).join("")}</select></label>
      <label id="unStaffWrap"><span>Staff role</span><select id="unStaff">${/* the store surface lists owner first, but full store control is the wrong default
          for a new admin — the pre-selected role is the staffRoles row flagged default */ staffRoles.map(r => `<option value="${esc(r.key)}" ${r.key === window.__userStaffDefault ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></label>
      <div style="display:flex;gap:8px;margin-top:4px">
        <button class="p-btn primary" id="unSave">Create user</button>
        <button class="p-btn" data-mclose>Cancel</button>
      </div>
      <div id="unGen" class="p-tag" style="margin-top:8px"></div>
    </div>`);
  const roleSel = m.querySelector("#unRole");
  const sync = () => { m.querySelector("#unStaffWrap").style.display = roleSel.value === "admin" ? "" : "none"; };
  roleSel.onchange = sync; sync();
  m.querySelector("#unSave").onclick = async () => {
    const name = m.querySelector("#unName").value.trim();
    const email = m.querySelector("#unEmail").value.trim();
    if (!name || !email) return toast("Name and email are required");
    const payload = { tenant_id: m.querySelector("#unTenant").value, name, email,
      password: m.querySelector("#unPw").value || undefined, role: roleSel.value };
    if (roleSel.value === "admin") payload.staff_role = m.querySelector("#unStaff").value;
    try {
      const r = await api("/platform/users", "POST", payload);
      /* a generated password is shown once and the modal stays open so the operator can
         copy it — the table behind has already refreshed */
      if (r.generated) { m.querySelector("#unGen").textContent = "generated password: " + r.generated; toast("User created — copy the password, it is shown once"); }
      else { m.innerHTML = ""; toast("User created"); }
      render();
    } catch (e) { toast(e.message); }
  };
}
function wireUsers() {
  const b = document.querySelector("[data-unew]");
  if (b) b.onclick = () => userFormModal();
}
/* ═══════════════════ ROLES ═════════════════
   The platform's two live role sets — both DATA in meta_lists, never code. The
   platform console's own operators are scoped by platformRoles (lib/prbac.js);
   every store's staff are scoped by staffRoles (lib/rbac.js). The corpus's "Role"
   universe is a declaration artefact (uv_role); THIS leaf is where the roles
   actually in force are read AND defined — creating a role, describing it and
   scoping its rights per section, platform-wide or for every store's domain,
   without a deploy. */
const GRANT_OPTS = [["", "inherit"], ["off", "off"], ["read", "read"], ["write", "write"]];

/* ╔════════════════════════════════════════════════════════════════════╗
   ║  PLATFORM REGISTRIES — every vocabulary, auto-discovered             ║
   ╚════════════════════════════════════════════════════════════════════╝
   The list of lists is fetched from the API, never hardcoded, so a registry
   created by any engine (or a future seed) is authorable here the moment it
   exists. Adding a platform mode here is what makes "register a ride-hailing
   platform" a data change: the registration walk, every form select and every
   engine read the same rows on the next request.

   AUTO-RECOMMEND: an entry's fields are scaffolded from the live entries'
   own shape — the API infers the keys and their types from the data, so the
   authoring form never depends on a schema written in code.
   AUTO-UPGRADE: a row an operator has edited is marked operator-owned; a
   corpus upgrade only ADDS canonical entries the list lacks, never reverts an
   edit (lib/registry.js mergeDefaults).                                        */
async function vRegistries() {
  const { registries } = await api("/platform/registries");
  const rows = (registries || []).map(r => `<tr>
      <td><b>${esc(r.label)}</b> <code style="font-size:10px">${esc(r.name)}</code></td>
      <td class="num">${r.count}</td>
      <td>${r.edited ? '<span class="a-chip">operator-owned</span>' : '<span class="a-chip" style="opacity:.55">seeded floor</span>'}</td>
      <td><code style="font-size:10px">${esc(r.seeded_from || "—")}</code></td>
      <td style="white-space:nowrap"><button class="p-btn sm primary" data-regopen="${esc(r.name)}">Edit entries</button></td>
    </tr>`).join("") || '<tr><td colspan="5" class="p-empty">No registries discovered yet.</td></tr>';
  return `<div class="p-panel"><h2>📚 Platform Registries</h2>
    <p class="p-tag">Every vocabulary the platform reads — platform modes, industries, statuses, roles, provider kinds — is a <code>meta_lists</code> row discovered from the table itself. Add an entry and the registration walk, every form select and every engine obey it on the next request. Deleting an entry a platform still uses is refused with the platform(s) holding it.</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Registry</th><th class="num">Entries</th><th>Ownership</th><th>Seeded from</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}
/* the entry editor for one registry: items as rows, add/edit/delete. The add/edit form is
   scaffolded from the registry's recommended entry (its inferred shape), so a list whose
   shape changes in the data is reflected here without a code change. */
async function registryEditor(name) {
  const enc = encodeURIComponent(name);
  const [{ items }, rec] = await Promise.all([
    api("/platform/registries/" + enc),
    api("/platform/registries/" + enc + "/recommend", "POST", { label: "" }).catch(() => ({ item: {} }))
  ]);
  const shape = (rec && rec.item) || {};
  const keys = Object.keys(shape);
  const cell = v => Array.isArray(v) ? "[" + v.length + "]"
    : (v && typeof v === "object") ? "{…}"
    : String(v == null ? "" : v).slice(0, 60);
  const itemRows = (items || []).map((it, i) => {
    const obj = it && typeof it === "object" ? it : { key: String(it) };
    return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
      <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
      <td style="white-space:nowrap">
        <button class="p-btn sm" data-regedit="${i}">Edit</button>
        <button class="p-btn sm danger" data-regdel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button></td></tr>`;
  }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
  const m = modal(`<div class="p-modal-head"><h3>📚 ${esc(name)}</h3><button data-mclose>✕</button></div>
    <div class="p-scroll-x" style="max-height:46vh;overflow:auto;margin-bottom:12px"><table class="p-table"><thead><tr><th>Key</th><th>Fields</th><th></th></tr></thead>
      <tbody id="regRows">${itemRows}</tbody></table></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button class="p-btn primary sm" id="regAdd">＋ Add entry</button>
      <span class="p-tag">${(items || []).length} entries · form scaffolded from the live shape (${keys.length} fields)</span></div>`);
  const refreshRows = () => { /* re-render rows after a save/delete without reopening */
    api("/platform/registries/" + enc).then(({ items: its }) => {
      m.querySelector("#regRows").innerHTML = (its || []).map((it, i) => {
        const obj = it && typeof it === "object" ? it : { key: String(it) };
        return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
          <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
          <td style="white-space:nowrap">
            <button class="p-btn sm" data-regedit="${i}">Edit</button>
            <button class="p-btn sm danger" data-regdel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button></td></tr>`;
      }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
      wireRows();
    }).catch(err => console.error("[tolerated failure] js/platform.js", err));
  };
  const entryForm = prefill => {
    /* a nested overlay with its own container: modal() reuses the single #modal element,
       so this form must not touch it — the editor underneath stays open and restores on close */
    const f = document.createElement("div");
    f.className = "p-modal";
    f.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1100;display:flex;align-items:center;justify-content:center;padding:16px";
    f.innerHTML = `<div class="p-modal-box" style="max-width:560px;max-height:86vh;overflow:auto">
      <div class="p-modal-head"><h3>${prefill ? "Edit" : "Add"} · ${esc(name)}</h3><button data-rfclose>✕</button></div>
      <div class="p-form">
      ${keys.map(k => `<label><span>${esc(k)} ${k === "key" ? "*" : ""}</span>
        <input data-rf="${esc(k)}" value="${esc(String(prefill && prefill[k] != null ? (typeof prefill[k] === "object" ? JSON.stringify(prefill[k]) : prefill[k]) : (shape[k] != null ? shape[k] : "")))}"
        ${k === "key" && prefill ? "disabled" : ""} placeholder="${k === "key" ? "snake_case_key" : ""}"></label>`).join("")}
      ${keys.length ? "" : '<p class="p-tag">This registry has no items yet — a key and name are a good start.</p>'}
      <label><span>Reset all fields from a label (auto-recommend)</span>
        <span style="display:flex;gap:6px"><input id="rfLabel" placeholder="Hybrid Marketplace" style="flex:1">
        <button class="p-btn sm" id="rfRec" type="button">✨ Recommend</button></span></label>
      </div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="rfSave">${prefill ? "Save changes" : "Add entry"}</button></div></div>`;
    document.body.appendChild(f);
    const close = () => { try { document.body.removeChild(f); } catch (e) { console.error("[tolerated failure] js/platform.js", e); } };
    f.addEventListener("click", e => { if (e.target === f) close(); });
    f.querySelector("[data-rfclose]").onclick = close;
    f.querySelector("#rfRec").onclick = async () => {
      const label = f.querySelector("#rfLabel").value.trim();
      const { item } = await api("/platform/registries/" + enc + "/recommend", "POST", { label });
      if (item) for (const k of keys) {
        const el = f.querySelector(`[data-rf="${esc(k)}"]`);
        if (el && !el.disabled && item[k] != null) el.value = typeof item[k] === "object" ? JSON.stringify(item[k]) : item[k];
      }
    };
    f.querySelector("#rfSave").onclick = async () => {
      const item = {};
      for (const k of keys) {
        const el = f.querySelector(`[data-rf="${esc(k)}"]`);
        let v = el ? el.value : "";
        if (shape[k] === "number") v = v === "" ? 0 : Number(v);
        else if (shape[k] === "boolean") v = /^(1|true|yes|on)$/i.test(v);
        else if (shape[k] === "array" || shape[k] === "object") { try { v = JSON.parse(v); } catch (e) { console.error("[tolerated failure] js/platform.js", e); v = shape[k] === "array" ? [] : {}; } }
        item[k] = v;
      }
      if (!item.key) return toast("An entry needs a key");
      const r = await api("/platform/registries/" + enc, "POST", { item });
      if (r.error) return toast(r.error);
      close();
      toast("Entry saved · " + item.key);
      refreshRows();
    };
  };
  const wireRows = () => {
    m.querySelectorAll("[data-regdel]").forEach(b => b.onclick = async () => {
      const r = await api("/platform/registries/" + enc + "/" + encodeURIComponent(b.dataset.regdel), "DELETE", {});
      if (r.error) return toast(r.error);
      toast("Entry removed");
      refreshRows();
    });
    m.querySelectorAll("[data-regedit]").forEach(b => b.onclick = () => {
      const it = (items || [])[Number(b.dataset.regedit)];
      entryForm(it && typeof it === "object" ? it : { key: String(it) });
    });
  };
  wireRows();
  m.querySelector("#regAdd").onclick = () => entryForm(null);
}

/* ═══════════════════ META LISTS BROWSER — CRUD for 100+ meta_lists ═══════════════════
   Every vocabulary the platform reads — countries, currencies, tax_modes, providers,
   deployModes, industries, statuses, roles, providerKinds, and 90+ more — is a row
   in meta_lists. This browser discovers them from the table itself, so a list created
   by any engine (or a future seed) is authorable here the moment it exists. The add/edit
   form is scaffolded from the list's recommended entry (its inferred shape), so the
   authoring form never depends on a schema written in code.
   AUTO-RECOMMEND: an entry's fields are scaffolded from the live entries' own shape —
   the API infers the keys and their types from the data.
   AUTO-UPGRADE: a row an operator has edited is marked operator-owned; a corpus upgrade
   only ADDS canonical entries the list lacks, never reverts an edit. */
async function vMetaLists() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("meta-lists");
  const { lists } = await api("/platform/meta-lists").catch(() => ({ lists: [] }));
  const rows = (lists || []).map(l => `<tr>
      <td><b>${esc(l.name)}</b> <code style="font-size:10px">${esc(l.key)}</code></td>
      <td>${esc(l.description || "")}</td>
      <td class="num">${l.count}</td>
      <td>${l.edited ? '<span class="a-chip">operator-owned</span>' : '<span class="a-chip" style="opacity:.55">seeded floor</span>'}</td>
      <td><code style="font-size:10px">${esc(l.category || "—")}</code></td>
      <td style="white-space:nowrap"><button class="p-btn sm primary" data-mlopen="${esc(l.key)}">Edit entries</button></td>
    </tr>`).join("") || '<tr><td colspan="6" class="p-empty">No meta lists discovered yet.</td></tr>';
  return gBar("Meta Lists Browser", "📋", "Every vocabulary the platform reads is a <code>meta_lists</code> row discovered from the table itself. Add an entry and every form select, engine read and registration walk obeys it on the next request.", 1)
    + (canWrite ? `<div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
        <span class="p-tag">${lists?.length || 0} lists · form scaffolded from live shape</span>
      </div>` : "")
    + `<div class="p-panel"><h2>📋 Meta Lists</h2>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>List</th><th>Description</th><th class="num">Entries</th><th>Ownership</th><th>Category</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}

/* the entry editor for one meta list: items as rows, add/edit/delete. The add/edit form is
   scaffolded from the list's recommended entry (its inferred shape), so a list whose
   shape changes in the data is reflected here without a code change. */
async function metaListEditor(key) {
  const enc = encodeURIComponent(key);
  const [{ items, list }, rec] = await Promise.all([
    api("/platform/meta-lists/" + enc),
    api("/platform/meta-lists/" + enc + "/recommend", "POST", { label: "" }).catch(() => ({ item: {} }))
  ]);
  const shape = (rec && rec.item) || {};
  const keys = Object.keys(shape);
  const cell = v => Array.isArray(v) ? "[" + v.length + "]"
    : (v && typeof v === "object") ? "{…}"
    : String(v == null ? "" : v).slice(0, 60);
  const itemRows = (items || []).map((it, i) => {
    const obj = it && typeof it === "object" ? it : { key: String(it) };
    return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
      <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
      <td style="white-space:nowrap">
        <button class="p-btn sm" data-mledit="${i}">Edit</button>
        <button class="p-btn sm danger" data-mldel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button></td></tr>`;
  }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
  const m = modal(`<div class="p-modal-head"><h3>📋 ${esc((list && list.name) || key)}</h3><button data-mclose>✕</button></div>
    <div class="p-scroll-x" style="max-height:46vh;overflow:auto;margin-bottom:12px"><table class="p-table"><thead><tr><th>Key</th><th>Fields</th><th></th></tr></thead>
      <tbody id="mlRows">${itemRows}</tbody></table></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button class="p-btn primary sm" id="mlAdd">＋ Add entry</button>
      <span class="p-tag">${(items || []).length} entries · form scaffolded from the live shape (${keys.length} fields)</span></div>`);
  const refreshRows = () => {
    api("/platform/meta-lists/" + enc).then(({ items: its }) => {
      m.querySelector("#mlRows").innerHTML = (its || []).map((it, i) => {
        const obj = it && typeof it === "object" ? it : { key: String(it) };
        return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
          <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
          <td style="white-space:nowrap">
            <button class="p-btn sm" data-mledit="${i}">Edit</button>
            <button class="p-btn sm danger" data-mldel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button></td></tr>`;
      }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
      wireRows();
    }).catch(err => console.error("[tolerated failure] js/platform.js", err));
  };
  const entryForm = prefill => {
    const f = document.createElement("div");
    f.className = "p-modal";
    f.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1100;display:flex;align-items:center;justify-content:center;padding:16px";
    f.innerHTML = `<div class="p-modal-box" style="max-width:560px;max-height:86vh;overflow:auto">
      <div class="p-modal-head"><h3>${prefill ? "Edit" : "Add"} · ${esc((list && list.name) || key)}</h3><button data-rfclose>✕</button></div>
      <div class="p-form">
      ${keys.map(k => `<label><span>${esc(k)} ${k === "key" ? "*" : ""}</span>
        <input data-rf="${esc(k)}" value="${esc(String(prefill && prefill[k] != null ? (typeof prefill[k] === "object" ? JSON.stringify(prefill[k]) : prefill[k]) : (shape[k] != null ? shape[k] : "")))}"
        ${k === "key" && prefill ? "disabled" : ""} placeholder="${k === "key" ? "snake_case_key" : ""}"></label>`).join("")}
      ${keys.length ? "" : '<p class="p-tag">This list has no items yet — a key and name are a good start.</p>'}
      <label><span>Reset all fields from a label (auto-recommend)</span>
        <span style="display:flex;gap:6px"><input id="rfLabel" placeholder="United States" style="flex:1">
        <button class="p-btn sm" id="rfRec" type="button">✨ Recommend</button></span></label>
      </div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="rfSave">${prefill ? "Save changes" : "Add entry"}</button></div></div>`;
    document.body.appendChild(f);
    const close = () => { try { document.body.removeChild(f); } catch (e) { console.error("[tolerated failure] js/platform.js", e); } };
    f.addEventListener("click", e => { if (e.target === f) close(); });
    f.querySelector("[data-rfclose]").onclick = close;
    f.querySelector("#rfRec").onclick = async () => {
      const label = f.querySelector("#rfLabel").value.trim();
      const { item } = await api("/platform/meta-lists/" + enc + "/recommend", "POST", { label });
      if (item) for (const k of keys) {
        const el = f.querySelector(`[data-rf="${esc(k)}"]`);
        if (el && !el.disabled && item[k] != null) el.value = typeof item[k] === "object" ? JSON.stringify(item[k]) : item[k];
      }
    };
    f.querySelector("#rfSave").onclick = async () => {
      const item = {};
      for (const k of keys) {
        const el = f.querySelector(`[data-rf="${esc(k)}"]`);
        let v = el ? el.value : "";
        if (shape[k] === "number") v = v === "" ? 0 : Number(v);
        else if (shape[k] === "boolean") v = /^(1|true|yes|on)$/i.test(v);
        else if (shape[k] === "array" || shape[k] === "object") { try { v = JSON.parse(v); } catch (e) { console.error("[tolerated failure] js/platform.js", e); v = shape[k] === "array" ? [] : {}; } }
        item[k] = v;
      }
      if (!item.key) return toast("An entry needs a key");
      const r = await api("/platform/meta-lists/" + enc, "POST", { item });
      if (r.error) return toast(r.error);
      close();
      toast("Entry saved · " + item.key);
      refreshRows();
    };
  };
  const wireRows = () => {
    m.querySelectorAll("[data-mldel]").forEach(b => b.onclick = async () => {
      const r = await api("/platform/meta-lists/" + enc + "/" + encodeURIComponent(b.dataset.mldel), "DELETE", {});
      if (r.error) return toast(r.error);
      toast("Entry removed");
      refreshRows();
    });
    m.querySelectorAll("[data-mledit]").forEach(b => b.onclick = () => {
      const it = (items || [])[Number(b.dataset.mledit)];
      entryForm(it && typeof it === "object" ? it : { key: String(it) });
    });
  };
  wireRows();
  m.querySelector("#mlAdd").onclick = () => entryForm(null);
}

/* ═══════════════════ CAPABILITY ATOM BROWSER — 122+ atoms, params, sections, deps ═══════════════════
   Every capability atom the platform reads — buy_box, trade_assurance, qr_pay, instant_delivery…
   — is a row in platform_capabilities. This browser discovers them from the table itself, so an atom
   an operator defines in the console is browsable here the moment it exists. Params are typed and
   declared (number/bool/text/json); the platform switch is here; sections it lights are declared.
   PRESETS: named, reusable capability blends (rows, not code). An operator composes a platform
   by picking a preset or switching atoms individually. */
async function vCapabilities() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("capabilities");
  const { capabilities } = await api("/platform/capabilities").catch(() => ({ capabilities: [] }));
  const rows = (capabilities || []).map(c => `<tr>
      <td><b>${esc(c.key)}</b> <code style="font-size:10px">${esc(c.domain)}</code></td>
      <td>${esc(c.label)}</td>
      <td>${esc(c.description || "")}</td>
      <td class="num">${Object.keys(c.params || {}).length}</td>
      <td>${(c.sections || []).map(s => `<span class="p-tag">${esc(s)}</span>`).join(" ") || '<span class="p-tag" style="opacity:.55">—</span>'}</td>
      <td><span class="a-chip ${c.enabled ? "" : "danger"}" data-captoggle="${esc(c.key)}">${c.enabled ? "ON" : "OFF"}</span></td>
      <td>${c.seeded_from === "operator" ? '<span class="a-chip">operator-authored</span>' : `<span class="a-chip" style="opacity:.55">seeded ${esc(c.seeded_from || "cap_v1")}</span>`}</td>
      <td style="white-space:nowrap">
        <button class="p-btn sm" data-capcfg="${esc(c.key)}" data-capedit="${esc(c.key)}">Edit</button>
        ${c.seeded_from === "operator" ? `<button class="p-btn sm danger" data-capdel="${esc(c.key)}">✕</button>` : ""}
      </td>
    </tr>`).join("") || '<tr><td colspan="8" class="p-empty">No capabilities discovered yet.</td></tr>';
  return gBar("Capability Atom Browser", "⚛️", "Every individually switchable, individually tunable function of the platform is a <code>platform_capabilities</code> row discovered from the table itself. An atom an operator defines is browsable here the moment it exists. Params are typed; enable/disable is per-tenant; the platform switch and declared sections are here.", 1)
    + (canWrite ? `<div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
        <span class="p-tag">${capabilities?.length || 0} atoms · ${Object.values(capabilities || {}).filter(c => c.seeded_from === "operator").length} operator-authored</span>
        <button class="p-btn sm primary" id="capNew">＋ New atom</button>
      </div>` : "")
    + `<div class="p-panel"><p class="p-tag">The configurable platform — every capability is an atom, every platform a composition.</p><h2>⚛️ Capability Atoms</h2>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Description</th><th class="num">Params</th><th>Sections</th><th>Platform</th><th>Ownership</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}

/* the atom editor: params, platform switch, sections. A seeded atom can be disabled
   platform-wide and retitled; an operator-authored one can also be deleted when unused. */
async function capabilityEditor(key) {
  const enc = encodeURIComponent(key);
  const cap = await api("/platform/capabilities/" + enc).catch(() => null);
  if (!cap) return toast("Capability not found");
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("capabilities");
  const isOperator = cap.seeded_from === "operator";
  const paramRows = Object.entries(cap.params || {}).map(([pk, p]) => `<tr>
    <td><code>${esc(pk)}</code></td>
    <td>${esc(p.label)}</td>
    <td>${esc(p.type)}</td>
    <td>${esc(p.default != null ? String(p.default) : "")}</td>
    <td>${esc(p.unit || "")}</td>
  </tr>`).join("") || '<tr><td colspan="5" class="p-empty">No params declared.</td></tr>';
  const sectionTags = (cap.sections || []).map(s => `<span class="p-tag">${esc(s)}</span>`).join(" ") || '<span class="p-tag" style="opacity:.55">—</span>';
  const m = modal(`<div class="p-modal-head"><h3>⚛️ ${esc(cap.key)}</h3><button data-mclose>✕</button></div>
    <div class="p-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;padding:8px 0">
      ${canWrite ? `
      <label><span>Label</span><input id="capLabel" value="${esc(cap.label)}" placeholder="Buy-box competition"></label>
      <label><span>Domain</span><input id="capDomain" value="${esc(cap.domain)}" placeholder="marketplace"></label>
      <label><span>Icon</span><input id="capIcon" value="${esc(cap.icon || "▪")}" maxlength="4" placeholder="🏆"></label>
      <label><span>Platform switch</span><select id="capEnabled"><option value="1" ${cap.enabled ? "selected" : ""}>ON</option><option value="0" ${!cap.enabled ? "selected" : ""}>OFF</option></select></label>
      <label><span>Description</span><input id="capDesc" value="${esc(cap.description || "")}" placeholder="Multiple sellers compete for one product's featured offer..."></label>
      ` : `
      <label><span>Label</span><input id="capLabel" value="${esc(cap.label)}" disabled></label>
      <label><span>Domain</span><input id="capDomain" value="${esc(cap.domain)}" disabled></label>
      <label><span>Icon</span><input id="capIcon" value="${esc(cap.icon || "▪")}" disabled></label>
      <label><span>Platform switch</span><select id="capEnabled" disabled><option value="1" ${cap.enabled ? "selected" : ""}>ON</option><option value="0" ${!cap.enabled ? "selected" : ""}>OFF</option></select></label>
      <label><span>Description</span><input id="capDesc" value="${esc(cap.description || "")}" disabled></label>
      `}
      <label style="grid-column:1/-1"><span>Sections it lights <span class="p-tag">${(cap.sections || []).length}</span></span>
        <input id="capSections" value="${esc((cap.sections || []).join(", "))}" ${!canWrite ? "disabled" : ""} placeholder="Marketplace, Marketplace Ops"></label>
    </div>
    <h4>Params <span class="p-tag">${Object.keys(cap.params || {}).length}</span> <span style="font-weight:400;font-size:11px">(declared types: number/bool/text/json)</span></h4>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Default</th><th>Unit</th></tr></thead>
    <tbody id="capParamRows">${paramRows}</tbody></table></div>
    ${canWrite ? `<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <button class="p-btn sm primary" id="capSave">Save atom</button>
      ${isOperator ? `<button class="p-btn sm danger" id="capDelete">Delete atom</button>` : ""}
    </div>` : ""}`);

  if (canWrite) {
    m.querySelector("#capSave").onclick = async () => {
      const payload = {
        label: m.querySelector("#capLabel").value.trim(),
        domain: m.querySelector("#capDomain").value.trim() || "custom",
        icon: (m.querySelector("#capIcon").value || "▪").slice(0, 4),
        enabled: m.querySelector("#capEnabled").value === "1",
        description: m.querySelector("#capDesc").value.trim(),
        sections: m.querySelector("#capSections").value.split(",").map(s => s.trim()).filter(Boolean)
      };
      const res = await api("/platform/capabilities/" + enc, "POST", payload).catch(e => ({ error: String(e) }));
      if (res.error) return toast("Failed: " + res.error);
      toast("Capability saved");
      document.body.removeChild(m);
      await show("capabilities");
    };
    if (isOperator) {
      m.querySelector("#capDelete").onclick = async () => {
        if (!confirm("Delete this operator-authored capability? It must not be enabled on any store.")) return;
        const res = await api("/platform/capabilities/" + enc, "DELETE").catch(e => ({ error: String(e) }));
        if (res.error) return toast("Failed: " + res.error);
        toast("Capability deleted");
        document.body.removeChild(m);
        await show("capabilities");
      };
    }
  }
}

/* new atom modal */
function capabilityNewModal() {
  const m = modal(`<div class="p-modal-head"><h3>⚛️ New capability atom</h3><button data-mclose>✕</button></div>
    <div class="p-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;padding:8px 0">
      <label><span>Key <span class="a-chip">required</span></span><input id="ncapKey" placeholder="snake_case_key" maxlength="80"></label>
      <label><span>Label <span class="a-chip">required</span></span><input id="ncapLabel" placeholder="Buy-box competition"></label>
      <label><span>Domain</span><input id="ncapDomain" value="custom" placeholder="marketplace"></label>
      <label><span>Icon</span><input id="ncapIcon" value="▪" maxlength="4" placeholder="🏆"></label>
      <label><span>Description</span><input id="ncapDesc" placeholder="What this capability does..."></label>
      <label style="grid-column:1/-1"><span>Sections it lights</span><input id="ncapSections" placeholder="Marketplace, Marketplace Ops"></label>
      <label style="grid-column:1/-1"><span>Params (JSON: key → {type, default, label, unit?})</span>
        <textarea id="ncapParams" rows="6" style="font-family:monospace;font-size:12px" placeholder='{"price_weight":{"type":"number","default":0.6,"label":"Price weight","unit":"0-1"}}'></textarea></label>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="ncapCreate">Create atom</button></div>`);
  m.querySelector("#ncapCreate").onclick = async () => {
    const key = m.querySelector("#ncapKey").value.trim();
    const label = m.querySelector("#ncapLabel").value.trim();
    if (!key || !label) return toast("Key and label required");
    let params = {};
    try {
      const raw = m.querySelector("#ncapParams").value.trim();
      if (raw) params = JSON.parse(raw);
    } catch (e) {
      return toast("Params must be valid JSON");
    }
    const payload = {
      key, label,
      domain: m.querySelector("#ncapDomain").value.trim() || "custom",
      icon: (m.querySelector("#ncapIcon").value || "▪").slice(0, 4),
      description: m.querySelector("#ncapDesc").value.trim(),
      sections: m.querySelector("#ncapSections").value.split(",").map(s => s.trim()).filter(Boolean),
      params
    };
    const res = await api("/platform/capabilities", "POST", payload).catch(e => ({ error: String(e) }));
    if (res.error) return toast("Failed: " + res.error);
    toast("Capability created");
    document.body.removeChild(m);
    await show("capabilities");
  };
}

/* presets browser */
async function vPresets() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("capabilities");
  const { presets } = await api("/platform/presets").catch(() => ({ presets: [] }));
  const rows = (presets || []).map(p => `<tr>
    <td><b>${esc(p.key)}</b></td>
    <td>${esc(p.label)}</td>
    <td>${esc(p.description || "")}</td>
    <td class="num">${Object.keys(p.capabilities || {}).length}</td>
    <td>${(p.universes || []).map(u => `<span class="p-tag">${esc(u)}</span>`).join(" ") || '<span class="p-tag" style="opacity:.55">—</span>'}</td>
    <td style="white-space:nowrap">
      <button class="p-btn sm" data-psedit="${esc(p.key)}">Edit</button>
      <button class="p-btn sm danger" data-psdel="${esc(p.key)}">✕</button>
    </td>
  </tr>`).join("") || '<tr><td colspan="6" class="p-empty">No presets yet.</td></tr>';
  return gBar("Capability Presets", "🧬", "A preset is a named, reusable capability blend — a row, not code. An operator composes a platform by picking a preset or switching atoms individually. Presets seed the universes a new store opens with.", 1)
    + (canWrite ? `<div class="p-panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 14px">
        <span class="p-tag">${presets?.length || 0} presets</span>
        <button class="p-btn sm primary" id="psNew">＋ New preset</button>
      </div>` : "")
    + `<div class="p-panel"><h2>🧬 Capability Presets</h2>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Description</th><th class="num">Atoms</th><th>Universes</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}

function presetEditor(key) {
  const enc = encodeURIComponent(key);
  api("/platform/presets").then(({ presets }) => {
    const p = (presets || []).find(x => x.key === key) || { key, label: key, description: "", capabilities: {}, universes: [] };
    const allCaps = window.__allCapabilities || [];
    const capKeys = Object.keys(p.capabilities || {});
    const rows = allCaps.map(c => {
      const enabled = capKeys.includes(c.key);
      const params = (p.capabilities || {})[c.key] || {};
      const paramStr = Object.entries(params).map(([pk, pv]) => `${pk}:${JSON.stringify(pv)}`).join(", ");
      return `<label class="p-cap-preset"><span>${esc(c.key)} <span class="p-tag">${esc(c.domain)}</span></span>
        <input type="checkbox" ${enabled ? "checked" : ""} data-cap="${esc(c.key)}">
        <input type="text" value="${esc(paramStr)}" placeholder="param:value,..." style="flex:1;margin-left:8px;font-size:11px" data-cap-params="${esc(c.key)}">
      </label>`;
    }).join("");
    const m = modal(`<div class="p-modal-head"><h3>🧬 ${esc(p.key)}</h3><button data-mclose>✕</button></div>
      <div class="p-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;padding:8px 0">
        <label><span>Key</span><input id="psKey" value="${esc(p.key)}" disabled></label>
        <label><span>Label</span><input id="psLabel" value="${esc(p.label)}"></label>
        <label><span>Description</span><input id="psDesc" value="${esc(p.description || "")}"></label>
        <label><span>Universes (comma-separated)</span><input id="psUniverses" value="${esc((p.universes || []).join(", "))}"></label>
      </div>
      <h4>Capabilities <span class="p-tag">${allCaps.length}</span></h4>
      <div style="max-height:320px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:6px;padding:4px">
        ${rows}
      </div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="psSave">Save preset</button></div>`);
    m.querySelector("#psSave").onclick = async () => {
      const capabilities = {};
      m.querySelectorAll("[data-cap]").forEach(cb => {
        if (cb.checked) {
          const k = cb.dataset.cap;
          const paramStr = m.querySelector(`[data-cap-params="${k}"]`).value.trim();
          let params = {};
          if (paramStr) {
            try {
              const pairs = paramStr.split(",").map(s => s.trim()).filter(Boolean);
              for (const pair of pairs) {
                const [pk, pv] = pair.split(":");
                if (pk && pv) params[pk.trim()] = JSON.parse(pv.trim());
              }
            } catch (e) {
              // ignore invalid params
            }
          }
          capabilities[k] = { enabled: true, params };
        }
      });
      const payload = {
        key: p.key,
        label: m.querySelector("#psLabel").value.trim(),
        description: m.querySelector("#psDesc").value.trim(),
        capabilities,
        universes: m.querySelector("#psUniverses").value.split(",").map(s => s.trim()).filter(Boolean)
      };
      const res = await api("/platform/presets", "POST", payload).catch(e => ({ error: String(e) }));
      if (res.error) return toast("Failed: " + res.error);
      toast("Preset saved");
      document.body.removeChild(m);
      await show("presets");
    };
  }).catch(e => console.error("[tolerated failure] js/platform.js", e));
}

function presetNewModal() {
  const m = modal(`<div class="p-modal-head"><h3>🧬 New preset</h3><button data-mclose>✕</button></div>
    <div class="p-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;padding:8px 0">
      <label><span>Key <span class="a-chip">required</span></span><input id="npsKey" placeholder="snake_case_key" maxlength="80"></label>
      <label><span>Label <span class="a-chip">required</span></span><input id="npsLabel" placeholder="Quick-commerce platform"></label>
      <label><span>Description</span><input id="npsDesc" placeholder="A preset for quick-commerce stores..."></label>
      <label><span>Universes (comma-separated)</span><input id="npsUniverses" placeholder="mobility, operations"></label>
    </div>
    <h4>Capabilities</h4>
    <div id="npsCaps" style="max-height:320px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:6px;padding:4px">
      <span class="p-tag">Loading…</span>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="npsCreate">Create preset</button></div>`);
  api("/platform/capabilities").then(({ capabilities }) => {
    const allCaps = capabilities || [];
    m.querySelector("#npsCaps").innerHTML = allCaps.map(c => `<label class="p-cap-preset"><span>${esc(c.key)} <span class="p-tag">${esc(c.domain)}</span></span>
      <input type="checkbox" data-cap="${esc(c.key)}">
      <input type="text" placeholder="param:value,..." style="flex:1;margin-left:8px;font-size:11px" data-cap-params="${esc(c.key)}">
    </label>`).join("");
  }).catch(e => console.error("[tolerated failure] js/platform.js", e));
  m.querySelector("#npsCreate").onclick = async () => {
    const key = m.querySelector("#npsKey").value.trim();
    const label = m.querySelector("#npsLabel").value.trim();
    if (!key || !label) return toast("Key and label required");
    const capabilities = {};
    m.querySelectorAll("[data-cap]").forEach(cb => {
      if (cb.checked) {
        const k = cb.dataset.cap;
        const paramStr = m.querySelector(`[data-cap-params="${k}"]`).value.trim();
        let params = {};
        if (paramStr) {
          try {
            const pairs = paramStr.split(",").map(s => s.trim()).filter(Boolean);
            for (const pair of pairs) {
              const [pk, pv] = pair.split(":");
              if (pk && pv) params[pk.trim()] = JSON.parse(pv.trim());
            }
          } catch (e) {}
        }
        capabilities[k] = { enabled: true, params };
      }
    });
    const payload = {
      key, label,
      description: m.querySelector("#npsDesc").value.trim(),
      capabilities,
      universes: m.querySelector("#npsUniverses").value.split(",").map(s => s.trim()).filter(Boolean)
    };
    const res = await api("/platform/presets", "POST", payload).catch(e => ({ error: String(e) }));
    if (res.error) return toast("Failed: " + res.error);
    toast("Preset created");
    document.body.removeChild(m);
    await show("presets");
  };
}

/* ═══════════════════ GOIP FABRIC EDITORS — 30+ registries across 9 fabrics ═══════════════════
   Every GOIP vocabulary is a meta_lists row. This surface groups them by fabric
   (Constitution, Context, Capability, Benefit, Distribution, Attribution,
   Funding/Settlement, Intelligence, Governance, Graph, Experience/Access,
   Commercialization) and provides CRUD per registry. */
async function vGoipFabrics() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("goip");
  const { fabrics } = await api("/platform/goip/fabrics").catch(() => ({ fabrics: {} }));
  const fabricKeys = Object.keys(fabrics);
  const cards = fabricKeys.map(fk => {
    const f = fabrics[fk];
    const regCount = f.registries.reduce((sum, r) => sum + r.count, 0);
    return `<div class="p-card" style="cursor:pointer" data-gfabric="${esc(fk)}">
      <div style="font-size:1.2em">${esc(f.label)}</div>
      <div class="p-tag">${f.registries.length} registries · ${regCount} total entries</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">${f.registries.map(r => `<span class="a-chip" style="font-size:10px">${esc(r.name)}: ${r.count}</span>`).join("")}</div>
    </div>`;
  }).join("");
  return gBar("GOIP Fabric Editors", "🏗️", "The GOIP Ω∞ constitutional fabrics — each fabric groups related registries from meta_lists. Click a fabric to browse and edit its registries.", 2)
    + `<div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${cards || '<div class="p-empty">No fabrics discovered.</div>'}</div>`;
}

/* Browse one GOIP registry (a meta_lists table) with full CRUD */
async function vGoipRegistry() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("goip");
  const name = new URLSearchParams(window.location.search).get("name");
  if (!name) return `<div class="p-empty">No registry name provided.</div>`;
  const enc = encodeURIComponent(name);
  const [{ items, list }, rec] = await Promise.all([
    api("/platform/goip/registries/" + enc).catch(() => ({ items: [], list: null })),
    api("/platform/goip/registries/" + enc + "/recommend", "POST", { label: "" }).catch(() => ({ item: {} }))
  ]);
  const shape = (rec && rec.item) || {};
  const keys = Object.keys(shape);
  const cell = v => Array.isArray(v) ? "[" + v.length + "]"
    : (v && typeof v === "object") ? "{…}"
    : String(v == null ? "" : v).slice(0, 60);
  const itemRows = (items || []).map((it, i) => {
    const obj = it && typeof it === "object" ? it : { key: String(it) };
    return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
      <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
      <td style="white-space:nowrap">
        ${canWrite ? `<button class="p-btn sm" data-gregedit="${i}">Edit</button>
        <button class="p-btn sm danger" data-gregdel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button>` : ""}
      </td></tr>`;
  }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
  const html = gBar(`${esc((list && list.name) || name)}`, "📋", `Registry <code>${esc(name)}</code> — ${items?.length || 0} entries · form scaffolded from live shape (${keys.length} fields)`, 2)
    + `<div class="p-panel"><div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Fields</th><th></th></tr></thead>
      <tbody id="goipRows">${itemRows}</tbody></table></div>
      ${canWrite ? `<div style="display:flex;gap:8px;align-items:center;margin-top:10px">
        <button class="p-btn primary sm" id="goipAdd">＋ Add entry</button>
        <span class="p-tag">${(items || []).length} entries · form scaffolded from the live shape (${keys.length} fields)</span></div>` : ""}
    </div>`;
  setTimeout(() => {
    if (!canWrite) return;
    const refreshRows = () => {
      api("/platform/goip/registries/" + enc).then(({ items: its }) => {
        document.querySelector("#goipRows").innerHTML = (its || []).map((it, i) => {
          const obj = it && typeof it === "object" ? it : { key: String(it) };
          return `<tr><td><b>${esc(String(obj.key != null ? obj.key : ""))}</b></td>
            <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(obj[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
            <td style="white-space:nowrap">
              <button class="p-btn sm" data-gregedit="${i}">Edit</button>
              <button class="p-btn sm danger" data-gregdel="${esc(String(obj.key != null ? obj.key : ""))}">✕</button></td></tr>`;
        }).join("") || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
        wireRows();
      }).catch(err => console.error("[tolerated failure] js/platform.js", err));
    };
    const entryForm = prefill => {
      const f = document.createElement("div");
      f.className = "p-modal";
      f.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1100;display:flex;align-items:center;justify-content:center;padding:16px";
      f.innerHTML = `<div class="p-modal-box" style="max-width:560px;max-height:86vh;overflow:auto">
        <div class="p-modal-head"><h3>${prefill ? "Edit" : "Add"} · ${esc((list && list.name) || name)}</h3><button data-rfclose>✕</button></div>
        <div class="p-form">
        ${keys.map(k => `<label><span>${esc(k)} ${k === "key" ? "*" : ""}</span>
          <input data-rf="${esc(k)}" value="${esc(String(prefill && prefill[k] != null ? (typeof prefill[k] === "object" ? JSON.stringify(prefill[k]) : prefill[k]) : (shape[k] != null ? shape[k] : "")))}"
          ${k === "key" && prefill ? "disabled" : ""} placeholder="${k === "key" ? "snake_case_key" : ""}"></label>`).join("")}
        ${keys.length ? "" : '<p class="p-tag">This registry has no items yet — a key and name are a good start.</p>'}
        <label><span>Reset all fields from a label (auto-recommend)</span>
          <span style="display:flex;gap:6px"><input id="rfLabel" placeholder="Hybrid Marketplace" style="flex:1">
          <button class="p-btn sm" id="rfRec" type="button">✨ Recommend</button></span></label>
        </div>
        <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="rfSave">${prefill ? "Save changes" : "Add entry"}</button></div></div>`;
      document.body.appendChild(f);
      const close = () => { try { document.body.removeChild(f); } catch (e) { console.error("[tolerated failure] js/platform.js", e); } };
      f.addEventListener("click", e => { if (e.target === f) close(); });
      f.querySelector("[data-rfclose]").onclick = close;
      f.querySelector("#rfRec").onclick = async () => {
        const label = f.querySelector("#rfLabel").value.trim();
        const { item } = await api("/platform/goip/registries/" + enc + "/recommend", "POST", { label });
        if (item) for (const k of keys) {
          const el = f.querySelector(`[data-rf="${esc(k)}"]`);
          if (el && !el.disabled && item[k] != null) el.value = typeof item[k] === "object" ? JSON.stringify(item[k]) : item[k];
        }
      };
      f.querySelector("#rfSave").onclick = async () => {
        const item = {};
        for (const k of keys) {
          const el = f.querySelector(`[data-rf="${esc(k)}"]`);
          let v = el ? el.value : "";
          if (shape[k] === "number") v = v === "" ? 0 : Number(v);
          else if (shape[k] === "boolean") v = /^(1|true|yes|on)$/i.test(v);
          else if (shape[k] === "array" || shape[k] === "object") { try { v = JSON.parse(v); } catch (e) { console.error("[tolerated failure] js/platform.js", e); v = shape[k] === "array" ? [] : {}; } }
          item[k] = v;
        }
        if (!item.key) return toast("An entry needs a key");
        const r = await api("/platform/goip/registries/" + enc, "POST", { item });
        if (r.error) return toast(r.error);
        close();
        toast("Entry saved · " + item.key);
        refreshRows();
      };
    };
    const wireRows = () => {
      document.querySelectorAll("[data-gregdel]").forEach(b => b.onclick = async () => {
        const r = await api("/platform/goip/registries/" + enc + "/" + encodeURIComponent(b.dataset.gregdel), "DELETE", {});
        if (r.error) return toast(r.error);
        toast("Entry removed");
        refreshRows();
      });
      document.querySelectorAll("[data-gregedit]").forEach(b => b.onclick = () => {
        const it = (items || [])[Number(b.dataset.gregedit)];
        entryForm(it && typeof it === "object" ? it : { key: String(it) });
      });
    };
    wireRows();
    document.querySelector("#goipAdd").onclick = () => entryForm(null);
  }, 0);
  return html;
}

/* ═══════════════════ KERNEL KIND / HIERARCHY / IDENTIFIER VIEWERS ═══════════════════
   Kinds: browse all declared kinds, their attributes, schemes, parents
   Hierarchies: tree visualizer with drag-drop reorganization
   Identifiers: 20+ schemes with check rules (GS1, Luhn, ISBN, VIN, IMEI, etc.) */
async function vKernelKinds() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const { kinds } = await api("/platform/kernel/kinds").catch(() => ({ kinds: [] }));
  const cards = kinds.map(k => {
    const attrCount = (k.attributes || []).length;
    const schemeCount = (k.schemes || []).length;
    return `<div class="p-card" style="cursor:pointer" data-kind="${esc(k.kind)}">
      <div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🏷️</span><b>${esc(k.kind)}</b></div>
      <div class="p-tag">${esc(k.label || "")}</div>
      <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
        <span class="a-chip" style="font-size:10px">${attrCount} attributes</span>
        <span class="a-chip" style="font-size:10px">${schemeCount} schemes</span>
        ${(k.extends ? `<span class="a-chip" style="font-size:10px">extends ${esc(k.extends)}</span>` : "")}
        ${(k.root ? `<span class="a-chip ok" style="font-size:10px">root</span>` : "")}
        ${(k.shape ? `<span class="a-chip" style="font-size:10px">shape</span>` : "")}
      </div>
      ${k.schemes && k.schemes.length ? `<div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap">${k.schemes.map(s => `<span class="a-chip" style="font-size:9px">${esc(s)}</span>`).join("")}</div>` : ""}
    </div>`;
  }).join("");
  return gBar("Kernel Kinds", "🏷️", "All declared kernel kinds — their attributes, identifier schemes, and inheritance. Click a kind to see full details.", 2)
    + `<div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">${cards || '<div class="p-empty">No kinds declared.</div>'}</div>`;
}

async function vKernelKind() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const kind = new URLSearchParams(window.location.search).get("kind");
  if (!kind) return `<div class="p-empty">No kind specified.</div>`;
  const dec = decodeURIComponent(kind);
  const k = await api("/platform/kernel/kinds/" + encodeURIComponent(dec)).catch(() => null);
  if (!k) return `<div class="p-empty">Kind not found: ${esc(dec)}</div>`;
  const attrs = (k.attributes || []).map(a => `<tr><td><code>${esc(a.key)}</code></td><td>${esc(a.type)}</td><td>${esc(a.label || "")}</td><td>${a.required ? "✓" : ""}</td><td>${a.sensitive ? "🔒" : ""}</td><td>${JSON.stringify(a.constraints || {})}</td></tr>`).join("");
  const schemes = (k.schemes || []).map(s => `<span class="a-chip">${esc(s)}</span>`).join(" ");
  const parents = (k.parents || []).map(p => `<span class="a-chip">${esc(p)}</span>`).join(" ");
  const lineage = (k.lineage || []).map(l => `<span class="a-chip">${esc(l)}</span>`).join(" → ");
  return gBar(`Kind: ${esc(dec)}`, "🏷️", `Attributes: ${k.attributes?.length || 0} · Schemes: ${k.schemes?.length || 0} · Extends: ${esc(k.extends || "—")}`, 2)
    + `<div class="p-panel">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:16px">
        <div><b>Label:</b> ${esc(k.label || "")}</div>
        <div><b>Extends:</b> ${esc(k.extends || "—")}</div>
        <div><b>Root:</b> ${k.root ? "Yes" : "No"}</div>
        <div><b>Shape:</b> ${k.shape ? "Yes" : "No"}</div>
        <div><b>Schemes:</b> ${schemes || "—"}</div>
        <div><b>Parents:</b> ${parents || "—"}</div>
      </div>
      <div><b>Lineage:</b> ${lineage || "—"}</div>
      <div style="margin-top:12px"><b>Attributes (${k.attributes?.length || 0})</b></div>
      <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Type</th><th>Label</th><th>Required</th><th>Sensitive</th><th>Constraints</th></tr></thead>
      <tbody>${attrs || '<tr><td colspan="6" class="p-empty">No attributes</td></tr>'}</tbody></table></div>
      ${canWrite ? `<div style="margin-top:16px"><button class="p-btn primary sm" id="kindEdit">Edit kind</button></div>` : ""}
    </div>`;
}

async function vKernelHierarchies() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const { hierarchies } = await api("/platform/kernel/hierarchies").catch(() => ({ hierarchies: [] }));
  const cards = hierarchies.map(h => {
    return `<div class="p-card" style="cursor:pointer" data-hierarchy="${esc(h.hierarchy)}">
      <div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🌳</span><b>${esc(h.hierarchy)}</b></div>
      <div class="p-tag">${esc(h.label || "")}</div>
      <div class="a-chip" style="font-size:10px;margin-top:4px">Owner: ${esc(h.owner || "—")}</div>
    </div>`;
  }).join("");
  return gBar("Kernel Hierarchies", "🌳", "All declared hierarchies — tree structures for taxonomy, relationships, and classifications. Click to explore and reorganize.", 2)
    + `<div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${cards || '<div class="p-empty">No hierarchies declared.</div>'}</div>`;
}

async function vKernelHierarchy() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const hierarchy = new URLSearchParams(window.location.search).get("hierarchy");
  if (!hierarchy) return `<div class="p-empty">No hierarchy specified.</div>`;
  const dec = decodeURIComponent(hierarchy);
  const h = await api("/platform/kernel/hierarchies/" + encodeURIComponent(dec)).catch(() => null);
  if (!h) return `<div class="p-empty">Hierarchy not found: ${esc(dec)}</div>`;
  function renderTree(nodes, depth = 0) {
    if (!nodes || !nodes.length) return "";
    const indent = depth * 20;
    return nodes.map(n => `<div style="padding-left:${indent}px;margin:4px 0">
      <div style="display:flex;align-items:center;gap:8px;cursor:pointer" data-uid="${esc(n.uid)}">
        <span>${n.children && n.children.length ? "▼" : "▶"}</span>
        <span style="font-size:1.1em">${n.kind === "master.class" ? "📦" : n.kind === "master.item" ? "📦" : "🏷️"}</span>
        <b>${esc(n.label || n.key || n.uid)}</b>
        <span class="a-chip" style="font-size:10px">${esc(n.kind)}</span>
        ${n.key ? `<span class="a-chip" style="font-size:10px">${esc(n.key)}</span>` : ""}
        ${canWrite ? `<button class="p-btn sm" data-place="${esc(n.uid)}" data-under="">Place under…</button>` : ""}
      </div>
      ${n.children ? renderTree(n.children, depth + 1) : ""}
    </div>`).join("");
  }
  const treeHtml = renderTree(h.tree || []);
  return gBar(`Hierarchy: ${esc(dec)}`, "🌳", `Owner: ${esc(h.owner || "")} · Label: ${esc(h.label || "")}`, 2)
    + `<div class="p-panel">
      <div id="hierTree" style="max-height:60vh;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:8px">${treeHtml || '<div class="p-empty">No nodes in this hierarchy.</div>'}</div>
      ${canWrite ? `<div style="margin-top:12px;display:flex;gap:8px">
        <button class="p-btn primary sm" id="hierAddRoot">＋ Add root node</button>
        <button class="p-btn sm" id="hierRefresh">↻ Refresh</button></div>` : ""}
    </div>`;
}

async function vKernelIdentifiers() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const { schemes, checkRules } = await api("/platform/kernel/identifiers").catch(() => ({ schemes: [], checkRules: [] }));
  const cards = schemes.map(s => {
    const check = s.check ? `<span class="a-chip ok" style="font-size:10px">check: ${esc(s.check)}</span>` : "";
    return `<div class="p-card" style="cursor:pointer" data-scheme="${esc(s.key)}">
      <div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🔢</span><b>${esc(s.key)}</b></div>
      <div class="p-tag">${esc(s.title || "")}</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">
        ${s.pattern ? `<span class="a-chip" style="font-size:10px">pattern: ${esc(s.pattern)}</span>` : ""}
        ${check}
        ${s.authority ? `<span class="a-chip" style="font-size:10px">authority: ${esc(s.authority)}</span>` : ""}
      </div>
    </div>`;
  }).join("");
  return gBar("Identifier Schemes", "🔢", "All declared identifier schemes with their check rules (GS1, Luhn, ISBN, VIN, IMEI, etc.). Click to test values or edit scheme declarations.", 2)
    + `<div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">${cards || '<div class="p-empty">No identifier schemes.</div>'}</div>
    <details style="margin-top:16px"><summary>Built-in check rules</summary>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${(checkRules || []).map(r => `<span class="a-chip">${esc(r)}</span>`).join("")}</div></details>`;
}

async function vKernelIdentifier() {
  await gMeta();
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("kernel");
  const scheme = new URLSearchParams(window.location.search).get("scheme");
  if (!scheme) return `<div class="p-empty">No scheme specified.</div>`;
  const dec = decodeURIComponent(scheme);
  const s = await api("/platform/kernel/identifiers/" + encodeURIComponent(dec)).catch(() => null);
  if (!s) return `<div class="p-empty">Scheme not found: ${esc(dec)}</div>`;
  return gBar(`Identifier Scheme: ${esc(dec)}`, "🔢", `Title: ${esc(s.title || "")} · Check: ${esc(s.check || "—")}`, 2)
    + `<div class="p-panel">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:16px">
        <div><b>Key:</b> ${esc(s.scheme || dec)}</div>
        <div><b>Title:</b> ${esc(s.title || "")}</div>
        <div><b>Pattern:</b> <code>${esc(s.pattern || "")}</code></div>
        <div><b>Check Rule:</b> ${esc(s.check || "—")}</div>
        <div><b>Authority:</b> ${esc(s.authority || "")}</div>
        <div><b>Places:</b> ${(s.places || []).join(", ") || "—"}</div>
      </div>
      <div style="margin-bottom:16px"><b>Test a value</b></div>
      <div style="display:flex;gap:8px;align-items:center">
        <input id="identTest" placeholder="Enter value to validate" style="flex:1;padding:8px;border:1px solid var(--border);border-radius:6px">
        <button class="p-btn primary sm" id="identTestBtn">Validate</button>
        <span id="identResult" class="p-tag"></span>
      </div>
      ${canWrite ? `<div style="margin-top:24px"><b>Edit scheme declaration</b></div>
      <div class="p-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">
        <label><span>Title</span><input id="identTitle" value="${esc(s.title || "")}"></label>
        <label><span>Pattern (regex)</span><input id="identPattern" value="${esc(s.pattern || "")}" placeholder="e.g. ^[0-9]{13}$"></label>
        <label><span>Check rule</span><select id="identCheck"><option value="">—</option><option value="gs1" ${s.check==="gs1"?"selected":""}>GS1</option><option value="luhn" ${s.check==="luhn"?"selected":""}>Luhn</option><option value="isbn" ${s.check==="isbn"?"selected":""}>ISBN</option><option value="issn" ${s.check==="issn"?"selected":""}>ISSN</option><option value="cas" ${s.check==="cas"?"selected":""}>CAS</option></select></label>
        <label><span>Authority</span><input id="identAuthority" value="${esc(s.authority || "")}"></label>
        <label><span>Places (comma-separated)</span><input id="identPlaces" value="${(s.places || []).join(", ")}"></label>
      </div>
      <div style="margin-top:12px"><button class="p-btn primary sm" id="identSave">Save scheme</button></div>` : ""}
    </div>`;
}

/* ═══════════════════ UCOS REGISTRY BROWSER ═══════════════════
   Read-only browse of the constitutional registry: Domains, Primitives, Terms, Alignment Map.
   ====================================================================== */
async function vUcosDomains() {
  await gMeta();
  const d = await api("/platform/ucos/domains").catch(() => null);
  if (!d) return `<div class="p-empty">Failed to load domains registry.</div>`;
  const cats = (d.categories || []).map(c => `<tr><td><code>${esc(c.categoryId)}</code></td><td><b>${esc(c.name)}</b></td><td>${esc(c.covers)}</td></tr>`).join("");
  const laws = (d.laws || []).map(l => `<tr><td><code>${esc(l.lawId)}</code></td><td><b>${esc(l.name)}</b></td><td>${esc(l.statement || "")}</td><td><span class="badge ${l.status === "enforced" ? "active" : l.status === "partial" ? "warning" : "failed"}">${esc(l.status)}</span></td></tr>`).join("");
  const kernels = (d.kernel || []).map(k => `<tr><td><code>${esc(k.partId)}</code></td><td><b>${esc(k.name)}</b></td><td>${esc(k.owner)}</td><td>${esc(k.statement || "")}</td><td><span class="badge ${k.status === "built" ? "active" : "warning"}">${esc(k.status)}</span></td></tr>`).join("");
  return gBar("UCOS Domains", "🏛️", `Categories: ${d.categories?.length || 0} · Laws: ${d.laws?.length || 0} · Kernel parts: ${d.kernel?.length || 0}`, 2)
    + `<div class="p-panel"><h3>Categories</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>ID</th><th>Name</th><th>Covers</th></tr></thead><tbody>${cats || '<tr><td colspan="3" class="p-empty">None</td></tr>'}</tbody></table></div></div>
    <div class="p-panel" style="margin-top:12px"><h3>Constitutional Laws</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>ID</th><th>Name</th><th>Statement</th><th>Status</th></tr></thead><tbody>${laws || '<tr><td colspan="4" class="p-empty">None</td></tr>'}</tbody></table></div></div>
    <div class="p-panel" style="margin-top:12px"><h3>Kernel Parts</h3><div class="p-scroll-x"><table class="p-table"><thead><tr><th>ID</th><th>Name</th><th>Owner</th><th>Statement</th><th>Status</th></tr></thead><tbody>${kernels || '<tr><td colspan="5" class="p-empty">None</td></tr>'}</tbody></table></div></div>`;
}

async function vUcosPrimitives() {
  await gMeta();
  const p = await api("/platform/ucos/primitives").catch(() => null);
  if (!p) return `<div class="p-empty">Failed to load primitives registry.</div>`;
  const prims = (p.primitives || []).map(pr => `<tr><td><code>${esc(pr.id)}</code></td><td><b>${esc(pr.name)}</b></td><td>${esc(pr.definition)}</td><td>${pr.frozen ? '<span class="badge active">frozen</span>' : '<span class="badge warning">mutable</span>'}</td></tr>`).join("");
  const prohibited = (p.prohibited || []).join(", ");
  return gBar("UCOS Primitives", "🧬", `Total: ${p.count || 0} · Status: ${esc(p.status)} · Frozen: ${(p.primitives || []).filter(x => x.frozen).length}`, 2)
    + `<div class="p-panel"><p class="p-tag">Law: ${esc(p.law || "")}</p><p class="p-tag">Amendment: ${esc(p.amendmentProcess || "")}</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>ID</th><th>Name</th><th>Definition</th><th>Frozen</th></tr></thead><tbody>${prims || '<tr><td colspan="4" class="p-empty">None</td></tr>'}</tbody></table></div>
    <div style="margin-top:12px;color:var(--p-red)"><b>Prohibited as primitives (these are projections):</b> ${esc(prohibited)}</div></div>`;
}

async function vUcosTerms() {
  await gMeta();
  const t = await api("/platform/ucos/terms").catch(() => null);
  if (!t) return `<div class="p-empty">Failed to load terminology registry.</div>`;
  const terms = (t.terms || []).map(tr => `<tr><td><code>${esc(tr.termId)}</code></td><td><b>${esc(tr.canonicalName)}</b></td><td>${esc(tr.definition)}</td><td>${(tr.aliases || []).join(", ")}</td><td>${(tr.prohibitedMeanings || []).join("; ")}</td></tr>`).join("");
  return gBar("UCOS Terminology", "📖", `Total terms: ${t.terms?.length || 0} · Status: ${esc(t.status)}`, 2)
    + `<div class="p-panel"><p class="p-tag">Law: ${esc(t.law || "")}</p><p class="p-tag">Conflict Resolution: ${esc(t.conflictResolution || "")}</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Term ID</th><th>Canonical Name</th><th>Definition</th><th>Aliases</th><th>Prohibited Meanings</th></tr></thead><tbody>${terms || '<tr><td colspan="5" class="p-empty">None</td></tr>'}</tbody></table></div></div>`;
}

async function vUcosAlignment() {
  await gMeta();
  const a = await api("/platform/ucos/alignment").catch(() => null);
  if (!a) return `<div class="p-empty">Failed to load alignment registry.</div>`;
  const systems = (a.systems || []).map(s => {
    const owners = Object.entries(s.owners || {}).map(([k, v]) => `<span class="a-chip" style="font-size:10px">${esc(k)}→${esc(v)}</span>`).join(" ");
    return `<div class="p-card" style="margin:8px 0;padding:12px">
      <div style="display:flex;justify-content:space-between"><b>${esc(s.system)}</b><span class="p-tag">${esc(s.name)}</span></div>
      <div class="p-tag" style="margin:6px 0">${esc(s.means || "")}</div>
      <div style="font-size:11px;color:var(--p-muted);flex-wrap:wrap;display:flex;gap:4px">${owners}</div>
    </div>`;
  }).join("");
  return gBar("Domain System Alignment", "🔗", `Systems mapped: ${a.systems?.length || 0}`, 2)
    + `<div class="p-panel"><p class="p-tag">Law: ${esc(a.law || "")}</p><div>${systems || '<div class="p-empty">No system mappings</div>'}</div></div>`;
}

async function vUcosRegistry() {
  await gMeta();
  const all = await api("/platform/ucos/all").catch(() => null);
  if (!all) return `<div class="p-empty">Failed to load UCOS registry.</div>`;
  const stats = {
    domains: all.domains?.categories?.length || 0,
    laws: all.domains?.laws?.length || 0,
    kernelParts: all.domains?.kernel?.length || 0,
    primitives: all.primitives?.primitives?.length || 0,
    terms: all.terms?.terms?.length || 0,
    alignmentSystems: all.alignment?.systems?.length || 0
  };
  return gBar("UCOS Ω∞ Registry Browser", "♾️", `Constitutional registry overview — all domains, primitives, terms, and alignment mappings. Read-only; source files in _registry/`, 2)
    + `<div class="p-cards">
      <div class="p-stat"><em>Categories</em><b>${stats.domains}</b><small>domain categories</small></div>
      <div class="p-stat"><em>Laws</em><b>${stats.laws}</b><small>constitutional</small></div>
      <div class="p-stat"><em>Kernel Parts</em><b>${stats.kernelParts}</b><small>built/partial</small></div>
      <div class="p-stat"><em>Primitives</em><b>${stats.primitives}</b><span class="badge active">${stats.primitives}/27</span></div>
      <div class="p-stat"><em>Terms</em><b>${stats.terms}</b><small>canonical</small></div>
      <div class="p-stat"><em>Alignment Systems</em><b>${stats.alignmentSystems}</b><small>mapped</small></div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:16px">
      <div class="p-card" style="cursor:pointer" data-view="ucos-domains"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🏛️</span><b>Domains</b></div><div class="p-tag">${stats.domains} categories · ${stats.laws} laws · ${stats.kernelParts} kernel parts</div></div>
      <div class="p-card" style="cursor:pointer" data-view="ucos-primitives"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🧬</span><b>Primitives</b></div><div class="p-tag">${stats.primitives} immutable primitives</div></div>
      <div class="p-card" style="cursor:pointer" data-view="ucos-terms"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">📖</span><b>Terminology</b></div><div class="p-tag">${stats.terms} canonical terms</div></div>
      <div class="p-card" style="cursor:pointer" data-view="ucos-alignment"><div style="display:flex;align-items:center;gap:8px"><span style="font-size:1.2em">🔗</span><b>Alignment Map</b></div><div class="p-tag">${stats.alignmentSystems} system mappings</div></div>
    </div>`;
}

async function vRoles() {
  await gMeta();
  const [plat, staff] = await Promise.all([
    api("/platform/roles").catch(() => ({})),
    gFan("/api/admin/roles")
  ]);
  const proles = plat.roles || [];
  const psections = plat.sections || [];
  /* staff roles are one platform-wide list, so the fan-out returns a copy per store —
     dedupe by key, and take the section list from any store's copy (they are identical);
     the store count is carried as the honest note that a role applies everywhere, not
     that it exists many times */
  const srows = (staff.results || []).filter(r => r.ok && r.data);
  const ssections = srows.length ? (srows[0].data.sections || []) : [];
  const seen = new Map();
  for (const r of srows) for (const ro of (r.data.roles || []))
    if (!seen.has(ro.key)) seen.set(ro.key, { ...ro, stores: srows.length });
  const sroles = [...seen.values()];
  /* stash the loaded sets for wireRoles — the editor needs the section list and the
     role being edited, and the console re-fetches on every render, never holds a
     second source of truth beyond the DOM's own lifetime */
  window.__roleSections = { platform: psections, staff: ssections };
  window.__roleApps = Object.fromEntries([...(plat.apps || []), ...(srows.length ? (srows[0].data.apps || []) : [])].map(a => [a.section, a]));
  window.__roleRoles = { platform: proles, staff: sroles };
  const canWrite = !P.allowed || P.allowed.includes("*") || P.allowed.includes("roles");
  const grants = r => Object.entries(r.sections || {}).map(([k, v]) => `${esc(k)}=${esc(v)}`).join(" · ") || "—";
  const table = (roles, scope) => roles.length
    ? `<div class="p-scroll-x"><table class="p-table"><thead><tr><th>Role</th><th>Key</th><th>Grants (section: access)</th>${canWrite ? "<th></th>" : ""}</tr></thead>
      <tbody>${roles.map(r => `<tr><td><b>${esc(r.name)}</b><br><span class="p-tag">${esc(r.desc || "")}</span></td>
        <td><code>${esc(r.key)}</code></td><td class="p-tag">${grants(r)}</td>
        ${canWrite ? `<td style="white-space:nowrap"><button class="p-btn sm" data-redt="${scope}" data-rekey="${esc(r.key)}">Edit</button>
          <button class="p-btn sm danger" data-rdel="${scope}" data-rekey="${esc(r.key)}">✕</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`
    : `<div class="p-empty">No roles in scope.</div>`;
  const newBtn = scope => canWrite
    ? `<button class="p-btn sm primary" data-rnew="${scope}" style="margin-left:8px">＋ New role</button>` : "";
  return gBar("Roles", "🎭", "Both role sets the platform enforces — data in meta_lists, re-scopable without code. Platform roles govern this console's operators; staff roles govern every store's team.", 2)
    + `<div class="p-cards">
      <div class="p-stat"><em>Platform roles</em><b>${stat2(proles.length)}</b><small>this console's operators</small></div>
      <div class="p-stat"><em>Staff roles</em><b>${stat2(sroles.length)}</b><small>in force on ${sroles.length ? sroles[0].stores : 0} stores</small></div>
    </div>
    <div class="p-panel"><h2>🛡️ Platform roles <span class="p-tag">${proles.length}</span>${newBtn("platform")}
      <p class="p-tag">Roles a platform admin may carry — platform-wide (lib/prbac.js · meta_lists 'platformRoles').</p></h2>
      ${table(proles, "platform")}</div>
    <div class="p-panel"><h2>🏪 Store staff roles <span class="p-tag">${sroles.length}</span>${newBtn("staff")}
      <p class="p-tag">Roles a store admin may carry — one set, applied by every store's domain (lib/rbac.js · meta_lists 'staffRoles').</p></h2>
      ${table(sroles, "staff")}</div>`;
}
/* the grant editor: one control per section the scope knows. A grant is one of
   inherit (absent from the map — falls back to the wildcard), off (false, an explicit
   deny that beats the wildcard), read or write. The wildcard row sets the default every
   inherited section resolves to. A scope may carry ~200 sections, so the grid scrolls
   and a filter plus bulk-set narrow it to the ones an operator is actually scoping. */
function grantsEditor(sections, role) {
  const secs = (role && role.sections) || {};
  const wild = "*" in secs ? String(secs["*"]) : "";
  const row = (k, label) => {
    const v = k in secs ? String(secs[k]) : "";
    const cur = GRANT_OPTS.some(o => o[0] === v) ? v : "off";
    return `<label class="p-grant"><span>${esc(label || k)}</span>
      <select data-sec="${esc(k)}">${GRANT_OPTS.map(o => `<option value="${o[0]}" ${cur === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}</select></label>`;
  };
  return `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:10px">
      <label><span>Everything (wildcard)</span><select id="grWild">${GRANT_OPTS.map(o => `<option value="${o[0]}" ${wild === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}</select></label>
      <input class="p-search" id="grFilter" placeholder="Filter sections…" style="flex:1;min-width:180px">
      <button class="p-btn sm" data-grbulk="read">filtered → read</button>
      <button class="p-btn sm" data-grbulk="write">filtered → write</button>
      <button class="p-btn sm" data-grbulk="">filtered → inherit</button>
    </div>
    <div id="grGrid" class="p-scroll-y" style="max-height:340px;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px 14px;padding:4px">
      ${sections.map(k => { const a = (window.__roleApps || {})[k]; return row(k, a ? (a.icon || "🧩") + " " + a.label + " · app" : null); }).join("")}
    </div>`;
}
/* read the editor's DOM back into a grant map; 'inherit' is absent by design, so a
   cleared grant leaves the map and the wildcard (or nothing) decides it */
function grantsRead(m) {
  const secs = {};
  const w = m.querySelector("#grWild");
  if (w && w.value) secs["*"] = w.value;
  m.querySelectorAll("[data-sec]").forEach(sel => {
    const k = sel.dataset.sec;
    if (!k) return;
    if (sel.value === "off") secs[k] = false;
    else if (sel.value) secs[k] = sel.value;
  });
  return secs;
}
function roleFormModal(scope, sections, role) {
  const isNew = !role;
  const legend = scope === "platform"
    ? "Platform roles govern this console's own operators (platform-wide)."
    : "Staff roles govern every store's team — one set applied on every store's domain.";
  const m = modal(`<div class="p-modal-head"><h3>${isNew ? "New" : "Edit"} · ${scope === "platform" ? "platform" : "store staff"} role</h3><button data-mclose>✕</button></div>
    <p class="p-tag">${esc(legend)}</p>
    <div class="p-form" style="max-width:560px">
      <label><span>Name</span><input type="text" id="rfName" value="${esc(role ? role.name : "")}" placeholder="Order Desk"></label>
      ${isNew ? `<label><span>Key <span class="p-tag">a-z 0-9 _ -</span></span><input type="text" id="rfKey" placeholder="order_desk"></label>` : ""}
      <label><span>Description</span><input type="text" id="rfDesc" value="${esc(role ? role.desc || "" : "")}" placeholder="What this role may do"></label>
      <h4 style="margin:10px 0 4px">Rights by section</h4>
      ${grantsEditor(sections, role)}
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="p-btn primary" id="rfSave">${isNew ? "Create role" : "Save changes"}</button>
        <button class="p-btn" data-mclose>Cancel</button>
      </div>
    </div>`);
  const grid = m.querySelector("#grGrid");
  const filter = m.querySelector("#grFilter");
  filter.oninput = () => {
    const q = filter.value.toLowerCase();
    [...grid.querySelectorAll(".p-grant")].forEach(l => {
      const k = l.querySelector("span").textContent.toLowerCase();
      l.style.display = k.includes(q) ? "" : "none";
    });
  };
  m.querySelectorAll("[data-grbulk]").forEach(b => b.onclick = () => {
    const v = b.dataset.grbulk;
    [...grid.querySelectorAll(".p-grant")].forEach(l => { if (l.style.display !== "none") { const s = l.querySelector("select"); s.value = v; } });
  });
  if (isNew) m.querySelector("#rfKey").value = (m.querySelector("#rfName").value || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_|_$/g, "");
  /* derive the key from the name as the operator types it, only while untouched — an
     edited key is an operator's explicit choice and is never overwritten */
  if (isNew) {
    let keyTouched = false;
    const nameEl = m.querySelector("#rfName"), keyEl = m.querySelector("#rfKey");
    keyEl.oninput = () => { keyTouched = true; };
    nameEl.oninput = () => { if (keyTouched) return; keyEl.value = nameEl.value.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_|_$/g, ""); };
  }
  m.querySelector("#rfSave").onclick = async () => {
    const name = m.querySelector("#rfName").value.trim();
    const key = isNew ? m.querySelector("#rfKey").value.trim() : role.key;
    if (!name) return toast("A role name is required");
    if (!/^[a-z][a-z0-9_-]{1,30}$/.test(key)) return toast("Key must be 2-31 chars, start with a letter, a-z 0-9 _ -");
    const body = { key, name, desc: m.querySelector("#rfDesc").value.trim(), sections: grantsRead(m) };
    try {
      const path = scope === "platform" ? "/platform/roles" : "/platform/roles/staff";
      await api(path, "POST", body);
      toast((isNew ? "Role created" : "Role updated") + " — effective on the next sign-in");
      m.innerHTML = ""; render();
    } catch (e) { toast(e.message); }
  };
}
function wireRoles() {
  document.querySelectorAll("[data-rnew]").forEach(b => b.onclick = () => {
    const scope = b.dataset.rnew;
    const sections = scope === "platform" ? (window.__roleSections || {}).platform || [] : (window.__roleSections || {}).staff || [];
    roleFormModal(scope, sections, null);
  });
  document.querySelectorAll("[data-redt]").forEach(b => b.onclick = () => {
    const scope = b.dataset.redt, key = b.dataset.rekey;
    const list = scope === "platform" ? (window.__roleRoles || {}).platform || [] : (window.__roleRoles || {}).staff || [];
    const role = list.find(r => r.key === key);
    if (!role) return toast("Role no longer exists — refresh");
    const sections = scope === "platform" ? (window.__roleSections || {}).platform || [] : (window.__roleSections || {}).staff || [];
    roleFormModal(scope, sections, role);
  });
  document.querySelectorAll("[data-rdel]").forEach(b => b.onclick = async () => {
    const scope = b.dataset.rdel, key = b.dataset.rekey;
    if (!confirm(`Delete the role '${key}'? ` + (scope === "platform"
      ? "Operators holding it fall back to owner (full access)."
      : "Staff holding it fall back to owner (full access)."))) return;
    const path = scope === "platform" ? `/platform/roles/${encodeURIComponent(key)}` : `/platform/roles/staff/${encodeURIComponent(key)}`;
    try { await api(path, "DELETE", {}); toast("Role deleted"); render(); }
    catch (e) { toast(e.message); }
  });
}
async function wireIdentity() {
  /* the Identity view's apply control: template + explicit target store, wired (not inline) */
  const btn = $("#applyTmplBtn");
  if (btn) btn.onclick = () => applyIdentityTemplate($("#tmplSelect").value, $("#tmplTenant").value);
}

/* ========================================================================
   T7: Web Components for reusable widgets; IndexedDB for offline drafts
   ======================================================================== */

/* ---------- IndexedDB Offline Draft Store ---------- */
const LX_DB_NAME = "luxora-drafts";
const LX_DB_VERSION = 1;
const LX_STORE_DRAFTS = "drafts";

function openDraftDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB not supported"));
    const req = indexedDB.open(LX_DB_NAME, LX_DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(LX_STORE_DRAFTS)) {
        const store = db.createObjectStore(LX_STORE_DRAFTS, { keyPath: "id", autoIncrement: true });
        store.createIndex("view", "view", { unique: false });
        store.createIndex("updated", "updated", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDraft(view, data) {
  try {
    const db = await openDraftDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LX_STORE_DRAFTS, "readwrite");
      const store = tx.objectStore(LX_STORE_DRAFTS);
      const existing = store.index("view").getAll(view);
      existing.onsuccess = () => {
        const records = existing.result;
        const now = Date.now();
        if (records.length) {
          const rec = records[0];
          rec.data = data;
          rec.updated = now;
          store.put(rec);
        } else {
          store.add({ view, data, created: now, updated: now });
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn("[drafts] save failed:", e);
    return false;
  }
}

async function loadDraft(view) {
  try {
    const db = await openDraftDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LX_STORE_DRAFTS, "readonly");
      const store = tx.objectStore(LX_STORE_DRAFTS);
      const req = store.index("view").getAll(view);
      req.onsuccess = () => {
        const records = req.result;
        resolve(records.length ? records[0].data : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn("[drafts] load failed:", e);
    return null;
  }
}

async function clearDraft(view) {
  try {
    const db = await openDraftDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LX_STORE_DRAFTS, "readwrite");
      const store = tx.objectStore(LX_STORE_DRAFTS);
      const req = store.index("view").getAll(view);
      req.onsuccess = () => {
        for (const rec of req.result) store.delete(rec.id);
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn("[drafts] clear failed:", e);
    return false;
  }
}

async function listDrafts() {
  try {
    const db = await openDraftDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LX_STORE_DRAFTS, "readonly");
      const store = tx.objectStore(LX_STORE_DRAFTS);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result.map(r => ({ id: r.id, view: r.view, created: r.created, updated: r.updated })));
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn("[drafts] list failed:", e);
    return [];
  }
}

/* ---------- Web Components ---------- */

/* 1. LX-Toast: global toast notifications */
class LXToast extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { position: fixed; bottom: 24px; right: 24px; z-index: 10000; display: flex; flex-direction: column; gap: 8px; pointer-events: none; }
        .lx-toast { background: var(--p-surface, #1f2937); color: var(--p-text, #fff); padding: 12px 16px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.3); border-left: 4px solid var(--p-primary, #3b82f6); animation: slideIn 0.3s ease-out; min-width: 280px; max-width: 480px; pointer-events: auto; display: flex; align-items: center; gap: 10px; font-size: 14px; }
        .lx-toast.error { border-left-color: var(--p-red, #ef4444); }
        .lx-toast.success { border-left-color: var(--p-green, #22c55e); }
        .lx-toast.warning { border-left-color: var(--p-yellow, #eab308); }
        .lx-toast .icon { font-size: 16px; flex-shrink: 0; }
        .lx-toast .msg { flex: 1; }
        .lx-toast .close { background: none; border: none; color: inherit; opacity: 0.6; cursor: pointer; padding: 0 4px; font-size: 18px; line-height: 1; }
        .lx-toast .close:hover { opacity: 1; }
        @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        @keyframes slideOut { to { transform: translateX(100%); opacity: 0; } }
        .lx-toast.removing { animation: slideOut 0.2s ease-in forwards; }
      </style>
      <div id="container"></div>
    `;
    this.container = this.shadowRoot.getElementById("container");
  }

  show(message, type = "info", duration = 3000) {
    const toast = document.createElement("div");
    toast.className = `lx-toast ${type}`;
    const icons = { info: "ℹ️", success: "✅", error: "❌", warning: "⚠️" };
    toast.innerHTML = `<span class="icon">${icons[type] || icons.info}</span><span class="msg">${message}</span><button class="close" aria-label="Dismiss">✕</button>`;
    toast.querySelector(".close").onclick = () => this.removeToast(toast);
    this.container.appendChild(toast);
    setTimeout(() => this.removeToast(toast), duration);
  }

  removeToast(toast) {
    toast.classList.add("removing");
    toast.addEventListener("animationend", () => toast.remove());
  }
}
customElements.define("lx-toast", LXToast);

/* 2. LX-Confirm: modal confirmation dialog */
class LXConfirm extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { position: fixed; inset: 0; z-index: 10001; display: none; align-items: center; justify-content: center; }
        :host([open]) { display: flex; }
        .backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.5); animation: fadeIn 0.2s ease-out; }
        .dialog { background: var(--p-surface, #1f2937); color: var(--p-text, #fff); padding: 24px; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.4); min-width: 320px; max-width: 480px; animation: popIn 0.2s ease-out; position: relative; z-index: 1; }
        .dialog h3 { margin: 0 0 12px; font-size: 18px; }
        .dialog p { margin: 0 0 20px; color: var(--p-muted, #9ca3af); line-height: 1.5; }
        .actions { display: flex; gap: 8px; justify-content: flex-end; }
        .btn { padding: 10px 20px; border-radius: 6px; border: none; cursor: pointer; font-size: 14px; font-weight: 500; }
        .btn-primary { background: var(--p-primary, #3b82f6); color: white; }
        .btn-secondary { background: var(--p-border, #374151); color: var(--p-text, #fff); }
        .btn-danger { background: var(--p-red, #ef4444); color: white; }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes popIn { from { transform: scale(0.95); opacity: 0; } to { transform: scale(1); opacity: 1; } }
      </style>
      <div class="backdrop"></div>
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="title">
        <h3 id="title"></h3>
        <p id="message"></p>
        <div class="actions">
          <button class="btn btn-secondary" id="cancel"></button>
          <button class="btn btn-primary" id="confirm"></button>
        </div>
      </div>
    `;
    this.cancelBtn = this.shadowRoot.getElementById("cancel");
    this.confirmBtn = this.shadowRoot.getElementById("confirm");
    this.titleEl = this.shadowRoot.getElementById("title");
    this.messageEl = this.shadowRoot.getElementById("message");
    this.backdrop = this.shadowRoot.querySelector(".backdrop");

    this.cancelBtn.onclick = () => this.reject();
    this.confirmBtn.onclick = () => this.resolve();
    this.backdrop.onclick = () => this.reject();
  }

  open(title, message, options = {}) {
    this.titleEl.textContent = title;
    this.messageEl.textContent = message;
    this.confirmBtn.textContent = options.confirmText || "Confirm";
    this.cancelBtn.textContent = options.cancelText || "Cancel";
    this.confirmBtn.className = `btn ${options.danger ? "btn-danger" : "btn-primary"}`;
    return new Promise(resolve => {
      this._resolve = resolve;
      this.setAttribute("open", "");
      this.confirmBtn.focus();
    });
  }

  resolve() { this.close(true); }
  reject() { this.close(false); }
  close(result) {
    this.removeAttribute("open");
    if (this._resolve) this._resolve(result);
    this._resolve = null;
  }
}
customElements.define("lx-confirm", LXConfirm);

/* 3. LX-Select: searchable multi-select with keyboard navigation */
class LXSelect extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.multiple = this.hasAttribute("multiple");
    this.options = [];
    this.selected = new Set();
    this.filtered = [];
    this.open = false;
    this.focusedIndex = -1;
    this.render();
  }

  static get observedAttributes() { return ["placeholder", "multiple", "disabled"]; }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal !== newVal) this.render();
  }

  setOptions(options) {
    this.options = options;
    this.filtered = [...options];
    this.renderDropdown();
  }

  setValue(value) {
    this.selected.clear();
    const vals = Array.isArray(value) ? value : [value];
    for (const v of vals) this.selected.add(String(v));
    this.renderTrigger();
    this.renderDropdown();
  }

  getValue() {
    return this.multiple ? Array.from(this.selected) : (this.selected.values().next().value || null);
  }

  connectedCallback() {
    this.trigger = this.shadowRoot.getElementById("trigger");
    this.dropdown = this.shadowRoot.getElementById("dropdown");
    this.search = this.shadowRoot.getElementById("search");
    this.list = this.shadowRoot.getElementById("list");

    this.trigger.onclick = e => { e.stopPropagation(); this.toggle(); };
    this.search.oninput = () => this.filter(this.search.value);
    this.search.onkeydown = e => this.handleKeydown(e);
    this.trigger.onkeydown = e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault(); this.openDropdown(); this.focusedIndex = 0; this.renderDropdown();
      } else if (e.key === "Escape") this.closeDropdown();
    };
    document.addEventListener("click", () => this.closeDropdown());
    this.shadowRoot.addEventListener("click", e => e.stopPropagation());
  }

  toggle() { this.open ? this.closeDropdown() : this.openDropdown(); }
  openDropdown() { this.open = true; this.search.value = ""; this.filter(""); this.dropdown.hidden = false; this.search.focus(); }
  closeDropdown() { this.open = false; this.dropdown.hidden = true; this.focusedIndex = -1; }

  filter(query) {
    const q = query.toLowerCase();
    this.filtered = this.options.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
    this.focusedIndex = -1;
    this.renderDropdown();
  }

  handleKeydown(e) {
    if (!this.open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); this.focusedIndex = Math.min(this.focusedIndex + 1, this.filtered.length - 1); this.renderDropdown(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); this.focusedIndex = Math.max(this.focusedIndex - 1, -1); this.renderDropdown(); }
    else if (e.key === "Enter") { e.preventDefault(); if (this.focusedIndex >= 0) this.selectOption(this.filtered[this.focusedIndex]); }
    else if (e.key === "Escape") this.closeDropdown();
  }

  selectOption(opt) {
    const val = String(opt.value);
    if (this.multiple) {
      if (this.selected.has(val)) this.selected.delete(val); else this.selected.add(val);
    } else {
      this.selected.clear(); this.selected.add(val); this.closeDropdown();
    }
    this.renderTrigger();
    this.renderDropdown();
    this.dispatchEvent(new CustomEvent("change", { detail: { value: this.getValue() } }));
  }

  renderTrigger() {
    const selectedOpts = this.options.filter(o => this.selected.has(String(o.value)));
    const text = selectedOpts.length ? selectedOpts.map(o => o.label).join(", ") : (this.getAttribute("placeholder") || "Select...");
    this.trigger.textContent = text;
    this.trigger.setAttribute("aria-expanded", this.open);
  }

  renderDropdown() {
    if (!this.list) return;
    this.list.innerHTML = this.filtered.map((opt, i) => `
      <div class="opt${this.selected.has(String(opt.value)) ? " selected" : ""}${i === this.focusedIndex ? " focused" : ""}" data-value="${opt.value}" tabindex="-1" role="option" aria-selected="${this.selected.has(String(opt.value))}">${opt.label}</div>
    `).join("");
    this.list.querySelectorAll(".opt").forEach(el => {
      el.onclick = () => this.selectOption(this.options.find(o => o.value === el.dataset.value));
    });
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: inline-block; width: 100%; font-family: inherit; }
        .trigger { background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 6px; padding: 10px 12px; cursor: pointer; color: var(--p-text, #fff); min-height: 42px; display: flex; align-items: center; gap: 8px; transition: border-color 0.15s; }
        .trigger:hover, .trigger:focus-within { border-color: var(--p-primary, #3b82f6); outline: none; }
        .trigger::after { content: "▼"; font-size: 10px; color: var(--p-muted, #9ca3af); margin-left: auto; transition: transform 0.15s; }
        :host([open]) .trigger::after { transform: rotate(180deg); }
        .dropdown { position: absolute; top: 100%; left: 0; right: 0; margin-top: 4px; background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.3); max-height: 280px; overflow: hidden; display: flex; flex-direction: column; z-index: 100; }
        .dropdown[hidden] { display: none; }
        .search { padding: 8px; border-bottom: 1px solid var(--p-border, #374151); }
        .search input { width: 100%; background: var(--p-bg, #111827); border: 1px solid var(--p-border, #374151); border-radius: 4px; padding: 8px; color: var(--p-text, #fff); font-size: 14px; }
        .list { overflow-y: auto; padding: 4px; }
        .opt { padding: 10px 12px; cursor: pointer; border-radius: 4px; transition: background 0.1s; display: flex; align-items: center; gap: 8px; }
        .opt:hover, .opt.focused { background: var(--p-hover, #374151); }
        .opt.selected { background: var(--p-primary, #3b82f6); color: white; }
        .opt.selected::before { content: "✓"; font-size: 12px; }
      </style>
      <div class="trigger" id="trigger" tabindex="0" role="combobox" aria-haspopup="listbox" aria-expanded="false"></div>
      <div class="dropdown" id="dropdown" hidden role="listbox">
        <div class="search"><input type="text" id="search" placeholder="Search..." aria-label="Search options"></div>
        <div class="list" id="list" role="listbox"></div>
      </div>
    `;
  }
}
customElements.define("lx-select", LXSelect);

/* 4. LX-Form-Field: consistent form field wrapper with label, hint, error */
class LXFormField extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static get observedAttributes() { return ["label", "hint", "error", "required", "type", "placeholder", "value"]; }

  attributeChangedCallback(name, oldVal, newVal) { if (oldVal !== newVal) this.render(); }

  connectedCallback() {
    this.input = this.shadowRoot.querySelector("input, select, textarea");
    if (this.input) {
      this.input.oninput = () => { this.setAttribute("value", this.input.value); this.dispatchEvent(new CustomEvent("input", { detail: { value: this.input.value } })); };
      this.input.onblur = () => this.dispatchEvent(new CustomEvent("blur", { detail: { value: this.input.value } }));
    }
  }

  getValue() { return this.input?.value ?? this.getAttribute("value") ?? ""; }
  setValue(v) { if (this.input) this.input.value = v; this.setAttribute("value", v); }
  setError(msg) { this.setAttribute("error", msg || ""); }
  clearError() { this.removeAttribute("error"); }

  render() {
    const label = this.getAttribute("label") || "";
    const hint = this.getAttribute("hint") || "";
    const error = this.getAttribute("error") || "";
    const required = this.hasAttribute("required");
    const type = this.getAttribute("type") || "text";
    const placeholder = this.getAttribute("placeholder") || "";
    const value = this.getAttribute("value") || "";
    const disabled = this.hasAttribute("disabled");

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; margin-bottom: 16px; }
        .field { display: grid; gap: 4px; }
        label { font-size: 13px; font-weight: 500; color: var(--p-text, #fff); }
        label .req { color: var(--p-red, #ef4444); margin-left: 2px; }
        .input-wrap { position: relative; display: flex; align-items: center; }
        input, select, textarea { width: 100%; background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 6px; padding: 10px 12px; color: var(--p-text, #fff); font-size: 14px; font-family: inherit; transition: border-color 0.15s, box-shadow 0.15s; }
        input:focus, select:focus, textarea:focus { outline: none; border-color: var(--p-primary, #3b82f6); box-shadow: 0 0 0 3px rgba(59,130,246,0.2); }
        input:disabled, select:disabled, textarea:disabled { opacity: 0.5; cursor: not-allowed; }
        input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"] { border-color: var(--p-red, #ef4444); }
        .hint { font-size: 12px; color: var(--p-muted, #9ca3af); }
        .error { font-size: 12px; color: var(--p-red, #ef4444); display: none; align-items: center; gap: 4px; }
        .error[visible] { display: flex; }
        .error::before { content: "⚠"; font-size: 10px; }
      </style>
      <div class="field">
        ${label ? `<label>${esc(label)}${required ? '<span class="req">*</span>' : ''}</label>` : ''}
        <div class="input-wrap">
          ${type === "textarea"
            ? `<textarea placeholder="${esc(placeholder)}" ${disabled ? "disabled" : ""} ${error ? 'aria-invalid="true"' : ""}>${esc(value)}</textarea>`
            : type === "select"
              ? `<select placeholder="${esc(placeholder)}" ${disabled ? "disabled" : ""} ${error ? 'aria-invalid="true"' : ""}>${this.innerHTML}</select>`
              : `<input type="${type}" placeholder="${esc(placeholder)}" value="${esc(value)}" ${disabled ? "disabled" : ""} ${error ? 'aria-invalid="true"' : ""}>`
          }
        </div>
        ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
        ${error ? `<span class="error" visible>${esc(error)}</span>` : '<span class="error"></span>'}
      </div>
    `;
  }
}
customElements.define("lx-form-field", LXFormField);

/* 5. LX-Data-Table: sortable, filterable, paginated data table */
class LXDataTable extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.columns = [];
    this.rows = [];
    this.sortCol = null;
    this.sortDir = "asc";
    this.page = 1;
    this.pageSize = 20;
    this.filter = "";
  }

  static get observedAttributes() { return ["page-size"]; }

  attributeChangedCallback(name, oldVal, newVal) { if (oldVal !== newVal) this.render(); }

  setColumns(columns) { this.columns = columns; this.render(); }
  setRows(rows) { this.rows = rows; this.page = 1; this.render(); }

  getFilteredRows() {
    let rows = this.rows;
    if (this.filter) {
      const q = this.filter.toLowerCase();
      rows = rows.filter(r => this.columns.some(c => String(r[c.key] || "").toLowerCase().includes(q)));
    }
    if (this.sortCol) {
      rows = [...rows].sort((a, b) => {
        const av = a[this.sortCol], bv = b[this.sortCol];
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return this.sortDir === "asc" ? cmp : -cmp;
      });
    }
    return rows;
  }

  getPageRows() {
    const rows = this.getFilteredRows();
    const start = (this.page - 1) * this.pageSize;
    return rows.slice(start, start + this.pageSize);
  }

  getTotalPages() { return Math.max(1, Math.ceil(this.getFilteredRows().length / this.pageSize)); }

  connectedCallback() {
    this.shadowRoot.addEventListener("click", e => {
      const th = e.target.closest("th[data-sort]");
      if (th) this.handleSort(th.dataset.sort);
      const btn = e.target.closest("[data-page]");
      if (btn) this.page = parseInt(btn.dataset.page);
      this.render();
    });
    this.shadowRoot.addEventListener("input", e => {
      if (e.target.id === "tableFilter") {
        this.filter = e.target.value;
        this.page = 1;
        this.render();
      }
    });
  }

  handleSort(col) {
    if (this.sortCol === col) this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
    else { this.sortCol = col; this.sortDir = "asc"; }
  }

  render() {
    const pageRows = this.getPageRows();
    const totalPages = this.getTotalPages();
    const pageSize = parseInt(this.getAttribute("page-size")) || 20;

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .toolbar { display: flex; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; align-items: center; }
        .search { flex: 1; min-width: 200px; }
        .search input { width: 100%; background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 6px; padding: 8px 12px; color: var(--p-text, #fff); font-size: 14px; }
        .table-wrap { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--p-border, #374151); }
        th { background: var(--p-surface, #1f2937); font-weight: 600; color: var(--p-muted, #9ca3af); white-space: nowrap; cursor: pointer; user-select: none; }
        th[data-sort]:hover { color: var(--p-text, #fff); }
        th .sort-icon { margin-left: 4px; font-size: 10px; opacity: 0.4; }
        th.sorted .sort-icon { opacity: 1; }
        th.sorted.asc .sort-icon::after { content: " ▲"; }
        th.sorted.desc .sort-icon::after { content: " ▼"; }
        tbody tr:hover { background: var(--p-hover, #374151); }
        td { color: var(--p-text, #fff); }
        .pagination { display: flex; gap: 4px; justify-content: center; margin-top: 12px; flex-wrap: wrap; }
        .page-btn { padding: 6px 12px; background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 4px; color: var(--p-text, #fff); cursor: pointer; font-size: 13px; }
        .page-btn:hover { border-color: var(--p-primary, #3b82f6); }
        .page-btn.active { background: var(--p-primary, #3b82f6); border-color: var(--p-primary, #3b82f6); }
        .page-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .page-info { padding: 6px 12px; color: var(--p-muted, #9ca3af); font-size: 13px; }
      </style>
      <div class="toolbar">
        <div class="search"><input type="text" id="tableFilter" placeholder="Filter rows..."></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              ${this.columns.map(c => `
                <th data-sort="${esc(c.key)}" class="${this.sortCol === c.key ? `sorted ${this.sortDir}` : ""}">
                  ${esc(c.label)}<span class="sort-icon"></span>
                </th>
              `).join("")}
            </tr>
          </thead>
          <tbody>
            ${pageRows.map(r => `
              <tr>
                ${this.columns.map(c => `<td>${esc(r[c.key] ?? "")}</td>`).join("")}
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
      ${totalPages > 1 ? `
        <div class="pagination">
          <button class="page-btn" data-page="1" ${this.page === 1 ? "disabled" : ""}>&laquo; First</button>
          <button class="page-btn" data-page="${this.page - 1}" ${this.page === 1 ? "disabled" : ""}>&lsaquo; Prev</button>
          <span class="page-info">Page ${this.page} of ${totalPages} (${this.getFilteredRows().length} rows)</span>
          <button class="page-btn" data-page="${this.page + 1}" ${this.page === totalPages ? "disabled" : ""}>Next &rsaquo;</button>
          <button class="page-btn" data-page="${totalPages}" ${this.page === totalPages ? "disabled" : ""}>Last &raquo;</button>
        </div>
      ` : ""}
    `;
  }
}
customElements.define("lx-data-table", LXDataTable);

/* 6. LX-Draft-Manager: UI for managing offline drafts */
class LXDraftManager extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.drafts = [];
  }

  async connectedCallback() {
    await this.load();
    this.render();
    this.shadowRoot.getElementById("refresh").onclick = () => this.load();
    this.shadowRoot.getElementById("clear-all").onclick = async () => {
      if (confirm("Clear all drafts?")) {
        for (const d of this.drafts) await clearDraft(d.view);
        await this.load();
      }
    };
  }

  async load() {
    this.drafts = await listDrafts();
    this.render();
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .header { display: flex; gap: 8px; justify-content: space-between; align-items: center; margin-bottom: 16px; }
        .header h3 { margin: 0; font-size: 16px; }
        .btn { padding: 8px 16px; border-radius: 6px; border: none; cursor: pointer; font-size: 13px; }
        .btn-secondary { background: var(--p-border, #374151); color: var(--p-text, #fff); }
        .btn-danger { background: var(--p-red, #ef4444); color: white; }
        .drafts { display: grid; gap: 8px; }
        .draft { background: var(--p-surface, #1f2937); border: 1px solid var(--p-border, #374151); border-radius: 8px; padding: 12px 16px; display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
        .draft-info { flex: 1; min-width: 200px; }
        .draft-view { font-weight: 600; color: var(--p-text, #fff); }
        .draft-meta { font-size: 12px; color: var(--p-muted, #9ca3af); margin-top: 4px; }
        .draft-actions { display: flex; gap: 8px; }
        .btn-sm { padding: 6px 12px; font-size: 12px; }
        .empty { text-align: center; padding: 40px; color: var(--p-muted, #9ca3af); }
      </style>
      <div class="header">
        <h3>📝 Offline Drafts</h3>
        <div style="display: flex; gap: 8px;">
          <button class="btn btn-secondary" id="refresh">Refresh</button>
          <button class="btn btn-danger" id="clear-all">Clear All</button>
        </div>
      </div>
      <div class="drafts">
        ${this.drafts.length ? this.drafts.map(d => `
          <div class="draft">
            <div class="draft-info">
              <div class="draft-view">${esc(d.view)}</div>
              <div class="draft-meta">Created: ${new Date(d.created).toLocaleString()} · Updated: ${new Date(d.updated).toLocaleString()}</div>
            </div>
            <div class="draft-actions">
              <button class="btn btn-secondary btn-sm" data-load="${esc(d.view)}">Load</button>
              <button class="btn btn-danger btn-sm" data-delete="${esc(d.view)}">Delete</button>
            </div>
          </div>
        `).join("") : '<div class="empty">No drafts saved</div>'}
      </div>
    `;

    this.shadowRoot.querySelectorAll("[data-load]").forEach(btn => {
      btn.onclick = async () => {
        const view = btn.dataset.load;
        const data = await loadDraft(view);
        if (data) {
          this.dispatchEvent(new CustomEvent("load-draft", { detail: { view, data } }));
        }
      };
    });
    this.shadowRoot.querySelectorAll("[data-delete]").forEach(btn => {
      btn.onclick = async () => {
        const view = btn.dataset.delete;
        await clearDraft(view);
        await this.load();
      };
    });
  }
}
customElements.define("lx-draft-manager", LXDraftManager);

/* Auto-save mixin for forms */
function withDraftAutoSave(view, formSelector, interval = 2000) {
  let lastSave = "";
  let timer = null;
  function save() {
    const form = document.querySelector(formSelector);
    if (!form) return;
    const data = new FormData(form);
    const obj = {};
    for (const [k, v] of data) obj[k] = v;
    const json = JSON.stringify(obj);
    if (json !== lastSave && json !== "{}") {
      lastSave = json;
      saveDraft(view, obj);
    }
  }
  function start() { timer = setInterval(save, interval); }
  function stop() { if (timer) clearInterval(timer); }
  return { start, stop, save };
}

/* Export for use in views */
window.LXDrafts = { saveDraft, loadDraft, clearDraft, listDrafts, withDraftAutoSave };
window.LXComponents = { LXToast, LXConfirm, LXSelect, LXFormField, LXDataTable, LXDraftManager };
