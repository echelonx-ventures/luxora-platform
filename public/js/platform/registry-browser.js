/* LUXORA Platform — the platform console's registry screens: vocabularies (meta lists and GOIP
   registries), capability atoms and presets, and the kernel's kinds, hierarchies and identifier
   schemes. Loaded after the console shell (public/js/platform.js), in its scope. */
"use strict";

/* runs a write and says what happened; true when it landed */
async function rbDo(fn, done) {
  try { await fn(); if (done) toast(done); return true; } catch (e) { toast(e.message, "error"); return false; }
}
const rbCanWrite = key => !P.allowed || P.allowed.includes("*") || P.allowed.includes(key);
/* a search box that filters the elements marked data-find below it */
const rbSearch = hint => `<input class="p-search" data-rbsearch placeholder="${esc(hint)}" style="flex:1;min-width:220px">`;
document.addEventListener("input", e => {
  if (!e.target.matches || !e.target.matches("[data-rbsearch]")) return;
  const q = e.target.value.trim().toLowerCase(), box = e.target.closest("[data-rbscope]") || document;
  box.querySelectorAll("[data-find]").forEach(el => { el.style.display = !q || el.dataset.find.toLowerCase().includes(q) ? "" : "none"; });
});
const rbHead = title => `<div class="p-modal-head"><h3>${esc(title)}</h3><button data-mclose>✕</button></div>`;
const rbTitle = (icon, title, sub) => `<div class="p-head"><h2>${icon} ${esc(title)}</h2><p class="p-sub">${esc(sub)}</p></div>`;
/* a second dialog over the one that is open; answers its element and how to close it */
function rbOverlay(html) {
  const f = document.createElement("div");
  f.className = "p-modal";
  f.style.zIndex = "1100";
  f.innerHTML = `<div class="p-modal-box">${html}</div>`;
  document.body.appendChild(f);
  const close = () => f.remove();
  f.addEventListener("click", e => { if (e.target === f || e.target.closest("[data-rfclose]")) close(); });
  return { f, close };
}

/* ---------------- one editor for every vocabulary ----------------
   The entries are rows; the form is scaffolded from the shape the live entries have, so it never
   depends on a schema written here. `base` is the API the list is served from. */
async function listEditor(base, name, title) {
  const at = base + "/" + encodeURIComponent(name);
  const [first, rec] = await Promise.all([api(at), api(at + "/recommend", "POST", { label: "" })]);
  const shape = (rec && rec.item) || {}, keys = Object.keys(shape);
  let items = first.items || [];
  const asRow = it => it && typeof it === "object" ? it : { key: String(it) };
  const kind = v => Array.isArray(v) ? "array" : v === null ? "text" : typeof v;
  const cell = v => Array.isArray(v) ? "[" + v.length + "]" : v && typeof v === "object" ? "{…}" : String(v == null ? "" : v).slice(0, 60);
  const rows = () => items.map((it, i) => { const o = asRow(it); return `<tr data-find="${esc(JSON.stringify(o).slice(0, 2000))}"><td><b>${esc(o.key)}</b></td>
      <td>${keys.filter(k => k !== "key").map(k => `<span class="p-tag" style="margin-right:4px">${esc(k)}: ${esc(cell(o[k]))}</span>`).join("") || '<span class="p-tag">—</span>'}</td>
      <td style="white-space:nowrap"><button class="p-btn sm" data-regedit="${i}">Edit</button> <button class="p-btn sm danger" data-regdel="${esc(o.key)}">✕</button></td></tr>`; }).join("")
    || '<tr><td colspan="3" class="p-empty">No entries yet — add the first below.</td></tr>';
  const m = modal(`${rbHead(title || name)}<div data-rbscope>
    <div style="display:flex;margin-bottom:8px">${rbSearch("Search entries…")}</div>
    <div class="p-scroll-x" style="max-height:46vh;overflow:auto;margin-bottom:12px"><table class="p-table"><thead><tr><th>Key</th><th>Fields</th><th></th></tr></thead><tbody id="regRows">${rows()}</tbody></table></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="p-btn primary sm" id="regAdd">＋ Add entry</button>
      <span class="p-tag" id="regCount">${items.length} entries</span></div></div>`);
  const refresh = async () => {
    items = (await api(at)).items || [];
    m.querySelector("#regRows").innerHTML = rows();
    m.querySelector("#regCount").textContent = items.length + " entries";
  };
  const form = prefill => {
    const was = prefill ? asRow(prefill) : null;
    const text = v => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    /* what an entry holds beyond the common shape is shown and kept too */
    const all = [...new Set([...(keys.length ? keys : ["key", "name"]), ...Object.keys(was || {})])];
    const { f, close } = rbOverlay(`<div class="p-modal-head"><h3>${was ? "Edit" : "Add"} · ${esc(title || name)}</h3><button data-rfclose>✕</button></div>
      <div class="p-form">${all.map(k => `<label><span>${esc(k)}${k === "key" ? " *" : ""}</span><input data-rf="${esc(k)}" value="${esc(text(was ? was[k] : shape[k]))}" ${k === "key" && was ? "disabled" : ""}></label>`).join("")}
      <label><span>Fill from a label</span><span style="display:flex;gap:6px"><input id="rfLabel" style="flex:1"><button class="p-btn sm" id="rfRec" type="button">✨ Recommend</button></span></label></div>
      <div style="margin-top:12px"><button class="p-btn primary" id="rfSave">${was ? "Save changes" : "Add entry"}</button></div>`);
    const el = k => [...f.querySelectorAll("[data-rf]")].find(x => x.dataset.rf === k);
    f.querySelector("#rfRec").onclick = () => rbDo(async () => {
      const { item } = await api(at + "/recommend", "POST", { label: f.querySelector("#rfLabel").value.trim() });
      for (const k of Object.keys(item || {})) { const i = el(k); if (i && !i.disabled && item[k] != null) i.value = text(item[k]); }
    });
    f.querySelector("#rfSave").onclick = async () => {
      const item = {};
      for (const k of all) {
        const raw = el(k).value, had = was && was[k] != null ? was[k] : shape[k], t = kind(had);
        /* a field the entry never had and nobody filled in stays absent */
        if (raw === "" && was && !(k in was)) continue;
        if (t === "number") { if (raw !== "" && isNaN(Number(raw))) return toast(k + " must be a number", "error"); item[k] = raw === "" ? null : Number(raw); }
        else if (t === "boolean") item[k] = /^(1|true|yes|on)$/i.test(raw);
        else if (t === "array" || t === "object") { try { item[k] = raw === "" ? (t === "array" ? [] : {}) : JSON.parse(raw); } catch (e) { return toast(k + " must be valid JSON", "error"); } }
        else item[k] = raw;
      }
      if (!item.key) return toast("An entry needs a key", "error");
      if (await rbDo(() => api(at, "POST", { item }), "Entry saved")) { close(); await refresh(); }
    };
  };
  m.querySelector("#regAdd").onclick = () => form(null);
  m.querySelector("#regRows").onclick = async e => {
    const ed = e.target.closest("[data-regedit]"), del = e.target.closest("[data-regdel]");
    if (ed) return form(items[Number(ed.dataset.regedit)]);
    if (del && confirm("Remove " + del.dataset.regdel + "?") && await rbDo(() => api(at + "/" + encodeURIComponent(del.dataset.regdel), "DELETE", {}), "Entry removed")) await refresh();
  };
}
const registryEditor = name => listEditor("/platform/registries", name);
const metaListEditor = name => listEditor("/platform/meta-lists", name);

