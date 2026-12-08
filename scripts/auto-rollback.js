#!/usr/bin/env node
/**
 * ============================== AUTO-ROLLBACK ON ERROR BUDGET BURN ==============================
 * Monitors Prometheus alerts and automatically rolls back deployments when error budgets are exhausted.
 * Integrates with the canary deployment workflow for progressive rollout protection.
 */

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const logger = require("../lib/logger.js");

const PROMETHEUS_URL = process.env.PROMETHEUS_URL || "http://localhost:9090";
const ALERTMANAGER_URL = process.env.ALERTMANAGER_URL || "http://localhost:9093";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GITHUB_REPO = process.env.GITHUB_REPOSITORY || "echelonx-ventures/luxora";
const ROLLBACK_WORKFLOW = process.env.ROLLBACK_WORKFLOW || "rollback.yml";
const CHECK_INTERVAL = parseInt(process.env.ROLLBACK_CHECK_INTERVAL || "60000", 10); // 1 minute
const ERROR_BUDGET_WINDOW = process.env.ERROR_BUDGET_WINDOW || "1h";

// Error budget thresholds (configurable via environment)
const THRESHOLDS = {
  // Latency: p99 > 500ms for more than 5% of requests in window
  latency: {
    query: 'histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket{job="luxora"}[5m])) by (le, handler)) > 0.5',
    threshold: 0.05, // 5% of requests
    window: "5m",
  },
  // Error rate: > 1% error rate in window
  errorRate: {
    query: 'sum(rate(http_requests_total{job="luxora",status=~"5.."}[5m])) / sum(rate(http_requests_total{job="luxora"}[5m])) > 0.01',
    threshold: 0.01,
    window: "5m",
  },
  // Saturation: CPU > 80% or Memory > 85%
  saturation: {
    cpuQuery: 'avg(rate(container_cpu_usage_seconds_total{container="luxora"}[5m])) / avg(container_spec_cpu_quota{container="luxora"} / container_spec_cpu_period{container="luxora"}) > 0.8',
    memQuery: 'container_memory_usage_bytes{container="luxora"} / container_spec_memory_limit_bytes{container="luxora"} > 0.85',
    threshold: 0.01,
    window: "5m",
  },
  // Wallet drift: any drift detected
  walletDrift: {
    query: 'sum(wallet_drift_total{job="luxora"}) by (tenant, currency) > 0',
    threshold: 0,
    window: "1m",
  },
  // AuthZ violations: any tenant isolation violations
  authzViolations: {
    query: 'sum(rate(authz_tenant_violations_total{job="luxora"}[5m])) > 0',
    threshold: 0,
    window: "5m",
  },
};

let _monitoring = false;
let _lastRollback = 0;
const ROLLBACK_COOLDOWN = 10 * 60 * 1000; // 10 minutes between rollbacks

async function queryPrometheus(query, time = null) {
  const url = new URL(`${PROMETHEUS_URL}/api/v1/query`);
  url.searchParams.append("query", query);
  if (time) url.searchParams.append("time", (time / 1000).toString());

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`Prometheus query failed: ${response.status}`);
  }
  const data = await response.json();
  return data.data?.result || [];
}

async function queryPrometheusRange(query, start, end, step = "1m") {
  const url = new URL(`${PROMETHEUS_URL}/api/v1/query_range`);
  url.searchParams.append("query", query);
  url.searchParams.append("start", (start / 1000).toString());
  url.searchParams.append("end", (end / 1000).toString());
  url.searchParams.append("step", step);

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`Prometheus range query failed: ${response.status}`);
  }
  const data = await response.json();
  return data.data?.result || [];
}

async function checkErrorBudgetBurn() {
  const now = Date.now();
  const windowStart = now - parseDuration(ERROR_BUDGET_WINDOW);
  const violations = [];

  // Check each threshold
  for (const [name, config] of Object.entries(THRESHOLDS)) {
    try {
      if (name === "saturation") {
        // Check both CPU and memory
        const cpuResults = await queryPrometheus(config.cpuQuery);
        const memResults = await queryPrometheus(config.memQuery);

        if (cpuResults.length > 0) {
          violations.push({ type: "saturation:cpu", value: cpuResults[0].value[1], query: config.cpuQuery });
        }
        if (memResults.length > 0) {
          violations.push({ type: "saturation:memory", value: memResults[0].value[1], query: config.memQuery });
        }
      } else {
        const results = await queryPrometheus(config.query);
        if (results.length > 0) {
          const value = parseFloat(results[0].value[1]);
          if (value > config.threshold) {
            violations.push({ type: name, value, threshold: config.threshold, query: config.query });
          }
        }
      }
    } catch (e) {
      logger.error("Error budget check failed", { type: name, error: e.message });
    }
  }

  return violations;
}

function parseDuration(str) {
  const match = str.match(/^(\d+)([smhd])$/);
  if (!match) return 3600000;
  const value = parseInt(match[1], 10);
  const unit = match[2];
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return value * (multipliers[unit] || 1);
}

