#!/usr/bin/env node
/**
 * ============================== PITR CONFIGURATION ==============================
 * Configures Point-in-Time Recovery (PITR) for PostgreSQL.
 * Sets up WAL archiving to S3/GCS and base backup procedures.
 *
 * Run as postgres superuser or with appropriate permissions.
 */

const { Pool } = require("pg");
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const logger = require("../lib/logger.js");

const PGDATA = process.env.PGDATA || "/var/lib/postgresql/data";
const PGCONFIG = process.env.PGCONFIG || "/etc/postgresql/postgresql.conf";
const WAL_LEVEL = process.env.WAL_LEVEL || "logical";
const ARCHIVE_MODE = process.env.ARCHIVE_MODE || "on";
const ARCHIVE_COMMAND = process.env.ARCHIVE_COMMAND || "";
const ARCHIVE_TIMEOUT = process.env.ARCHIVE_TIMEOUT || "60s";
const MAX_WAL_SENDERS = process.env.MAX_WAL_SENDERS || "10";
const WAL_KEEP_SEGMENTS = process.env.WAL_KEEP_SEGMENTS || "64";
const WAL_KEEP_SIZE = process.env.WAL_KEEP_SIZE || "2GB";
const BACKUP_DIR = process.env.BACKUP_DIR || "/backups/base";
const WAL_ARCHIVE_DIR = process.env.WAL_ARCHIVE_DIR || "/backups/wal";
const RETENTION_DAYS = parseInt(process.env.PITR_RETENTION_DAYS || "7", 10);

// S3/GCS Configuration
const S3_BUCKET = process.env.S3_BACKUP_BUCKET;
const S3_REGION = process.env.S3_REGION || "us-east-1";
const GCS_BUCKET = process.env.GCS_BACKUP_BUCKET;

function getArchiveCommand() {
  if (S3_BUCKET) {
    // Using aws cli to copy WAL files to S3
    return `aws s3 cp %p s3://${S3_BUCKET}/wal/%f --region ${S3_REGION} --only-show-errors`;
  }
  if (GCS_BUCKET) {
    // Using gsutil to copy WAL files to GCS
    return `gsutil -q cp %p gs://${GCS_BUCKET}/wal/%f`;
  }
  // Local filesystem fallback
  return `cp %p ${WAL_ARCHIVE_DIR}/%f`;
}

function getRestoreCommand() {
  if (S3_BUCKET) {
    return `aws s3 cp s3://${S3_BUCKET}/wal/%f %p --region ${S3_REGION} --only-show-errors`;
  }
  if (GCS_BUCKET) {
    return `gsutil -q cp gs://${GCS_BUCKET}/wal/%f %p`;
  }
  return `cp ${WAL_ARCHIVE_DIR}/%f %p`;
}

async function configurePostgresql() {
  const configPath = PGCONFIG;
  let config = "";

  if (fs.existsSync(configPath)) {
    config = fs.readFileSync(configPath, "utf8");
  }

  // Settings to ensure/update
  const settings = {
    wal_level: WAL_LEVEL,
    archive_mode: ARCHIVE_MODE,
    archive_command: `'${getArchiveCommand()}'`,
    archive_timeout: ARCHIVE_TIMEOUT,
    max_wal_senders: MAX_WAL_SENDERS,
    wal_keep_segments: WAL_KEEP_SEGMENTS,
    wal_keep_size: WAL_KEEP_SIZE,
    max_replication_slots: "10",
    hot_standby: "on",
    wal_log_hints: "on",
    full_page_writes: "on",
    wal_compression: "on",
    checkpoint_timeout: "15min",
    max_wal_size: "4GB",
    min_wal_size: "1GB",
    checkpoint_completion_target: "0.9",
  };

  let updated = false;
  for (const [key, value] of Object.entries(settings)) {
    const regex = new RegExp(`^\\s*${key}\\s*=`);
    const newLine = `${key} = ${value}`;
    if (regex.test(config)) {
      config = config.replace(regex, newLine);
    } else {
      config += `\n${newLine}`;
    }
    updated = true;
  }

  if (updated) {
    // Backup original
    fs.writeFileSync(`${configPath}.backup.${Date.now()}`, fs.readFileSync(configPath));
    fs.writeFileSync(configPath, config);
    logger.info("PostgreSQL configuration updated", { configPath });
  }

  return updated;
}

async function createBackupDirectories() {
  const dirs = [BACKUP_DIR, WAL_ARCHIVE_DIR];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
      logger.info("Created backup directory", { dir });
    }
  }

  // Set permissions for postgres user
  try {
    execSync(`chown -R postgres:postgres ${BACKUP_DIR} ${WAL_ARCHIVE_DIR}`, { stdio: "inherit" });
    execSync(`chmod 750 ${BACKUP_DIR} ${WAL_ARCHIVE_DIR}`, { stdio: "inherit" });
  } catch (e) {
    logger.warn("Could not set ownership (may need sudo)", { error: e.message });
  }
}

