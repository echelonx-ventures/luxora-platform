/* LUXORA Platform — SQLite → PostgreSQL migration (B-full foundation).
   `plan()` reads the live SQLite schema + rows and emits a deterministic list of translated DDL +
   parameterized INSERT statements (unit-testable, no server). `apply()` runs them through the async
   Postgres wire client. uid columns become native `gen_random_uuid()` defaults (the SQLite triggers
   are engine-specific). This is the copy/mirror step of a cutover; the request path then runs on the
   synchronous Postgres bridge (LX_DB_DRIVER=postgres — see lib/pgbridge.js / lib/db.js). */
"use strict";

const sqlmod = require("./sql.js");

let _db = null; const db = () => _db || (_db = require("./db.js"));

/* a column SQLite lets a schema name with a word Postgres reserves ("column", "default", "user"…)
   is quoted where it is defined; runtime SQL quotes it the same way, which both engines accept */
const PG_RESERVED = new Set(["all", "analyse", "analyze", "and", "any", "array", "as", "asc", "both", "case", "cast", "check", "collate", "column", "constraint", "create", "current_date", "current_time", "current_timestamp", "current_user", "default", "deferrable", "desc", "distinct", "do", "else", "end", "except", "false", "fetch", "for", "foreign", "from", "grant", "group", "having", "in", "initially", "intersect", "into", "lateral", "leading", "limit", "localtime", "localtimestamp", "not", "null", "offset", "on", "only", "or", "order", "placing", "primary", "references", "returning", "select", "session_user", "some", "symmetric", "table", "then", "to", "trailing", "true", "union", "unique", "user", "using", "variadic", "when", "where", "window", "with"]);
function quoteReserved(create) {
  return create.replace(/([(,](?:\s|\/\*[\s\S]*?\*\/|--[^\n]*\n)*)([A-Za-z_][A-Za-z0-9_]*)(\s+(?:TEXT|INTEGER|REAL|BLOB|NUMERIC|BIGINT|DOUBLE|BOOLEAN)\b)/gi,
    (m, pre, name, rest) => PG_RESERVED.has(name.toLowerCase()) ? pre + '"' + name + '"' + rest : m);
}
function _ddlToPg(create) {
  let s = quoteReserved(create);
  s = s.replace(/\)\s*$/, ")");
  s = s.replace(/\bINTEGER PRIMARY KEY AUTOINCREMENT\b/gi, "BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY");
  s = s.replace(/\bINTEGER PRIMARY KEY\b/gi, "BIGINT PRIMARY KEY");
  s = s.replace(/\bINTEGER\b/gi, "BIGINT").replace(/\bREAL\b/gi, "DOUBLE PRECISION");
  /* exactly the one pair of parentheses SQLite wraps an expression default in — never the
     table's own closing parenthesis when the default ends the table */
  s = s.replace(/DEFAULT\s*\(\s*datetime\('now'\)\s*\)/gi, "DEFAULT to_char(now(), 'YYYY-MM-DD HH24:MI:SS')");
  s = s.replace(/\bdatetime\('now'\)/gi, "to_char(now(), 'YYYY-MM-DD HH24:MI:SS')");
  s = sqlmod.toPg(s, { noParams: true }).replace(/AUTOINCREMENT/gi, "");
  return s;
}

/* FK-aware DDL order: a table's REFERENCES targets must be created first (cycles break arbitrarily). */
function topoSort(tables) {
  const byName = {}; for (const t of tables) byName[t.name] = t;
  const deps = {}; for (const t of tables) deps[t.name] = [...new Set([...String(t.sql).matchAll(/REFERENCES\s+"?(\w+)"?/gi)].map(m => m[1]))].filter(d => d !== t.name && byName[d]);
  const out = [], seen = {}, stack = {};
  const visit = n => { if (seen[n] || stack[n]) return; stack[n] = 1; for (const d of deps[n] || []) visit(d); stack[n] = 0; seen[n] = 1; out.push(byName[n]); };
  for (const t of tables) visit(t.name);
  return out;
}

/* translate a SQLite CREATE TABLE: dialect + the uid trigger → native gen_random_uuid() default */
function ddlToPg(sql) {
  let create = _ddlToPg(sql);
  if (/\buid\b/i.test(sql)) {
    create = create.replace(/\buid\s+(BIGINT|TEXT)(?!\s+DEFAULT)/gi, "uid TEXT DEFAULT gen_random_uuid()");
    if (!/gen_random_uuid/i.test(create)) create = create.replace(/\)\s*$/, ",\n  uid TEXT DEFAULT gen_random_uuid()\n)");
  }
  return create;
}

