#!/usr/bin/env node
/**
 * ============================== PITR RESTORE ==============================
 * Restores PostgreSQL to a specific point in time using base backup + WAL archive.
 * Supports restore to timestamp, LSN, or named restore point.
 *
 * Usage:
 *   node scripts/pitr-restore.js --target-time "2026-12-09 10:30:00" --restore-dir /restore
 *   node scripts/pitr-restore.js --target-lsn "0/1A2B3C4D" --restore-dir /restore
 *   node scripts/pitr-restore.js --restore-point "before_migration_123" --restore-dir /restore
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const PGDATA = process.env.PGDATA || "/var/lib/postgresql/data";
const PGCONFIG = process.env.PGCONFIG || "/etc/postgresql/postgresql.conf";
const BACKUP_DIR = process.env.BACKUP_DIR || "/backups/base";
const WAL_ARCHIVE_DIR = process.env.WAL_ARCHIVE_DIR || "/backups/wal";
const S3_BUCKET = process.env.S3_BACKUP_BUCKET;
const S3_REGION = process.env.S3_REGION || "us-east-1";
const GCS_BUCKET = process.env.GCS_BACKUP_BUCKET;
const RECOVERY_TARGET_TIME = process.env.RECOVERY_TARGET_TIME;
const RECOVERY_TARGET_LSN = process.env.RECOVERY_TARGET_LSN;
const RECOVERY_TARGET_NAME = process.env.RECOVERY_TARGET_NAME;

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    targetTime: null,
    targetLSN: null,
    targetName: null,
    restoreDir: null,
    listBackups: false,
    verify: false,
    dryRun: false,
    promote: true,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--target-time":
        opts.targetTime = args[++i];
        break;
      case "--target-lsn":
        opts.targetLSN = args[++i];
        break;
      case "--restore-point":
        opts.targetName = args[++i];
        break;
      case "--restore-dir":
        opts.restoreDir = path.resolve(args[++i]);
        break;
      case "--list-backups":
        opts.listBackups = true;
        break;
      case "--verify":
        opts.verify = true;
        break;
      case "--dry-run":
        opts.dryRun = true;
        break;
      case "--no-promote":
        opts.promote = false;
        break;
      case "--help":
        printUsage();
        process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log("Usage: node scripts/pitr-restore.js [options]");
  console.log("");
  console.log("Restore Options (one required):");
  console.log("  --target-time \"YYYY-MM-DD HH:MM:SS\"   Restore to specific timestamp");
  console.log("  --target-lsn \"0/1A2B3C4D\"             Restore to specific LSN");
  console.log("  --restore-point \"name\"                Restore to named restore point");
  console.log("");
  console.log("Options:");
  console.log("  --restore-dir /path         Target directory for restore (default: PGDATA)");
  console.log("  --list-backups              List available base backups");
  console.log("  --verify                    Verify backup before restore");
  console.log("  --dry-run                   Show what would be done without executing");
  console.log("  --no-promote                Don't promote after recovery (for testing)");
  console.log("  --help                      Show this help");
}

async function listBackups() {
  const backups = [];

  // Local backups
  if (fs.existsSync(BACKUP_DIR)) {
    const entries = fs.readdirSync(BACKUP_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith("base_")) {
        const manifestPath = path.join(BACKUP_DIR, entry.name, "backup_manifest.json");
        if (fs.existsSync(manifestPath)) {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          backups.push({ ...manifest, source: "local", location: path.join(BACKUP_DIR, entry.name) });
        }
      }
    }
  }

  // S3 backups
  if (S3_BUCKET) {
    try {
      const output = execSync(`aws s3 ls s3://${S3_BUCKET}/base/ --region ${S3_REGION}`, { encoding: "utf8" });
      for (const line of output.trim().split("\n")) {
        if (line.includes("base_")) {
          const parts = line.trim().split(/\s+/);
          const name = parts[parts.length - 1].replace("/", "");
          backups.push({ backupName: name, source: "s3", location: `s3://${S3_BUCKET}/base/${name}` });
        }
      }
    } catch (e) {
      logger.warn("Could not list S3 backups", { error: e.message });
    }
  }

  // GCS backups
  if (GCS_BUCKET) {
    try {
      const output = execSync(`gsutil ls gs://${GCS_BUCKET}/base/`, { encoding: "utf8" });
      for (const line of output.trim().split("\n")) {
        if (line.includes("base_")) {
          const name = line.trim().split("/").pop().replace("/", "");
          backups.push({ backupName: name, source: "gcs", location: `gs://${GCS_BUCKET}/base/${name}` });
        }
      }
    } catch (e) {
      logger.warn("Could not list GCS backups", { error: e.message });
    }
  }

  backups.sort((a, b) => (b.startedAt || "").localeCompare(a.startedAt || ""));
  console.log(JSON.stringify(backups, null, 2));
  return backups;
}

async function downloadBackup(backupName, targetDir) {
  const localPath = path.join(targetDir, backupName);

  if (S3_BUCKET) {
    logger.info("Downloading backup from S3", { backupName, bucket: S3_BUCKET });
    execSync(`aws s3 sync s3://${S3_BUCKET}/base/${backupName} ${localPath} --region ${S3_REGION}`, { stdio: "inherit" });
    return localPath;
  }

  if (GCS_BUCKET) {
    logger.info("Downloading backup from GCS", { backupName, bucket: GCS_BUCKET });
    execSync(`gsutil -m rsync -r gs://${GCS_BUCKET}/base/${backupName} ${localPath}`, { stdio: "inherit" });
    return localPath;
  }

  // Local backup - just return the path
  const existingPath = path.join(BACKUP_DIR, backupName);
  if (fs.existsSync(existingPath)) {
    return existingPath;
  }

  throw new Error(`Backup ${backupName} not found locally or in cloud storage`);
}

async function verifyBackup(backupPath) {
  logger.info("Verifying backup with pg_verifybackup", { backupPath });
  try {
    execSync(`pg_verifybackup ${backupPath}`, { stdio: "inherit" });
    logger.info("Backup verification passed");
    return true;
  } catch (e) {
    logger.error("Backup verification failed", { backupPath, error: e.message });
    return false;
  }
}

function findLatestBackupBefore(targetTime, targetLSN) {
  const backups = [];

  if (fs.existsSync(BACKUP_DIR)) {
    const entries = fs.readdirSync(BACKUP_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith("base_")) {
        const manifestPath = path.join(BACKUP_DIR, entry.name, "backup_manifest.json");
        if (fs.existsSync(manifestPath)) {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          backups.push(manifest);
        }
      }
    }
  }

  if (backups.length === 0) {
    throw new Error("No base backups found");
  }

  // Sort by start time
  backups.sort((a, b) => (a.startedAt || "").localeCompare(b.startedAt || ""));

  if (targetTime) {
    const target = new Date(targetTime).getTime();
    const validBackups = backups.filter(b => new Date(b.startedAt).getTime() <= target);
    if (validBackups.length === 0) {
      throw new Error(`No base backup found before target time ${targetTime}`);
    }
    return validBackups[validBackups.length - 1];
  }

  // For LSN-based restore, we need the backup whose WAL range covers the target LSN
  // This is a simplified version - in production you'd check pg_stop_backup() output
  if (targetLSN) {
    // Return the latest backup for now
    return backups[backups.length - 1];
  }

  // Default to latest
  return backups[backups.length - 1];
}

function createRecoveryConfig(backupPath, opts) {
  const recoveryPath = path.join(backupPath, "recovery.signal");
  const configPath = path.join(backupPath, "postgresql.auto.conf");

  // Create recovery.signal file
  fs.writeFileSync(recoveryPath, "");

  // Build restore_command
  let restoreCommand;
  if (S3_BUCKET) {
    restoreCommand = `aws s3 cp s3://${S3_BUCKET}/wal/%f %p --region ${S3_REGION} --only-show-errors`;
  } else if (GCS_BUCKET) {
    restoreCommand = `gsutil -q cp gs://${GCS_BUCKET}/wal/%f %p`;
  } else {
    restoreCommand = `cp ${WAL_ARCHIVE_DIR}/%f %p`;
  }

  let recoveryConfig = `restore_command = '${restoreCommand}'\n`;
  recoveryConfig += `recovery_target_action = '${opts.promote ? "promote" : "pause"}'\n`;
  recoveryConfig += `recovery_target_timeline = 'latest'\n`;

  if (opts.targetTime) {
    recoveryConfig += `recovery_target_time = '${opts.targetTime}'\n`;
  }
  if (opts.targetLSN) {
    recoveryConfig += `recovery_target_lsn = '${opts.targetLSN}'\n`;
  }
  if (opts.targetName) {
    recoveryConfig += `recovery_target_name = '${opts.targetName}'\n`;
  }

  // Add recovery config to auto config
  fs.writeFileSync(configPath, recoveryConfig);
  logger.info("Recovery configuration created", { configPath, targetTime: opts.targetTime, targetLSN: opts.targetLSN });
}

async function performRestore(opts) {
  const restoreDir = opts.restoreDir || PGDATA;
  const tempRestoreDir = opts.restoreDir ? restoreDir : `${PGDATA}.pitr-restore-${Date.now()}`;

  // Find the appropriate base backup
  let backupManifest;
  if (opts.targetName) {
    // Find backup by name or restore point
    backupManifest = findLatestBackupBefore(null, null);
  } else {
    backupManifest = findLatestBackupBefore(opts.targetTime, opts.targetLSN);
  }

  logger.info("Selected base backup for restore", { backupName: backupManifest.backupName, startedAt: backupManifest.startedAt });

  // Download/copy backup to restore directory
  const backupPath = await downloadBackup(backupManifest.backupName, path.dirname(tempRestoreDir));

  // Verify backup if requested
  if (opts.verify) {
    const verified = await verifyBackup(backupPath);
    if (!verified) {
      throw new Error("Backup verification failed - aborting restore");
    }
  }

  if (opts.dryRun) {
    logger.info("DRY RUN - Would restore", {
      from: backupPath,
      to: tempRestoreDir,
      targetTime: opts.targetTime,
      targetLSN: opts.targetLSN,
      targetName: opts.targetName,
    });
    return { ok: true, dryRun: true, backup: backupManifest.backupName };
  }

  // Stop PostgreSQL if running on target directory
  if (!opts.restoreDir) {
    try {
      execSync("systemctl stop postgresql", { stdio: "ignore" });
    } catch (e) {
      logger.warn("Could not stop PostgreSQL service", { error: e.message });
    }
  }

  // Move current data directory aside if restoring in place
  if (!opts.restoreDir && fs.existsSync(PGDATA)) {
    const backupDataDir = `${PGDATA}.pre-pitr-${Date.now()}`;
    fs.renameSync(PGDATA, backupDataDir);
    logger.info("Moved current data directory aside", { backupDataDir });
  }

  // Copy backup to restore location
  if (backupPath !== tempRestoreDir) {
    execSync(`rsync -a ${backupPath}/ ${tempRestoreDir}/`, { stdio: "inherit" });
  }

  // Create recovery configuration
  createRecoveryConfig(tempRestoreDir, opts);

  // Set permissions
  try {
    execSync(`chown -R postgres:postgres ${tempRestoreDir}`, { stdio: "ignore" });
    execSync(`chmod 700 ${tempRestoreDir}`, { stdio: "ignore" });
  } catch (e) {
    logger.warn("Could not set ownership (may need sudo)", { error: e.message });
  }

  // Start PostgreSQL in recovery mode
  if (!opts.restoreDir) {
    execSync("systemctl start postgresql", { stdio: "inherit" });

    // Wait for recovery to complete
    logger.info("Waiting for recovery to complete...");
    let recovered = false;
    for (let i = 0; i < 300; i++) { // 5 minute timeout
      await new Promise(r => setTimeout(r, 1000));
      const recoverySignal = path.join(tempRestoreDir, "recovery.signal");
      if (!fs.existsSync(recoverySignal)) {
        recovered = true;
        break;
      }
    }

    if (!recovered) {
      throw new Error("Recovery did not complete within timeout");
    }

    logger.info("PITR restore completed successfully");
  }

  return { ok: true, restoredTo: tempRestoreDir, backup: backupManifest.backupName };
}

async function main() {
  const opts = parseArgs();

  if (opts.listBackups) {
    await listBackups();
    return;
  }

  if (!opts.targetTime && !opts.targetLSN && !opts.targetName) {
    console.error("Error: One of --target-time, --target-lsn, or --restore-point is required");
    printUsage();
    process.exit(1);
  }

  try {
    const result = await performRestore(opts);
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    logger.error("PITR restore failed", { error: e.message, stack: e.stack });
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { performRestore, listBackups, findLatestBackupBefore, downloadBackup, verifyBackup };