async function getCurrentDeployment() {
  try {
    // Get the currently deployed version from GitHub deployments
    const response = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/deployments?environment=production&per_page=1`,
      { headers: { Authorization: `Bearer ${GITHUB_TOKEN}` } }
    );
    const deployments = await response.json();
    if (deployments.length > 0) {
      return deployments[0].sha;
    }
  } catch (e) {
    logger.error("Failed to get current deployment", { error: e.message });
  }
  return null;
}

async function triggerRollback(reason, violations) {
  const now = Date.now();
  if (now - _lastRollback < ROLLBACK_COOLDOWN) {
    logger.warn("Rollback cooldown active, skipping", {
      cooldownRemaining: ROLLBACK_COOLDOWN - (now - _lastRollback)
    });
    return false;
  }

  const currentSha = await getCurrentDeployment();
  if (!currentSha) {
    logger.error("Cannot determine current deployment for rollback");
    return false;
  }

  logger.warn("TRIGGERING AUTO-ROLLBACK", {
    reason,
    violations,
    currentSha,
    timestamp: new Date().toISOString()
  });

  try {
    // Trigger rollback workflow
    const response = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${ROLLBACK_WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${GITHUB_TOKEN}`,
          "Accept": "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: "main",
          inputs: {
            version: currentSha,
            environment: "production",
            reason: `Auto-rollback: ${reason}`,
            force: "true",
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Rollback workflow dispatch failed: ${response.status} ${error}`);
    }

    _lastRollback = now;

    // Log the rollback event
    logger.error("AUTO-ROLLBACK TRIGGERED", {
      sha: currentSha,
      reason,
      violations,
      workflow: ROLLBACK_WORKFLOW,
    });

    // Send alert to Alertmanager/PagerDuty
    await sendAlert({
      alertname: "AutoRollbackTriggered",
      severity: "critical",
      reason,
      violations: JSON.stringify(violations),
      sha: currentSha,
      timestamp: new Date().toISOString(),
    });

    return true;
  } catch (e) {
    logger.error("Failed to trigger rollback", { error: e.message });
    return false;
  }
}

async function sendAlert(alert) {
  try {
    await fetch(`${ALERTMANAGER_URL}/api/v2/alerts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([{
        ...alert,
        startsAt: new Date().toISOString(),
        generatorURL: `https://github.com/${GITHUB_REPO}/actions`,
      }]),
    });
  } catch (e) {
    logger.error("Failed to send alert", { error: e.message });
  }
}

async function checkAndRollback() {
  try {
    const violations = await checkErrorBudgetBurn();

    if (violations.length > 0) {
      logger.warn("Error budget violations detected", { violations });

      // Check if we're in a canary deployment (more sensitive)
      const isCanary = process.env.CANARY_DEPLOYMENT === "true";

      // For canary, rollback on any violation
      // For production, require multiple violations or critical ones
      const shouldRollback = isCanary || violations.some(v =>
        v.type === "walletDrift" || v.type === "authzViolations" || v.type === "saturation:cpu"
      );

      if (shouldRollback) {
        const reason = violations.map(v => `${v.type}:${v.value}`).join(", ");
        await triggerRollback(reason, violations);
      } else {
        logger.info("Violations detected but not rolling back (production mode)", { violations });
        // Send warning alert
        await sendAlert({
          alertname: "ErrorBudgetWarning",
          severity: "warning",
          violations: JSON.stringify(violations),
          timestamp: new Date().toISOString(),
        });
      }
    } else {
      logger.debug("Error budget healthy");
    }
  } catch (e) {
    logger.error("Check and rollback cycle failed", { error: e.message });
  }
}

async function startMonitoring() {
  if (_monitoring) return;
  _monitoring = true;

  logger.info("Starting auto-rollback monitor", {
    checkInterval: CHECK_INTERVAL,
    errorBudgetWindow: ERROR_BUDGET_WINDOW,
    thresholds: Object.keys(THRESHOLDS)
  });

  // Initial check
  await checkAndRollback();

  // Periodic checks
  const interval = setInterval(checkAndRollback, CHECK_INTERVAL);
  if (interval.unref) interval.unref();

  // Graceful shutdown
  process.on("SIGTERM", async () => {
    logger.info("Shutting down auto-rollback monitor...");
    clearInterval(interval);
    _monitoring = false;
    process.exit(0);
  });
}

// CLI commands
async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "monitor";

  switch (command) {
    case "check":
      const violations = await checkErrorBudgetBurn();
      console.log("Violations:", JSON.stringify(violations, null, 2));
      process.exit(violations.length > 0 ? 1 : 0);
    case "monitor":
      await startMonitoring();
      // Keep process alive
      await new Promise(() => {});
      break;
    case "test-rollback":
      await triggerRollback("Test rollback", [{ type: "test", value: 1 }]);
      break;
    default:
      console.log("Usage: node auto-rollback.js <command>");
      console.log("Commands:");
      console.log("  check        - Check error budgets once and exit");
      console.log("  monitor      - Start continuous monitoring");
      console.log("  test-rollback - Trigger a test rollback");
      process.exit(1);
  }
}

if (require.main === module) {
  main().catch(e => {
    logger.error("Auto-rollback failed", { error: e.message, stack: e.stack });
    process.exit(1);
  });
}

module.exports = { checkErrorBudgetBurn, triggerRollback, startMonitoring, THRESHOLDS };