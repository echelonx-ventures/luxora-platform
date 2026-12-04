# Audit Domain Expertise Model

**Foundation:** Audit
**Architecture Domain:** Security
**Canonical Owner:** Audit
**Registry Entry:** `_registry/business-domains.json` → foundation: "Audit"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Audit foundation. The Audit foundation governs audit trails, audit logs, and audit processes — the immutable, tamper-evident record of all significant events in the system. Expertise in this domain covers the design, implementation, and governance of audit systems that satisfy regulatory, compliance, and forensic requirements.

---

## Expertise Areas

### 1. Audit Trail Architecture
- **Immutable logs**: Append-only, cryptographically chained (hash chains, Merkle trees)
- **Event schemas**: Structured events with canonical field definitions
- **Partitioning**: By tenant, domain, time, sensitivity level
- **Retention policies**: Legal hold, regulatory requirements, business needs

### 2. Audit Log Integrity
- **Tamper evidence**: Hash chains, digital signatures, trusted timestamping
- **Verification**: Continuous verification, on-demand proofs, third-party audit
- **Non-repudiation**: Cryptographic binding of actor, action, time, context
- **Completeness**: Gap detection, sequence numbering, heartbeat events

### 3. Audit Processes
- **Collection**: Agent-based, API-based, log forwarding, sidecar patterns
- **Enrichment**: Context injection, identity resolution, classification tagging
- **Query & analysis**: Time-range, actor, action, correlation, anomaly detection
- **Reporting**: Compliance reports, forensic timelines, executive summaries

### 4. Regulatory & Compliance
- **SOX**: Financial system audit trails
- **GDPR**: Data processing records, consent logs
- **HIPAA**: PHI access audit trails
- **PCI-DSS**: Cardholder data access logs
- **Custom regimes**: Industry-specific requirements

### 5. Forensic Readiness
- **Evidence preservation**: Chain of custody, legal hold, export formats
- **Timeline reconstruction**: Event correlation, causal analysis
- **Attribution**: Actor identification, session binding, device fingerprinting
- **Admissibility**: Standards for court/regulator acceptance

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `AuditEventSchema` | Canonical event structure definition | STANDARD | ARCHITECTURAL |
| `AuditTrailConfig` | Trail partitioning, retention, integrity config | POLICY | CONSTITUTIONAL |
| `AuditVerificationProof` | Cryptographic proof of log integrity | EVIDENCE | ENGINEERING |
| `AuditFinding` | Audit result with evidence and remediation | FACT | ENGINEERING |
| `LegalHold` | Preservation order for audit data | CONSTRAINT | CONSTITUTIONAL |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `audit.collect` | Collect events from all system components | Collector certification |
| `audit.verify` | Verify log integrity continuously | Cryptographic proof validation |
| `audit.query` | Query audit trails with complex filters | Index performance benchmarks |
| `audit.report` | Generate compliance/forensic reports | Template validation |
| `audit.preserve` | Apply legal holds, export evidence | Chain-of-custody procedures |

---

## Evolution Rules

1. **Audit event schemas are versioned and never mutated** — new versions via SUPERSESSION
2. **Log integrity proofs are generated per append** — CEL-06 (replay to fixed point)
3. **Retention policies require legal/compliance authority** — CEL-05
4. **Legal holds are immutable once applied** — Lifecycle: OPERATIONAL → ARCHIVED only
5. **Schema evolution maintains backward compatibility** — Extensibility by registration (CEL-19)

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Security** | `audit.crypto` | Cryptographic primitives via Security foundation |
| **Identity** | `audit.actor` | Actor identity resolution via Identity foundation |
| **Compliance** | `audit.regulatory` | Regulatory mapping via Compliance foundation |
| **Knowledge** | `audit.cko` | Audit findings as CKOs via Knowledge foundation |
| **Context** | `audit.context` | Event context enrichment via Context foundation |

---

## Registry Mapping

```json
{
  "foundation": "Audit",
  "domains": ["Security", "Audit Trails", "Log Integrity", "Compliance", "Forensics"],
  "owner": "Audit",
  "primitives": ["AuditEventSchema", "AuditTrailConfig", "AuditVerificationProof", "AuditFinding", "LegalHold"],
  "capabilities": ["audit.collect", "audit.verify", "audit.query", "audit.report", "audit.preserve"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/security/audit.py`
- **JS Platform**: `lib/audit.js`
- **Routes**: `lib/routes/audit.js`
- **Tests**: `test/audit.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Tamper-evident logs | CEL-04 | `audit.verify` capability |
| Complete event capture | CEL-09 | Collector certification |
| Non-repudiation | CEL-05 | Digital signature verification |
| Regulatory mapping | CEL-18 | Registry registration |
| Legal hold enforcement | CEL-03 | Gateway mutation control |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*