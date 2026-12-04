#!/usr/bin/env node
// scripts/implementation-tracker.js
// Reads docs/IMPLEMENTATION-PLAN.md and reports phase-by-phase progress.
// Usage: node scripts/implementation-tracker.js

const fs = require('fs');
const path = require('path');

const planPath = path.join(__dirname, '..', 'docs', 'IMPLEMENTATION-PLAN.md');
const text = fs.readFileSync(planPath, 'utf8');

// Extract phase sections and their tasks
const phases = [
  { id: 'A', name: 'Fix Gates', pattern: /^A-[0-9]+/ },
  { id: 'B', name: 'Domain Extraction', pattern: /^B-[0-9]+/ },
  { id: 'C', name: 'Laws', pattern: /^C-[0-9]+/ },
  { id: 'D', name: 'Kernel + Domains', pattern: /^D-[0-9]+/ },
  { id: 'E', name: 'Coverage Matrix', pattern: /^E-[0-9]+/ },
  { id: 'F', name: 'Documentation', pattern: /^F-[0-9]+/ },
  { id: 'G', name: 'Operational End', pattern: /^G-[0-9]+/ },
  { id: 'H', name: 'Long Tail', pattern: /^H-[0-9]+/ },
  { id: 'I', name: 'Content Registries', pattern: /^I-[0-9]+/ },
  { id: 'J', name: 'Wallet Slices', pattern: /^J-[0-9]+/ },
  { id: 'K', name: 'Roadmap', pattern: /^K-[0-9]+/ },
];

const lines = text.split('\n');
const results = [];
let totalTasks = 0;
let totalDone = 0;

for (const phase of phases) {
  let taskCount = 0;
  let doneCount = 0;

  for (const line of lines) {
    // Match "| A-01 |" or similar — exact phase prefix at start of ID cell
    const idMatch = line.match(new RegExp('\\| ' + phase.id + '-[0-9]+\\b'));
    if (idMatch) {
      taskCount++;
      if (line.includes('✅')) {
        doneCount++;
      }
    }
  }

  totalTasks += taskCount;
  totalDone += doneCount;
  const pct = taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0;
  results.push({ ...phase, count: taskCount, done: doneCount, pct });
}

console.log('═'.repeat(70));
console.log('  IMPLEMENTATION TRACKER — ' + new Date().toISOString().slice(0, 10));
console.log('═'.repeat(70));
console.log();

for (const r of results) {
  const bar = buildBar(r.pct, 20);
  console.log(`  Phase ${r.id}: ${r.name.padEnd(20)} |${bar}| ${String(r.done).padStart(2)}/${String(r.count).padStart(2)} (${r.pct}%)`);
}

console.log();
console.log('═'.repeat(70));
const totalPct = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;
const totalBar = buildBar(totalPct, 40);
console.log(`  TOTAL                     |${totalBar}| ${String(totalDone).padStart(3)}/${String(totalTasks).padStart(3)} (${totalPct}%)`);
console.log('═'.repeat(70));

// Domain coverage summary
console.log();
console.log('  DOMAIN COVERAGE (from _registry/business-domains.json):');
try {
  const domains = require(path.join(__dirname, '..', '_registry', 'business-domains.json'));
  const doms = domains.domains || [];
  let completeDomains = 0;
  let partialDomains = 0;

  for (const d of doms) {
    const hasFiles = (d.owns?.files || []).length > 0;
    const hasTables = (d.owns?.tables || []).length > 0;
    const hasRoutes = (d.owns?.routes || []).length > 0;
    const hasScreens = (d.owns?.screens || []).length > 0;
    const hasMachines = (d.owns?.machines || []).length > 0;
    const hasCaps = (d.owns?.capabilities || []).length > 0;

    const present = [hasFiles, hasTables, hasRoutes, hasScreens, hasMachines, hasCaps].filter(Boolean).length;
    if (present === 6) completeDomains++;
    else if (present > 0) partialDomains++;
  }

  console.log(`    Complete (6/6 artifact types): ${completeDomains}/${doms.length}`);
  console.log(`    Partial: ${partialDomains}/${doms.length}`);
  console.log(`    Empty: ${doms.length - completeDomains - partialDomains}/${doms.length}`);
} catch (e) {
  console.log('    (could not read business-domains.json)');
}

// Gate status summary
console.log();
console.log('  GATE STATUS:');
try {
  console.log('    Domain map:      ' + checkGate(() => {
      const { execSync } = require('child_process');
      execSync('node test/domain-map.js', { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
      return true;
    }) + '');
  console.log('    Audit gate:      ' + checkGate(() => {
      const { execSync } = require('child_process');
      execSync('node test/audit-gate.js', { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
      return true;
    }) + '');
  console.log('    Syntax check:    ' + checkGate(() => {
      const { execSync } = require('child_process');
      execSync('node --check server.js', { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
      return true;
    }) + '');
} catch (e) {
  console.log('    (could not run gates)');
}

console.log();

function buildBar(pct, width) {
  const filled = Math.round((pct / 100) * width);
  const empty = width - filled;
  return '█'.repeat(filled) + '░'.repeat(empty);
}

function checkGate(fn) {
  try {
    fn();
    return '✅';
  } catch (e) {
    return '❌';
  }
}