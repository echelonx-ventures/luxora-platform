# UCOS Governance Framework

**Canonical Governance Implementation** — The deterministic, fail-closed governance engine for UCOS Ω∞.

## Overview

The UCOS Governance Framework implements the **Constitutional Execution Law (UCOS-CEL-0001)** as executable code. It transforms constitutional clauses into measurable invariants, evaluation pipelines, and audit trails — ensuring that no governance decision can bypass constitutional proof.

```
┌─────────────────────────────────────────────────────────────────┐
│                    GOVERNANCE PIPELINE                          │
├─────────────────────────────────────────────────────────────────┤
│  Input: Repository + Units + Facts                              │
│       │                                                         │
│       ▼                                                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐             │
│  │  PRINCIPLES │  │  INVARIANTS │  │    GATES    │             │
│  │  (GP-01..5) │──▶│ (CEL-INV-XX)│──▶│(Valid/Cert/ │             │
│  └─────────────┘  └─────────────┘  │ Accept)     │             │
│       │             │              └─────────────┘             │
│       │             │                    │                      │
│       ▼             ▼                    ▼                      │
│  ┌─────────────────────────────────────────────────────┐       │
│  │           DECISION TREE (Deterministic)              │       │
│  └─────────────────────────────────────────────────────┘       │
│       │                                                         │
│       ▼                                                         │
│  ┌─────────────┐  ┌─────────────┐                               │
│  │   AUDIT     │  │   VERDICT   │                               │
│  │   TRAIL     │──▶│ GOVERNED/   │                               │
│  └─────────────┘  │ NOT-GOVERNED│                               │
│                    └─────────────┘                               │
└─────────────────────────────────────────────────────────────────┘
```

## The 5 Core Governance Principles

| ID | Name | Derives From | What It Refuses |
|----|------|--------------|-----------------|
| **GP-01** | Proof Before Execution | CEL-01, CEL-02, CEL-03 | Any execution with unclosed obligations |
| **GP-02** | Canonical Authority & Provenance | CEL-05, CEL-09 | Cycles, self-attestation, missing metadata |
| **GP-03** | Reuse Before Creation | CEL-08, CEL-17 | Duplicate capabilities, hand-written generatable artifacts |
| **GP-04** | Configuration Over Code | CEL-12, CEL-15 | Hard-coded literals, behavior in product code |
| **GP-05** | Registry Is The Licence To Exist | CEL-18, CEL-19, CEL-20 | Unregistered executables, code-change extensions, vendor dependencies |

## Components

### 1. Governance Principles (`engine/governance/governance.py`)

The immutable set of 5 principles with their measurable invariants.

```python
from engine.governance.governance import (
    GOVERNANCE_PRINCIPLES,
    evaluate_all_principles,
    GovernanceReport,
)

# Evaluate all principles against a repository
report = evaluate_all_principles(
    repository_id="my-repo",
    invariant_checker=lambda inv_id: check_invariant(inv_id),
    evidence_collector=lambda inv_id: collect_evidence(inv_id),
)

print(f"Governed: {report.overall_passed}")
print(f"Violations: {report.total_violations}")
```

### 2. Decision Tree (`engine/governance/decision_tree.py`)

Deterministic, content-addressed decision model that builds a full audit tree.

```python
from engine.governance.decision_tree import (
    build_decision_tree,
    DecisionTree,
    serialize_tree,
)

tree = build_decision_tree(
    repository_id="my-repo",
    invariant_checker=lambda inv_id: check_invariant(inv_id),
    validation_gate=lambda: run_validation(),
    certification_gate=lambda: run_certification(),
    acceptance_gate=lambda: run_acceptance(),
)

# Tree is fully serializable and verifiable
json_output = serialize_tree(tree)
```

### 3. Audit Trail (`engine/governance/audit.py`)

Immutable, tamper-evident chain of governance events.

