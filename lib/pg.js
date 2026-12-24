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

/* ============================== the connection pool ==============================
   Pooled connections are connect()'s (below), so there is one implementation of authentication,
   TLS, framing and timeouts, not two. The pool adds: a ceiling, reuse, prepared statements, waiting
   in line, recycling, and locks held on a connection of their own.

   A pooled connection's query() throws on an error and answers { ok, columns, oids, rows, rowCount,
   cmdTag } with each row an object of typed values. An SQL error leaves the connection usable;
   only a lost socket or a timed-out query retires it. A connection given back inside a transaction
   is rolled back before anyone else gets it. */
const NUM_OIDS = new Set([20, 21, 23, 26, 700, 701, 790, 1700]), INT8 = 20, BOOL = 16;
function typed(v, oid) {
  if (v == null) return null;
  if (oid === BOOL) return v === "t";
  if (!NUM_OIDS.has(oid)) return v;
  const n = Number(v);
  /* money ("$1.00") and an integer beyond what a double holds exactly stay text */
  return Number.isNaN(n) || (oid === INT8 && !Number.isSafeInteger(n)) ? v : n;
}
function rowObjects(r) {
  return r.rows.map(row => { const o = {}; for (let i = 0; i < r.columns.length; i++) o[r.columns[i]] = typed(row[i], r.oids[i]); return o; });
}
/* a lock's name as the signed 64-bit key Postgres takes; an integer is used as it is */
function lockKeyOf(key) {
  return typeof key === "string" ? crypto.createHash("sha256").update(key).digest().readBigInt64BE(0).toString() : BigInt(key).toString();
}
const NO_LOG = { error() {}, warn() {}, info() {}, debug() {} };

class PooledConnection {
  constructor(pool, raw) { this._pool = pool; this._raw = raw; this._uses = 0; this._idleSince = Date.now(); }
  get dead() { return this._raw.dead; }
  get status() { return this._raw.status; }
  async _send(kind, sql, params, options) {
    this._uses++;
    const r = kind === "simple" ? await this._raw.simple(sql, options) : await this._raw.query(sql, params, options);
    if (r.error) { const e = new Error(r.error); if (r.code) e.code = r.code; throw e; }
    const tag = /(\d+)\s*$/.exec(r.cmdTag || "");
    return { ok: true, columns: r.columns, oids: r.oids, rows: rowObjects(r), rowCount: tag ? Number(tag[1]) : 0, cmdTag: r.cmdTag };
  }
  /* no parameters: the simple protocol, which also takes several statements in one text */
  query(sql, params, options) { return params && params.length ? this._send("ext", sql, params, options) : this._send("simple", sql, null, options); }
  /* always one prepared statement, so a text can never smuggle in a second */
  queryP(sql, params, options) { return this._send("ext", sql, params || [], options); }
  release() { this._pool.release(this); }
}

class PgPool extends EventEmitter {
  /**
   * @param {Object} config
   * @param {string} [config.connectionString] - Postgres URL (default LX_PG_URL)
   * @param {number} [config.min=2] - connections kept open when idle
   * @param {number} [config.max=100] - connections open at once, idle or not
   * @param {number} [config.idleTimeoutMs=30000] - idle time before one above min is closed
   * @param {number} [config.connectionTimeoutMs=5000] - to open one, and to wait for a free one
   * @param {number} [config.queryTimeoutMs=30000] - default for a query
   * @param {number} [config.maxUses=10000] - queries before a connection is replaced
   * @param {number} [config.statementCacheSize=100] - prepared statements kept per connection
   * @param {Object} [config.logger]
   */
  constructor(config = {}) {
    super();
    const c = this.config = {
      connectionString: config.connectionString || process.env.LX_PG_URL,
      min: config.min ?? 2, max: config.max ?? 100,
      idleTimeoutMs: config.idleTimeoutMs ?? 30000, connectionTimeoutMs: config.connectionTimeoutMs ?? 5000,
      queryTimeoutMs: config.queryTimeoutMs ?? 30000,
      maxUses: config.maxUses ?? 10000, statementCacheSize: config.statementCacheSize ?? 100,
      logger: config.logger || NO_LOG
    };
    c.max = Math.max(1, c.max); c.min = Math.min(Math.max(0, c.min), c.max);
    this._idle = [];            /* free, most recently used last */
    this._inUse = new Set();
    this._opening = 0;          /* counted against max while they connect */
    this._waiters = [];
    this._locks = new Map();    /* lock key -> the connections holding it */
    this._closed = false;
    this._stats = { totalCreated: 0, totalDestroyed: 0, totalAcquired: 0, totalReleased: 0, totalWaitTimeMs: 0, waitCount: 0, errors: 0 };
    for (let i = 0; i < c.min; i++) this._openSpare();
    this._reaper = setInterval(() => this._reap(), Math.max(50, Math.min(10000, c.idleTimeoutMs / 3)));
    this._reaper.unref();
  }

