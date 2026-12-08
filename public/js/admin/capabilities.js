/* LUXORA Platform — Store Console: Capability Composer (GAP-P1-002 T1, T2)
   T1: Drag-drop Atom Browser: Categorized by domain; search; filter by preset/tenant/platform
   T2: Preset Builder: Visual composition; dependency graph (DAG); circular dependency detection */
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
    <p class="p-tag" style="margin-bottom:16px">The configurable platform — every capability is an atom, every platform a composition.</p>

    <!-- Mode Tabs: Composer | Preset Builder | Version History -->
    <div class="cap-mode-tabs" style="display:flex;gap:4px;margin-bottom:16px;border-bottom:1px solid var(--p-border);padding-bottom:8px">
      <button class="cap-mode-tab p-btn sm active" data-mode="composer">🧩 Atom Browser</button>
      <button class="cap-mode-tab p-btn sm" data-mode="preset-builder">📦 Preset Builder</button>
      <button class="cap-mode-tab p-btn sm" data-mode="version-history">🕐 Version History</button>
    </div>

    <!-- Composer Panel (T1) -->
    <div id="capModeComposer" class="cap-mode-panel">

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

    <!-- Preview Toggle Panel (T3) -->
    <div id="capPreviewPanel" class="p-panel" style="display:none;margin-bottom:16px">
      <div style="display:flex;gap:12px;align-items:center;padding:12px;background:var(--p-bg);border-radius:8px;border:1px solid var(--p-border)">
        <div style="flex:1;min-width:240px">
          <label style="display:flex;gap:8px;align-items:center">
            <span class="p-tag">Preview Toggle For</span>
            <input type="search" id="capPreviewSearch" placeholder="Type capability key to preview enable/disable…" style="flex:1;padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
          </label>
        </div>
        <button class="p-btn primary" id="capPreviewRun">🔍 Preview</button>
        <button class="p-btn" id="capPreviewClose">Close</button>
      </div>
      <div id="capPreviewContent" style="margin-top:12px"></div>
    </div>

    <!-- Toggle Preview button in toolbar (small) -->
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-bottom:8px">
      <button class="p-btn sm" id="capShowPreview" style="padding:6px 12px">🔍 Enable/Disable Preview</button>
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
    </div>

    <!-- Preset Builder Panel (T2) -->
    <div id="capModePresetBuilder" class="cap-mode-panel" style="display:none">
      ${renderPresetBuilder(catalog, presets)}
    </div>

    <!-- Version History Panel (T4) -->
    <div id="capModeVersionHistory" class="cap-mode-panel" style="display:none">
      ${renderVersionHistory(data.composition?.tenant_id || data.tenant_id)}
    </div>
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
      <button class="p-btn sm" data-capcfg="${esc(c.key)}" data-cap-params="${esc(c.key)}" title="View/Edit ${paramCount} parameter${paramCount > 1 ? "s" : ""}">⚙ ${paramCount}</button>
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
        <button class="p-btn sm ${c.on ? "danger" : "primary"}" data-cap-toggle="${esc(c.key)}" data-captoggle="${esc(c.key)}">${c.on ? "Disable" : "Enable"}</button>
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

/* ---------- PRESET BUILDER (T2) ---------- */
function renderPresetBuilder(catalog, presets) {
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

  return `
  <div class="p-panel">
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
      <h3 style="margin:0">📦 Preset Builder</h3>
      <span class="p-tag">Visual composition with dependency graph (DAG)</span>
    </div>

    <!-- Toolbar -->
    <div class="pb-toolbar" style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px;padding:12px;background:var(--p-bg);border-radius:8px;border:1px solid var(--p-border)">
      <div style="flex:1;min-width:240px">
        <label style="display:flex;gap:8px;align-items:center">
          <span class="p-tag">Search</span>
          <input type="search" id="pbSearch" placeholder="Filter capabilities by name, key, domain…" style="flex:1;padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
        </label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="pbFilterOn" checked> <span class="p-tag">Show ON</span>
        </label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="pbFilterOff" checked> <span class="p-tag">Show OFF</span>
        </label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="pbFilterStorefront"> <span class="p-tag">Storefront only</span>
        </label>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px">
        <select id="pbSort" style="padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
          <option value="domain">Sort by Domain</option>
          <option value="label">Sort by Label</option>
          <option value="key">Sort by Key</option>
          <option value="state">Sort by State (ON first)</option>
        </select>
      </div>
    </div>

    <!-- Split View: Palette | Canvas -->
    <div style="display:grid;grid-template-columns:360px 1fr;gap:16px;height:calc(100vh - 380px);min-height:500px">
      <!-- Left: Capability Palette -->
      <div class="pb-palette" style="border:1px solid var(--p-border);border-radius:8px;overflow:hidden;display:flex;flex-direction:column">
        <div style="padding:12px;border-bottom:1px solid var(--p-border);background:var(--p-bg);font-weight:600">🧩 Capability Palette</div>
        <div id="pbPalette" style="flex:1;overflow:auto;padding:8px">
          ${renderPresetPalette(catalog, {})}
        </div>
      </div>

      <!-- Right: Canvas + Inspector -->
      <div style="display:flex;flex-direction:column;gap:12px">
        <!-- Canvas Toolbar -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;padding:12px;background:var(--p-bg);border-radius:8px;border:1px solid var(--p-border)">
          <button class="p-btn primary" id="pbValidate">✓ Validate Dependencies</button>
          <button class="p-btn" id="pbAutoResolve">🔧 Auto-Resolve</button>
          <button class="p-btn" id="pbTopoSort">📊 Topological Sort</button>
          <button class="p-btn danger" id="pbClearCanvas">🗑 Clear Canvas</button>
          <span style="margin-left:auto;padding-top:4px" class="p-tag" id="pbStatus">0 capabilities on canvas</span>
        </div>

        <!-- Canvas (DAG Visualizer) -->
        <div style="flex:1;border:1px solid var(--p-border);border-radius:8px;overflow:hidden;position:relative;background:var(--p-bg)">
          <div id="pbCanvas" style="width:100%;height:100%;min-height:300px;position:relative">
            <svg id="pbSvg" style="width:100%;height:100%"></svg>
            <div id="pbNodes" style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none"></div>
          </div>
          <div id="pbEmpty" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);text-align:center;color:var(--p-muted);pointer-events:none">
            <div style="font-size:48px;margin-bottom:8px">📦</div>
            <div>Drag capabilities from the palette to build your preset</div>
            <div style="font-size:12px;margin-top:4px">Dependencies will auto-connect</div>
          </div>
        </div>

        <!-- Inspector / Preset Meta -->
        <div id="pbInspector" style="border:1px solid var(--p-border);border-radius:8px;overflow:hidden;display:none">
          <div style="padding:12px;border-bottom:1px solid var(--p-border);background:var(--p-bg);font-weight:600">📝 Preset Details</div>
          <div style="padding:16px;display:flex;flex-direction:column;gap:12px">
            <input id="pbPresetKey" placeholder="Preset Key (e.g. blend_my_custom)" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
            <input id="pbPresetLabel" placeholder="Preset Label (e.g. My Custom Blend)" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
            <textarea id="pbPresetDesc" placeholder="Description" rows="2" style="padding:10px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)"></textarea>
            <div style="display:flex;gap:8px;justify-content:flex-end">
              <button class="p-btn" id="pbCancelEdit">Cancel</button>
              <button class="p-btn primary" id="pbSavePreset">Save Preset</button>
            </div>
          </div>
        </div>

        <!-- Validation Results -->
        <div id="pbValidation" style="border:1px solid var(--p-border);border-radius:8px;overflow:hidden;display:none">
          <div style="padding:12px;border-bottom:1px solid var(--p-border);background:var(--p-bg);font-weight:600">✓ Validation Results</div>
          <div id="pbValidationContent" style="padding:16px"></div>
        </div>
      </div>
    </div>

    <!-- Existing Presets List -->
    <details class="p-panel" style="margin-top:24px">
      <summary class="p-tag" style="cursor:pointer;font-weight:600">📚 Existing Presets (${presets.length})</summary>
      <div style="margin-top:12px;display:flex;gap:12px;flex-wrap:wrap">
        ${presets.map(p => `
          <button class="p-btn" data-pb-preset-load="${esc(p.key)}" style="min-width:200px;text-align:left">
            <strong>${esc(p.label)}</strong><br><code style="font-size:11px">${esc(p.key)}</code>
            <span class="p-tag" style="margin-top:4px;display:block">${Object.keys(p.capabilities || {}).length} capabilities</span>
          </button>
        `).join("")}
      </div>
    </details>
  </div>`;
}

