/* LUXORA Platform — Store Console: Capability Composer (GAP-P1-002 T1)
   Drag-drop Atom Browser: Categorized by domain; search; filter by preset/tenant/platform */
"use strict";

/* ---------- CAPABILITIES COMPOSER VIEW ---------- */
async function vCapabilities() {
  const data = await api("/capabilities");
  const catalog = data.catalog || [];
  const presets = data.presets || [];
  const composition = data.composition || { capabilities: {} };
  const domains = [...new Set(catalog.map(c => c.domain))].sort();
  const domainLabels = {
    marketplace: "🏪 Marketplace",
    fintech: "💳 Fintech",
    qc: "⚡ Quick-Commerce",
    trade: "🤝 Trade & B2B",
    storefront: "🛍️ Storefront",
    mobility: "🚗 Mobility",
    operations: "⚙️ Operations",
    shopper: "👤 Shopper"
  };

  const onCount = catalog.filter(c => c.on).length;
  const presetMap = Object.fromEntries(presets.map(p => [p.key, p]));
  const compCaps = composition.capabilities || {};

  return `
  <div class="p-panel">
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
      <h2 style="margin:0">⚙️ Capability Composer</h2>
      <span class="badge published">${onCount} of ${catalog.length} capabilities active</span>
      ${composition.preset ? `<span class="p-tag">Archetype: <b>${esc(composition.preset)}</b> <button class="p-btn sm" data-cap-preset-clear>Clear</button></span>` : '<span class="p-tag">Composed capability-by-capability</span>'}
    </div>

    <!-- Toolbar -->
    <div class="cap-toolbar" style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px;padding:12px;background:var(--p-bg);border-radius:8px;border:1px solid var(--p-border)">
      <div style="flex:1;min-width:240px">
        <label style="display:flex;gap:8px;align-items:center">
          <span class="p-tag">Search</span>
          <input type="search" id="capSearch" placeholder="Filter by name, key, description…" style="flex:1;padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
        </label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="capFilterOn" checked> <span class="p-tag">Show ON</span>
        </label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="capFilterOff" checked> <span class="p-tag">Show OFF</span>
        </label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="capFilterStorefront"> <span class="p-tag">Storefront only</span>
        </label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="capFilterEdited"> <span class="p-tag">Edited only</span>
        </label>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px">
        <select id="capSort" style="padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
          <option value="domain">Sort by Domain</option>
          <option value="label">Sort by Label</option>
          <option value="key">Sort by Key</option>
          <option value="state">Sort by State (ON first)</option>
        </select>
      </div>
    </div>

    <!-- Domain Tabs -->
    <div class="cap-domains" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:12px;border-bottom:1px solid var(--p-border);padding-bottom:8px">
      <button class="cap-domain-tab p-btn sm active" data-domain="all">All (${catalog.length})</button>
      ${domains.map(d => `<button class="cap-domain-tab p-btn sm" data-domain="${d}">${domainLabels[d] || "◈ " + d} (${catalog.filter(c => c.domain === d).length})</button>`).join("")}
    </div>

    <!-- Capability List -->
    <div id="capList" class="cap-list">
      ${renderCapList(catalog, compCaps, presetMap, "all", "", true, true, false, false, "domain")}
    </div>

    <!-- Preset Quick-Apply -->
    ${presets.length ? `
    <details class="p-panel" style="margin-top:24px">
      <summary class="p-tag" style="cursor:pointer;font-weight:600">📦 Quick-Apply Archetype (${presets.length} available)</summary>
      <div style="margin-top:12px;display:flex;gap:12px;flex-wrap:wrap">
        ${presets.map(p => `
          <button class="p-btn ${composition.preset === p.key ? "primary" : ""}" data-cap-preset-apply="${esc(p.key)}" style="min-width:180px">
            <strong>${esc(p.label)}</strong><br><code style="font-size:11px">${esc(p.key)}</code>
            <span class="p-tag" style="margin-top:4px;display:block">${Object.keys(p.capabilities || {}).length} capabilities</span>
          </button>
        `).join("")}
      </div>
    </details>
    ` : ""}

    <!-- Create New Preset -->
    <details class="p-panel" style="margin-top:16px">
      <summary class="p-tag" style="cursor:pointer;font-weight:600">＋ Create New Archetype from Current Composition</summary>
      <div style="margin-top:12px;display:flex;flex-direction:column;gap:12px;max-width:600px">
        <input id="capNewPresetKey" placeholder="Key (e.g. blend_luxury_fashion)" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
        <input id="capNewPresetLabel" placeholder="Label (e.g. Luxury Fashion Blend)" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
        <textarea id="capNewPresetDesc" placeholder="Description" rows="2" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)"></textarea>
        <label style="display:flex;gap:8px;align-items:center">
          <input type="checkbox" id="capNewPresetIncludeTuning" checked> Include current parameter tuning
        </label>
        <button class="p-btn primary" id="capNewPresetSave" style="align-self:flex-start">Create Archetype</button>
      </div>
    </details>
  </div>`;
}

