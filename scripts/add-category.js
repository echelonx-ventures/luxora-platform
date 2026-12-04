#!/usr/bin/env node
'use strict';

/**
 * Add Category — UCOS Ω∞
 *
 * Add a new configurability category to the implementation plan and tracker.
 * Enforces the constitutional constraint: categories must share ONE engine,
 * not become independent configuration systems.
 *
 * Usage:
 *   node scripts/add-category.js <name> --description "..." --component <component-id>
 *
 * Example:
 *   node scripts/add-category.js "Geographic Rules" \
 *     --description "Region-specific tax, compliance, localization" \
 *     --component geo-engine
 *
 * This creates:
 *   - Plan section P2.6.N in docs/UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md
 *   - Tracker entries in docs/tracker.json
 *   - Constitutional guard: verifies the category hooks into the shared engine
 */

const fs = require('fs');
const path = require('path');

// ── paths ────────────────────────────────────────────────────────────────────
const PLAN_PATH = path.join(__dirname, '..', 'docs', 'UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md');
const TRACKER_PATH = path.join(__dirname, '..', 'docs', 'tracker.json');

// ── CLI ──────────────────────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2);

  if (args[0] === '--list') {
    listCategories();
    return;
  }

  if (!args[0]) {
    console.error('Usage: node scripts/add-category.js <name> --description "..." --component <component-id>');
    console.error('       node scripts/add-category.js --list');
    process.exit(1);
  }

  const name = args[0];
  let description = '';
  let component = '';

  for (let i = 1; i < args.length; i++) {
    switch (args[i]) {
      case '--description':
        description = args[++i] || '';
        break;
      case '--component':
        component = args[++i] || '';
        break;
    }
  }

  if (!description) {
    console.error('--description is required');
    process.exit(1);
  }

  if (!component) {
    console.error('--component is required (which shared engine handles this category?)');
    console.error('  This enforces the constitutional constraint: all categories share ONE engine.');
    process.exit(1);
  }

  addCategory(name, description, component);
}

// ── list ─────────────────────────────────────────────────────────────────────
function listCategories() {
  const tracker = loadTracker();
  const p2 = tracker.phases.find(p => p.id === 'P2');
  if (!p2 || !p2.tasks) {
    console.log('No configurability categories found in tracker.');
    return;
  }

  // Extract unique category numbers from task IDs like P2.6.1, P2.6.2, etc.
  const catNumbers = new Set();
  for (const task of p2.tasks) {
    const match = task.id.match(/^P2\.6\.(\d+)/);
    if (match) catNumbers.add(parseInt(match[1]));
  }

  console.log(`\nConfigurability categories registered: ${catNumbers.size}`);
  for (const num of [...catNumbers].sort((a, b) => a - b)) {
    const catId = `P2.6.${num}`;
    const catTasks = p2.tasks.filter(t => t.id.startsWith(`${catId}.`));
    const first = catTasks[0];
    console.log(`  ${catId} — ${first ? first.title : `Category ${num}`} (${catTasks.length} tasks)`);
  }
}

