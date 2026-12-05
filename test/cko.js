/* LUXORA Platform — canonical knowledge routes read from their owner (lib/routes/cko.js, lib/cko-bridge.js).
   The route behaviour is checked against a stubbed bridge everywhere; where the UCOS engine's environment
   is built (related/ucos-consolidation/.ec1-venv and its generated knowledge store), the same routes are
   also run against the real engine. */
"use strict";
const fs = require("fs"), path = require("path");
const { KnowledgeBridge } = require("../lib/cko-bridge.js");
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : ""))); };

function harness() {
  const kit = {
    bad: (res, msg, status) => { res.status = status || 400; res.body = { error: msg }; },
    json: (res, status, body) => { res.status = status; res.body = body; },
    requirePlatform: (s, res) => { if (s.platform_admin) return true; res.status = 403; res.body = { error: "Platform access required" }; return false; }
  };
  delete require.cache[require.resolve("../lib/routes/cko.js")];
  const table = require("../lib/routes/cko.js").routes(kit);
  const handler = key => (table.find(([k]) => k === key) || [])[1];
  const call = async (key, query = "", session = { platform_admin: { id: 1 } }, param) => {
    const res = { headers: {}, writeHead(st, h) { this.status = st; Object.assign(this.headers, h); }, end(t) { this.text = t; } };
    await handler(key)({}, res, new URL("http://x/api/cko" + query), session, {}, param);
    return res;
  };
  return { table, call };
}

(async () => {
  console.log("▸ THE ROUTES ARE READ-ONLY AND PLATFORM-ONLY");
  const { table, call } = harness();
  ok(table.length > 0 && table.every(([k]) => k.startsWith("GET ")), "every knowledge route is a GET — none writes", table.map(([k]) => k));
  ok(table[table.length - 1][0] === "GET /api/cko/:cko_id", "the :id route comes after every literal one");
  for (const [key] of table) {
    const r = await call(key, "", { platform_admin: null }, "X");
    if (r.status !== 403) { ok(false, `${key} refuses a non-platform session`, r.status); }
  }
  ok(true, "every route refuses a session without platform access");

  console.log("▸ THE ROUTES SHAPE WHAT THE OWNER RETURNS, AND INVENT NOTHING");
  const P = KnowledgeBridge.prototype, saved = { ...Object.fromEntries(Object.getOwnPropertyNames(P).map(n => [n, P[n]])) };
  P.registry = async () => ({ seal: "S", records: [
    { knowledge_id: "UKID-1", kind: "fact", authority: "engineering", universe: "CAPABILITY", title: "a" },
    { knowledge_id: "UKID-2", kind: "rule", authority: "constitutional", universe: "LAW", title: "b" },
    { knowledge_id: "UKID-3", kind: "fact", authority: "constitutional", universe: "LAW", title: "c" }] });
  P.record = async id => (id === "UKID-1" ? { knowledge_id: "UKID-1", provenance: [] } : null);
  P.relationships = async () => ({ seal: "G", relationships: [
    { relation: "related-to", source: "UKID-1", target: "UKID-2" },
    { relation: "conflicts-with", source: "UKID-2", target: "UKID-3" }] });
  P.search = async (terms, limit) => [{ cko_id: "UCKO-1", terms, limit }];
  P.bootstrap = async format => (format === "md" ? "# digest" : { rules: [] });
  P.stats = async () => { throw new Error("Traceback (most recent call last): /Users/someone/secret.py"); };

  let r = await call("GET /api/cko", "?kind=fact&authority=constitutional");
  ok(r.status === 200 && r.body.count === 1 && r.body.records[0].knowledge_id === "UKID-3" && r.body.total === 1, "the registry filters by kind and authority together", r.body);
  r = await call("GET /api/cko", "?limit=2");
  ok(r.body.count === 2 && r.body.total === 3 && r.body.seal === "S", "a limit caps the list and the total and the owner's seal are kept", r.body);
  ok(!("confidence" in r.body.records[0]), "no confidence is invented: nothing asserts one yet");
  r = await call("GET /api/cko/:cko_id", "", undefined, "UKID-1");
  ok(r.status === 200 && r.body.knowledge_id === "UKID-1", "one record is the owner's record");
  r = await call("GET /api/cko/:cko_id", "", undefined, "UKID-404");
  ok(r.status === 404, "an unknown reference is a 404, not an empty success");
  r = await call("GET /api/cko/contradictions");
  ok(r.status === 200 && r.body.count === 1 && r.body.conflicts[0].target === "UKID-3", "contradictions are the graph's conflicts-with relationships, nothing else", r.body);
  r = await call("GET /api/cko/search", "");
  ok(r.status === 400, "a search needs words");
  r = await call("GET /api/cko/search", "?q=reuse%20before&limit=5");
  ok(r.status === 200 && r.body.results[0].terms.join(" ") === "reuse before" && r.body.results[0].limit === 5, "search passes the words and the limit to the owner");
  r = await call("GET /api/cko/bootstrap", "?format=md");
  ok(r.status === 200 && /markdown/.test(r.headers["Content-Type"]) && r.text === "# digest", "the md digest is served as markdown");
  r = await call("GET /api/cko/stats");
  ok(r.status === 500 && !/Traceback|\/Users\//.test(JSON.stringify(r.body)), "an engine failure says the knowledge base is unavailable and leaks nothing", r.body);
  Object.assign(P, saved);

  const engine = path.join(__dirname, "..", "related", "ucos-consolidation");
  if (fs.existsSync(path.join(engine, ".ec1-venv", "bin", "python")) && fs.existsSync(path.join(engine, "knowledge", "canonical-knowledge.json"))) {
    console.log("▸ AGAINST THE REAL ENGINE");
    const live = harness();
    r = await live.call("GET /api/cko");
    ok(r.status === 200 && r.body.total > 0 && typeof r.body.seal === "string", "the registry lists canonical knowledge", { status: r.status, total: r.body && r.body.total });
    const first = r.body.records && r.body.records[0];
    r = await live.call("GET /api/cko/:cko_id", "", undefined, first && first.knowledge_id);
    ok(r.status === 200, "a listed record opens");
    r = await live.call("GET /api/cko/contradictions");
    ok(r.status === 200 && Number.isInteger(r.body.count), "contradictions are read from the knowledge graph", r.body && r.body.count);
    r = await live.call("GET /api/cko/capabilities");
    ok(r.status === 200 && typeof r.body.stale === "boolean", "the capability check reports whether the layer is stale, without writing");
  } else console.log("▸ AGAINST THE REAL ENGINE — not run: its environment is not built here (./bootstrap.sh and generate-prerequisites.sh)");

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
