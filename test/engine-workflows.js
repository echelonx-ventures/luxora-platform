/* LUXORA Platform — the UCOS engine's CI gates run from the root, projected from one source (WP-G step 1).
   Fails when a projection in .github/workflows/ucos-*.yml is missing, edited by hand, stale against the
   engine's own workflow, or left behind after the engine removed its source. */
"use strict";
const fs = require("fs"), path = require("path");
const W = require("../scripts/engine-workflows.js");
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + JSON.stringify(x) : ""))); };

console.log("▸ THE ENGINE'S GATES RUN FROM THE ROOT");
const d = W.drift();
ok(d.count > 0, "the engine declares gate workflows to project", d.count);
ok(!d.missing.length, "every engine workflow has its root projection (node scripts/engine-workflows.js)", d.missing);
ok(!d.stale.length, "no projection differs from what its source generates — none edited by hand", d.stale);
ok(!d.orphaned.length, "no projection outlives its source", d.orphaned);

console.log("▸ A PROJECTION CHANGES ONLY WHAT THE LOCATION REQUIRES");
const sample = [
  "name: Example gate", "on:", "  push:", "    branches: [\"**\"]", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:",
  "      - uses: actions/setup-python@v5", "        with:", "          cache: \"pip\"",
  "      - name: Upload", "        uses: actions/upload-artifact@v4", "        with:", "          path: |", "            reports/*.json", "            /tmp/x.json",
  "      - uses: actions/download-artifact@v4", "        with:", "          path: out", "      - run: ./verify.sh", ""
].join("\n");
const p = W.project(sample, "example.yml");
ok(p.includes(`working-directory: ${W.ENGINE}`), "run steps work in the engine's directory");
ok(p.includes(`${W.ENGINE}/reports/*.json`) && p.includes("            /tmp/x.json"), "relative artifact paths are prefixed; absolute ones are left alone");
ok(p.includes(`path: ${W.ENGINE}/out`), "a single-line artifact path is prefixed");
ok(p.includes(`cache-dependency-path: ${W.ENGINE}/pyproject.toml`), "the pip cache keys on the engine's own pyproject.toml");
ok(p.includes("- run: ./verify.sh") && p.includes('branches: ["**"]'), "commands and triggers are the engine's own, unchanged");
ok(p.startsWith("# GENERATED"), "a projection says it is generated and names its source");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
