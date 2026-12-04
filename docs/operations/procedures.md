# UCOS Ω∞ Operational Procedures

**Document ID**: UCOS-OPS-001
**Version**: 1.0
**Status**: Active
**Owner**: Governance Bridge
**Registry**: _registry/canonical-owners.json

---

## 1. Purpose

This document defines the standard operating procedures for the UCOS Ω∞ platform. It establishes the operational framework that ensures constitutional compliance, governance enforcement, and reliable service delivery across all 16 domains.

---

## 2. Scope

Applies to:
- All platform services (JS Commerce Platform + Python UCOS Engine)
- All 16 constitutional domains
- All deployment environments (development, staging, production)
- All operational personnel and automated systems

---

## 3. Constitutional Basis

These procedures derive authority from:
- **UCOS-CEL-0001** — Constitutional Execution Law (21 clauses)
- **GP-01** — Proof Before Execution
- **GP-02** — Canonical Authority & Provenance
- **GP-03** — Reuse Before Creation
- **GP-04** — Configuration Over Code
- **GP-05** — Registry Is The Licence To Exist

---

## 4. Operational Principles

### 4.1 Fail-Closed by Default
All operations default to denial. Access, execution, and mutation require explicit proof of authorization through the governance pipeline.

### 4.2 Registry-First Operations
No operation proceeds without registry validation:
- Identity resolution via `lib/identity.js` ↔ Python identity engine
- Capability discovery via `_registry/` canonical registries
- Configuration via `lib/registry.js` ↔ Python registry engine

### 4.3 Deterministic Execution
Identical inputs yield identical outcomes. All operational procedures are:
- Content-addressed (UCKP canonical serialization)
- Replayable (no wall-clock dependency in logic)
- Auditable (full decision tree + audit trail)

### 4.4 Context-Aware
Every operation executes within a Universal Context Object (UCXI-000001) containing:
- Spatial (geo, zone, altitude)
- Temporal (planetary time, 12 calendar systems)
- Biological, Linguistic, Cultural, Jurisdictional, Environmental, Digital

---

## 5. Core Procedures

### 5.1 Governance Evaluation Procedure (GEP-001)

**Trigger**: Any deployment, configuration change, or new capability registration

**Steps**:
1. **Assemble Governance Input**
   - Repository ID, Epic ID
   - Governance Units (with ValidationSubject)
   - Repository Facts (coverage, dependencies, inventory)

2. **Execute Governance Pipeline**
   ```bash
   # Via JS Bridge
   const bridge = require('lib/governance-bridge.js');
   const result = await bridge.governRepository(repoId, epicId, units, facts);
   ```

3. **Evaluate Decision**
   - If `governed: true` → Proceed to deployment
   - If `governed: false` → Block with `blocking_reasons`

4. **Record Audit Trail**
   - Create audit records for each principle evaluation
   - Seal trail with content hash
   - Store in audit store

**Gate**: Audit gate must pass (test/audit-gate.js)

---

### 5.2 Registry Mutation Procedure (RMP-001)

**Trigger**: New domain, capability, owner, or concept registration

**Steps**:
1. **Propose Mutation**
   - Create registry entry in `_registry/<domain>.json`
   - Include: canonical ID, owner, metadata, provenance

2. **Validate Against Invariants**
   - CEL-INV-01: Complete metadata
   - CEL-INV-12: Deterministic identifier
   - CEL-INV-19: Registered executable

3. **Governance Review**
   - Run `evaluatePrinciples()` on affected repository
   - Verify no duplicate capabilities (CEL-INV-10)
   - Verify no duplicate owners (CEL-INV-11)

4. **Apply Mutation**
   - Commit to registry
   - Update registry index
   - Notify dependent services

5. **Post-Mutation Verification**
   - Run domain-map test (test/domain-map.js)
   - Run hard-coding ratchet (test/hard-coding-ratchet.js)

---

### 5.3 Context Resolution Procedure (CRP-001)

