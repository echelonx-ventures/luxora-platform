# UCOS Ω∞ — Audit Foundation

**Foundation:** Audit
**Architecture Domain:** Security
**Canonical Owner:** Audit
**Registry Entry:** `_registry/business-domains.json` → foundation: "Audit"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Audit foundation defines the immutable, append-only, hash-chained record of every change and access to sensitive data. No one can edit an audit record (LAW-024).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Audit Log Entry | A single immutable record in the audit chain | `audit_log_entry` |
| Audit Chain | The hash-chained sequence of audit entries | `audit_chain` |
| Audit Trail | The complete history for a subject | `audit_trail` |
| Audit Query | A verifiable query against the audit chain | `audit_query` |

---

## Schemas

- **Audit Log Entry Schema:** `entry_id`, `previous_hash`, `timestamp`, `actor`, `action`, `subject`, `subject_type`, `changes`, `hash`
- **Audit Chain Schema:** `chain_id`, `genesis_hash`, `head_hash`, `entry_count`, `last_verified`
- **Audit Trail Schema:** `trail_id`, `subject_id`, `subject_type`, `entries[]`, `integrity_verified`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `audit.write` | Append an entry to the audit chain | Audit |
| `audit.verify` | Verify integrity of audit chain | Audit |
| `audit.query` | Query audit trail for a subject | Audit |
| `audit.export` | Export audit trail for compliance | Audit |

---

## Laws & Invariants

- **LAW-024 (Immutable Record):** Every change and access to sensitive data is recorded in an append-only, hash-chained record that no one can edit.
- **CEL-07 (Dirty State Not Measurable):** Verification and audit read only constitutionally committed state.
- **CEL-10 (System Enforces):** Audit chain integrity is enforced by the repository, not by people following rules.

---

## UMB References

- **UMB-007:** Traceability Architecture (bidirectional traceability)
- **UMB-016:** Control Tower Architecture (audit health monitoring)
- **UMB-017:** Certification Architecture (audit evidence for certification)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/certification/evidence.py`, `engine/security/audit.py`
- **JS Platform:** `lib/audit.js`, `lib/security.js` (hash-chained audit log)
- **Routes:** `lib/routes/audit.js`
- **Tests:** `test/audit.js`, `test/security.js`

---

## Registry Mapping

```json
{
  "foundation": "Audit",
  "domains": ["Audit"],
  "owner": "Audit",
  "primitives": ["audit_log_entry", "audit_chain", "audit_trail", "audit_query"],
  "capabilities": ["audit.write", "audit.verify", "audit.query", "audit.export"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*