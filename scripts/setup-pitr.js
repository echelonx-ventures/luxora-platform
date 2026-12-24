#!/usr/bin/env node
/* LUXORA Platform — point-in-time recovery: WAL archiving, base backups, and the settings that
   recover a copy to a moment. Settings come from the environment:
     DATABASE_URL                       a superuser's connection (configure), one with REPLICATION (base-backup)
     BACKUP_DIR (/backups/base), WAL_ARCHIVE_DIR (/backups/wal)
     S3_BACKUP_BUCKET + S3_REGION, or GCS_BACKUP_BUCKET   archive there instead of WAL_ARCHIVE_DIR
     ARCHIVE_TIMEOUT (60s)              the most a quiet server can lose
     PITR_RETENTION_DAYS (7)            how far back a restore must be able to reach
     PGDATA                             recovery-config: the restored copy to recover
   The archive command is run by the Postgres server's own user, which must be able to write there. */
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs"), path = require("path");
const { PgPool, parseConn } = require("../lib/pg.js");
const logger = require("../lib/logger.js");

const E = process.env;
const BACKUP_DIR = E.BACKUP_DIR || "/backups/base", WAL_ARCHIVE_DIR = E.WAL_ARCHIVE_DIR || "/backups/wal";
const RETENTION_DAYS = Number(E.PITR_RETENTION_DAYS || 7);
const S3_REGION = E.S3_REGION || "us-east-1";
const MANIFEST = "backup_manifest.json"; /* ours, beside Postgres's own backup_manifest */

/* these land in a shell command Postgres runs for every WAL file */
function plain(v, name) { if (!/^[A-Za-z0-9._/-]+$/.test(v)) throw new Error(`${name} may hold only letters, digits and . _ / -`); return v; }
function cloud() {
  if (E.S3_BACKUP_BUCKET) { const b = plain(E.S3_BACKUP_BUCKET, "S3_BACKUP_BUCKET"), r = plain(S3_REGION, "S3_REGION"); return { put: f => ["aws", "s3", "sync", f.from, `s3://${b}/base/${f.name}`, "--region", r], drop: n => ["aws", "s3", "rm", `s3://${b}/base/${n}`, "--recursive", "--region", r], archive: `aws s3 cp %p s3://${b}/wal/%f --region ${r} --only-show-errors`, restore: `aws s3 cp s3://${b}/wal/%f %p --region ${r} --only-show-errors` }; }
  if (E.GCS_BACKUP_BUCKET) { const b = plain(E.GCS_BACKUP_BUCKET, "GCS_BACKUP_BUCKET"); return { put: f => ["gsutil", "-m", "rsync", "-r", f.from, `gs://${b}/base/${f.name}`], drop: n => ["gsutil", "-m", "rm", "-r", `gs://${b}/base/${n}`], archive: `gsutil -q cp %p gs://${b}/wal/%f`, restore: `gsutil -q cp gs://${b}/wal/%f %p` }; }
  return null;
}
/* a file is archived whole or not at all, and never over one already there */
function archiveCommand() { const c = cloud(), d = plain(WAL_ARCHIVE_DIR, "WAL_ARCHIVE_DIR"); return c ? c.archive : `test ! -f ${d}/%f && cp %p ${d}/%f.part && mv ${d}/%f.part ${d}/%f`; }
function restoreCommand() { const c = cloud(); return c ? c.restore : `cp ${plain(WAL_ARCHIVE_DIR, "WAL_ARCHIVE_DIR")}/%f %p`; }

function makeDirs() { for (const d of cloud() ? [BACKUP_DIR] : [BACKUP_DIR, WAL_ARCHIVE_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o750 }); }

/* ALTER SYSTEM: Postgres checks each value, and refuses a setting its version does not have,
   where a line written into postgresql.conf would stop the server from starting */
