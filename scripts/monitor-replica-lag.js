#!/usr/bin/env node
/* LUXORA Platform — how far the read replicas are behind (lib/pg.js replicaLag), once or as a
   Prometheus endpoint. The primary knows every replica, physical or logical; a physical standby is
   asked about itself. Settings: PRIMARY_DATABASE_URL (or DATABASE_URL), REPLICA_DATABASE_URL,
   REPLICA_LAG_THRESHOLD_BYTES (10485760), REPLICA_LAG_THRESHOLD_SECONDS (1),
   REPLICA_CHECK_INTERVAL (10000 ms), METRICS_PORT (9187). */
"use strict";
const http = require("http");
const { PgPool, replicaLag } = require("../lib/pg.js");
const logger = require("../lib/logger.js");

const E = process.env, num = (v, d) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
const LIMITS = { maxBytes: num(E.REPLICA_LAG_THRESHOLD_BYTES, 10485760), maxSeconds: num(E.REPLICA_LAG_THRESHOLD_SECONDS, 1) };

const totals = { checks: 0, failed: 0, alerts: 0 };
let last = { ok: null, replicas: [], primaryLsn: null };

/* "16/B374D848" as a byte position: 64 bits, more than a shift in JavaScript holds */
function lsnToBytes(lsn) { const [hi, lo] = String(lsn).split("/"); return Number((BigInt("0x" + hi) << 32n) + BigInt("0x" + lo)); }

async function check({ primary, replica }) {
  const seen = { ok: false, replicas: [], primaryLsn: null };
  totals.checks++;
  try {
    if (primary) {
      seen.primaryLsn = (await primary.query("SELECT CASE WHEN pg_is_in_recovery() THEN NULL ELSE pg_current_wal_lsn() END AS lsn")).rows[0].lsn;
      seen.replicas.push(...(await replicaLag(primary, LIMITS)).replicas);
    }
    if (replica) {
      const r = await replicaLag(replica, LIMITS);
      /* a logical subscriber is a primary of its own: only its publisher can say how far it is behind */
      if (r.role === "standby") seen.replicas.push(...r.replicas);
      else if (!primary) throw new Error("this server is not a physical standby; a logical replica's lag is read from its primary (check-primary)");
    }
    seen.ok = true;
  } catch (e) { totals.failed++; seen.error = e.message; logger.error("replica lag check failed", { error: e.message }); }
  for (const r of seen.replicas) if (!r.healthy) { totals.alerts++; logger.warn("replica behind or not streaming", { ...r, limits: LIMITS }); }
  last = seen;
  return seen;
}

function generatePrometheusMetrics() {
  const label = s => String(s).replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n");
  const out = [], metric = (name, type, help, rows) => { out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...rows.filter(r => r[1] != null).map(([l, v]) => name + (l ? `{${l}}` : "") + " " + v), ""); };
  const of = f => last.replicas.map(r => [`replica="${label(r.name)}"`, f(r)]);
  metric("pg_primary_wal_lsn", "gauge", "Current WAL position on the primary, in bytes", [["", last.primaryLsn && lsnToBytes(last.primaryLsn)]]);
  metric("pg_replica_lag_bytes", "gauge", "WAL the replica has not replayed", of(r => r.lagBytes));
  metric("pg_replica_lag_seconds", "gauge", "Replay lag in seconds", of(r => r.lagSeconds));
  metric("pg_replica_state", "gauge", "1 streaming, 2 catching up, 0 anything else", of(r => (r.state === "streaming" ? 1 : r.state === "catchup" ? 2 : 0)));
  metric("pg_replica_count", "gauge", "Replicas seen at the last check", [["", last.replicas.length]]);
  metric("pg_replica_up", "gauge", "1 when the last check could ask the database", [["", last.ok ? 1 : 0]]);
  metric("pg_replica_checks_total", "counter", "Checks made", [["", totals.checks]]);
  metric("pg_replica_checks_failed", "counter", "Checks that could not ask the database", [["", totals.failed]]);
  metric("pg_replica_alerts_total", "counter", "Times a replica was over a limit", [["", totals.alerts]]);
  return out.join("\n");
}

/* healthy only on evidence: the last check worked, and it saw at least one replica, all within limits */
function health() { return { healthy: last.ok === true && last.replicas.length > 0 && last.replicas.every(r => r.healthy), checks: totals.checks, failed: totals.failed, alerts: totals.alerts, replicas: last.replicas, limits: LIMITS, error: last.error }; }

async function monitor(pools) {
  await check(pools);
  const server = http.createServer((req, res) => {
    if (req.url === "/metrics") { res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4" }); return res.end(generatePrometheusMetrics()); }
    if (req.url === "/health") { const h = health(); res.writeHead(h.healthy ? 200 : 503, { "Content-Type": "application/json" }); return res.end(JSON.stringify(h)); }
    res.writeHead(404); res.end("Not found");
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(num(E.METRICS_PORT, 9187), resolve); });
  logger.info("replica lag monitor listening", { port: server.address().port, limits: LIMITS });
  let timer;
  const next = () => { timer = setTimeout(() => check(pools).then(next), num(E.REPLICA_CHECK_INTERVAL, 10000)); };
  next();
  await new Promise(resolve => { for (const s of ["SIGTERM", "SIGINT"]) process.once(s, resolve); });
  clearTimeout(timer); server.close(); server.closeAllConnections();
}

const USAGE = `Usage: node scripts/monitor-replica-lag.js <command>
  check-primary   lag of every replica, asked of the primary
  check-replica   lag of a physical standby, asked of itself
  metrics         one check, as Prometheus text
  monitor         keep checking; serves /metrics and /health
The checks exit 1 when a replica is over a limit, or none is connected.`;

async function main(command) {
  const mk = url => (url ? new PgPool({ connectionString: url, min: 0, max: 2, queryTimeoutMs: 10000 }) : null);
  const primaryUrl = E.PRIMARY_DATABASE_URL || E.DATABASE_URL, replicaUrl = E.REPLICA_DATABASE_URL;
  if (!["check-primary", "check-replica", "metrics", "monitor"].includes(command)) { console.log(USAGE); return 2; }
  if (command !== "check-replica" && !primaryUrl) throw new Error("PRIMARY_DATABASE_URL is not set");
  if (command === "check-replica" && !replicaUrl) throw new Error("REPLICA_DATABASE_URL is not set");
  const pools = { primary: command === "check-replica" ? null : mk(primaryUrl), replica: command === "check-primary" ? null : mk(replicaUrl) };
  try {
    if (command === "monitor") { await monitor(pools); return 0; }
    await check(pools);
    console.log(command === "metrics" ? generatePrometheusMetrics() : JSON.stringify(health(), null, 2));
    return health().healthy ? 0 : 1;
  } finally { await Promise.all(Object.values(pools).filter(Boolean).map(p => p.end())); }
}

if (require.main === module) main(process.argv[2] || "monitor").then(c => { process.exitCode = c; }, e => { logger.error("replica lag monitor failed", { error: e.message }); process.exitCode = 1; });

module.exports = { check, health, generatePrometheusMetrics, lsnToBytes };