function renderPresetPalette(catalog, selectedKeys) {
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

  const domains = [...new Set(catalog.map(c => c.domain))].sort();
  let lastDomain = null;

  return catalog.map(c => {
    const isSelected = selectedKeys[c.key];
    const deps = c.depends_on || [];
    const depCount = deps.length;

    let domainHeader = "";
    if (c.domain !== lastDomain) {
      lastDomain = c.domain;
      domainHeader = `<div class="pb-domain-header" style="margin:12px 0 6px;padding:6px 10px;background:var(--p-bg);border-radius:4px;border:1px solid var(--p-border);font-size:12px;font-weight:600">${domainLabels[c.domain] || "◈ " + c.domain}</div>`;
    }

    return `${domainHeader}
    <div class="pb-atom ${isSelected ? "selected" : ""}" data-key="${esc(c.key)}" data-domain="${esc(c.domain)}" draggable="true" style="display:flex;gap:8px;align-items:center;padding:8px 10px;border:1px solid ${isSelected ? "var(--p-primary)" : "var(--p-border)"};border-radius:6px;margin-bottom:6px;background:${isSelected ? "rgba(99,102,241,0.1)" : "var(--p-bg)"};transition:all 0.15s;cursor:grab" title="${esc(c.description || "")}">
      <span class="pb-atom-icon" style="font-size:18px;min-width:28px">${c.icon || "▪"}</span>
      <div style="flex:1;min-width:0">
        <div style="display:flex;gap:6px;align-items:center;font-size:13px">
          <strong>${esc(c.label)}</strong>
          <code style="font-size:10px;color:var(--p-muted)">${esc(c.key)}</code>
        </div>
        <div style="display:flex;gap:4px;margin-top:2px;font-size:10px">
          ${depCount > 0 ? `<span class="p-tag" style="background:var(--p-amber);color:#111;font-size:9px">↳ ${depCount} dep${depCount > 1 ? "s" : ""}</span>` : ''}
          ${c.settings_atom ? '<span class="p-tag" style="background:var(--p-teal);color:white;font-size:9px">storefront</span>' : ''}
        </div>
      </div>
      <button class="p-btn sm ${isSelected ? "danger" : "primary"}" data-pb-toggle="${esc(c.key)}" style="padding:2px 8px;font-size:11px">${isSelected ? "Remove" : "Add"}</button>
    </div>`;
  }).join("") || `<div class="p-empty" style="padding:40px;text-align:center;color:var(--p-muted)">No capabilities match your filters</div>`;
}

/* ---------- PARAMETER EDITOR MODAL ---------- */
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

  // Preview Toggle (T3) - Show/hide preview panel
  $("#capShowPreview")?.addEventListener("click", () => {
    const panel = $("#capPreviewPanel");
    if (panel) {
      panel.style.display = panel.style.display === "none" ? "block" : "none";
      if (panel.style.display === "block") {
        $("#capPreviewSearch")?.focus();
      } else {
        $("#capPreviewContent").innerHTML = "";
      }
    }
  });

  // Preview Close button
  $("#capPreviewClose")?.addEventListener("click", () => {
    const panel = $("#capPreviewPanel");
    if (panel) {
      panel.style.display = "none";
      $("#capPreviewContent").innerHTML = "";
    }
  });

  // Preview Run button
  $("#capPreviewRun")?.addEventListener("click", async () => {
    const key = $("#capPreviewSearch")?.value?.trim();
    if (!key) return toast("Enter a capability key");
    await runCapabilityPreview(key);
  });

  // Allow Enter key in search to trigger preview
  $("#capPreviewSearch")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const key = e.target.value.trim();
      if (key) runCapabilityPreview(key);
    }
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

/* ---------- PREVIEW TOGGLE (T3) ---------- */
async function runCapabilityPreview(key) {
  const content = $("#capPreviewContent");
  if (!content) return;

  content.innerHTML = `<div style="padding:20px;text-align:center;color:var(--p-muted)">Loading preview for <code>${esc(key)}</code>…</div>`;

  try {
    const result = await api("/capabilities/preview", "POST", { capability: key });
    renderPreviewResult(result, key);
  } catch (e) {
    content.innerHTML = `<div style="padding:16px;color:var(--p-danger);background:rgba(239,68,68,0.1);border-radius:6px;border:1px solid var(--p-danger)"><strong>Error:</strong> ${esc(e.message)}</div>`;
  }
}

