# UCOS Ω∞ — Architecture Domain Conventions

Rules that every domain follows. These conventions ensure the 16 architecture domains stay consistent, testable, and mergeable.

---

## 1. Domain Structure

Every architecture domain follows this structure:

```
lib/<domain>.js              # JavaScript component (primary)
engine/<domain>/              # Python engine component (if applicable)
docs/source/<domain>/         # Documentation
test/<domain>.js              # Tests
```

### Naming

- **JS files:** `lib/<name>.js` — one file per concept
- **Python files:** `engine/<domain>/<name>.py` — grouped by domain
- **Registry files:** `_registry/<domain>-*.json` — data, not code
- **Docs:** `docs/source/<domain>/<number>-<topic>.md`

## 2. Registry First

Every domain is registered in `_registry/` before code changes:

| Registry | Purpose |
|----------|---------|
| `_registry/architecture-domains.json` | Domain status, owner, files, gaps |
| `_registry/canonical-owners.json` | Canonical owner per knowledge area |
| `_registry/knowledge-ownership.json` | Knowledge-to-component binding |
| `_registry/context-domains.json` | Context dimensions |

**Law:** No code lands without a matching registry entry.

## 3. Cross-Language Bridges

When a domain has both JS and Python components:

- **JS is the API surface.** External consumers use `lib/*.js`.
- **Python is the engine.** Complex logic lives in `engine/*/`.
- **Bridges** in `lib/adapters.js` connect JS to Python where needed.
- **Never duplicate logic.** If JS and Python both implement the same concept, one delegates to the other.

## 4. Domain Independence

Each domain:
- Can be tested in isolation: `node test/<domain>.js`
- Has its own section in `docs/source/<domain>/`
- Has a single canonical owner in `_registry/canonical-owners.json`
- Does not import from other domains except through `lib/config.js` or `lib/db.js`

## 5. Status Levels

| Status | Meaning | Coverage |
|--------|---------|----------|
| `planned` | No code yet | 0% |
| `partial` | Started, gaps remain | 1-59% |
| `implemented` | Working, minor gaps | 60-79% |
| `certified` | Complete, tested, reviewed | 80%+ |

## 6. File Conventions by Domain

### Constitutional Authority (Domain 1)
- Owner: `lib/authz.js`
- Laws live in `docs/source/foundations/`
- Every law maps to a check in `test/audit-gate.js`

### Universal Foundations (Domain 2)
- Owner: `lib/entity.js`, `lib/time.js`, `lib/geo.js`
- Shared types used by all other domains
- No dependency on any other domain

### Reality & Ontology (Domain 3)
- Owner: `lib/ucos.js`, `lib/registry.js`
- Defines what exists; everything else uses it

### Universal Knowledge (Domain 4)
- Owner: `lib/knowledge.js`
- Bridge: `engine/knowledge/cko.py`
- Knowledge is immutable once stored

### Domain & Expertise (Domain 5)
- Owner: `lib/domain.js`
- Expertise is a named, owned capability

### Universal Context (Domain 6)
- Owner: `engine/context/context.py`
- 8 context dimensions are first-class types
- Context is resolved, not stored

### Logic & Intelligence (Domain 7)
- Owner: `lib/logic.js`, `lib/capabilities.js`
- Reasoning is deterministic and testable

### Specification & Contract (Domain 8)
- Owner: `lib/contracts.js`
- Specs are executable, not just documentation

### Nuclei & Components (Domain 9)
- Owner: `lib/nuclei.js`
- Nuclei are reusable, testable building blocks

### Universe & Composition (Domain 10)
- Owner: `lib/compose.js`
- Composition is declarative, not imperative

### Compiler & Generation (Domain 11)
- Owner: `engine/compiler/`
- Certified; spec-to-code is deterministic

### Runtime & Execution (Domain 12)
- Owner: `server.js`, `engine/runtime/`
- Certified; execution is observable and recoverable

### Infrastructure & Fabric (Domain 13)
- Owner: `lib/db.js`, `lib/config.js`
- Infrastructure is abstracted, never hardcoded

### Security & Assurance (Domain 14)
- Owner: `lib/authz.js`, `lib/compliance.js`
- Certified; all evidence is auditable

### Federation & Ecosystem (Domain 15)
- Owner: `docs/source/foundations/05-federation.md`
- Planned; cross-system communication

### Operations & Evolution (Domain 16)
- Owner: `engine/runtime/monitoring.py`
- Operations are observable; evolution is tracked

## 7. Testing

- Every domain has tests in `test/<domain>.js`
- Tests run: `npm run test`
- Audit gate: `node test/audit-gate.js` — 3 checks must pass
- Gap list: `node test/gap-list.js` — 0 failures required

## 8. Documentation

- Every domain: `docs/source/<domain>/<number>-<topic>.md`
- Vision: `docs/ARCHITECTURE-VISION.md`
- Reconciliation: `docs/ARCHITECTURE-RECONCILIATION.md`
- Master: `UCOS-MASTER.md` (regenerated via `npm run registry`)

---

*Maintained as part of Phase 0 (Foundation).*
