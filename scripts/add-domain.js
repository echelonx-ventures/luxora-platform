#!/usr/bin/env node
'use strict';

/**
 * Add Domain — UCOS Ω∞
 *
 * Add a new architectural domain to the implementation plan, tracker and codebase.
 * Follows the 16-domain pattern established in P1.
 *
 * Usage:
 *   node scripts/add-domain.js <name> [--description "..." --files "lib/xxx.js,test/xxx.js"]
 *   node scripts/add-domain.js --list                          # List current domains
 *
 * Example:
 *   node scripts/add-domain.js "Security & Cryptography" \
 *     --description "Cryptography, key management, secure enclaves"
 *
 * This creates:
 *   - Plan section P1.N in docs/UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md
 *   - Tracker entries in docs/tracker.json
 *   - Branch suggestion (ucos/phase-1/domain-NN)
 *   - Suggested lib/ and test/ stub files
 */

const fs = require('fs');
const path = require('path');

// ── paths ────────────────────────────────────────────────────────────────────
const PLAN_PATH = path.join(__dirname, '..', 'docs', 'UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md');
const TRACKER_PATH = path.join(__dirname, '..', 'docs', 'tracker.json');
const DOMAIN_FILE = path.join(__dirname, '..', 'lib', 'ucos-domain.js');

// ── CLI ──────────────────────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === '--list') {
    listDomains();
    return;
  }

  if (!cmd || args.length < 2) {
    console.error('Usage: node scripts/add-domain.js <name> [--description "..." --files "lib/xxx.js,test/xxx.js"]');
    console.error('       node scripts/add-domain.js --list');
    process.exit(1);
  }

  const name = cmd;
  let description = '';
  let filesArg = '';

  for (let i = 1; i < args.length; i++) {
    switch (args[i]) {
      case '--description':
        description = args[++i] || '';
        break;
      case '--files':
        filesArg = args[++i] || '';
        break;
    }
  }

  if (!description) {
    console.error('--description is required for new domains');
    console.error('Example: node scripts/add-domain.js "Security" --description "Cryptography, key management"');
    process.exit(1);
  }

  addDomain(name, description, filesArg);
}

// ── list ─────────────────────────────────────────────────────────────────────
function listDomains() {
  const tracker = loadTracker();
  const p1 = tracker.phases.find(p => p.id === 'P1');
  if (!p1 || !p1.tasks) {
    console.log('No domains found in tracker.');
    return;
  }

  // Extract unique domain numbers from task IDs like P1.1.1, P1.1.2, P1.2.1, etc.
  const domainNumbers = new Set();
  for (const task of p1.tasks) {
    const match = task.id.match(/^P1\.(\d+)/);
    if (match) domainNumbers.add(parseInt(match[1]));
  }

  console.log(`\nArchitectural domains registered: ${domainNumbers.size}`);
  for (const num of [...domainNumbers].sort((a, b) => a - b)) {
    const domainTasks = p1.tasks.filter(t => t.id.startsWith(`P1.${num}.`));
    const domainId = `P1.${num}`;
    // Find the domain heading from the plan
    const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
    const headingMatch = planText.match(new RegExp(`### ${domainId} — (.+)`));
    const title = headingMatch ? headingMatch[1] : `Domain ${num}`;
    const branchNum = num.toString().padStart(2, '0');
    console.log(`  ${domainId} — ${title}  (branch: ucos/phase-1/domain-${branchNum}, tasks: ${domainTasks.length})`);
  }
}