function renderPreviewResult(result, key) {
  const content = $("#capPreviewContent");
  if (!content) return;

  const cap = result.capability;
  if (!cap) {
    content.innerHTML = `<div style="padding:16px;color:var(--p-danger)">Capability not found: ${esc(key)}</div>`;
    return;
  }

  const currentState = cap.currentState;
  const proposedState = cap.proposedState;
  const isEnabling = proposedState === "enabled";
  const actionLabel = isEnabling ? "ENABLE" : "DISABLE";
  const actionColor = isEnabling ? "var(--p-success)" : "var(--p-danger)";
  const actionIcon = isEnabling ? "✓" : "✕";

  let html = `
    <div style="border:1px solid var(--p-border);border-radius:8px;overflow:hidden">
      <div style="display:flex;gap:12px;align-items:center;padding:16px;background:${actionColor}15;border-bottom:1px solid var(--p-border)">
        <div style="width:48px;height:48px;border-radius:50%;background:${actionColor};color:white;display:flex;align-items:center;justify-content:center;font-size:20px">${actionIcon}</div>
        <div>
          <div style="font-size:18px;font-weight:700;color:${actionColor}">Preview: ${actionLabel} <code>${esc(cap.key)}</code></div>
          <div style="font-size:13px;color:var(--p-muted);margin-top:4px">${esc(cap.label)}</div>
          <div style="font-size:11px;color:var(--p-muted);margin-top:2px">Current: <strong>${currentState}</strong> → Proposed: <strong>${proposedState}</strong></div>
        </div>
      </div>
  `;

  // Effective Parameters
  if (cap.effectiveParams && Object.keys(cap.effectiveParams).length > 0) {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border)">
        <div style="font-weight:600;margin-bottom:12px">⚙️ Effective Parameters (after toggle)</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px">
    `;
    for (const [pk, pv] of Object.entries(cap.effectiveParams)) {
      const displayValue = typeof pv === 'object' ? JSON.stringify(pv, null, 2) : String(pv);
      html += `
        <div style="padding:8px;background:var(--p-bg);border-radius:6px;border:1px solid var(--p-border);font-size:12px">
          <code style="color:var(--p-primary)">${esc(pk)}</code>: <span style="font-family:monospace">${esc(displayValue)}</span>
        </div>
      `;
    }
    html += `</div></div>`;
  } else {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border);color:var(--p-muted)">
        <div style="font-weight:600;margin-bottom:8px">⚙️ Effective Parameters</div>
        <div>No parameters for this capability</div>
      </div>`;
  }

  // Dependencies
  if (cap.dependencies && cap.dependencies.length > 0) {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border)">
        <div style="font-weight:600;margin-bottom:12px;color:var(--p-indigo)">🔗 Hard Dependencies (${cap.dependencies.length})</div>
        <ul style="margin:0;padding-left:20px;line-height:2">
    `;
    for (const dep of cap.dependencies) {
      const depCap = window.__capData?.catalog?.find(c => c.key === dep);
      const status = cap.missingDeps?.includes(dep) ? ' <span class="badge danger">MISSING</span>' : ' <span class="badge success">OK</span>';
      html += `<li><code>${esc(dep)}</code> — ${esc(depCap?.label || "")}${status}</li>`;
    }
    html += `</ul></div>`;
  } else {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border);color:var(--p-muted)">
        <div style="font-weight:600;margin-bottom:8px;color:var(--p-indigo)">🔗 Hard Dependencies</div>
        <div>No hard dependencies</div>
      </div>`;
  }

  // Missing Dependencies
  if (cap.missingDeps && cap.missingDeps.length > 0) {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border);background:rgba(239,68,68,0.05)">
        <div style="font-weight:600;margin-bottom:12px;color:var(--p-danger)">⚠ Missing Dependencies (${cap.missingDeps.length}) — must be enabled first</div>
        <ul style="margin:0;padding-left:20px;line-height:2">
    `;
    for (const dep of cap.missingDeps) {
      const depCap = window.__capData?.catalog?.find(c => c.key === dep);
      html += `<li><code>${esc(dep)}</code> — ${esc(depCap?.label || "")}</li>`;
    }
    html += `</ul></div>`;
  }

  // Dependents (capabilities that depend on this one)
  if (cap.dependents && cap.dependents.length > 0) {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border)">
        <div style="font-weight:600;margin-bottom:12px;color:var(--p-amber)">📤 Dependents (${cap.dependents.length}) — capabilities that require this one</div>
        <ul style="margin:0;padding-left:20px;line-height:2">
    `;
    for (const dep of cap.dependents) {
      const depCap = window.__capData?.catalog?.find(c => c.key === dep);
      const depState = cap.dependentStates?.[dep] || "unknown";
      const stateBadge = depState === "enabled" ? '<span class="badge success">ON</span>' : '<span class="badge draft">OFF</span>';
      html += `<li><code>${esc(dep)}</code> — ${esc(depCap?.label || "")} ${stateBadge}</li>`;
    }
    html += `</ul></div>`;
  } else {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border);color:var(--p-muted)">
        <div style="font-weight:600;margin-bottom:8px;color:var(--p-amber)">📤 Dependents</div>
        <div>No capabilities depend on this one</div>
      </div>`;
  }

  // Affected Sections
  if (cap.sections && cap.sections.length > 0) {
    html += `
      <div style="padding:16px;border-bottom:1px solid var(--p-border)">
        <div style="font-weight:600;margin-bottom:12px;color:var(--p-teal)">📂 Console Sections Affected (${cap.sections.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
    `;
    for (const section of cap.sections) {
      const willAppear = isEnabling;
      html += `<span class="p-tag" style="background:${willAppear ? "var(--p-success)15" : "var(--p-danger)15"};color:${willAppear ? "var(--p-success)" : "var(--p-danger)"};border:1px solid ${willAppear ? "var(--p-success)" : "var(--p-danger)"}">${esc(section)} ${willAppear ? "→ will appear" : "→ will disappear"}</span>`;
    }
    html += `</div></div>`;
  }

  // Warnings
  if (cap.warnings && cap.warnings.length > 0) {
    html += `
      <div style="padding:16px;background:rgba(245,158,11,0.1);border:1px solid var(--p-amber);border-radius:0 0 8px 8px">
        <div style="font-weight:600;margin-bottom:8px;color:var(--p-amber)">⚠️ Warnings</div>
        <ul style="margin:0;padding-left:20px;line-height:1.8">
    `;
    for (const w of cap.warnings) {
      html += `<li style="color:var(--p-text)">${esc(w)}</li>`;
    }
    html += `</ul></div>`;
  } else {
    html += `
      <div style="padding:16px;background:var(--p-bg);border-radius:0 0 8px 8px;color:var(--p-muted)">
        <div style="font-weight:600;margin-bottom:8px">✓ No warnings</div>
        <div>This toggle should be safe to apply</div>
      </div>`;
  }

  html += `</div>`;
  content.innerHTML = html;
}

/* Store data for refresh */
let __capData = null;
const originalVCapabilities = vCapabilities;
vCapabilities = async function() {
  const html = await originalVCapabilities();
  __capData = await api("/capabilities");
  return html;
};

/* ---------- PRESET BUILDER STATE & LOGIC ---------- */
let pbState = {
  catalog: [],
  selectedKeys: new Set(),
  nodePositions: new Map(), // key -> {x, y}
  dependencies: new Map(), // key -> Set of dependency keys
  dependents: new Map(), // key -> Set of dependent keys
  dragState: null
};

function initPresetBuilder(data) {
  pbState.catalog = data.catalog || [];
  pbState.selectedKeys.clear();
  pbState.nodePositions.clear();
  pbState.dependencies.clear();
  pbState.dependents.clear();

  // Build dependency maps from catalog
  for (const c of pbState.catalog) {
    const deps = c.depends_on || [];
    pbState.dependencies.set(c.key, new Set(deps));
    for (const dep of deps) {
      if (!pbState.dependents.has(dep)) pbState.dependents.set(dep, new Set());
      pbState.dependents.get(dep).add(c.key);
    }
  }
}

function wirePresetBuilder() {
  // Mode tabs
  $$(".cap-mode-tab").forEach(btn => {
    btn.onclick = () => {
      $$(".cap-mode-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const mode = btn.dataset.mode;
      $("#capModeComposer").style.display = mode === "composer" ? "block" : "none";
      $("#capModePresetBuilder").style.display = mode === "preset-builder" ? "block" : "none";
      if (mode === "preset-builder" && !window.__pbInitialized) {
        initPresetBuilder(window.__capData);
        renderPresetPaletteView();
        window.__pbInitialized = true;
      }
    };
  });

  // Palette search & filters
  const pbRefresh = debounce(renderPresetPaletteView, 150);
  $("#pbSearch")?.addEventListener("input", pbRefresh);
  $("#pbFilterOn")?.addEventListener("change", pbRefresh);
  $("#pbFilterOff")?.addEventListener("change", pbRefresh);
  $("#pbFilterStorefront")?.addEventListener("change", pbRefresh);
  $("#pbSort")?.addEventListener("change", pbRefresh);

  // Canvas toolbar
  $("#pbValidate")?.addEventListener("click", validatePreset);
  $("#pbAutoResolve")?.addEventListener("click", autoResolveDependencies);
  $("#pbTopoSort")?.addEventListener("click", showTopologicalSort);
  $("#pbClearCanvas")?.addEventListener("click", clearCanvas);

  // Inspector buttons
  $("#pbCancelEdit")?.addEventListener("click", () => {
    $("#pbInspector").style.display = "none";
  });
  $("#pbSavePreset")?.addEventListener("click", savePresetFromBuilder);

  // Preset load buttons
  $$("[data-pb-preset-load]").forEach(btn => {
    btn.onclick = async () => {
      await loadPreset(btn.dataset.pbPresetLoad);
    };
  });

  // Setup drag & drop for palette atoms
  setupPaletteDragDrop();
  setupCanvasDropZone();
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function renderPresetPaletteView() {
  const catalog = pbState.catalog;
  const searchQuery = ($("#pbSearch")?.value || "").toLowerCase();
  const showOn = $("#pbFilterOn")?.checked !== false;
  const showOff = $("#pbFilterOff")?.checked !== false;
  const storefrontOnly = $("#pbFilterStorefront")?.checked === true;
  const sortBy = $("#pbSort")?.value || "domain";

  let filtered = catalog.filter(c => {
    if (searchQuery) {
      const hay = `${c.key} ${c.label} ${c.description || ""} ${c.domain}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    const isOn = pbState.selectedKeys.has(c.key) || (c.on && !pbState.selectedKeys.has(c.key));
    if (!showOn && isOn) return false;
    if (!showOff && !isOn) return false;
    if (storefrontOnly && !c.settings_atom) return false;
    return true;
  });

  if (sortBy === "label") filtered.sort((a, b) => a.label.localeCompare(b.label));
  else if (sortBy === "key") filtered.sort((a, b) => a.key.localeCompare(b.key));
  else if (sortBy === "state") filtered.sort((a, b) => (pbState.selectedKeys.has(b.key) ? 1 : 0) - (pbState.selectedKeys.has(a.key) ? 1 : 0));
  else filtered.sort((a, b) => (a.domain.localeCompare(b.domain) || a.label.localeCompare(b.label)));

  $("#pbPalette").innerHTML = renderPresetPalette(filtered, Object.fromEntries([...pbState.selectedKeys].map(k => [k, true])));
  wirePaletteButtons();
}

