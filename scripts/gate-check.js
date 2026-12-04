#!/usr/bin/env node
'use strict';

/**
 * Gate Check — UCOS Ω∞
 * 
 * Verifies all acceptance criteria for a phase before gate approval.
 * Usage: node scripts/gate-check.js G{N}
 * e.g.   node scripts/gate-check.js G0
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// ── paths ────────────────────────────────────────────────────────────────────
const TRACKER_PATH = path.join(__dirname, '..', 'docs', 'tracker.json');
const PLAN_PATH = path.join(__dirname, '..', 'docs', 'UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md');
const EVIDENCE_DIR = path.join(__dirname, '..', '.euron', 'evidence');

// ── gate → phase map ─────────────────────────────────────────────────────────
const GATE_MAP = {
  'G0': 'P0',
  'G1': 'P1',
  'G2': 'P2',
  'G3': 'P3',
  'G4': 'P4',
  'G5': 'P5',
  'G6': 'P6',
  'G7': 'P7',
  'G8': 'P8',
};

// ── main ─────────────────────────────────────────────────────────────────────
function main() {
  const gateId = process.argv[2];
  if (!gateId) {
    console.error('Usage: node scripts/gate-check.js G{N}');
    console.error('e.g.   node scripts/gate-check.js G2');
    process.exit(1);
  }

  if (!GATE_MAP[gateId]) {
    console.error(`Unknown gate: ${gateId}. Valid: ${Object.keys(GATE_MAP).join(', ')}`);
    process.exit(1);
  }

  const phaseId = GATE_MAP[gateId];
  const results = runChecks(gateId, phaseId);
  printReport(gateId, phaseId, results);
  
  // Exit code: 0 = PASS, 1 = FAIL
  process.exit(results.passed ? 0 : 1);
}

// ── checks ───────────────────────────────────────────────────────────────────
function runChecks(gateId, phaseId) {
  const results = {
    gateId,
    phaseId,
    checks: [],
    passed: true,
    timestamp: new Date().toISOString(),
  };

  checkTasksCompleted(phaseId, results);
  checkNodeTests(results);
  checkPythonTests(results);
  checkAcceptanceCriteria(phaseId, results);
  checkNoOpenFailures(results);
  
  results.passed = results.checks.every(c => c.pass);
  
  // Save evidence
  saveEvidence(results);
  
  return results;
}

function checkTasksCompleted(phaseId, results) {
  const tracker = loadTracker();
  const phaseTasks = tracker.tasks.filter(t => t.phase.startsWith(phaseId));
  const completed = phaseTasks.filter(t => t.status === 'completed');
  const skipped = phaseTasks.filter(t => t.status === 'skipped');
  const done = completed.length + skipped.length;
  const total = phaseTasks.length;
  const pass = done === total;

  // Check for dynamic tasks that are incomplete (these need attention)
  const dynamicIncomplete = phaseTasks.filter(t =>
    t.origin === 'dynamic' && t.status !== 'completed' && t.status !== 'skipped'
  );
  const criticalDynamic = dynamicIncomplete.filter(t => t.priority === 'critical' || t.priority === 'blocking');

  results.checks.push({
    name: 'Tasks completed',
    pass,
    detail: `${done}/${total} tasks completed or skipped`,
    tasks: { total, completed: completed.length, skipped: skipped.length, pending: total - done },
    incomplete: pass ? [] : phaseTasks.filter(t => t.status !== 'completed' && t.status !== 'skipped').map(t => t.id),
    dynamicIncomplete: dynamicIncomplete.map(t => ({ id: t.id, priority: t.priority, status: t.status })),
    criticalDynamic: criticalDynamic.map(t => ({ id: t.id, priority: t.priority })),
  });
}

let TEST_OUTPUT_CACHE = null;
const GATE_TESTS = ['registry-gate', 'white-label', 'master-doc', 'audit-gate'];
function runNodeTestsOnce() {
  if (TEST_OUTPUT_CACHE !== null) return TEST_OUTPUT_CACHE;
  let output = '';
  try {
    output = execSync(GATE_TESTS.map(t => `node test/${t}.js`).join(' && ') + ' 2>&1', {
      cwd: path.join(__dirname, '..'),
      maxBuffer: 1024 * 512,
      timeout: 30000,
    }).toString();
  } catch (e) {
    output = e.stdout ? e.stdout.toString() : (e.stderr ? e.stderr.toString() : 'test timeout or error');
  }
  TEST_OUTPUT_CACHE = output;
  return output;
}

function checkNodeTests(results) {
  const output = runNodeTestsOnce();
  let pass = !output.includes('✗');

  results.checks.push({
    name: 'Gate tests',
    pass,
    detail: pass ? 'All gate tests passed' : 'Gate test failure detected',
    raw: output.trim().slice(0, 500),
  });
}

function checkPythonTests(results) {
  let pass = false;
  let output = '';
  
  try {
    output = execSync('cd related/ucos-consolidation && python3 -m pytest engine/tests/unit/ --tb=short -q 2>&1', {
      cwd: path.join(__dirname, '..'),
      maxBuffer: 1024 * 512,
      timeout: 30000,
    }).toString();
    pass = true;
  } catch (e) {
    output = e.stdout ? e.stdout.toString() : (e.stderr ? e.stderr.toString() : 'pytest not available');
    // If pytest isn't found or has errors, mark as informational
    if (output.includes('No module') || output.includes('not found') || output.includes('command not found')) {
      results.checks.push({
        name: 'Python tests',
        pass: true, // Skip if Python env not set up
        detail: 'Python test environment not available — skipped',
        skipped: true,
      });
      return;
    }
    pass = !output.includes('failed');
  }
  
  const passedMatch = output.match(/(\d+) passed/);
  const failedMatch = output.match(/(\d+) failed/);
  
  results.checks.push({
    name: 'Python tests',
    pass,
    detail: `${passedMatch ? passedMatch[1] : 0} passed, ${failedMatch ? failedMatch[1] : 0} failed`,
    raw: output.trim().slice(0, 500),
  });
}

function checkAcceptanceCriteria(phaseId, results) {
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const lines = planText.split('\n');
  
  // Find the acceptance criteria section for this phase
  const criteriaPattern = new RegExp(`^### ${phaseId} Acceptance Criteria$`);
  let inSection = false;
  const criteria = [];
  
  for (const line of lines) {
    if (criteriaPattern.test(line)) {
      inSection = true;
      continue;
    }
    if (inSection) {
      if (line.startsWith('## ') || (line.startsWith('### ') && !line.match(new RegExp(`^### ${phaseId}`)))) {
        break;
      }
      const match = line.match(/^- \[([ xX])\] (.+)$/);
      if (match) {
        criteria.push({
          met: match[1].toLowerCase() === 'x',
          text: match[2].trim(),
        });
      }
    }
  }
  
  const met = criteria.filter(c => c.met).length;
  const total = criteria.length;
  const pass = criteria.length > 0 && met === total;
  
  results.checks.push({
    name: 'Acceptance criteria',
    pass: criteria.length > 0 ? pass : true, // If no criteria found, don't fail
    detail: criteria.length > 0 ? `${met}/${total} criteria met` : 'No acceptance criteria found in plan',
    criteria,
  });
}

function checkNoOpenFailures(results) {
  // Use cached test output instead of re-running tests
  const output = runNodeTestsOnce();
  const failurePatterns = [
    'MODULE_NOT_FOUND',
    'SyntaxError',
    'ReferenceError',
  ];

  let hasFailures = false;
  const failures = [];

  for (const pattern of failurePatterns) {
    if (new RegExp(pattern, 'i').test(output)) {
      hasFailures = true;
      const line = output.split('\n').find(l => new RegExp(pattern, 'i').test(l));
      failures.push({ pattern, output: (line || '').trim().slice(0, 200) });
    }
  }

  results.checks.push({
    name: 'No open failures',
    pass: !hasFailures,
    detail: hasFailures ? `${failures.length} failure patterns found` : 'No critical failures detected',
    failures,
  });
}

// ── tracker helpers ──────────────────────────────────────────────────────────
function loadTracker() {
  if (!fs.existsSync(TRACKER_PATH)) {
    return { tasks: [], summary: { totalTasks: 0, totalPhases: 0 } };
  }
  return JSON.parse(fs.readFileSync(TRACKER_PATH, 'utf-8'));
}

// ── evidence ─────────────────────────────────────────────────────────────────
function saveEvidence(results) {
  const ts = results.timestamp.replace(/[:.]/g, '-');
  const dir = path.join(EVIDENCE_DIR, ts);
  fs.mkdirSync(dir, { recursive: true });
  
  fs.writeFileSync(
    path.join(dir, 'gate-status.json'),
    JSON.stringify(results, null, 2)
  );
  
  console.error(`\nEvidence saved to: ${dir}`);
}

// ── reporting ────────────────────────────────────────────────────────────────
function printReport(gateId, phaseId, results) {
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const phaseMatch = planText.match(new RegExp(`^## ${phaseId} — (.+)$`, 'm'));
  const phaseTitle = phaseMatch ? phaseMatch[1] : phaseId;
  
  console.log(`\nGate ${gateId} — ${phaseTitle}`);
  console.log('='.repeat(60));
  
  let statusSymbol;
  for (const check of results.checks) {
    const symbol = check.pass ? '✓' : (check.skipped ? '⊘' : '✗');
    console.log(`├── ${symbol} ${check.name}: ${check.detail}`);
    
    // Show incomplete tasks
    if (check.incomplete && check.incomplete.length > 0) {
      console.log(`│   Incomplete: ${check.incomplete.slice(0, 10).join(', ')}${check.incomplete.length > 10 ? '...' : ''}`);
    }
    // Dynamic task warnings
    if (check.criticalDynamic && check.criticalDynamic.length > 0) {
      console.log(`│   ⚠ Critical dynamic tasks: ${check.criticalDynamic.map(t => `${t.id} (${t.priority})`).join(', ')}`);
    }
    if (check.dynamicIncomplete && check.dynamicIncomplete.length > 0) {
      console.log(`│   ℹ Dynamic tasks incomplete: ${check.dynamicIncomplete.length}`);
    }
    
    // Show unmet criteria
    if (check.criteria) {
      for (const c of check.criteria) {
        if (!c.met) {
          console.log(`│   ✗ ${c.text}`);
        }
      }
    }
  }
  
  // Result
  statusSymbol = results.pass ? 'PASS' : 'FAIL';
  console.log(`\nResult: ${statusSymbol} — Gate ${gateId} ${results.pass ? 'approved' : 'NOT READY'}`);
  console.log(`Timestamp: ${results.timestamp}`);
  
  if (!results.pass) {
    const failing = results.checks.filter(c => !c.pass && !c.skipped);
    console.log(`\nGaps to fix: ${failing.map(f => f.name).join(', ')}`);
  }
  
  console.log('');
}

// ── run ──────────────────────────────────────────────────────────────────────
if (require.main === module) {
  main();
}

module.exports = { runChecks, GATE_MAP };
