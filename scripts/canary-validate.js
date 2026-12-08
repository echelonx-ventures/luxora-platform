#!/usr/bin/env node
/* LUXORA Platform — Canary validation script.
   Compares canary vs baseline metrics and exits with code 1 if thresholds exceeded. */

"use strict";

const http = require("node:http");
const https = require("node:https");
const { URL } = require("node:url");

const args = require("node:process").argv.slice(2);
const opts = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith("--")) {
    const key = args[i].slice(2);
    opts[key] = args[i + 1];
    i++;
  }
}

const {
  "canary-url": canaryUrl = "https://canary.luxora.example.com",
  "baseline-url": baselineUrl = "https://api.luxora.example.com",
  "threshold-error-rate": thresholdErrorRate = 0.01,
  "threshold-latency-p99": thresholdLatencyP99 = 500,
  duration = 300
} = opts;

const THRESHOLD_ERROR_RATE = parseFloat(thresholdErrorRate);
const THRESHOLD_LATENCY_P99 = parseInt(thresholdLatencyP99, 10);
const DURATION_MS = parseInt(duration, 10) * 1000;

const ENDPOINTS = [
  "/health",
  "/api/v1/status",
  "/api/v1/tenants",
  "/api/v1/stores",
  "/api/v1/products"
];

async function fetchJson(url, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const req = client.request({
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "GET",
      timeout,
      headers: { "User-Agent": "luxora-canary-validator/1.0" }
    }, res => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        resolve({ status: res.statusCode, data });
      });
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.end();
  });
}

async function measureEndpoint(baseUrl, endpoint) {
  const start = Date.now();
  try {
    const res = await fetchJson(baseUrl + endpoint);
    const latency = Date.now() - start;
    return { ok: res.status >= 200 && res.status < 400, latency, status: res.status };
  } catch (e) {
    return { ok: false, latency: Date.now() - start, error: e.message };
  }
}

async function runValidation() {
  console.log(`[canary] Starting validation for ${DURATION_MS/1000}s`);
  console.log(`[canary] Canary: ${canaryUrl}`);
  console.log(`[canary] Baseline: ${baselineUrl}`);
  console.log(`[canary] Thresholds: error_rate<${THRESHOLD_ERROR_RATE}, p99_latency<${THRESHOLD_LATENCY_P99}ms`);

  const canaryResults = { requests: 0, errors: 0, latencies: [] };
  const baselineResults = { requests: 0, errors: 0, latencies: [] };

  const startTime = Date.now();
  let iteration = 0;

  while (Date.now() - startTime < DURATION_MS) {
    iteration++;
    const promises = [];

    for (const ep of ENDPOINTS) {
      promises.push(measureEndpoint(canaryUrl, ep).then(r => {
        canaryResults.requests++;
        if (!r.ok) canaryResults.errors++;
        else canaryResults.latencies.push(r.latency);
      }));
      promises.push(measureEndpoint(baselineUrl, ep).then(r => {
        baselineResults.requests++;
        if (!r.ok) baselineResults.errors++;
        else baselineResults.latencies.push(r.latency);
      }));
    }

    await Promise.all(promises);

    // Progress
    if (iteration % 10 === 0) {
      const canaryErrorRate = canaryResults.errors / canaryResults.requests;
      const canaryP99 = percentile(canaryResults.latencies, 99);
      console.log(`[canary] Iteration ${iteration}: canary_err=${(canaryErrorRate*100).toFixed(2)}% p99=${canaryP99}ms`);
    }

    await new Promise(r => setTimeout(r, 2000)); // 2s between batches
  }

  // Final metrics
  const canaryErrorRate = canaryResults.errors / canaryResults.requests;
  const baselineErrorRate = baselineResults.errors / baselineResults.requests;
  const canaryP99 = percentile(canaryResults.latencies, 99);
  const baselineP99 = percentile(baselineResults.latencies, 99);

  console.log("\n[canary] ===== FINAL RESULTS =====");
  console.log(`[canary] Canary:  requests=${canaryResults.requests} errors=${canaryResults.errors} error_rate=${(canaryErrorRate*100).toFixed(2)}% p99=${canaryP99}ms`);
  console.log(`[canary] Baseline: requests=${baselineResults.requests} errors=${baselineResults.errors} error_rate=${(baselineErrorRate*100).toFixed(2)}% p99=${baselineP99}ms`);

  // Check thresholds
  let healthy = true;

  if (canaryErrorRate > THRESHOLD_ERROR_RATE) {
    console.log(`[canary] ❌ FAIL: Canary error rate ${(canaryErrorRate*100).toFixed(2)}% exceeds threshold ${(THRESHOLD_ERROR_RATE*100).toFixed(2)}%`);
    healthy = false;
  } else {
    console.log(`[canary] ✅ PASS: Canary error rate ${(canaryErrorRate*100).toFixed(2)}% within threshold`);
  }

  if (canaryP99 > THRESHOLD_LATENCY_P99) {
    console.log(`[canary] ❌ FAIL: Canary p99 latency ${canaryP99}ms exceeds threshold ${THRESHOLD_LATENCY_P99}ms`);
    healthy = false;
  } else {
    console.log(`[canary] ✅ PASS: Canary p99 latency ${canaryP99}ms within threshold`);
  }

  // Also check relative to baseline (canary shouldn't be significantly worse)
  if (canaryErrorRate > baselineErrorRate * 2 && baselineErrorRate > 0) {
    console.log(`[canary] ⚠️ WARN: Canary error rate ${(canaryErrorRate*100).toFixed(2)}% is 2x baseline ${(baselineErrorRate*100).toFixed(2)}%`);
  }

  if (canaryP99 > baselineP99 * 1.5 && baselineP99 > 0) {
    console.log(`[canary] ⚠️ WARN: Canary p99 ${canaryP99}ms is 1.5x baseline ${baselineP99}ms`);
  }

  if (!healthy) {
    console.log("\n[canary] Validation FAILED");
    process.exit(1);
  }

  console.log("\n[canary] Validation PASSED");
  process.exit(0);
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.ceil(p / 100 * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

runValidation().catch(e => {
  console.error("[canary] Fatal error:", e);
  process.exit(1);
});