function wirePaletteButtons() {
  $$("#pbPalette [data-pb-toggle]").forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const key = btn.dataset.pbToggle;
      toggleCapabilityOnCanvas(key);
    };
  });

  // Make atoms draggable
  $$("#pbPalette .pb-atom").forEach(atom => {
    atom.addEventListener("dragstart", handleDragStart);
    atom.addEventListener("dragend", handleDragEnd);
    atom.addEventListener("click", (e) => {
      if (e.target.tagName !== "BUTTON") {
        const key = atom.dataset.key;
        toggleCapabilityOnCanvas(key);
      }
    });
  });
}

function toggleCapabilityOnCanvas(key) {
  if (pbState.selectedKeys.has(key)) {
    pbState.selectedKeys.delete(key);
    // Also remove dependents that would become orphaned? No, let user decide.
  } else {
    pbState.selectedKeys.add(key);
    // Auto-add hard dependencies
    autoAddDependencies(key);
  }
  renderPresetPaletteView();
  renderCanvas();
  updateStatus();
}

function autoAddDependencies(key) {
  const deps = pbState.dependencies.get(key) || new Set();
  for (const dep of deps) {
    if (!pbState.selectedKeys.has(dep)) {
      pbState.selectedKeys.add(dep);
      autoAddDependencies(dep); // Recursive for transitive deps
    }
  }
}

function setupPaletteDragDrop() {
  // Already handled by dragstart/dragend on atoms
}

function handleDragStart(e) {
  const atom = e.target.closest(".pb-atom");
  if (!atom) return;
  const key = atom.dataset.key;
  pbState.dragState = { key, source: "palette" };
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("text/plain", key);
  atom.classList.add("dragging");
}

function handleDragEnd(e) {
  const atom = e.target.closest(".pb-atom");
  if (atom) atom.classList.remove("dragging");
  pbState.dragState = null;
}

function setupCanvasDropZone() {
  const canvas = $("#pbCanvas");
  if (!canvas) return;

  canvas.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    canvas.classList.add("drag-over");
  });

  canvas.addEventListener("dragleave", (e) => {
    if (!canvas.contains(e.relatedTarget)) {
      canvas.classList.remove("drag-over");
    }
  });

  canvas.addEventListener("drop", (e) => {
    e.preventDefault();
    canvas.classList.remove("drag-over");
    const key = e.dataTransfer.getData("text/plain");
    if (key && pbState.catalog.some(c => c.key === key)) {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      addNodeToCanvas(key, x, y);
    }
  });
}

