#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

// ── paths ────────────────────────────────────────────────────────────────────
const PLAN_PATH = path.join(__dirname, '..', 'docs', 'UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md');
const TRACKER_PATH = path.join(__dirname, '..', 'docs', 'tracker.json');

// ── phase → branch name map (derived from "## PX — Title" headings) ──────────
// Slugged: lowercase, spaces → hyphens, strip & and extra chars
function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')   // strip special chars like &
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function deriveBranch(phaseId, phaseTitle) {
  // phaseId like "P0", "P1", … phaseTitle like "Foundation & Stabilization"
  const num = phaseId.replace('P', '');
  const base = slug(phaseTitle);
  // P0 uses the established name
  if (num === '0') return 'ucos/phase-0/foundation';
  return `ucos/phase-${num}/${base}`;
}

// ── read & parse ─────────────────────────────────────────────────────────────

function readPlan() {
  return fs.readFileSync(PLAN_PATH, 'utf-8');
}

function readExistingTracker() {
  if (!fs.existsSync(TRACKER_PATH)) return null;
  const raw = fs.readFileSync(TRACKER_PATH, 'utf-8');
  return JSON.parse(raw);
}

function parsePlan(text) {
  const lines = text.split('\n');

  // Track current context
  let currentPhaseId = null;       // e.g. "P0"
  let currentPhaseTitle = null;    // e.g. "Foundation & Stabilization"
  let currentSubId = null;         // e.g. "P0.1"
  let currentSubTitle = null;      // e.g. "Fix Pre-Existing Test Failures"
  let currentAcceptancePhase = null; // which phase's acceptance section we're in

  const phases = new Map();  // phaseId → { id, name, goal, acceptanceCriteria, tasks: [], subSections: [] }
  const allTasks = [];       // flat list of task objects
  const acceptanceSections = {}; // phaseId → string[] of acceptance items

  function getOrCreatePhase(pid, pname) {
    if (!phases.has(pid)) {
      phases.set(pid, {
        id: pid,
        name: pname,
        goal: '',
        acceptanceCriteria: [],
        tasks: [],
        subSections: new Map()
      });
    }
    return phases.get(pid);
  }

  function getOrCreateSub(phase, subId, subTitle) {
    if (!phase.subSections.has(subId)) {
      phase.subSections.set(subId, { id: subId, name: subTitle, tasks: [] });
    }
    return phase.subSections.get(subId);
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // ── Phase heading: "## P0 — Foundation & Stabilization" ────────────────
    const phaseMatch = line.match(/^##\s+(P\d+)\s*[–—-]\s*(.+)$/);
    if (phaseMatch) {
      currentPhaseId = phaseMatch[1];
      currentPhaseTitle = phaseMatch[2].trim();
      currentSubId = null;
      currentSubTitle = null;
      getOrCreatePhase(currentPhaseId, currentPhaseTitle);
      continue;
    }

    // ── Phase goal line: "**Goal:** ..." ────────────────────────────────────
    const goalMatch = line.match(/^\*\*Goal:\*\*\s*(.+)$/);
    if (goalMatch && currentPhaseId) {
      getOrCreatePhase(currentPhaseId, currentPhaseTitle).goal = goalMatch[1].trim();
      continue;
    }

    // ── Sub-section heading: "### P0.1 — Fix Pre-Existing Test Failures" ───
    const subMatch = line.match(/^###\s+(P\d+\.\d+)\s*[–—-]\s*(.+)$/);
    if (subMatch && currentPhaseId) {
      currentSubId = subMatch[1];
      currentSubTitle = subMatch[2].trim();
      const phase = getOrCreatePhase(currentPhaseId, currentPhaseTitle);
      getOrCreateSub(phase, currentSubId, currentSubTitle);
      continue;
    }

    // ── Acceptance Criteria heading: "### P0 Acceptance Criteria" ──────────
    const accHead = line.match(/^###\s+(P\d+)\s+Acceptance Criteria/);
    if (accHead) {
      currentAcceptancePhase = accHead[1];
      if (!acceptanceSections[currentAcceptancePhase]) {
        acceptanceSections[currentAcceptancePhase] = [];
      }
      continue;
    }

    // ── Acceptance checklist items: "- [ ] ..." ────────────────────────────
    if (currentAcceptancePhase) {
      const accItem = line.match(/^- \[ \]\s+(.+)$/);
      if (accItem) {
        acceptanceSections[currentAcceptancePhase].push(accItem[1].trim());
        continue;
      }
      // Any non-blank, non-list line ends the acceptance section
      if (line.trim() !== '' && !line.match(/^-/)) {
        currentAcceptancePhase = null;
      }
    }

    // ── Table row: "| P0.1.1 | Description ... | files ... |" ─────────────
    const taskMatch = line.match(/^\|\s*(P\d+\.\d+\.\d+)\s*\|\s*(.+?)\s*\|\s*(.*?)\s*\|$/);
    if (taskMatch && currentPhaseId) {
      const taskId = taskMatch[1];
      const title = taskMatch[2].trim().replace(/`/g, ''); // strip backticks
      const rawFiles = taskMatch[3].trim();

      // Parse files: split by comma, strip backticks, trim
      const files = rawFiles
        .split(',')
        .map(f => f.replace(/`/g, '').trim())
        .filter(f => f.length > 0);

      // Derive phase sub (parent) from task id: P0.1.1 → P0.1
      const parts = taskId.split('.');
      const phaseSubId = parts.slice(0, 2).join('.');

      const phase = getOrCreatePhase(currentPhaseId, currentPhaseTitle);
      const sub = getOrCreateSub(phase, phaseSubId, currentSubTitle || `${phaseSubId} Section`);

      const branch = deriveBranch(currentPhaseId, currentPhaseTitle);

      const task = {
        id: taskId,
        title: title,
        phase: phaseSubId,
        phaseName: sub.name,
        files: files,
        status: 'pending',
        depends_on: [],
        acceptance: '',
        branch: branch,
        started: null,
        completed: null,
        commit: null,
        evidence: null
      };

      phase.tasks.push(task);
      sub.tasks.push(task);
      allTasks.push(task);
      continue;
    }

    // ── Non-matching lines: if not blank, not a table header/separator ─────
    // Reset acceptance phase on non-list lines outside acceptance sections
    if (!currentAcceptancePhase && line.trim() !== '' &&
        !line.match(/^\|/) && !line.match(/^###/) && !line.match(/^##/) &&
        !line.match(/^\*\*/) && !line.match(/^-/)) {
      // just content, ignore
    }
  }

  // Merge acceptance criteria into phases
  for (const [pid, items] of Object.entries(acceptanceSections)) {
    if (phases.has(pid)) {
      phases.get(pid).acceptanceCriteria = items;
    }
  }

  return { phases, allTasks };
}

// ── merge with existing tracker ──────────────────────────────────────────────

function mergeTasks(newTasks, existingTracker) {
  const existingMap = new Map();

  if (existingTracker) {
    // Support both top-level 'tasks' array and tasks nested inside phases
    if (Array.isArray(existingTracker.tasks)) {
      for (const t of existingTracker.tasks) {
        existingMap.set(t.id, t);
      }
    }
    if (Array.isArray(existingTracker.phases)) {
      for (const p of existingTracker.phases) {
        if (Array.isArray(p.tasks)) {
          for (const t of p.tasks) {
            if (!existingMap.has(t.id)) {
              existingMap.set(t.id, t);
            }
          }
        }
      }
    }
  }

  let trackedCount = 0;
  const merged = newTasks.map(nt => {
    const ex = existingMap.get(nt.id);
    if (ex) {
      trackedCount++;
      return {
        ...nt,
        status: ex.status || nt.status,
        started: ex.started !== undefined ? ex.started : nt.started,
        completed: ex.completed !== undefined ? ex.completed : nt.completed,
        commit: ex.commit !== undefined ? ex.commit : nt.commit,
        evidence: ex.evidence !== undefined ? ex.evidence : nt.evidence,
        depends_on: ex.depends_on !== undefined ? ex.depends_on : nt.depends_on,
        acceptance: ex.acceptance !== undefined ? ex.acceptance : nt.acceptance,
        // Preserve dynamic task metadata
        origin: ex.origin !== undefined ? ex.origin : nt.origin,
        addedAt: ex.addedAt !== undefined ? ex.addedAt : nt.addedAt,
        priority: ex.priority !== undefined ? ex.priority : nt.priority,
      };
    }
    return nt;
  });

  // Preserve dynamic tasks from tracker that are NOT in the plan
  // (e.g. tasks added with scripts/add-requirement.js that weren't written to the plan)
  const planIds = new Set(newTasks.map(t => t.id));
  for (const [, ex] of existingMap) {
    if (!planIds.has(ex.id)) {
      if (ex.origin === 'dynamic') {
        merged.push(ex); // keep dynamic tasks even if not in the plan
      }
    }
  }

  return { tasks: merged, trackedCount };
}

// ── build output ─────────────────────────────────────────────────────────────

function buildOutput(phasesMap, newTasks, existingTracker, trackedCount) {
  const phaseList = [];
  for (const p of phasesMap.values()) {
    const phaseObj = {
      id: p.id,
      name: p.name,
      goal: p.goal,
      acceptanceCriteria: p.acceptanceCriteria,
      tasks: p.tasks
    };
    phaseList.push(phaseObj);
  }

  // Sort phases by id
  phaseList.sort((a, b) => {
    const na = parseInt(a.id.replace('P', ''), 10);
    const nb = parseInt(b.id.replace('P', ''), 10);
    return na - nb;
  });

  // Count unique phases
  const phaseIds = new Set(newTasks.map(t => t.id.split('.').slice(0, 1).join('.')));

  const now = new Date().toISOString();

  const output = {
    metadata: {
      generatedAt: now,
      source: 'docs/UCOS-PRODUCTION-IMPLEMENTATION-PLAN.md',
      planVersion: existingTracker && existingTracker.metadata ? existingTracker.metadata.planVersion : '1.0.0'
    },
    phases: phaseList,
    tasks: newTasks,
    summary: {
      totalTasks: newTasks.length,
      totalPhases: phaseIds.size,
      pending: newTasks.filter(t => t.status === 'pending').length,
      inProgress: newTasks.filter(t => t.status === 'in-progress').length,
      completed: newTasks.filter(t => t.status === 'completed').length,
      alreadyTracked: trackedCount
    }
  };

  return output;
}

// ── main ─────────────────────────────────────────────────────────────────────

function main() {
  // Read plan
  const planText = readPlan();

  // Parse
  const { phases, allTasks } = parsePlan(planText);

  // Read existing tracker
  const existing = readExistingTracker();

  // Merge
  const { tasks: mergedTasks, trackedCount } = mergeTasks(allTasks, existing);

  // Build output
  const output = buildOutput(phases, mergedTasks, existing, trackedCount);

  // Write
  fs.writeFileSync(TRACKER_PATH, JSON.stringify(output, null, 2) + '\n', 'utf-8');

  // Summary
  const { totalTasks, totalPhases, alreadyTracked } = output.summary;
  console.log(`Generated ${totalTasks} tasks across ${totalPhases} phases, ${alreadyTracked} already tracked`);
}

main();
