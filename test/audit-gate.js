/* LUXORA Platform — the hard-coding audit only goes down.
   Runs scripts/audit-hardcoding.js and compares what it finds with the committed baseline
   (scripts/audit-baseline.json): every place logic branches on a registry value, every literal
   fallback to one, and every seed-sized constant left in lib/. A literal is counted per file and
   per value (line numbers move; the value does not), so the gate fails when:
     - a file branches on, or falls back to, a registry value more often than the baseline allows;
     - a seed-sized constant appears, or an allowed one grows.
   When a change removes hits, the gate passes and says so; record the lower count with
     npm run audit:baseline
   so the ratchet holds it. A registry that gains a value an existing literal happens to spell
   shows up here too — review it, then refresh the baseline if it is a word collision. */
"use strict";
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const BASELINE = path.join(ROOT, "scripts", "audit-baseline.json");
const OUT = path.join(os.tmpdir(), "audit-gate-" + process.pid + ".json");
const GATED = ["branch", "fallback"];

let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + (typeof x === "string" ? x : JSON.stringify(x, null, 1)) : ""))); };

/* ─── SQL text is SQL, never JavaScript ───────────────────────────────────────────────────────
   On 6–7 December 2026 a rewrite "for Postgres" left code inside SQL strings, for example
   "UPDATE orders SET delivered_at=COALESCE(delivered_at, D.nowExpr())", and an INSERT column list
   reading "(…,params,note=?,active,…)". Each parsed as JavaScript and failed only when the statement
   ran: order fulfilment, webhooks, unsubscribe and rule saving all threw. lib/sql.js already
   translates SQLite's dialect for Postgres, so no SQL string needs a JavaScript call inside it.
   This section reads every string literal in server.js and lib/ (template ${…} parts are code and
   are skipped) and refuses a method call written inside SQL text, and an "=" inside an INSERT's
   column list. `node test/audit-gate.js --sql-only` runs this section alone (the pre-commit hook). */
/* the text of every string literal in a source, with its line; ${…} inside a template is replaced by a
   placeholder because it is code. Comments are skipped. A "/" that can start a regular expression is
   read as one, so a quote inside a regex is not mistaken for a string. */