  get _size() { return this._idle.length + this._inUse.size + this._opening; }

  async _open() {
    this._opening++;
    try {
      const raw = await connect(this.config.connectionString, { timeoutMs: this.config.queryTimeoutMs, connectTimeoutMs: this.config.connectionTimeoutMs, statementCacheSize: this.config.statementCacheSize });
      const conn = new PooledConnection(this, raw);
      this._stats.totalCreated++;
      if (this._closed) { this._drop(conn); throw new Error("Pool is closed"); }
      return conn;
    } finally { this._opening--; }
  }
  /* a connection nobody has asked for by name: the first in line gets it, else it waits idle. When
     it cannot be opened the first in line hears why, instead of waiting out the clock. */
  _openSpare() {
    this._open().then(c => this._offer(c), e => {
      if (this._closed) return;
      this._stats.errors++;
      this.config.logger.warn("pgpool could not open a connection", { error: e.message });
      const w = this._waiters.shift();
      if (w) w.fail(e);
    });
  }
  _offer(conn) {
    const w = this._waiters.shift();
    if (w) { this._inUse.add(conn); w.give(conn); }
    else { conn._idleSince = Date.now(); this._idle.push(conn); }
    this._emitStats();
  }
  _drop(conn) { conn._raw.close(); this._stats.totalDestroyed++; }
  /* those in line are served by new connections as far as max allows */
  _serveWaiters() { for (let n = this._waiters.length - this._opening; n > 0 && this._size < this.config.max; n--) this._openSpare(); }

  async acquire() {
    if (this._closed) throw new Error("Pool is closed");
    while (this._idle.length) {
      const conn = this._idle.pop();
      if (conn.dead) { this._drop(conn); continue; }
      this._inUse.add(conn); this._stats.totalAcquired++; this._emitStats();
      return conn;
    }
    const from = Date.now(); this._stats.waitCount++;
    const conn = await new Promise((resolve, reject) => {
      const end = () => { clearTimeout(timer); this._stats.totalWaitTimeMs += Date.now() - from; };
      const w = { give: c => { end(); resolve(c); }, fail: e => { end(); reject(e); } };
      const timer = setTimeout(() => {
        const i = this._waiters.indexOf(w); if (i >= 0) this._waiters.splice(i, 1);
        w.fail(new Error("connection timeout: none of " + this.config.max + " pooled connections came free in " + this.config.connectionTimeoutMs + "ms"));
      }, this.config.connectionTimeoutMs);
      this._waiters.push(w);
      this._serveWaiters();
    });
    this._stats.totalAcquired++;
    return conn;
  }

  release(conn) {
    if (!conn || !this._inUse.has(conn)) return; /* given back already */
    this._stats.totalReleased++;
    if (!conn.dead && conn.status !== "I" && !this._closed) {
      conn._raw.simple("ROLLBACK", { timeoutMs: this.config.connectionTimeoutMs }).then(() => this._settle(conn));
      return;
    }
    this._settle(conn);
  }
  _settle(conn) {
    if (!this._inUse.delete(conn)) return; /* close() took it meanwhile */
    if (this._closed || conn.dead || conn.status !== "I" || conn._uses >= this.config.maxUses) { this._drop(conn); if (!this._closed) this._serveWaiters(); this._emitStats(); }
    else this._offer(conn);
  }

