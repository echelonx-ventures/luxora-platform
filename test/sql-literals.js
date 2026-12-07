/* LUXORA Platform — SQL text is SQL, never JavaScript (owner Quality).

   On 6–7 December 2026 a rewrite "for Postgres" left code inside SQL strings, for example
   "UPDATE orders SET delivered_at=COALESCE(delivered_at, D.nowExpr())", and an INSERT column
   list reading "(…,params,note=?,active,…)". Every one of them parsed as JavaScript and failed
   only when the statement ran: order fulfilment, webhooks, unsubscribe and rule saving all threw.
   lib/sql.js already translates SQLite's dialect for Postgres, so no SQL string ever needs a
   JavaScript call written inside it; a value computed in code is concatenated or bound.

   This guard reads every string literal in server.js and lib/ (template-literal ${…} parts are
   code, not text, and are skipped) and refuses:
     1. a JavaScript method call written inside SQL text  (… D.nowExpr() …)
     2. an "=" inside an INSERT's column list              (INSERT INTO t(a,b=?,c) …) */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
const ok = (c, n, x) => { c ? (passed++, console.log("  ✓ " + n)) : (failed++, console.log("  ✗ " + n + (x !== undefined ? " → " + JSON.stringify(x, null, 1) : ""))); };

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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