// ── add domain ───────────────────────────────────────────────────────────────
function addDomain(name, description, filesArg) {
  const tracker = loadTracker();
  const p1 = tracker.phases.find(p => p.id === 'P1');

  // Find next domain number
  const domainNumbers = new Set();
  for (const task of (p1 && p1.tasks) || []) {
    const match = task.id.match(/^P1\.(\d+)/);
    if (match) domainNumbers.add(parseInt(match[1]));
  }
  const nextNum = domainNumbers.size + 1;
  const padded = nextNum.toString().padStart(2, '0');
  const domainId = `P1.${nextNum}`;
  const branch = `ucos/phase-1/domain-${padded}`;

  // Generate task IDs and file suggestions
  const libFile = filesArg ? filesArg.split(',')[0].trim() : `lib/domain-${name.toLowerCase().replace(/[\s&]+/g, '-')}.js`;
  const testFile = filesArg.split(',').length > 1 ? filesArg.split(',')[1].trim() : `test/domain-${name.toLowerCase().replace(/[\s&]+/g, '-')}.js`;

  const tasks = [
    {
      id: `${domainId}.1`,
      phase: 'P1',
      title: `${name} — Core model and data structures`,
      acceptance: `lib/ contains working ${name.toLowerCase()} model`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${domainId}.2`,
      phase: 'P1',
      title: `${name} — ${description.split(',')[0] || 'Primary capability'}`,
      acceptance: `${name} implements its primary capability with tests`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${domainId}.3`,
      phase: 'P1',
      title: `${name} — Integration with other domains`,
      acceptance: `${name} can interact with at least 2 other architectural domains`,
      files: [libFile],
      status: 'pending',
    },
    {
      id: `${domainId}.4`,
      phase: 'P1',
      title: `${name} — Tests`,
      acceptance: `All ${name.toLowerCase()} tests pass`,
      files: [testFile],
      status: 'pending',
    },
  ];

  // Add tasks to tracker
  if (!p1) {
    tracker.phases.push({ id: 'P1', name: 'Architectural Domains', tasks: tasks });
  } else {
    // Insert after the last existing domain task
    const lastDomain = [...domainNumbers].sort((a, b) => b - a)[0];
    const insertIdx = p1.tasks.findIndex(t => t.id.match(/^P1\.(?:(\d{1,2}))\./) && parseInt(RegExp.$1) > lastDomain);
    if (insertIdx === -1) {
      p1.tasks.push(...tasks);
    } else {
      p1.tasks.splice(insertIdx, 0, ...tasks);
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

  // Add section to plan (insert before P1 Acceptance Criteria)
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const newSection = `\n### ${domainId} — ${name} (Domain ${padded})

${description}

| Task | Description | Files |
|---|---|---|
| ${tasks[0].id} | ${tasks[0].title} | \`${libFile}\` |
| ${tasks[1].id} | ${tasks[1].title} | \`${libFile}\` |
| ${tasks[2].id} | ${tasks[2].title} | \`${libFile}\` |
| ${tasks[3].id} | ${tasks[3].title} | \`${testFile}\` |

`;

  // Insert before "### P1 Acceptance Criteria"
  const acceptanceIdx = planText.indexOf('### P1 Acceptance Criteria');
  if (acceptanceIdx === -1) {
    console.error('Cannot find "### P1 Acceptance Criteria" in plan. Manual edit required.');
    process.exit(1);
  }

  const updatedPlan = planText.slice(0, acceptanceIdx) + newSection + planText.slice(acceptanceIdx);
  fs.writeFileSync(PLAN_PATH, updatedPlan);

  // Register domain in ucos-domain.js
  registerDomainInCode(name, domainId);

  // Update acceptance criteria count
  updateAcceptanceCount(nextNum);

  // Also add domain to ARCHITECTURE-VISION.md
  addDomainToVision(name, domainId, description);

  console.log(`\n✓ Domain ${domainId} (${name}) added`);
  console.log(`  Branch: ${branch}`);
  console.log(`  Tasks: ${tasks.length} new (${tasks.map(t => t.id).join(', ')})`);
  console.log(`  Files: ${libFile}, ${testFile}`);
  console.log(`  Tracker: ${tracker.summary.totalTasks} total tasks`);
  console.log(`\n  Next: git checkout -b ${branch}`);
  console.log(`        # implement ${libFile}`);
  console.log(`        node scripts/track-progress.js --set ${tasks[0].id} in_progress`);
}

// ── register in ucos-domain.js ───────────────────────────────────────────────
function registerDomainInCode(name, domainId) {
  let code = fs.readFileSync(DOMAIN_FILE, 'utf-8');

  // Check if already registered
  if (code.includes(`'${name.toLowerCase()}'`) || code.includes(name)) {
    console.log(`  Note: ${name} already referenced in ${DOMAIN_FILE}`);
    return;
  }

  // Add to the domain registry section (find the domains map or array)
  const domainsMatch = code.match(/(const\s+domains\s*=?\s*[\[{].*?[\]}])/is);
  if (domainsMatch) {
    // Find a good insertion point — after the last domain entry
    const insertPos = domainsMatch.index + domainsMatch[0].length - 1;
    const indent = '  ';
    code = code.slice(0, insertPos) + `,
${indent}'${name.toLowerCase()}': '${domainId}'` + code.slice(insertPos);
    fs.writeFileSync(DOMAIN_FILE, code);
    console.log(`  Registered in ${DOMAIN_FILE}`);
  } else {
    // Fallback: add as a comment at top
    const header = `// NEW DOMAIN: ${domainId} — ${name} (added ${new Date().toISOString().split('T')[0]})\n`;
    fs.writeFileSync(DOMAIN_FILE, header + code);
    console.log(`  Comment added to ${DOMAIN_FILE} (no domains map found)`);
  }
}

// ── update acceptance criteria count ─────────────────────────────────────────
function updateAcceptanceCount(totalDomains) {
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const updated = planText.replace(
    /All \d+ domains have working implementations/,
    `All ${totalDomains} domains have working implementations`
  );
  if (updated !== planText) {
    fs.writeFileSync(PLAN_PATH, updated);
  }
}

// ── add to architecture vision ───────────────────────────────────────────────
function addDomainToVision(name, domainId, description) {
  const visionPath = path.join(__dirname, '..', 'docs', 'ARCHITECTURE-VISION.md');
  if (!fs.existsSync(visionPath)) {
    console.log(`  ${visionPath} not found, skipping vision update`);
    return;
  }

  let vision = fs.readFileSync(visionPath, 'utf-8');
  const padded = domainId.replace('P1.', '');

  // Find the domains list section
  const completionIdx = vision.indexOf('Completion Criteria');
  if (completionIdx === -1) {
    // Append at end
    vision += `\n\n- **${padded}. ${name}** — ${description}\n`;
    fs.writeFileSync(visionPath, vision);
    return;
  }

  // Find the last domain entry before Completion Criteria
  const beforeCompletion = vision.slice(0, completionIdx);
  const lines = beforeCompletion.split('\n');
  // Find last line that looks like a domain entry
  const lastDomainIdx = lines.findIndex(l => /^\d+\./.test(l.trim()) || /Domain \d+/.test(l));

  if (lastDomainIdx >= 0) {
    const indent = lines[lastDomainIdx].match(/^(\s*)/)[1];
    lines.splice(lastDomainIdx + 1, 0, `${indent}- **${padded}. ${name}** — ${description}`);
    fs.writeFileSync(visionPath, lines.join('\n') + vision.slice(completionIdx));
    console.log(`  Added to ARCHITECTURE-VISION.md`);
  } else {
    console.log(`  Could not find domain list in ARCHITECTURE-VISION.md`);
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
module.exports = { addDomain, listDomains, loadTracker };

if (require.main === module) {
  main();
}