function addNodeToCanvas(key, x, y) {
  if (pbState.selectedKeys.has(key)) return; // Already on canvas
  pbState.selectedKeys.add(key);
  autoAddDependencies(key);
  // Position the new node at drop location
  if (x && y) {
    pbState.nodePositions.set(key, { x, y });
  }
  renderPresetPaletteView();
  renderCanvas();
  updateStatus();
  $("#pbInspector").style.display = "block";
}

function renderCanvas() {
  const canvas = $("#pbCanvas");
  const svg = $("#pbSvg");
  const nodesContainer = $("#pbNodes");
  const empty = $("#pbEmpty");

  if (!canvas || !svg || !nodesContainer) return;

  const keys = [...pbState.selectedKeys];
  if (keys.length === 0) {
    empty.style.display = "block";
    svg.innerHTML = "";
    nodesContainer.innerHTML = "";
    return;
  }
  empty.style.display = "none";

  const rect = canvas.getBoundingClientRect();
  const width = rect.width || 600;
  const height = rect.height || 400;

  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.innerHTML = "";

  // Compute positions for nodes without positions (simple force-directed layout)
  computeLayout(keys, width, height);

  // Draw edges first (so they appear behind nodes)
  for (const key of keys) {
    const deps = pbState.dependencies.get(key) || new Set();
    for (const dep of deps) {
      if (pbState.selectedKeys.has(dep)) {
        drawEdge(svg, key, dep);
      }
    }
  }

  // Draw nodes
  nodesContainer.innerHTML = "";
  for (const key of keys) {
    const cap = pbState.catalog.find(c => c.key === key);
    if (!cap) continue;
    const pos = pbState.nodePositions.get(key) || { x: 100, y: 100 };
    const nodeEl = createNodeElement(cap, pos);
    nodesContainer.appendChild(nodeEl);
  }
}

function computeLayout(keys, width, height) {
  // Simple topological layout - place nodes in layers based on dependency depth
  const depths = new Map();
  const visited = new Set();

  function getDepth(key) {
    if (depths.has(key)) return depths.get(key);
    if (visited.has(key)) return 0; // Cycle protection
    visited.add(key);
    const deps = pbState.dependencies.get(key) || new Set();
    let maxDepth = 0;
    for (const dep of deps) {
      if (pbState.selectedKeys.has(dep)) {
        maxDepth = Math.max(maxDepth, getDepth(dep) + 1);
      }
    }
    visited.delete(key);
    depths.set(key, maxDepth);
    return maxDepth;
  }

  for (const key of keys) {
    getDepth(key);
  }

  // Group by depth
  const layers = new Map();
  let maxDepth = 0;
  for (const [key, depth] of depths) {
    if (!layers.has(depth)) layers.set(depth, []);
    layers.get(depth).push(key);
    maxDepth = Math.max(maxDepth, depth);
  }

  // Position nodes
  const padding = 60;
  const layerHeight = Math.max(100, (height - 2 * padding) / (maxDepth + 1));
  const nodeWidth = 180;
  const nodeHeight = 80;

  for (const [depth, layerKeys] of layers) {
    const y = padding + depth * layerHeight;
    const totalWidth = layerKeys.length * (nodeWidth + 40) - 40;
    const startX = Math.max(padding, (width - totalWidth) / 2);

    layerKeys.forEach((key, i) => {
      const x = startX + i * (nodeWidth + 40);
      // Only set position if not already positioned (e.g., from drag-drop)
      if (!pbState.nodePositions.has(key)) {
        pbState.nodePositions.set(key, { x, y });
      }
    });
  }
}

function drawEdge(svg, fromKey, toKey) {
  const fromPos = pbState.nodePositions.get(fromKey);
  const toPos = pbState.nodePositions.get(toKey);
  if (!fromPos || !toPos) return;

  const nodeWidth = 180;
  const nodeHeight = 80;

  // Calculate edge from bottom of dependency to top of dependent
  const x1 = toPos.x + nodeWidth / 2;
  const y1 = toPos.y + nodeHeight;
  const x2 = fromPos.x + nodeWidth / 2;
  const y2 = fromPos.y;

  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", x1);
  line.setAttribute("y1", y1);
  line.setAttribute("x2", x2);
  line.setAttribute("y2", y2);
  line.setAttribute("stroke", "var(--p-border)");
  line.setAttribute("stroke-width", "2");
  line.setAttribute("marker-end", "url(#arrowhead)");
  line.style.pointerEvents = "none";
  svg.appendChild(line);

  // Add arrowhead marker if not exists
  if (!svg.querySelector("#arrowhead")) {
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
    marker.setAttribute("id", "arrowhead");
    marker.setAttribute("markerWidth", "10");
    marker.setAttribute("markerHeight", "7");
    marker.setAttribute("refX", "9");
    marker.setAttribute("refY", "3.5");
    marker.setAttribute("orient", "auto");
    const polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    polygon.setAttribute("points", "0 0, 10 3.5, 0 7");
    polygon.setAttribute("fill", "var(--p-border)");
    marker.appendChild(polygon);
    defs.appendChild(marker);
    svg.prepend(defs);
  }
}