function literals(src) {
  const out = []; let i = 0, line = 1; const n = src.length;
  const prevSignificant = () => { let j = i - 1; while (j >= 0 && /\s/.test(src[j])) j--; return j < 0 ? "" : src[j]; };
  while (i < n) {
    const c = src[i];
    if (c === "\n") { line++; i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") line++; i++; } i += 2; continue; }
    if (c === "/" && /^$|[(,=:[!&|?{};+\-*%<>~^]$/.test(prevSignificant())) {
      i++; let cls = false;
      while (i < n && src[i] !== "\n") { if (src[i] === "\\") { i += 2; continue; } if (src[i] === "[") cls = true; else if (src[i] === "]") cls = false; else if (src[i] === "/" && !cls) break; i++; }
      i++; continue;
    }
    if (c === "'" || c === '"') {
      const start = line; let s = ""; i++;
      while (i < n && src[i] !== c && src[i] !== "\n") { if (src[i] === "\\") { s += src[i + 1] || ""; i += 2; continue; } s += src[i++]; }
      i++; out.push({ line: start, text: s }); continue;
    }
    if (c === "`") {
      const start = line; let s = ""; i++;
      while (i < n && src[i] !== "`") {
        if (src[i] === "\\") { s += src[i + 1] || ""; i += 2; continue; }
        if (src[i] === "$" && src[i + 1] === "{") {
          let depth = 1; i += 2;
          while (i < n && depth) { if (src[i] === "{") depth++; else if (src[i] === "}") depth--; else if (src[i] === "\n") line++; i++; }
          s += "?"; continue;
        }
        if (src[i] === "\n") line++;
        s += src[i++];
      }
      i++; out.push({ line: start, text: s }); continue;
    }
    i++;
  }
  return out;
}

/* a whole statement, or a fragment of one that is concatenated (") AND (x<=…) ORDER BY id") —
   fragments are recognised by SQL's upper-case words, which prose and identifiers rarely use */
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|REPLACE)\b|\b(INSERT\s+(OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|SELECT\s+.+\s+FROM)\b/i;
const SQL_FRAGMENT = /\b(WHERE|AND|OR|SET|VALUES|FROM|ORDER BY|GROUP BY|LIMIT|COALESCE|IS NULL|NOT IN|IN \()/;
const JS_CALL = /\b[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*\(\s*\)/;          // D.nowExpr()  db().x()
const INSERT_COLS = /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?\w+"?\s*\(([^)]*)\)/gi;

function findings(src) {
  const out = [];
  for (const { line, text } of literals(src)) {
    if (!SQL.test(text) && !SQL_FRAGMENT.test(text)) continue;
    const call = text.match(JS_CALL);
    if (call) out.push({ line, rule: "javascript call inside SQL", at: call[0] });
    for (const m of text.matchAll(INSERT_COLS)) if (m[1].includes("=")) out.push({ line, rule: "= inside an INSERT column list", at: m[1].trim().slice(0, 80) });
  }
  return out;
}

function sources() {
  const files = [path.join(ROOT, "server.js")];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".js")) files.push(p); } };
  walk(path.join(ROOT, "lib"));
  return files;
}

function sqlGuard() {
  console.log("▸ THE GUARD CATCHES WHAT BROKE ON 6–7 DECEMBER");
  const bad1 = 'D.run("UPDATE orders SET delivered_at=COALESCE(delivered_at, D.nowExpr()) WHERE id=?", id);';
  const bad2 = 'D.run("INSERT INTO applicability_rules(tenant_id,subject_type,params,note=?,active) VALUES(?,?,?,?,?)", a);';
  const bad3 = 'D.run(`UPDATE ${t} SET opened_at=COALESCE(opened_at, D.nowExpr()), opens=opens+1 WHERE id=?`, id);';
  const bad4 = 'D.all("SELECT id FROM w WHERE status IN (" + s + ") AND (next_retry_at IS NULL OR next_retry_at<=D.nowExpr()) LIMIT ?", n);';
  ok(findings(bad4).some(f => f.rule.startsWith("javascript")), "a call inside a concatenated SQL fragment", findings(bad4));
  ok(findings(bad1).some(f => f.rule.startsWith("javascript")), "a call written inside a quoted SQL string", findings(bad1));
  ok(findings(bad2).some(f => f.rule.startsWith("=")), "an = inside an INSERT column list", findings(bad2));
  ok(findings(bad3).some(f => f.rule.startsWith("javascript")), "a call inside the text of a template literal", findings(bad3));

  console.log("▸ AND LETS CORRECT CODE THROUGH");
  const good = [
    'D.run("UPDATE orders SET delivered_at=COALESCE(delivered_at, datetime(\'now\')) WHERE id=?", id);',
    'D.run("UPDATE t SET updated_at=" + D.nowExpr() + " WHERE id=?", id);',
    'D.run(`UPDATE ${table} SET n=n+1, at=${D.nowExpr()} WHERE id=?`, id);',
    'D.run("INSERT INTO t(a,b,c) VALUES(?,?,?)", 1, 2, 3); // D.nowExpr() in a comment',
    'const re = /"SELECT x.y() FROM t"/; D.get("SELECT json_extract(meta, \'$.a\') FROM t");'
  ];
  for (const g of good) ok(!findings(g).length, "accepted: " + g.slice(0, 70), findings(g));

  console.log("▸ NO SQL STRING IN server.js OR lib/ CARRIES JAVASCRIPT");
  const hits = [];
  for (const f of sources()) for (const h of findings(fs.readFileSync(f, "utf8"))) hits.push(path.relative(ROOT, f) + ":" + h.line + "  " + h.rule + "  " + h.at);
  ok(!hits.length, `${sources().length} files read, no finding`, hits.slice(0, 30));
}

if (process.argv.includes("--sql-only")) { sqlGuard(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); }

/* ─── no error is swallowed in silence ────────────────────────────────────────────────────────
   On 7 December 2026 the code held about 650 places where a failure vanished: an empty catch, a
   catch holding only a comment, a catch that quietly returns a default, a .catch(() => {}). Each
   hides the next real fault (the broken SQL of 6–7 December failed loudly only because a test
   reached it). Owner direction: zero shortcut. Every such site is to be handled, logged, or
   rewritten to say what it tolerates; this ratchet holds each file's count and fails when any
   file's count grows, so the total can only fall. */
const SWALLOW = [
  ["empty catch", /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g],
  ["catch with only a comment", /catch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\*(?:(?!\*\/)[\s\S])*\*\/|\/\/[^\n]*)\s*\}/g],
  ["catch that returns a default", /catch\s*\([^)]*\)\s*\{\s*return\b(?:[^;{}]|\{\s*\}|\[\s*\])*;?\s*\}/g],
  ["catch that skips on", /catch\s*(?:\([^)]*\))?\s*\{\s*(?:continue|break);?\s*\}/g],
  ["catch that re-raises only some errors", /catch\s*\((\w+)\)\s*\{\s*if\s*\((?:[^()]|\([^()]*\))*\)\s*throw\s+\1;?\s*\}/g],
  ["catch that only assigns a default", /catch\s*\((\w+)\)\s*\{\s*(?:[\w.$\[\]"']+\s*=\s*(?:[^;{}]|\{\s*\}|\[\s*\])+;\s*)+\}/g],
  [".catch that discards", /\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(?:\{\s*\}|null|undefined|void 0|false)\s*\)/g]
];
const REPORTERS = /^(bad|fail|toast|reject|onError|notFound|deny|refuse|json\(res)\b/;
function surfaces(text) {
  const a = /^catch\s*\((\w+)\)\s*\{\s*((?:[\w.$\[\]"']+\s*=\s*(?:[^;{}]|\{\s*\}|\[\s*\])+;\s*)+)\}$/.exec(text);
  if (a) return new RegExp("\\b" + a[1] + "\\b").test(a[2]);
  const m = /^catch\s*\((\w+)\)\s*\{\s*return\s+([\s\S]*?);?\s*\}$/.exec(text);
  if (!m) return false;
  return new RegExp("\\b" + m[1] + "\\b").test(m[2]) || REPORTERS.test(m[2].trim());
}
function swallowed() {
  const files = [path.join(ROOT, "server.js")];
  const walk = (d, test) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, test); else if (test(e.name)) files.push(p); } };
  walk(path.join(ROOT, "lib"), n => n.endsWith(".js"));
  walk(path.join(ROOT, "public", "js"), n => n.endsWith(".js"));
  for (const f of fs.readdirSync(path.join(ROOT, "scripts"))) if (f.endsWith(".js")) files.push(path.join(ROOT, "scripts", f));
  const byFile = {}; let total = 0; const byKind = {};
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8"); let n = 0;
    for (const [kind, re] of SWALLOW) {
      /* a catch that returns something built from the caught error, or hands it to a reporter,
         passes the failure on: that is handling, not swallowing */
      const m = (src.match(re) || []).filter(t => !surfaces(t)).length;
      n += m; byKind[kind] = (byKind[kind] || 0) + m;
    }
    if (n) { byFile[path.relative(ROOT, f)] = n; total += n; }
  }
  return { total, byKind, byFile: Object.fromEntries(Object.entries(byFile).sort()) };
}

function snapshot() {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "audit-hardcoding.js"), "--json", OUT], { cwd: ROOT, stdio: "ignore" });
  const a = JSON.parse(fs.readFileSync(OUT, "utf8")); fs.rmSync(OUT, { force: true });
  const snap = { summary: { ...Object.fromEntries(GATED.map(u => [u, a.summary.byUse[u]])), seedConstants: a.summary.seedConstants }, hits: {}, seedConstants: {} };
  for (const u of GATED) snap.hits[u] = {};
  for (const h of a.hits) if (GATED.includes(h.use)) { const k = h.file + " · " + h.literal; snap.hits[h.use][k] = (snap.hits[h.use][k] || 0) + 1; }
  for (const c of a.seedConstants) snap.seedConstants[c.file + " · " + c.name] = c.lines;
  for (const u of GATED) snap.hits[u] = Object.fromEntries(Object.entries(snap.hits[u]).sort());
  const sw = swallowed(); snap.summary.swallowed = sw.total; snap.summary.swallowedByKind = sw.byKind; snap.swallowed = sw.byFile;
  return snap;
}

