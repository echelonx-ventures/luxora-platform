/* LUXORA Platform — transport to the UCOS engine's canonical knowledge (UKDA / UKIP).

   The engine owns canonical knowledge: the object model, its vocabularies, integrity, the
   knowledge graph and its relationships (related/ucos-consolidation/engine/knowledge). This
   module carries no copy of any of that. It runs the owner's own commands and hands back their
   JSON, so a change to the model is a change in one place.

     knowledge  — engine.knowledge.cli       search, stats, certify, bootstrap, capabilities
     ukip       — engine.knowledge.ukip.cli  registry, record, relate

   The interpreter is the engine's canonical environment when present (.ec1-venv, built by its
   bootstrap.sh), else UCOS_PYTHON, else python3. Read-only: no command here writes. */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path");

const ENGINE = path.join(__dirname, "..", "related", "ucos-consolidation");
const MODULES = { knowledge: "engine.knowledge.cli", ukip: "engine.knowledge.ukip.cli" };
const TIMEOUT_MS = Number(process.env.UCOS_BRIDGE_TIMEOUT_MS) || 60000;

function interpreter() {
  const venv = path.join(ENGINE, ".ec1-venv", "bin", "python");
  if (fs.existsSync(venv)) return venv;
  return process.env.UCOS_PYTHON || "python3";
}

/* run one owner command; resolves its parsed JSON (or its text when it prints text) */
function run(owner, args, { allowExit = [] } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(interpreter(), ["-m", MODULES[owner], ...args], { cwd: ENGINE, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { proc.kill("SIGKILL"); reject(Object.assign(new Error("knowledge engine timed out"), { status: 504 })); }, TIMEOUT_MS);
    proc.stdout.on("data", d => { out += d; });
    proc.stderr.on("data", d => { err += d; });
    proc.on("error", e => { clearTimeout(timer); reject(e); });
    proc.on("close", code => {
      clearTimeout(timer);
      if (code !== 0 && !allowExit.includes(code)) return reject(Object.assign(new Error(`knowledge engine exited ${code}: ${err.trim().slice(0, 300)}`), { exitCode: code }));
      const text = out.trim();
      try { resolve({ code, data: JSON.parse(text) }); } catch (e) { resolve({ code, data: text }); }
    });
  });
}

class KnowledgeBridge {
  constructor(options = {}) { this.store = options.storeDir ? ["--store", options.storeDir] : []; }
  /* the canonical knowledge registry: every record's id, kind, authority, universe and title */
  async registry() { return (await run("ukip", ["registry", ...this.store])).data; }
  /* one record with its provenance; null when the owner knows no such reference */
  async record(reference) {
    try { return (await run("ukip", ["record", reference, ...this.store])).data; }
    catch (e) { if (e.exitCode) return null; throw e; }
  }
  /* the resolved relationships of the knowledge graph (exit 1 = dangling ones exist; still reported) */
  async relationships() { return (await run("ukip", ["relate", ...this.store], { allowExit: [1] })).data; }
  async search(terms, limit = 20) { return (await run("knowledge", ["search", ...terms, "--limit", String(limit), ...this.store])).data; }
  async stats() { return (await run("knowledge", ["stats", ...this.store])).data; }
  async certify() { return (await run("knowledge", ["certify", ...this.store], { allowExit: [1] })).data; }
  async bootstrap(format = "json") { return (await run("knowledge", ["bootstrap", "--format", format === "md" ? "md" : "json", ...this.store])).data; }
  /* is the canonical layer current with the capability catalogue? read-only (never --write) */
  async capabilities(catalog = null) {
    const r = await run("knowledge", ["capabilities", "--gate", ...(catalog ? ["--catalog", catalog] : []), ...this.store], { allowExit: [1] });
    return { stale: r.code === 1, ...(typeof r.data === "object" && r.data ? r.data : { report: r.data }) };
  }
}

module.exports = { KnowledgeBridge, run };
