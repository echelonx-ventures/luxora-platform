/* LUXORA Platform — canonical knowledge, read from its owner (platform admins only).

   The UCOS engine owns canonical knowledge (UKDA / UKIP); lib/cko-bridge.js runs its commands.
   These routes add no model and no vocabulary of their own, and every one is read-only.

     GET /api/cko                  the canonical registry, filtered by kind, authority or universe
     GET /api/cko/:id              one record with its provenance
     GET /api/cko/contradictions   knowledge declared in conflict (UKIP's conflicts-with relationships)
     GET /api/cko/search?q=        full-text search
     GET /api/cko/stats            coverage and consistency counts
     GET /api/cko/certify          certification, or what blocks it
     GET /api/cko/bootstrap        the digest for an agent or developer (json or md)
     GET /api/cko/capabilities     whether the canonical layer is current with the capability catalogue

   Knowledge confidence is owned by engine/knowledge/ukip/confidence.py on the UCXI context
   registry. Nothing asserts or persists one yet, so no route reports a confidence value. */
"use strict";

const { KnowledgeBridge } = require("../cko-bridge.js");

/* the relation the knowledge graph uses for declared conflict (uckp.relation-type) */
const CONFLICT_RELATION = "conflicts-with";

module.exports = { domain: "cko", domainDisplay: "CKO", routes(kit) {
  const { bad, json, requirePlatform } = kit;
  /* an engine failure is logged, never sent: its message can carry paths or Python tracebacks */
  const fail = (res, e) => { console.error("[cko]", e && e.message); bad(res, e && e.status === 504 ? "Knowledge engine timed out" : "Knowledge base unavailable", (e && e.status) || 500); };
  let bridge = null;
  const engine = () => (bridge = bridge || new KnowledgeBridge());
  const serve = (res, work) => work().catch(e => fail(res, e));
  const param = (url, name) => url.searchParams.get(name) || "";

  /* the canonical knowledge registry, filtered by kind, authority or universe (platform admins) */
  function apiCkoList(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => {
      const reg = await engine().registry();
      const want = { kind: param(url, "kind"), authority: param(url, "authority"), universe: param(url, "universe") };
      let records = (reg.records || []).filter(r => Object.entries(want).every(([k, v]) => !v || r[k] === v));
      const total = records.length, limit = Math.max(0, parseInt(param(url, "limit"), 10) || 0);
      if (limit) records = records.slice(0, limit);
      json(res, 200, { count: records.length, total, seal: reg.seal, records });
    });
  }

  /* one canonical knowledge record with its provenance (platform admins) */
  function apiCkoGet(req, res, url, s, body, id) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => {
      const record = await engine().record(id);
      if (!record) return json(res, 404, { error: "No knowledge record with that reference", reference: id });
      json(res, 200, record);
    });
  }

  /* the knowledge declared in conflict, from the knowledge graph's own relationships (platform admins) */
  function apiCkoContradictions(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => {
      const graph = await engine().relationships();
      const conflicts = (graph.relationships || []).filter(r => r.relation === CONFLICT_RELATION);
      json(res, 200, { count: conflicts.length, conflicts, seal: graph.seal });
    });
  }

  /* full-text search of canonical knowledge (platform admins) */
  function apiCkoSearch(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    const q = param(url, "q").trim();
    if (!q) return bad(res, 'Give the words to search for as "q"', 400);
    return serve(res, async () => {
      const results = await engine().search(q.split(/\s+/), Math.max(1, parseInt(param(url, "limit"), 10) || 20));
      json(res, 200, { query: q, count: results.length, results });
    });
  }

  /* coverage and consistency counts for canonical knowledge (platform admins) */
  function apiCkoStats(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => json(res, 200, await engine().stats()));
  }

  /* certifies canonical knowledge, or says what blocks it (platform admins) */
  function apiCkoCertify(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => json(res, 200, await engine().certify()));
  }

  /* the digest of canonical knowledge for an agent or developer, as json or md (platform admins) */
  function apiCkoBootstrap(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    const format = param(url, "format") === "md" ? "md" : "json";
    return serve(res, async () => {
      const digest = await engine().bootstrap(format);
      if (format === "json") return json(res, 200, digest);
      res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" });
      res.end(String(digest));
    });
  }

  /* whether the canonical layer is current with the capability catalogue; never writes (platform admins) */
  function apiCkoCapabilities(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return serve(res, async () => json(res, 200, await engine().capabilities()));
  }

  return [
    ["GET /api/cko", apiCkoList],
    ["GET /api/cko/contradictions", apiCkoContradictions],
    ["GET /api/cko/search", apiCkoSearch],
    ["GET /api/cko/stats", apiCkoStats],
    ["GET /api/cko/certify", apiCkoCertify],
    ["GET /api/cko/bootstrap", apiCkoBootstrap],
    ["GET /api/cko/capabilities", apiCkoCapabilities],
    ["GET /api/cko/:cko_id", apiCkoGet],
  ];
}};
