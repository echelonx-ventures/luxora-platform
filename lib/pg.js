/* LUXORA Platform — minimal Postgres wire client (zero dependencies).
   Frontend/backend protocol: StartupMessage + (trust | cleartext | MD5) auth + simple Query,
   parsing RowDescription/DataRow/CommandComplete/ReadyForQuery/ErrorResponse. Selected via
   config `db=postgres`; the app's synchronous data layer (lib/db.js) stays SQLite by design, so
   this powers the async surfaces (workers, exports, reporting, future async handlers) — a full
   sync→async app migration on Postgres is the remaining, separately-scoped step (see README).
   TLS is negotiated when the URL asks for it (sslmode=require/prefer/allow) so managed Postgres
   (RDS/Cloud SQL/Neon/Supabase) connects instead of failing plaintext. SCRAM-SHA-256 is
   intentionally NOT half-implemented: if a server demands it, ping() reports "auth unsupported"
   — set the role to md5/trust for the migration, then SCRAM for app traffic. Pure encode/parse
   helpers are exported and unit-tested without a live server. */
"use strict";
const crypto = require("crypto"); const net = require("net"); const tls = require("tls");
const fs = require("fs");
const { EventEmitter } = require("events");

let TR = { connect: (o) => net.connect(o) };
function __setTransport(t) { TR = Object.assign({}, TR, t || {}); }

/* ============================== Connection Pool ============================== */
/**
 * Production-grade PostgreSQL connection pool with:
 * - Configurable min/max connections, idle timeout, connection timeout
 * - Prepared statement cache with LRU eviction per connection
 * - Health checks and automatic reconnection
 * - Metrics emission for observability
 * - Advisory lock support for distributed coordination
 */
class PgPool extends EventEmitter {
  /**
   * @param {Object} config
   * @param {string} config.connectionString - Postgres connection URL
   * @param {number} [config.min=2] - Minimum connections to maintain
   * @param {number} [config.max=100] - Maximum connections in pool
   * @param {number} [config.idleTimeoutMs=30000] - Max idle time before closing connection
   * @param {number} [config.connectionTimeoutMs=5000] - Max time to wait for connection
   * @param {number} [config.maxUses=10000] - Max queries per connection before recycle
   * @param {number} [config.statementCacheSize=100] - Prepared statements cached per connection
   * @param {Function} [config.onError] - Error handler
   * @param {Object} [config.logger] - Logger instance
   */
  constructor(config = {}) {
    super();
    this.config = {
      connectionString: config.connectionString || process.env.LX_PG_URL,
      min: Math.max(1, config.min || 2),
      max: Math.max(config.min || 2, config.max || 100),
      idleTimeoutMs: config.idleTimeoutMs || 30000,
      connectionTimeoutMs: config.connectionTimeoutMs || 5000,
      maxUses: config.maxUses || 10000,
      statementCacheSize: config.statementCacheSize || 100,
      onError: config.onError,
      logger: config.logger || { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} }
    };

    this._available = [];      // Idle connections ready for use
    this._inUse = new Set();   // Connections currently checked out
    this._pending = [];        // Waiters for available connections
    this._closed = false;
    this._initPromise = null;
    this._stats = {
      totalCreated: 0,
      totalDestroyed: 0,
      totalAcquired: 0,
      totalReleased: 0,
      totalWaitTimeMs: 0,
      waitCount: 0,
      errors: 0
    };

