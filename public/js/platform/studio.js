/* LUXORA Platform — Data Studio: ask any dataset a question, see how the types refer to each
   other, import with a check first, compare two stores' definitions, and read what a record said
   at any time. The engine is lib/studio.js. */
"use strict";
const ST = { tab: "query", entity: "", tenant: "", any: false, conditions: [], sort: "", desc: false, offset: 0, meta: null, fields: [], run: false };
const stKept = ["entity", "tenant", "any", "conditions", "sort", "desc"];
const stTabs = [["query", "🔎 Query"], ["graph", "🕸️ Diagram"], ["import", "⇪ Import"], ["diff", "⚖️ Compare"]];
const stStores = (cur, none) => `<option value="">${esc(none)}</option>${ST.meta.stores.map(t => `<option value="${t.id}" ${String(cur) === String(t.id) ? "selected" : ""}>${esc(t.name)}</option>`).join("")}`;
/* thousands of datasets: typed and completed, not scrolled */
const stPick = id => `<input id="${id}" list="stSets" value="${esc(ST.entity)}" placeholder="Type to find a dataset" autocomplete="off"><datalist id="stSets">${ST.meta.datasets.map(d => `<option value="${esc(d.key)}">${esc(d.label)}</option>`).join("")}</datalist>`;

async function vStudio(preset) {
  ST.meta = await api("/platform/studio/datasets");
  const shared = new URLSearchParams(location.search).get("studio");
  if (shared) {
    try { const q = JSON.parse(shared); for (const k of stKept) if (k in q) ST[k] = q[k]; ST.conditions = Array.isArray(ST.conditions) ? ST.conditions : []; ST.tab = "query"; ST.run = true; }
    catch (e) { toast("That shared link is not complete", "error"); }
    stAddress(false);
  }
  if (preset) { Object.assign(ST, { tab: "query", entity: preset, tenant: "", conditions: [], sort: "", offset: 0, run: true }); }
  if (!ST.meta.datasets.some(d => d.key === ST.entity)) Object.assign(ST, { entity: (ST.meta.datasets[0] || {}).key || "", conditions: [], sort: "" });
  return rbTitle("🛠️", "Data Studio", "Ask any dataset a question, see how the types refer to each other, import with a check first, and compare definitions.")
    + `<div class="p-panel" role="tablist" style="display:flex;gap:6px;flex-wrap:wrap">${stTabs.map(([k, l]) => `<button class="p-btn sm ${ST.tab === k ? "primary" : ""}" role="tab" aria-selected="${ST.tab === k}" data-sttab="${k}">${l}</button>`).join("")}</div><div id="stBody"></div>`;
}
/* the query in the address, so the page itself is the link; or taken out of it */
function stAddress(on) {
  const u = new URL(location.href);
  if (on) { u.searchParams.set("view", "studio"); u.searchParams.set("studio", JSON.stringify(Object.fromEntries(stKept.map(k => [k, ST[k]])))); } else u.searchParams.delete("studio");
  history.replaceState(null, "", u);
  return u.href;
}
function wireStudio() {
  $$("[data-sttab]").forEach(b => b.onclick = () => { ST.tab = b.dataset.sttab; $$("[data-sttab]").forEach(x => { const on = x === b; x.classList.toggle("primary", on); x.setAttribute("aria-selected", String(on)); }); stOpen(); });
  return stOpen();
}
const stOpen = () => rbDo(() => ({ query: stQueryTab, graph: stGraphTab, import: stImportTab, diff: stDiffTab })[ST.tab]());