```python
from engine.governance.audit import (
    AuditTrailBuilder,
    AuditAction,
    DecisionOutcome,
    AuditSeverity,
)

builder = AuditTrailBuilder("my-repo")

# Record principle evaluations
builder.record_principle_evaluation("GP-01", "Proof Before Execution", True, "system")

# Record gate evaluations
builder.record_gate_evaluation("validation", True, "system")

# Record final decision
builder.record_decision(tree, "system")

# Seal the trail
trail = builder.close()
trail.verify_integrity()  # True
```

## Pipeline Integration

The governance engine integrates with the existing **Validation → Certification → Acceptance** pipeline:

```python
from engine.governance.pipeline import govern_repository, RepositoryGovernancePipeline

# Full pipeline execution
report = govern_repository(
    repository_id="my-repo",
    epic_id="EPIC-001",
    units=governance_units,
    repository_facts=facts,
)

# Report contains:
# - GovernanceEvidence (full evidence chain)
# - RepositoryDecision (GOVERNED/NOT-GOVERNED)
# - RepositoryGovernanceReport (unified artifact)
```

## Invariants (Measured, Not Asserted)

Each principle is measured by specific invariants from the Constitutional Execution Law:

### GP-01: Proof Before Execution
- CEL-INV-02: Unknown referents = 0
- CEL-INV-03: Dependency cycles = 0
- CEL-INV-04: Authority cycles = 0
- CEL-INV-05: Certification cycles = 0
- CEL-INV-06: Ownership cycles = 0
- CEL-INV-07: Self-attestations = 0
- CEL-INV-08: Illegal subjects = 0
- CEL-INV-09: Unplaceable subjects = 0

### GP-02: Canonical Authority & Provenance
- CEL-INV-01: Artifacts without complete metadata = 0
- CEL-INV-04: Authority cycles = 0
- CEL-INV-05: Certification cycles = 0
- CEL-INV-06: Ownership cycles = 0
- CEL-INV-07: Self-attestations = 0
- CEL-INV-12: Subjects without identifier = 0

### GP-03: Reuse Before Creation
- CEL-INV-10: Duplicate capabilities = 0
- CEL-INV-11: Duplicate owners = 0
- CEL-INV-18: Hand-written generatable artifacts = 0

### GP-04: Configuration Over Code
- CEL-INV-13: Hard-coded literals = 0
- CEL-INV-16: Behavior in code = 0

### GP-05: Registry Is The Licence To Exist
- CEL-INV-19: Unregistered executables = 0
- CEL-INV-20: Code change required = 0
- CEL-INV-21: Vendor dependencies outside adapter = 0

## Determinism Guarantees

1. **Content-addressed**: Every artifact identified by SHA-256 of its canonical JSON
2. **Fail-closed**: Any unproven obligation refuses the entire determination
3. **Replayable**: Identical inputs yield byte-identical outputs
4. **Traceable**: Every decision references its evidence by content hash
5. **Auditable**: Full decision tree and audit trail exported for external review

## Usage in CI/CD

```yaml
# .github/workflows/governance.yml
- name: Run Governance Pipeline
  run: |
    python -m engine.governance.pipeline \
      --repository-id ${{ github.repository }} \
      --epic-id ${{ github.event.inputs.epic_id }} \
      --units-file units.json \
      --facts-file facts.json
```

## Related Documents

- [Constitutional Execution Law (UCOS-CEL-0001)](../../related/ucos-consolidation/engine/constitution/law.py)
- [Governance Pipeline Contracts](../../related/ucos-consolidation/engine/governance/contracts.py)
- [Freeze Recommendations](../../related/ucos-consolidation/engine/governance/freeze.py)
- [Repository Governance Reports](../../related/ucos-consolidation/engine/governance/report.py)

## Quick Reference

| Command | Purpose |
|---------|---------|
| `python -m engine.governance.governance` | Evaluate all principles |
| `python -m engine.governance.decision_tree` | Build decision tree |
| `python -m engine.governance.audit` | Manage audit trails |
| `python -m engine.governance.pipeline` | Run full pipeline |

---

**Authority**: ENGINEERING-EXECUTION-ONLY — Governance records engineering readiness only and carries the EC-1 provisional-state disclosure. It confers no constitutional finality or authority.