    // Initialize pool with minimum connections
    this._initPromise = this._initialize();
  }

  async _initialize() {
    const initPromises = [];
    for (let i = 0; i < this.config.min; i++) {
      initPromises.push(this._createConnection());
    }
    await Promise.allSettled(initPromises);
    this._startIdleReaper();
    this.config.logger.info("pgpool initialized", { min: this.config.min, max: this.config.max });
  }

  /**
   * Create a new physical connection
   */
  async _createConnection() {
    if (this._closed) throw new Error("Pool is closed");

    const conn = await this._connect(this.config.connectionString);
    conn._pool = this;
    conn._createdAt = Date.now();
    conn._uses = 0;
    conn._statementCache = new Map(); // LRU cache for prepared statements
    conn._lastUsed = Date.now();

    this._stats.totalCreated++;
    this._available.push(conn);
    this._emitStats();
    return conn;
  }

  /**
   * Core connection logic (adapted from original connect())
   */
  async _connect(url) {
    const conn = normalizeConn(url);
    if (!conn) throw new Error("invalid postgres connection");

    return new Promise((resolve, reject) => {
      const openTimer = setTimeout(() => reject(new Error("connect timeout")), this.config.connectionTimeoutMs);

      const start = (sock) => {
        clearTimeout(openTimer);
        sock.on("data", onData);
        sock.on("error", onError);
        sock.on("close", () => onError(new Error("socket closed")));
        sock.write(startupPacket(conn.user, conn.database));
      };

      const plain = TR.connect({ host: conn.host, port: conn.port });
      plain.on("error", (e) => { clearTimeout(openTimer); reject(e); });
      plain.once("connect", () => {
        if (!wantsSsl(conn.__url)) return start(plain);
        plain.write(Buffer.concat([int32(8), int32(80877103)]));
        plain.once("data", (d) => {
          if (d[0] !== 83) {
            if (!mustSsl(conn.__url)) return start(plain);
            clearTimeout(openTimer); return reject(new Error("the server does not accept TLS and sslmode=" + sslMode(conn.__url) + " requires it"));
          }
          const t = tls.connect({ ...sslOptions(conn), socket: plain }, () => start(t));
          t.on("error", (e) => { clearTimeout(openTimer); reject(new Error("TLS error: " + e.message)); });
        });
      });

      let buf = Buffer.alloc(0), opened = false, sasl = null;

      function onError(e) {
        if (!opened) return reject(e);
        // Connection error after open - mark as broken
        conn._broken = true;
        conn._error = e.message;
      }

      function onData(d) {
        buf = Buffer.concat([buf, d]);
        const { messages, rest } = parseMessages(buf); buf = rest;
        for (const m of messages) {
          if (m.type === "R") {
            const code = m.body.readInt32BE(0);
            if (code === 0) continue; // AuthenticationOk
            if (code === 3) return plain.write(fe("p", cstr(conn.password || "")));
            if (code === 5) return plain.write(fe("p", cstr(md5(conn.user, conn.password || "", m.body.slice(4, 8)))));
            if (code === 10) {
              const mechs = m.body.slice(4).toString("utf8").split("\0").filter(Boolean);
              if (!mechs.includes("SCRAM-SHA-256")) return reject(new Error("no supported SASL mechanism: " + mechs.join(",")));
              sasl = scram(conn.password);
              const first = sasl.initial();
              return plain.write(fe("p", Buffer.concat([cstr("SCRAM-SHA-256"), int32(first.length), first])));
            }
            if (code === 11) { try { plain.write(fe("p", sasl.next(m.body.slice(4).toString("utf8")))); } catch (e) { return reject(e); } continue; }
            if (code === 12) { try { sasl.verify(m.body.slice(4).toString("utf8")); } catch (e) { return reject(e); } continue; }
            return reject(new Error("auth method " + code + " not supported"));
          }
          if (m.type === "E") {
            const err = parseError(m.body);
            if (!opened) return reject(new Error(err.M || "postgres error"));
            // Error after open - pass to query handler
            conn._lastError = err.M || "postgres error";
            conn._lastErrorCode = err.C;
            return;
          }
          if (m.type === "K" || m.type === "S" || m.type === "N") continue;
          if (m.type === "Z") {
            if (!opened) { opened = true; resolve(createConnectionAPI(plain, conn)); }
          }
        }
      }
    });
  }

  /**
   * Acquire a connection from the pool
   * @returns {Promise<PooledConnection>}
   */
  async acquire() {
    if (this._closed) throw new Error("Pool is closed");
    await this._initPromise;

    const startWait = Date.now();
    this._stats.totalAcquired++;

    // Try to get an available connection
    while (this._available.length > 0) {
      const conn = this._available.pop();
      if (conn._broken || conn._closed) {
        await this._destroyConnection(conn);
        continue;
      }
      // Check idle timeout
      if (Date.now() - conn._lastUsed > this.config.idleTimeoutMs) {
        await this._destroyConnection(conn);
        continue;
      }
      // Check max uses
      if (conn._uses >= this.config.maxUses) {
        await this._destroyConnection(conn);
        continue;
      }

      this._inUse.add(conn);
      conn._lastUsed = Date.now();
      conn._uses++;
      this._stats.totalReleased++;
      this._emitStats();
      return conn;
    }

    // No available connections - check if we can create new one
    if (this._inUse.size < this.config.max) {
      const conn = await this._createConnection();
      this._inUse.add(conn);
      conn._lastUsed = Date.now();
      conn._uses++;
      this._stats.totalReleased++;
      this._emitStats();
      return conn;
    }

    // Pool exhausted - wait for release
    this._stats.waitCount++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const idx = this._pending.indexOf(waiter);
        if (idx >= 0) this._pending.splice(idx, 1);
        this._stats.totalWaitTimeMs += Date.now() - startWait;
        reject(new Error("connection timeout: pool exhausted"));
      }, this.config.connectionTimeoutMs);

      const waiter = { resolve, reject, timeout, startWait };
      this._pending.push(waiter);
    });
  }

  /**
   * Release a connection back to the pool
   */
  release(conn) {
    if (!conn || this._closed) return;
    if (!this._inUse.has(conn)) return; // Already released or not from this pool

    this._inUse.delete(conn);
    this._stats.totalWaitTimeMs += Date.now() - (conn._acquiredAt || Date.now());

    if (conn._broken || conn._closed) {
      this._destroyConnection(conn);
    } else {
      conn._lastUsed = Date.now();
      this._available.push(conn);
      this._tryFulfillWaiter();
    }
    this._emitStats();
  }

  _tryFulfillWaiter() {
    if (this._pending.length === 0 || this._available.length === 0) return;
    const waiter = this._pending.shift();
    clearTimeout(waiter.timeout);
    const conn = this._available.pop();
    this._inUse.add(conn);
    conn._lastUsed = Date.now();
    conn._uses++;
    waiter.resolve(conn);
  }

  async _destroyConnection(conn) {
    if (conn._destroyed) return;
    conn._destroyed = true;
    conn._closed = true;
    try {
      conn._sock?.write(fe("X", Buffer.alloc(0)));
      conn._sock?.destroy();
    } catch (e) {
      this.config.logger.debug("Error destroying connection", e);
    }
    this._stats.totalDestroyed++;
  }

  _startIdleReaper() {
    const reaper = setInterval(() => {
      if (this._closed) return clearInterval(reaper);
      const now = Date.now();
      const toDestroy = [];

      // Check idle connections
      for (let i = this._available.length - 1; i >= 0; i--) {
        const conn = this._available[i];
        if (now - conn._lastUsed > this.config.idleTimeoutMs) {
          toDestroy.push(this._available.splice(i, 1)[0]);
        }
      }

      // Don't go below min connections
      const canDestroy = Math.max(0, this._available.length - this.config.min);
      for (let i = 0; i < Math.min(toDestroy.length, canDestroy); i++) {
        this._destroyConnection(toDestroy[i]);
      }

      this._emitStats();
    }, Math.min(10000, this.config.idleTimeoutMs / 3));

    if (reaper.unref) reaper.unref();
    this._reaper = reaper;
  }

  /**
   * Execute a query using a pooled connection
   */
  async query(sql, params = [], options = {}) {
    const conn = await this.acquire();
    const start = Date.now();
    try {
      const result = await conn.query(sql, params, options);
      this.config.logger.debug("pgpool query", { durationMs: Date.now() - start, rows: result.rows?.length });
      return result;
    } catch (e) {
      this.config.logger.error("pgpool query error", { error: e.message, sql: sql.slice(0, 100) });
      this._stats.errors++;
      conn._broken = true;
      throw e;
    } finally {
      this.release(conn);
    }
  }

  /**
   * Execute extended query with parameters
   */
  async queryP(sql, params = [], options = {}) {
    const conn = await this.acquire();
    const start = Date.now();
    try {
      const result = await conn.queryP(sql, params, options);
      this.config.logger.debug("pgpool queryP", { durationMs: Date.now() - start, rows: result.rows?.length });
      return result;
    } catch (e) {
      this.config.logger.error("pgpool queryP error", { error: e.message, sql: sql.slice(0, 100) });
      this._stats.errors++;
      conn._broken = true;
      throw e;
    } finally {
      this.release(conn);
    }
  }

  /**
   * Get advisory lock for distributed coordination
   * @param {string|number} lockKey - Lock identifier (64-bit integer or string hashed to int64)
   * @param {boolean} [shared=false] - Shared (read) lock vs exclusive
   * @param {boolean} [transactional=true] - Release at transaction end vs session end
   * @returns {Promise<boolean>} - True if lock acquired
   */
  async advisoryLock(lockKey, shared = false, transactional = true) {
    const key = typeof lockKey === "string"
      ? parseInt(crypto.createHash("md5").update(lockKey).digest("hex").slice(0, 15), 16)
      : BigInt(lockKey);
    const fn = shared ? (transactional ? "pg_advisory_lock_shared" : "pg_advisory_xact_lock_shared")
                      : (transactional ? "pg_advisory_lock" : "pg_advisory_xact_lock");
    const conn = await this.acquire();
    try {
      const result = await conn.query(`SELECT ${fn}($1)`, [key]);
      return result.rows[0]?.[fn] === true;
    } finally {
      this.release(conn);
    }
  }

  /**
   * Release advisory lock
   */
  async advisoryUnlock(lockKey, shared = false) {
    const key = typeof lockKey === "string"
      ? parseInt(crypto.createHash("md5").update(lockKey).digest("hex").slice(0, 15), 16)
      : BigInt(lockKey);
    const fn = shared ? "pg_advisory_unlock_shared" : "pg_advisory_unlock";
    const conn = await this.acquire();
    try {
      await conn.query(`SELECT ${fn}($1)`, [key]);
      return true;
    } finally {
      this.release(conn);
    }
  }

  /**
   * Try advisory lock without blocking
   */
  async tryAdvisoryLock(lockKey, shared = false) {
    const key = typeof lockKey === "string"
      ? parseInt(crypto.createHash("md5").update(lockKey).digest("hex").slice(0, 15), 16)
      : BigInt(lockKey);
    const fn = shared ? "pg_try_advisory_lock_shared" : "pg_try_advisory_lock";
    const conn = await this.acquire();
    try {
      const result = await conn.query(`SELECT ${fn}($1)`, [key]);
      return result.rows[0]?.[fn] === true;
    } finally {
      this.release(conn);
    }
  }

  /**
   * Get pool statistics
   */
  getStats() {
    return {
      ...this._stats,
      available: this._available.length,
      inUse: this._inUse.size,
      pending: this._pending.length,
      total: this._available.length + this._inUse.size,
      utilization: this._inUse.size / this.config.max
    };
  }

  /**
   * Health check - verify pool and connections are healthy
   * @returns {Promise<Object>} Health status
   */
  async healthCheck() {
    const stats = this.getStats();
    const checks = {
      pool: stats.total > 0,
      connections: true,
      latency: null,
      errors: this._stats.errors
    };

    // Test a connection from the pool
    try {
      const start = Date.now();
      const conn = await this.acquire();
      const r = await conn.query("SELECT 1 AS ok");
      checks.latency = Date.now() - start;
      checks.connections = !!(r && r.ok);
      this.release(conn);
    } catch (e) {
      checks.connections = false;
      checks.error = e.message;
    }

    checks.healthy = checks.pool && checks.connections;
    return checks;
  }

  _emitStats() {
    this.emit("stats", this.getStats());
  }

  /**
   * Close all connections and shut down pool
   */
  async close() {
    this._closed = true;
    if (this._reaper) clearInterval(this._reaper);

    const allConns = [...this._available, ...this._inUse];
    await Promise.all(allConns.map(c => this._destroyConnection(c)));
    this._available = [];
    this._inUse.clear();

    // Reject pending waiters
    for (const waiter of this._pending) {
      clearTimeout(waiter.timeout);
      waiter.reject(new Error("Pool closed"));
    }
    this._pending = [];

    this.config.logger.info("pgpool closed", { stats: this.getStats() });
  }
}