/* ---------------- query ---------------- */
async function stQueryTab() {
  ST.fields = ST.entity ? (await api(`/platform/studio/fields/${encodeURIComponent(ST.entity)}?tenant_id=${ST.tenant}`)).fields : [];
  const saved = ST.meta.queries;
  $("#stBody").innerHTML = `<div class="p-panel"><div class="p-form">
      <label><span>Dataset</span>${stPick("stEntity")}</label><label><span>Store</span><select id="stTenant">${stStores(ST.tenant, "All stores")}</select></label></div>
    <div id="stConds" style="margin:10px 0"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="p-btn sm" id="stAdd">＋ Condition</button>
      <label>Match <select id="stAny"><option value="">all of them</option><option value="1" ${ST.any ? "selected" : ""}>any of them</option></select></label>
      <label>Sort by <select id="stSort"><option value="">—</option>${ST.fields.map(f => `<option value="${esc(f.key)}" ${ST.sort === f.key ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
      <label><input type="checkbox" id="stDesc" ${ST.desc ? "checked" : ""}> highest first</label>
      <button class="p-btn primary" id="stRun">Run</button><button class="p-btn sm" id="stLink">🔗 Copy link</button>${rbCanWrite("studio") ? '<button class="p-btn sm" id="stSave">💾 Save</button>' : ""}</div>
    ${saved.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px"><span class="p-tag">Saved queries</span>${saved.map(q => `<span><button class="p-btn sm" data-stsaved="${esc(q.id)}">${esc(q.name)}</button>${rbCanWrite("studio") ? `<button class="p-btn sm danger" data-stdrop="${esc(q.id)}" title="Remove this saved query">✕</button>` : ""}</span>`).join("")}</div>` : ""}</div><div id="stOut"></div>`;
  stConditions();
  const reset = patch => { Object.assign(ST, { conditions: [], sort: "", offset: 0 }, patch); return stOpen(); };
  $("#stEntity").onchange = e => { const k = e.target.value.trim(); if (ST.meta.datasets.some(d => d.key === k)) reset({ entity: k }); else toast("No dataset is called " + k, "error"); };
  $("#stTenant").onchange = e => reset({ tenant: e.target.value });
  $("#stAdd").onclick = () => { const f = ST.fields[0]; if (f) { ST.conditions.push({ field: f.key, op: f.operators[0], value: "" }); stConditions(); } };
  $("#stAny").onchange = e => { ST.any = !!e.target.value; };
  $("#stSort").onchange = e => { ST.sort = e.target.value; };
  $("#stDesc").onchange = e => { ST.desc = e.target.checked; };
  $("#stRun").onclick = () => { ST.offset = 0; return rbDo(stRun); };
  $("#stLink").onclick = () => rbDo(async () => { await navigator.clipboard.writeText(stAddress(true)); }, "Link copied. Whoever opens it sees only what their own role allows");
  const sv = $("#stSave"); if (sv) sv.onclick = async () => { const name = prompt("Name this query"); if (name && await rbDo(() => api("/platform/studio/queries", "POST", { ...stSpec(), name, entity: ST.entity }), "Query saved")) await stReload(); };
  $$("[data-stsaved]").forEach(b => b.onclick = () => { const q = saved.find(x => x.id === b.dataset.stsaved); ST.run = true; return reset({ entity: q.entity, tenant: q.tenant_id || "", any: q.any, conditions: q.conditions.map(c => ({ ...c })), sort: q.sort || "", desc: q.desc }); });
  $$("[data-stdrop]").forEach(b => b.onclick = async () => { if (confirm("Remove this saved query for everyone?") && await rbDo(() => api("/platform/studio/queries/" + b.dataset.stdrop, "DELETE", {}), "Query removed")) await stReload(); });
  if (ST.run) { ST.run = false; await stRun(); }
}
async function stReload() { ST.meta = await api("/platform/studio/datasets"); await stOpen(); }
function stConditions() {
  const by = new Map(ST.fields.map(f => [f.key, f])), ops = new Map(ST.meta.operators.map(o => [o.key, o]));
  $("#stConds").innerHTML = ST.conditions.map((c, i) => {
    const f = by.get(c.field) || { operators: [] }, o = ops.get(c.op) || {}, value = v => `<option ${String(c.value) === String(v) ? "selected" : ""}>${esc(v)}</option>`;
    const input = o.bare ? "" : f.type === "bool" ? `<select data-c="value" aria-label="Value" style="width:auto;flex:1 1 160px"><option value="">—</option><option value="1" ${c.value === "1" ? "selected" : ""}>Yes</option><option value="0" ${c.value === "0" ? "selected" : ""}>No</option></select>`
      : f.choices && /^is(_not)?$/.test(c.op) ? `<select data-c="value" aria-label="Value" style="width:auto;flex:1 1 160px"><option value="">—</option>${f.choices.map(value).join("")}</select>` : `<input data-c="value" style="width:auto;flex:1 1 160px" aria-label="Value" value="${esc(c.value == null ? "" : c.value)}">`;
    return `<div data-cond="${i}" style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0"><select data-c="field" style="width:auto;flex:1 1 180px" aria-label="Field">${ST.fields.map(x => `<option value="${esc(x.key)}" ${x.key === c.field ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>
      <select data-c="op" style="width:auto;flex:1 1 140px" aria-label="Comparison">${f.operators.map(k => `<option value="${k}" ${k === c.op ? "selected" : ""}>${esc(ops.get(k).label)}</option>`).join("")}</select>${input}<button class="p-btn sm danger" data-condrm title="Remove this condition">✕</button></div>`;
  }).join("") || '<p class="p-tag">No conditions: every record is answered.</p>';
  $("#stConds").onchange = e => {
    const el = e.target.closest("[data-cond]"), k = e.target.dataset.c; if (!el || !k) return;
    const c = ST.conditions[Number(el.dataset.cond)]; c[k] = e.target.value;
    if (k === "field") { const f = by.get(c.field); if (!f.operators.includes(c.op)) c.op = f.operators[0]; c.value = ""; }
    if (k !== "value") stConditions();
  };
  $("#stConds").onclick = e => { if (e.target.closest("[data-condrm]")) { ST.conditions.splice(Number(e.target.closest("[data-cond]").dataset.cond), 1); stConditions(); } };
}
const stSpec = () => ({ tenant_id: ST.tenant || null, any: ST.any, conditions: ST.conditions, sort: ST.sort || null, desc: ST.desc });
async function stRun() {
  const size = 50, r = await api("/platform/studio/query/" + encodeURIComponent(ST.entity), "POST", { ...stSpec(), offset: ST.offset, limit: size });
  const listed = ST.fields.filter(f => f.list), cols = (listed.length ? listed : ST.fields).slice(0, 10), stores = new Map(ST.meta.stores.map(t => [t.id, t.name])), scoped = r.rows.some(x => x.tenant_id != null);
  $("#stOut").innerHTML = `<div class="p-panel"><p class="p-tag" role="status">${r.total} of ${r.read} records match${r.whole ? "" : " so far. The dataset is larger than one query reads, so narrow it to a store"}</p>
    <div class="p-scroll-x"><table class="p-table"><thead><tr>${scoped ? "<th>Store</th>" : ""}${cols.map(f => `<th>${esc(f.label)}</th>`).join("")}<th></th></tr></thead><tbody>${r.rows.map((x, i) => `<tr>${scoped ? `<td>${esc(stores.get(x.tenant_id) || "Platform")}</td>` : ""}${cols.map(f => `<td>${esc(x[f.key] == null ? "" : typeof x[f.key] === "object" ? JSON.stringify(x[f.key]).slice(0, 80) : String(x[f.key]).slice(0, 80))}</td>`).join("")}<td><button class="p-btn sm" data-sttime="${i}">🕐 History</button></td></tr>`).join("") || `<tr><td colspan="${cols.length + 2}" class="p-empty">Nothing matches.</td></tr>`}</tbody></table></div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="p-btn sm" id="stPrev" ${ST.offset ? "" : "disabled"}>← Previous</button><button class="p-btn sm" id="stNext" ${ST.offset + size < r.total ? "" : "disabled"}>Next →</button></div></div>`;
  $("#stPrev").onclick = () => { ST.offset = Math.max(0, ST.offset - size); return rbDo(stRun); };
  $("#stNext").onclick = () => { ST.offset += size; return rbDo(stRun); };
  $$("[data-sttime]").forEach(b => b.onclick = () => { const x = r.rows[Number(b.dataset.sttime)]; return rbDo(() => stTimeline(ST.entity, x.id != null ? x.id : x[ST.fields[0].key], x.tenant_id)); });
}

/* ---------------- what a record said, and when ---------------- */
async function stTimeline(key, id, tenantId) {
  const t = await api(`/platform/studio/timeline/${encodeURIComponent(key)}/${encodeURIComponent(id)}?tenant_id=${tenantId || ""}`);
  const two = t.times === 2, stamps = f => [...new Set(t.versions.map(f).filter(Boolean))].sort();
  const rec = stamps(v => v.recordedFrom), val = two ? stamps(v => v.validFrom) : [], when = x => x ? new Date(/[TZ]/.test(x) ? x : x.replace(" ", "T") + "Z").toLocaleString() : "now";
  if (!t.versions.length) return modal(`${rbHead(key + " · " + id)}<p class="p-empty">No edit of this record has been recorded.</p>`);
  const slider = (n, label, xs) => `<label style="display:block;margin:8px 0"><span>${label}: <b id="${n}At"></b></span><input type="range" id="${n}" min="0" max="${xs.length - 1}" value="${xs.length - 1}" style="width:100%" ${xs.length < 2 ? "disabled" : ""}></label>`;
  const m = modal(`${rbHead(key + " · " + id)}<p class="p-tag">${two ? "This record is kept in two times: when a fact was true, and when the platform came to know it." : "Built from the audit trail: each edit adds what it said. Values never edited are not shown."}</p>
    ${two ? slider("tlVal", "True on", val) : ""}${slider("tlRec", "As the platform knew it on", rec)}<div id="tlNow"></div>
    <h4>Every version</h4><div class="p-scroll-x" style="max-height:30vh;overflow:auto"><table class="p-table"><thead><tr>${two ? "<th>True from</th><th>True until</th>" : ""}<th>Recorded</th><th>${two ? "Replaced" : "Edit"}</th></tr></thead><tbody>${t.versions.slice().reverse().map(v => `<tr>${two ? `<td>${esc(when(v.validFrom))}</td><td>${v.validTo ? esc(when(v.validTo)) : "—"}</td>` : ""}<td>${esc(when(v.recordedFrom))}</td><td>${two ? (v.recordedTo ? esc(when(v.recordedTo)) : "—") : esc([v.action, v.by, v.changed.join(", ")].filter(Boolean).join(" · "))}</td></tr>`).join("")}</tbody></table></div>`);
  const draw = () => {
    const R = rec[Number(m.querySelector("#tlRec").value)], V = two ? val[Number(m.querySelector("#tlVal").value)] : null;
    m.querySelector("#tlRecAt").textContent = when(R); if (two) m.querySelector("#tlValAt").textContent = when(V);
    const known = t.versions.filter(v => v.recordedFrom <= R && (!v.recordedTo || v.recordedTo > R) && (!two || (v.validFrom <= V && (!v.validTo || v.validTo > V)))), v = known[known.length - 1], was = v && t.versions[t.versions.indexOf(v) - 1];
    const show = x => x == null ? "—" : typeof x === "object" ? JSON.stringify(x) : String(x);
    m.querySelector("#tlNow").innerHTML = v ? `<div class="p-scroll-x"><table class="p-table"><tbody>${t.fields.filter(f => f.key in v.values).map(f => { const diff = was && show(was.values[f.key]) !== show(v.values[f.key]); return `<tr><td>${esc(f.label)}</td><td>${diff ? `<s class="p-tag">${esc(show(was.values[f.key]))}</s> → <b>${esc(show(v.values[f.key]))}</b>` : esc(show(v.values[f.key]))}</td></tr>`; }).join("")}</tbody></table></div>` : '<p class="p-empty">The platform held nothing for that moment.</p>';
  };
  m.querySelectorAll("input[type=range]").forEach(x => { x.oninput = draw; }); draw();
}

/* ---------------- diagram ---------------- */
/* places linked types near each other: links pull, everything else pushes. Same input, same picture */
function stLayout(nodes, edges, w, h) {
  const at = new Map(nodes.map((n, i) => { const a = i * 2.399963, r = 60 * Math.sqrt(i + 1); return [n.key, { x: r * Math.cos(a), y: r * Math.sin(a) }]; })), P2 = [...at.values()];
  for (let step = 0, heat = 40; step < 260; step++, heat *= 0.985) {
    const move = new Map(P2.map(p => [p, [0, 0]]));
    for (let i = 0; i < P2.length; i++) for (let j = i + 1; j < P2.length; j++) { const a = P2[i], b = P2[j], dx = a.x - b.x || 0.1, dy = a.y - b.y || 0.1, d2 = dx * dx + dy * dy, f = 11000 / d2, ma = move.get(a), mb = move.get(b); ma[0] += dx * f / 100; ma[1] += dy * f / 100; mb[0] -= dx * f / 100; mb[1] -= dy * f / 100; }
    for (const e of edges) { const a = at.get(e.from), b = at.get(e.to); if (a === b) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 80) * 0.06, ma = move.get(a), mb = move.get(b); ma[0] += dx / d * f; ma[1] += dy / d * f; mb[0] -= dx / d * f; mb[1] -= dy / d * f; }
    for (const [p, m] of move) { const mx = m[0] - p.x * 0.02, my = m[1] - p.y * 0.02, l = Math.hypot(mx, my) || 1, k = Math.min(l, heat) / l; p.x += mx * k; p.y += my * k; }
  }
  /* the picture is wider than tall, and so is each box: spread sideways, then part what overlaps */
  for (const p of P2) p.x *= 2;
  for (let step = 0, hit = true; step < 200 && hit; step++) {
    hit = false;
    for (let i = 0; i < P2.length; i++) for (let j = i + 1; j < P2.length; j++) {
      const a = P2[i], b = P2[j], ox = w + 12 - Math.abs(a.x - b.x), oy = h + 12 - Math.abs(a.y - b.y); if (ox <= 0 || oy <= 0) continue;
      hit = true; if (ox < oy) { const d = (a.x < b.x ? -ox : ox) / 2; a.x += d; b.x -= d; } else { const d = (a.y < b.y ? -oy : oy) / 2; a.y += d; b.y -= d; }
    }
  }
  return at;
}
async function stGraphTab() {
  const g = await api("/platform/studio/graph?tenant_id=" + ST.tenant), W = 150, H = 34, at = stLayout(g.nodes, g.edges, W, H);
  const line = e => { const a = at.get(e.from), b = at.get(e.to); return e.from === e.to ? `M${a.x + W / 2} ${a.y - 6}c40 -30 40 40 0 14` : `M${a.x} ${a.y}L${b.x} ${b.y}`; };
  $("#stBody").innerHTML = `<div class="p-panel"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select id="stTenant" aria-label="Store">${stStores(ST.tenant, "Platform definitions")}</select><input id="erFind" class="p-search" placeholder="Find a type…" style="flex:1;min-width:200px">
      <button class="p-btn sm" data-erzoom="0.8" aria-label="Zoom out">−</button><button class="p-btn sm" data-erzoom="1.25" aria-label="Zoom in">＋</button><button class="p-btn sm" id="erFit">Fit</button></div>
    <p class="p-tag">${g.nodes.length} types refer to each other through ${g.edges.length} fields. The other ${g.total - g.nodes.length} stand alone and are left out. Drag to move, scroll to zoom, pick a type to follow its links.</p>
    <svg id="erSvg" role="img" aria-label="How the types refer to each other" style="width:100%;height:62vh;border:1px solid var(--p-border);border-radius:8px;touch-action:none;cursor:grab"><defs><marker id="erTip" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="var(--p-muted)"/></marker></defs>
      <g id="erWorld">${g.edges.map((e, i) => `<path data-eredge="${i}" d="${line(e)}" fill="none" vector-effect="non-scaling-stroke" stroke="var(--p-muted)" stroke-opacity=".6" stroke-width="${e.required ? 2 : 1}"><title>${esc(e.from + "." + e.field + " → " + e.to)}</title></path>`).join("")}
      ${g.nodes.map(n => { const p = at.get(n.key); return `<g data-ernode="${esc(n.key)}" tabindex="0" role="button" aria-label="${esc(n.label)}" transform="translate(${p.x - W / 2} ${p.y - H / 2})" style="cursor:pointer"><rect width="${W}" height="${H}" rx="7" vector-effect="non-scaling-stroke" fill="var(--p-surface)" stroke="${n.extended ? "var(--p-accent)" : "var(--p-muted)"}"/><text x="8" y="21" font-size="14" fill="var(--p-text)">${esc((n.icon + " " + n.label).trim().slice(0, 18))}</text></g>`; }).join("")}</g></svg><div id="erInfo" aria-live="polite"></div></div>`;
  const svg = $("#erSvg"), world = $("#erWorld"), V = { x: 0, y: 0, k: 1 }, box = () => ({ w: svg.clientWidth || 900, h: svg.clientHeight || 500 });
  const put = () => world.setAttribute("transform", `translate(${V.x} ${V.y}) scale(${V.k})`);
  const zoom = (by, cx, cy) => { const k = Math.min(4, Math.max(0.1, V.k * by)); V.x = cx - (cx - V.x) * k / V.k; V.y = cy - (cy - V.y) * k / V.k; V.k = k; put(); };
  const fit = keys => { const P2 = [...at].filter(([k]) => !keys || keys.has(k)).map(([, p]) => p); if (!P2.length) return; const xs = P2.map(p => p.x), ys = P2.map(p => p.y), x0 = Math.min(...xs) - W * 0.6, x1 = Math.max(...xs) + W * 0.6, y0 = Math.min(...ys) - H, y1 = Math.max(...ys) + H, b = box(); V.k = Math.min(1.6, b.w / (x1 - x0), b.h / (y1 - y0)); V.x = b.w / 2 - (x0 + x1) / 2 * V.k; V.y = b.h / 2 - (y0 + y1) / 2 * V.k; put(); };
  /* lights the types given and the links between them; none given lights everything */
  const light = keys => { $$("[data-ernode]").forEach(n => { n.style.opacity = !keys || keys.has(n.dataset.ernode) ? 1 : 0.15; }); $$("[data-eredge]").forEach(p => { const e = g.edges[Number(p.dataset.eredge)]; p.style.opacity = !keys || (keys.has(e.from) && keys.has(e.to)) ? 1 : 0.06; }); };
  const pick = key => {
    const out = g.edges.filter(e => e.from === key), into = g.edges.filter(e => e.to === key), near = new Set([key, ...out.map(e => e.to), ...into.map(e => e.from)]), n = g.nodes.find(x => x.key === key);
    light(near); fit(near);
    $("#erInfo").innerHTML = `<h3>${esc(n.label)} <code>${esc(key)}</code></h3><p>${n.fields} fields${n.extended ? ` · ${n.extended} added by an extension` : ""}</p><p>Refers to: ${out.map(e => `<span class="p-tag">${esc(e.label)} → ${esc(e.to)}</span>`).join(" ") || "—"}</p><p>Referred to by: ${into.map(e => `<span class="p-tag">${esc(e.from)}.${esc(e.field)}</span>`).join(" ") || "—"}</p><button class="p-btn sm" id="erQuery">🔎 Query its records</button>`;
    $("#erQuery").onclick = () => { Object.assign(ST, { entity: key, conditions: [], sort: "", offset: 0, run: true }); document.querySelector('[data-sttab="query"]').click(); };
  };
  let hold = null, moved = false;
  svg.onpointerdown = e => { hold = { x: e.clientX - V.x, y: e.clientY - V.y, ox: e.clientX, oy: e.clientY }; moved = false; };
  svg.onpointermove = e => { if (!hold) return; if (Math.hypot(e.clientX - hold.ox, e.clientY - hold.oy) > 4) moved = true; if (moved) { V.x = e.clientX - hold.x; V.y = e.clientY - hold.y; put(); } };
  svg.onpointerup = svg.onpointerleave = () => { hold = null; };
  svg.onwheel = e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top); };
  svg.onclick = e => { if (moved) return; const n = e.target.closest("[data-ernode]"); if (n) pick(n.dataset.ernode); else { light(null); $("#erInfo").innerHTML = ""; } };
  svg.onkeydown = e => { const n = e.target.closest("[data-ernode]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(n.dataset.ernode); } };
  $$("[data-erzoom]").forEach(b => b.onclick = () => zoom(Number(b.dataset.erzoom), box().w / 2, box().h / 2));
  $("#erFit").onclick = () => { light(null); fit(); };
  $("#erFind").oninput = e => { const q = e.target.value.trim().toLowerCase(), hit = new Set(g.nodes.filter(n => (n.key + " " + n.label).toLowerCase().includes(q)).map(n => n.key)); light(q ? hit : null); if (q && hit.size) fit(hit); };
  $("#stTenant").onchange = e => { ST.tenant = e.target.value; return stOpen(); };
  fit();
}

/* ---------------- compare ---------------- */
async function stDiffTab() {
  $("#stBody").innerHTML = `<div class="p-panel"><div class="p-form"><label><span>From</span><select id="dfFrom">${stStores("", "Platform definitions")}</select></label><label><span>To</span><select id="dfTo">${stStores(ST.tenant || (ST.meta.stores[0] || {}).id, "Platform definitions")}</select></label></div>
    <button class="p-btn primary" id="dfGo" style="margin-top:10px">Compare</button><div id="dfOut" style="margin-top:12px"></div></div>`;
  const mark = c => ({ added: "＋ added", removed: "− removed", changed: "± changed" })[c], tone = c => ({ added: "var(--p-success)", removed: "var(--p-danger)", changed: "var(--p-amber)" })[c];
  const say = v => v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v), facts = xs => (xs || []).map(x => `<span class="p-tag">${esc(x.fact)}: ${esc(say(x.from))} → ${esc(say(x.to))}</span>`).join(" ");
  const run = () => rbDo(async () => {
    const { changes } = await api(`/platform/studio/diff?from=${$("#dfFrom").value}&to=${$("#dfTo").value}`);
    $("#dfOut").innerHTML = changes.map(c => `<div style="border-left:3px solid ${tone(c.change)};padding:6px 12px;margin:8px 0"><b>${esc(c.label)}</b> <code>${esc(c.key)}</code> <span class="p-tag">${mark(c.change)}</span> ${facts(c.facts)}
      ${Array.isArray(c.fields) ? c.fields.map(f => `<div style="margin:4px 0 0 14px;color:${tone(f.change)}">${mark(f.change)} · ${esc(f.label)} <code>${esc(f.key)}</code> ${facts(f.facts)}</div>`).join("") : `<span class="p-tag">${c.fields} fields</span>`}</div>`).join("") || '<p class="p-empty">The two are defined the same.</p>';
  });
  $("#dfGo").onclick = run; await run();
}

/* ---------------- import ---------------- */
async function stImportTab() {
  $("#stBody").innerHTML = `<div class="p-panel"><p>Pick a dataset, then a CSV or JSON file. Every row is checked before anything is written.</p><div class="p-form"><label><span>Dataset</span>${stPick("stEntity")}</label></div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="p-btn primary" id="stImport">⇪ Import…</button><button class="p-btn" id="stExport">⇩ Export…</button></div></div>`;
  const chosen = fn => () => rbDo(async () => { const k = $("#stEntity").value.trim(); if (!ST.meta.datasets.some(d => d.key === k)) throw new Error("Pick a dataset from the list"); ST.entity = k; await gMeta(); return fn(k); });
  $("#stImport").onclick = chosen(gImportForm);
  $("#stExport").onclick = e => { const b = e.currentTarget; return chosen(k => gExportMenu(b, k))(); };
}
/* RFC 4180: quoted fields may hold commas, quotes and line breaks */
function stCsv(src) {
  const rows = []; let row = [], cur = "", q = false;
  const cell = () => { row.push(cur); cur = ""; }, line = () => { cell(); if (row.some(x => x !== "")) rows.push(row); row = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c !== '"') cur += c; else if (src[i + 1] === '"') { cur += c; i++; } else q = false; }
    else if (c === '"') q = true; else if (c === ",") cell(); else if (c === "\n") line(); else if (c !== "\r") cur += c;
  }
  if (cur || row.length) line();
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] == null ? "" : r[i]])));
}
function stParse(raw) {
  const s = raw.replace(/^\uFEFF/, "").trim();
  if (!s) throw new Error("Choose a file or paste the records first");
  if (s[0] !== "[" && s[0] !== "{") return stCsv(s);
  let v; try { v = JSON.parse(s); } catch (e) { throw new Error("That is not valid JSON"); }
  v = Array.isArray(v) ? v : v.rows; if (!Array.isArray(v)) throw new Error("The JSON must be a list of records");
  return v;
}
async function gImportForm(key) {
  const at = "/platform/data/" + encodeURIComponent(key), def = await api(at + "/def");
  const fmts = ((await api(at + "/export?format=formats")).formats || []).filter(f => f.importable), cols = def.fields.filter(f => !f.readonly).map(f => f.key);
  const m = modal(`${rbHead("Import · " + (def.name || key))}<div class="p-form"><label><span>File</span><input type="file" id="giFile" accept=".csv,.json,text/csv,application/json"></label>
      <label><span>Or paste the records</span><textarea id="giBody" rows="7" style="font-family:monospace" placeholder="${esc(cols.join(","))}"></textarea></label>
      <p class="p-tag">Columns: ${esc(cols.join(", "))}</p><p>${fmts.map(f => `<button class="p-btn sm" type="button" data-gisample="${esc(f.key)}">⇩ Sample ${esc(f.key.toUpperCase())}</button>`).join(" ")}</p>${gScopeSelect(def, "giTenant")}</div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="p-btn primary" id="giCheck">Check</button><button class="p-btn" id="giGo" disabled>Import</button></div>
    <progress id="giBar" value="0" max="1" style="width:100%;margin-top:10px" hidden></progress><div id="giOut" role="status"></div>`);
  const q = x => m.querySelector(x); let rows = [], bad = new Map();
  m.querySelectorAll("[data-gisample]").forEach(b => b.onclick = () => rbDo(() => gDownload("/api" + at + "/sample?format=" + b.dataset.gisample, key + "-sample." + b.dataset.gisample)));
  const stale = () => { q("#giGo").disabled = true; q("#giOut").innerHTML = ""; };
  q("#giFile").onchange = e => rbDo(async () => { if (e.target.files[0]) { q("#giBody").value = await e.target.files[0].text(); stale(); } });
  q("#giBody").oninput = stale; const scope = q("#giTenant"); if (scope) scope.onchange = stale;
  /* sent in parts a request can carry, so a long file shows how far it has come */
  const send = async (list, check, each) => {
    const bar = q("#giBar"); bar.hidden = false; bar.max = list.length;
    for (let i = 0; i < list.length;) {
      const part = []; let size = 0;
      while (i + part.length < list.length && part.length < 200) { const n = JSON.stringify(list[i + part.length]).length; if (part.length && size + n > 400000) break; size += n; part.push(list[i + part.length]); }
      each(i, await api(at + "/import", "POST", { rows: part, check, tenant_id: scope ? (scope.value ? Number(scope.value) : "") : undefined }));
      i += part.length; bar.value = i;
    }
    bar.hidden = true;
  };
  const report = head => {
    const list = [...bad].sort((a, b) => a[0] - b[0]);
    q("#giOut").innerHTML = `<p>${head}</p>${list.length ? `<button class="p-btn sm" id="giBad">⇩ Download the ${list.length} refused rows</button><div class="p-scroll-x" style="max-height:200px;overflow:auto"><table class="p-table"><thead><tr><th>Row</th><th>Why it is refused</th></tr></thead><tbody>${list.slice(0, 100).map(([i, why]) => `<tr><td class="num">${i + 1}</td><td>${esc(why)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    if (list.length) q("#giBad").onclick = () => {
      const head2 = [...new Set(list.flatMap(([i]) => Object.keys(rows[i])))], put = v => { const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const a = document.createElement("a"), href = URL.createObjectURL(new Blob([[head2.concat("why_refused"), ...list.map(([i, why]) => head2.map(h => rows[i][h]).concat(why))].map(r => r.map(put).join(",")).join("\r\n")], { type: "text/csv" }));
      a.href = href; a.download = key + "-refused.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(href), 4000);
    };
  };
  const busy = on => { q("#giCheck").disabled = on; if (on) q("#giGo").disabled = true; };
  q("#giCheck").onclick = () => rbDo(async () => {
    if (scope && !scope.value && def.storage !== "json") throw new Error("Pick a store. This dataset belongs to stores");
    rows = stParse(q("#giBody").value); bad = new Map(); if (!rows.length) throw new Error("There are no records in it");
    busy(true);
    try {
      await send(rows, true, (from, r) => r.failed.forEach(f => bad.set(from + f.index - 1, f.error)));
      /* each row is checked on its own, so two rows of one key are caught here */
      const seen = new Set(); if (def.pkType === "text" && !def.composite) rows.forEach((r, i) => { const k = r[def.pk]; if (k == null || k === "") return; if (seen.has(String(k)) && !bad.has(i)) bad.set(i, `${def.pk} ${k} appears earlier in the file`); seen.add(String(k)); });
      const good = rows.length - bad.size; report(`${good} of ${rows.length} rows can be imported${bad.size ? ". The refused rows will be left out" : ""}.`);
      q("#giGo").disabled = !good; q("#giGo").textContent = "Import " + good;
    } finally { busy(false); q("#giGo").disabled = rows.length === bad.size; }
  });
  q("#giGo").onclick = () => rbDo(async () => {
    const index = rows.map((r, i) => i).filter(i => !bad.has(i)); let done = 0; busy(true);
    try { await send(index.map(i => rows[i]), false, (from, r) => { done += r.imported; r.failed.forEach(f => bad.set(index[from + f.index - 1], f.error)); }); }
    finally { busy(false); q("#giGo").disabled = true; report(`${done} imported, ${bad.size} refused.`); }
    toast("Imported " + done);
  });
}