function createNodeElement(cap, pos) {
  const nodeWidth = 180;
  const nodeHeight = 80;
  const isSelected = pbState.selectedKeys.has(cap.key);
  const deps = pbState.dependencies.get(cap.key) || new Set();
  const missingDeps = [...deps].filter(d => !pbState.selectedKeys.has(d));
  const hasMissingDeps = missingDeps.length > 0;

  const el = document.createElement("div");
  el.className = "pb-canvas-node";
  el.dataset.key = cap.key;
  el.style.cssText = `
    position:absolute;
    left:${pos.x}px;
    top:${pos.y}px;
    width:${nodeWidth}px;
    min-height:${nodeHeight}px;
    background:var(--p-bg);
    border:2px solid ${hasMissingDeps ? "var(--p-danger)" : (isSelected ? "var(--p-primary)" : "var(--p-border)")};
    border-radius:8px;
    padding:8px;
    box-shadow:0 2px 8px rgba(0,0,0,0.1);
    cursor:move;
    z-index:10;
    transition:box-shadow 0.15s, border-color 0.15s;
  `;

  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:flex-start;margin-bottom:6px">
      <span style="font-size:20px;min-width:28px">${cap.icon || "▪"}</span>
      <div style="flex:1;min-width:0">
        <div style="display:flex;gap:6px;align-items:center;font-size:12px;font-weight:600">
          ${esc(cap.label)}
        </div>
        <code style="font-size:10px;color:var(--p-muted)">${esc(cap.key)}</code>
      </div>
      ${hasMissingDeps ? `<span class="p-tag" style="background:var(--p-danger);color:white;font-size:9px" title="Missing: ${missingDeps.join(', ')}">⚠ ${missingDeps.length} missing</span>` : ''}
    </div>
    <div style="display:flex;gap:4px;font-size:10px;flex-wrap:wrap">
      ${[...deps].filter(d => pbState.selectedKeys.has(d)).slice(0, 3).map(d => {
        const depCap = pbState.catalog.find(c => c.key === d);
        return `<span class="p-tag" style="background:var(--p-indigo);color:white;font-size:8px">${esc(depCap?.label || d)}</span>`;
      }).join("")}
      ${deps.size > 3 ? `<span class="p-tag" style="font-size:8px">+${deps.size - 3} more</span>` : ''}
    </div>
  `;

  // Make node draggable within canvas
  let dragOffset = null;
  el.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON" || e.target.tagName === "SPAN") return;
    e.preventDefault();
    dragOffset = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    el.style.zIndex = "100";
    el.style.boxShadow = "0 4px 16px rgba(0,0,0,0.2)";
    document.addEventListener("mousemove", onDrag);
    document.addEventListener("mouseup", onDragEnd);
  });

  function onDrag(e) {
    if (!dragOffset) return;
    const canvas = $("#pbCanvas");
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width - nodeWidth, e.clientX - rect.left - dragOffset.x));
    const y = Math.max(0, Math.min(rect.height - nodeHeight, e.clientY - rect.top - dragOffset.y));
    el.style.left = x + "px";
    el.style.top = y + "px";
    pbState.nodePositions.set(cap.key, { x, y });
    renderCanvas(); // Redraw edges
  }

  function onDragEnd() {
    dragOffset = null;
    el.style.zIndex = "10";
    el.style.boxShadow = "0 2px 8px rgba(0,0,0,0.1)";
    document.removeEventListener("mousemove", onDrag);
    document.removeEventListener("mouseup", onDragEnd);
  }

  // Click to select/show inspector
  el.addEventListener("click", (e) => {
    if (!dragOffset) {
      showInspector(cap.key);
    }
  });

  return el;
}

function showInspector(key) {
  const cap = pbState.catalog.find(c => c.key === key);
  if (!cap) return;
  // For now just show the preset meta inspector
  $("#pbInspector").style.display = "block";
}

function updateStatus() {
  const status = $("#pbStatus");
  if (status) {
    status.textContent = `${pbState.selectedKeys.size} capabilities on canvas`;
  }
}

async function validatePreset() {
  const capabilities = {};
  for (const key of pbState.selectedKeys) {
    capabilities[key] = { enabled: true, params: {} };
  }

  try {
    const result = await api("/capabilities/preset/validate", "POST", { capabilities });
    showValidationResult(result);
  } catch (e) {
    toast(e.message);
  }
}

function showValidationResult(result) {
  const container = $("#pbValidationContent");
  const panel = $("#pbValidation");
  if (!container || !panel) return;

  panel.style.display = "block";

  let html = "";
  if (result.valid) {
    html = `<div style="color:var(--p-success);font-weight:600">✓ All dependencies satisfied. No circular dependencies detected.</div>`;
  } else {
    html = `<div style="color:var(--p-danger);font-weight:600">✗ Validation failed</div>`;
    if (result.missing?.length) {
      html += `<div style="margin-top:12px"><strong>Missing hard dependencies:</strong><ul>`;
      for (const m of result.missing) {
        const cap = pbState.catalog.find(c => c.key === m.dependsOn);
        html += `<li>${m.capability} requires <strong>${m.dependsOn}</strong> (${cap?.label || ""})</li>`;
      }
      html += `</ul></div>`;
    }
    if (result.circular?.length) {
      html += `<div style="margin-top:12px"><strong>Circular dependencies detected:</strong><ul>`;
      for (const c of result.circular) {
        html += `<li><code>${c}</code></li>`;
      }
      html += `</ul></div>`;
    }
  }
  container.innerHTML = html;
}

async function autoResolveDependencies() {
  const capabilities = {};
  for (const key of pbState.selectedKeys) {
    capabilities[key] = { enabled: true, params: {} };
  }

  try {
    const result = await api("/capabilities/preset/resolve", "POST", { capabilities });
    // Add resolved capabilities to canvas
    for (const key of Object.keys(result.capabilities)) {
      if (!pbState.selectedKeys.has(key)) {
        pbState.selectedKeys.add(key);
      }
    }
    renderPresetPaletteView();
    renderCanvas();
    updateStatus();
    toast(`Auto-resolved: added ${Object.keys(result.capabilities).length - capabilities.length} missing dependencies`);
  } catch (e) {
    toast(e.message);
  }
}

async function showTopologicalSort() {
  const keys = [...pbState.selectedKeys];
  if (keys.length === 0) return toast("No capabilities on canvas");

  try {
    const result = await api("/capabilities/sort", "GET", null, { keys: keys.join(",") });
    const container = $("#pbValidationContent");
    const panel = $("#pbValidation");
    if (!container || !panel) return;

    panel.style.display = "block";

    let html = `<div style="font-weight:600;margin-bottom:8px">📊 Topological Sort Order</div>`;
    if (result.cycle?.length) {
      html += `<div style="color:var(--p-danger);margin-bottom:8px">⚠ Cycle detected involving: ${result.cycle.map(k => `<code>${k}</code>`).join(", ")}</div>`;
    }
    html += `<ol style="font-family:monospace;font-size:13px;line-height:1.8">`;
    for (let i = 0; i < result.sorted.length; i++) {
      const key = result.sorted[i];
      const cap = pbState.catalog.find(c => c.key === key);
      html += `<li>${i + 1}. <strong>${esc(cap?.label || key)}</strong> (<code>${key}</code>)</li>`;
    }
    html += `</ol>`;
    container.innerHTML = html;
  } catch (e) {
    toast(e.message);
  }
}

function clearCanvas() {
  if (!confirm("Clear all capabilities from the canvas?")) return;
  pbState.selectedKeys.clear();
  pbState.nodePositions.clear();
  renderPresetPaletteView();
  renderCanvas();
  updateStatus();
  $("#pbInspector").style.display = "none";
  $("#pbValidation").style.display = "none";
}

async function loadPreset(presetKey) {
  try {
    const data = await api("/capabilities");
    const preset = (data.presets || []).find(p => p.key === presetKey);
    if (!preset) return toast("Preset not found");

    pbState.selectedKeys.clear();
    pbState.nodePositions.clear();
    for (const key of Object.keys(preset.capabilities || {})) {
      pbState.selectedKeys.add(key);
    }
    renderPresetPaletteView();
    renderCanvas();
    updateStatus();
    $("#pbInspector").style.display = "block";
    $("#pbPresetKey").value = preset.key;
    $("#pbPresetLabel").value = preset.label;
    $("#pbPresetDesc").value = preset.description || "";
    toast(`Loaded preset: ${preset.label}`);
  } catch (e) {
    toast(e.message);
  }
}

async function savePresetFromBuilder() {
  const key = $("#pbPresetKey")?.value?.trim();
  const label = $("#pbPresetLabel")?.value?.trim();
  const desc = $("#pbPresetDesc")?.value?.trim();

  if (!key) return toast("Give the preset a key");

  const capabilities = {};
  for (const k of pbState.selectedKeys) {
    capabilities[k] = { enabled: true, params: {} };
  }

  if (!Object.keys(capabilities).length) return toast("No capabilities on canvas");

  // Validate first
  const validation = await api("/capabilities/preset/validate", "POST", { capabilities });
  if (!validation.valid) {
    if (!confirm("Preset has missing dependencies or circular references. Save anyway?")) return;
  }

  try {
    await api("/capabilities/preset", "POST", { key, label: label || key, description: desc, capabilities, universes: [] });
    toast(`Preset '${key}' saved`);
    $("#pbInspector").style.display = "none";
    render(); // Refresh to show new preset in list
  } catch (e) {
    toast(e.message);
  }
}

/* Extend wireCapabilities to also wire preset builder */
const originalWireCapabilities = wireCapabilities;
wireCapabilities = function() {
  originalWireCapabilities();
  wirePresetBuilder();
  wireVersionHistory();
};

/* ---------- VERSION HISTORY (T4) ---------- */
function renderVersionHistory(tenantId) {
  if (!tenantId) {
    return `
    <div class="p-panel">
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
        <h3 style="margin:0">🕐 Version History</h3>
        <span class="p-tag">Track preset assignments and capability changes over time</span>
      </div>
      <div class="p-empty" style="padding:40px;text-align:center;color:var(--p-muted)">
        Select a store to view its version history
      </div>
    </div>`;
  }

  return `
  <div class="p-panel">
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
      <h3 style="margin:0">🕐 Version History</h3>
      <span class="p-tag">Track preset assignments and capability changes over time</span>
    </div>

    <!-- Stats Summary -->
    <div id="vhStats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px">
      <div class="p-panel" style="padding:16px;text-align:center">
        <div id="vhTotalCount" style="font-size:28px;font-weight:700;color:var(--p-primary)">—</div>
        <div style="font-size:12px;color:var(--p-muted)">Total Events</div>
      </div>
      <div class="p-panel" style="padding:16px;text-align:center">
        <div id="vhLatestEvent" style="font-size:14px;font-weight:600;color:var(--p-text)">—</div>
        <div style="font-size:12px;color:var(--p-muted)">Latest Event</div>
      </div>
      <div class="p-panel" style="padding:16px;text-align:center">
        <div id="vhPresetAssigns" style="font-size:28px;font-weight:700;color:var(--p-indigo)">—</div>
        <div style="font-size:12px;color:var(--p-muted)">Preset Assignments</div>
      </div>
      <div class="p-panel" style="padding:16px;text-align:center">
        <div id="vhCapChanges" style="font-size:28px;font-weight:700;color:var(--p-amber)">—</div>
        <div style="font-size:12px;color:var(--p-muted)">Capability Toggles</div>
      </div>
    </div>

    <!-- Toolbar -->
    <div class="vh-toolbar" style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px;padding:12px;background:var(--p-bg);border-radius:8px;border:1px solid var(--p-border)">
      <div style="flex:1;min-width:240px">
        <label style="display:flex;gap:8px;align-items:center">
          <span class="p-tag">Filter by Event Type</span>
          <select id="vhFilterType" style="flex:1;padding:8px 12px;border:1px solid var(--p-border);border-radius:6px;background:var(--p-bg);color:var(--p-text)">
            <option value="">All Events</option>
            <option value="preset_assign">Preset Assigned</option>
            <option value="preset_unassign">Preset Unassigned</option>
            <option value="capability_enable">Capability Enabled</option>
            <option value="capability_disable">Capability Disabled</option>
            <option value="capability_param">Parameter Changed</option>
            <option value="bulk_apply">Bulk Apply</option>
            <option value="rollback">Rollback</option>
          </select>
        </label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" id="vhAutoRefresh" checked> <span class="p-tag">Auto-refresh (30s)</span>
        </label>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px">
        <button class="p-btn primary" id="vhRefresh">↻ Refresh Now</button>
      </div>
    </div>

    <!-- Version History List -->
    <div id="vhList" class="vh-list" style="max-height:600px;overflow:auto;border:1px solid var(--p-border);border-radius:8px;background:var(--p-bg)">
      <div style="padding:20px;text-align:center;color:var(--p-muted)">Loading version history…</div>
    </div>

    <!-- Rollback Confirmation Modal (injected dynamically) -->
  </div>`;
}

/* format date for display */
function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/* get event type label and color */
function getEventTypeInfo(eventType) {
  const map = {
    preset_assign: { label: "📦 Preset Assigned", color: "var(--p-indigo)", icon: "📦" },
    preset_unassign: { label: "📤 Preset Unassigned", color: "var(--p-purple)", icon: "📤" },
    capability_enable: { label: "✓ Capability Enabled", color: "var(--p-success)", icon: "✓" },
    capability_disable: { label: "✕ Capability Disabled", color: "var(--p-danger)", icon: "✕" },
    capability_param: { label: "⚙ Parameter Changed", color: "var(--p-amber)", icon: "⚙" },
    bulk_apply: { label: "📋 Bulk Apply", color: "var(--p-teal)", icon: "📋" },
    rollback: { label: "↩ Rollback", color: "var(--p-primary)", icon: "↩" }
  };
  return map[eventType] || { label: eventType, color: "var(--p-muted)", icon: "•" };
}

/* render a single version history entry */
function renderHistoryEntry(entry, tenantId) {
  const info = getEventTypeInfo(entry.event_type);
  const prev = entry.previous_state || {};
  const next = entry.new_state || {};
  const prevCaps = prev.capabilities || {};
  const nextCaps = next.capabilities || {};

  // Count changes
  let changes = 0;
  const allKeys = new Set([...Object.keys(prevCaps), ...Object.keys(nextCaps)]);
  for (const key of allKeys) {
    const p = prevCaps[key];
    const n = nextCaps[key];
    if (!p && n?.enabled) changes++; // enabled
    else if (p?.enabled && !n?.enabled) changes++; // disabled
    else if (p?.enabled && n?.enabled) {
      // check param changes
      const pParams = JSON.stringify(p.params || {});
      const nParams = JSON.stringify(n.params || {});
      if (pParams !== nParams) changes++;
    }
  }

  // Check for preset change
  let presetInfo = "";
  if (entry.preset_key) {
    presetInfo = `<div style="margin-top:4px"><span class="p-tag" style="background:var(--p-indigo);color:white">Preset: ${esc(entry.preset_key)}</span></div>`;
  }

  // Build changes summary
  let changesHtml = "";
  if (changes > 0) {
    changesHtml = `<div style="margin-top:8px;font-size:12px;color:var(--p-muted)">${changes} capability${changes > 1 ? "s" : ""} changed</div>`;
  }

  // Actor
  const actorHtml = entry.actor ? `<div style="font-size:11px;color:var(--p-muted)">by ${esc(entry.actor)}</div>` : "";

  // Notes
  const notesHtml = entry.notes ? `<div style="margin-top:6px;font-size:12px;color:var(--p-text);padding:8px;background:rgba(255,255,255,0.05);border-radius:4px;border-left:3px solid ${info.color}">${esc(entry.notes)}</div>` : "";

  // Rollback button (only for non-rollback events, and not the latest if we're already at latest)
  const rollbackBtn = entry.event_type !== "rollback" ? `
    <button class="p-btn sm vh-rollback-btn" data-version-id="${entry.id}" data-tenant-id="${tenantId}" style="margin-top:8px;padding:6px 12px;font-size:11px" title="Rollback to this version">
      ↩ Rollback to this version
    </button>
  ` : "";

  return `
  <div class="vh-entry" data-id="${entry.id}" style="border-bottom:1px solid var(--p-border);padding:16px;transition:background 0.15s" onmouseover="this.style.background='rgba(255,255,255,0.02')" onmouseout="this.style.background=''">
    <div style="display:flex;gap:12px;align-items:flex-start">
      <div style="width:40px;height:40px;border-radius:50%;background:${info.color}20;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">${info.icon}</div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:4px">
          <strong style="color:${info.color}">${info.label}</strong>
          <span style="font-size:12px;color:var(--p-muted);font-family:monospace">${formatDate(entry.created_at)}</span>
          ${actorHtml}
        </div>
        ${presetInfo}
        ${changesHtml}
        ${notesHtml}
        ${rollbackBtn}
      </div>
    </div>
  </div>`;
}

/* load and render version history */
async function loadVersionHistory(tenantId) {
  const listEl = $("#vhList");
  if (!listEl) return;

  try {
    const params = new URLSearchParams();
    const filterType = $("#vhFilterType")?.value;
    if (filterType) params.set("event_type", filterType);
    params.set("limit", "100");
    params.set("offset", "0");

    const data = await api("/capabilities/history?" + params.toString());
    const history = data.history || [];
    const stats = data.stats || {};

    // Update stats
    $("#vhTotalCount").textContent = stats.total || 0;
    $("#vhPresetAssigns").textContent = (stats.byType?.preset_assign || 0) + (stats.byType?.preset_unassign || 0);
    $("#vhCapChanges").textContent = (stats.byType?.capability_enable || 0) + (stats.byType?.capability_disable || 0) + (stats.byType?.capability_param || 0);
    if (stats.latest) {
      const info = getEventTypeInfo(stats.latest.event_type);
      $("#vhLatestEvent").innerHTML = `${info.icon} ${info.label} · ${formatDate(stats.latest.created_at)}`;
    }

    // Render history
    if (history.length === 0) {
      listEl.innerHTML = `<div class="p-empty" style="padding:40px;text-align:center;color:var(--p-muted)">No version history for this store</div>`;
      return;
    }

    listEl.innerHTML = history.map(entry => renderHistoryEntry(entry, tenantId)).join("");

    // Wire rollback buttons
    $$(".vh-rollback-btn").forEach(btn => {
      btn.onclick = async () => {
        const versionId = Number(btn.dataset.versionId);
        const tid = Number(btn.dataset.tenantId);
        if (!confirm("Are you sure you want to rollback to this version? This will revert all capability changes made after this point.")) return;

        try {
          const result = await api("/capabilities/rollback", "POST", { version_id: versionId });
          toast("Rolled back successfully");
          loadVersionHistory(tid);
          // Also refresh the main view
          render();
        } catch (e) {
          toast(e.message);
        }
      };
    });
  } catch (e) {
    listEl.innerHTML = `<div style="padding:20px;color:var(--p-danger);text-align:center">Failed to load history: ${esc(e.message)}</div>`;
  }
}

/* wire version history tab */
function wireVersionHistory() {
  // Mode tab for version history
  $$(".cap-mode-tab[data-mode='version-history']").forEach(btn => {
    btn.onclick = () => {
      $$(".cap-mode-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      $$(".cap-mode-panel").forEach(p => p.style.display = "none");
      const panel = $("#capModeVersionHistory");
      if (panel) panel.style.display = "block";

      // Load history when tab is shown
      const data = window.__capData;
      if (data) {
        const tenantId = data.composition?.tenant_id || data.tenant_id;
        loadVersionHistory(tenantId);
      }
    };
  });

  // Refresh button
  $("#vhRefresh")?.addEventListener("click", () => {
    const data = window.__capData;
    if (data) {
      const tenantId = data.composition?.tenant_id || data.tenant_id;
      loadVersionHistory(tenantId);
    }
  });

  // Filter change
  $("#vhFilterType")?.addEventListener("change", () => {
    const data = window.__capData;
    if (data) {
      const tenantId = data.composition?.tenant_id || data.tenant_id;
      loadVersionHistory(tenantId);
    }
  });

  // Auto-refresh
  let vhAutoRefreshTimer = null;
  function setupAutoRefresh() {
    const checkbox = $("#vhAutoRefresh");
    if (!checkbox) return;
    if (vhAutoRefreshTimer) clearInterval(vhAutoRefreshTimer);
    if (checkbox.checked) {
      vhAutoRefreshTimer = setInterval(() => {
        const panel = $("#capModeVersionHistory");
        if (panel && panel.style.display !== "none") {
          const data = window.__capData;
          if (data) {
            const tenantId = data.composition?.tenant_id || data.tenant_id;
            loadVersionHistory(tenantId);
          }
        }
      }, 30000);
    }
  }
  $("#vhAutoRefresh")?.addEventListener("change", setupAutoRefresh);

  // Initial setup when panel becomes visible
  // We'll trigger this in the mode tab click handler
}

/* Helper: escape HTML */
function esc(str) {
  if (str == null) return "";
  return String(str).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

screen("capabilities", { render: vCapabilities, wire: wireCapabilities });