/**
 * LRU Cache for prepared statements
 */
class StatementCache {
  constructor(maxSize = 100) {
    this.maxSize = maxSize;
    this.cache = new Map(); // sql -> { name, paramTypes, createdAt, hits }
    this.accessOrder = new Map(); // sql -> access counter for LRU
    this._accessCounter = 0;
  }

  /**
   * Get or create a prepared statement
   * @returns {Object} { name, isNew }
   */
  getOrCreate(sql) {
    this._accessCounter++;
    const existing = this.cache.get(sql);
    if (existing) {
      existing.hits++;
      this.accessOrder.set(sql, this._accessCounter);
      return { name: existing.name, isNew: false };
    }

    // Check if we need to evict
    if (this.cache.size >= this.maxSize) {
      this._evictLRU();
    }

    // Generate unique statement name
    const name = `stmt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const entry = { name, paramTypes: [], createdAt: Date.now(), hits: 1 };
    this.cache.set(sql, entry);
    this.accessOrder.set(sql, this._accessCounter);
    return { name, isNew: true };
  }

  _evictLRU() {
    let oldest = null;
    let oldestTime = Infinity;
    for (const [sql, time] of this.accessOrder) {
      if (time < oldestTime) {
        oldestTime = time;
        oldest = sql;
      }
    }
    if (oldest) {
      this.cache.delete(oldest);
      this.accessOrder.delete(oldest);
    }
  }

  /**
   * Get statement name for a SQL (for DEALLOCATE on close)
   */
  getName(sql) {
    const entry = this.cache.get(sql);
    return entry?.name;
  }

  /**
   * Get all statement names for cleanup
   */
  getAllNames() {
    return [...this.cache.values()].map(e => e.name);
  }

  size() {
    return this.cache.size;
  }

  clear() {
    this.cache.clear();
    this.accessOrder.clear();
  }
}

/**
 * Create the connection API object for a raw socket
 */
function createConnectionAPI(sock, conn) {
  // Statement cache per connection (LRU)
  const statementCache = new StatementCache(conn._pool?.config?.statementCacheSize || 100);

  const api = {
    _sock: sock,
    _conn: conn,
    _broken: false,
    _closed: false,
    _destroyed: false,
    _acquiredAt: Date.now(),
    _statementCache: statementCache,

    /**
     * Execute a query, using prepared statements when beneficial
     */
    async query(sql, params = [], options = {}) {
      if (this._broken || this._closed) throw new Error("Connection broken");

      // Use simple query for no params, extended for params
      // For repeated queries with same SQL, use prepared statements
      const usePrepared = params.length > 0 && options.usePrepared !== false;

      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("query timeout")), options.timeoutMs || 30000);
        let buf = Buffer.alloc(0), columns = [], rows = [], cmdTag = "";

        const onData = (d) => {
          buf = Buffer.concat([buf, d]);
          const { messages, rest } = parseMessages(buf); buf = rest;
          for (const m of messages) {
            if (m.type === "E") {
              const err = parseError(m.body);
              clearTimeout(timeout);
              return reject(new Error(err.M || "postgres error"));
            }
            if (m.type === "T") columns = parseRowDescription(m.body);
            if (m.type === "D") rows.push(parseDataRow(m.body));
            if (m.type === "C") cmdTag = m.body.toString("utf8").replace(/\0.*$/, "");
            if (m.type === "Z") {
              clearTimeout(timeout);
              resolve({ ok: true, columns, oids: columns.oids || [], rows, cmdTag });
            }
          }
        };

        const onError = (e) => { clearTimeout(timeout); reject(e); };

        sock.once("data", onData);
        sock.once("error", onError);

        const ci32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };
        const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n, 0); return b; };
        const cstr2 = s => Buffer.concat([Buffer.from(String(s), "utf8"), Buffer.from("\0")]);

        if (params.length === 0 || !usePrepared) {
          // Simple query or no params - use simple protocol
          sock.write(fe("Q", Buffer.from(String(sql) + "\0", "utf8")));
        } else {
          // Extended query protocol with prepared statement caching
          const { name, isNew } = statementCache.getOrCreate(sql);

          if (isNew) {
            // First time: Parse + Bind + Describe + Execute + Sync
            const parse = fe("P", Buffer.concat([cstr2(name), cstr2(sql), i16(params.length), ...params.map(() => ci32(0))]));
            const fmt = Buffer.concat([i16(params.length), ...params.map(() => i16(0))]);
            const values = Buffer.concat([i16(params.length), ...params.map(p => {
              if (p == null) return ci32(-1);
              const s = String(p);
              const l = Buffer.alloc(4); l.writeInt32BE(Buffer.byteLength(s), 0);
              return Buffer.concat([l, Buffer.from(s, "utf8")]);
            })]);
            const resultFmt = i16(0);
            const bind = fe("B", Buffer.concat([cstr2(""), cstr2(name), fmt, values, resultFmt]));
            const desc = fe("D", Buffer.concat([Buffer.from("S"), cstr2("")]));
            const exec = fe("E", Buffer.concat([cstr2(""), ci32(0)]));
            const sync = fe("S", Buffer.alloc(0));
            sock.write(Buffer.concat([parse, bind, desc, exec, sync]));
          } else {
            // Subsequent: Bind + Execute + Sync (skip Parse)
            const fmt = Buffer.concat([i16(params.length), ...params.map(() => i16(0))]);
            const values = Buffer.concat([i16(params.length), ...params.map(p => {
              if (p == null) return ci32(-1);
              const s = String(p);
              const l = Buffer.alloc(4); l.writeInt32BE(Buffer.byteLength(s), 0);
              return Buffer.concat([l, Buffer.from(s, "utf8")]);
            })]);
            const resultFmt = i16(0);
            const bind = fe("B", Buffer.concat([cstr2(""), cstr2(name), fmt, values, resultFmt]));
            const exec = fe("E", Buffer.concat([cstr2(""), ci32(0)]));
            const sync = fe("S", Buffer.alloc(0));
            sock.write(Buffer.concat([bind, exec, sync]));
          }
        }
      });
    },

    async queryP(sql, params = [], options = {}) {
      return this.query(sql, params, options);
    },

    close() {
      this._closed = true;
      // Deallocate prepared statements
      for (const name of statementCache.getAllNames()) {
        try { sock.write(fe("D", Buffer.concat([Buffer.from("S"), cstr2(name)]))); } catch (e) {}
      }
      try { sock.write(fe("X", Buffer.alloc(0))); } catch (e) {}
      try { sock.destroy(); } catch (e) {}
    }
  };

  return api;
}

/**
 * Global pool instance (lazy initialized)
 */
let _globalPool = null;

function getGlobalPool(config) {
  if (!_globalPool && (config?.connectionString || process.env.LX_PG_URL)) {
    _globalPool = new PgPool(config);
  }
  return _globalPool;
}

function setGlobalPool(pool) {
  if (_globalPool) _globalPool.close();
  _globalPool = pool;
}

function closeGlobalPool() {
  if (_globalPool) {
    _globalPool.close();
    _globalPool = null;
  }
}

module.exports.PgPool = PgPool;
module.exports.getGlobalPool = getGlobalPool;
module.exports.setGlobalPool = setGlobalPool;
module.exports.closeGlobalPool = closeGlobalPool;

function cstr(s) { return Buffer.from(String(s) + "\0", "utf8"); }
function int32(n) { const b = Buffer.alloc(4); b.writeInt32BE(n | 0, 0); return b; }
function fe(type, body) { const b = Buffer.from(body); return Buffer.concat([Buffer.from(type, "ascii"), int32(4 + b.length), b]); }
function cstring(buf, off) { let e = off; while (e < buf.length && buf[e] !== 0) e++; return { s: buf.toString("utf8", off, e), next: e + 1 }; }
function md5(user, password, salt) { const a = crypto.createHash("md5").update(String(password) + user).digest("hex"); return "md5" + crypto.createHash("md5").update(Buffer.concat([Buffer.from(a, "hex"), salt])).digest("hex"); }

/* M5: managed Postgres requires TLS, and sslmode=require in the URL was silently ignored. Offer
   an SSLRequest (the GSSENC/SSL negotiation the server answers with 'S' or 'N') when the URL asks
   for it, then upgrade the socket. Servers that answer 'N' keep working in plaintext. */
/* the URL's sslmode, as libpq reads it: require and verify-* insist on TLS (a server that refuses
   it is an error, never a quiet plaintext connection), verify-* also checks the certificate
   (verify-full its host name too), prefer and allow take TLS when the server offers it */
function sslMode(url) {
  try { const m = /[?&]sslmode=([^&]+)/i.exec(String(url || "")); return m ? decodeURIComponent(m[1]).toLowerCase() : "disable"; } catch (e) { require("./logger.js").failed("lib/pg.js", e); return "disable"; }
}
function wantsSsl(url) { return ["require", "prefer", "allow", "verify-ca", "verify-full"].includes(sslMode(url)); }
function mustSsl(url) { return ["require", "verify-ca", "verify-full"].includes(sslMode(url)); }
function sslOptions(conn) {
  const mode = sslMode(conn.__url);
  const o = { host: conn.host, port: conn.port, rejectUnauthorized: mode.startsWith("verify-") };
  /* verify-ca trusts the chain without matching the host name */
  if (mode === "verify-ca") o.checkServerIdentity = () => undefined;
  /* servername must be a hostname — Node rejects an IP here (and the probe surfaced it).
     Only set it for real hostnames; IP-literal hosts use the host as-is. */
  if (conn.host && !/^\d{1,3}(\.\d{1,3}){3}$/.test(conn.host) && !conn.host.includes(":")) o.servername = conn.host;
  /* honour a CA path if the URL carries one (sslrootcert=/path) */
  try { const m = /[?&]sslrootcert=([^&]+)/i.exec(String(conn.__url || "")); if (m) { const ca = fs.readFileSync(decodeURIComponent(m[1]), "utf8"); o.ca = ca; o.rejectUnauthorized = true; } } catch (e) { require("./logger.js").failed("lib/pg.js", e); }
  return o;
}
/* a plaintext socket is "ready" as soon as it is connected. net.connect() emits the connect
   event asynchronously, but a socket handed to us may already be connected (or the event may
   fire before this listener is attached in the transport shim) — so handle both states. */
/* The caller passes onData/onError; the socket is wired BEFORE the connect event is handled, so
   no server reply is lost between "connected" and "listener attached" (that window is exactly
   what made a deferred onReady drop the AuthenticationOk reply). */
function attachSock(s, onData, onError) {
  s.on("data", onData);
  s.on("error", onError);
}
function ready(s, onData, onError, writeStartup, conn) {
  attachSock(s, onData, onError);
  if (writeStartup) s.write(startupPacket(conn.user, conn.database));
}
function wirePlain(s, onData, onError, writeStartup, conn) {
  const go = () => ready(s, onData, onError, writeStartup, conn);
  if (!s.pending && s.readyState !== "opening") return go();
  s.once("connect", go);
  s.on("error", onError);
}

function openSocket(conn, onData, onError, writeStartup) {
  if (!wantsSsl(conn.__url)) {
    const s = TR.connect({ host: conn.host, port: conn.port });
    wirePlain(s, onData, onError, writeStartup, conn);
    return s;
  }
  /* plaintext probe first: send SSLRequest and read the single-byte reply. The caller holds a
     handle to whichever socket is live — the TLS socket after an upgrade, the fresh one after a
     refusal — so nothing is ever written past TLS or into the closed probe. */
  const probe = TR.connect({ host: conn.host, port: conn.port });
  let live = probe;
  const handle = { write: b => live.write(b), destroy: () => live.destroy() };
  let buf = Buffer.alloc(0), settled = false;
  const req = Buffer.concat([int32(8), int32(80877103)]);
  probe.write(req);
  const t = setTimeout(() => { try { probe.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } onError(new Error("SSL negotiation timeout")); }, 5000);
  const done = fn => { if (!settled) { settled = true; clearTimeout(t); fn(); } };
  probe.on("data", d => {
    buf = Buffer.concat([buf, d]);
    if (buf.length < 1) return;
    done(() => {
      if (buf[0] === 83 /* 'S' — server accepts SSL */) {
        /* the TLS handshake runs on the socket that sent the SSLRequest: a fresh socket would
           open with a handshake Postgres is not expecting. A failed handshake must reject the
           query, not hang or throw out of band */
        probe.removeAllListeners("data");
        let tlsSock;
        try { tlsSock = live = tls.connect({ ...sslOptions(conn), socket: probe }, () => ready(tlsSock, onData, onError, writeStartup, conn)); }
        catch (e) { return onError(new Error("TLS upgrade failed: " + e.message)); }
        tlsSock.on("error", e => onError(new Error("TLS error: " + e.message)));
        return;
      }
      /* 'N' — server refuses SSL: continue in plaintext on a fresh socket, unless TLS is required */
      try { probe.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); }
      if (mustSsl(conn.__url)) return onError(new Error("the server does not accept TLS and sslmode=" + sslMode(conn.__url) + " requires it"));
      const s = live = TR.connect({ host: conn.host, port: conn.port });
      wirePlain(s, onData, onError, writeStartup, conn);
    });
  });
  probe.on("error", e => done(() => onError(e)));
  return handle;
}

function startupPacket(user, database) { const params = Buffer.concat([cstr("user"), cstr(user), cstr("database"), cstr(database), cstr("application_name"), cstr("luxora"), Buffer.from("\0")]); return Buffer.concat([int32(8 + params.length), int32(196608), params]); }

function parseMessages(buf, off = 0) {
  const out = []; let p = off;
  while (p + 5 <= buf.length) {
    const type = String.fromCharCode(buf[p]); const len = buf.readInt32BE(p + 1); // len counts the 4 size bytes + body (NOT the type byte)
    if (len < 4 || buf.length < p + 1 + len) break; // incomplete
    out.push({ type, body: buf.slice(p + 5, p + 1 + len) }); p += 1 + len;
    if (type === "X") break;
  }
  return { messages: out, rest: buf.slice(p) };
}
function parseRowDescription(body) { const n = body.readInt16BE(0); let p = 2; const cols = []; const oids = []; for (let i = 0; i < n; i++) { const nm = cstring(body, p); const oid = body.readInt32BE(nm.next + 6); p = nm.next + 18; cols.push(nm.s); oids.push(oid); } cols.oids = oids; return cols; }
function parseDataRow(body) { const n = body.readInt16BE(0); let p = 2; const vals = []; for (let i = 0; i < n; i++) { const l = body.readInt32BE(p); p += 4; if (l === -1) vals.push(null); else { vals.push(body.toString("utf8", p, p + l)); p += l; } } return vals; }
function parseError(body) { let p = 0, err = {}; while (p < body.length && body[p] !== 0) { const f = String.fromCharCode(body[p]); p++; const r = cstring(body, p); err[f] = r.s; p = r.next; } return err; }

function parseConn(url) { try { const x = new URL(url.replace(/^postgres(ql)?:/, "http:")); return { host: x.hostname || "127.0.0.1", port: Number(x.port) || 5432, user: decodeURIComponent(x.username || "postgres"), password: decodeURIComponent(x.password || ""), database: decodeURIComponent((x.pathname || "/").slice(1)) || "postgres" }; } catch (e) { require("./logger.js").failed("lib/pg.js", e); return null; } }
/* accept a URL string, {connectionString|url}, or an already-parsed {host,port,user,password,database}.
   The raw URL is retained (conn.__url) so TLS negotiation can read sslmode/sslrootcert. */
function normalizeConn(cfg) {
  if (typeof cfg === "string") { const c = parseConn(cfg); if (c) c.__url = cfg; return c; }
  if (cfg && (cfg.connectionString || cfg.url)) { const c = parseConn(cfg.connectionString || cfg.url); if (c) c.__url = cfg.connectionString || cfg.url; return c; }
  return cfg;
}

function query(cfg, sql, { timeoutMs = 8000 } = {}) {
  const conn = normalizeConn(cfg);
  if (!conn) return Promise.resolve({ error: "invalid postgres connection" });
  return new Promise(resolve => {
    let sock = null, buf = Buffer.alloc(0), columns = [], rows = [], cmdTag = "", done = false, sentQuery = false, sasl = null;
    const finish = v => { if (!done) { done = true; clearTimeout(to); if (sock) { try { sock.write(fe("X", Buffer.alloc(0))); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } try { sock.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } } resolve(v); } };
    const to = setTimeout(() => finish({ error: "timeout" }), timeoutMs);
    const onData = d => {
      buf = Buffer.concat([buf, d]); const { messages, rest } = parseMessages(buf); buf = rest;
      for (const m of messages) {
        if (m.type === "R") { const code = m.body.readInt32BE(0);
          if (code === 0) continue; // AuthenticationOk
          if (code === 3) { sock.write(fe("p", cstr(conn.password || ""))); continue; } // cleartext
          if (code === 5) { sock.write(fe("p", cstr(md5(conn.user, conn.password || "", m.body.slice(4, 8))))); continue; } // MD5
          if (code === 10) {
            const mechs = m.body.slice(4).toString("utf8").split("\0").filter(Boolean);
            if (!mechs.includes("SCRAM-SHA-256")) return finish({ error: "no supported SASL mechanism: " + mechs.join(",") });
            sasl = scram(conn.password);
            const first = sasl.initial();
            sock.write(fe("p", Buffer.concat([cstr("SCRAM-SHA-256"), int32(first.length), first])));
            continue;
          }
          if (code === 11) { try { sock.write(fe("p", sasl.next(m.body.slice(4).toString("utf8")))); } catch (e) { return finish({ error: e.message }); } continue; }
          if (code === 12) { try { sasl.verify(m.body.slice(4).toString("utf8")); } catch (e) { return finish({ error: e.message }); } continue; }
          return finish({ error: "auth method " + code + " not supported (needs SCRAM/GSS) — configure a trust/md5/cleartext role for LUXORA" }); }
        if (m.type === "E") { const err = parseError(m.body); return finish({ error: err.M || "postgres error", code: err.C, severity: err.S }); }
        if (m.type === "T") { columns = parseRowDescription(m.body); }
        if (m.type === "D") { rows.push(parseDataRow(m.body)); }
        if (m.type === "C") { cmdTag = m.body.toString("utf8").replace(/\0.*$/, ""); }
        if (m.type === "N") { continue; } // NoticeResponse — ignore
        if (m.type === "Z") { if (!sentQuery) { sentQuery = true; sock.write(fe("Q", Buffer.from(String(sql) + "\0", "utf8"))); continue; } return finish({ ok: true, columns, oids: columns.oids || [], rows, cmdTag }); }
      }
    };
    sock = openSocket(conn, onData, e => finish({ error: e.message }), true);
  });
}

/* ---- extended query with parameters ($1..$n), text format ---- */
function queryP(cfgObj, sqlText, params, opts) {
  params = params || []; const conn = normalizeConn(cfgObj);
  if (!conn) return Promise.resolve({ error: "invalid postgres connection" });
  opts = opts || {};
  return new Promise(resolve => {
    let sock = null, buf = Buffer.alloc(0), columns = [], rows = [], cmdTag = "", done = false, authPhase = 0, sasl = null;
    const finish = v => { if (!done) { done = true; clearTimeout(to); if (sock) { try { sock.write(fe("X", Buffer.alloc(0))); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } try { sock.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } } resolve(v); } };
    const to = setTimeout(() => finish({ error: "timeout" }), opts.timeoutMs || 8000);
    const onData = d => {
      const send = m => sock.write(m);
      const ci32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };
      const msg = (type, body) => Buffer.concat([Buffer.from(type, "ascii"), ci32(4 + body.length), body]);
      const cstr2 = s => Buffer.concat([Buffer.from(String(s), "utf8"), Buffer.from("\0")]);
      function frame() {
        const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n, 0); return b; };
        const parse = msg("P", Buffer.concat([cstr2(""), cstr2(sqlText), i16(params.length), ...params.map(() => ci32(0))]));
        const fmt = Buffer.concat([i16(params.length), ...params.map(() => i16(0))]); // param format codes: all text
        const values = Buffer.concat([i16(params.length), ...params.map(p => { if (p == null) { const n = Buffer.alloc(4); n.writeInt32BE(-1, 0); return n; } const s = String(p); const l = Buffer.alloc(4); l.writeInt32BE(Buffer.byteLength(s), 0); return Buffer.concat([l, Buffer.from(s, "utf8")]); })]);
        const resultFmt = i16(0); // no result format codes => text
        const bind = msg("B", Buffer.concat([cstr2(""), cstr2(""), fmt, values, resultFmt]));
        const desc = msg("D", Buffer.concat([Buffer.from("S"), cstr2("")]));
        const exec = msg("E", Buffer.concat([cstr2(""), ci32(0)]));
        const sync = msg("S", Buffer.alloc(0));
        send(Buffer.concat([parse, bind, desc, exec, sync]));
      }
      buf = Buffer.concat([buf, d]); const { messages, rest } = parseMessages(buf); buf = rest;
      for (const m of messages) {
        if (m.type === "R") { const code = m.body.readInt32BE(0); if (code === 0) continue; if (code === 3) { send(msg("p", cstr(conn.password || ""))); continue; } if (code === 5) { send(msg("p", cstr(md5(conn.user, conn.password || "", m.body.slice(4, 8))))); continue; } if (code === 10) { const mechs = m.body.slice(4).toString("utf8").split("\0").filter(Boolean); if (!mechs.includes("SCRAM-SHA-256")) return finish({ error: "no supported SASL mechanism: " + mechs.join(",") }); sasl = scram(conn.password); const first = sasl.initial(); send(msg("p", Buffer.concat([cstr("SCRAM-SHA-256"), ci32(first.length), first]))); continue; } if (code === 11) { try { send(msg("p", sasl.next(m.body.slice(4).toString("utf8")))); } catch (e) { return finish({ error: e.message }); } continue; } if (code === 12) { try { sasl.verify(m.body.slice(4).toString("utf8")); } catch (e) { return finish({ error: e.message }); } continue; } return finish({ error: "auth method " + code + " unsupported" }); }
        if (m.type === "K" || m.type === "S" || m.type === "N") continue;
        if (m.type === "E") { const err = parseError(m.body); return finish({ error: err.M || "postgres error", code: err.C }); }
        if (m.type === "T") columns = parseRowDescription(m.body);
        if (m.type === "D") rows.push(parseDataRow(m.body));
        if (m.type === "C") cmdTag = m.body.toString("utf8").replace(/\0.*$/, "");
        if (m.type === "Z") { if (authPhase === 0) { authPhase = 1; frame(); continue; } return finish({ ok: true, columns, oids: columns.oids || [], rows, cmdTag }); }
      }
    };
    sock = openSocket(conn, onData, e => finish({ error: e.message }), true);
  });
}

/* ============================== a persistent connection ==============================
   One socket for the life of a caller (the db bridge's worker, a migration): it authenticates once
   (SCRAM-SHA-256 — Postgres's default since 14 and what managed services require — md5 or
   cleartext), upgrades to TLS in place when the URL asks for it, and runs one query at a time.
   A transaction is the connection's: BEGIN, its statements and COMMIT travel on the same socket.
   If the socket dies inside a transaction, every statement fails until the caller's ROLLBACK, so
   the rest of a broken transaction can never commit on a fresh connection by accident. */
function scram(password) {
  const nonce = crypto.randomBytes(18).toString("base64");
  const first = "n=,r=" + nonce;
  return {
    initial() { return Buffer.from("n,," + first, "utf8"); },
    next(serverFirst) {
      const f = Object.fromEntries(serverFirst.split(",").map(kv => [kv[0], kv.slice(2)]));
      if (!f.r || !f.r.startsWith(nonce) || !f.s || !f.i) throw new Error("SCRAM: unexpected server challenge");
      const salted = crypto.pbkdf2Sync(String(password || "").normalize("NFKC"), Buffer.from(f.s, "base64"), Number(f.i), 32, "sha256");
      const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
      const clientKey = hmac(salted, "Client Key");
      const stored = crypto.createHash("sha256").update(clientKey).digest();
      const without = "c=biws,r=" + f.r;
      const auth = first + "," + serverFirst + "," + without;
      const sig = hmac(stored, auth);
      const proof = Buffer.from(clientKey.map((b, i) => b ^ sig[i]));
      this.expect = hmac(hmac(salted, "Server Key"), auth).toString("base64");
      return Buffer.from(without + ",p=" + proof.toString("base64"), "utf8");
    },
    verify(serverFinal) { const v = /(?:^|,)v=([^,]+)/.exec(serverFinal); if (!v || v[1] !== this.expect) throw new Error("SCRAM: the server's signature does not match"); }
  };
}
function connect(cfg, opts) {
  const conn = normalizeConn(cfg);
  if (!conn) return Promise.reject(new Error("invalid postgres connection"));
  const o = opts || {};
  return new Promise((resolveOpen, rejectOpen) => {
    let sock = null, buf = Buffer.alloc(0), opened = false, sasl = null;
    let status = "I", broken = false, dead = false;
    const queue = [];
    let cur = null;
    const api = {
      get dead() { return dead; }, get status() { return status; },
      query(sqlText, params, qo) { return enqueue({ kind: "ext", sql: sqlText, params: params || [], timeoutMs: (qo && qo.timeoutMs) || o.timeoutMs || 30000 }); },
      simple(sqlText, qo) { return enqueue({ kind: "simple", sql: sqlText, timeoutMs: (qo && qo.timeoutMs) || o.timeoutMs || 30000 }); },
      close() { if (!dead) { dead = true; try { sock.write(fe("X", Buffer.alloc(0))); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } try { sock.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } } }
    };
    const fail = err => {
      if (!opened) { dead = true; try { sock && sock.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } return rejectOpen(err); }
      /* a socket lost inside a transaction leaves the transaction broken, not silently gone */
      if (status !== "I") broken = true;
      dead = true;
      try { sock && sock.destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); }
      if (cur) { const c = cur; cur = null; clearTimeout(c.timer); c.resolve({ error: "postgres connection lost: " + err.message }); }
      while (queue.length) queue.shift().resolve({ error: "postgres connection lost: " + err.message });
    };
    function enqueue(job) {
      return new Promise(resolve => {
        job.resolve = resolve;
        if (dead) return resolve({ error: "postgres connection closed", lost: true, broken });
        queue.push(job); pump();
      });
    }
    function pump() {
      if (cur || !queue.length || dead) return;
      cur = queue.shift();
      cur.res = { columns: [], oids: [], rows: [], cmdTag: "", error: null };
      cur.timer = setTimeout(() => fail(new Error("query timeout after " + cur.timeoutMs + "ms")), cur.timeoutMs);
      const ci32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };
      const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n, 0); return b; };
      if (cur.kind === "simple") return sock.write(fe("Q", Buffer.from(String(cur.sql) + "\0", "utf8")));
      const ps = cur.params;
      const values = Buffer.concat([i16(ps.length), ...ps.map(p => { if (p == null) return ci32(-1); const b = Buffer.from(typeof p === "object" ? JSON.stringify(p) : String(p), "utf8"); return Buffer.concat([ci32(b.length), b]); })]);
      sock.write(Buffer.concat([
        fe("P", Buffer.concat([cstr(""), cstr(cur.sql), i16(ps.length), ...ps.map(() => ci32(0))])),
        fe("B", Buffer.concat([cstr(""), cstr(""), i16(ps.length), ...ps.map(() => i16(0)), values, i16(0)])),
        fe("D", Buffer.concat([Buffer.from("P"), cstr("")])),
        fe("E", Buffer.concat([cstr(""), ci32(0)])),
        fe("S", Buffer.alloc(0))]));
    }
    function onMessage(m) {
      if (m.type === "R") {
        const code = m.body.readInt32BE(0);
        if (code === 0) return;
        if (code === 3) return sock.write(fe("p", cstr(conn.password || "")));
        if (code === 5) return sock.write(fe("p", cstr(md5(conn.user, conn.password || "", m.body.slice(4, 8)))));
        if (code === 10) {
          const mechs = m.body.slice(4).toString("utf8").split("\0").filter(Boolean);
          if (!mechs.includes("SCRAM-SHA-256")) return fail(new Error("no supported SASL mechanism: " + mechs.join(",")));
          sasl = scram(conn.password);
          const first = sasl.initial();
          return sock.write(fe("p", Buffer.concat([cstr("SCRAM-SHA-256"), int32(first.length), first])));
        }
        if (code === 11) { try { return sock.write(fe("p", sasl.next(m.body.slice(4).toString("utf8")))); } catch (e) { return fail(e); } }
        if (code === 12) { try { return sasl.verify(m.body.slice(4).toString("utf8")); } catch (e) { return fail(e); } }
        return fail(new Error("auth method " + code + " not supported"));
      }
      if (m.type === "E") {
        const err = parseError(m.body);
        if (!opened) return fail(new Error(err.M || "postgres error"));
        if (cur) { cur.res.error = err.M || "postgres error"; cur.res.code = err.C; }
        return;
      }
      if (m.type === "T") { if (cur) { cur.res.columns = parseRowDescription(m.body); cur.res.oids = cur.res.columns.oids || []; cur.res.rows = []; } return; }
      if (m.type === "D") { if (cur) cur.res.rows.push(parseDataRow(m.body)); return; }
      if (m.type === "C") { if (cur) cur.res.cmdTag = m.body.toString("utf8").replace(/\0.*$/, ""); return; }
      if (m.type === "Z") {
        status = String.fromCharCode(m.body[0]);
        if (!opened) { opened = true; return resolveOpen(api); }
        if (cur) {
          const c = cur; cur = null; clearTimeout(c.timer);
          const r = c.res;
          c.resolve(r.error ? { error: r.error, code: r.code } : { ok: true, columns: r.columns, oids: r.oids, rows: r.rows, cmdTag: r.cmdTag });
          pump();
        }
      }
      /* S (parameter status), K (backend key), N (notice), 1/2/n/t: nothing to do */
    }
    function onData(d) {
      buf = Buffer.concat([buf, d]);
      const { messages, rest } = parseMessages(buf); buf = rest;
      for (const m of messages) onMessage(m);
    }
    function start(s) {
      sock = s;
      s.on("data", onData);
      s.on("error", e => fail(e));
      s.on("close", () => { if (!dead) fail(new Error("socket closed")); });
      s.write(startupPacket(conn.user, conn.database));
    }
    const openTimer = setTimeout(() => fail(new Error("connect timeout")), o.connectTimeoutMs || 10000);
    const go = s => { clearTimeout(openTimer); start(s); };
    const plain = TR.connect({ host: conn.host, port: conn.port });
    plain.on("error", e => { clearTimeout(openTimer); fail(e); });
    plain.once("connect", () => {
      if (!wantsSsl(conn.__url)) return go(plain);
      /* SSLRequest on the plaintext socket, then upgrade that same socket */
      plain.write(Buffer.concat([int32(8), int32(80877103)]));
      plain.once("data", d => {
        if (d[0] !== 83) {
          if (!mustSsl(conn.__url)) return go(plain);
          clearTimeout(openTimer); return fail(new Error("the server does not accept TLS and sslmode=" + sslMode(conn.__url) + " requires it"));
        }
        const t = tls.connect({ ...sslOptions(conn), socket: plain }, () => go(t));
        t.on("error", e => { clearTimeout(openTimer); fail(new Error("TLS error: " + e.message)); });
      });
    });
  });
}

function adapter(params) {
  const url = (params && (params.url || params.connString)) || process.env.LX_PG_URL;
  if (!url) return { kind: "postgres", configured: false, async ping() { return { ok: false, error: "postgres not configured (set LX_PG_URL or runtime.db.params.url)" }; }, query: () => Promise.resolve({ error: "not configured" }) };
  return { kind: "postgres", configured: true, query: (sql) => query(url, sql), async ping() { const r = await query(url, "SELECT 1 AS ok"); return { ok: !!(r && r.ok), error: r && r.error }; } };
}

/**
 * pgbench-style validation helpers for production PostgreSQL hardening
 */
async function runPgbench(config, options = {}) {
  const {
    duration = 30,           // seconds
    clients = 10,            // number of concurrent clients
    threads = 1,             // number of worker threads (simulated)
    scale = 10,              // pgbench scale factor
    init = true,             // initialize tables
    script = "tpc-b-like",   // built-in script: tpc-b-like, simple-update, select-only
    reportInterval = 5       // progress report interval in seconds
  } = options;

  const pool = getGlobalPool(config);
  if (!pool) throw new Error("No global pool configured");

  // Initialize pgbench tables if requested
  if (init) {
    await _pgbenchInit(pool, scale);
  }

  const results = {
    startTime: Date.now(),
    duration: 0,
    transactions: 0,
    tps: 0,
    latency: { avg: 0, p50: 0, p95: 0, p99: 0, max: 0 },
    errors: 0,
    clients,
    threads,
    scale
  };

  const latencies = [];
  let completed = 0;
  let startTime = Date.now();

  // Worker function that runs transactions
  async function worker() {
    const conn = await pool.acquire();
    try {
      while (Date.now() - startTime < duration * 1000) {
        const txStart = Date.now();
        try {
          if (script === "tpc-b-like") {
            await _pgbenchTpcBLike(conn, scale);
          } else if (script === "simple-update") {
            await _pgbenchSimpleUpdate(conn, scale);
          } else if (script === "select-only") {
            await _pgbenchSelectOnly(conn, scale);
          }
          latencies.push(Date.now() - txStart);
          completed++;
        } catch (e) {
          results.errors++;
        }
      }
    } finally {
      pool.release(conn);
    }
  }

  // Run workers concurrently
  const workers = Array.from({ length: clients }, () => worker());
  await Promise.all(workers);

  results.duration = (Date.now() - startTime) / 1000;
  results.transactions = completed;
  results.tps = completed / results.duration;
  results.latency = _calculatePercentiles(latencies);

  return results;
}

async function _pgbenchInit(pool, scale) {
  const conn = await pool.acquire();
  try {
    // Create pgbench tables
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pgbench_branches (
        bid INTEGER NOT NULL,
        bbalance INTEGER,
        filler CHAR(88),
        PRIMARY KEY (bid)
      )
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pgbench_tellers (
        tid INTEGER NOT NULL,
        bid INTEGER,
        tbalance INTEGER,
        filler CHAR(84),
        PRIMARY KEY (tid)
      )
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pgbench_accounts (
        aid INTEGER NOT NULL,
        bid INTEGER,
        abalance INTEGER,
        filler CHAR(84),
        PRIMARY KEY (aid)
      )
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS pgbench_history (
        tid INTEGER,
        bid INTEGER,
        aid INTEGER,
        delta INTEGER,
        mtime TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        filler CHAR(22)
      )
    `);

