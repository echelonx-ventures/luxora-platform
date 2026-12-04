"use strict";

/**
 * CKO REST Routes — JS Platform API for Canonical Knowledge Objects
 *
 * Routes:
 *   GET    /api/cko                    - List CKOs with filters
 *   GET    /api/cko/:cko_id            - Get a single CKO
 *   POST   /api/cko/validate           - Validate confidence/uncertainty
 *   GET    /api/cko/contradictions     - Find contradictions
 *   GET    /api/cko/search             - Search CKOs
 *   GET    /api/cko/stats              - Coverage/consistency stats
 *   GET    /api/cko/validate           - Validate entire knowledge base
 *   GET    /api/cko/certify            - Certify knowledge base
 *   GET    /api/cko/bootstrap          - Agent/developer digest
 *   GET    /api/cko/capabilities       - Project discovered capabilities
 */

const { KnowledgeBridge } = require("../cko-bridge.js");

module.exports = { domain: "cko", domainDisplay: "CKO", routes(kit) {
  const { bad, json, requirePlatform } = kit;
  /* a bridge failure is logged, never sent: its message can carry paths or Python tracebacks */
  const fail = (res, e, status) => { console.error("[cko]", e && e.message); bad(res, status && status < 500 ? String(e.message).slice(0, 200) : "Knowledge base unavailable", status || 500); };

  // Lazy initialization: only create the bridge when a request arrives
  let _bridge = null;
  const getBridge = () => {
    if (!_bridge) _bridge = new KnowledgeBridge();
    return _bridge;
  };

  /* the knowledge objects, filtered by kind, authority, lifecycle, owner, universe or confidence (platform admins) */
  function apiCkoList(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      const { kind, authority, lifecycle, owner, universe, activeOnly, minConfidence, maxUncertainty, limit } = Object.fromEntries(url.searchParams);
      try {
        const base = await getBridge().getBase();
        let objects = base.objects || [];

        if (kind) objects = objects.filter(o => o.kind === kind);
        if (authority) objects = objects.filter(o => o.authority === authority);
        if (lifecycle) objects = objects.filter(o => o.lifecycle === lifecycle);
        if (owner) objects = objects.filter(o => o.owner === owner);
        if (universe) objects = objects.filter(o => o.universe === universe);
        if (activeOnly === "true") objects = objects.filter(o =>
          ["ratified", "implemented", "operational"].includes(o.lifecycle)
        );
        if (minConfidence !== undefined) objects = objects.filter(o =>
          (o.confidence || 1.0) >= parseFloat(minConfidence)
        );
        if (maxUncertainty !== undefined) objects = objects.filter(o =>
          (o.uncertainty || 0.0) <= parseFloat(maxUncertainty)
        );
        if (limit) objects = objects.slice(0, parseInt(limit, 10));

        json(res, 200, {
          count: objects.length,
          objects: objects.map(o => ({
            cko_id: o.cko_id,
            kind: o.kind,
            title: o.title,
            statement: o.statement,
            universe: o.universe,
            authority: o.authority,
            owner: o.owner,
            lifecycle: o.lifecycle,
            version: o.version,
            confidence: o.confidence,
            uncertainty: o.uncertainty,
            effective_confidence: Math.max(0, (o.confidence || 1.0) - (o.uncertainty || 0.0)),
          })),
        });
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* one knowledge object by its id (platform admins) */
  function apiCkoGet(req, res, url, s, body, cko_id) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const base = await getBridge().getBase();
        const obj = base.get_object
          ? base.get_object(cko_id)
          : base.objects?.find(o => o.cko_id === cko_id);

        if (!obj) {
          return json(res, 404, { error: "CKO not found", cko_id });
        }

        json(res, 200, obj.to_dict ? obj.to_dict() : obj);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* checks a confidence and uncertainty pair against the knowledge rules (platform admins) */
  function apiCkoValidate(req, res, url, s, body) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const { cko_id } = body || {};
        const result = await getBridge().executePythonCLI(["confidence", ...(cko_id ? ["--cko-id", cko_id] : [])]);
        json(res, 200, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* the knowledge objects that contradict each other (platform admins) */
  function apiCkoContradictions(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const { failOnContradiction } = Object.fromEntries(url.searchParams);
        const result = await getBridge().executePythonCLI([
          "contradictions",
          ...(failOnContradiction === "true" ? ["--fail-on-contradiction"] : []),
        ]);
        json(res, 200, result);
      } catch (error) {
        const status = error.message.includes("exit 1") ? 409 : 500;
        fail(res, error, status);
      }
    })();
  }

  /* searches the knowledge objects by text (platform admins) */
  function apiCkoSearch(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const { q, limit } = Object.fromEntries(url.searchParams);
        if (!q) {
          return bad(res, 'Query parameter "q" is required', 400);
        }

        const terms = q.split(/\s+/);
        const results = await getBridge().search(terms, limit ? parseInt(limit, 10) : 20);
        json(res, 200, {
          query: q,
          count: results.length,
          results: results.map(r => ({
            cko_id: r.cko_id,
            kind: r.kind,
            title: r.title,
            statement: r.statement,
            confidence: r.confidence,
            uncertainty: r.uncertainty,
          })),
        });
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* coverage and consistency counts for the knowledge base (platform admins) */
  function apiCkoStats(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const result = await getBridge().stats();
        json(res, 200, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* validates the whole knowledge base (platform admins) */
  function apiCkoValidateAll(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const result = await getBridge().validate();
        json(res, result.accepted ? 200 : 400, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* certifies the knowledge base, or says what blocks it (platform admins) */
  function apiCkoCertify(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const result = await getBridge().certify();
        json(res, result.certified ? 200 : 400, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* a short digest of the knowledge base for an agent or developer (platform admins) */
  function apiCkoBootstrap(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const { format } = Object.fromEntries(url.searchParams);
        const result = await getBridge().bootstrap(format || "json");
        if (format === "md") {
          res.set("Content-Type", "text/markdown");
          return res.send(result);
        }
        json(res, 200, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  /* the capabilities discovered in the knowledge base (platform admins) */
  function apiCkoCapabilities(req, res, url, s) {
    if (!requirePlatform(s, res)) return;
    return (async () => {
      try {
        const { catalog, write, gate } = Object.fromEntries(url.searchParams);
        const result = await getBridge().capabilities(catalog, write === "true", gate === "true");
        const status = gate === "true" && result.changed ? 400 : 200;
        json(res, status, result);
      } catch (error) {
        fail(res, error);
      }
    })();
  }

  return [
    ["GET /api/cko", apiCkoList],
    ["POST /api/cko/validate", apiCkoValidate],
    ["GET /api/cko/contradictions", apiCkoContradictions],
    ["GET /api/cko/search", apiCkoSearch],
    ["GET /api/cko/stats", apiCkoStats],
    ["GET /api/cko/certify", apiCkoCertify],
    ["GET /api/cko/bootstrap", apiCkoBootstrap],
    ["GET /api/cko/capabilities", apiCkoCapabilities],
    ["GET /api/cko/:cko_id", apiCkoGet],
  ];
}};