async function configure(pool) {
  makeDirs();
  const want = {
    wal_level: "logical", archive_mode: "on", archive_command: archiveCommand(), archive_timeout: E.ARCHIVE_TIMEOUT || "60s",
    max_wal_senders: E.MAX_WAL_SENDERS || "10", max_replication_slots: "10", wal_keep_size: E.WAL_KEEP_SIZE || "2GB",
    hot_standby: "on", wal_log_hints: "on", wal_compression: "on", track_commit_timestamp: "on"
  };
  for (const [k, v] of Object.entries(want)) await pool.query(`ALTER SYSTEM SET ${k} = '${String(v).replace(/'/g, "''")}'`);
  await pool.query("SELECT pg_reload_conf()");
  await new Promise(r => setTimeout(r, 500)); /* the reload reaches the sessions by a signal */
  const { rows } = await pool.query("SELECT name FROM pg_settings WHERE pending_restart ORDER BY name");
  logger.info(rows.length ? "PITR configured: restart Postgres to apply the rest" : "PITR configured and in effect", { needRestart: rows.map(r => r.name) });
  return { needRestart: rows.map(r => r.name) };
}

/* libpq's variables: a password on a command line can be read by every user of the machine */
function pgEnv(url) {
  const c = parseConn(url), mode = /[?&]sslmode=([^&]+)/i.exec(url), root = /[?&]sslrootcert=([^&]+)/i.exec(url);
  return { ...E, PGHOST: c.host, PGPORT: String(c.port), PGUSER: c.user, ...(c.password ? { PGPASSWORD: c.password } : {}), ...(mode ? { PGSSLMODE: decodeURIComponent(mode[1]) } : {}), ...(root ? { PGSSLROOTCERT: decodeURIComponent(root[1]) } : {}) };
}

async function baseBackup(url) {
  if (!url) throw new Error("DATABASE_URL is not set");
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o750 });
  const startedAt = new Date(), name = "base_" + startedAt.toISOString().replace(/[:.]/g, "-"), dir = path.join(BACKUP_DIR, name);
  try { execFileSync("pg_basebackup", ["--pgdata", dir, "--checkpoint=fast", "--wal-method=stream", "--no-password"], { env: pgEnv(url), stdio: ["ignore", "inherit", "inherit"] }); }
  catch (e) { throw new Error("pg_basebackup failed: " + e.message); }
  const manifest = { backupName: name, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), backupPath: dir, retentionDays: RETENTION_DAYS };
  fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(manifest, null, 2));
  if (!verifyBackup(name)) throw new Error("the backup just taken does not verify: " + dir);
  const c = cloud();
  if (c) { const [cmd, ...args] = c.put({ from: dir, name }); execFileSync(cmd, args, { stdio: "inherit" }); }
  logger.info("base backup taken and verified", { backup: name, uploaded: !!c });
  return manifest;
}

function backupPath(name) { if (!/^base_[A-Za-z0-9_-]+$/.test(name || "")) throw new Error("a backup's name looks like base_2026-12-23T10-00-00-000Z"); return path.join(BACKUP_DIR, name); }
function verifyBackup(name) {
  const dir = backupPath(name);
  if (!fs.existsSync(dir)) throw new Error("no such backup: " + dir);
  try { execFileSync("pg_verifybackup", ["--ignore=" + MANIFEST, dir], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }); return true; }
  catch (e) { logger.error("backup does not verify", { backup: name, error: String(e.stderr || e.message).trim() }); return false; }
}

/* A restore to a moment starts from the newest base backup taken before it. So to reach back
   RETENTION_DAYS, the newest backup older than that is kept too; only those before it go. */