**Trigger**: Any operation requiring contextual adaptation (localization, pricing, compliance)

**Steps**:
1. **Build Universal Context Object**
   ```javascript
   const context = await uco.resolve({
     spatial: { country: 'US', region: 'CA', zone: 'americas' },
     temporal: { calendar: 'gregorian', timezone: 'America/Los_Angeles' },
     linguistic: { locale: 'en-US', direction: 'ltr' },
     cultural: { market: 'north-america', currency: 'USD' },
     jurisdictional: { regulation: ['CCPA', 'SOX'] },
     environmental: { carbonAware: true },
     digital: { platform: 'web', runtime: 'node24' }
   });
   ```

2. **Resolve Configuration**
   - Query registry for context-specific values
   - Apply precedence: constitutional > architectural > operational > observed > inferred

3. **Validate Resolution**
   - No unplaceable subjects (CEL-INV-09)
   - No illegal subjects (CEL-INV-08)
   - No hard-coded literals (CEL-INV-13)

---

### 5.4 Deployment Procedure (DEP-001)

**Trigger**: Release candidate ready for environment promotion

**Prerequisites**:
- All tests passing (npm test 100%)
- Governance evaluation: GOVERNED
- Audit gate: GREEN
- Domain-map test: 70 domains, 0 failures

**Steps**:
1. **Pre-Deployment Validation**
   ```bash
   npm run test              # All tests
   npm run audit-gate        # Constitutional audit
   npm run domain-map        # Registry integrity
   npm run hard-coding       # No literals
   ```

2. **Governance Check**
   ```bash
   node -e "
   const bridge = require('./lib/governance-bridge.js');
   const result = await bridge.governRepository('prod', 'release-1.0', units, facts);
   if (!result.governed) process.exit(1);
   "
   ```

3. **Context-Aware Configuration**
   - Resolve environment-specific config via CRP-001
   - Validate no environment literals in code

4. **Deploy with Rollback**
   - Blue-green or canary deployment
   - Health checks at 30s, 60s, 300s intervals
   - Automatic rollback on governance violation

5. **Post-Deployment Verification**
   - Smoke tests against live endpoints
   - Governance re-evaluation (ongoing)
   - Metrics baseline comparison

---

### 5.5 Incident Response Procedure (IRP-001)

**Trigger**: Service degradation, governance violation, constitutional breach

**Severity Levels**:
| Level | Definition | Response Time | Escalation |
|-------|------------|---------------|------------|
| SEV-1 | Constitutional breach / Data loss / Complete outage | 15 min | Immediate: Governance Bridge + Constitutional Authority |
| SEV-2 | Major capability degraded / Governance evaluation failing | 1 hour | Governance Bridge + Domain Owner |
| SEV-3 | Minor capability degraded / Performance anomaly | 4 hours | Domain Owner |
| SEV-4 | Cosmetic / Non-functional / Documentation | 24 hours | Assigned owner |

**Steps**:
1. **Detect & Classify**
   - Automated alerts from monitoring (metrics.md)
   - Manual reports via incident channel

2. **Assemble Response Team**
   - SEV-1: Governance Bridge, Constitutional Authority, Security, Domain Owner
   - SEV-2: Governance Bridge, Domain Owner
   - SEV-3/4: Domain Owner

3. **Contain**
   - Freeze affected repository (architecture freeze)
   - Disable violating capabilities
   - Preserve audit trail

4. **Investigate**
   - Query audit trail for root cause
   - Check governance decision tree
   - Verify registry integrity

5. **Remediate**
   - Apply fix via RMP-001 (registry) or DEP-001 (code)
   - Re-run governance pipeline
   - Verify GOVERNED status

6. **Close & Document**
   - Post-incident review within 5 business days
   - Update runbooks (runbooks/)
   - Update procedures if systemic

---

### 5.6 Capacity & Scaling Procedure (CSP-001)

**Trigger**: Metrics threshold breach (see metrics.md) or planned growth

