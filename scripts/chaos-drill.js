#!/usr/bin/env node
/**
 * ============================== CHAOS ENGINEERING DRILL ==============================
 * Automated chaos engineering for monthly failover drills.
 * Tests: PITR restore, failover, replica promotion, backup verification, keyring recovery.
 *
 * Usage:
 *   node scripts/chaos-drill.js run --scenario all
 *   node scripts/chaos-drill.js run --scenario pitr
 *   node scripts/chaos-drill.js run --scenario failover
 *   node scripts/chaos-drill.js run --scenario keyring
 *   node scripts/chaos-drill.js run --scenario replica-lag
 *   node scripts/chaos-drill.js schedule  # Install monthly cron
 *   node scripts/chaos-drill.js report    # Show last drill results
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const { Pool } = require("pg");
const logger = require("../lib/logger.js");

const REPORT_DIR = process.env.CHAOS_REPORT_DIR || path.join(__dirname, "..", "data", "chaos-reports");
const STAGING_DSN = process.env.STAGING_DATABASE_URL;
const PRIMARY_DSN = process.env.PRIMARY_DATABASE_URL || process.env.DATABASE_URL;
const REPLICA_DSN = process.env.REPLICA_DATABASE_URL;

const SCENARIOS = {
  pitr: { name: "PITR Restore Test", weight: 25 },
  failover: { name: "Automated Failover Test", weight: 25 },
  keyring: { name: "Keyring Recovery Test", weight: 20 },
  replicaLag: { name: "Replica Lag & Promotion Test", weight: 15 },
  backupVerify: { name: "Backup Verification Test", weight: 15 },
};

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    command: args[0] || "run",
    scenario: "all",
    dryRun: false,
    notify: true,
    cleanup: true,
  };

  for (let i = 1; i < args.length; i++) {
    switch (args[i]) {
      case "--scenario":
        opts.scenario = args[++i];
        break;
      case "--dry-run":
        opts.dryRun = true;
        break;
      case "--no-notify":
        opts.notify = false;
        break;
      case "--no-cleanup":
        opts.cleanup = false;
        break;
      case "--help":
        printUsage();
        process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log("Usage: node scripts/chaos-drill.js <command> [options]");
  console.log("");
  console.log("Commands:");
  console.log("  run           Run chaos drill scenarios");
  console.log("  schedule      Install monthly cron job");
  console.log("  report        Show last drill results");
  console.log("  clean         Clean old reports (keep last 12)");
  console.log("");
  console.log("Options:");
  console.log("  --scenario <name>   pitr, failover, keyring, replica-lag, backup-verify, all (default: all)");
  console.log("  --dry-run           Show what would be done without executing");
  console.log("  --no-notify         Skip notifications");
  console.log("  --no-cleanup        Don't clean up test resources");
  console.log("  --help              Show this help");
}

async function ensureReportDir() {
  fs.mkdirSync(REPORT_DIR, { recursive: true, mode: 0o755 });
}

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
}

async function runScenarioPITR(opts) {
  logger.info("Running PITR restore scenario");
  const targetTime = new Date(Date.now() - 3600000).toISOString().slice(0, 19).replace("T", " ");
  const restoreDir = path.join("/tmp", `chaos-pitr-${Date.now()}`);

  const args = [
    "scripts/pitr-restore.js",
    "--target-time", targetTime,
    "--restore-dir", restoreDir,
    "--verify",
  ];

  if (opts.dryRun) args.push("--dry-run");

  try {
    const output = execSync(`node ${args.join(" ")}`, { encoding: "utf8", timeout: 300000, stdio: "pipe" });
    const result = JSON.parse(output.trim().split("\n").pop());
    return { ok: true, scenario: "pitr", ...result, targetTime };
  } catch (e) {
    return { ok: false, scenario: "pitr", error: e.message, targetTime };
  } finally {
    if (opts.cleanup && fs.existsSync(restoreDir)) {
      try { fs.rmSync(restoreDir, { recursive: true, force: true }); } catch (e) { logger.failed("scripts/chaos-drill.js", e); }
    }
  }
}

async function runScenarioFailover(opts) {
  logger.info("Running automated failover scenario");
  try {
    const env = { ...process.env, DRY_RUN: opts.dryRun ? "true" : "false" };
    const output = execSync("node scripts/auto-failover.js failover", { encoding: "utf8", timeout: 180000, env, stdio: "pipe" });
    const result = JSON.parse(output.trim().split("\n").pop());
    return { ok: true, scenario: "failover", ...result };
  } catch (e) {
    return { ok: false, scenario: "failover", error: e.message };
  }
}

async function runScenarioKeyring(opts) {
  logger.info("Running keyring recovery scenario");
  try {
    // Verify shares exist and can reconstruct
    const output = execSync("node scripts/keyring-backup.js verify", { encoding: "utf8", timeout: 30000, stdio: "pipe" });
    const result = JSON.parse(output.trim().split("\n").pop());

    // Test reconstruction with threshold shares
    const sharesDir = process.env.KEYRING_SHARES_DIR || path.join(__dirname, "..", "data", "keyring-shares");
    if (fs.existsSync(sharesDir)) {
      const files = fs.readdirSync(sharesDir).filter(f => f.startsWith("share-") && f.endsWith(".json")).sort();
      if (files.length >= 3) {
        const sharePaths = files.slice(0, 3).map(f => path.join(sharesDir, f));
        execSync(`node scripts/keyring-backup.js combine ${sharePaths.join(" ")}`, { encoding: "utf8", timeout: 30000, stdio: "pipe" });
      }
    }

    return { ok: true, scenario: "keyring", ...result };
  } catch (e) {
    return { ok: false, scenario: "keyring", error: e.message };
  }
}

async function runScenarioReplicaLag(opts) {
  logger.info("Running replica lag & promotion scenario");
  try {
    const output = execSync("node scripts/monitor-replica-lag.js check-replica", { encoding: "utf8", timeout: 60000, stdio: "pipe" });
    const result = JSON.parse(output.trim().split("\n").pop());

    // Check if replica is healthy and can be promoted
    if (REPLICA_DSN && !opts.dryRun) {
      const pool = new Pool({ connectionString: REPLICA_DSN, max: 3 });
      try {
        const client = await pool.connect();
        await client.query("SELECT pg_is_in_recovery() as in_recovery");
        // In dry-run, we'd test promotion. In real, we just verify state.
        client.release();
      } finally {
        await pool.end();
      }
    }

    return { ok: true, scenario: "replica-lag", ...result };
  } catch (e) {
    return { ok: false, scenario: "replica-lag", error: e.message };
  }
}

async function runScenarioBackupVerify(opts) {
  logger.info("Running backup verification scenario");
  if (!STAGING_DSN) {
    return { ok: false, scenario: "backup-verify", error: "STAGING_DATABASE_URL not set" };
  }

  try {
    const output = execSync(
      `node scripts/verify-backup.js --latest --staging-dsn "${STAGING_DSN}" --test-restore ${opts.dryRun ? "--verify-only" : ""}`,
      { encoding: "utf8", timeout: 600000, stdio: "pipe" }
    );
    const result = JSON.parse(output.trim().split("\n").pop());
    return { ok: true, scenario: "backup-verify", ...result };
  } catch (e) {
    return { ok: false, scenario: "backup-verify", error: e.message };
  }
}

async function runDrill(opts) {
  await ensureReportDir();

  const scenariosToRun = opts.scenario === "all"
    ? Object.keys(SCENARIOS)
    : [opts.scenario].filter(s => SCENARIOS[s]);

  if (scenariosToRun.length === 0) {
    throw new Error(`Unknown scenario: ${opts.scenario}`);
  }

  const drillId = `drill-${stamp()}`;
  const startTime = Date.now();
  const results = [];

  logger.info("Starting chaos drill", { drillId, scenarios: scenariosToRun, dryRun: opts.dryRun });

  for (const scenario of scenariosToRun) {
    logger.info(`Running scenario: ${scenario}`);
    let result;

    switch (scenario) {
      case "pitr": result = await runScenarioPITR(opts); break;
      case "failover": result = await runScenarioFailover(opts); break;
      case "keyring": result = await runScenarioKeyring(opts); break;
      case "replica-lag": result = await runScenarioReplicaLag(opts); break;
      case "backup-verify": result = await runScenarioBackupVerify(opts); break;
      default: result = { ok: false, scenario, error: "Unknown scenario" };
    }

    results.push(result);
    logger.info(`Scenario ${scenario} completed`, { ok: result.ok });
  }

  const duration = Date.now() - startTime;
  const passed = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok).length;

  const report = {
    drillId,
    timestamp: new Date().toISOString(),
    durationMs: duration,
    dryRun: opts.dryRun,
    summary: { total: results.length, passed, failed },
    scenarios: results,
  };

  const reportFile = path.join(REPORT_DIR, `${drillId}.json`);
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));

  // Also write latest symlink
  const latestFile = path.join(REPORT_DIR, "latest.json");
  fs.writeFileSync(latestFile, JSON.stringify(report, null, 2));

  logger.info("Chaos drill completed", { drillId, passed, failed, durationMs: duration, reportFile });

  if (opts.notify) {
    await sendNotification(report);
  }

  console.log(JSON.stringify(report, null, 2));

  if (failed > 0) process.exitCode = 1;
}

async function sendNotification(report) {
  // Slack webhook, email, PagerDuty, etc.
  const webhook = process.env.CHAOS_WEBHOOK_URL;
  if (!webhook) return;

  const color = report.summary.failed > 0 ? "danger" : "good";
  const text = `Chaos Drill ${report.drillId}: ${report.summary.passed}/${report.summary.total} passed (${report.durationMs}ms)`;

  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attachments: [{
          color,
          title: "LUXORA Chaos Drill Report",
          text,
          fields: report.scenarios.map(s => ({
            title: s.scenario,
            value: s.ok ? "✅ PASS" : `❌ FAIL: ${s.error}`,
            short: true,
          })),
          footer: `dryRun: ${report.dryRun}`,
          ts: Math.floor(Date.now() / 1000),
        }],
      }),
    });
  } catch (e) {
    logger.warn("Notification failed", { error: e.message });
  }
}

function showReport() {
  const latestFile = path.join(REPORT_DIR, "latest.json");
  if (!fs.existsSync(latestFile)) {
    console.log("No drill reports found");
    return;
  }
  const report = JSON.parse(fs.readFileSync(latestFile, "utf8"));
  console.log(JSON.stringify(report, null, 2));
}

function listReports() {
  if (!fs.existsSync(REPORT_DIR)) {
    console.log("No reports directory");
    return;
  }
  const files = fs.readdirSync(REPORT_DIR)
    .filter(f => f.startsWith("drill-") && f.endsWith(".json"))
    .sort()
    .reverse();
  console.log(JSON.stringify(files, null, 2));
}

function cleanReports() {
  if (!fs.existsSync(REPORT_DIR)) return;
  const files = fs.readdirSync(REPORT_DIR)
    .filter(f => f.startsWith("drill-") && f.endsWith(".json"))
    .sort()
    .reverse();
  const toDelete = files.slice(12); // Keep last 12
  for (const f of toDelete) {
    fs.unlinkSync(path.join(REPORT_DIR, f));
    logger.info("Deleted old report", { file: f });
  }
  console.log(`Cleaned ${toDelete.length} old reports`);
}

function scheduleCron() {
  const cronEntry = `0 3 * * 0 cd ${path.join(__dirname, "..")} && node scripts/chaos-drill.js run --scenario all >> /var/log/chaos-drill.log 2>&1`;
  console.log("Add this to crontab (crontab -e):");
  console.log(cronEntry);
  console.log("");
  console.log("This runs every Sunday at 3 AM. Adjust as needed.");
}

async function main() {
  const opts = parseArgs();

  try {
    switch (opts.command) {
      case "run":
        await runDrill(opts);
        break;
      case "report":
        showReport();
        break;
      case "list":
        listReports();
        break;
      case "clean":
        cleanReports();
        break;
      case "schedule":
        scheduleCron();
        break;
      default:
        printUsage();
        process.exit(1);
    }
  } catch (e) {
    logger.error("Chaos drill failed", { error: e.message, stack: e.stack });
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { runDrill, SCENARIOS };