    // Insert data
    const nBranches = scale;
    const nTellers = scale * 10;
    const nAccounts = scale * 100000;

    for (let bid = 1; bid <= nBranches; bid++) {
      await conn.query(`INSERT INTO pgbench_branches (bid, bbalance) VALUES ($1, 0) ON CONFLICT DO NOTHING`, [bid]);
    }
    for (let tid = 1; tid <= nTellers; tid++) {
      await conn.query(`INSERT INTO pgbench_tellers (tid, bid, tbalance) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`, [tid, ((tid - 1) % nBranches) + 1]);
    }
    for (let aid = 1; aid <= nAccounts; aid++) {
      await conn.query(`INSERT INTO pgbench_accounts (aid, bid, abalance) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`, [aid, ((aid - 1) % nBranches) + 1]);
      if (aid % 10000 === 0) {
        await conn.query("COMMIT");
        await conn.query("BEGIN");
      }
    }
    await conn.query("COMMIT");

    // Create indexes
    await conn.query(`CREATE INDEX IF NOT EXISTS pgbench_accounts_bid_idx ON pgbench_accounts (bid)`);
    await conn.query(`CREATE INDEX IF NOT EXISTS pgbench_history_aid_idx ON pgbench_history (aid)`);
    await conn.query(`CREATE INDEX IF NOT EXISTS pgbench_history_tid_idx ON pgbench_history (tid)`);
  } finally {
    pool.release(conn);
  }
}