const now = snapshot();
if (process.argv.includes("--update")) {
  fs.writeFileSync(BASELINE, JSON.stringify(now, null, 1) + "\n");
  console.log("baseline written: " + GATED.map(u => u + " " + now.summary[u]).join(", ") + ", seed constants " + now.summary.seedConstants.count);
  process.exit(0);
}
let base;
try { base = JSON.parse(fs.readFileSync(BASELINE, "utf8")); } catch (e) { console.log("  ✗ no baseline at scripts/audit-baseline.json — run npm run audit:baseline"); process.exit(1); }

console.log("▸ NO NEW BRANCH OR FALLBACK ON A REGISTRY VALUE");
for (const u of GATED) {
  const grew = Object.entries(now.hits[u]).filter(([k, n]) => n > (base.hits[u][k] || 0)).map(([k, n]) => k + " (" + (base.hits[u][k] || 0) + " → " + n + ")");
  ok(grew.length === 0, u + ": " + now.summary[u] + " (baseline " + base.summary[u] + ")", grew);
}
console.log("▸ NO NEW SEED-SIZED CONSTANT IN lib/");
const grown = Object.entries(now.seedConstants).filter(([k, n]) => n > (base.seedConstants[k] || 0)).map(([k, n]) => k + " (" + (base.seedConstants[k] || 0) + " → " + n + " lines)");
ok(grown.length === 0, "seed-sized constants: " + now.summary.seedConstants.count + " (baseline " + base.summary.seedConstants.count + ")", grown);

console.log("▸ NO NEW SWALLOWED ERROR");
if (!base.swallowed) ok(false, "the baseline holds no swallowed-error counts — run npm run audit:baseline once to start the ratchet");
else {
  const more = Object.entries(now.swallowed).filter(([f, n]) => n > (base.swallowed[f] || 0)).map(([f, n]) => f + " (" + (base.swallowed[f] || 0) + " → " + n + ")");
  ok(more.length === 0, "swallowed errors: " + now.summary.swallowed + " (baseline " + base.summary.swallowed + ")", more);
}

sqlGuard();

const lower = GATED.some(u => now.summary[u] < base.summary[u]) || now.summary.seedConstants.count < base.summary.seedConstants.count || (base.summary.swallowed != null && now.summary.swallowed < base.summary.swallowed);
if (lower && !failed) console.log("  ↓ below the baseline — run npm run audit:baseline to hold the lower count");
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
