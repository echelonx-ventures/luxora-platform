#!/usr/bin/env node
/**
 * ============================== REPLICA LAG MONITORING ==============================
 * Monitors PostgreSQL replica lag using pg_last_wal_receive_lsn vs pg_last_wal_replay_lsn
 * Exposes metrics for Prometheus and alerts when lag exceeds threshold.
 */

const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const PRIMARY_DSN = process.env.PRIMARY_DATABASE_URL || process.env.DATABASE_URL;
const REPLICA_DSN = process.env.REPLICA_DATABASE_URL;
const LAG_THRESHOLD_BYTES = parseInt(process.env.REPLICA_LAG_THRESHOLD_BYTES || "10485760", 10); // 10MB default
const LAG_THRESHOLD_SECONDS = parseInt(process.env.REPLICA_LAG_THRESHOLD_SECONDS || "1", 10); // 1 second default
const CHECK_INTERVAL = parseInt(process.env.REPLICA_CHECK_INTERVAL || "10000", 10); // 10 seconds
const METRICS_PORT = parseInt(process.env.METRICS_PORT || "9187", 10);

// Prometheus metrics
const metrics = {
  replicaLagBytes: new Map(), // replica -> lag in bytes
  replicaLagSeconds: new Map(), // replica -> lag in seconds
  replicaLastReceive: new Map(), // replica -> last receive LSN
  replicaLastReplay: new Map(), // replica -> last replay LSN
  replicaState: new Map(), // replica -> state (streaming, catchup, etc.)
  primaryWalLsn: null,
  checksTotal: 0,
  checksFailed: 0,
  alertsFired: 0,
};

function lsnToBytes(lsn) {
  if (!lsn) return 0;
  const [high, low] = lsn.split("/").map(x => parseInt(x, 16));
  return (high << 32) + low;
}

function bytesToHuman(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024;
    i++;
  }
  return `${bytes.toFixed(2)} ${units[i]}`;
}