**Steps**:
1. **Monitor** (continuous)
   - Repository governance evaluation latency
   - Registry query latency
   - Bridge subprocess spawn time
   - Audit trail write latency

2. **Plan**
   - Forecast based on 30-day trends
   - Identify bottlenecks (usually Python engine subprocess)

3. **Scale**
   - Horizontal: Add bridge worker processes
   - Vertical: Increase Python engine resources
   - Cache: Registry query results (TTL: 5 min)

4. **Validate**
   - Load test with governance pipeline
   - Verify no regression in decision determinism

---

### 5.7 Backup & Recovery Procedure (BRP-001)

**Scope**: Registry files, audit trails, governance reports, configuration

**Schedule**:
| Artifact | Frequency | Retention | Storage |
|----------|-----------|-----------|---------|
| Registry JSON | Every commit | Forever (git) | Git history |
| Audit Trails | Real-time | 7 years | Append-only store |
| Governance Reports | Per evaluation | 3 years | Content-addressed store |
| Configuration | On change | 1 year | Versioned config |

**Recovery Steps**:
1. **Registry**: `git restore _registry/` from known-good commit
2. **Audit Trails**: Replay from content-addressed store (verify integrity)
3. **Governance Reports**: Re-evaluate from repository facts (deterministic)
4. **Configuration**: Restore from versioned config store

**Test**: Quarterly recovery drill (documented in runbooks/disaster-recovery.md)

---

## 6. Tooling Reference

### 6.1 Governance Bridge (lib/governance-bridge.js)
```javascript
const bridge = require('lib/governance-bridge.js');

// Evaluate principles
const report = await bridge.evaluatePrinciples('repo-id');

// Build decision tree
const tree = await bridge.buildDecisionTree('repo-id');

// Create audit trail
const trail = await bridge.createAuditTrail('repo-id', events);

// Verify integrity
const valid = await bridge.verifyIntegrity(artifact, 'decision-tree' | 'audit-trail');

// Full governance pipeline
const result = await bridge.governRepository('repo-id', 'epic-id', units, facts);

// Export documentation
const docs = await bridge.exportGovernanceDocs();
```

### 6.2 Python CLI (engine/governance/cli.py)
```bash
# Evaluate principles
python cli.py evaluate repo-id

# Build decision tree
python cli.py decision-tree repo-id

# Create audit trail
python cli.py audit-trail repo-id < events.json

# Full governance pipeline
python cli.py govern - < input.json

# Check status
python cli.py status repo-id

# Export docs
python cli.py export-docs

# Verify artifact
python cli.py verify decision-tree < tree.json
python cli.py verify audit-trail < trail.json
```

### 6.3 Registry Tools
```bash
# Validate all registries
npm run registry:validate

# Check domain map
npm run domain-map

# Check hard-coding
npm run hard-coding
```

---

## 7. Compliance & Audit

### 7.1 Continuous Compliance
- Every deployment runs governance pipeline (GEP-001)
- Every registry change runs domain-map test
- Every code change runs hard-coding ratchet
- Audit gate runs on every CI build

### 7.2 Evidence Retention
- Audit trails: 7 years (CEL-04, CEL-07)
- Governance reports: 3 years
- Decision trees: 3 years
- Registry mutations: Forever (git)

### 7.3 External Audit Support
- Export governance docs: `bridge.exportGovernanceDocs()`
- Export audit report: `auditStore.exportReport(repositoryId)`
- Verify artifact integrity: `bridge.verifyIntegrity(artifact, type)`

---

## 8. Version History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-02 | Governance Bridge | Initial version |

---

## 9. Related Documents

- [Operational Metrics](metrics.md)
- [Incident Response Playbook](incident-response.md)
- [Operational Runbooks](runbooks/)
- [Operational SLAs](sla.md)
- [Governance Engine Documentation](../governance/)
- [Constitutional Execution Law (UCOS-CEL-0001)](../../related/ucos-consolidation/engine/constitution/law.py)
- [Registry Files](../../_registry/)