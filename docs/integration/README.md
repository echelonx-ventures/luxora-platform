# Cross-Platform Integration

This document describes the architecture, interfaces and test strategy for the JS ↔ Python bridge layer that connects the LUXORA Node.js platform with the UCOS Python consolidation engine.

## Architecture

```
┌────────────────────────────────────────────────────────────┐
│                        LUXORA Platform                      │
│                     (Node.js / server.js)                   │
│                                                              │
│  ┌────────────┐  ┌──────────────┐  ┌────────────────────┐  │
│  │ pgbridge.js │  │ governance-  │  │ cko-bridge.js      │  │
│  │ (PostgreSQL │  │ bridge.js    │  │ (CKO knowledge     │  │
│  │  cutover)   │  │ (policy &    │  │  graph)            │  │
│  └────────────┘  │  governance)  │  └────────────────────┘  │
│                  └──────────────┘                            │
├────────────────────────────────────────────────────────────┤
│                     Bridge Layer                           │
├────────────────────────────────────────────────────────────┤
│                   UCOS Engine                              │
│             (Python / related/ucos-consolidation/)         │
│                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │ runtime/     │  │ universal_   │  │ omega_infinite/  │  │
│  │ bridge/      │  │ discovery/   │  │                  │  │
│  └──────────────┘  └──────────────┘  └──────────────────┘  │
└────────────────────────────────────────────────────────────┘
```

## Bridge Modules

### pgbridge.js — PostgreSQL Bridge

**File:** `lib/pgbridge.js`

Provides an SQLite-to-PostgreSQL adapter layer. When `LX_PG_URL` is set, the platform connects to PostgreSQL; otherwise it uses SQLite via `better-sqlite3`.

- `open(connectionStr, options)` — Open a connection using `pg.Client`
- `query(pg, sql, params)` — Execute a parameterised query
- `close(pg)` — Close a PostgreSQL connection
- `runTx(pg, tasks)` — Atomic transaction with multiple statements
- `runRaw(sql, params)` — Execute on the global DB (SQLite or pgbridge)
- `runOnce(sql, params)` — Atomic single-statement transaction
- `execMulti(statements)` — Execute multiple DDL statements (no params)
- `runGovernance(sql, params)` — Execute governance-related queries

### governance-bridge.js — Governance Bridge

**File:** `lib/governance-bridge.js`

Wraps the UCOS governance CLI (`related/ucos-consolidation/engine/cli.py`) to evaluate and certify code artefacts through a governance pipeline.

- `governRepository(repoPath, epic, units, facts)` — Run full governance pipeline
- `executePrinciples(repoPath, epic, units, facts)` — Execute governance principles
- `evaluatePrinciples(artifactId, options)` — Evaluate principles on an artifact
- `buildDecisionTree(artifactId, options)` — Build a decision tree for certification
- `isGoverned(path)` — Check if a repository is governed
- `verifyIntegrity(artifact, artifactType)` — Verify artifact integrity
- `createGovernanceUnit(config)` — Create a governance unit with proper schema
- `validateGovernanceUnit(unit)` — Validate a governance unit

### cko-bridge.js — CKO Knowledge Bridge

**File:** `lib/cko-bridge.js`

Implements the Causal Knowledge Object (CKO) system for structured knowledge representation and inference.

- `KnowledgeKind` — Enum: FACT, RULE, PRINCIPLE, GOAL, CONSTRAINT, CAPABILITY, REQUIREMENT, METRIC, EXCEPTION, EVIDENCE, DECISION, PROCESS
- `KnowledgeAuthority` — Enum: ENGINEERED, GOVERNED, CERTIFIED, AUDITED
- `Lifecycle` — Enum: CONCEPTUAL, PROPOSED, VALIDATED, CERTIFIED, DEPLOYED, OBSOLETE, DEPRECATED, SUPERSeded, REVOKED, TERMINATED

## Integration Tests

Cross-platform integration tests verify all bridge interfaces:

- **test/cross-platform-integration.js** — Tests all governance-bridge functions
  - CP.1a: Decision tree construction
  - CP.1b: Principle evaluation
  - CP.1c: Governance unit validation
  - CP.1d: Governance unit shape verification
  - CP.1e: Graceful error handling for `isGoverned`
  - CP.1f: Error handling for `verifyIntegrity`

- **test/cko-bridge.js** — Tests the CKO knowledge graph system
- **test/integrations.js** — Tests external payment (Stripe) and shipping (EasyPost) integrations

### Python-side bridge tests

- `related/ucos-consolidation/engine/tests/unit/test_runtime_bridge.py` — Unit tests for the Python runtime bridge
- `related/ucos-consolidation/engine/tests/integration/test_runtime_bridge.py` — Integration tests for the Python runtime bridge

## Running Tests

```bash
# Run all tests including cross-platform integration
npm run test

# Run cross-platform integration tests specifically
export LX_TEST=1
node test/cross-platform-integration.js

# Run CKO bridge tests
node test/cko-bridge.js
```

## Environment Variables

| Variable | Purpose |
|---|---|
| `LX_PG_URL` | PostgreSQL connection string (enables pgbridge) |
| `LX_PG_TIMEOUT` | PostgreSQL query timeout (ms, default 30000) |
| `LX_TEST` | Enable test mode |
| `PYTHON_PATH` | Path to Python interpreter for governance bridge |

## Domain Coverage

The JS↔Python bridge covers the following UCOS domains:

| Domain | JS side | Python side |
|---|---|---|
| Governance | `lib/governance-bridge.js` | `engine/cli.py govern` |
| Knowledge Graph | `lib/cko-bridge.js` | `engine/recursive_knowledge/bridge.py` |
| Runtime Execution | N/A | `engine/runtime/bridge/bridge.py` |
| Discovery | `lib/api.js` | `engine/universal_discovery/` |
| Context | `lib/capabilities.js` | `engine/context/` |
| Certification | `lib/governance-bridge.js` | `engine/certification_integrity/` |
| Security | `lib/security.js` | `engine/security/` |
| Identity | `lib/identity.js` | `engine/identity/` |
| Determinism | N/A | `engine/determinism/` |
| Temporal | N/A | `engine/temporal/` |

## Notes

- All bridges are **OFF by default** — they activate only when their environment variables or configuration is set.
- The governance bridge spawns a Python subprocess for each call; in production, this should be replaced by a shared-process mode.
- The pgbridge activates automatically when `LX_PG_URL` is configured.