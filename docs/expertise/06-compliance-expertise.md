# Compliance Domain Expertise Model

**Foundation:** Compliance
**Architecture Domain:** Security
**Canonical Owner:** Compliance
**Registry Entry:** `_registry/business-domains.json` → foundation: "Compliance"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Compliance foundation. The Compliance foundation governs compliance, regulation, consent, privacy, GDPR, retention, legal hold, data subject, residency, sovereignty, and ethics. Expertise in this domain covers the design, implementation, and governance of compliance systems that satisfy global regulatory requirements.

---

## Expertise Areas

### 1. Regulatory Frameworks
- **GDPR**: Data protection, rights, DPIA, DPO, cross-border transfers
- **CCPA/CPRA**: Consumer rights, opt-out, deletion, non-discrimination
- **HIPAA**: PHI, BAA, minimum necessary, breach notification
- **PCI-DSS**: Cardholder data, SAQ, ASV scans, penetration testing
- **SOX**: Financial controls, audit trails, segregation of duties
- **Industry-specific**: FERPA, GLBA, FISMA, NERC-CIP, FedRAMP

### 2. Consent & Preference Management
- **Consent models**: Explicit, implicit, legitimate interest, contractual
- **Granularity**: Purpose-specific, channel-specific, partner-specific
- **Lifecycle**: Given, withdrawn, expired, renewed, versioned
- **Proof**: Timestamped, versioned, auditable, portable

### 3. Data Subject Rights
- **Access**: Data export, portability, format requirements
- **Rectification**: Correction workflows, verification, notification
- **Erasure**: Right to be forgotten, exceptions, backup handling
- **Restriction**: Processing limitation, technical enforcement
- **Objection**: Automated decision-making, profiling, direct marketing

### 4. Data Residency & Sovereignty
- **Geographic boundaries**: Country, region, cloud provider regions
- **Data localization**: Storage, processing, backup, disaster recovery
- **Cross-border transfers**: SCCs, BCRs, adequacy decisions, derogations
- **Sovereign cloud**: Government, defense, critical infrastructure

### 5. Retention & Legal Hold
- **Retention schedules**: Regulatory, business, legal requirements
- **Classification-based**: Sensitivity, regulatory, contractual
- **Legal hold**: Litigation, investigation, regulatory inquiry
- **Disposition**: Secure deletion, certificates, audit trail

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `RegulatoryFramework` | Regulation definition and mapping | STANDARD | CONSTITUTIONAL |
| `ConsentPolicy` | Consent collection and management rules | POLICY | CONSTITUTIONAL |
| `DataSubjectRequest` | DSAR workflow and fulfillment | RULE | ENGINEERING |
| `RetentionSchedule` | Data retention and disposition rules | CONSTRAINT | CONSTITUTIONAL |
| `LegalHoldOrder` | Preservation order with scope | CONSTRAINT | CONSTITUTIONAL |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `compliance.map` | Map regulations to system controls | Legal review certification |
| `compliance.consent` | Manage consent lifecycle | Consent audit verification |
| `compliance.dsar` | Fulfill data subject requests | SLA compliance metrics |
| `compliance.residency` | Enforce data residency | Infrastructure attestation |
| `compliance.retain` | Execute retention/disposition | Disposition certificates |

---

## Evolution Rules

1. **Regulatory mappings require legal authority** — CEL-05 (constitutional)
2. **Consent policies are versioned and immutable** — SUPERSESSION for changes
3. **DSAR workflows have statutory deadlines** — SLA enforcement via Runtime
4. **Retention schedules require legal/compliance ratification** — CEL-05
5. **Legal holds are immediate and irrevocable until lifted** — Lifecycle: OPERATIONAL

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Audit** | `compliance.audit` | Compliance evidence via Audit foundation |
| **Security** | `compliance.crypto` | Encryption standards via Security foundation |
| **Identity** | `compliance.subject` | Data subject identity via Identity foundation |
| **Context** | `compliance.jurisdiction` | Jurisdictional rules via Context foundation |
| **Knowledge** | `compliance.cko` | Compliance rules as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Compliance",
  "domains": ["Security", "Regulatory", "GDPR", "Privacy", "Consent", "Residency", "Retention"],
  "owner": "Compliance",
  "primitives": ["RegulatoryFramework", "ConsentPolicy", "DataSubjectRequest", "RetentionSchedule", "LegalHoldOrder"],
  "capabilities": ["compliance.map", "compliance.consent", "compliance.dsar", "compliance.residency", "compliance.retain"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/security/compliance.py`
- **JS Platform**: `lib/compliance.js`
- **Routes**: `lib/routes/compliance.js`
- **Tests**: `test/compliance.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Regulatory coverage | CEL-18 | Registry mapping completeness |
| Consent enforceability | CEL-09 | Consent policy certification |
| DSAR timeliness | CEL-11 | SLA measurement |
| Residency enforcement | CEL-16 | Infrastructure certification |
| Retention execution | CEL-04 | Gateway mutation audit |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*