  _reap() {
    /* the longest idle go first; min stay open however long they are idle */
    let spare = this._size - this.config.min; const now = Date.now();
    this._idle = this._idle.filter(c => {
      if (!c.dead && (spare <= 0 || now - c._idleSince <= this.config.idleTimeoutMs)) return true;
      this._drop(c); spare--; return false;
    });
    this._emitStats();
  }

  async _with(fn) { const conn = await this.acquire(); try { return await fn(conn); } finally { this.release(conn); } }
  async _run(method, sql, params, options) {
    try { return await this._with(c => c[method](sql, params, options)); }
    catch (e) { this._stats.errors++; this.config.logger.error("pgpool query error", { error: e.message, sql: String(sql).slice(0, 100) }); throw e; }
  }
  query(sql, params, options) { return this._run("query", sql, params, options); }
  queryP(sql, params, options) { return this._run("queryP", sql, params, options); }

  /** Run fn(conn) in one transaction: committed when it resolves, rolled back when it throws. */
  transaction(fn) {
    return this._with(async conn => {
      await conn.query("BEGIN");
      const out = await fn(conn); /* a throw leaves it open, and release() rolls it back */
      const end = await conn.query("COMMIT");
      /* Postgres answers the COMMIT of a failed transaction with ROLLBACK, not with an error */
      if (end.cmdTag !== "COMMIT") throw new Error("the transaction was rolled back: a statement in it had failed");
      return out;
    });
  }

  /* ---- advisory locks. A session lock belongs to the connection that took it, so that connection
     stays checked out until the lock is released; losing it releases the lock on the server. ---- */
  async _lock(key, shared, wait, options) {
    const k = lockKeyOf(key), id = (shared ? "s" : "x") + k, conn = await this.acquire();
    try {
      const r = await conn.queryP(`SELECT ${wait ? "pg_advisory_lock" : "pg_try_advisory_lock"}${shared ? "_shared" : ""}($1::bigint) AS got`, [k], options);
      if (!wait && r.rows[0].got !== true) { this.release(conn); return false; }
    } catch (e) { this.release(conn); throw e; }
    if (!this._locks.has(id)) this._locks.set(id, []);
    this._locks.get(id).push(conn);
    return true;
  }
  /** Wait for a lock (options.timeoutMs, else the query timeout, bounds the wait by throwing). */
  advisoryLock(key, shared = false, options) { return this._lock(key, shared, true, options); }
  /** Take a lock if it is free: true when taken, false when someone else holds it. */
  tryAdvisoryLock(key, shared = false) { return this._lock(key, shared, false); }
  /** Release a lock this pool took: false when it holds none by that key. */
  async advisoryUnlock(key, shared = false) {
    const k = lockKeyOf(key), id = (shared ? "s" : "x") + k, held = this._locks.get(id);
    if (!held) return false;
    const conn = held.pop(); if (!held.length) this._locks.delete(id);
    try { return (await conn.queryP(`SELECT pg_advisory_unlock${shared ? "_shared" : ""}($1::bigint) AS freed`, [k])).rows[0].freed === true; }
    catch (e) { conn._raw.close(); throw e; } /* closing the session frees what it held */
    finally { this.release(conn); }
  }
  /** Run fn while holding the lock. */
  async withAdvisoryLock(key, fn, options) {
    await this.advisoryLock(key, false, options);
    try { return await fn(); } finally { await this.advisoryUnlock(key); }
  }

  getStats() {
    const inUse = this._inUse.size;
    return { ...this._stats, available: this._idle.length, inUse, opening: this._opening, pending: this._waiters.length, total: this._idle.length + inUse, utilization: inUse / this.config.max };
  }
  _emitStats() { this.emit("stats", this.getStats()); }

  /** One round trip through the pool: { healthy, latency, error?, ...stats }. */
  async healthCheck() {
    const from = Date.now();
    try { await this.query("SELECT 1 AS ok"); return { healthy: true, latency: Date.now() - from, ...this.getStats() }; }
    catch (e) { return { healthy: false, latency: null, error: e.message, ...this.getStats() }; }
  }