async function checkPrimaryLag(pool) {
  const client = await pool.connect();
  try {
    // Get primary's current WAL LSN
    const primaryResult = await client.query(`SELECT pg_current_wal_lsn() as lsn`);
    metrics.primaryWalLsn = primaryResult.rows[0].lsn;
    const primaryLsnBytes = lsnToBytes(metrics.primaryWalLsn);

    // Get replication status
    const replicationResult = await client.query(`
      SELECT
        pid,
        usename,
        application_name,
        client_addr,
        state,
        sent_lsn,
        write_lsn,
        flush_lsn,
        replay_lsn,
        sync_priority,
        sync_state,
        reply_time
      FROM pg_stat_replication
    `);

    for (const row of replicationResult.rows) {
      const replicaName = row.application_name || row.client_addr || `replica-${row.pid}`;

      const sentBytes = lsnToBytes(row.sent_lsn);
      const replayBytes = lsnToBytes(row.replay_lsn);
      const lagBytes = primaryLsnBytes - replayBytes;
      const lagSeconds = row.reply_time ? (Date.now() - new Date(row.reply_time).getTime()) / 1000 : null;

      metrics.replicaLagBytes.set(replicaName, lagBytes);
      metrics.replicaLagSeconds.set(replicaName, lagSeconds);
      metrics.replicaLastReceive.set(replicaName, row.sent_lsn);
      metrics.replicaLastReplay.set(replicaName, row.replay_lsn);
      metrics.replicaState.set(replicaName, row.state);

      // Check thresholds
      const alerts = [];
      if (lagBytes > LAG_THRESHOLD_BYTES) {
        alerts.push(`Byte lag ${bytesToHuman(lagBytes)} exceeds threshold ${bytesToHuman(LAG_THRESHOLD_BYTES)}`);
      }
      if (lagSeconds && lagSeconds > LAG_THRESHOLD_SECONDS) {
        alerts.push(`Time lag ${lagSeconds.toFixed(2)}s exceeds threshold ${LAG_THRESHOLD_SECONDS}s`);
      }

      if (alerts.length > 0) {
        metrics.alertsFired++;
        logger.warn("Replica lag threshold exceeded", {
          replica: replicaName,
          lagBytes,
          lagSeconds,
          alerts,
          threshold: { bytes: LAG_THRESHOLD_BYTES, seconds: LAG_THRESHOLD_SECONDS }
        });
      }

      logger.debug("Replica status", {
        replica: replicaName,
        state: row.state,
        lagBytes: bytesToHuman(lagBytes),
        lagSeconds: lagSeconds?.toFixed(2),
        sentLsn: row.sent_lsn,
        replayLsn: row.replay_lsn,
      });
    }

    metrics.checksTotal++;
    return replicationResult.rows.length;
  } catch (e) {
    metrics.checksFailed++;
    metrics.checksTotal++;
    logger.error("Primary lag check failed", { error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

async function checkReplicaLag(pool) {
  const client = await pool.connect();
  try {
    // On replica, check receive vs replay LSN
    const result = await client.query(`
      SELECT
        pg_last_wal_receive_lsn() as receive_lsn,
        pg_last_wal_replay_lsn() as replay_lsn,
        pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() as caught_up,
        CASE
          WHEN pg_last_wal_receive_lsn() IS NULL THEN 'no_wal_received'
          WHEN pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() THEN 'caught_up'
          ELSE 'replaying'
        END as status,
        now() - pg_last_xact_replay_timestamp() as replay_lag_interval
    `);

    const row = result.rows[0];
    const receiveBytes = lsnToBytes(row.receive_lsn);
    const replayBytes = lsnToBytes(row.replay_lsn);
    const lagBytes = receiveBytes - replayBytes;
    const lagSeconds = row.replay_lag_interval ?
      parseFloat(row.replay_lag_interval.replace(/[^\d.]/g, '')) : null;

    metrics.replicaLagBytes.set("local", lagBytes);
    metrics.replicaLagSeconds.set("local", lagSeconds);
    metrics.replicaLastReceive.set("local", row.receive_lsn);
    metrics.replicaLastReplay.set("local", row.replay_lsn);
    metrics.replicaState.set("local", row.status);

    const alerts = [];
    if (lagBytes > LAG_THRESHOLD_BYTES) {
      alerts.push(`Byte lag ${bytesToHuman(lagBytes)} exceeds threshold ${bytesToHuman(LAG_THRESHOLD_BYTES)}`);
    }
    if (lagSeconds && lagSeconds > LAG_THRESHOLD_SECONDS) {
      alerts.push(`Time lag ${lagSeconds.toFixed(2)}s exceeds threshold ${LAG_THRESHOLD_SECONDS}s`);
    }

    if (alerts.length > 0) {
      metrics.alertsFired++;
      logger.warn("Local replica lag threshold exceeded", {
        lagBytes,
        lagSeconds,
        alerts,
        threshold: { bytes: LAG_THRESHOLD_BYTES, seconds: LAG_THRESHOLD_SECONDS }
      });
    }

    logger.debug("Local replica status", {
      status: row.status,
      caughtUp: row.caught_up,
      lagBytes: bytesToHuman(lagBytes),
      lagSeconds: lagSeconds?.toFixed(2),
      receiveLsn: row.receive_lsn,
      replayLsn: row.replay_lsn,
    });

    metrics.checksTotal++;
    return true;
  } catch (e) {
    metrics.checksFailed++;
    metrics.checksTotal++;
    logger.error("Replica lag check failed", { error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

function generatePrometheusMetrics() {
  let output = "";

  // Primary WAL LSN
  if (metrics.primaryWalLsn) {
    output += `# HELP pg_primary_wal_lsn Current WAL LSN on primary\n`;
    output += `# TYPE pg_primary_wal_lsn gauge\n`;
    output += `pg_primary_wal_lsn ${lsnToBytes(metrics.primaryWalLsn)}\n\n`;
  }

  // Replica lag bytes
  output += `# HELP pg_replica_lag_bytes Replica lag in bytes\n`;
  output += `# TYPE pg_replica_lag_bytes gauge\n`;
  for (const [replica, lag] of metrics.replicaLagBytes) {
    output += `pg_replica_lag_bytes{replica="${replica}"} ${lag}\n`;
  }
  output += "\n";

  // Replica lag seconds
  output += `# HELP pg_replica_lag_seconds Replica lag in seconds\n`;
  output += `# TYPE pg_replica_lag_seconds gauge\n`;
  for (const [replica, lag] of metrics.replicaLagSeconds) {
    if (lag !== null) {
      output += `pg_replica_lag_seconds{replica="${replica}"} ${lag.toFixed(3)}\n`;
    }
  }
  output += "\n";

  // Replica state
  output += `# HELP pg_replica_state Replica state (1=streaming, 2=catchup, 0=other)\n`;
  output += `# TYPE pg_replica_state gauge\n`;
  for (const [replica, state] of metrics.replicaState) {
    const stateVal = state === "streaming" ? 1 : state === "catchup" ? 2 : 0;
    output += `pg_replica_state{replica="${replica}",state="${state}"} ${stateVal}\n`;
  }
  output += "\n";

  // Check counters
  output += `# HELP pg_replica_checks_total Total replica lag checks\n`;
  output += `# TYPE pg_replica_checks_total counter\n`;
  output += `pg_replica_checks_total ${metrics.checksTotal}\n\n`;

  output += `# HELP pg_replica_checks_failed Total failed replica lag checks\n`;
  output += `# TYPE pg_replica_checks_failed counter\n`;
  output += `pg_replica_checks_failed ${metrics.checksFailed}\n\n`;

  output += `# HELP pg_replica_alerts_total Total alerts fired\n`;
  output += `# TYPE pg_replica_alerts_total counter\n`;
  output += `pg_replica_alerts_total ${metrics.alertsFired}\n\n`;

  return output;
}

// HTTP server for metrics endpoint
const http = require("http");
const server = http.createServer((req, res) => {
  if (req.url === "/metrics") {
    res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4" });
    res.end(generatePrometheusMetrics());
  } else if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    const healthy = metrics.checksFailed === 0 &&
      Array.from(metrics.replicaLagBytes.values()).every(v => v <= LAG_THRESHOLD_BYTES);
    res.end(JSON.stringify({
      healthy,
      checks: metrics.checksTotal,
      failed: metrics.checksFailed,
      alerts: metrics.alertsFired,
      replicas: Object.fromEntries(metrics.replicaLagBytes),
      thresholds: { bytes: LAG_THRESHOLD_BYTES, seconds: LAG_THRESHOLD_SECONDS }
    }));
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

async function startMonitoring() {
  const primaryPool = new Pool({ connectionString: PRIMARY_DSN, max: 5 });
  const replicaPool = REPLICA_DSN ? new Pool({ connectionString: REPLICA_DSN, max: 5 }) : null;

  logger.info("Starting replica lag monitor", {
    checkInterval: CHECK_INTERVAL,
    thresholdBytes: LAG_THRESHOLD_BYTES,
    thresholdSeconds: LAG_THRESHOLD_SECONDS,
    hasReplicaDsn: !!REPLICA_DSN
  });

  // Start metrics server
  server.listen(METRICS_PORT, () => {
    logger.info("Metrics server started", { port: METRICS_PORT });
  });

  async function checkCycle() {
    try {
      await checkPrimaryLag(primaryPool);
      if (replicaPool) {
        await checkReplicaLag(replicaPool);
      }
    } catch (e) {
      logger.error("Check cycle error", { error: e.message });
    }
  }

  // Initial check
  await checkCycle();

  // Periodic checks
  const interval = setInterval(checkCycle, CHECK_INTERVAL);
  if (interval.unref) interval.unref();

  // Graceful shutdown
  process.on("SIGTERM", async () => {
    logger.info("Shutting down...");
    clearInterval(interval);
    await primaryPool.end();
    if (replicaPool) await replicaPool.end();
    server.close();
    process.exit(0);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "monitor";

  const primaryPool = new Pool({ connectionString: PRIMARY_DSN, max: 5 });
  const replicaPool = REPLICA_DSN ? new Pool({ connectionString: REPLICA_DSN, max: 5 }) : null;

  try {
    switch (command) {
      case "check-primary":
        await checkPrimaryLag(primaryPool);
        console.log("Replica lag (bytes):", Object.fromEntries(metrics.replicaLagBytes));
        console.log("Replica lag (seconds):", Object.fromEntries(metrics.replicaLagSeconds));
        console.log("Replica states:", Object.fromEntries(metrics.replicaState));
        break;
      case "check-replica":
        if (!replicaPool) throw new Error("REPLICA_DATABASE_URL not set");
        await checkReplicaLag(replicaPool);
        console.log("Local replica lag (bytes):", metrics.replicaLagBytes.get("local"));
        console.log("Local replica lag (seconds):", metrics.replicaLagSeconds.get("local"));
        console.log("Local replica state:", metrics.replicaState.get("local"));
        break;
      case "metrics":
        await checkPrimaryLag(primaryPool);
        if (replicaPool) await checkReplicaLag(replicaPool);
        console.log(generatePrometheusMetrics());
        break;
      case "monitor":
        await startMonitoring();
        break;
      default:
        console.log("Usage: node monitor-replica-lag.js <command>");
        console.log("Commands:");
        console.log("  check-primary  - Check lag on primary");
        console.log("  check-replica  - Check lag on replica");
        console.log("  metrics        - Output Prometheus metrics once");
        console.log("  monitor        - Start continuous monitoring with /metrics endpoint");
        process.exit(1);
    }
  } finally {
    if (command !== "monitor") {
      await primaryPool.end();
      if (replicaPool) await replicaPool.end();
    }
  }
}

if (require.main === module) {
  main().catch(e => {
    logger.error("Script failed", { error: e.message, stack: e.stack });
    process.exit(1);
  });
}

module.exports = { checkPrimaryLag, checkReplicaLag, generatePrometheusMetrics, startMonitoring };