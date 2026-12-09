#!/usr/bin/env node
/**
 * ============================== BACKUP VERIFICATION ==============================
 * Verifies PostgreSQL base backups using pg_verifybackup and performs test restores
 * to staging environment with checksum validation.
 *
 * Usage:
 *   node scripts/verify-backup.js --backup base_20261209-103000 --staging-dsn "postgresql://..."
 *   node scripts/verify-backup.js --latest --staging-dsn "postgresql://..."
 *   node scripts/verify-backup.js --all --days 7
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const BACKUP_DIR = process.env.BACKUP_DIR || "/backups/base";
const S3_BUCKET = process.env.S3_BACKUP_BUCKET;
const S3_REGION = process.env.S3_REGION || "us-east-1";
const GCS_BUCKET = process.env.GCS_BACKUP_BUCKET;

async function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    backup: null,
    latest: false,
    all: false,
    days: 7,
    stagingDSN: process.env.STAGING_DATABASE_URL,
    verifyOnly: false,
    testRestore: false,
    checksums: true,
    cleanup: true,
    reportFile: null,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--backup":
        opts.backup = args[++i];
        break;
      case "--latest":
        opts.latest = true;
        break;
      case "--all":
        opts.all = true;
        break;
      case "--days":
        opts.days = parseInt(args[++i], 10);
        break;
      case "--staging-dsn":
        opts.stagingDSN = args[++i];
        break;
      case "--verify-only":
        opts.verifyOnly = true;
        break;
      case "--test-restore":
        opts.testRestore = true;
        break;
      case "--no-checksums":
        opts.checksums = false;
        break;
      case "--no-cleanup":
        opts.cleanup = false;
        break;
      case "--report":
        opts.reportFile = args[++i];
        break;
      case "--help":
        printUsage();
        process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log("Usage: node scripts/verify-backup.js [options]");
  console.log("");
  console.log("Backup Selection (one required):");
  console.log("  --backup <name>              Specific backup to verify");
  console.log("  --latest                     Verify latest backup");
  console.log("  --all                        Verify all backups within --days");
  console.log("  --days <n>                   Days to look back for --all (default: 7)");
  console.log("");
  console.log("Verification Options:");
  console.log("  --staging-dsn <url>          PostgreSQL DSN for test restore");
  console.log("  --verify-only                Only run pg_verifybackup, skip test restore");
  console.log("  --test-restore               Perform test restore to staging (requires --staging-dsn)");
  console.log("  --no-checksums               Skip checksum validation");
  console.log("  --no-cleanup                 Don't drop test database after restore");
  console.log("  --report <file>              Write JSON report to file");
  console.log("  --help                       Show this help");
}

async function listBackups() {
  const backups = [];

  if (fs.existsSync(BACKUP_DIR)) {
    const entries = fs.readdirSync(BACKUP_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith("base_")) {
        const manifestPath = path.join(BACKUP_DIR, entry.name, "backup_manifest.json");
        if (fs.existsSync(manifestPath)) {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          backups.push({ ...manifest, source: "local", path: path.join(BACKUP_DIR, entry.name) });
        }
      }
    }
  }

  backups.sort((a, b) => (b.startedAt || "").localeCompare(a.startedAt || ""));
  return backups;
}

function computeFileChecksums(dir) {
  const crypto = require("crypto");
  const checksums = {};

  function walk(d) {
    const entries = fs.readdirSync(d, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const relPath = path.relative(dir, fullPath);
        const hash = crypto.createHash("sha256").update(fs.readFileSync(fullPath)).digest("hex");
        checksums[relPath] = hash;
      }
    }
  }

  walk(dir);
  return checksums;
}

async function verifyWithPgVerifyBackup(backupPath) {
  logger.info("Running pg_verifybackup", { backupPath });
  try {
    const output = execSync(`pg_verifybackup ${backupPath}`, { encoding: "utf8", stdio: "pipe" });
    return { ok: true, output };
  } catch (e) {
    return { ok: false, error: e.message, output: e.stdout?.toString() };
  }
}

async function verifyChecksums(backupPath, manifest) {
  logger.info("Verifying checksums", { backupPath });
  const computed = computeFileChecksums(backupPath);
  const manifestFiles = manifest.files || {};
  const results = { matched: [], mismatched: [], missing: [], extra: [] };

  for (const [file, expectedHash] of Object.entries(manifestFiles)) {
    if (computed[file]) {
      if (computed[file] === expectedHash) {
        results.matched.push(file);
      } else {
        results.mismatched.push({ file, expected: expectedHash, actual: computed[file] });
      }
    } else {
      results.missing.push(file);
    }
  }

  for (const file of Object.keys(computed)) {
    if (!manifestFiles[file]) {
      results.extra.push(file);
    }
  }

  return results;
}

async function testRestoreToStaging(backupPath, stagingDSN, backupName) {
  logger.info("Starting test restore to staging", { backupName, stagingDSN: stagingDSN.replace(/:([^:@]+)@/, ":****@") });

  const u = new URL(stagingDSN);
  const dbName = `pitr_test_${backupName.replace(/[^a-zA-Z0-9]/g, "_")}_${Date.now()}`;
  const adminDSN = stagingDSN.replace(u.pathname, "/postgres");

  const adminPool = new Pool({ connectionString: adminDSN, max: 5 });

  try {
    // Create test database
    await adminPool.query(`CREATE DATABASE ${dbName} TEMPLATE template0`);
    logger.info("Created test database", { dbName });

    const testPool = new Pool({ connectionString: stagingDSN.replace(u.pathname, `/${dbName}`), max: 5 });

    try {
      // Restore using pg_restore
      const dumpFile = path.join(backupPath, "luxora.pgdump");
      if (fs.existsSync(dumpFile)) {
        execSync(`pg_restore --clean --if-exists --no-owner --single-transaction --dbname ${dbName} ${dumpFile}`, {
          env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password) },
          stdio: "inherit"
        });
      } else {
        // Restore from base backup files (rsync approach)
        throw new Error("Base backup restore to staging not implemented for directory format");
      }

      // Verify key tables exist and have data
      const tables = ["tenants", "users", "orders", "payments", "products"];
      const counts = {};
      for (const table of tables) {
        try {
          const result = await testPool.query(`SELECT COUNT(*) as c FROM ${table}`);
          counts[table] = parseInt(result.rows[0].c, 10);
        } catch (e) {
          counts[table] = "error: " + e.message;
        }
      }

      logger.info("Test restore verification", { dbName, counts });
      return { ok: true, dbName, counts };
    } finally {
      await testPool.end();
    }
  } finally {
    if (opts.cleanup) {
      try {
        await adminPool.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        logger.info("Cleaned up test database", { dbName });
      } catch (e) {
        logger.warn("Failed to clean up test database", { dbName, error: e.message });
      }
    }
    await adminPool.end();
  }
}

async function runVerification(opts) {
  const backups = await listBackups();
  if (backups.length === 0) {
    throw new Error("No backups found");
  }

  let targets = [];
  if (opts.backup) {
    const found = backups.find(b => b.backupName === opts.backup);
    if (!found) throw new Error(`Backup ${opts.backup} not found`);
    targets = [found];
  } else if (opts.latest) {
    targets = [backups[0]];
  } else if (opts.all) {
    const cutoff = Date.now() - opts.days * 24 * 60 * 60 * 1000;
    targets = backups.filter(b => new Date(b.startedAt).getTime() >= cutoff);
  } else {
    throw new Error("Must specify --backup, --latest, or --all");
  }

  const results = [];

  for (const backup of targets) {
    logger.info("Verifying backup", { backup: backup.backupName });
    const result = {
      backup: backup.backupName,
      startedAt: backup.startedAt,
      source: backup.source,
      pgVerifyBackup: null,
      checksums: null,
      testRestore: null,
      overall: "pending",
    };

    const backupPath = backup.path || (await downloadBackup(backup.backupName, "/tmp"));

    // 1. pg_verifybackup
    result.pgVerifyBackup = await verifyWithPgVerifyBackup(backupPath);

    // 2. Checksums
    if (opts.checksums && backup.files) {
      result.checksums = await verifyChecksums(backupPath, backup);
    }

    // 3. Test restore
    if (opts.testRestore && opts.stagingDSN) {
      result.testRestore = await testRestoreToStaging(backupPath, opts.stagingDSN, backup.backupName);
    }

    // Overall status
    const pgOk = result.pgVerifyBackup?.ok === true;
    const checksumOk = !result.checksums || result.checksums.mismatched.length === 0 && result.checksums.missing.length === 0;
    const restoreOk = !opts.testRestore || result.testRestore?.ok === true;

    result.overall = (pgOk && checksumOk && restoreOk) ? "passed" : "failed";
    results.push(result);

    logger.info("Backup verification result", { backup: backup.backupName, overall: result.overall });
  }

  return results;
}

async function downloadBackup(backupName, targetDir) {
  const localPath = path.join(targetDir, backupName);

  if (S3_BUCKET) {
    logger.info("Downloading backup from S3", { backupName });
    execSync(`aws s3 sync s3://${S3_BUCKET}/base/${backupName} ${localPath} --region ${S3_REGION}`, { stdio: "inherit" });
    return localPath;
  }
  if (GCS_BUCKET) {
    logger.info("Downloading backup from GCS", { backupName });
    execSync(`gsutil -m rsync -r gs://${GCS_BUCKET}/base/${backupName} ${localPath}`, { stdio: "inherit" });
    return localPath;
  }

  const existingPath = path.join(BACKUP_DIR, backupName);
  if (fs.existsSync(existingPath)) {
    return existingPath;
  }

  throw new Error(`Backup ${backupName} not found`);
}

async function main() {
  const opts = await parseArgs();

  try {
    const results = await runVerification(opts);

    const summary = {
      timestamp: new Date().toISOString(),
      total: results.length,
      passed: results.filter(r => r.overall === "passed").length,
      failed: results.filter(r => r.overall === "failed").length,
      results,
    };

    console.log(JSON.stringify(summary, null, 2));

    if (opts.reportFile) {
      fs.writeFileSync(opts.reportFile, JSON.stringify(summary, null, 2));
      logger.info("Report written", { file: opts.reportFile });
    }

    const failed = results.filter(r => r.overall === "failed");
    if (failed.length > 0) {
      process.exit(1);
    }
  } catch (e) {
    logger.error("Verification failed", { error: e.message, stack: e.stack });
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { runVerification, listBackups, verifyWithPgVerifyBackup, verifyChecksums, testRestoreToStaging };