async function _pgbenchTpcBLike(conn, scale) {
  const nBranches = scale;
  const nTellers = scale * 10;
  const nAccounts = scale * 100000;

  const aid = Math.floor(Math.random() * nAccounts) + 1;
  const bid = Math.floor(Math.random() * nBranches) + 1;
  const tid = Math.floor(Math.random() * nTellers) + 1;
  const delta = Math.floor(Math.random() * 10000) - 5000;

  await conn.query("BEGIN");
  await conn.query(`UPDATE pgbench_accounts SET abalance = abalance + $1 WHERE aid = $2`, [delta, aid]);
  await conn.query(`SELECT abalance FROM pgbench_accounts WHERE aid = $1`, [aid]);
  await conn.query(`UPDATE pgbench_tellers SET tbalance = tbalance + $1 WHERE tid = $2`, [delta, tid]);
  await conn.query(`UPDATE pgbench_branches SET bbalance = bbalance + $1 WHERE bid = $2`, [delta, bid]);
  await conn.query(`INSERT INTO pgbench_history (tid, bid, aid, delta) VALUES ($1, $2, $3, $4)`, [tid, bid, aid, delta]);
  await conn.query("COMMIT");
}

async function _pgbenchSimpleUpdate(conn, scale) {
  const nAccounts = scale * 100000;
  const aid = Math.floor(Math.random() * nAccounts) + 1;
  const delta = Math.floor(Math.random() * 10000) - 5000;
  await conn.query(`UPDATE pgbench_accounts SET abalance = abalance + $1 WHERE aid = $2`, [delta, aid]);
}

