#!/usr/bin/env node
/**
 * ============================== LOGICAL REPLICATION SETUP ==============================
 * Sets up native PostgreSQL logical replication for read replicas.
 * Run on primary database to create publication and replication slots.
 * Run on replica to create subscription.
 */

const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const PRIMARY_DSN = process.env.PRIMARY_DATABASE_URL || process.env.DATABASE_URL;
const REPLICA_DSN = process.env.REPLICA_DATABASE_URL;
const PUBLICATION_NAME = process.env.PG_PUBLICATION || "luxora_pub";
const REPLICATION_SLOT = process.env.PG_REPLICATION_SLOT || "luxora_slot";
const REPLICA_HOST = process.env.REPLICA_HOST || "replica";
const REPLICA_PORT = process.env.REPLICA_PORT || 5432;
const REPLICA_DB = process.env.REPLICA_DB || "luxora";
const REPLICA_USER = process.env.REPLICA_USER || "replicator";
const REPLICA_PASS = process.env.REPLICA_PASS;

async function setupPrimary(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Create publication for all tables (or specific ones)
    // Using FOR ALL TABLES captures all current and future tables
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = $1) THEN
          CREATE PUBLICATION ${PUBLICATION_NAME} FOR ALL TABLES;
        END IF;
      END $$;
    `);
    logger.info("Publication created", { publication: PUBLICATION_NAME });

    // Create replication slot (physical slot for backup, logical for replication)
    const slotResult = await client.query(
      `SELECT pg_create_logical_replication_slot($1, 'pgoutput')`,
      [REPLICATION_SLOT]
    );
    logger.info("Replication slot created", { slot: REPLICATION_SLOT, result: slotResult.rows });

    // Grant replication role to replicator user
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) THEN
          CREATE ROLE $1 WITH REPLICATION LOGIN PASSWORD $2;
        ELSE
          ALTER ROLE $1 WITH REPLICATION LOGIN PASSWORD $2;
        END IF;
      END $$;
    `, [REPLICA_USER, REPLICA_PASS]);
    logger.info("Replicator role created/updated", { user: REPLICA_USER });

    // Grant necessary permissions
    await client.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${REPLICA_USER};`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${REPLICA_USER};`);
    // For future tables
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${REPLICA_USER};`);

    await client.query("COMMIT");
    logger.info("Primary setup complete");
    return true;
  } catch (e) {
    await client.query("ROLLBACK");
    logger.error("Primary setup failed", { error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

async function setupReplica(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Create subscription on replica
    const connStr = `host=${REPLICA_HOST} port=${REPLICA_PORT} dbname=${REPLICA_DB} user=${REPLICA_USER} password=${REPLICA_PASS}`;

    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_subscription WHERE subname = 'luxora_sub') THEN
          CREATE SUBSCRIPTION luxora_sub
          CONNECTION '${connStr}'
          PUBLICATION ${PUBLICATION_NAME}
          WITH (copy_data = true, create_slot = false, slot_name = '${REPLICATION_SLOT}', synchronous_commit = 'off');
        END IF;
      END $$;
    `);
    logger.info("Subscription created on replica");

    await client.query("COMMIT");
    logger.info("Replica setup complete");
    return true;
  } catch (e) {
    await client.query("ROLLBACK");
    logger.error("Replica setup failed", { error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

async function verifyReplication(pool, isPrimary = true) {
  const client = await pool.connect();
  try {
    if (isPrimary) {
      // Check publication
      const pub = await client.query(
        `SELECT pubname, pubowner, puballtables FROM pg_publication WHERE pubname = $1`,
        [PUBLICATION_NAME]
      );
      logger.info("Publication status", { publication: pub.rows[0] });

      // Check replication slots
      const slots = await client.query(
        `SELECT slot_name, plugin, slot_type, active, confirmed_flush_lsn FROM pg_replication_slots WHERE slot_name = $1`,
        [REPLICATION_SLOT]
      );
      logger.info("Replication slot status", { slot: slots.rows[0] });

      // Check replication connections
      const replicas = await client.query(`
        SELECT pid, usename, application_name, client_addr, state, sent_lsn, write_lsn, flush_lsn, replay_lsn, sync_priority, sync_state
        FROM pg_stat_replication
      `);
      logger.info("Active replicas", { count: replicas.rows.length, replicas: replicas.rows });
    } else {
      // Check subscription on replica
      const sub = await client.query(`
        SELECT subname, subowner, subenabled, subconninfo, subslotname, subsynccommit
        FROM pg_subscription WHERE subname = 'luxora_sub'
      `);
      logger.info("Subscription status", { subscription: sub.rows[0] });

      // Check subscription stats
      const stats = await client.query(`
        SELECT * FROM pg_stat_subscription WHERE subname = 'luxora_sub'
      `);
      logger.info("Subscription stats", { stats: stats.rows[0] });
    }
  } finally {
    client.release();
  }
}

async function removeReplication(pool, isPrimary = true) {
  const client = await pool.connect();
  try {
    if (isPrimary) {
      await client.query(`DROP SUBSCRIPTION IF EXISTS luxora_sub;`);
      await client.query(`SELECT pg_drop_replication_slot('${REPLICATION_SLOT}');`);
      await client.query(`DROP PUBLICATION IF EXISTS ${PUBLICATION_NAME};`);
      logger.info("Replication removed from primary");
    } else {
      await client.query(`DROP SUBSCRIPTION IF EXISTS luxora_sub;`);
      logger.info("Subscription removed from replica");
    }
  } finally {
    client.release();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "setup-primary";

  const primaryPool = new Pool({ connectionString: PRIMARY_DSN, max: 5 });
  const replicaPool = REPLICA_DSN ? new Pool({ connectionString: REPLICA_DSN, max: 5 }) : null;

  try {
    switch (command) {
      case "setup-primary":
        await setupPrimary(primaryPool);
        await verifyReplication(primaryPool, true);
        break;
      case "setup-replica":
        if (!replicaPool) throw new Error("REPLICA_DATABASE_URL not set");
        await setupReplica(replicaPool);
        await verifyReplication(replicaPool, false);
        break;
      case "verify-primary":
        await verifyReplication(primaryPool, true);
        break;
      case "verify-replica":
        if (!replicaPool) throw new Error("REPLICA_DATABASE_URL not set");
        await verifyReplication(replicaPool, false);
        break;
      case "remove-primary":
        await removeReplication(primaryPool, true);
        break;
      case "remove-replica":
        if (!replicaPool) throw new Error("REPLICA_DATABASE_URL not set");
        await removeReplication(replicaPool, false);
        break;
      case "setup-all":
        await setupPrimary(primaryPool);
        if (replicaPool) {
          await setupReplica(replicaPool);
        }
        await verifyReplication(primaryPool, true);
        if (replicaPool) {
          await verifyReplication(replicaPool, false);
        }
        break;
      default:
        console.log("Usage: node setup-logical-replication.js <command>");
        console.log("Commands:");
        console.log("  setup-primary   - Create publication and replication slot on primary");
        console.log("  setup-replica   - Create subscription on replica");
        console.log("  setup-all       - Setup both primary and replica");
        console.log("  verify-primary  - Check publication and slot status");
        console.log("  verify-replica  - Check subscription status");
        console.log("  remove-primary  - Remove publication and slot");
        console.log("  remove-replica  - Remove subscription");
        process.exit(1);
    }
  } finally {
    await primaryPool.end();
    if (replicaPool) await replicaPool.end();
  }
}

if (require.main === module) {
  main().catch(e => {
    logger.error("Script failed", { error: e.message, stack: e.stack });
    process.exit(1);
  });
}

module.exports = { setupPrimary, setupReplica, verifyReplication, removeReplication };