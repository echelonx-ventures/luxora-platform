#!/usr/bin/env node
/**
 * ============================== AUTOMATED FAILOVER ==============================
 * Implements automated failover for PostgreSQL using Patroni/etcd or cloud-managed
 * with health checks. Supports both self-managed (Patroni) and cloud-managed (RDS/Aurora)
 * failover scenarios.
 *
 * Usage:
 *   node scripts/auto-failover.js monitor              # Continuous monitoring
 *   node scripts/auto-failover.js check                # Single health check
 *   node scripts/auto-failover.js failover             # Trigger manual failover
 *   node scripts/auto-failover.js promote-replica      # Promote specific replica
 *   node scripts/auto-failover.js status               # Show cluster status
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const PRIMARY_DSN = process.env.PRIMARY_DATABASE_URL || process.env.DATABASE_URL;
const REPLICA_DSNS = (process.env.REPLICA_DATABASE_URLS || "").split(",").filter(Boolean);
const PATRONI_API = process.env.PATRONI_API || "http://localhost:8008";
const ETCD_ENDPOINTS = process.env.ETCD_ENDPOINTS || "localhost:2379";
const FAILOVER_MODE = process.env.FAILOVER_MODE || "patroni"; // patroni, rds, aurora, manual
const HEALTH_CHECK_INTERVAL = parseInt(process.env.HEALTH_CHECK_INTERVAL || "10000", 10);
const FAILURE_THRESHOLD = parseInt(process.env.FAILURE_THRESHOLD || "3", 10);
const FAILURE_WINDOW = parseInt(process.env.FAILURE_WINDOW || "60000", 10);
const DNS_ZONE = process.env.DNS_ZONE;
const DNS_RECORD = process.env.DNS_RECORD;
const DNS_PROVIDER = process.env.DNS_PROVIDER || "route53"; // route53, cloudflare, gcloud
const PROMOTE_TIMEOUT = parseInt(process.env.PROMOTE_TIMEOUT || "60000", 10);
const CHECK_REPLICATION_LAG = process.env.CHECK_REPLICATION_LAG !== "false";
const MAX_REPLICATION_LAG_BYTES = parseInt(process.env.MAX_REPLICATION_LAG_BYTES || "10485760", 10);
const MAX_REPLICATION_LAG_SECONDS = parseInt(process.env.MAX_REPLICATION_LAG_SECONDS || "1", 10);
const REQUIRE_QUORUM = process.env.REQUIRE_QUORUM !== "false";
const DRY_RUN = process.env.DRY_RUN === "true";

let failureCount = 0;
let lastFailureTime = 0;
let isFailoverInProgress = false;

function lsnToBytes(lsn) {
  if (!lsn) return 0;
  const [high, low] = lsn.split("/").map(x => parseInt(x, 16));
  return (high << 32) + low;
}

async function checkPrimaryHealth(pool) {
  const client = await pool.connect();
  try {
    // Basic connectivity
    await client.query("SELECT 1");

    // Check if in recovery (should not be for primary)
    const recovery = await client.query("SELECT pg_is_in_recovery() as in_recovery");
    if (recovery.rows[0].in_recovery) {
      return { healthy: false, reason: "Primary is in recovery mode" };
    }

    // Check replication slots
    const slots = await client.query(`
      SELECT slot_name, active, confirmed_flush_lsn, restart_lsn
      FROM pg_replication_slots
      WHERE slot_type = 'logical'
    `);

    // Check active replicas
    const replicas = await client.query(`
      SELECT application_name, client_addr, state, sent_lsn, replay_lsn, sync_state
      FROM pg_stat_replication
    `);

    let healthyReplicas = 0;
    for (const replica of replicas.rows) {
      if (replica.state === "streaming") {
        if (CHECK_REPLICATION_LAG) {
          const primaryLsnResult = await client.query("SELECT pg_current_wal_lsn() as lsn");
          const primaryLsn = lsnToBytes(primaryLsnResult.rows[0].lsn);
          const replayLsn = lsnToBytes(replica.replay_lsn);
          const lagBytes = primaryLsn - replayLsn;

          // Note: time lag check would need reply_time which isn't always available
          if (lagBytes <= MAX_REPLICATION_LAG_BYTES) {
            healthyReplicas++;
          }
        } else {
          healthyReplicas++;
        }
      }
    }

    return {
      healthy: true,
      replicas: replicas.rows.length,
      healthyReplicas,
      slots: slots.rows.length,
    };
  } catch (e) {
    return { healthy: false, reason: e.message };
  } finally {
    client.release();
  }
}

async function checkReplicaHealth(pool, dsn) {
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");

    const recovery = await client.query("SELECT pg_is_in_recovery() as in_recovery");
    if (!recovery.rows[0].in_recovery) {
      return { healthy: false, reason: "Replica is not in recovery mode" };
    }

    // Check replication status
    const result = await client.query(`
      SELECT
        pg_last_wal_receive_lsn() as receive_lsn,
        pg_last_wal_replay_lsn() as replay_lsn,
        pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() as caught_up,
        now() - pg_last_xact_replay_timestamp() as replay_lag
    `);

    const row = result.rows[0];
    const receiveBytes = lsnToBytes(row.receive_lsn);
    const replayBytes = lsnToBytes(row.replay_lsn);
    const lagBytes = receiveBytes - replayBytes;

    let healthy = true;
    let reason = "";

    if (CHECK_REPLICATION_LAG && lagBytes > MAX_REPLICATION_LAG_BYTES) {
      healthy = false;
      reason = `Replication lag ${lagBytes} bytes exceeds threshold`;
    }

    return { healthy, lagBytes, caughtUp: row.caught_up, replayLag: row.replay_lag };
  } catch (e) {
    return { healthy: false, reason: e.message };
  } finally {
    client.release();
  }
}

async function getPatroniClusterStatus() {
  try {
    const response = await fetch(`${PATRONI_API}/cluster`);
    if (!response.ok) throw new Error(`Patroni API returned ${response.status}`);
    return await response.json();
  } catch (e) {
    logger.error("Failed to get Patroni cluster status", { error: e.message });
    return null;
  }
}

async function triggerPatroniFailover(candidate = null) {
  try {
    const body = candidate ? { candidate } : {};
    const response = await fetch(`${PATRONI_API}/failover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Patroni failover returned ${response.status}`);
    const result = await response.json();
    logger.info("Patroni failover triggered", { result });
    return result;
  } catch (e) {
    logger.error("Patroni failover failed", { error: e.message });
    throw e;
  }
}

async function triggerRDSCFailover(dbInstanceIdentifier) {
  try {
    execSync(`aws rds failover-db-instance --db-instance-identifier ${dbInstanceIdentifier}`, { stdio: "inherit" });
    logger.info("RDS failover triggered", { dbInstanceIdentifier });
    return { ok: true };
  } catch (e) {
    logger.error("RDS failover failed", { error: e.message });
    throw e;
  }
}

async function triggerAuroraFailover(dbClusterIdentifier) {
  try {
    execSync(`aws rds failover-db-cluster --db-cluster-identifier ${dbClusterIdentifier}`, { stdio: "inherit" });
    logger.info("Aurora failover triggered", { dbClusterIdentifier });
    return { ok: true };
  } catch (e) {
    logger.error("Aurora failover failed", { error: e.message });
    throw e;
  }
}

async function updateDNS(newPrimaryIP) {
  if (!DNS_ZONE || !DNS_RECORD) {
    logger.warn("DNS update skipped - DNS_ZONE or DNS_RECORD not configured");
    return { skipped: true };
  }

  try {
    if (DNS_PROVIDER === "route53") {
      const changeBatch = {
        Changes: [{
          Action: "UPSERT",
          ResourceRecordSet: {
            Name: DNS_RECORD,
            Type: "A",
            TTL: 60,
            ResourceRecords: [{ Value: newPrimaryIP }],
          },
        }],
      };
      const changeFile = `/tmp/dns-change-${Date.now()}.json`;
      fs.writeFileSync(changeFile, JSON.stringify(changeBatch));
      execSync(`aws route53 change-resource-record-sets --hosted-zone-id ${DNS_ZONE} --change-batch file://${changeFile}`, { stdio: "inherit" });
      fs.unlinkSync(changeFile);
    } else if (DNS_PROVIDER === "cloudflare") {
      // Cloudflare API would go here
      throw new Error("Cloudflare DNS not implemented");
    } else if (DNS_PROVIDER === "gcloud") {
      execSync(`gcloud dns record-sets update ${DNS_RECORD} --zone=${DNS_ZONE} --type=A --rrdatas=${newPrimaryIP} --ttl=60`, { stdio: "inherit" });
    }
    logger.info("DNS updated", { record: DNS_RECORD, ip: newPrimaryIP });
    return { ok: true };
  } catch (e) {
    logger.error("DNS update failed", { error: e.message });
    throw e;
  }
}

async function performFailover() {
  if (isFailoverInProgress) {
    logger.warn("Failover already in progress");
    return { ok: false, reason: "Failover already in progress" };
  }

  isFailoverInProgress = true;
  logger.info("Starting automated failover");

  try {
    let result;

    switch (FAILOVER_MODE) {
      case "patroni":
        result = await triggerPatroniFailover();
        break;
      case "rds":
        const dbInstanceIdentifier = process.env.RDS_DB_INSTANCE;
        if (!dbInstanceIdentifier) throw new Error("RDS_DB_INSTANCE not set");
        result = await triggerRDSCFailover(dbInstanceIdentifier);
        break;
      case "aurora":
        const dbClusterIdentifier = process.env.AURORA_DB_CLUSTER;
        if (!dbClusterIdentifier) throw new Error("AURORA_DB_CLUSTER not set");
        result = await triggerAuroraFailover(dbClusterIdentifier);
        break;
      case "manual":
        logger.info("Manual failover mode - operator intervention required");
        return { ok: false, reason: "Manual mode - no automated failover" };
      default:
        throw new Error(`Unknown failover mode: ${FAILOVER_MODE}`);
    }

    // Wait for new primary to be ready and update DNS
    if (DNS_ZONE && DNS_RECORD) {
      // In a real implementation, you'd wait for the new primary to be promoted
      // and then get its IP address
      logger.info("Failover triggered - DNS update would follow after promotion");
    }

    logger.info("Failover completed", { result });
    return { ok: true, result };
  } catch (e) {
    logger.error("Failover failed", { error: e.message });
    return { ok: false, error: e.message };
  } finally {
    isFailoverInProgress = false;
  }
}

async function runHealthCheck() {
  const primaryPool = new Pool({ connectionString: PRIMARY_DSN, max: 3, connectionTimeoutMillis: 5000 });
  const replicaPools = REPLICA_DSNS.map(dsn => new Pool({ connectionString: dsn, max: 3, connectionTimeoutMillis: 5000 }));

  try {
    // Check primary
    const primaryHealth = await checkPrimaryHealth(primaryPool);

    // Check replicas
    const replicaHealth = [];
    for (const pool of replicaPools) {
      replicaHealth.push(await checkReplicaHealth(pool, ""));
    }

    const healthyReplicas = replicaHealth.filter(r => r.healthy).length;
    const totalReplicas = replicaPools.length;

    const clusterHealthy = primaryHealth.healthy && (totalReplicas === 0 || healthyReplicas > 0);

    // Track failures for threshold-based failover
    if (!clusterHealthy) {
      const now = Date.now();
      if (now - lastFailureTime > FAILURE_WINDOW) {
        failureCount = 1;
      } else {
        failureCount++;
      }
      lastFailureTime = now;

      logger.warn("Health check failed", {
        primaryHealthy: primaryHealth.healthy,
        healthyReplicas,
        totalReplicas,
        failureCount,
        threshold: FAILURE_THRESHOLD,
      });

      // Trigger failover if threshold exceeded
      if (failureCount >= FAILURE_THRESHOLD && !isFailoverInProgress && !DRY_RUN) {
        logger.error("Failure threshold exceeded - triggering failover", { failureCount });
        await performFailover();
        failureCount = 0; // Reset after failover attempt
      }
    } else {
      // Reset failure count on success
      if (failureCount > 0) {
        logger.info("Health restored", { previousFailures: failureCount });
      }
      failureCount = 0;
    }

    return {
      healthy: clusterHealthy,
      primary: primaryHealth,
      replicas: replicaHealth,
      failureCount,
      failoverInProgress: isFailoverInProgress,
    };
  } finally {
    await primaryPool.end();
    for (const pool of replicaPools) await pool.end();
  }
}

async function showStatus() {
  const health = await runHealthCheck();
  console.log(JSON.stringify(health, null, 2));

  // Also show Patroni status if available
  if (FAILOVER_MODE === "patroni") {
    const patroniStatus = await getPatroniClusterStatus();
    if (patroniStatus) {
      console.log("\nPatroni Cluster Status:");
      console.log(JSON.stringify(patroniStatus, null, 2));
    }
  }
}

async function startMonitoring() {
  logger.info("Starting automated failover monitor", {
    mode: FAILOVER_MODE,
    checkInterval: HEALTH_CHECK_INTERVAL,
    failureThreshold: FAILURE_THRESHOLD,
    failureWindow: FAILURE_WINDOW,
    dryRun: DRY_RUN,
  });

  // Initial check
  await runHealthCheck();

  // Periodic checks
  const interval = setInterval(runHealthCheck, HEALTH_CHECK_INTERVAL);
  if (interval.unref) interval.unref();

  // Graceful shutdown
  process.on("SIGTERM", async () => {
    logger.info("Shutting down failover monitor...");
    clearInterval(interval);
    process.exit(0);
  });

  process.on("SIGINT", async () => {
    logger.info("Shutting down failover monitor...");
    clearInterval(interval);
    process.exit(0);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "monitor";

  switch (command) {
    case "check":
      const health = await runHealthCheck();
      console.log(JSON.stringify(health, null, 2));
      process.exit(health.healthy ? 0 : 1);
    case "failover":
      if (DRY_RUN) {
        console.log("DRY RUN: Would trigger failover");
        process.exit(0);
      }
      const result = await performFailover();
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.ok ? 0 : 1);
    case "promote-replica":
      if (!args[1]) {
        console.error("Usage: node auto-failover.js promote-replica <candidate>");
        process.exit(1);
      }
      if (FAILOVER_MODE === "patroni") {
        const result2 = await triggerPatroniFailover(args[1]);
        console.log(JSON.stringify(result2, null, 2));
      } else {
        console.error("Promote replica only supported in Patroni mode");
        process.exit(1);
      }
      break;
    case "status":
      await showStatus();
      break;
    case "monitor":
      await startMonitoring();
      break;
    default:
      console.log("Usage: node scripts/auto-failover.js <command>");
      console.log("Commands:");
      console.log("  check           - Single health check");
      console.log("  failover        - Trigger manual failover");
      console.log("  promote-replica - Promote specific replica (Patroni)");
      console.log("  status          - Show cluster status");
      console.log("  monitor         - Start continuous monitoring");
      process.exit(1);
  }
}

if (require.main === module) {
  main().catch(e => {
    logger.error("Auto-failover script failed", { error: e.message, stack: e.stack });
    process.exit(1);
  });
}

module.exports = { checkPrimaryHealth, checkReplicaHealth, performFailover, runHealthCheck, triggerPatroniFailover };