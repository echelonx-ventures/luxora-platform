# UCOS Ω∞ — Production Tracking & Git Workflow

**Purpose:** Every task in the P0-P8 implementation plan is tracked, versioned, and linked to git. Progress is auditable, gates are automated, and evidence is immutable.

---

## Branching Strategy

```
main ───────────────────────────────────────────────────────────►
  │
  ├── ucos/phase-0/foundation ────(squash after G0)─────────►
  │
  ├── ucos/phase-1/domain-01 ─────(squash after G1)─────────►
  ├── ucos/phase-1/domain-02 ─────(squash after G1)─────────►
  ├── ucos/phase-1/domain-03 ─────(squash after G1)─────────►
  ├── ...up to domain-16
  │
  ├── ucos/phase-2/configurability ───(squash after G2)────►
  ├── ucos/phase-3/runtime ───────────(squash after G3)────►
  ├── ucos/phase-4/governance ────────(squash after G4)────►
  ├── ucos/phase-5/federation ────────(squash after G5)────►
  ├── ucos/phase-6/demonstrator-ecom ─(squash after G6)────►
  ├── ucos/phase-6/demonstrator-mobility ─(squash after G6)─►
  ├── ucos/phase-6/demonstrator-edu ──(squash after G6)────►
  ├── ucos/phase-6/demonstrator-health ─(squash after G6)──►
  ├── ucos/phase-6/demonstrator-erp ───(squash after G6)──►
  ├── ucos/phase-7/hardening ─────────(squash after G7)────►
  └── ucos/phase-8/launch ────────────(after G8)───────────►
```

### Branch Naming

| Pattern | Example |
|---|---|
| `ucos/phase-{N}/{workstream}` | `ucos/phase-0/foundation` |
| `ucos/phase-1/domain-{DD}` | `ucos/phase-1/domain-03` |
| `ucos/phase-6/demonstrator-{type}` | `ucos/phase-6/demonstrator-ecom` |
| `ucos/hotfix/{issue-id}` | `ucos/hotfix/SEC-001` |
| `ucos/experiment/{idea}` | `ucos/experiment/vector-search` |

### Rules

1. **Always branch from `main`** — never from another feature branch
2. **One branch per logical work unit** — not per task, but per workstream that can be developed independently
3. **Squash merge after gate approval** — one clean commit per workstream on main
4. **No force pushes** — history is evidence
5. **Rebase before merge** — resolve conflicts locally
6. **CI must pass on the branch** before requesting gate review
7. **Gate commit on main** — a dedicated commit `Gate G{N} approved: {summary}` marks each decision point

---

## Commit Conventions

### Format

```
<type>(<scope>): <description>

Task: <task-id>
Phase: P{N}.{sub}
Evidence: <optional: test file, benchmark result, etc.>
```

### Types

| Type | Meaning |
|---|---|
| `feat` | New capability (new code) |
| `fix` | Bug fix |
| `test` | New or updated tests |
| `docs` | Documentation change |
| `config` | Configuration / registry update |
| `infra` | Infrastructure (Docker, CI, K8s) |
| `chore` | Maintenance, dependencies |
| `gate` | Gate decision commit (G0-G8) |
| `evidence` | Evidence file (benchmark, audit, certification) |

### Scope

Phase ID or domain: `P0.1`, `P1.3`, `P2.6.15`, `P6.2`, etc.

### Examples

```
feat(P1.3): Add entity model with physical/biological/digital/abstract types

Task: P1.3.1
Evidence: test/ontology.js (6 tests, all passing)
```

```
config(P2.6.10): Add payment adapters for Stripe, PayPal, Razorpay, banks

Task: P2.6.10
Phase: P2.6
Evidence: lib/adapters/payment.js (120 tests)
```

```
gate(G2): Gate G2 approved — all 45 categories configurable

Phase: P2
Evidence: test/universal-configurability.js (50+ tests)
```

---

## Task Tracking

### Tracker File: `docs/tracker.json`

Every task from the P0-P8 plan has a record:

```json
{
  "id": "P2.1.1",
  "title": "resolve(capabilityId, context) — dimension-aware provider lookup",
  "phase": "P2.1",
  "status": "pending",
  "depends_on": ["P1.6.1", "P2.0.1"],
  "files": ["lib/configurability.js", "test/universal-configurability.js"],
  "tests": ["test/universal-configurability.js"],
  "acceptance": "resolution returns correct provider for any capability+context pair",
  "branch": "ucos/phase-2/configurability",
  "started": null,
  "completed": null,
  "commit": null,
  "evidence": null
}
```

### Status Values

| Status | Meaning |
|---|---|
| `pending` | Not started |
| `in_progress` | Work has begun (branch created) |
| `review` | Code complete, awaiting review |
| `blocked` | Waiting on a dependency or decision |
| `completed` | Merged to main, tests passing |
| `skipped` | Explicitly not needed (documented reason) |

### Updating the Tracker

- **Manually:** `node scripts/track-progress.js --set P2.1.1 in_progress`
- **Automatically:** `node scripts/generate-tracker.js` parses the plan and syncs
- **Via git hook:** Pre-commit hook marks tasks as in_progress when files change
- **Via CI:** Gate check reports current status of all tasks in a phase

---

## Gate Process

### Pre-Gate Checklist (Run: `node scripts/gate-check.js G{N}`)

```
1. All tasks in phase P{N} are completed or skipped
2. All tests pass (npm run test)
3. All Python tests pass (pytest related/ucos-consolidation)
4. CI is green on main
5. No open high/critical security findings
6. Acceptance criteria for P{N} are met
7. Evidence package is complete
```

### Gate Command

```bash
node scripts/gate-check.js G2
```

Output:
```
Gate G2 — Universal Configurability
├── Tasks: 88/88 completed
├── Tests: 342 passed, 0 failed
├── Python tests: 1,205 passed, 0 failed
├── Security: 0 high/critical findings
├── Acceptance criteria: 6/6 met
└── Evidence: complete

Result: PASS — Gate G2 approved
```

### Gate Decision

If PASS: squash merge, commit `gate(G{N}): Gate approved`, update tracker, proceed to next phase.
If FAIL: list gaps, fix, re-run.

---

## CI/CD Pipeline

### Jobs (in order)

1. **lint** — syntax check, style
2. **test-node** — Node.js test suite
3. **test-python** — Python test suite
4. **gate-check** — if branch is a gate candidate
5. **build** — Docker build
6. **security-scan** — dependency audit, SAST
7. **evidence** — collect and store evidence
8. **deploy-staging** — deploy to staging environment

### Evidence Collection

Every CI run produces:
- Test results (JUnit XML)
- Coverage report (Cobertura)
- Security scan results (SARIF)
- Performance benchmarks (JSON)
- Gate status (JSON)

All stored in `.euron/evidence/{timestamp}/` and linked to the git commit.

---

## Evidence Chain

Every significant change creates an immutable evidence record:

```
.git/commit → .euron/evidence/{commit-sha}/
                ├── test-results.xml
                ├── coverage.json
                ├── security-scan.sarif
                ├── benchmarks.json
                └── gate-status.json
```

The evidence is linked by commit SHA, making it cryptographically tied to the code.

---

## Progress Reporting

### Dashboard (Generated: `node scripts/track-progress.js --report`)

```
UCOS Ω∞ — Production Implementation Progress
Generated: 2026-12-02 17:00

P0 — Foundation & Stabilization
├── P0.1 — Fix Pre-Existing Test Failures     ████████░░ 6/7  86%
├── P0.2 — Stabilize Existing Modules          ██████░░░░ 4/6  67%
└── P0.3 — Documentation Baseline              ████░░░░░░ 2/4  50%
    Overall: ███████░░░ 12/17  71%

P1 — Core Engine Completion
├── P1.1 — Constitutional Authority            ████████░░ 4/5  80%
...
    Overall: ████░░░░░░ 50/240  21%

P2-P8: Not started
```

### Per-Phase Summary

```
Phase P0 — 71% complete
├── 12 completed
├── 2 in progress
├── 2 blocked
└── 1 pending
    Gate G0: NOT READY (2 blocked tasks)
```

---

## Workflow for a Task