function plan() {
  /* The migration always reads the SQLite SOURCE file, even when the server is already running
     on Postgres (the live handle is then the bridge, which has no sqlite_master). */
  const { DatabaseSync } = require("node:sqlite");
  /* L5: detecting the bridge by "has prepare() but no LX_DB_DRIVER" opened a SECOND
     DatabaseSync on the same file whenever LX_DB_DRIVER was exported explicitly, and only worked
     by accident of the trailing env clause. Branch on the real driver flag instead. */
  const owned = !require("./db.js").USE_PG;
  const D = owned ? new DatabaseSync(db().DB_PATH) : db().db;
  try {
    const tables = D.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY tbl_name").all();
    /* H4: indexes were never planned — 72 of them (62 UNIQUE) silently vanished, dropping every
       hot-path index and every ux_* uniqueness constraint. Plan them separately and emit the
       CREATE INDEX statements AFTER the data load (far faster than maintaining them during the
       inserts). Partial-index WHERE clauses survive verbatim; inline PK/UNIQUE constraints are
       already part of CREATE TABLE and are intentionally excluded (sql IS NOT NULL filters
       auto-indexes). */
    const idx = D.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY tbl_name, name").all();
    const stmts = [];
    for (const t of topoSort(tables)) {
      /* a table without an INTEGER PRIMARY KEY has SQLite's implicit rowid, which code may read
         and other rows may point at (a subdivision's parent): it keeps it as a real column */
      const implicitRowid = !/\bINTEGER\s+PRIMARY\s+KEY\b/i.test(t.sql) && !/WITHOUT\s+ROWID/i.test(t.sql);
      const rows = D.prepare(`SELECT ${implicitRowid ? "rowid AS \"rowid\", " : ""}* FROM "${t.name}"`).all();
      let ddl = ddlToPg(t.sql);
      if (implicitRowid) ddl = ddl.replace(/\)\s*$/, ",\n  rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE\n)");
      /* SQLite lets a numeric column hold text ("17A"); Postgres does not — such a column is
         declared TEXT, so every value it holds arrives as it is */
      const texty = new Set();
      for (const r of rows) for (const [c, v] of Object.entries(r)) if (typeof v === "string" && v !== "" && !isFinite(Number(v))) texty.add(c);
      for (const c of texty) ddl = ddl.replace(new RegExp('((?:^|[(,\\s])"?' + c + '"?\\s+)(?:BIGINT|DOUBLE PRECISION|NUMERIC)\\b', "i"), "$1TEXT");
      /* the table's identity column, whatever it is called (id, the kernel's seq…) */
      const idm = /"?(\w+)"?\s+BIGINT\s+GENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY/i.exec(ddl);
      const identity = idm ? idm[1] : null;
      stmts.push({ kind: "ddl", table: t.name, sql: ddl, identity });
      for (const r of rows) {
        const cols = Object.keys(r).filter(c => implicitRowid || c !== "rowid");
        const placeholders = cols.map((_, i) => "$" + (i + 1));
        const params = cols.map(c => r[c]);
        const over = identity && cols.includes(identity) ? "OVERRIDING SYSTEM VALUE " : "";
        stmts.push({ kind: "data", table: t.name, sql: `INSERT INTO "${t.name}" (${cols.map(c => `"${c}"`).join(",")}) ${over}VALUES (${placeholders.join(",")})`, params });
      }
    }
    /* an index needs the dialect only — never the table translation's uid column */
    for (const ix of idx) stmts.push({ kind: "index", table: ix.tbl_name, sql: _ddlToPg(ix.sql) });
    return stmts;
  } finally { if (owned) D.close(); }
}

function summary(stmts) {
  const byTable = {};
  for (const s of stmts) { if (s.kind === "ddl") { byTable[s.table] = byTable[s.table] || { ddl: false, rows: 0 }; byTable[s.table].ddl = true; } else { byTable[s.table] = byTable[s.table] || { ddl: false, rows: 0 }; byTable[s.table].rows++; } }
  return { tables: Object.keys(byTable).length, statements: stmts.length, dataStatements: stmts.filter(s => s.kind === "data").length, byTable };
}

/* Load a plan into the database `conn` names, on one connection of its own and in one transaction:
   everything arrives, or nothing does and a retry is safe.
     - Two servers applying at once queue on a lock; the second finds the work done.
     - The same plan again is a no-op ({ alreadyApplied }).
     - A database that already holds any of the plan's tables is refused, never merged into.
   What it created is recorded in the same transaction, which is what rollbackMigration() undoes.
   Answers { ok: statements run, failed: [{ table, error }], skipped, alreadyApplied, migrationId, duration, tablesProcessed }. */