function expired(now = Date.now()) {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const taken = [];
  for (const d of fs.readdirSync(BACKUP_DIR, { withFileTypes: true })) {
    const f = path.join(BACKUP_DIR, d.name, MANIFEST);
    if (d.isDirectory() && d.name.startsWith("base_") && fs.existsSync(f)) taken.push({ name: d.name, at: Date.parse(JSON.parse(fs.readFileSync(f, "utf8")).startedAt) });
  }
  const old = taken.filter(b => b.at < now - RETENTION_DAYS * 86400000).sort((a, b) => b.at - a.at);
  return old.slice(1).map(b => b.name);
}
function cleanup() {
  if (!(RETENTION_DAYS > 0)) throw new Error("PITR_RETENTION_DAYS must be a number of days above 0");
  const c = cloud(), names = expired();
  for (const n of names) {
    if (c) { const [cmd, ...args] = c.drop(n); execFileSync(cmd, args, { stdio: "inherit" }); }
    fs.rmSync(backupPath(n), { recursive: true });
    logger.info("expired backup removed", { backup: n });
  }
  return names;
}

/* write what a restored copy of a base backup needs to recover to a moment when it is started */
function recoveryConfig(dir, targetTime, targetLSN) {
  if (!dir) throw new Error("PGDATA is not set: the restored copy to recover");
  if (!fs.existsSync(path.join(dir, "PG_VERSION"))) throw new Error(dir + " is not a Postgres data directory");
  if (fs.existsSync(path.join(dir, "postmaster.pid"))) throw new Error(dir + " belongs to a running server; recover a stopped copy of a base backup");
  if (targetTime && targetLSN) throw new Error("give a time or an LSN, not both");
  if (targetTime && Number.isNaN(Date.parse(targetTime))) throw new Error("not a time: " + targetTime);
  if (targetLSN && !/^[0-9A-F]+\/[0-9A-F]+$/i.test(targetLSN)) throw new Error("not an LSN: " + targetLSN);
  const lines = [`restore_command = '${restoreCommand()}'`, "recovery_target_action = 'promote'"];
  /* in UTC, so the server's own time zone cannot move it */
  if (targetTime) lines.push(`recovery_target_time = '${new Date(targetTime).toISOString().replace("T", " ").replace("Z", "+00")}'`);
  if (targetLSN) lines.push(`recovery_target_lsn = '${targetLSN}'`);
  /* the copy must not archive its new timeline over the primary's files while it is examined */
  lines.push("archive_mode = 'off'");
  fs.appendFileSync(path.join(dir, "postgresql.auto.conf"), "\n# point-in-time recovery (scripts/setup-pitr.js)\n" + lines.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "recovery.signal"), "");
  logger.info("recovery configured; start Postgres on this directory", { dir, targetTime: targetTime || null, targetLSN: targetLSN || null });
}

const USAGE = `Usage: node scripts/setup-pitr.js <command>
  configure                     WAL archiving and the settings recovery needs (ALTER SYSTEM)
  base-backup                   take a base backup, verify it, then remove expired ones
  verify-backup <name>          check a backup against Postgres's own manifest
  cleanup                       remove backups no restore within the retention needs
  recovery-config [time] [lsn]  set up the copy in PGDATA to recover to a moment (neither: the latest)
  setup-all                     configure, then base-backup`;

async function main([command, ...args]) {
  const url = E.DATABASE_URL;
  const configured = async () => { if (!url) throw new Error("DATABASE_URL is not set"); const pool = new PgPool({ connectionString: url, min: 0, max: 1 }); try { return await configure(pool); } finally { await pool.end(); } };
  switch (command) {
    case "configure": await configured(); return 0;
    case "base-backup": await baseBackup(url); cleanup(); return 0;
    case "verify-backup": { const good = verifyBackup(args[0]); console.log(good ? "verified" : "NOT verified"); return good ? 0 : 1; }
    case "cleanup": cleanup(); return 0;
    case "recovery-config": recoveryConfig(E.PGDATA, args[0], args[1]); return 0;
    case "setup-all": await configured(); await baseBackup(url); return 0;
    default: console.log(USAGE); return 2;
  }
}

if (require.main === module) main(process.argv.slice(2)).then(c => { process.exitCode = c; }, e => { logger.error("PITR " + process.argv[2] + " failed", { error: e.message }); process.exitCode = 1; });

module.exports = { configure, baseBackup, verifyBackup, expired, cleanup, recoveryConfig };