async function vMetaLists() {
  const { metaLists } = await api("/platform/meta-lists");
  const rows = metaLists.map(l => `<tr data-find="${esc(l.name + " " + l.label)}"><td><b>${esc(l.label)}</b>${l.label === l.name ? "" : ` <code>${esc(l.name)}</code>`}</td>
      <td class="num">${l.count}</td><td>${(l.shape || []).map(f => `<span class="p-tag">${esc(f.key)}</span>`).join(" ")}</td>
      <td>${l.edited ? '<span class="a-chip">operator-owned</span>' : '<span class="a-chip">seeded</span>'}</td>
      <td style="white-space:nowrap"><button class="p-btn sm primary" data-mlopen="${esc(l.name)}">Edit entries</button></td></tr>`).join("") || '<tr><td colspan="5" class="p-empty">No meta lists discovered yet.</td></tr>';
  return rbTitle("📋", "Meta Lists Browser", "Every vocabulary the platform reads. An entry added here is what every form and engine reads on its next request.")
    + `<div class="p-panel" data-rbscope><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><span class="p-tag">${metaLists.length} lists</span>${rbSearch("Search lists…")}</div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>List</th><th class="num">Entries</th><th>Fields</th><th>Ownership</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

/* ---------------- GOIP fabrics: each groups the registries it is made of ---------------- */
async function vGoipFabrics() {
  const { fabrics } = await api("/platform/goip/fabrics");
  return rbTitle("🏗️", "GOIP Fabric Editors", "Each fabric groups the registries it is made of. Open a registry to edit its entries.")
    + `<div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${Object.values(fabrics).map(f => `<div class="p-card"><b>${esc(f.label)}</b>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${f.registries.map(r => `<button class="p-btn sm" data-gfabric="${esc(r.name)}">${esc(r.name)} · ${r.count}</button>`).join("")}</div></div>`).join("")}</div>`;
}
function wireGoipFabrics() { $$("[data-gfabric]").forEach(b => b.onclick = () => rbDo(() => listEditor("/platform/goip/registries", b.dataset.gfabric))); }

/* ---------------- capability atoms: what each one is, platform-wide ---------------- */
async function vCapabilityAtoms() {
  const { capabilities } = await api("/platform/capabilities"), write = rbCanWrite("capability-atoms");
  const rows = capabilities.map(c => `<tr data-find="${esc([c.key, c.label, c.domain, c.description].join(" "))}"><td>${esc(c.icon || "")} <b>${esc(c.label)}</b><br><code>${esc(c.key)}</code></td>
      <td>${esc(c.domain)}</td><td class="p-tag">${esc(c.description || "")}</td><td class="num">${Object.keys(c.params || {}).length}</td>
      <td>${(c.sections || []).map(s => `<span class="p-tag">${esc(s)}</span>`).join(" ") || "—"}</td><td><span class="a-chip">${c.enabled ? "ON" : "OFF"}</span></td>
      <td style="white-space:nowrap"><button class="p-btn sm" data-atom="${esc(c.key)}">Open</button></td></tr>`).join("");
  return rbTitle("⚛️", "Capability Atom Browser", "Every function of the platform that can be switched and tuned on its own.")
    + `<div class="p-panel" data-rbscope><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><span class="p-tag">${capabilities.length} atoms</span>${rbSearch("Search atoms…")}
      ${write ? '<button class="p-btn sm primary" id="atomNew">＋ New atom</button>' : ""}</div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Atom</th><th>Domain</th><th>Description</th><th class="num">Params</th><th>Sections</th><th>Platform</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function wireCapabilityAtoms() {
  $$("[data-atom]").forEach(b => b.onclick = () => rbDo(() => atomEditor(b.dataset.atom)));
  const n = $("#atomNew"); if (n) n.onclick = () => atomEditor(null);
}
async function atomEditor(key) {
  const c = key ? await api("/platform/capabilities/" + encodeURIComponent(key)) : { icon: "▪", domain: "custom", params: {}, sections: [], enabled: 1 };
  const deps = key ? await api("/capabilities/" + encodeURIComponent(key) + "/deps") : null, write = rbCanWrite("capability-atoms");
  const list = xs => xs.map(d => `<span class="p-tag">${esc(d.key)} (${esc(d.type)})</span>`).join(" ") || "—";
  const f = (id, label, v) => `<label><span>${label}</span><input id="${id}" value="${esc(v)}" ${write ? "" : "disabled"}></label>`;
  const m = modal(`${rbHead(key ? c.label : "New capability atom")}<div class="p-form">
    ${key ? "" : f("atKey", "Key", "")}${f("atLabel", "Label", c.label || "")}${f("atDomain", "Domain", c.domain)}${f("atIcon", "Icon", c.icon || "")}${f("atDesc", "Description", c.description || "")}${f("atSections", "Console sections it lights", (c.sections || []).join(", "))}
    ${key ? `<label><span>Platform switch</span><select id="atOn" ${write ? "" : "disabled"}><option value="1" ${c.enabled ? "selected" : ""}>ON</option><option value="" ${c.enabled ? "" : "selected"}>OFF for every store</option></select></label>`
      : '<label><span>Parameters, as JSON</span><textarea id="atParams" rows="5" style="font-family:monospace">{}</textarea></label>'}</div>
    ${key ? `<h4>Parameters</h4><div class="p-scroll-x"><table class="p-table"><tbody>${Object.entries(c.params || {}).map(([k, p]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(p.label || "")}</td><td>${esc(p.type)}</td><td>${esc(JSON.stringify(p.default))}</td></tr>`).join("") || '<tr><td class="p-empty">No parameters</td></tr>'}</tbody></table></div>
      <p>Needs: ${list(deps.dependencies)}</p><p>Needed by: ${list(deps.dependents)}</p>` : ""}
    ${write ? `<div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="atSave">Save</button>${c.seeded_from === "operator" ? '<button class="p-btn danger" id="atDel">Delete</button>' : ""}</div>` : ""}`);
  if (!write) return;
  const v = id => m.querySelector(id).value.trim(), done = () => { m.innerHTML = ""; render(); };
  m.querySelector("#atSave").onclick = async () => {
    const b = { label: v("#atLabel"), domain: v("#atDomain"), icon: v("#atIcon"), description: v("#atDesc"), sections: v("#atSections").split(",").map(x => x.trim()).filter(Boolean) };
    if (key) b.enabled = !!m.querySelector("#atOn").value;
    else { b.key = v("#atKey"); try { b.params = JSON.parse(v("#atParams") || "{}"); } catch (e) { return toast("Parameters must be valid JSON", "error"); } }
    if (await rbDo(() => api("/platform/capabilities" + (key ? "/" + encodeURIComponent(key) : ""), "POST", b), "Atom saved")) done();
  };
  const del = m.querySelector("#atDel");
  if (del) del.onclick = async () => { if (confirm("Delete this atom?") && await rbDo(() => api("/platform/capabilities/" + encodeURIComponent(key), "DELETE", {}), "Atom deleted")) done(); };
}

/* ---------------- presets, and the same change for many stores ---------------- */
async function vPresets() {
  const { presets } = await api("/platform/presets"), write = rbCanWrite("presets");
  const rows = presets.map(p => `<tr data-find="${esc([p.key, p.label, p.description].join(" "))}"><td><b>${esc(p.label)}</b><br><code>${esc(p.key)}</code></td><td class="p-tag">${esc(p.description || "")}</td>
      <td class="num">${Object.keys(p.capabilities || {}).length}</td><td>${(p.universes || []).map(u => `<span class="p-tag">${esc(u)}</span>`).join(" ") || "—"}</td>
      <td style="white-space:nowrap">${write ? `<button class="p-btn sm" data-presetopen="${esc(p.key)}">Edit</button> <button class="p-btn sm" data-presetbulk="${esc(p.key)}">Apply to stores…</button> <button class="p-btn sm danger" data-presetdel="${esc(p.key)}">✕</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="5" class="p-empty">No presets yet.</td></tr>';
  return rbTitle("🧬", "Capability Presets", "A preset is a named set of capabilities. Apply one to a store, or to many at once.")
    + `<div class="p-panel" data-rbscope><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><span class="p-tag">${presets.length} presets</span>${rbSearch("Search presets…")}
      ${write ? '<button class="p-btn sm primary" id="presetNew">＋ New preset</button>' : ""}
      <button class="p-btn sm" data-capfile="presets">⇩ Export presets</button><button class="p-btn sm" data-capfile="stores">⇩ Export store configurations</button>
      ${write ? '<button class="p-btn sm" id="capImport">⇪ Import file…</button>' : ""}</div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Preset</th><th>Description</th><th class="num">Atoms</th><th>Universes</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function wirePresets() {
  $$("[data-presetopen]").forEach(b => b.onclick = () => rbDo(() => presetEditor(b.dataset.presetopen)));
  $$("[data-presetbulk]").forEach(b => b.onclick = () => rbDo(() => presetBulk(b.dataset.presetbulk)));
  $$("[data-presetdel]").forEach(b => b.onclick = async () => { if (confirm("Delete this preset? Stores keep the capabilities it gave them.") && await rbDo(() => api("/platform/presets/" + encodeURIComponent(b.dataset.presetdel), "DELETE", {}), "Preset deleted")) render(); });
  const n = $("#presetNew"); if (n) n.onclick = () => rbDo(() => presetEditor(null));
  $$("[data-capfile]").forEach(b => b.onclick = () => rbDo(() => gDownload("/api/platform/capabilities/" + (b.dataset.capfile === "presets" ? "presets/export" : "export"), "capability-" + b.dataset.capfile + ".json"), "Exported"));
  const i = $("#capImport"); if (i) i.onclick = capabilityImport;
}
async function presetEditor(key) {
  const [{ presets }, { capabilities }] = await Promise.all([api("/platform/presets"), api("/platform/capabilities")]);
  const p = key ? presets.find(x => x.key === key) : { key: "", label: "", capabilities: {} };
  if (!p) throw new Error("Preset not found");
  const m = modal(`${rbHead(key ? p.label : "New preset")}<div class="p-form">
      <label><span>Key</span><input id="psKey" value="${esc(p.key)}" ${key ? "disabled" : ""}></label><label><span>Label</span><input id="psLabel" value="${esc(p.label)}"></label>
      <label><span>Description</span><input id="psDesc" value="${esc(p.description || "")}"></label><label><span>Universes a new store opens with</span><input id="psUv" value="${esc((p.universes || []).join(", "))}"></label></div>
    <div data-rbscope><div style="display:flex;margin:10px 0">${rbSearch("Search atoms…")}</div><div style="max-height:40vh;overflow:auto">
      ${capabilities.map(c => { const e = p.capabilities[c.key]; return `<div data-find="${esc(c.key + " " + c.label + " " + c.domain)}" style="display:flex;gap:8px;align-items:center;margin:4px 0"><label style="flex:1"><input type="checkbox" data-pscap="${esc(c.key)}" ${e && e.enabled !== false ? "checked" : ""}> ${esc(c.label)} <span class="p-tag">${esc(c.domain)}</span></label>
        <input data-psparams="${esc(c.key)}" value="${esc(e && Object.keys(e.params || {}).length ? JSON.stringify(e.params) : "")}" placeholder="{}" title="Parameters, as JSON" style="flex:1;font-family:monospace;font-size:11px"></div>`; }).join("")}</div></div>
    <div style="margin-top:12px"><button class="p-btn primary" id="psSave">Save preset</button></div>`);
  m.querySelector("#psSave").onclick = async () => {
    const caps = {};
    for (const c of m.querySelectorAll("[data-pscap]")) {
      const k = c.dataset.pscap, was = p.capabilities[k];
      if (!c.checked && !(was && was.enabled === false)) continue;      /* an atom the preset switches OFF stays so */
      const raw = [...m.querySelectorAll("[data-psparams]")].find(x => x.dataset.psparams === k).value.trim();
      let params = {}; if (raw) try { params = JSON.parse(raw); } catch (e) { return toast(k + ": parameters must be valid JSON", "error"); }
      caps[k] = { enabled: c.checked, params };
    }
    const body = { key: m.querySelector("#psKey").value.trim(), label: m.querySelector("#psLabel").value.trim(), description: m.querySelector("#psDesc").value.trim(), capabilities: caps, universes: m.querySelector("#psUv").value.split(",").map(x => x.trim()).filter(Boolean) };
    const check = await api("/capabilities/preset/validate", "POST", { capabilities: caps }).catch(e => ({ valid: false, error: e.message }));
    if (!check.valid && !confirm("This preset leaves out capabilities its atoms need, or its dependencies form a loop. Save it anyway?")) return;
    if (await rbDo(() => api("/platform/presets", "POST", body), "Preset saved")) { m.innerHTML = ""; render(); }
  };
}
async function presetBulk(key) {
  const { tenants } = await api("/platform/tenants");
  const m = modal(`${rbHead("Apply " + key + " to stores")}<div data-rbscope><div style="display:flex;margin-bottom:8px">${rbSearch("Search stores…")}</div>
    <div style="max-height:40vh;overflow:auto">${tenants.map(t => `<label data-find="${esc(t.name + " " + t.slug)}" style="display:block;margin:4px 0"><input type="checkbox" data-bulkstore="${t.id}"> ${esc(t.name)} <span class="p-tag">${esc(t.slug)}</span></label>`).join("")}</div></div>
    <label class="p-form"><span>Note for the version history</span><input id="bulkNote"></label>
    <button class="p-btn primary" id="bulkGo" style="margin-top:12px">Apply</button><div id="bulkOut"></div>`);
  m.querySelector("#bulkGo").onclick = () => rbDo(async () => {
    const tenantIds = [...m.querySelectorAll("[data-bulkstore]")].filter(x => x.checked).map(x => Number(x.dataset.bulkstore));
    if (!tenantIds.length) throw new Error("Pick at least one store");
    m.querySelector("#bulkOut").innerHTML = rbOutcome(await api("/platform/capabilities/bulk-apply-preset", "POST", { tenantIds, presetKey: key, notes: m.querySelector("#bulkNote").value.trim() }));
  });
}
const rbOutcome = r => `<p class="p-tag">✅ ${r.succeeded.length} done${r.failed.length ? " · ⚠️ " + r.failed.length + " refused" : ""}</p>${r.failed.map(f => `<p class="p-tag">${esc(f.tenantId != null ? f.tenantId : f.key)}: ${esc(f.error)}</p>`).join("")}`;
/* one import for both files: the file says which it is */
function capabilityImport() {
  const m = modal(`${rbHead("Import capabilities")}<div class="p-form"><label><span>File exported from this screen</span><input type="file" id="ciFile" accept=".json,application/json"></label>
    <label><span>Or paste it</span><textarea id="ciText" rows="6" style="font-family:monospace"></textarea></label>
    <label><span>How</span><select id="ciMode">${[["merge", "Add to what is there"], ["replace", "Replace what is there", true]].map(([k, l, clears]) => `<option value="${k}" ${clears ? "data-clears" : ""}>${l}</option>`).join("")}</select></label></div>
    <button class="p-btn primary" id="ciGo" style="margin-top:12px">Import</button><div id="ciOut"></div>`);
  m.querySelector("#ciFile").onchange = async e => { if (e.target.files[0]) m.querySelector("#ciText").value = await e.target.files[0].text(); };
  m.querySelector("#ciGo").onclick = () => rbDo(async () => {
    let d; try { d = JSON.parse(m.querySelector("#ciText").value); } catch (e) { throw new Error("That is not a JSON file"); }
    const mode = m.querySelector("#ciMode").value;
    if (m.querySelector("#ciMode").selectedOptions[0].hasAttribute("data-clears") && !confirm("Replace removes what the file does not name. Continue?")) return;
    const r = Array.isArray(d.presets) ? await api("/platform/capabilities/presets/import", "POST", { presetData: d, options: { mode } })
      : await api("/platform/capabilities/import", "POST", { imports: (d.succeeded || []).map(c => ({ tenantId: c.tenantId, config: c })), options: { mode } });
    m.querySelector("#ciOut").innerHTML = rbOutcome(r);
  });
}

/* ---------------- kernel kinds ---------------- */
let rbKinds = null;
async function vKernelKinds() {
  rbKinds = await api("/platform/kernel/kinds");
  return rbTitle("🏷️", "Kernel Kinds", "What every entity may be: its attributes, its identifier schemes and the kind it extends.")
    + `<div data-rbscope><div class="p-panel" style="display:flex;gap:10px;align-items:center"><span class="p-tag">${rbKinds.kinds.length} kinds</span>${rbSearch("Search kinds…")}${rbCanWrite("kernel-kinds") ? '<button class="p-btn sm primary" id="kindNew">＋ New kind</button>' : ""}</div>
    <div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${rbKinds.kinds.map(k => `<div class="p-card" style="cursor:pointer" tabindex="0" role="button" data-kind="${esc(k.kind)}" data-find="${esc([k.kind, k.label, ...k.schemes].join(" "))}">
      <b>${esc(k.label)}</b><div><code>${esc(k.kind)}</code></div><div class="p-tag">${k.attributes.length} attributes · ${k.entities} entities${k.extends ? " · extends " + esc(k.extends) : ""}</div></div>`).join("")}</div></div>`;
}
/* a card answers the keyboard as it does the mouse */
const rbCard = (el, fn) => { el.onclick = fn; el.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } }; };
function wireKernelKinds() {
  $$("[data-kind]").forEach(c => rbCard(c, () => rbDo(() => kindView(c.dataset.kind))));
  const n = $("#kindNew"); if (n) n.onclick = () => kindEditor(null);
}
async function kindView(kind) {
  const k = await api("/platform/kernel/kinds/" + encodeURIComponent(kind)), own = new Set((k.declared.attributes || []).map(a => a.key));
  const m = modal(`${rbHead(k.label)}<p><code>${esc(k.kind)}</code> · owner ${esc(k.owner)} · ${k.lineage.map(esc).join(" → ")}</p>
    <p>Identifier schemes: ${k.schemes.map(s => `<span class="p-tag">${esc(s)}</span>`).join(" ") || "—"}</p><p>May sit under: ${k.parents.map(p => `<span class="p-tag">${esc(p)}</span>`).join(" ") || "—"}</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Attribute</th><th>Type</th><th>Required</th><th>Sensitive</th><th>Constraints</th><th>From</th></tr></thead><tbody>${k.attributes.map(a => `<tr><td>${esc(a.label)} <code>${esc(a.key)}</code></td><td>${esc(a.type)}</td><td>${a.required ? "✓" : ""}</td><td>${a.sensitive ? "✓" : ""}</td><td>${esc(Object.entries(a.constraints || {}).map(([c, v]) => c + ": " + JSON.stringify(v)).join(", "))}</td><td>${own.has(a.key) ? "this kind" : "inherited"}</td></tr>`).join("") || '<tr><td colspan="6" class="p-empty">No attributes</td></tr>'}</tbody></table></div>
    ${rbCanWrite("kernel-kinds") ? '<div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary sm" id="kindEdit">Edit kind</button><button class="p-btn sm danger" id="kindDel">Withdraw</button></div>' : ""}`);
  const ed = m.querySelector("#kindEdit"), del = m.querySelector("#kindDel");
  if (ed) ed.onclick = () => kindEditor(k.declared);
  if (del) del.onclick = async () => { if (confirm("Withdraw this kind?") && await rbDo(() => api("/platform/kernel/kinds/" + encodeURIComponent(kind), "DELETE", {}), "Kind withdrawn")) { m.innerHTML = ""; render(); } };
}
function kindEditor(d) {
  const M = rbKinds, was = d || { attributes: [] }, pick = (xs, v) => xs.map(x => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("");
  const row = a => `<tr data-krow><td><input data-k="key" value="${esc(a.key || "")}"></td><td><input data-k="label" value="${esc(a.label || "")}"></td><td><select data-k="type">${pick(M.types, a.type || "text")}</select></td>
    <td><input type="checkbox" data-k="required" ${a.required ? "checked" : ""}></td><td><input type="checkbox" data-k="sensitive" ${a.sensitive ? "checked" : ""}></td>
    <td><input data-k="constraints" value="${esc(Object.keys(a.constraints || {}).length ? JSON.stringify(a.constraints) : "")}" placeholder="{}" title="${esc(M.constraints.map(c => c.key).join(", "))}" style="font-family:monospace"></td><td><button class="p-btn sm danger" data-krm>✕</button></td></tr>`;
  const csv = v => (v || []).join(", ");
  const m = modal(`${rbHead(d ? "Edit " + d.kind : "New kind")}<div class="p-form"><label><span>Kind</span><input id="kdKind" value="${esc(was.kind || "")}" ${d ? "disabled" : ""} placeholder="commerce.widget"></label>
      <label><span>Label</span><input id="kdLabel" value="${esc(was.label || "")}"></label><label><span>Owning domain</span><select id="kdOwner">${pick(M.owners, was.owner)}</select></label>
      <label><span>Extends</span><select id="kdExt"><option value="">—</option>${pick(M.kinds.map(k => k.kind).filter(k => k !== was.kind), was.extends)}</select></label>
      <label><span>Identifier schemes</span><input id="kdSchemes" value="${esc(csv(was.schemes))}"></label><label><span>May sit under (blank: as the kind it extends)</span><input id="kdParents" value="${esc(csv(was.parents))}"></label></div>
    <div class="p-scroll-x"><table class="p-table"><thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Required</th><th>Sensitive</th><th>Constraints</th><th></th></tr></thead><tbody id="kdRows">${(was.attributes || []).map(row).join("")}</tbody></table></div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn sm" id="kdAdd">＋ Attribute</button><button class="p-btn primary" id="kdSave">Save kind</button></div>`);
  m.querySelector("#kdAdd").onclick = () => m.querySelector("#kdRows").insertAdjacentHTML("beforeend", row({}));
  m.querySelector("#kdRows").onclick = e => { const x = e.target.closest("[data-krm]"); if (x) x.closest("tr").remove(); };
  const v = id => m.querySelector(id).value.trim(), split = id => v(id).split(",").map(x => x.trim()).filter(Boolean);
  m.querySelector("#kdSave").onclick = async () => {
    const attributes = [];
    for (const tr of m.querySelectorAll("[data-krow]")) {
      const g = k => tr.querySelector(`[data-k="${k}"]`), key = g("key").value.trim(); if (!key) continue;
      let constraints = {}; try { constraints = JSON.parse(g("constraints").value.trim() || "{}"); } catch (e) { return toast(key + ": constraints must be valid JSON", "error"); }
      attributes.push({ key, label: g("label").value.trim() || key, type: g("type").value, required: g("required").checked, sensitive: g("sensitive").checked, constraints });
    }
    if (!v("#kdKind")) return toast("A kind needs a key", "error");
    const body = { label: v("#kdLabel"), owner: v("#kdOwner"), extends: v("#kdExt") || null, schemes: split("#kdSchemes"), parents: v("#kdParents") ? split("#kdParents") : null, attributes };
    if (await rbDo(() => api("/platform/kernel/kinds/" + encodeURIComponent(v("#kdKind")), "POST", body), "Kind saved")) { m.innerHTML = ""; render(); }
  };
}

/* ---------------- kernel hierarchies: opened level by level, moved by dragging ---------------- */
async function vKernelHierarchies() {
  const { hierarchies } = await api("/platform/kernel/hierarchies");
  return rbTitle("🌳", "Kernel Hierarchies", "The trees entities are placed in. Open one to browse it and move its nodes.")
    + `<div data-rbscope><div class="p-panel" style="display:flex">${rbSearch("Search hierarchies…")}</div><div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${hierarchies.map(h => `<div class="p-card" style="cursor:pointer" tabindex="0" role="button" data-hierarchy="${esc(h.hierarchy)}" data-find="${esc(h.hierarchy + " " + h.label)}">
      <b>${esc(h.label)}</b><div><code>${esc(h.hierarchy)}</code></div><div class="p-tag">${h.placements} placements · owner ${esc(h.owner)}</div></div>`).join("") || '<div class="p-empty">No hierarchies declared.</div>'}</div></div>`;
}
function wireKernelHierarchies() { $$("[data-hierarchy]").forEach(c => rbCard(c, () => rbDo(() => hierarchyView(c.dataset.hierarchy)))); }
async function hierarchyView(key) {
  const at = "/platform/kernel/hierarchies/" + encodeURIComponent(key), top = await api(at), write = rbCanWrite("kernel-hierarchies");
  const level = r => r.nodes.map(n => `<div data-node="${esc(n.uid)}" data-under="${esc(r.under || "")}" ${write ? 'draggable="true"' : ""} style="margin:2px 0 2px 16px"><button class="p-btn sm" data-expand ${n.children ? "" : "disabled"} aria-expanded="false">▸</button>
      <b>${esc(n.label)}</b> <span class="p-tag">${esc(n.kind)}${n.children ? " · " + n.children : ""}</span>${write ? ' <button class="p-btn sm" data-move>Move…</button> <button class="p-btn sm danger" data-unplace title="End this placement">✕</button>' : ""}<div data-kids></div></div>`).join("")
    + (r.total > r.nodes.length ? `<p class="p-tag">Showing ${r.nodes.length} of ${r.total}</p>` : "");
  const m = modal(`${rbHead(top.label)}<p class="p-tag"><code>${esc(key)}</code> · owner ${esc(top.owner)}</p>${write ? '<div data-top style="padding:6px;border:1px dashed var(--p-border);border-radius:8px">Top of the hierarchy — drop a node here to move it to the top</div>' : ""}
    <div id="hierTree" style="max-height:55vh;overflow:auto">${level(top) || '<div class="p-empty">No nodes in this hierarchy.</div>'}</div>
    ${write ? '<div class="p-form"><label><span>Place an entity at the top, by its uid</span><span style="display:flex;gap:6px"><input id="hierUid" style="flex:1"><button class="p-btn sm" id="hierAdd">Place</button></span></label></div>' : ""}`);
  const again = () => hierarchyView(key), tree = m.querySelector("#hierTree"); let held = null;
  const move = async (el, under) => { if (el.dataset.node !== under && await rbDo(() => api(at, "POST", { uid: el.dataset.node, from: el.dataset.under || null, under }), "Moved")) await again(); };
  tree.onclick = async e => {
    const el = e.target.closest("[data-node]"); if (!el) return;
    if (e.target.closest("[data-expand]")) {
      const b = e.target.closest("[data-expand]"), kids = el.querySelector("[data-kids]"), open = !!kids.innerHTML;
      await rbDo(async () => { kids.innerHTML = open ? "" : level(await api(at + "?under=" + encodeURIComponent(el.dataset.node))); b.textContent = open ? "▸" : "▾"; b.setAttribute("aria-expanded", String(!open)); });
    } else if (e.target.closest("[data-move]")) { const to = prompt("Move under which uid? Leave blank for the top."); if (to !== null) await move(el, to.trim() || null); }
    else if (e.target.closest("[data-unplace]") && confirm("End this placement?") && await rbDo(() => api(at, "DELETE", { uid: el.dataset.node, under: el.dataset.under || null }), "Placement ended")) await again();
  };
  if (!write) return;
  tree.ondragstart = e => { held = e.target.closest("[data-node]"); };
  m.ondragover = e => { if (held && e.target.closest("[data-node],[data-top]")) e.preventDefault(); };
  m.ondrop = async e => { const to = e.target.closest("[data-node],[data-top]"), el = held; held = null; if (!el || !to) return; e.preventDefault(); if (!el.contains(to)) await move(el, to.dataset.node || null); };
  m.querySelector("#hierAdd").onclick = async () => { if (await rbDo(() => api(at, "POST", { uid: m.querySelector("#hierUid").value.trim() }), "Placed")) await again(); };
}

/* ---------------- identifier schemes ---------------- */
let rbRules = [];
async function vKernelIdentifiers() {
  const r = await api("/platform/kernel/identifiers"); rbRules = r.checkRules;
  return rbTitle("🔢", "Identifier Schemes", "The codes entities are known by, and how each is checked. Open one to test a value.")
    + `<div data-rbscope><div class="p-panel" style="display:flex;gap:10px;align-items:center"><span class="p-tag">${r.schemes.length} schemes</span>${rbSearch("Search schemes…")}${rbCanWrite("kernel-identifiers") ? '<button class="p-btn sm primary" id="schemeNew">＋ New scheme</button>' : ""}</div>
    <div class="p-panel" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${r.schemes.map(s => `<div class="p-card" style="cursor:pointer" tabindex="0" role="button" data-scheme="${esc(s.key)}" data-find="${esc([s.key, s.title, s.authority].join(" "))}"><b>${esc(s.title || s.key)}</b><div><code>${esc(s.key)}</code></div>
      <div class="p-tag">${esc([s.check, s.authority].filter(Boolean).join(" · "))}</div></div>`).join("")}</div></div>`;
}
function wireKernelIdentifiers() {
  $$("[data-scheme]").forEach(c => rbCard(c, () => rbDo(() => schemeView(c.dataset.scheme))));
  const n = $("#schemeNew"); if (n) n.onclick = () => rbDo(() => schemeView(null));
}
async function schemeView(key) {
  const s = key ? await api("/platform/kernel/identifiers/" + encodeURIComponent(key)) : {}, write = rbCanWrite("kernel-identifiers"), off = write ? "" : "disabled";
  const m = modal(`${rbHead(key ? s.title || key : "New identifier scheme")}
    ${key ? '<div class="p-form"><label><span>Test a value</span><span style="display:flex;gap:6px"><input id="identTest" style="flex:1"><button class="p-btn sm primary" id="identTestBtn">Check</button></span></label><p id="identResult" class="p-tag" role="status"></p></div>' : ""}
    <div class="p-form"><label><span>Key</span><input id="idKey" value="${esc(key || "")}" ${key ? "disabled" : ""}></label><label><span>Title</span><input id="idTitle" value="${esc(s.title || "")}" ${off}></label>
      <label><span>Pattern</span><input id="idPattern" value="${esc(s.pattern || "")}" ${off} style="font-family:monospace"></label>
      <label><span>Check rule</span><select id="idCheck" ${off}><option value="">None</option>${rbRules.map(r => `<option value="${esc(r.key)}" ${s.check === r.key ? "selected" : ""}>${esc(r.label)}</option>`).join("")}</select></label>
      <label><span>Authority</span><input id="idAuth" value="${esc(s.authority || "")}" ${off}></label></div>
    ${write ? '<button class="p-btn primary" id="idSave" style="margin-top:12px">Save scheme</button>' : ""}`);
  const v = id => m.querySelector(id).value.trim(), t = m.querySelector("#identTestBtn"), sv = m.querySelector("#idSave");
  if (t) t.onclick = () => rbDo(async () => { const r = await api("/platform/kernel/identifiers/test", "POST", { scheme: key, value: v("#identTest") }); m.querySelector("#identResult").textContent = r.valid ? "✅ Valid" : "❌ " + r.error; });
  if (sv) sv.onclick = async () => {
    if (!v("#idKey")) return toast("A scheme needs a key", "error");
    if (await rbDo(() => api("/platform/kernel/identifiers/" + encodeURIComponent(v("#idKey")), "POST", { title: v("#idTitle"), pattern: v("#idPattern"), check: v("#idCheck"), authority: v("#idAuth") }), "Scheme saved")) { m.innerHTML = ""; render(); }
  };
}