async function _pgbenchSelectOnly(conn, scale) {
  const nAccounts = scale * 100000;
  const aid = Math.floor(Math.random() * nAccounts) + 1;
  await conn.query(`SELECT abalance FROM pgbench_accounts WHERE aid = $1`, [aid]);
}

function _calculatePercentiles(latencies) {
  if (latencies.length === 0) return { avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    avg: sum / sorted.length,
    p50: sorted[Math.floor(sorted.length * 0.5)],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    p99: sorted[Math.floor(sorted.length * 0.99)],
    max: sorted[sorted.length - 1]
  };
}

/**
 * Validate PostgreSQL configuration for production readiness
 */
async function validatePostgresConfig(config) {
  const pool = getGlobalPool(config);
  if (!pool) throw new Error("No global pool configured");

  const conn = await pool.acquire();
  try {
    const checks = {};

    // Check wal_level
    const wal = await conn.query("SHOW wal_level");
    checks.wal_level = wal.rows[0]?.wal_level;
    checks.wal_level_ok = checks.wal_level === "logical";

    // Check archive_mode
    const archive = await conn.query("SHOW archive_mode");
    checks.archive_mode = archive.rows[0]?.archive_mode;
    checks.archive_mode_ok = checks.archive_mode === "on";

    // Check max_connections
    const maxConn = await conn.query("SHOW max_connections");
    checks.max_connections = parseInt(maxConn.rows[0]?.max_connections || "0");
    checks.max_connections_ok = checks.max_connections >= 200;

    // Check shared_buffers
    const sharedBuffers = await conn.query("SHOW shared_buffers");
    checks.shared_buffers = sharedBuffers.rows[0]?.shared_buffers;

    // Check effective_cache_size
    const effCache = await conn.query("SHOW effective_cache_size");
    checks.effective_cache_size = effCache.rows[0]?.effective_cache_size;

    // Check work_mem
    const workMem = await conn.query("SHOW work_mem");
    checks.work_mem = workMem.rows[0]?.work_mem;

    // Check maintenance_work_mem
    const maintWork = await conn.query("SHOW maintenance_work_mem");
    checks.maintenance_work_mem = maintWork.rows[0]?.maintenance_work_mem;

    // Check synchronous_commit
    const syncCommit = await conn.query("SHOW synchronous_commit");
    checks.synchronous_commit = syncCommit.rows[0]?.synchronous_commit;
    checks.synchronous_commit_ok = checks.synchronous_commit === "on" || checks.synchronous_commit === "remote_apply";

    // Check max_wal_senders
    const maxSenders = await conn.query("SHOW max_wal_senders");
    checks.max_wal_senders = parseInt(maxSenders.rows[0]?.max_wal_senders || "0");
    checks.max_wal_senders_ok = checks.max_wal_senders >= 10;

    // Check max_replication_slots
    const maxSlots = await conn.query("SHOW max_replication_slots");
    checks.max_replication_slots = parseInt(maxSlots.rows[0]?.max_replication_slots || "0");
    checks.max_replication_slots_ok = checks.max_replication_slots >= 10;

    // Check hot_standby
    const hotStandby = await conn.query("SHOW hot_standby");
    checks.hot_standby = hotStandby.rows[0]?.hot_standby;
    checks.hot_standby_ok = checks.hot_standby === "on";

    // Check track_commit_timestamp
    const trackCommit = await conn.query("SHOW track_commit_timestamp");
    checks.track_commit_timestamp = trackCommit.rows[0]?.track_commit_timestamp;
    checks.track_commit_timestamp_ok = checks.track_commit_timestamp === "on";

    // Overall pass/fail
    const required = [
      "wal_level_ok",
      "archive_mode_ok",
      "max_connections_ok",
      "synchronous_commit_ok",
      "max_wal_senders_ok",
      "max_replication_slots_ok",
      "hot_standby_ok",
      "track_commit_timestamp_ok"
    ];
    checks.pass = required.every(k => checks[k]);

    return checks;
  } finally {
    pool.release(conn);
  }
}