```
1. Identify task from plan (e.g. P2.1.1)
2. Check tracker status: node scripts/track-progress.js --get P2.1.1
3. Create branch: git checkout -b ucos/phase-2/configurability
4. Update tracker: node scripts/track-progress.js --set P2.1.1 in_progress
5. Implement the task
6. Write/update tests
7. Run tests: npm run test && pytest ...
8. Commit with proper format:
   feat(P2.1): Add dimension-aware provider resolution
   Task: P2.1.1
   Evidence: test/universal-configurability.js
9. Push: git push origin ucos/phase-2/configurability
10. Update tracker: node scripts/track-progress.js --set P2.1.1 review
11. Review and iterate
12. When approved: update tracker to completed
13. Squash merge to main
```

---

## Rollback & Recovery

### If a Gate Fails After Merge

```bash
# Revert the squash merge
git revert --no-edit <merge-commit-sha>

# Update tracker
node scripts/track-progress.js --revert-phase P{N}

# Fix issues on a new branch
git checkout -b ucos/phase-{N}/fix-{issue}

# Re-verify and re-merge
```

### If Evidence Is Compromised

```bash
# Regenerate evidence from the commit
node scripts/generate-evidence.js <commit-sha>

# Verify it matches the stored evidence
node scripts/verify-evidence.js <commit-sha>
```

---

## Production Go-Live

### Final Checklist (G8)

```
1. All P0-P7 phases complete and merged
2. All acceptance criteria met
3. All demonstrators deployed and verified
4. Performance benchmarks passed
5. Security audit complete with 0 high/critical
6. Documentation complete
7. CI/CD pipeline fully automated
8. Monitoring and alerting operational
9. Runbooks written and tested
10. Rollback plan tested
11. Team trained on operations
12. Stakeholder sign-off obtained
```

### Go-Live Commit

```
gate(G8): Production launch — UCOS Ω∞ v1.0

Phase: P8
Evidence: All 899 lines of implementation plan, 338 tasks completed,
          5 demonstrators verified, full evidence chain
Commit: <sha>
```

---

## Dynamic Extension System

UCOS Ω∞ supports plan evolution during implementation — new domains, categories and requirements can be added without rewriting the plan or tracker.

### 1. Add a New Architectural Domain

```bash
node scripts/add-domain.js "Edge Computing" \
  --description "Near-user compute, low-latency processing, device orchestration" \
  --files "lib/domain-edge.js,test/domain-edge.js"
```

This:
- Creates plan section `P1.17` (auto-numbered)
- Adds 4 tracker tasks (core model, primary capability, integration, tests)
- Registers the domain in `lib/ucos-domain.js`
- Suggests a branch: `ucos/phase-1/domain-17`
- Updates acceptance criteria count

### 2. Add a New Configurability Category

```bash
node scripts/add-category.js "Geo-Targeted Rules" \
  --description "Region-specific pricing, tax, compliance rules" \
  --component configurator-engine
```

This:
- Creates plan section `P2.6.46` (auto-numbered)
- Adds 4 tracker tasks
- **Constitutional guard:** every category must share the configurability engine; `--component` enforces this

### 3. Add a Mid-Phase Requirement

```bash
node scripts/add-requirement.js P3 \
  --title "Webhook delivery with exponential backoff" \
  --acceptance "Retries survive 5 consecutive failures" \
  --files "lib/eventing.js,test/eventing.js" \
  --priority critical
```

This:
- Assigns next available task ID (e.g. `P3.21`)
- Flags the task as `origin: dynamic` (discovered mid-implementation)
- Performs gate impact analysis — warns if the gate already passed
- Priority levels: `normal`, `critical`, `blocking`

### 4. Interaction Between Scripts

- `generate-tracker.js` now **preserves** dynamic tasks when re-parsing the plan
- `gate-check.js` flags critical/blocking dynamic tasks that are incomplete
- `git-workflow.js progress` shows dynamic task counts per phase

### 5. Gate Impact

If a gate has already been verified (evidence files exist) and a new requirement is added for that phase:

```
⚠ Gate G3 already had evidence (5 files)
  This new requirement means the gate needs re-verification:
  node scripts/gate-check.js G3
```

---

*This tracking system ensures every line of code, every test, every configuration and every decision is traced, verified and auditable — from first commit to production live and beyond.*
