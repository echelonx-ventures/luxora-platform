#!/usr/bin/env node
/**
 * UCOS Ω∞ — Implementation Progress Tracker
 *
 * Reads docs/tracker.json and produces:
 *   - Per-phase completion % with dependency gate status
 *   - Overall progress bar
 *   - Blocked task report
 *   - Critical path (dependency chain to next unlock)
 *   - JSON output for CI
 *
 * Usage:
 *   node scripts/track-progress.js           # full report
 *   node scripts/track-progress.js --json    # JSON output only
 *   node scripts/track-progress.js --phase A # single phase
 *   node scripts/track-progress.js --gate    # gate status only
 *   node scripts/track-progress.js --set A-01 in_progress  # set task status
 *   node scripts/track-progress.js --bar     # progress bar only
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

const trackerPath = path.join(ROOT, "docs", "tracker.json");
const tracker = JSON.parse(fs.readFileSync(trackerPath, "utf-8"));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_ORDER = { pending: 0, blocked: 1, in_progress: 2, failed: 3, completed: 4 };
const STATUS_LABEL = tracker.status || {
  pending: "Not started",
  in_progress: "In progress",
  completed: "Done — gate passed",
  blocked: "Blocked on external dependency",
  failed: "Failed — re-plan needed",
};
const PRIORITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

// Build flat task map
const allTasks = new Map(); // id -> { task, phase }
for (const phase of tracker.phases) {
  for (const task of phase.tasks) {
    allTasks.set(task.id, { task, phase });
  }
}

// Resolve task status considering dependency gates
function effectiveStatus(taskEntry) {
  const { task } = taskEntry;
  if (task.status === "completed") return "completed";
  if (task.status === "failed") return "failed";
  // Check if any blocked_by tasks are not completed
  for (const depId of task.blocked_by) {
    const dep = allTasks.get(depId);
    if (!dep) continue; // missing dep — treat as warning, not block
    const depStatus = effectiveStatus(dep);
    if (depStatus !== "completed") {
      return "blocked";
    }
  }
  return task.status;
}

// Phase completion
function phaseCompletion(phase) {
  const tasks = phase.tasks;
  const total = tasks.length;
  if (total === 0) return { pct: 100, done: 0, total: 0, inProgress: 0, blocked: 0, failed: 0, pending: 0 };
  let done = 0, inProgress = 0, blocked = 0, failed = 0, pending = 0;
  for (const t of tasks) {
    const s = effectiveStatus({ task: t, phase });
    if (s === "completed") done++;
    else if (s === "in_progress") inProgress++;
    else if (s === "blocked") blocked++;
    else if (s === "failed") failed++;
    else pending++;
  }
  return { pct: Math.round(done / total * 100), done, total, inProgress, blocked, failed, pending };
}

// Phase dependency gate: all dependencies completed?
function phaseGateOpen(phase) {
  if (phase.dependencies.length === 0) return true;
  for (const depId of phase.dependencies) {
    const dep = tracker.phases.find(p => p.id === depId);
    if (!dep) return false; // missing phase dep — gate closed
    const c = phaseCompletion(dep);
    if (c.pct < 100) return false;
  }
  return true;
}

// Check phase gates (self-defined)
function phaseGatesPassed(phase) {
  if (!phase.gates) return true;
  // Gates are checked against task completion
  const c = phaseCompletion(phase);
  // For now: all tasks completed means gates pass
  return c.pct === 100;
}

// ---------------------------------------------------------------------------
// Reporters
// ---------------------------------------------------------------------------

function reportPhase(phase, indent = "") {
  const c = phaseCompletion(phase);
  const gateOpen = phaseGateOpen(phase);
  const gatesPassed = phaseGatesPassed(phase);
  const gateText = !gateOpen ? "GATE CLOSED (deps: " + phase.dependencies.join(", ") + ")" : (gatesPassed ? "GATES ✓" : "GATES IN PROGRESS");

  const priorityIcon = { CRITICAL: "🔴", HIGH: "🟠", MEDIUM: "🟡", LOW: "🔵" }[phase.priority] || "⚪";
  const barWidth = 20;
  const filled = Math.round(c.pct / 100 * barWidth);
  const bar = "█".repeat(filled) + "░".repeat(barWidth - filled);
  const planTag = phase.plan === "RECONCILIATION-BRANCH-PLAN" ? "[RB]" : "[UCOS]";

  const lines = [];
  lines.push(`${indent}${priorityIcon} Phase ${phase.id}: ${phase.name} ${planTag} — ${c.done}/${c.total} (${c.pct}%) [${bar}] ${gateText}`);
  lines.push(`${indent}  ${phase.description}`);
  lines.push(`${indent}  Effort: ~${phase.effort_days} days`);

  // Task details
  for (const t of phase.tasks) {
    const s = effectiveStatus({ task: t, phase });
    const icon = s === "completed" ? "✅" : s === "in_progress" ? "🔄" : s === "blocked" ? "🚫" : s === "failed" ? "❌" : "⏳";
    const blockedInfo = s === "blocked" && t.blocked_by.length > 0 ? ` (blocked by: ${t.blocked_by.join(", ")})` : "";
    const filesInfo = t.files.length > 0 ? ` → ${t.files.join(", ")}` : "";
    lines.push(`${indent}    ${icon} ${t.id}: ${t.name} [${s}]${blockedInfo}${filesInfo}`);
  }

  return lines;
}

function fullReport() {
  const lines = [];
  lines.push("╔══════════════════════════════════════════════════════════════════════╗");
  lines.push("║              UCOS Ω∞ — IMPLEMENTATION PROGRESS TRACKER               ║");
  lines.push("╚══════════════════════════════════════════════════════════════════════╝");
  lines.push("");

  // Overall stats
  let totalTasks = 0, totalDone = 0, totalInProgress = 0, totalBlocked = 0, totalFailed = 0, totalPending = 0;
  for (const phase of tracker.phases) {
    const c = phaseCompletion(phase);
    totalTasks += c.total;
    totalDone += c.done;
    totalInProgress += c.inProgress;
    totalBlocked += c.blocked;
    totalFailed += c.failed;
    totalPending += c.pending;
  }

  const overallPct = Math.round(totalDone / totalTasks * 100);
  const barWidth = 40;
  const filled = Math.round(overallPct / 100 * barWidth);
  const bar = "█".repeat(filled) + "░".repeat(barWidth - filled);

  lines.push(`OVERALL PROGRESS: ${totalDone}/${totalTasks} tasks (${overallPct}%)`);
  lines.push(`  [${bar}]`);
  lines.push(`  ✅ Completed: ${totalDone}  🔄 In Progress: ${totalInProgress}  🚫 Blocked: ${totalBlocked}  ❌ Failed: ${totalFailed}  ⏳ Pending: ${totalPending}`);
  lines.push("");

  // Phases by plan — UCOS first, then reconciliation branch
  const planOrder = { "UCOS-IMPLEMENTATION-PLAN": 0, "RECONCILIATION-BRANCH-PLAN": 1 };
  const plans = [...new Set(tracker.phases.map(p => p.plan))].sort((a, b) => (planOrder[a] ?? 9) - (planOrder[b] ?? 9));

  for (const planName of plans) {
    lines.push(`━━━ ${planName} ━━━`);
    for (const phase of tracker.phases) {
      if (phase.plan !== planName) continue;
      lines.push(...reportPhase(phase, "  "));
      lines.push("");
    }
  }

  // Blocked tasks summary
  const blockedTasks = [];
  for (const [id, entry] of allTasks) {
    const s = effectiveStatus(entry);
    if (s === "blocked") blockedTasks.push({ id, name: entry.task.name, blockedBy: entry.task.blocked_by });
  }
  if (blockedTasks.length > 0) {
    lines.push("━ BLOCKED TASKS (waiting on dependencies) ━");
    for (const b of blockedTasks) {
      lines.push(`  🚫 ${b.id}: ${b.name} (waiting: ${b.blockedBy.join(", ")})`);
    }
    lines.push("");
  }

  // Critical path: next unlockable phase
  const nextPhase = tracker.phases.find(p => {
    const c = phaseCompletion(p);
    if (c.pct === 100) return false;
    return phaseGateOpen(p);
  });
  if (nextPhase) {
    lines.push("━ CRITICAL PATH (next phase to work on) ━");
    lines.push(`  Phase ${nextPhase.id}: ${nextPhase.name}`);
    const nextTasks = nextPhase.tasks.filter(t => effectiveStatus({ task: t, phase: nextPhase }) !== "completed");
    for (const t of nextTasks) {
      const s = effectiveStatus({ task: t, phase: nextPhase });
      lines.push(`    ${s === "blocked" ? "🚫" : "⏳"} ${t.id}: ${t.name} [${s}]`);
    }
    lines.push("");
  }

  // Failed tasks
  const failedTasks = [];
  for (const [id, entry] of allTasks) {
    if (entry.task.status === "failed") failedTasks.push({ id, name: entry.task.name });
  }
  if (failedTasks.length > 0) {
    lines.push("━ FAILED TASKS (need re-planning) ━");
    for (const f of failedTasks) {
      lines.push(`  ❌ ${f.id}: ${f.name}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function jsonReport() {
  const result = {
    overall: { total: 0, done: 0, inProgress: 0, blocked: 0, failed: 0, pending: 0, pct: 0 },
    phases: [],
  };
  for (const phase of tracker.phases) {
    const c = phaseCompletion(phase);
    const gateOpen = phaseGateOpen(phase);
    const gatesPassed = phaseGatesPassed(phase);
    result.overall.total += c.total;
    result.overall.done += c.done;
    result.overall.inProgress += c.inProgress;
    result.overall.blocked += c.blocked;
    result.overall.failed += c.failed;
    result.overall.pending += c.pending;
    result.phases.push({
      id: phase.id,
      name: phase.name,
      plan: phase.plan,
      priority: phase.priority,
      completion: c,
      gateOpen,
      gatesPassed,
      tasks: phase.tasks.map(t => ({
        id: t.id,
        name: t.name,
        status: t.status,
        effectiveStatus: effectiveStatus({ task: t, phase }),
        blockedBy: t.blocked_by,
        files: t.files,
      })),
    });
  }
  result.overall.pct = Math.round(result.overall.done / result.overall.total * 100);
  return JSON.stringify(result, null, 2);
}

function singlePhaseReport(phaseId) {
  const phase = tracker.phases.find(p => p.id === phaseId);
  if (!phase) {
    console.error(`Phase ${phaseId} not found. Available: ${tracker.phases.map(p => p.id).join(", ")}`);
    process.exit(1);
  }
  return reportPhase(phase).join("\n");
}

function gateReport() {
  const lines = [];
  for (const phase of tracker.phases) {
    const c = phaseCompletion(phase);
    const gateOpen = phaseGateOpen(phase);
    const gatesPassed = phaseGatesPassed(phase);
    const status = c.pct === 100 ? "✅ COMPLETE" : gateOpen ? "🟢 OPEN" : "🔒 LOCKED";
    lines.push(`Phase ${phase.id} (${phase.name}): ${status} [${c.pct}%] gates: ${gatesPassed ? "✓" : "in progress"}`);
  }
  return lines.join("\n");
}

function barOnly() {
  let totalTasks = 0, totalDone = 0;
  for (const phase of tracker.phases) {
    const c = phaseCompletion(phase);
    totalTasks += c.total;
    totalDone += c.done;
  }
  const pct = Math.round(totalDone / totalTasks * 100);
  const barWidth = 40;
  const filled = Math.round(pct / 100 * barWidth);
  const bar = "█".repeat(filled) + "░".repeat(barWidth - filled);
  return `[${bar}] ${pct}% (${totalDone}/${totalTasks})`;
}

// ---------------------------------------------------------------------------
// Status setter
// ---------------------------------------------------------------------------

function setTaskStatus(taskId, newStatus) {
  if (!["pending", "in_progress", "completed", "blocked", "failed"].includes(newStatus)) {
    console.error(`Invalid status: ${newStatus}. Valid: pending, in_progress, completed, blocked, failed`);
    process.exit(1);
  }
  let found = false;
  for (const phase of tracker.phases) {
    for (const task of phase.tasks) {
      if (task.id === taskId) {
        task.status = newStatus;
        found = true;
        break;
      }
    }
    if (found) break;
  }
  if (!found) {
    console.error(`Task ${taskId} not found.`);
    process.exit(1);
  }
  fs.writeFileSync(trackerPath, JSON.stringify(tracker, null, 2) + "\n", "utf-8");
  console.log(`✅ Set ${taskId} → ${newStatus}`);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
let i = 0;

if (args[i] === "--set") {
  const taskId = args[i + 1];
  const status = args[i + 2];
  if (!taskId || !status) {
    console.error("Usage: node scripts/track-progress.js --set <TASK_ID> <STATUS>");
    process.exit(1);
  }
  setTaskStatus(taskId, status);
  process.exit(0);
}

if (args[i] === "--json") {
  console.log(jsonReport());
} else if (args[i] === "--bar") {
  console.log(barOnly());
} else if (args[i] === "--gate") {
  console.log(gateReport());
} else if (args[i] === "--phase") {
  const phaseId = args[i + 1];
  if (!phaseId) {
    console.error("Usage: node scripts/track-progress.js --phase <PHASE_ID>");
    process.exit(1);
  }
  console.log(singlePhaseReport(phaseId));
} else {
  console.log(fullReport());
}
