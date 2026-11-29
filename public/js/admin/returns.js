/* LUXORA Platform — the returns domain's store-console screens (_registry/business-domains.json).
   Loaded after the console shell (public/js/admin.js) in its scope; each screen registers its
   render, its wiring and its place in the nav. */
"use strict";

/* an open return can have its item decided: each decision is a row of the store's list, and says
   where the return moves (refunded, rejected…), whether the item goes back on the shelf and
   whether the refund is store credit */
screen("returns", { render: async () => { await loadSM(); return await entityTable("ret", { rowExtra: r => smIs("return", r.status, "terminal") ? "" : `<button class="p-btn sm primary" data-act="ret-decide" data-id="${esc(r.id)}" data-ref="${esc(r.ref || r.id)}">Decide</button>` }); } });
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest('[data-act="ret-decide"]');
  if (!b) return;
  let list = [];
  try { list = (await api("/admin/returns")).dispositions || []; } catch (x) { return toast(x.message); }
  const what = d => [d.to ? "moves it to " + d.to : "", d.restock ? "puts the item back on the shelf" : "", d.credit ? "refunds as store credit" : ""].filter(Boolean).join(", ") || "recorded on the return";
  const m = modal(`<div class="p-modal-head"><h3>Decide return ${esc(b.dataset.ref)}</h3><button data-mclose>✕</button></div>
    <div class="p-form">${list.map((d, i) => `<label style="display:flex;gap:8px;align-items:flex-start"><input type="radio" name="retDisp" value="${esc(d.key)}" ${i ? "" : "checked"}><span><b>${esc(d.name)}</b><br><span class="p-tag">${esc(what(d))}</span></span></label>`).join("")}
      <label><span>Note (optional)</span><input id="retNote" maxlength="200"></label>
      <button class="p-btn primary" id="retRecord">Record</button></div>`);
  m.querySelector("[data-mclose]").onclick = () => { m.innerHTML = ""; };
  m.querySelector("#retRecord").onclick = async () => {
    const pick = m.querySelector("input[name=retDisp]:checked");
    if (!pick) return toast("Choose what was decided");
    const note = m.querySelector("#retNote").value.trim();
    try {
      await api(`/admin/returns/${b.dataset.id}/disposition`, "PUT", { disposition: pick.value, extra: note ? { note } : {} });
      m.innerHTML = ""; toast("Recorded: " + pick.value); render();
    } catch (x) { toast(x.message); }
  };
});
