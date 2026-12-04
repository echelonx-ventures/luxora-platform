#!/usr/bin/env node
'use strict';

/**
 * Add Requirement — UCOS Ω∞
 *
 * Inject a new task/requirement discovered during implementation into the plan
 * and tracker. Supports mid-phase additions that flow into the correct gate.
 *
 * Usage:
 *   node scripts/add-requirement.js <phase-id> --title "..." [--acceptance "..."] [--files "lib/x.js,test/x.js"]
 *
 * Example:
 *   node scripts/add-requirement.js P3 \
 *     --title "Webhook delivery retry with exponential backoff" \
 *     --acceptance "Retries survive 5 consecutive failures with backoff" \
 *     --files "lib/eventing.js,test/eventing.js"
 *
 * This creates:
 *   - A new task ID (e.g. P3.21) auto-assigned within the phase
 *   - Tracker entry with the right phase and status
 *   - Gate impact analysis (which gate this new task affects)
 *   - If the gate already passed: flags it for re-verification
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
    const phaseId = args[1];
    if (!phaseId) { console.error('--list requires a phase-id (e.g. P3)'); process.exit(1); }
    listRequirements(phaseId);
    return;
  }

  if (!args[0]) {
    console.error('Usage: node scripts/add-requirement.js <phase-id> --title "..." [--acceptance "..."] [--files "..."]');
    console.error('       node scripts/add-requirement.js --list <phase-id>');
    process.exit(1);
  }

  const phaseId = args[0];
  if (!/^[Pp]\d+$/.test(phaseId)) {
    console.error(`Phase ID must match P0-P8, got: ${phaseId}`);
    process.exit(1);
  }

  let title = '';
  let acceptance = 'Working with tests';
  let filesArg = '';
  let priority = 'normal'; // normal, critical, blocking

  for (let i = 1; i < args.length; i++) {
    switch (args[i]) {
      case '--title':
        title = args[++i] || '';
        break;
      case '--acceptance':
        acceptance = args[++i] || '';
        break;
      case '--files':
        filesArg = args[++i] || '';
        break;
      case '--priority':
        priority = args[++i] || 'normal';
        break;
    }
  }

  if (!title) {
    console.error('--title is required');
    process.exit(1);
  }

  addRequirement(phaseId.toUpperCase(), title, acceptance, filesArg, priority);
}

// ── add requirement ──────────────────────────────────────────────────────────
function addRequirement(phaseId, title, acceptance, filesArg, priority) {
  const tracker = loadTracker();
  const phase = tracker.phases.find(p => p.id === phaseId);

  if (!phase) {
    // Phase doesn't exist in tracker — create it
    phase.tasks = [];
    tracker.phases.push({ id: phaseId, name: phaseId, tasks: phase.tasks });
    console.log(`  Created new phase ${phaseId} in tracker`);
  }

  // Find next task number within this phase
  const existingIds = phase.tasks.map(t => t.id);
  const nextId = assignNextTaskId(phaseId, existingIds);

  const files = filesArg ? filesArg.split(',').map(f => f.trim()) : [];
  const task = {
    id: nextId,
    phase: phaseId,
    title,
    acceptance,
    files,
    status: 'pending',
    origin: 'dynamic', // marks it as discovered during implementation, not in the original plan
    addedAt: new Date().toISOString().split('T')[0],
    priority,
  };

  phase.tasks.push(task);

  // Flatten all tasks
  const allTasks = [];
  for (const ph of tracker.phases) {
    if (ph.tasks) {
      allTasks.push(...ph.tasks);
    }
  }
  tracker.tasks = allTasks;

  // Update summary
  tracker.summary.totalTasks = allTasks.length;
  tracker.summary.pending = allTasks.filter(t => t.status === 'pending').length;
  tracker.summary.alreadyTracked = 0;

  // Save tracker
  fs.writeFileSync(TRACKER_PATH, JSON.stringify(tracker, null, 2));

  // Add to plan
  addToPlan(phaseId, task);

  // Gate impact analysis
  const gateId = `G${phaseId.replace('P', '')}`;
  console.log(`\n✓ Requirement added: ${task.id}`);
  console.log(`  Phase: ${phaseId}`);
  console.log(`  Gate: ${gateId}`);
  console.log(`  Priority: ${priority}`);
  console.log(`  Origin: dynamic (discovered during implementation)`);
  console.log(`  Files: ${files.join(', ') || 'TBD'}`);
  console.log(`\n  Tracker: ${tracker.summary.totalTasks} total tasks`);

  // Check if gate already passed
  const evidenceDir = path.join(__dirname, '..', '.euron', 'evidence');
  const gateFiles = [];
  try {
    gateFiles.push(...fs.readdirSync(evidenceDir).filter(f => f.startsWith(gateId)));
  } catch (e) {
    // Directory doesn't exist yet
  }

  if (gateFiles.length > 0) {
    console.log(`\n  ⚠ Gate ${gateId} already had evidence (${gateFiles.length} file(s))`);
    console.log(`    This new requirement means the gate needs re-verification:`);
    console.log(`    node scripts/gate-check.js ${gateId}`);
  }

  console.log(`\n  Next: node scripts/track-progress.js --set ${task.id} in_progress`);
}

// ── assign next task ID ──────────────────────────────────────────────────────
function assignNextTaskId(phaseId, existingIds) {
  // Try to find the next sequential sub-number
  // e.g. P3 has P3.1 through P3.20 → next is P3.21
  const phasePrefix = phaseId + '.';
  let maxNum = 0;

  for (const id of existingIds) {
    if (id.startsWith(phasePrefix)) {
      const numPart = id.slice(phasePrefix.length);
      const num = parseInt(numPart);
      if (!isNaN(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }

  // If maxNum has decimals (e.g. 2.6.12), we need sub-numbering
  const maxId = existingIds.find(id => {
    if (!id.startsWith(phasePrefix)) return false;
    const numPart = id.slice(phasePrefix.length);
    return numPart === maxNum.toString();
  });

  if (maxId && maxId.includes('.' + maxNum + '.')) {
    // There are sub-tasks under maxNum, add under it
    const subMatch = maxId.match(/^(\..*)?(\d+)$/);
    const lastSub = parseInt(subMatch ? subMatch[2] : 0);
    return `${phasePrefix}${maxNum}.${lastSub + 1}`;
  }

  return `${phasePrefix}${maxNum + 1}`;
}

// ── add to plan ──────────────────────────────────────────────────────────────
function addToPlan(phaseId, task) {
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');

  // Find the phase section
  const phaseRegex = new RegExp(`^(## ${phaseId} — .+)$`, 'm');
  const phaseMatch = planText.match(phaseRegex);
  if (!phaseMatch) {
    // Append new phase section at end of relevant section
    const newSection = `\n## ${phaseId} — New requirements\n\n| Task | Description | Files | Origin |\n|---|---|---|---|\n| ${task.id} | ${task.title} | ${task.files.map(f => `\`${f}\``).join(', ') || 'TBD'} | dynamic |\n`;

    // Find the next phase to insert before
    const phaseNum = parseInt(phaseId.replace('P', ''));
    const nextPhase = `## P${phaseNum + 1}`;
    const nextIdx = planText.indexOf(nextPhase);

    if (nextIdx >= 0) {
      fs.writeFileSync(PLAN_PATH, planText.slice(0, nextIdx) + newSection + planText.slice(nextIdx));
    } else {
      fs.writeFileSync(PLAN_PATH, planText + newSection);
    }
    return;
  }

  // Find the last table in this phase or add a new "Dynamic requirements" subsection
  const sectionStart = planMatch.index;
  const phaseNum = parseInt(phaseId.replace('P', ''));
  const nextPhaseIdx = planText.indexOf(`## P${phaseNum + 1}`);
  const sectionEnd = nextPhaseIdx >= 0 ? nextPhaseIdx : planText.length;
  const sectionText = planText.slice(sectionStart, sectionEnd);

  const line = `| ${task.id} | ${task.title} | ${task.files.map(f => `\`${f}\``).join(', ') || 'TBD'} | dynamic |`;

  // Try to find an existing table in this section and append
  const tableRegex = /\|---\|[^\n]*\n/;
  const tableMatch = sectionText.match(tableRegex);

  if (tableMatch) {
    // Find the last table and add a row after its last entry
    const lastTableEnd = findLastTableRowEnd(sectionText);
    const insertPos = sectionStart + lastTableEnd;
    const updated = planText.slice(0, insertPos) + '\n' + line + planText.slice(insertPos);
    fs.writeFileSync(PLAN_PATH, updated);
  } else {
    // Add a new "Dynamic requirements" subsection
    const newSection = `\n### Dynamic requirements (added during implementation)\n\n| Task | Description | Files | Origin |\n|---|---|---|---|\n${line}\n`;
    const updated = planText.slice(0, sectionEnd) + newSection + planText.slice(sectionEnd);
    fs.writeFileSync(PLAN_PATH, updated);
  }
}

// ── find end of last table ───────────────────────────────────────────────────
function findLastTableRowEnd(text) {
  let lastPos = 0;
  const regex = /^(\|[^|]+\|[\s\n])/gm;
  let match;
  while ((match = regex.exec(text)) !== null) {
    lastPos = match.index + match[0].length;
  }
  return lastPos || text.length;
}

// ── list requirements ────────────────────────────────────────────────────────
function listRequirements(phaseId) {
  const tracker = loadTracker();
  const phase = tracker.phases.find(p => p.id === phaseId);

  if (!phase || !phase.tasks) {
    console.log(`No tasks found for ${phaseId}`);
    return;
  }

  const dynamicTasks = phase.tasks.filter(t => t.origin === 'dynamic');
  const staticTasks = phase.tasks.filter(t => t.origin !== 'dynamic');

  console.log(`\n${phaseId} — ${phase.tasks.length} tasks total`);
  console.log(`  Planned: ${staticTasks.length}`);
  console.log(`  Dynamic (discovered during implementation): ${dynamicTasks.length}`);

  if (dynamicTasks.length > 0) {
    console.log(`\n  Dynamic requirements:`);
    for (const t of dynamicTasks) {
      const status = t.status.padEnd(12);
      const priority = t.priority === 'critical' ? ' 🔴' : t.priority === 'blocking' ? ' 🟣' : '';
      console.log(`    ${t.id} [${status}]${priority} ${t.title}`);
      if (t.addedAt) console.log(`      Added: ${t.addedAt}`);
    }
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
module.exports = { addRequirement, listRequirements, loadTracker, assignNextTaskId };

if (require.main === module) {
  main();
}