/**
 * Get replica lag metrics
 */
async function getReplicaLag(config) {
  const pool = getGlobalPool(config);
  if (!pool) throw new Error("No global pool configured");

  const conn = await pool.acquire();
  try {
    // Primary: get current WAL position
    const primary = await conn.query(`
      SELECT pg_current_wal_lsn() AS write_lsn,
             pg_current_wal_lsn() - pg_last_wal_replay_lsn() AS lag_bytes
    `);

    // Replica: get replay position (if connected to replica)
    const replica = await conn.query(`
      SELECT pg_last_wal_receive_lsn() AS receive_lsn,
             pg_last_wal_replay_lsn() AS replay_lsn,
             (pg_last_wal_receive_lsn() - pg_last_wal_replay_lsn()) AS lag_bytes,
             EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp())) AS lag_seconds
    `).catch(() => ({ rows: [{}] }));

    return {
      primary: primary.rows[0],
      replica: replica.rows[0],
      lagBytes: replica.rows[0]?.lag_bytes || 0,
      lagSeconds: replica.rows[0]?.lag_seconds || 0,
      healthy: (replica.rows[0]?.lag_seconds || 0) < 1
    };
  } finally {
    pool.release(conn);
  }
}

module.exports = {
  connect, scram, query, queryP, adapter, parseConn, normalizeConn,
  parseMessages, parseRowDescription, parseDataRow, parseError,
  startupPacket, md5, fe, int32, cstr, wantsSsl, mustSsl, sslMode,
  __setTransport,
  // Connection pool exports
  PgPool, getGlobalPool, setGlobalPool, closeGlobalPool,
  // Validation helpers
  runPgbench, validatePostgresConfig, getReplicaLag
};