function renderCapList(catalog, compCaps, presetMap, domainFilter, searchQuery, showOn, showOff, storefrontOnly, editedOnly, sortBy) {
  let filtered = catalog.filter(c => {
    if (domainFilter !== "all" && c.domain !== domainFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = `${c.key} ${c.label} ${c.description || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (!showOn && c.on) return false;
    if (!showOff && !c.on) return false;
    if (storefrontOnly && !c.settings_atom) return false;
    if (editedOnly && !c.edited) return false;
    return true;
  });

  if (sortBy === "label") filtered.sort((a, b) => a.label.localeCompare(b.label));
  else if (sortBy === "key") filtered.sort((a, b) => a.key.localeCompare(b.key));
  else if (sortBy === "state") filtered.sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0));
  else filtered.sort((a, b) => (a.domain.localeCompare(b.domain) || a.label.localeCompare(b.label)));

  const domainLabels = {
    marketplace: "🏪 Marketplace",
    fintech: "💳 Fintech",
    qc: "⚡ Quick-Commerce",
    trade: "🤝 Trade & B2B",
    storefront: "🛍️ Storefront",
    mobility: "🚗 Mobility",
    operations: "⚙️ Operations",
    shopper: "👤 Shopper"
  };

  let lastDomain = null;
  return filtered.map(c => {
    const comp = compCaps[c.key];
    const isEdited = c.edited;
    const inPreset = composition.preset && presetMap[composition.preset]?.capabilities?.[c.key];
    const params = c.params || {};
    const paramCount = Object.keys(params).length;
    const domainLabel = domainLabels[c.domain] || "◈ " + c.domain;

    let domainHeader = "";
    if (c.domain !== lastDomain) {
      lastDomain = c.domain;
      domainHeader = `<div class="cap-domain-header" style="margin:16px 0 8px;padding:8px 12px;background:var(--p-bg);border-radius:6px;border:1px solid var(--p-border)"><strong>${domainLabel}</strong></div>`;
    }

    const statusBadge = c.on
      ? '<span class="badge published">● ON</span>'
      : '<span class="badge draft">○ OFF</span>';

    const sourceBadges = [];
    if (inPreset) sourceBadges.push('<span class="badge" style="background:var(--p-indigo);color:white">from archetype</span>');
    if (comp && !comp.defaulted) sourceBadges.push('<span class="badge" style="background:var(--p-teal);color:white">tenant override</span>');
    if (comp?.defaulted) sourceBadges.push('<span class="badge" style="background:var(--p-amber);color:#111">platform default</span>');
    if (isEdited) sourceBadges.push('<span class="badge draft">edited</span>');

    const paramsHtml = paramCount > 0 ? `
      <button class="p-btn sm" data-cap-params="${esc(c.key)}" title="View/Edit ${paramCount} parameter${paramCount > 1 ? "s" : ""}">⚙ ${paramCount}</button>
    ` : '<span class="p-tag">no params</span>';

    return `${domainHeader}
    <div class="cap-row ${c.on ? "on" : "off"}" data-key="${esc(c.key)}" data-domain="${esc(c.domain)}" style="display:flex;gap:12px;align-items:center;padding:12px;border:1px solid var(--p-border);border-radius:8px;margin-bottom:8px;background:${c.on ? "rgba(16,185,129,0.05)" : "var(--p-bg)"};transition:all 0.2s">
      <span class="cap-icon" style="font-size:24px;min-width:40px;text-align:center">${c.icon || "▪"}</span>
      <div style="flex:1;min-width:0">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <strong style="font-size:15px">${esc(c.label)}</strong>
          <code style="font-size:11px;color:var(--p-muted)">${esc(c.key)}</code>
          ${statusBadge}
          ${sourceBadges.join(" ")}
        </div>
        <p class="p-tag" style="margin:4px 0 0;font-size:12px">${esc(c.description || "—")}</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        ${paramsHtml}
        <button class="p-btn sm ${c.on ? "danger" : "primary"}" data-cap-toggle="${esc(c.key)}">${c.on ? "Disable" : "Enable"}</button>
      </div>
    </div>`;
  }).join("") || `<div class="p-empty" style="padding:40px;text-align:center">No capabilities match your filters</div>`;
}

/* ---------- PARAMETER EDITOR MODAL ---------- */
async function openCapParams(key) {
  const data = await api("/capabilities");
  const cap = (data.catalog || []).find(c => c.key === key);
  if (!cap) return toast("Capability not found");

  const comp = (data.composition?.capabilities || {})[key] || {};
  const effective = cap.effective || {};
  const params = cap.params || {};
  const paramKeys = Object.keys(params);

  if (!paramKeys.length) return toast("This capability has no parameters");

  const html = `
    <div class="p-modal">
      <div class="p-modal-box" style="max-width:600px">
        <div class="p-modal-head"><h3>⚙️ ${esc(cap.label)} — Parameters</h3><button data-mclose>✕</button></div>
        <div class="p-form" style="display:flex;flex-direction:column;gap:12px;padding:16px">
          <p class="p-tag">Defaults come from the platform catalog. Your values override them for this store.</p>
          ${paramKeys.map(pk => {
            const def = params[pk];
            const val = effective[pk] !== undefined ? effective[pk] : def.default;
            const label = `<label style="display:flex;flex-direction:column;gap:4px;font-size:13px"><span class="p-tag">${esc(def.label || pk)} <code style="font-size:10px">${esc(def.type)}${def.unit ? " · " + esc(def.unit) : ""}</code></span>`;
            let input;
            if (def.type === "bool") input = `${label}<input type="checkbox" data-cap-param="${esc(pk)}" ${val ? "checked" : ""}></label>`;
            else if (def.type === "json") input = `${label}<textarea data-cap-param="${esc(pk)}" rows="3" style="min-width:100%;font-family:monospace;font-size:12px;padding:8px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">${esc(typeof val === "string" ? val : JSON.stringify(val, null, 2))}</textarea></label>`;
            else if (def.type === "number") input = `${label}<input type="number" step="any" data-cap-param="${esc(pk)}" value="${esc(val)}" style="padding:8px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)"></label>`;
            else input = `${label}<input type="text" data-cap-param="${esc(pk)}" value="${esc(val)}" style="padding:8px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)"></label>`;
            return `<div style="padding:12px;background:var(--p-bg);border-radius:6px;border:1px solid var(--p-border)">${input}</div>`;
          }).join("")}
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
            <button class="p-btn" data-mclose>Cancel</button>
            <button class="p-btn primary" id="capParamsSave">Save Parameters</button>
          </div>
        </div>
      </div>
    </div>
  `;

  await modal(html);
  $("#capParamsSave").onclick = async () => {
    const updates = {};
    $$("#modal [data-cap-param]").forEach(el => {
      const pk = el.dataset.capParam;
      const def = params[pk];
      updates[pk] = def.type === "bool" ? el.checked : (def.type === "number" ? Number(el.value) : (def.type === "json" ? JSON.parse(el.value) : el.value));
    });
    try {
      for (const [pk, val] of Object.entries(updates)) {
        await api("/capabilities/param", "POST", { capability: key, param: pk, value: val });
      }
      toast(`${Object.keys(updates).length} parameter${Object.keys(updates).length > 1 ? "s" : ""} saved for ${key}`);
      closeModal();
      render();
    } catch (e) {
      toast(e.message);
    }
  };
}

/* ---------- WIRE EVENTS ---------- */
function wireCapabilities() {
  // Domain tabs
  $$(".cap-domain-tab").forEach(btn => {
    btn.onclick = () => {
      $$(".cap-domain-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      refreshCapList();
    };
  });

  // Search & Filters
  const debounce = (fn, ms) => { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; };
  const refresh = debounce(refreshCapList, 150);

  $("#capSearch")?.addEventListener("input", e => refresh());
  $("#capFilterOn")?.addEventListener("change", refresh);
  $("#capFilterOff")?.addEventListener("change", refresh);
  $("#capFilterStorefront")?.addEventListener("change", refresh);
  $("#capFilterEdited")?.addEventListener("change", refresh);
  $("#capSort")?.addEventListener("change", refresh);

  // Toggle capability
  $$("[data-cap-toggle]").forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.capToggle;
      const isOn = btn.textContent.includes("Disable");
      try {
        if (isOn) await api("/capabilities/disable", "POST", { capability: key });
        else await api("/capabilities/enable", "POST", { capability: key });
        toast(key + (isOn ? " disabled" : " enabled"));
        render();
      } catch (e) { toast(e.message); }
    };
  });

  // Params button
  $$("[data-cap-params]").forEach(btn => {
    btn.onclick = () => openCapParams(btn.dataset.capParams);
  });

  // Preset apply
  $$("[data-cap-preset-apply]").forEach(btn => {
    btn.onclick = async () => {
      try {
        const r = await api("/capabilities/preset/apply", "POST", { preset: btn.dataset.capPresetApply });
        toast("Archetype applied: " + Object.keys(r.capabilities || {}).length + " capabilities");
        render();
      } catch (e) { toast(e.message); }
    };
  });

  // Clear preset
  $$("[data-cap-preset-clear]").forEach(btn => {
    btn.onclick = async () => {
      // Disable all capabilities that came from the preset
      const data = await api("/capabilities");
      const presetKey = data.composition?.preset;
      if (!presetKey) return;
      const preset = (data.presets || []).find(p => p.key === presetKey);
      if (!preset) return;
      for (const key of Object.keys(preset.capabilities || {})) {
        await api("/capabilities/disable", "POST", { capability: key });
      }
      toast("Archetype cleared — capabilities switched off");
      render();
    };
  });

  // Create new preset
  $("#capNewPresetSave")?.addEventListener("click", async () => {
    const key = $("#capNewPresetKey")?.value?.trim();
    const label = $("#capNewPresetLabel")?.value?.trim();
    const desc = $("#capNewPresetDesc")?.value?.trim();
    const includeTuning = $("#capNewPresetIncludeTuning")?.checked;
    if (!key) return toast("Give the archetype a key");

    const data = await api("/capabilities");
    const comp = data.composition?.capabilities || {};
    const capObj = {};
    for (const [ck, cv] of Object.entries(comp)) {
      capObj[ck] = {
        enabled: true,
        params: includeTuning ? (cv.params || {}) : {}
      };
    }
    if (!Object.keys(capObj).length) return toast("No active capabilities to save");

    try {
      await api("/capabilities/preset", "POST", { key, label: label || key, description: desc, capabilities: capObj, universes: [] });
      toast("Archetype '" + key + "' created");
      closeModal();
      render();
    } catch (e) { toast(e.message); }
  });
}

function refreshCapList() {
  const data = window.__capData; // stored during render
  if (!data) return;
  const domainFilter = $(".cap-domain-tab.active")?.dataset?.domain || "all";
  const searchQuery = $("#capSearch")?.value || "";
  const showOn = $("#capFilterOn")?.checked !== false;
  const showOff = $("#capFilterOff")?.checked !== false;
  const storefrontOnly = $("#capFilterStorefront")?.checked === true;
  const editedOnly = $("#capFilterEdited")?.checked === true;
  const sortBy = $("#capSort")?.value || "domain";

  const html = renderCapList(
    data.catalog,
    data.composition?.capabilities || {},
    Object.fromEntries((data.presets || []).map(p => [p.key, p])),
    domainFilter, searchQuery, showOn, showOff, storefrontOnly, editedOnly, sortBy
  );
  $("#capList").innerHTML = html;
  // Re-wire buttons
  $$("[data-cap-toggle]").forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.capToggle;
      const isOn = btn.textContent.includes("Disable");
      try {
        if (isOn) await api("/capabilities/disable", "POST", { capability: key });
        else await api("/capabilities/enable", "POST", { capability: key });
        toast(key + (isOn ? " disabled" : " enabled"));
        render();
      } catch (e) { toast(e.message); }
    };
  });
  $$("[data-cap-params]").forEach(btn => {
    btn.onclick = () => openCapParams(btn.dataset.capParams);
  });
  $$("[data-cap-preset-apply]").forEach(btn => {
    btn.onclick = async () => {
      try {
        const r = await api("/capabilities/preset/apply", "POST", { preset: btn.dataset.capPresetApply });
        toast("Archetype applied: " + Object.keys(r.capabilities || {}).length + " capabilities");
        render();
      } catch (e) { toast(e.message); }
    };
  });
}

/* Store data for refresh */
let __capData = null;
const originalVCapabilities = vCapabilities;
vCapabilities = async function() {
  const html = await originalVCapabilities();
  __capData = await api("/capabilities");
  return html;
};

screen("capabilities", { render: vCapabilities, wire: wireCapabilities });