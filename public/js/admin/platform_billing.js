/* LUXORA Platform — the platform_billing domain's store-console screens (_registry/business-domains.json).
   Loaded after the console shell (public/js/admin.js) in its scope; each screen registers its
   render, its wiring and its place in the nav. */
"use strict";

async function vBilling() {
  const [b, own] = await Promise.all([api("/admin/billing"), api("/modules")]);
  const canPay = !!(own.gates || {})["billing.self_pay"];
  let gws = [];
  if (canPay) { try { gws = (await api("/providers")).gateways; } catch (e) { console.error("[tolerated failure] js/admin/platform_billing.js", e); } }
  return `
  <div class="p-cards">
    <div class="p-stat"><em>Plan</em><b>${esc(b.subscription ? b.subscription.plan : "—")}</b><small>${b.subscription ? money(b.subscription.price_month) + "/mo · " + esc(b.subscription.status) : ""}</small></div>
    <div class="p-stat"><em>Products</em><b>${b.usage.products} / ${b.subscription ? b.subscription.max_products : "∞"}</b></div>
    <div class="p-stat"><em>Orders this month</em><b>${b.usage.ordersMonth} / ${b.subscription ? b.subscription.max_orders_month : "∞"}</b></div>
  </div>
  <div class="p-panel"><h2>Invoices <span class="p-tag" style="font-weight:400;font-size:11px;margin-left:10px">${canPay ? "self-service payment enabled (Billing Pro)" : "Billing Pro enables self-service payment"}</span></h2><table class="p-table"><thead><tr><th>Number</th><th>Period</th><th class="num">Amount</th><th>Status</th><th>Paid</th><th></th></tr></thead>
    <tbody id="invBody">${b.invoices.map(i => `<tr><td>${esc(i.number)}</td><td>${esc(i.period_start)} → ${esc(i.period_end || "")}</td><td class="num">${money(i.amount)}</td><td><span class="badge ${esc(i.status)}">${esc(i.status)}</span></td><td>${esc(i.paid_at || "—")}</td><td>${canPay && i.status !== "paid" ? `<select data-inv="${i.id}" class="p-btn sm">${gws.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select> <button class="p-btn sm primary" data-payinv="${i.id}">Pay</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="6" class="p-empty">No invoices</td></tr>'}</tbody></table></div>`;
}

/* what the store pays for what it can get, why, what it has taken, and add-ons it can buy */
const pbTerms = t => !t || t.model === "free" ? "Free" : t.model === "one_time" ? money(t.amount) + " once" : t.model === "recurring" ? money(t.amount) + " / " + (t.interval || "month") + (t.trial_days ? " · " + t.trial_days + "-day trial" : "") : money(t.amount) + " per " + (t.unit || "unit");
async function vPricing() {
  let pr; try { pr = await api("/admin/billing/pricing"); } catch (e) { console.error("[tolerated failure] js/admin/platform_billing.js", e); return ""; }
  const taken = pr.billed.filter(b => b.status !== "ended");
  return `<div class="p-panel"><h2>What you pay for ${pr.settings.mode === "free" ? '<span class="badge active">free billing</span>' : ""}</h2>
    <table class="p-table"><thead><tr><th>Item</th><th>Price</th><th>Status</th><th>Next</th></tr></thead><tbody>${taken.map(b => `<tr><td>${esc(b.name)}${b.units > 1 ? " × " + b.units : ""}</td><td>${esc(pbTerms(b))}</td><td><span class="badge ${esc(b.status)}">${esc(b.status)}</span></td><td class="p-tag">${esc(b.period_end || "")}</td></tr>`).join("") || '<tr><td colspan="4" class="p-empty">Nothing billed yet</td></tr>'}</tbody></table>
    <h3 style="margin-top:14px">Add-ons</h3>
    <div class="p-form"><div class="row">${pr.addons.filter(a => a.limit).map(a => { const it = pr.items.find(i => i.kind === "addon" && i.key === a.key) || {}; return `<label><span>${esc(a.name)} (${a.per} each · ${esc(pbTerms(it.terms))})</span><span style="display:flex;gap:6px"><input type="number" min="1" value="1" data-addonq="${esc(a.key)}"><button class="p-btn sm primary" data-addon="${esc(a.key)}">Buy</button><button class="p-btn sm" data-addonoff="${esc(a.key)}">Give up</button></span></label>`; }).join("")}</div></div>
    <details style="margin-top:12px"><summary>Price of everything you can get</summary><table class="p-table"><thead><tr><th>Kind</th><th>Item</th><th>Price</th><th>From</th></tr></thead><tbody>${pr.items.map(i => `<tr><td>${esc(i.kind)}</td><td>${esc(i.name)}</td><td>${esc(pbTerms(i.terms))}</td><td class="p-tag">${esc(i.label || "")}</td></tr>`).join("")}</tbody></table></details></div>`;
}
function wirePricing() {
  document.querySelectorAll("[data-addon]").forEach(b => b.onclick = async () => { const q = document.querySelector(`[data-addonq="${b.dataset.addon}"]`); try { await api("/admin/billing/addons", "POST", { key: b.dataset.addon, units: Number(q && q.value) || 1 }); toast("Add-on bought"); render(); } catch (e) { toast(e.message); } });
  document.querySelectorAll("[data-addonoff]").forEach(b => b.onclick = async () => { try { await api("/admin/billing/addons/" + b.dataset.addonoff, "DELETE"); toast("Add-on given up"); render(); } catch (e) { toast(e.message); } });
}
screen("billing", { render: async () => await vBilling() + await vPricing(), wire: async () => { wirePricing(); } });