async function createBaseBackup(pool) {
  const client = await pool.connect();
  try {
    const backupName = `base_${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const backupPath = path.join(BACKUP_DIR, backupName);

    logger.info("Starting base backup", { backupName, backupPath });

    // Start backup
    await client.query(`SELECT pg_start_backup($1, true, false)`, [backupName]);

    // Copy data directory (using rsync for efficiency)
    try {
      execSync(`rsync -a --exclude=postmaster.pid --exclude=postmaster.opts ${PGDATA}/ ${backupPath}/`, {
        stdio: "inherit"
      });
    } catch (e) {
      await client.query(`SELECT pg_stop_backup()`);
      throw e;
    }

    // Stop backup and get WAL info
    const result = await client.query(`SELECT pg_stop_backup()`);
    logger.info("Base backup completed", { backupName, result: result.rows[0] });

    // Create backup manifest
    const manifest = {
      backupName,
      startedAt: new Date().toISOString(),
      backupPath,
      pgdata: PGDATA,
      walInfo: result.rows[0],
      retentionDays: RETENTION_DAYS,
    };

    fs.writeFileSync(path.join(backupPath, "backup_manifest.json"), JSON.stringify(manifest, null, 2));

    // Upload to cloud storage if configured
    if (S3_BUCKET) {
      try {
        execSync(`aws s3 sync ${backupPath} s3://${S3_BUCKET}/base/${backupName} --region ${S3_REGION}`, { stdio: "inherit" });
        logger.info("Base backup uploaded to S3", { bucket: S3_BUCKET, backupName });
      } catch (e) {
        logger.error("S3 upload failed", { error: e.message });
      }
    }
    if (GCS_BUCKET) {
      try {
        execSync(`gsutil -m rsync -r ${backupPath} gs://${GCS_BUCKET}/base/${backupName}`, { stdio: "inherit" });
        logger.info("Base backup uploaded to GCS", { bucket: GCS_BUCKET, backupName });
      } catch (e) {
        logger.error("GCS upload failed", { error: e.message });
      }
    }

    return manifest;
  } finally {
    client.release();
  }
}

async function verifyBackup(backupName) {
  const backupPath = path.join(BACKUP_DIR, backupName);
  const manifestPath = path.join(backupPath, "backup_manifest.json");

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest not found: ${manifestPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  logger.info("Backup manifest", { manifest });

  // Verify using pg_verifybackup
  try {
    execSync(`pg_verifybackup ${backupPath}`, { stdio: "inherit" });
    logger.info("Backup verification passed", { backupPath });
    return true;
  } catch (e) {
    logger.error("Backup verification failed", { backupPath, error: e.message });
    return false;
  }
}

async function cleanupOldBackups() {
  const entries = fs.readdirSync(BACKUP_DIR, { withFileTypes: true });
  const now = Date.now();
  const retentionMs = RETENTION_DAYS * 24 * 60 * 60 * 1000;

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("base_")) {
      const dirPath = path.join(BACKUP_DIR, entry.name);
      const stat = fs.statSync(dirPath);
      if (now - stat.mtimeMs > retentionMs) {
        logger.info("Removing old backup", { backup: entry.name });
        fs.rmSync(dirPath, { recursive: true });

        // Also remove from cloud
        if (S3_BUCKET) {
          try { execSync(`aws s3 rm s3://${S3_BUCKET}/base/${entry.name} --recursive --region ${S3_REGION}`, { stdio: "ignore" }); } catch {}
        }
        if (GCS_BUCKET) {
          try { execSync(`gsutil -m rm -r gs://${GCS_BUCKET}/base/${entry.name}`, { stdio: "ignore" }); } catch {}
        }
      }
    }
  }
}

async function createRecoveryConfig(targetTime = null, targetLSN = null) {
  const recoveryPath = path.join(PGDATA, "recovery.signal");
  const configPath = path.join(PGDATA, "postgresql.auto.conf");

  // Create recovery.signal file (triggers recovery mode)
  fs.writeFileSync(recoveryPath, "");

  // Configure restore_command and recovery target
  let recoveryConfig = `restore_command = '${getRestoreCommand()}'\n`;
  recoveryConfig += `recovery_target_action = 'promote'\n`;

  if (targetTime) {
    recoveryConfig += `recovery_target_time = '${targetTime}'\n`;
  }
  if (targetLSN) {
    recoveryConfig += `recovery_target_lsn = '${targetLSN}'\n`;
  }

  // Append to auto config (takes precedence)
  fs.appendFileSync(configPath, `\n# PITR Recovery Config\n${recoveryConfig}`);

  logger.info("Recovery configuration created", { targetTime, targetLSN });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "help";
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

  try {
    switch (command) {
      case "configure":
        await configurePostgresql();
        await createBackupDirectories();
        logger.info("PITR configuration complete. Restart PostgreSQL to apply.");
        break;
      case "base-backup":
        await createBaseBackup(pool);
        await cleanupOldBackups();
        break;
      case "verify-backup":
        if (!args[1]) throw new Error("Backup name required");
        await verifyBackup(args[1]);
        break;
      case "cleanup":
        await cleanupOldBackups();
        break;
      case "recovery-config":
        const targetTime = args[1] || null;
        const targetLSN = args[2] || null;
        await createRecoveryConfig(targetTime, targetLSN);
        break;
      case "setup-all":
        await configurePostgresql();
        await createBackupDirectories();
        await createBaseBackup(pool);
        break;
      default:
        console.log("Usage: node setup-pitr.js <command>");
        console.log("Commands:");
        console.log("  configure       - Update postgresql.conf for PITR");
        console.log("  base-backup     - Create a new base backup");
        console.log("  verify-backup   - Verify a backup with pg_verifybackup");
        console.log("  cleanup         - Remove backups older than retention");
        console.log("  recovery-config - Create recovery.signal with target time/lsn");
        console.log("  setup-all       - Configure + create directories + base backup");
        process.exit(1);
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(e => {
    logger.error("Script failed", { error: e.message, stack: e.stack });
    process.exit(1);
  });
}

module.exports = { configurePostgresql, createBaseBackup, verifyBackup, cleanupOldBackups, createRecoveryConfig };