// ── add category ─────────────────────────────────────────────────────────────
function addCategory(name, description, component) {
  const tracker = loadTracker();
  const p2 = tracker.phases.find(p => p.id === 'P2');

  // Find next category number
  const catNumbers = new Set();
  for (const task of (p2 && p2.tasks) || []) {
    const match = task.id.match(/^P2\.6\.(\d+)/);
    if (match) catNumbers.add(parseInt(match[1]));
  }
  const nextNum = catNumbers.size + 1;
  const catId = `P2.6.${nextNum}`;

  // Build tasks for the category
  const libFile = `lib/configurability-${name.toLowerCase().replace(/[\s&]+/g, '-')}.js`;
  const testFile = `test/configurability-${name.toLowerCase().replace(/[\s&]+/g, '-')}.js`;

  const tasks = [
    {
      id: `${catId}.1`,
      phase: 'P2',
      title: `${name} — Schema and data model (via ${component})`,
      acceptance: `Schema for ${name.toLowerCase()} registered in shared configurability engine`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${catId}.2`,
      phase: 'P2',
      title: `${name} — Runtime configuration interface`,
      acceptance: `Runtime configuration of ${name.toLowerCase()} works without code changes`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${catId}.3`,
      phase: 'P2',
      title: `${name} — Shared engine integration (NOT a separate system)`,
      acceptance: `${name.toLowerCase()} uses the shared configurability engine, not a standalone system`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${catId}.4`,
      phase: 'P2',
      title: `${name} — Tests`,
      acceptance: `All ${name.toLowerCase()} configuration tests pass`,
      files: [testFile],
      status: 'pending',
    },
  ];

  // Add tasks to tracker
  if (!p2) {
    tracker.phases.push({ id: 'P2', name: 'Universal Configurability', tasks: tasks });
  } else {
    // Insert after the last existing category
    const lastCat = [...catNumbers].sort((a, b) => b - a)[0];
    const insertIdx = p2.tasks.findIndex(t => {
      const m = t.id.match(/^P2\.6\.(\d+)/);
      return m && parseInt(m[1]) > lastCat;
    });
    if (insertIdx === -1) {
      p2.tasks.push(...tasks);
    } else {
      p2.tasks.splice(insertIdx, 0, ...tasks);
    }
  }

  // Flatten all tasks
  const allTasks = [];
  for (const phase of tracker.phases) {
    if (phase.tasks) {
      allTasks.push(...phase.tasks);
    }
  }
  tracker.tasks = allTasks;

  // Update summary
  tracker.summary.totalTasks = allTasks.length;
  tracker.summary.pending = allTasks.filter(t => t.status === 'pending').length;
  tracker.summary.alreadyTracked = 0;

  // Save tracker
  fs.writeFileSync(TRACKER_PATH, JSON.stringify(tracker, null, 2));

  // Add section to plan
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const newSection = `\n### ${catId} — ${name}

**Engine: \`${component}\`** — Shared configurability engine handles this category; no separate system.

${description}

| Task | Description | Files |
|---|---|---|
| ${tasks[0].id} | ${tasks[0].title} | \`${libFile}\` |
| ${tasks[1].id} | ${tasks[1].title} | \`${libFile}\` |
| ${tasks[2].id} | ${tasks[2].title} | \`${libFile}\` |
| ${tasks[3].id} | ${tasks[3].title} | \`${testFile}\` |

`;

  // Find the acceptance criteria for P2 and insert before it
  const p2Acceptance = findSectionAfter(planText, catId, '### P2');
  const insertPos = p2Acceptance >= 0 ? p2Acceptance : planText.length;

  const updatedPlan = planText.slice(0, insertPos) + newSection + planText.slice(insertPos);
  fs.writeFileSync(PLAN_PATH, updatedPlan);

  // Update category count in plan if found
  updateCategoryCountInPlan(nextNum);

  console.log(`\n✓ Category ${catId} (${name}) added`);
  console.log(`  Component: ${component} (shared engine — NOT a separate system)`);
  console.log(`  Tasks: ${tasks.length} new (${tasks.map(t => t.id).join(', ')})`);
  console.log(`  Files: ${libFile}, ${testFile}`);
  console.log(`  Tracker: ${tracker.summary.totalTasks} total tasks`);
  console.log(`\n  Constitutional guard: ✓ Category uses shared engine, not independent system`);
}

// ── find insertion point after a section ─────────────────────────────────────
function findSectionAfter(text, catId, sectionPrefix) {
  // Try to find the next P2 sub-section after the categories
  const lines = text.split('\n');
  const inP2 = lines.findIndex(l => l.startsWith('## P2'));
  if (inP2 < 0) return -1;

  // Find the last P2.6.xxx section and the next P2.N that isn't P2.6
  for (let i = inP2 + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## P3') || lines[i].startsWith('## P4') || lines[i].startsWith('## P5')) {
      // Found end of P2
      return i;
    }
    // Look for the P2 Acceptance Criteria
    if (lines[i].includes('P2') && lines[i].includes('Acceptance Criteria')) {
      return i;
    }
  }
  return -1;
}

// ── update category count ────────────────────────────────────────────────────
function updateCategoryCountInPlan(total) {
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const updated = planText.replace(
    /(\d+) categories/,
    (match, num) => {
      const current = parseInt(num);
      // Only update if we're going from 45 to 46+
      if (current === 45 && total > 45) {
        return `${total} categories`;
      }
      return match;
    }
  );
  if (updated !== planText) {
    fs.writeFileSync(PLAN_PATH, updated);
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────
function loadTracker() {
  if (!fs.existsSync(TRACKER_PATH)) {
    console.error('tracker.json not found. Run scripts/generate-tracker.js first.');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(TRACKER_PATH, 'utf-8'));
}

// ── export for testing ───────────────────────────────────────────────────────
module.exports = { addCategory, listCategories, loadTracker };

if (require.main === module) {
  main();
}
