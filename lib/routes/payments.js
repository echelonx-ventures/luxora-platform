/* LUXORA Platform — payments domain routes (moved from lib/api.js; _registry/business-domains.json).
   Each handler answers one route of the payments domain. What it needs from the shared HTTP kit
   (lib/api.js) is passed in as `kit`. */
"use strict";

module.exports = { domain: "payments", routes(kit) {
  const { CFG, J, T, all, applyPaymentStatus, caps, customProviders, bad, connect, emitEvent, enabledCarriers, enabledNotifiers, enterprise, fintech, gatewaySecrets, get, handle, json, logAction, offers, ownerFor, paymentRegistry, reconcilePayment, registry, requireAdmin, requireSection, run, sec, stIn, stIs, states } = kit;
  /* ---- the store's own delivery gateways: email / SMS senders (Store console → Payments &
     notifications). Every provider declares its fields (lib/seed/providers.json →
     NOTIFICATION_PROVIDERS); this lists, saves and tests them generically. On the master store
     they are also the platform default sender (lib/mailer.js). Values are stored encrypted and
     only ever leave masked. */
  const NOTIFY = "notify:";
  const notifyDefs = t => registry.providerDefs("notification").concat(customProviders(t, "notification"));
  const channelsOf = id => require("../mailer.js").CHANNELS.filter(c => (c.providers || []).some(p => (typeof p === "string" ? p : p.key) === id)).map(c => c.key);
  const maskCfg = (p, cfg) => { const out = {}; for (const [k, v] of Object.entries(cfg || {})) out[k] = (p.fields || []).some(f => f.key === k && f.secret) ? (v ? "••••" + String(v).slice(-4) : "") : v; return out; };
  /* lists every email / SMS provider the platform declares, with its fields, whether this store has it
     enabled and live, and its stored values masked */
  function apiAdminNotifiers(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const t = T(s);
    const list = notifyDefs(t).map(p => {
      const row = get("SELECT enabled, mode, config FROM tenant_gateways WHERE tenant_id=? AND provider_id=?", t, NOTIFY + p.id);
      const cfg = row ? sec.unsealConfig(t, NOTIFY + p.id, row.config || "{}") : {};
      return { id: p.id, name: p.name, emoji: p.emoji, desc: p.desc || "", fields: p.fields || [], channels: channelsOf(p.id),
        local: require("../mailer.js").isLocal(p.id), enabled: !!(row && row.enabled), mode: row ? row.mode : "sandbox", config: maskCfg(p, cfg) };
    });
    const channels = require("../mailer.js").CHANNELS.map(c => ({ key: c.key, name: c.name }));
    json(res, 200, { notifiers: list, channels });
  }
  /* saves the store's email / SMS senders: enabled, mode and credentials, encrypted; a masked or empty
     value keeps what is stored */
  function apiAdminNotifiersPut(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    const t = T(s); const defs = notifyDefs(t);
    const list = Array.isArray(body.notifiers) ? body.notifiers : [];
    for (const [i, g] of list.entries()) {
      const p = defs.find(x => x.id === String(g.id)); if (!p) return bad(res, "Unknown notification provider: " + g.id, 400);
      const pid = NOTIFY + p.id;
      const row = get("SELECT config FROM tenant_gateways WHERE tenant_id=? AND provider_id=?", t, pid);
      /* a masked or empty value keeps what is stored; a typed value replaces it */
      const prior = row ? (J(row.config || "{}", {}) || {}) : {};
      const cfg = {};
      for (const f of p.fields || []) {
        const v = g.config && g.config[f.key];
        if (v != null && v !== "" && !String(v).startsWith("••••")) cfg[f.key] = sec.encryptSecret(String(v), t + "|" + pid + "|" + f.key);
        else if (prior[f.key] != null) cfg[f.key] = prior[f.key];
      }
      run(`INSERT INTO tenant_gateways(tenant_id,provider_id,enabled,is_primary,mode,config,position) VALUES(?,?,?,0,?,?,?)
           ON CONFLICT(tenant_id,provider_id) DO UPDATE SET enabled=excluded.enabled, mode=excluded.mode, config=excluded.config, position=excluded.position`,
        t, pid, g.enabled ? 1 : 0, g.mode === "live" ? "live" : "sandbox", JSON.stringify(cfg), i);
    }
    logAction(s, "notifiers.update", "gateway", null, { count: list.length }, req);
    json(res, 200, { ok: true });
  }
  /* sends one test message to the signed-in admin's own address through the store's transport */
  function apiAdminNotifierTest(req, res, url, s, body, channel) {
    return (async () => {
      if (!requireAdmin(s, res)) return;
      const mailer = require("../mailer.js"); const ch = mailer.channelOf(channel);
      /* the test goes to the address typed in, else to the admin's own account address for the
         channel's address kind when the account holds one */
      const me = s.user_id ? get("SELECT * FROM users WHERE id=? AND tenant_id=?", s.user_id, T(s)) : null;
      const to = String((body && body.to) || (me && me[ch.address]) || "");
      if (!to) return json(res, 200, { ok: false, needTo: true, message: "Where should the test " + ch.name + " go?" });
      const t = mailer.transportFor(T(s), ch.key);
      if (!t) return json(res, 200, { ok: false, message: "No live " + ch.name + " sender is configured for this store" + (T(s) ? " or the platform" : "") });
      const r = await mailer.send({ tenantId: T(s), channel: ch.key, to, subject: "Test message", text: "This is a test message from your store's " + ch.name + " settings." });
      logAction(s, "notifier.test", "gateway", t.provider, { channel: ch.key, sent: !!r.sent }, req);
      json(res, 200, r.sent ? { ok: true, message: "✓ Test " + ch.name.toLowerCase() + " sent to " + to + " via " + t.provider + (t.scope === "platform" ? " (platform sender)" : "") } : { ok: false, message: "Not sent: " + (r.error || "unknown error") });
    })();
  }


  /* lists the payment gateways the store can use in its country: the ones it holds, with credentials masked, then the rest it could enable */
  function apiAdminGateways(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    const t = T(s);
    const c = CFG(s);
    const country = registry.countryProfile(CFG(s).commerce.country);
    const reg = paymentRegistry(t);
    const rows = all("SELECT * FROM tenant_gateways WHERE tenant_id=? AND provider_id NOT LIKE 'ship:%' AND provider_id NOT LIKE 'notify:%' ORDER BY position", t);
    const known = new Set(rows.map(r => r.provider_id));
    const list = rows.map(r => {
      const p = reg.find(x => x.id === r.provider_id) || { id: r.provider_id, name: r.provider_id, emoji: "🔌", methods: ["card"], feePct: 0, fields: [] };
      let cfg = require("../db.js").readJson(r.config || "{}", {});
      cfg = sec.unsealConfig(t, r.provider_id, JSON.stringify(cfg));
      const masked = {};
      for (const [k, v] of Object.entries(cfg)) masked[k] = (p.fields || []).some(f => f.key === k && f.secret) ? (v ? "••••" + String(v).slice(-4) : "") : v;
      return { id: p.id, name: p.name, emoji: p.emoji, desc: p.desc, methods: p.methods, feePct: p.feePct, feeFixed: p.feeFixed, fields: p.fields, enabled: !!r.enabled, primary: !!r.is_primary, mode: r.mode, config: masked, available: registry.supports(p.id, country.code) };
    });
    for (const p of reg) if (!known.has(p.id) && registry.supports(p.id, country.code))
      list.push({ id: p.id, name: p.name, emoji: p.emoji, desc: p.desc, methods: p.methods, feePct: p.feePct, feeFixed: p.feeFixed, fields: p.fields, enabled: false, primary: false, mode: "sandbox", config: {}, available: true });
    json(res, 200, { gateways: list, country: { code: country.code, name: country.name, currency: country.currency }, carriers: enabledCarriers(t), notifiers: enabledNotifiers(t).map(n => ({ id: n.id, name: n.name, emoji: n.emoji })) });
  }
  /* replaces the store's gateway list: enabled, primary, mode and credentials (encrypted); a masked or omitted value keeps the stored one */
  function apiAdminGatewaysPut(req, res, url, s, body) {
    if (!requireAdmin(s, res)) return;
    if (!requireSection(s, res, "payments", "write")) return;
    const t = T(s);
    const list = Array.isArray(body.gateways) ? body.gateways : [];
    /* the console only ever holds masked secrets; a masked (or omitted) value on save keeps
       the stored one — deleting and re-inserting the list used to drop every key on re-save */
    const prior = {};
    for (const r of all("SELECT provider_id, config FROM tenant_gateways WHERE tenant_id=? AND provider_id NOT LIKE 'ship:%' AND provider_id NOT LIKE 'notify:%'", t)) { try { prior[r.provider_id] = JSON.parse(r.config || "{}"); } catch (e) { require("../logger.js").failed("lib/routes/payments.js", e); prior[r.provider_id] = {}; } }
    /* a gateway the platform declares, or one the store already holds; anything else would be a
       row no checkout can use */
    const declared = new Set(paymentRegistry(t).map(p => p.id));
    const stray = list.find(g => !declared.has(String(g && g.id)) && !(String(g && g.id) in prior));
    if (stray) return bad(res, "Unknown payment gateway: " + (stray && stray.id), 400);
    run("DELETE FROM tenant_gateways WHERE tenant_id=? AND provider_id NOT LIKE 'ship:%' AND provider_id NOT LIKE 'notify:%'", t);
    list.forEach((g, i) => {
      const cfg = {};
      const was = prior[String(g.id)] || {};
      for (const [k, v] of Object.entries(was)) if (!(g.config && k in g.config && g.config[k] !== "" && !String(g.config[k]).startsWith("••••"))) cfg[k] = v;
      for (const [k, v] of Object.entries(g.config || {})) if (v && !String(v).startsWith("••••") && !String(v).startsWith("lux.v1.")) cfg[k] = sec.encryptSecret(v, T(s) + "|" + g.id + "|" + k);
      const defP = paymentRegistry(t).find(x => x.id === g.id) || { fields: [] };
    const secretKeys = (defP.fields || []).filter(f => f.secret).map(f => f.key);
    for (const k of secretKeys) if (cfg[k] && !String(cfg[k]).startsWith("lux.v1.")) cfg[k] = sec.encryptSecret(cfg[k], t + "|" + g.id + "|" + k);
    run("INSERT INTO tenant_gateways(tenant_id,provider_id,enabled,is_primary,mode,config,position) VALUES(?,?,?,?,?,?,?)",
      t, String(g.id), g.enabled ? 1 : 0, g.primary ? 1 : 0, g.mode === "live" ? "live" : "sandbox", JSON.stringify(cfg), i);
    });
    logAction(s, "gateways.update", "gateway", null, { count: list.length });
    json(res, 200, { ok: true });
  }
  /* checks a gateway's credentials are complete and, for a live gateway, asks the provider */
  function apiAdminGatewayTest(req, res, url, s, body, id) {
    return (async () => {
    if (!requireAdmin(s, res)) return;
    const gw = paymentRegistry(T(s)).find(x => x.id === id);
    if (!gw) return bad(res, "Unknown gateway", 404);
    const row = get("SELECT * FROM tenant_gateways WHERE tenant_id=? AND provider_id=?", T(s), id);
    let cfg = sec.unsealConfig(T(s), id, (row && row.config) || "{}");
    const missing = (gw.fields || []).filter(f => !cfg[f.key] || String(cfg[f.key]).startsWith("••••"));
    const ok = missing.length === 0;
    let detail = "";
    if (ok && row.mode === "live") {
      const ping = await connect.ping({ provider: id, config: cfg });
      if (ping.live && !ping.ok) return json(res, 200, { ok: false, message: `Live verification failed: ${ping.error}` });
      detail = ping.live ? " (checked with the provider)" : "";
    }
    logAction(s, "gateway.test", "gateway", id, { ok, mode: row && row.mode });
    json(res, 200, { ok, message: ok ? `✓ ${gw.name} ${row.mode === "live" ? "live" : "sandbox"} connection verified${detail}` : `Missing credentials: ${missing.map(m => m.label).join(", ")}` });
    })();
  }
  /* the latest 200 payments with what can be done with each, and the refunds owed to customers */
  function apiAdminPayments(req, res, url, s) {
    if (!requireAdmin(s, res)) return;
    /* each row says what can be done with it: a live pending payment can be checked with its
       gateway, one settled offline (the offlinePaymentMethods registry) recorded as received */
    const offline = registry.list("offlinePaymentMethods").map(m => typeof m === "string" ? m : m.key);
    const rows = all("SELECT p.*, o.num order_num, o.status order_status FROM payments p LEFT JOIN orders o ON o.id=p.order_id WHERE p.tenant_id=? ORDER BY p.created_at DESC, p.id DESC LIMIT 200", T(s));
    json(res, 200, { payments: rows.map(p => ({ ...p, offline: !p.live && offline.includes(String(p.method)) })), owed: require("../refunds.js").owing(T(s)) });
  }
  /* refunds all or part of a payment through its gateway, or records one made in the gateway's dashboard */
  async function apiAdminPaymentRefund(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    const p = get("SELECT * FROM payments WHERE id=? AND tenant_id=?", Number(id), T(s));
    if (!p) return bad(res, "Unknown payment", 404);
    /* all of it, or part: the money goes back through its gateway (lib/refunds.js); manual records
       a refund already made in the gateway's own dashboard */
    let done;
    try { done = await require("../refunds.js").refund(T(s), p, body.amount == null || body.amount === "" ? null : Number(body.amount), { manual: !!body.manual, reason: body.reason, actor: s.platform_admin ? s.platform_admin.email : "user:" + s.user_id }); }
    catch (e) { if (!e.status) throw e; return bad(res, e.message, e.status); }
    const gatewayRefund = done.gateway;
    let claw = null; if (p.order_id && done.full) { const ord = get("SELECT num FROM orders WHERE id=?", p.order_id); try { claw = offers.reverseRedemption(T(s), { order_id: p.order_id, order_num: ord && ord.num }); } catch (e) { console.error("clawback:", e.message); } }
    logAction(s, "payment.refund", "payment", p.id, { amount: done.amount, gateway: p.gateway, clawback: claw && claw.voided, gateway_refund: gatewayRefund, manual: !!(p.live && body.manual) });
    if (p.order_id) { const onum = (get("SELECT num FROM orders WHERE id=?", p.order_id) || {}).num; emitEvent(T(s), "order.refunded", { payment_id: p.id, amount: done.amount, num: onum }, onum); }
    json(res, 200, { ok: true, amount: done.amount, full: done.full, clawback: claw && claw.voided || 0, gateway_refund: gatewayRefund });
  }
  /* shows the call this store would make to a gateway from its integration spec — method, endpoint and body, with credentials as placeholders */
  function apiGatewayPreview(req, res, url, s, body, id) { if (!requireAdmin(s, res)) return; json(res, 200, enterprise.gatewayPreview(String(id || ""), T(s))); }
  /* staff: ask the gateway now (live), or record money received offline (cash, a transfer) */
  async function apiAdminPaymentReconcile(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    if (!requireSection(s, res, "payments", "write")) return;
    const p = get("SELECT * FROM payments WHERE id=? AND tenant_id=?", Number(id), T(s));
    if (!p) return bad(res, "Unknown payment", 404);
    if (!p.live) return bad(res, "This payment was not taken through a live gateway — record it as received if the money arrived", 409);
    const r = await reconcilePayment(p, "console");
    logAction(s, "payment.reconcile", "payment", p.id, { gateway: p.gateway, result: r.status || r.reason }, req);
    if (!r.ok && r.reason) return bad(res, "Could not check with " + p.gateway + ": " + r.reason, 502);
    json(res, 200, { ok: true, result: r, payment: get("SELECT * FROM payments WHERE id=?", p.id) });
  }
  /* records a payment settled offline (cash, a transfer) as received, releasing its order */
  function apiAdminPaymentReceived(req, res, url, s, body, id) {
    if (!requireAdmin(s, res)) return;
    if (!requireSection(s, res, "payments", "write")) return;
    const p = get("SELECT * FROM payments WHERE id=? AND tenant_id=?", Number(id), T(s));
    if (!p) return bad(res, "Unknown payment", 404);
    const offline = registry.list("offlinePaymentMethods").map(m => typeof m === "string" ? m : m.key);
    if (p.live || !offline.includes(String(p.method))) return bad(res, "Only a payment settled offline (" + offline.join(", ") + ") is recorded by hand — a gateway payment is confirmed by its gateway", 409);
    const r = applyPaymentStatus(p, { status: states.first("payment", "settled") }, p.gateway, "manual");
    if (r.unchanged) return bad(res, "This payment is already " + r.status, 409);
    logAction(s, "payment.received", "payment", p.id, { method: p.method, amount: p.amount, note: String((body && body.note) || "").slice(0, 200) }, req);
    json(res, 200, { ok: true, payment: get("SELECT * FROM payments WHERE id=?", p.id) });
  }
  /* ---------- Fintech ----------
     each rail answers only where its capability is switched on for the store (⚙️ Capabilities);
     its settings are that capability's parameters, read by lib/fintech.js */
  const railOn = (s, res, key) => {
    if (caps.on(T(s), key)) return true;
    bad(res, (caps.catalogRow(key) || { label: key }).label + " is not switched on for this store", 404);
    return false;
  };
  /* the signed-in owner's UPI addresses and their default */
  function apiFinUpi(req, res, url, s) {
    if (!railOn(s, res, "upi_collect")) return;
    json(res, 200, fintech.upi(T(s), ownerFor(s)));
  }
  /* adds a UPI address for the signed-in owner */
  function apiFinUpiAdd(req, res, url, s, body) {
    if (!railOn(s, res, "upi_collect")) return;
    if (!body.vpa) return bad(res, "VPA required");
    json(res, 200, { handle: fintech.addUpi(T(s), ownerFor(s), String(body.vpa), body.name) });
  }
  /* asks a payer's UPI address for an amount, credited to the signed-in owner when settled */
  function apiFinUpiCollect(req, res, url, s, body) {
    if (!railOn(s, res, "upi_collect")) return;
    try { json(res, 200, { collect: fintech.collectUpi(T(s), ownerFor(s), String(body.payer_vpa || ""), body.amount, body.currency, body.note) }); }
    catch (e) { bad(res, e.message); }
  }
  /* settles a UPI collect request as paid or failed, once */
  function apiFinUpiSettle(req, res, url, s, body, id) {
    if (!railOn(s, res, "upi_collect")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { collect: fintech.settleCollect(T(s), Number(id), body.failed ? false : true) }); }
    catch (e) { bad(res, e.message); }
  }
  /* issues a QR record of a registry kind */
  function apiFinQrCreate(req, res, url, s, body) {
    if (!railOn(s, res, "qr_pay")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { qr: fintech.createQr(T(s), body) }); } catch (e) { bad(res, e.message); }
  }
  /* counts a scan of a QR record */
  function apiFinQrScan(req, res, url, s, body, id) {
    if (!railOn(s, res, "qr_pay")) return;
    try { json(res, 200, { qr: fintech.scanQr(T(s), Number(id)) }); } catch (e) { bad(res, e.message); }
  }
  /* issues a payment link payable until it expires */
  function apiFinLinkCreate(req, res, url, s, body) {
    if (!railOn(s, res, "payment_links")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { link: fintech.createLink(T(s), body) }); } catch (e) { bad(res, e.message); }
  }
  /* pays a payment link by its token, crediting its owner */
  function apiFinLinkPay(req, res, url, s, body, token) {
    if (!railOn(s, res, "payment_links")) return;
    try { json(res, 200, { link: fintech.payLink(T(s), String(token)) }); } catch (e) { bad(res, e.message); }
  }
  /* registers an auto-debit mandate with a cap for the signed-in owner */
  function apiFinMandateRegister(req, res, url, s, body) {
    if (!railOn(s, res, "mandates")) return;
    try { json(res, 200, { mandate: fintech.registerMandate(T(s), { ...body, owner: ownerFor(s) }) }); }
    catch (e) { bad(res, e.message); }
  }
  /* charges a mandate from its owner's wallet, within its cap */
  function apiFinMandateCharge(req, res, url, s, body, id) {
    if (!railOn(s, res, "mandates")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { mandate: fintech.chargeMandate(T(s), Number(id), body.amount) }); }
    catch (e) { bad(res, e.message); }
  }
  /* holds an amount in escrow for a seller */
  function apiFinEscrowHold(req, res, url, s, body) {
    if (!railOn(s, res, "escrow")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { escrow: fintech.hold(T(s), body.order_id, ownerFor(s), String(body.seller || ""), body.amount, body.currency, body.meta) }); }
    catch (e) { bad(res, e.message); }
  }
  /* pays an escrow hold to its seller, unless it is in dispute */
  function apiFinEscrowRelease(req, res, url, s, body, id) {
    if (!railOn(s, res, "escrow")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { escrow: fintech.releaseEscrow(T(s), Number(id)) }); } catch (e) { bad(res, e.message); }
  }
  /* opens or closes a dispute on an escrow hold */
  function apiFinEscrowDispute(req, res, url, s, body, id) {
    if (!railOn(s, res, "escrow")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { escrow: fintech.disputeEscrow(T(s), Number(id), body.open === false ? false : true) }); }
    catch (e) { bad(res, e.message); }
  }
  /* settles a pending split by hand: every party is paid, once */
  function apiFinSplitSettle(req, res, url, s, body, id) {
    if (!railOn(s, res, "split_payments")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { split: fintech.settleSplit(T(s), Number(id)) }); } catch (e) { bad(res, e.message); }
  }
  /* divides a payment between parties; each is paid now, or once the payment is captured where the store settles later */
  function apiFinSplit(req, res, url, s, body) {
    if (!railOn(s, res, "split_payments")) return;
    if (!requireAdmin(s, res)) return;
    try { json(res, 200, { split: fintech.splitPayment(T(s), body.payment_id, body.order_id, body.amount, body.splits) }); }
    catch (e) { bad(res, e.message); }
  }

  return [
    ["GET /api/fintech/upi", apiFinUpi],
    ["POST /api/fintech/upi", apiFinUpiAdd],
    ["POST /api/fintech/upi/collect", apiFinUpiCollect],
    ["POST /api/fintech/upi/collect/:id", (r, re, u, s, b, p) => apiFinUpiSettle(r, re, u, s, b, p)],
    ["POST /api/fintech/qr", apiFinQrCreate],
    ["POST /api/fintech/qr/:id/scan", (r, re, u, s, b, p) => apiFinQrScan(r, re, u, s, b, p)],
    ["POST /api/fintech/links", apiFinLinkCreate],
    ["POST /api/fintech/links/:token/pay", (r, re, u, s, b, p) => apiFinLinkPay(r, re, u, s, b, p)],
    ["POST /api/fintech/mandates", apiFinMandateRegister],
    ["POST /api/fintech/mandates/:id/charge", (r, re, u, s, b, p) => apiFinMandateCharge(r, re, u, s, b, p)],
    ["POST /api/fintech/escrow", apiFinEscrowHold],
    ["POST /api/fintech/escrow/:id/release", (r, re, u, s, b, p) => apiFinEscrowRelease(r, re, u, s, b, p)],
    ["POST /api/fintech/escrow/:id/dispute", (r, re, u, s, b, p) => apiFinEscrowDispute(r, re, u, s, b, p)],
    ["POST /api/fintech/splits", apiFinSplit],
    ["POST /api/fintech/splits/:id/settle", (r, re, u, s, b, p) => apiFinSplitSettle(r, re, u, s, b, p)],
    /* the store's email / SMS senders, from each provider's declared fields */
    ["GET /api/admin/notifiers", apiAdminNotifiers],
    ["PUT /api/admin/notifiers", apiAdminNotifiersPut],
    ["POST /api/admin/notifiers/test/:channel", (r, re, u, s, b, p) => apiAdminNotifierTest(r, re, u, s, b, p)],
    ["GET /api/admin/gateways", apiAdminGateways],
    ["PUT /api/admin/gateways", apiAdminGatewaysPut],
    ["POST /api/admin/gateways/:id/test", (r, re, u, s, b, p) => apiAdminGatewayTest(r, re, u, s, b, p)],
    ["GET /api/admin/payments", apiAdminPayments],
    ["POST /api/admin/payments/:id/refund", (r, re, u, s, b, p) => apiAdminPaymentRefund(r, re, u, s, b, p)],
    ["POST /api/admin/payments/:id/reconcile", (r, re, u, s, b, p) => apiAdminPaymentReconcile(r, re, u, s, b, p)],
    ["POST /api/admin/payments/:id/received", (r, re, u, s, b, p) => apiAdminPaymentReceived(r, re, u, s, b, p)],
    ["POST /api/admin/gateway/preview/:id", (r, re, u, s, b, p) => apiGatewayPreview(r, re, u, s, b, p)]
  ];
} };
