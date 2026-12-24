/* LUXORA Platform — async dual-engine data pool (B-full foundation).
   One async facade over the data layer, driver-selected by config (`db`: sqlite|postgres):
   - sqlite: the existing synchronous DB (lib/db.js), wrapped as promises (default; no behavior change)
   - postgres: SQL is dialect-translated (lib/sql.js) and executed via the pooled wire client (lib/pg.js)
   The synchronous request path still uses lib/db.js directly today; this pool is the target all
   data access converges onto during the cutover (see the runbook). Not wired into routes yet — it is
   the mechanism, tested in isolation, that makes B-full mechanical rather than a rewrite-by-hand. */
"use strict";

let _db = null, _cfg = null, _sql = null, _pg = null, _pool = null;
const db = () => _db || (_db = require("./db.js"));
const cfg = () => _cfg || (_cfg = require("./config.js"));
const sql = () => _sql || (_sql = require("./sql.js"));
const pg = () => _pg || (_pg = require("./pg.js"));

function driver() { try { return cfg().driverOf("db"); } catch (e) { require("./logger.js").failed("lib/dbpool.js", e); return "sqlite"; } }
function _pgUrl() { const c = cfg().get("db"); return (c && c.params && c.params.url) || process.env.LX_PG_URL; }

/* only what the environment sets; the rest are the pool's own defaults (lib/pg.js getGlobalPool) */
const POOL_ENV = { min: "PG_POOL_MIN", max: "PG_POOL_MAX", idleTimeoutMs: "PG_POOL_IDLE_TIMEOUT", connectionTimeoutMs: "PG_POOL_CONNECT_TIMEOUT", maxUses: "PG_POOL_MAX_USES", statementCacheSize: "PG_POOL_STMT_CACHE" };
function _getPool() {
  if (!_pool) {
    const url = _pgUrl();
    if (!url) throw new Error("postgres not configured (set LX_PG_URL or runtime.db.params.url)");
    const o = { connectionString: url, logger: require("./logger.js") };
    for (const [k, name] of Object.entries(POOL_ENV)) { const n = Number(process.env[name]); if (process.env[name] && Number.isFinite(n)) o[k] = n; }
    _pool = pg().getGlobalPool(o);
  }
  return _pool;
}
/* a boolean reads as 1 or 0, as it does from SQLite and through the bridge */
function _sqliteLike(row) { for (const k in row) if (typeof row[k] === "boolean") row[k] = row[k] ? 1 : 0; return row; }

async function all(q, ...args) {
  if (driver() === "postgres") return (await _getPool().queryP(sql().toPg(q), args)).rows.map(_sqliteLike);
  return db().all(q, ...args);
}

async function get(q, ...args) { const rows = await all(q, ...args); return rows[0] || null; }

async function run(q, ...args) {
  if (driver() === "postgres") return { changes: (await _getPool().queryP(sql().toPg(q), args)).rowCount, lastInsertRowid: null };
  return db().run(q, ...args);
}

async function exec(script) {
  if (driver() !== "postgres") return db().exec(script);
  /* one connection, so a script's BEGIN and COMMIT hold its statements together */
  const conn = await _getPool().acquire();
  try { for (const st of splitStatements(script)) await conn.queryP(sql().toPg(st)); }
  finally { conn.release(); }
}

function splitStatements(script) { return String(script).split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean); }

async function ping() {
  if (driver() !== "postgres") return { driver: "sqlite", ok: true };
  try { const h = await _getPool().healthCheck(); return { driver: "postgres", ok: h.healthy, ...(h.error ? { error: h.error } : {}), poolStats: getPoolStats() }; }
  catch (e) { return { driver: "postgres", ok: false, error: e.message }; }
}

/**
 * Get pool statistics for monitoring
 */
function getPoolStats() {
  return _pool ? _pool.getStats() : { driver: driver(), pooled: false };
}

/**
 * Close pool gracefully (for shutdown)
 */
async function closePool() {
  if (_pool) {
    await _pool.close();
    _pool = null;
  }
}

module.exports = { driver, all, get, run, exec, ping, splitStatements, getPoolStats, closePool };