  async close() {
    if (this._closed) return;
    this._closed = true;
    clearInterval(this._reaper);
    for (const w of this._waiters.splice(0)) w.fail(new Error("Pool closed"));
    for (const conn of [...this._idle.splice(0), ...this._inUse]) this._drop(conn);
    this._inUse.clear(); this._locks.clear();
    this._emitStats();
  }
}
/* the names a pg.Pool caller uses, for the scripts */
PgPool.prototype.connect = PgPool.prototype.acquire;
PgPool.prototype.end = PgPool.prototype.close;

/* one pool per database, opened on first use. A caller naming another database gets that one's
   pool, never the first one opened. */
const _pools = new Map();
function getGlobalPool(config) {
  const c = config || {}, url = c.connectionString || process.env.LX_PG_URL;
  if (!url) return null;
  if (!_pools.has(url)) _pools.set(url, new PgPool({
    ...c, connectionString: url,
    min: c.min ?? 5, max: c.max ?? 100, idleTimeoutMs: c.idleTimeoutMs ?? 60000, connectionTimeoutMs: c.connectionTimeoutMs ?? 10000,
    maxUses: c.maxUses ?? 5000, statementCacheSize: c.statementCacheSize ?? 200
  }));
  return _pools.get(url);
}
async function closeGlobalPool() { const all = [..._pools.values()]; _pools.clear(); await Promise.all(all.map(p => p.close())); }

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
   the rest of a broken transaction can never commit on a fresh connection by accident.
   With statementCacheSize, query() keeps that many statements prepared, dropping the least recently
   used: a repeated text is parsed once. Without it every query is the unnamed statement. */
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
    let sock = null, plain = null, buf = Buffer.alloc(0), opened = false, sasl = null;
    const cacheSize = o.statementCacheSize || 0, prepared = new Map(); let stmtSeq = 0;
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
      if (!opened) { dead = true; clearTimeout(openTimer); try { (sock || plain).destroy(); } catch (e) { require("./logger.js").failed("lib/pg.js", e); } return rejectOpen(err); }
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
    const closeStmt = n => fe("C", Buffer.concat([Buffer.from("S"), cstr(n)]));
    /* a prepared statement the server refused, or whose plan a schema change made stale, is
       forgotten. Outside a transaction a stale one is prepared afresh and run again, which is safe:
       it failed before it ran. Inside one the transaction has failed, so the caller hears of it. */
    function forget(c) {
      if (prepared.get(c.sql) === c.named) prepared.delete(c.sql);
      if (c.parsed) sock.write(closeStmt(c.named)); /* its reply comes with the next Sync */
      const stale = c.res.code === "26000" || (c.res.code === "0A000" && /cached plan/.test(c.res.error));
      return stale && c.reused && status === "I";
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
      let name = "", parse = true, evict = [];
      if (cacheSize) {
        name = prepared.get(cur.sql) || "";
        if (name) { parse = false; prepared.delete(cur.sql); }
        else {
          name = "s" + (++stmtSeq);
          if (prepared.size >= cacheSize) { const [k, v] = prepared.entries().next().value; prepared.delete(k); evict = [closeStmt(v)]; }
        }
        prepared.set(cur.sql, name); /* last is the most recently used */
        cur.named = name; cur.reused = !parse; cur.parsed = !parse;
      }
      const values = Buffer.concat([i16(ps.length), ...ps.map(p => { if (p == null) return ci32(-1); const b = Buffer.from(typeof p === "object" ? JSON.stringify(p) : String(p), "utf8"); return Buffer.concat([ci32(b.length), b]); })]);
      sock.write(Buffer.concat([
        ...evict,
        ...(parse ? [fe("P", Buffer.concat([cstr(name), cstr(cur.sql), i16(ps.length), ...ps.map(() => ci32(0))]))] : []),
        fe("B", Buffer.concat([cstr(""), cstr(name), i16(ps.length), ...ps.map(() => i16(0)), values, i16(0)])),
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
      if (m.type === "1") { if (cur) cur.parsed = true; return; }
      if (m.type === "Z") {
        status = String.fromCharCode(m.body[0]);
        if (!opened) { opened = true; clearTimeout(openTimer); return resolveOpen(api); }
        if (cur) {
          const c = cur; cur = null; clearTimeout(c.timer);
          const r = c.res;
          if (r.error && c.named && forget(c)) { queue.unshift(c); return pump(); }
          c.resolve(r.error ? { error: r.error, code: r.code } : { ok: true, columns: r.columns, oids: r.oids, rows: r.rows, cmdTag: r.cmdTag });
          pump();
        }
      }
      /* S (parameter status), K (backend key), N (notice), 2/3/n/t: nothing to do */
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
    const go = s => { if (dead) return s.destroy(); start(s); };
    plain = TR.connect({ host: conn.host, port: conn.port });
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
          results.errors++; results.lastError = e.message;
          if (conn.dead) break;
          if (conn.status !== "I") await conn.query("ROLLBACK");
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

    /* 1 branch, 10 tellers and 100,000 accounts per unit of scale, as pgbench itself makes */
    const n = Math.max(1, Math.floor(Number(scale)) || 1), long = { timeoutMs: 600000 };
    await conn.query(`INSERT INTO pgbench_branches (bid, bbalance) SELECT g, 0 FROM generate_series(1, ${n}) g ON CONFLICT DO NOTHING`, [], long);
    await conn.query(`INSERT INTO pgbench_tellers (tid, bid, tbalance) SELECT g, (g - 1) / 10 + 1, 0 FROM generate_series(1, ${n * 10}) g ON CONFLICT DO NOTHING`, [], long);
    await conn.query(`INSERT INTO pgbench_accounts (aid, bid, abalance) SELECT g, (g - 1) / 100000 + 1, 0 FROM generate_series(1, ${n * 100000}) g ON CONFLICT DO NOTHING`, [], long);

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

/* How far behind the replicas of a server are, asked of the primary or of a standby itself.
   Answers { role, replicas: [{ name, state, lagBytes, lagSeconds }], healthy }. The primary knows
   every replica, physical or logical. healthy is null when there is no replica to judge, and
   never true on a guess: a replica that is not streaming, or whose lag is unknown, is not healthy. */
async function getReplicaLag(config, limits) {
  const pool = getGlobalPool(config);
  if (!pool) throw new Error("No global pool configured");
  return replicaLag(pool, limits);
}
async function replicaLag(pool, { maxSeconds = 1, maxBytes = 10485760 } = {}) {
  const standby = (await pool.query("SELECT pg_is_in_recovery() AS r")).rows[0].r;
  const { rows } = await pool.query(standby
    ? `SELECT 'local' AS name, COALESCE((SELECT status FROM pg_stat_wal_receiver), 'disconnected') AS state,
         pg_wal_lsn_diff(COALESCE(pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn()), pg_last_wal_replay_lsn()) AS bytes,
         CASE WHEN COALESCE(pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn()) = pg_last_wal_replay_lsn() THEN 0
              ELSE EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp()) END AS seconds`
    /* replay_lag is empty once a replica has caught up with an idle primary */
    : `SELECT COALESCE(NULLIF(application_name, ''), host(client_addr), pid::text) AS name, state,
         pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) AS bytes,
         CASE WHEN replay_lag IS NOT NULL THEN EXTRACT(EPOCH FROM replay_lag)
              WHEN replay_lsn = pg_current_wal_lsn() THEN 0 END AS seconds
       FROM pg_stat_replication ORDER BY 1`);
  const replicas = rows.map(x => ({
    name: x.name, state: x.state, lagBytes: x.bytes, lagSeconds: x.seconds,
    healthy: x.state === "streaming" && x.bytes != null && x.bytes <= maxBytes && (x.seconds == null ? x.bytes === 0 : x.seconds <= maxSeconds)
  }));
  return { role: standby ? "standby" : "primary", replicas, healthy: replicas.length ? replicas.every(x => x.healthy) : null };
}

module.exports = {
  connect, scram, query, queryP, adapter, parseConn, normalizeConn,
  parseMessages, parseRowDescription, parseDataRow, parseError,
  startupPacket, md5, fe, int32, cstr, wantsSsl, mustSsl, sslMode,
  __setTransport,
  PgPool, getGlobalPool, closeGlobalPool, lockKeyOf,
  // Validation helpers
  runPgbench, validatePostgresConfig, getReplicaLag, replicaLag
};
