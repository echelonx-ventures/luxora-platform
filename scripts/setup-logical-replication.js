#!/usr/bin/env node
/* LUXORA Platform — native logical replication from the primary to a read replica.

   The primary publishes every table; the replica subscribes through a slot of its own. Each command
   is safe to run again. Settings come from the environment:
     PRIMARY_DATABASE_URL (or DATABASE_URL), REPLICA_DATABASE_URL
     REPLICA_USER (replicator), REPLICA_PASS   the role the replica signs in to the primary as
     PRIMARY_HOST, PRIMARY_PORT                the primary as the replica reaches it (default: the
                                               host and port of the primary's URL)
     PG_PUBLICATION (luxora_pub), PG_REPLICATION_SLOT (luxora_slot), PG_SUBSCRIPTION (luxora_sub)

   Logical replication carries rows, not table definitions: load the schema on the replica first
   (pg_dump --schema-only … | psql …), and again after a change to it. */
"use strict";
const { PgPool, parseConn } = require("../lib/pg.js");
const logger = require("../lib/logger.js");

const E = process.env;
const settings = () => ({
  publication: E.PG_PUBLICATION || "luxora_pub", slot: E.PG_REPLICATION_SLOT || "luxora_slot", subscription: E.PG_SUBSCRIPTION || "luxora_sub",
  user: E.REPLICA_USER || "replicator", password: E.REPLICA_PASS
});
const ident = s => '"' + String(s).replace(/"/g, '""') + '"';
const literal = s => "'" + String(s).replace(/'/g, "''") + "'";
/* a value inside a libpq connection string */
const conninfo = s => "'" + String(s).replace(/[\\']/g, "\\$&") + "'";
const first = async (pool, sql, params) => (await pool.query(sql, params)).rows[0];

/* An UPDATE or DELETE on a published table fails on the primary unless the table says how its rows
   are told apart. One without a primary key is given its unique, never-null index (the rowid the
   migration adds), or failing that the whole row. The replica needs the same: without it, the
   first such UPDATE stops everything it was receiving. */
async function identifyRows(pool) {
  const { rows } = await pool.query(`
    SELECT c.oid::regclass::text AS tbl, (
      SELECT i.relname FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
      WHERE x.indrelid = c.oid AND x.indisunique AND x.indisvalid AND x.indimmediate AND x.indpred IS NULL AND x.indexprs IS NULL
        AND NOT EXISTS (SELECT 1 FROM unnest(x.indkey::int2[]) k JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k WHERE NOT a.attnotnull)
      ORDER BY x.indnatts, i.relname LIMIT 1) AS idx
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND c.relpersistence = 'p' AND c.relreplident = 'd' AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
      AND NOT EXISTS (SELECT 1 FROM pg_index p WHERE p.indrelid = c.oid AND p.indisprimary)`);
  for (const r of rows) await pool.query(`ALTER TABLE ${r.tbl} REPLICA IDENTITY ${r.idx ? "USING INDEX " + ident(r.idx) : "FULL"}`);
  return rows.length;
}

async function setupPrimary(pool) {
  const s = settings();
  if (!s.password) throw new Error("REPLICA_PASS is required: the password the replica signs in with");
  const level = (await first(pool, "SHOW wal_level")).wal_level;
  if (level !== "logical") throw new Error(`wal_level is ${level}; logical replication needs logical (node scripts/setup-pitr.js configure, then restart Postgres)`);

  /* sent as text, not as parameters: Postgres takes none in these commands. log_statement would
     write the password to the server's log, so it is off for this one session */
  const role = await first(pool, "SELECT 1 AS x FROM pg_roles WHERE rolname = $1", [s.user]);
  await pool.transaction(async c => {
    await c.query("SET LOCAL log_statement = 'none'");
    await c.query(`${role ? "ALTER" : "CREATE"} ROLE ${ident(s.user)} WITH REPLICATION LOGIN PASSWORD ${literal(s.password)}`);
    /* the replica's first copy of each table reads it as this role */
    await c.query(`GRANT USAGE ON SCHEMA public TO ${ident(s.user)}`);
    await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ident(s.user)}`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${ident(s.user)}`);
  });
  const identified = await identifyRows(pool);
  /* the publication comes before the slot: a slot reads the catalogue as it was when it was made */
  if (!await first(pool, "SELECT 1 AS x FROM pg_publication WHERE pubname = $1", [s.publication])) await pool.query(`CREATE PUBLICATION ${ident(s.publication)} FOR ALL TABLES`);
  if (!await first(pool, "SELECT 1 AS x FROM pg_replication_slots WHERE slot_name = $1", [s.slot])) await pool.query("SELECT pg_create_logical_replication_slot($1, 'pgoutput')", [s.slot]);
  logger.info("primary ready: an unused slot keeps WAL on disk, so set up the replica now or remove-primary", { publication: s.publication, slot: s.slot, role: s.user, tablesGivenAnIdentity: identified });
}

async function setupReplica(pool, primaryUrl) {
  const s = settings(), p = parseConn(primaryUrl || "");
  if (!primaryUrl || !p) throw new Error("PRIMARY_DATABASE_URL is required: the replica subscribes to it");
  if (!s.password) throw new Error("REPLICA_PASS is required: the password the replica signs in with");
  if (await first(pool, "SELECT 1 AS x FROM pg_subscription WHERE subname = $1", [s.subscription])) return logger.info("the replica is subscribed already", { subscription: s.subscription });
  const { n } = await first(pool, "SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'");
  if (!n) throw new Error("the replica has no tables: load the schema first (pg_dump --schema-only of the primary, into the replica)");
  await identifyRows(pool);
  const mode = /[?&]sslmode=([^&]+)/i.exec(primaryUrl);
  const parts = { host: E.PRIMARY_HOST || p.host, port: E.PRIMARY_PORT || p.port, dbname: p.database, user: s.user, password: s.password };
  if (mode) parts.sslmode = decodeURIComponent(mode[1]);
  const dsn = Object.entries(parts).map(([k, v]) => k + "=" + conninfo(v)).join(" ");
  await pool.query(`CREATE SUBSCRIPTION ${ident(s.subscription)} CONNECTION ${literal(dsn)} PUBLICATION ${ident(s.publication)} WITH (copy_data = true, create_slot = false, slot_name = ${literal(s.slot)})`);
  logger.info("replica subscribed; existing rows are being copied", { subscription: s.subscription });
}

async function verifyPrimary(pool) {
  const s = settings();
  const out = {
    publication: await first(pool, "SELECT pubname, puballtables FROM pg_publication WHERE pubname = $1", [s.publication]) || null,
    slot: await first(pool, "SELECT slot_name, active, wal_status, pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) AS behind_bytes FROM pg_replication_slots WHERE slot_name = $1", [s.slot]) || null
  };
  out.ok = !!(out.publication && out.slot && out.slot.active);
  return out;
}
async function verifyReplica(pool) {
  const s = settings();
  /* never subconninfo: it holds the password */
  const sub = await first(pool, "SELECT oid, subname, subenabled FROM pg_subscription WHERE subname = $1", [s.subscription]);
  if (!sub) return { subscription: null, ok: false };
  const t = await first(pool, "SELECT count(*) AS total, count(*) FILTER (WHERE srsubstate = 'r') AS ready FROM pg_subscription_rel WHERE srsubid = $1", [sub.oid]);
  const w = await first(pool, "SELECT count(*) FILTER (WHERE pid IS NOT NULL) AS running FROM pg_stat_subscription WHERE subname = $1", [s.subscription]);
  return { subscription: sub.subname, enabled: sub.subenabled, tables: t.total, tablesReady: t.ready, running: w.running > 0, ok: sub.subenabled && w.running > 0 && t.total > 0 && t.ready === t.total };
}

async function removePrimary(pool) {
  const s = settings();
  await pool.query("SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE slot_name = $1", [s.slot]);
  await pool.query(`DROP PUBLICATION IF EXISTS ${ident(s.publication)}`);
  logger.info("publication and slot removed", { publication: s.publication, slot: s.slot });
}
async function removeReplica(pool) {
  const s = settings();
  await pool.query(`DROP SUBSCRIPTION IF EXISTS ${ident(s.subscription)}`); /* and its slot on the primary */
  logger.info("subscription removed", { subscription: s.subscription });
}

const USAGE = `Usage: node scripts/setup-logical-replication.js <command>
  setup-primary    role, publication and slot on the primary
  setup-replica    subscribe the replica (its schema must be loaded)
  setup-all        both
  verify-primary   publication and slot; exits 1 unless a replica is connected
  verify-replica   subscription; exits 1 unless every table is copied and streaming
  remove-replica   drop the subscription and its slot (run before remove-primary)
  remove-primary   drop the publication and the slot`;

async function main(command) {
  const primaryUrl = E.PRIMARY_DATABASE_URL || E.DATABASE_URL, replicaUrl = E.REPLICA_DATABASE_URL, pools = [];
  const open = (url, name) => { if (!url) throw new Error(name + " is not set"); const p = new PgPool({ connectionString: url, min: 0, max: 2, connectionTimeoutMs: 10000, queryTimeoutMs: 120000 }); pools.push(p); return p; };
  const primary = () => open(primaryUrl, "PRIMARY_DATABASE_URL"), replica = () => open(replicaUrl, "REPLICA_DATABASE_URL");
  const report = v => { console.log(JSON.stringify(v, null, 2)); return v.ok ? 0 : 1; };
  try {
    switch (command) {
      case "setup-primary": await setupPrimary(primary()); return 0;
      case "setup-replica": await setupReplica(replica(), primaryUrl); return 0;
      case "setup-all": { const r = replica(); await setupPrimary(primary()); await setupReplica(r, primaryUrl); return 0; }
      case "verify-primary": return report(await verifyPrimary(primary()));
      case "verify-replica": return report(await verifyReplica(replica()));
      case "remove-replica": await removeReplica(replica()); return 0;
      case "remove-primary": await removePrimary(primary()); return 0;
      default: console.log(USAGE); return 2;
    }
  } finally { await Promise.all(pools.map(p => p.end())); }
}

if (require.main === module) main(process.argv[2]).then(c => { process.exitCode = c; }, e => { logger.error("replication " + process.argv[2] + " failed", { error: e.message }); process.exitCode = 1; });

module.exports = { setupPrimary, setupReplica, verifyPrimary, verifyReplica, removePrimary, removeReplica };
