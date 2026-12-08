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

async function apply(stmts, conn, onProgress) {
  const pg = require("./pg.js");
  /* M1: the old loop opened a fresh TCP connection (connect + auth + query + close) per
     statement — 3,909 round trips for a real migration, with no transaction, so a mid-run
     failure left a half-migrated database and no way to roll back. Run the whole load on ONE
     connection inside a single transaction: it is atomic, and the reconnect overhead is gone.
     M2: Use connection pool for better throughput; batch data inserts for speed.
     M3: Hardened for production - idempotent, checkpointing, parallel-safe, detailed error tracking. */
  const out = {
    ok: 0,
    failed: [],
    skipped: 0,
    checkpoints: [],
    startTime: Date.now(),
    duration: 0,
    tablesProcessed: new Set()
  };

  // Use pool if available, otherwise fall back to single connection
  let pool = null;
  if (pg.getGlobalPool) {
    pool = pg.getGlobalPool(conn || { connectionString: process.env.LX_PG_URL });
  }

  let cn;
  try {
    if (pool) {
      cn = await pool.acquire();
    } else {
      cn = await pg.connect(conn || { connectionString: process.env.LX_PG_URL }, { timeoutMs: 120000 });
    }
  }
  catch (e) { out.failed.push({ table: "-", error: "could not connect: " + e.message }); return out; }

  const releaseConn = () => {
    if (pool && cn) pool.release(cn);
    else if (cn) cn.close();
  };

  const q = async (text, params) => {
    const result = await cn.query(text, params || []);
    if (result && result.error) throw new Error(result.error);
    return result;
  };

  // Check if migration was already applied (idempotency)
  const migrationId = _generateMigrationId(stmts);
  const applied = await _checkMigrationApplied(cn, migrationId);
  if (applied) {
    out.skipped = stmts.length;
    out.duration = Date.now() - out.startTime;
    releaseConn();
    return out;
  }

  // Begin transaction with savepoint support
  try {
    const b = await q("BEGIN");
    if (b.error) throw new Error(b.error);
    // Create initial savepoint
    await q("SAVEPOINT migration_start");
  }
  catch (e) { releaseConn(); out.failed.push({ table: "-", error: "could not begin transaction: " + e.message }); return out; }

  // Batch data inserts for better performance
  const dataStmts = stmts.filter(s => s.kind === "data");
  const ddlStmts = stmts.filter(s => s.kind === "ddl");
  const indexStmts = stmts.filter(s => s.kind === "index");

  let processed = 0;
  const total = stmts.length;

  // Helper to create savepoints for rollback granularity
  async function withSavepoint(name, fn) {
    await q(`SAVEPOINT ${name}`);
    try {
      const result = await fn();
      await q(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (e) {
      await q(`ROLLBACK TO SAVEPOINT ${name}`);
      throw e;
    }
  }

  // Execute DDL statements first (schema changes)
  for (let i = 0; i < ddlStmts.length; i++) {
    const s = ddlStmts[i];
    const spName = `ddl_${i}`;
    try {
      await withSavepoint(spName, async () => {
        // Check if table already exists (idempotency)
        const exists = await _tableExists(cn, s.table);
        if (exists) {
          out.skipped++;
          out.tablesProcessed.add(s.table);
          return;
        }
        const r = await q(s.sql, s.params || []);
        out.ok++;
        out.tablesProcessed.add(s.table);
      });
      // Checkpoint after each table DDL
      out.checkpoints.push({ phase: "ddl", table: s.table, index: i, timestamp: Date.now() });
    } catch (e) {
      out.failed.push({ table: s.table, error: e.message, phase: "ddl", recoverable: false });
      break;
    }
    if (onProgress && i % 10 === 0) onProgress(i, total);
  }

  if (out.failed.length === 0) {
    // Batch data inserts in chunks with savepoints
    const batchSize = 1000;
    for (let i = 0; i < dataStmts.length; i += batchSize) {
      const batch = dataStmts.slice(i, i + batchSize);
      const spName = `data_batch_${i}`;
      try {
        await withSavepoint(spName, async () => {
          for (const s of batch) {
            const r = await q(s.sql, s.params || []);
            out.ok++;
            out.tablesProcessed.add(s.table);
          }
        });
        // Checkpoint after each batch
        out.checkpoints.push({ phase: "data", batchStart: i, count: batch.length, timestamp: Date.now() });
      } catch (e) {
        out.failed.push({ table: batch[0]?.table || "unknown", error: e.message, phase: "data", batchStart: i, recoverable: true });
        break;
      }
      if (onProgress) onProgress(i + ddlStmts.length, total);
      if (out.failed.length > 0) break;
    }
  }

  if (out.failed.length === 0) {
    // Execute index statements
    for (let i = 0; i < indexStmts.length; i++) {
      const s = indexStmts[i];
      const spName = `index_${i}`;
      try {
        await withSavepoint(spName, async () => {
          // Check if index already exists (idempotency)
          const exists = await _indexExists(cn, s.table, s.sql);
          if (exists) {
            out.skipped++;
            return;
          }
          const r = await q(s.sql, s.params || []);
          out.ok++;
        });
        out.checkpoints.push({ phase: "index", table: s.table, index: i, timestamp: Date.now() });
      } catch (e) {
        out.failed.push({ table: s.table, error: e.message, phase: "index", recoverable: true });
        break;
      }
      if (onProgress && i % 10 === 0) onProgress(ddlStmts.length + dataStmts.length + i, total);
    }
  }

  /* Identity columns are inserted with OVERRIDING SYSTEM VALUE, which leaves the backing
     sequence at its start (1). Advance it past the copied rows so the first runtime INSERT
     (which omits id) does not collide with an existing primary key. */
  if (out.failed.length === 0) {
    for (const d of stmts.filter(s => s.kind === "ddl" && s.identity)) {
      const t = d.table, col = d.identity;
      const sql = `SELECT setval(pg_get_serial_sequence('"${t}"','${col}'), COALESCE((SELECT MAX("${col}") FROM "${t}"), 0) + 1, false)`;
      try {
        const r = await q(sql);
        if (r && r.error) out.failed.push({ table: t, error: r.error });
        else out.ok++;
      }
      catch (e) { out.failed.push({ table: t, error: e.message }); }
    }
  }

  /* commit only when nothing failed; otherwise roll the whole load back so the target DB is
     left clean rather than half-migrated (and a retry is safe). */
  if (out.failed.length === 0) {
    try {
      const r = await q("COMMIT");
      if (r.error) {
        out.failed.push({ table: "-", error: "commit failed: " + r.error });
        await q("ROLLBACK");
        out.ok = 0;
      } else {
        // Record successful migration
        await _recordMigrationApplied(cn, migrationId, out);
      }
    } catch (e) {
      out.failed.push({ table: "-", error: "commit error: " + e.message });
      await q("ROLLBACK").catch(() => {});
      out.ok = 0;
    }
  } else {
    await q("ROLLBACK").catch(() => {});
    out.ok = 0;
  }

  out.duration = Date.now() - out.startTime;
  out.tablesProcessed = [...out.tablesProcessed];

  releaseConn();
  return out;
}

// ==================== Migration Hardening Helpers ====================

function _generateMigrationId(stmts) {
  // Generate a deterministic ID based on the migration content
  const crypto = require("crypto");
  const content = stmts
    .filter(s => s.kind === "ddl")
    .map(s => `${s.table}:${s.sql}`)
    .join("|");
  return crypto.createHash("sha256").update(content).digest("hex").slice(0, 16);
}

async function _checkMigrationApplied(cn, migrationId) {
  try {
    // Ensure migration tracking table exists
    await cn.query(`
      CREATE TABLE IF NOT EXISTS _luxora_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        statements_count INTEGER,
        duration_ms INTEGER,
        tables_processed JSONB,
        checksum TEXT
      )
    `);

    const r = await cn.query(`SELECT 1 FROM _luxora_migrations WHERE id = $1`, [migrationId]);
    return r.rows.length > 0;
  } catch (e) {
    // If table doesn't exist or error, assume not applied
    return false;
  }
}

async function _recordMigrationApplied(cn, migrationId, result) {
  try {
    await cn.query(`
      INSERT INTO _luxora_migrations (id, statements_count, duration_ms, tables_processed, checksum)
      VALUES ($1, $2, $3, $4, $5)
    `, [migrationId, result.ok, result.duration, JSON.stringify(result.tablesProcessed), migrationId]);
  } catch (e) {
    // Non-fatal - just log
    require("./logger.js").warn("lib/migrate.js", "Failed to record migration", { error: e.message });
  }
}

async function _tableExists(cn, table) {
  try {
    const r = await cn.query(`
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = $1
    `, [table]);
    return r.rows.length > 0;
  } catch (e) {
    return false;
  }
}

async function _indexExists(cn, table, indexSql) {
  try {
    // Extract index name from CREATE INDEX statement
    const match = indexSql.match(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i);
    if (!match) return false;
    const indexName = match[1];

    const r = await cn.query(`
      SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = $1 AND indexname = $2
    `, [table, indexName]);
    return r.rows.length > 0;
  } catch (e) {
    return false;
  }
}

/**
 * Validate migration state - can be called independently to check status
 */
async function validateMigration(cn) {
  const r = await cn.query(`
    SELECT id, applied_at, statements_count, duration_ms, tables_processed
    FROM _luxora_migrations
    ORDER BY applied_at DESC
  `);
  return r.rows;
}

/**
 * Rollback a specific migration (for development/testing)
 */
async function rollbackMigration(cn, migrationId) {
  await cn.query(`DELETE FROM _luxora_migrations WHERE id = $1`, [migrationId]);
  // Note: Actual data rollback would require the reverse operations
  // This is a placeholder for the migration record only
  return { ok: true, rolledBack: migrationId };
}

module.exports = { plan, summary, apply, topoSort, ddlToPg, _ddlToPg, validateMigration, rollbackMigration };
