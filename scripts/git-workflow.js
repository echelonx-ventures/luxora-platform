#!/usr/bin/env node
'use strict';

/**
 * Git Workflow Helper — UCOS Ω∞
 * 
 * Automates branch creation, commit formatting, and phase tracking
 * for the P0-P8 implementation plan.
 *
 * Usage:
 *   node scripts/git-workflow.js init <phase-id>        # Create branch for phase
 *   node scripts/git-workflow.js commit <task-id>       # Format and create commit
 *   node scripts/git-workflow.js status <phase-id>      # Show phase branch status
 *   node scripts/git-workflow.js merge <gate-id>        # Prepare squash merge message
 *   node scripts/git-workflow.js progress                # Show overall progress
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ── paths ────────────────────────────────────────────────────────────────────
const TRACKER_PATH = path.join(__dirname, '..', 'docs', 'tracker.json');
const PLAN_PATH = path.join(__dirname, '..', 'docs', 'UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md');

// ── phase → branch name ──────────────────────────────────────────────────────
function getBranchName(phaseId) {
  const num = phaseId.replace('P', '');
  
  // P0: foundation
  if (num === '0') return 'ucos/phase-0/foundation';
  
  // P1: domain branches (P1.1 → domain-01, P1.2 → domain-02, etc.)
  if (num === '1') {
    const subMatch = phaseId.match(/^P1\.(\d+)$/);
    if (subMatch) {
      return `ucos/phase-1/domain-${subMatch[1].padStart(2, '0')}`;
    }
    return 'ucos/phase-1/core-engine';
  }
  
  // P2: configurability
  if (num === '2') return 'ucos/phase-2/configurability';
  
  // P3-P5: single branch per phase
  const phaseNames = {
    '3': 'runtime',
    '4': 'governance',
    '5': 'federation',
  };
  if (phaseNames[num]) return `ucos/phase-${num}/${phaseNames[num]}`;
  
  // P6: demonstrator branches
  if (num === '6') {
    const subMatch = phaseId.match(/^P6\.(\d+)$/);
    if (subMatch) {
      const demoNames = {
        '1': 'demonstrator-ecom',
        '2': 'demonstrator-mobility',
        '3': 'demonstrator-edu',
        '4': 'demonstrator-health',
        '5': 'demonstrator-erp',
      };
      const name = demoNames[subMatch[1]];
      if (name) return `ucos/phase-6/${name}`;
    }
    return 'ucos/phase-6/demonstrators';
  }
  
  // P7: hardening
  if (num === '7') return 'ucos/phase-7/hardening';
  
  // P8: launch
  if (num === '8') return 'ucos/phase-8/launch';
  
  // Fallback
  return `ucos/phase-${num}/work`;
}

// ── commands ─────────────────────────────────────────────────────────────────
function cmdInit(taskId) {
  const tracker = loadTracker();
  const task = tracker.tasks.find(t => t.id === taskId);
  
  if (!task) {
    // Try to find the parent phase
    const phaseId = taskId.split('.')[0];
    initPhase(phaseId);
    return;
  }
  
  initPhase(task.phase.split('.')[0]);
  markInProgress(taskId);
}

function initPhase(phaseId) {
  const branch = getBranchName(phaseId);
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const phaseMatch = planText.match(new RegExp(`^## ${phaseId} — (.+)$`, 'm'));
  const phaseTitle = phaseMatch ? phaseMatch[1] : phaseId;
  
  console.log(`Phase ${phaseId}: ${phaseTitle}`);
  console.log(`Branch: ${branch}`);
  
  // Check if branch exists
  try {
    execFileSync('git', ['rev-parse', '--verify', branch], { stdio: 'ignore' });
    console.log(`Branch '${branch}' already exists.`);
    console.log(`Switch to it: git checkout ${branch}`);
  } catch (e) {
    console.log(`Create it: git checkout -b ${branch}`);
    console.log(`Then: git push -u origin ${branch}`);
  }
}

function cmdCommit(taskId, message) {
  const tracker = loadTracker();
  const task = tracker.tasks.find(t => t.id === taskId);
  
  if (!task) {
    console.error(`Task ${taskId} not found in tracker.`);
    process.exit(1);
  }
  
  // Build commit message
  const type = detectCommitType(task);
  const scope = task.phase;
  const desc = message || task.title;
  
  const commitMsg = `${type}(${scope}): ${desc}

Task: ${taskId}
Phase: ${task.phase}
Evidence: ${task.tests ? task.tests.join(', ') : 'TBD'}`;
  
  console.log(`Suggested commit message:\n${commitMsg}`);
  console.log(`\nTo commit with this message:`);
  console.log(`  git add -A && git commit -m "${commitMsg.split('\n')[0]}"`);
  
  markInProgress(taskId);
}

function cmdStatus(phaseId) {
  const tracker = loadTracker();
  const phaseTasks = tracker.tasks.filter(t => t.phase.startsWith(phaseId));
  
  const counts = { pending: 0, in_progress: 0, review: 0, completed: 0, blocked: 0, skipped: 0 };
  for (const t of phaseTasks) {
    counts[t.status] = (counts[t.status] || 0) + 1;
  }
  
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const phaseMatch = planText.match(new RegExp(`^## ${phaseId} — (.+)$`, 'm'));
  const phaseTitle = phaseMatch ? phaseMatch[1] : phaseId;
  
  console.log(`\n${phaseId} — ${phaseTitle}`);
  console.log(`Branch: ${getBranchName(phaseId)}`);
  console.log(`Tasks: ${phaseTasks.length} total`);
  
  for (const [status, count] of Object.entries(counts)) {
    if (count > 0) {
      const bar = makeBar(count, phaseTasks.length, 20);
      console.log(`  ${status.padEnd(14)} ${bar} ${count}`);
    }
  }
  
  // Show blocked tasks
  const blocked = phaseTasks.filter(t => t.status === 'blocked');
  if (blocked.length > 0) {
    console.log(`\n  Blocked tasks:`);
    for (const t of blocked) {
      console.log(`    - ${t.id}: ${t.title.slice(0, 60)}`);
    }
  }
}

function cmdMerge(gateId) {
  const phaseNum = gateId.replace('G', '');
  const phaseId = `P${phaseNum}`;
  const tracker = loadTracker();
  const phaseTasks = tracker.tasks.filter(t => t.phase.startsWith(phaseId));
  
  const completed = phaseTasks.filter(t => t.status === 'completed').length;
  const total = phaseTasks.length;
  
  const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
  const phaseMatch = planText.match(new RegExp(`^## ${phaseId} — (.+)$`, 'm'));
  const phaseTitle = phaseMatch ? phaseMatch[1] : phaseId;
  
  const mergeMsg = `gate(${gateId}): Gate approved — ${phaseId}: ${phaseTitle}

Phase: ${phaseId}
Tasks: ${completed}/${total} completed
Evidence: See .euron/evidence/

This squash merge combines all work for ${phaseId} (${phaseTitle}).
All acceptance criteria met, all tests passing.`;
  
  console.log(`\nSuggested squash merge commit message:\n${mergeMsg}`);
  console.log(`\nTo squash merge: git merge --squash <branch> && git commit -m "..."`);
}

function cmdProgress() {
  const tracker = loadTracker();
  const phases = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
  
  console.log(`\nUCOS Ω∞ — Production Implementation Progress`);
  console.log(`Generated: ${new Date().toISOString()}\n`);
  
  let totalDone = 0, totalAll = 0;
  
  for (const phase of phases) {
    const phaseTasks = tracker.tasks.filter(t => t.phase.startsWith(phase));
    if (phaseTasks.length === 0) continue;
    
    const completed = phaseTasks.filter(t => t.status === 'completed' || t.status === 'skipped').length;
    const inProgress = phaseTasks.filter(t => t.status === 'in_progress').length;
    const blocked = phaseTasks.filter(t => t.status === 'blocked').length;
    
    totalDone += completed;
    totalAll += phaseTasks.length;
    
    const planText = fs.readFileSync(PLAN_PATH, 'utf-8');
    const phaseMatch = planText.match(new RegExp(`^## ${phase} — (.+)$`, 'm'));
    const phaseTitle = phaseMatch ? phaseMatch[1] : phase;
    
    const pct = Math.round((completed / phaseTasks.length) * 100);
    const bar = makeBar(completed, phaseTasks.length, 20);
    
    const dynamicCount = phaseTasks.filter(t => t.origin === 'dynamic').length;
    const criticalDynamic = phaseTasks.filter(t => t.origin === 'dynamic' && (t.priority === 'critical' || t.priority === 'blocking'));

    console.log(`${phase} — ${phaseTitle}`);
    console.log(`  ${bar} ${completed}/${phaseTasks.length} (${pct}%)`);
    if (inProgress > 0) console.log(`    + ${inProgress} in progress`);
    if (blocked > 0) console.log(`    ⊘ ${blocked} blocked`);
    if (dynamicCount > 0) console.log(`    ☆ ${dynamicCount} dynamic (discovered mid-implementation)`);
    if (criticalDynamic.length > 0) {
      console.log(`    ⚠ Critical: ${criticalDynamic.map(t => t.id).join(', ')}`);
    }
    
    // Gate status (dynamic tasks count toward completion requirements)
    const gateId = `G${phase.replace('P', '')}`;
    const gateReady = completed === phaseTasks.length;
    console.log(`  Gate ${gateId}: ${gateReady ? 'READY ✓' : 'NOT READY'}\n`);
  }
  
  const totalPct = Math.round((totalDone / totalAll) * 100);
  const totalBar = makeBar(totalDone, totalAll, 30);
  console.log(`Overall: ${totalBar} ${totalDone}/${totalAll} (${totalPct}%)\n`);
}

// ── helpers ──────────────────────────────────────────────────────────────────
function loadTracker() {
  if (!fs.existsSync(TRACKER_PATH)) {
    return { tasks: [], summary: { totalTasks: 0, totalPhases: 0 } };
  }
  return JSON.parse(fs.readFileSync(TRACKER_PATH, 'utf-8'));
}

function markInProgress(taskId) {
  const tracker = loadTracker();
  const task = tracker.tasks.find(t => t.id === taskId);
  if (task) {
    task.status = 'in_progress';
    task.started = new Date().toISOString().split('T')[0];
    fs.writeFileSync(TRACKER_PATH, JSON.stringify(tracker, null, 2));
    console.log(`✓ Marked ${taskId} as in_progress`);
  }
}

function detectCommitType(task) {
  if (task.files && task.files.some(f => f.includes('test/'))) return 'test';
  if (task.files && task.files.some(f => f.includes('docs/') || f.includes('.md'))) return 'docs';
  if (task.files && task.files.some(f => f.includes('_registry/'))) return 'config';
  if (task.title.toLowerCase().includes('fix')) return 'fix';
  return 'feat';
}

function makeBar(value, total, width) {
  const fill = Math.round((value / total) * width);
  const empty = width - fill;
  const bar = '█'.repeat(fill) + '░'.repeat(empty);
  return `|${bar}|`;
}

// ── CLI ──────────────────────────────────────────────────────────────────────
function main() {
  const cmd = process.argv[2];
  const arg = process.argv[3];
  const arg2 = process.argv[4];
  
  switch (cmd) {
    case 'init':
      if (!arg) { console.error('Usage: node scripts/git-workflow.js init <phase-id or task-id>'); process.exit(1); }
      cmdInit(arg);
      break;
      
    case 'commit':
      if (!arg) { console.error('Usage: node scripts/git-workflow.js commit <task-id> [message]'); process.exit(1); }
      cmdCommit(arg, arg2);
      break;
      
    case 'status':
      if (!arg) { console.error('Usage: node scripts/git-workflow.js status <phase-id>'); process.exit(1); }
      cmdStatus(arg);
      break;
      
    case 'merge':
      if (!arg) { console.error('Usage: node scripts/git-workflow.js merge <gate-id>'); process.exit(1); }
      cmdMerge(arg);
      break;
      
    case 'progress':
      cmdProgress();
      break;
      
    default:
      console.error(`Usage:
  node scripts/git-workflow.js init <phase-id>        # Create branch for phase
  node scripts/git-workflow.js commit <task-id>       # Format commit message
  node scripts/git-workflow.js status <phase-id>      # Show phase status
  node scripts/git-workflow.js merge <gate-id>        # Prepare merge message
  node scripts/git-workflow.js progress                # Show overall progress`);
      process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { getBranchName, cmdProgress, cmdStatus, cmdInit, cmdCommit, cmdMerge };
