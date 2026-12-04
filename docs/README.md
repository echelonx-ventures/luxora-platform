# UCOS Ω∞ — Documentation Index

This folder contains all project documentation. Use the quick links below to navigate.

---

## Architecture

| Document | What it covers |
|----------|----------------|
| [ARCHITECTURE-VISION.md](ARCHITECTURE-VISION.md) | 16-domain architecture, status, completion criteria |
| [ARCHITECTURE-RECONCILIATION.md](ARCHITECTURE-RECONCILIATION.md) | Full gap analysis between current state and target |
| [CONVENTION.md](CONVENTION.md) | Rules every domain follows (naming, structure, testing) |

## Planning

| Document | What it covers |
|----------|----------------|
| [RECONCILIATION-BRANCH-PLAN.md](RECONCILIATION-BRANCH-PLAN.md) | 4-phase reconciliation plan with dependency gates |
| [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) | Overall implementation plan with tracker |
| [UCOS-IMPLEMENTATION-PLAN.md](UCOS-IMPLEMENTATION-PLAN.md) | Detailed UCOS implementation plan |
| [PROJECT-COMPLETION-TODO.md](PROJECT-COMPLETION-TODO.md) | Master TODO for project completion |

## Registry

| File | Purpose |
|------|---------|
| `_registry/architecture-domains.json` | 16 architecture domains with status |
| `_registry/canonical-owners.json` | Canonical owner per knowledge area |
| `_registry/knowledge-ownership.json` | Knowledge-to-component binding |
| `_registry/context-domains.json` | 8 context dimensions |
| `_registry/business-domains.json` | Business domain mapping |
| `_registry/classification.json` | 50 knowledge area classifications |
| `_registry/codebase.json` | Codebase manifest |
| `_registry/roadmap.json` | Project roadmap |
| `_registry/primitives.json` | Core primitives |

## Getting Started

1. **Read the vision:** [ARCHITECTURE-VISION.md](ARCHITECTURE-VISION.md) — what the 16 domains are
2. **Check conventions:** [CONVENTION.md](CONVENTION.md) — how to contribute
3. **See progress:** `node scripts/track-progress.js --bar`
4. **Run tests:** `npm run test`
5. **Run audit gate:** `node test/audit-gate.js`

---

*Maintained as part of Phase 0 (Foundation).*
