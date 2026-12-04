# UCOS Ω∞ — Compliance Foundation

**Foundation:** Compliance
**Architecture Domain:** Security
**Canonical Owner:** Compliance
**Registry Entry:** `_registry/business-domains.json` → foundation: "Compliance"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Compliance foundation defines regulations, controls, consent, privacy, GDPR, retention, legal hold, data subject, residency, sovereignty, and ethics. Compliance owns obligations, controls, evidence, consent, subject requests, and retention (DEC-011).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Regulation | A legal requirement the platform must satisfy | `regulation` |
| Control | A measure to satisfy a regulation | `control` |
| Consent | A party's agreement to data processing | `consent` |
| Privacy Policy | A declaration of data handling practices | `privacy_policy` |
| Retention Rule | How long data is kept | `retention_rule` |
| Legal Hold | Preservation order for data | `legal_hold` |
| Data Subject Request | A party's exercise of rights | `data_subject_request` |
| Residency Rule | Where data must be stored | `residency_rule` |
| Sovereignty Rule | Jurisdictional data governance | `sovereignty_rule` |

---

## Schemas

- **Regulation Schema:** `regulation_id`, `name`, `jurisdiction`, `scope`, `requirements[]`, `effective_date`, `status`
- **Control Schema:** `control_id`, `regulation_id`, `name`, `description`, `implementation`, `evidence_required`, `frequency`, `owner`
- **Consent Schema:** `consent_id`, `party_id`, `purpose`, `granted`, `granted_at`, `revoked_at`, `version`, `evidence`
- **Privacy Policy Schema:** `policy_id`, `version`, `jurisdiction`, `content`, `effective_date`, `supersedes`
- **Retention Rule Schema:** `rule_id`, `data_type`, `jurisdiction`, `period`, `action`, `conditions[]`
- **Legal Hold Schema:** `hold_id`, `subject_id`, `subject_type`, `reason`, `issued_by`, `issued_at`, `lifted_at`, `status`
- **Data Subject Request Schema:** `request_id`, `party_id`, `type`, `status`, `requested_at`, `completed_at`, `response`
- **Residency Rule Schema:** `rule_id`, `data_type`, `jurisdiction`, `allowed_regions[]`, `enforcement`
- **Sovereignty Rule Schema:** `rule_id`, `jurisdiction`, `data_categories[]`, `requirements[]`, `enforcement`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `compliance.regulation.check` | Check regulation applicability | Compliance |
| `compliance.control.implement` | Implement a control | Compliance |
| `compliance.consent.record` | Record consent | Compliance |
| `compliance.consent.revoke` | Revoke consent | Compliance |
| `compliance.retention.apply` | Apply retention rules | Compliance |
| `compliance.legal_hold.place` | Place legal hold | Compliance |
| `compliance.subject_request.process` | Process data subject request | Compliance |
| `compliance.residency.enforce` | Enforce residency rules | Compliance |
| `compliance.sovereignty.enforce` | Enforce sovereignty rules | Compliance |

---

## Laws & Invariants

- **LAW-023 (Security Floor):** Compliance baseline cannot be weakened.
- **LAW-024 (Immutable Record):** Compliance evidence in audit chain.
- **CEL-04 (Mutation Through Gateway):** Compliance changes go through gateway.
- **CEL-14 (Explainability):** Compliance actions must be explainable.

---

## UMB References

- **UMB-007:** Traceability Architecture (compliance evidence trail)
- **UMB-015:** Security Architecture (compliance as security control)
- **UMB-017:** Certification Architecture (compliance certification)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/compliance/` (planned)
- **JS Platform:** `lib/compliance.js`
- **Routes:** `lib/routes/compliance.js`
- **Tests:** `test/compliance.js`

---

## Registry Mapping

```json
{
  "foundation": "Compliance",
  "domains": ["Regulations", "Controls", "Consent", "Privacy", "GDPR", "Retention", "Legal Hold", "Data Subject", "Residency", "Sovereignty", "Ethics"],
  "owner": "Compliance",
  "primitives": ["regulation", "control", "consent", "privacy_policy", "retention_rule", "legal_hold", "data_subject_request", "residency_rule", "sovereignty_rule"],
  "capabilities": ["compliance.regulation.check", "compliance.control.implement", "compliance.consent.record", "compliance.consent.revoke", "compliance.retention.apply", "compliance.legal_hold.place", "compliance.subject_request.process", "compliance.residency.enforce", "compliance.sovereignty.enforce"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*