const LOG_TABLE = "_luxora_migrations", LOCK = "luxora:migrate";
async function session(conn, fn) {
  const pg = require("./pg.js");
  const cn = await pg.connect(conn || { connectionString: process.env.LX_PG_URL }, { timeoutMs: 120000, statementCacheSize: 200 });
  const q = async (text, params) => { const r = await cn.query(text, params || []); if (r.error) throw new Error(r.error); return r; };
  try {
    await q("BEGIN");
    /* waiting for another server's whole migration can take longer than one statement may */
    const l = await cn.query("SELECT pg_advisory_xact_lock($1::bigint)", [pg.lockKeyOf(LOCK)], { timeoutMs: 1800000 });
    if (l.error) throw new Error(l.error);
    await q(`CREATE TABLE IF NOT EXISTS ${LOG_TABLE} (id TEXT PRIMARY KEY, applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(), statements_count INTEGER, duration_ms INTEGER, tables_processed JSONB, checksum TEXT)`);
    const out = await fn(q);
    const end = await q("COMMIT");
    if (end.cmdTag !== "COMMIT") throw new Error("the database rolled the transaction back");
    return out;
  } finally { cn.close(); } /* closing before the COMMIT rolls back */
}

async function apply(stmts, conn, onProgress) {
  const from = Date.now(), id = migrationId(stmts), tables = stmts.filter(s => s.kind === "ddl").map(s => s.table);
  const base = { ok: 0, failed: [], skipped: 0, alreadyApplied: false, migrationId: id, tablesProcessed: [] };
  let at = "-";
  try {
    const done = await session(conn, async q => {
      if ((await q(`SELECT 1 FROM ${LOG_TABLE} WHERE id=$1`, [id])).rows.length) return { alreadyApplied: true, skipped: stmts.length };
      const there = (await q("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY(SELECT jsonb_array_elements_text($1::jsonb))", [JSON.stringify(tables)])).rows;
      if (there.length) throw new Error(`the target database already holds ${there.length} of these tables (${there.slice(0, 3).map(r => r[0]).join(", ")}…): migrate into an empty database, or roll the earlier migration back first`);
      let ok = 0;
      for (const kind of ["ddl", "data", "index"]) for (const s of stmts) {
        if (s.kind !== kind) continue;
        at = s.table; await q(s.sql, s.params); ok++;
        if (onProgress && ok % 100 === 0) onProgress(ok, stmts.length);
      }
      /* Identity columns are inserted with OVERRIDING SYSTEM VALUE, which leaves the backing
         sequence at its start (1). Advance it past the copied rows so the first runtime INSERT
         (which omits id) does not collide with an existing primary key. */
      for (const d of stmts.filter(s => s.kind === "ddl" && s.identity)) {
        const t = d.table, col = d.identity; at = t;
        await q(`SELECT setval(pg_get_serial_sequence('"${t}"','${col}'), COALESCE((SELECT MAX("${col}") FROM "${t}"), 0) + 1, false)`); ok++;
      }
      at = "-";
      await q(`INSERT INTO ${LOG_TABLE} (id, statements_count, duration_ms, tables_processed, checksum) VALUES ($1,$2,$3,$4,$1)`, [id, ok, Date.now() - from, JSON.stringify(tables)]);
      return { ok, tablesProcessed: tables };
    });
    return { ...base, ...done, duration: Date.now() - from };
  } catch (e) { return { ...base, failed: [{ table: at, error: e.message }], duration: Date.now() - from }; }
}

/* a plan's identity is everything it would write, rows included */
function migrationId(stmts) {
  const h = require("crypto").createHash("sha256");
  for (const s of stmts) h.update(JSON.stringify([s.kind, s.table, s.sql, s.params || []]));
  return h.digest("hex").slice(0, 16);
}

/* the migrations this database has had, newest first */
function applied(conn) {
  return session(conn, async q => (await q(`SELECT id, applied_at, statements_count, duration_ms, tables_processed FROM ${LOG_TABLE} ORDER BY applied_at DESC`)).rows
    .map(r => ({ id: r[0], appliedAt: r[1], statements: Number(r[2]), durationMs: Number(r[3]), tables: JSON.parse(r[4]) })));
}

/* Undo a migration: drop the tables it created, with every row in them, including rows written
   since. That is data loss once the platform has run on them, so the caller must say so. */
async function rollbackMigration(conn, id, { discardData } = {}) {
  if (discardData !== true) return { ok: false, error: "rolling back drops every table the migration created, with rows written since; pass { discardData: true } to do that" };
  try {
    return await session(conn, async q => {
      const row = (await q(`SELECT tables_processed FROM ${LOG_TABLE} WHERE id=$1`, [id])).rows[0];
      if (!row) return { ok: false, error: "no migration " + id + " is recorded in this database" };
      const tables = JSON.parse(row[0]);
      /* one statement, so tables that refer to each other go together; a table outside the
         migration that refers to one of them stops it */
      if (tables.length) await q("DROP TABLE " + tables.map(t => `"${t}"`).join(", "));
      await q(`DELETE FROM ${LOG_TABLE} WHERE id=$1`, [id]);
      return { ok: true, rolledBack: id, tables: tables.length };
    });
  } catch (e) { return { ok: false, error: e.message }; }
}

module.exports = { plan, summary, apply, applied, topoSort, ddlToPg, _ddlToPg, rollbackMigration };
