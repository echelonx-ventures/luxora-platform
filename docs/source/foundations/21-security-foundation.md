# UCOS Ω∞ — Security Foundation

**Foundation:** Security
**Architecture Domain:** Security
**Canonical Owner:** Security
**Registry Entry:** `_registry/business-domains.json` → foundation: "Security"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Security foundation defines security, encryption, cryptography, key management, credentials, authentication, threats, attacks, vulnerabilities, fraud, zero trust, intrusion, malware, passwords, passkeys, MFA, SSO. Security and compliance are on by default; tenants may tighten but never weaken below platform baseline (LAW-023).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Security Policy | A set of security rules | `security_policy` |
| Encryption Key | A cryptographic key | `encryption_key` |
| Credential | An authentication secret | `credential` |
| Authentication Factor | An authentication method | `auth_factor` |
| Threat | A potential security threat | `threat` |
| Vulnerability | A known weakness | `vulnerability` |
| Security Event | A security-relevant occurrence | `security_event` |
| Trust Boundary | A security domain boundary | `trust_boundary` |

---

## Schemas

- **Security Policy Schema:** `policy_id`, `name`, `version`, `rules[]`, `floor`, `enforcement`, `status`, `updated_at`, `updated_by`
- **Encryption Key Schema:** `key_id`, `algorithm`, `key_material`, `purpose`, `rotation_schedule`, `status`, `created_at`, `rotated_at`
- **Credential Schema:** `credential_id`, `party_id`, `type`, `hashed_secret`, `salt`, `algorithm`, `created_at`, `expires_at`, `last_used`, `status`
- **Auth Factor Schema:** `factor_id`, `party_id`, `type`, `config{}`, `verified`, `verified_at`, `status`
- **Threat Schema:** `threat_id`, `name`, `category`, `severity`, `indicators[]`, `mitigations[]`, `status`, `detected_at`
- **Vulnerability Schema:** `vuln_id`, `cve_id`, `component`, `version`, `severity`, `description`, `patch_available`, `status`, `discovered_at`
- **Security Event Schema:** `event_id`, `type`, `severity`, `source`, `target`, `details{}`, `timestamp`, `correlated_events[]`
- **Trust Boundary Schema:** `boundary_id`, `name`, `domains[]`, `controls[]`, `classification`, `status`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `security.policy.set` | Set security policy | Security |
| `security.key.rotate` | Rotate encryption key | Security |
| `security.credential.verify` | Verify credential | Security |
| `security.factor.enroll` | Enroll auth factor | Security |
| `security.threat.detect` | Detect threat | Security |
| `security.vulnerability.scan` | Scan for vulnerabilities | Security |
| `security.event.log` | Log security event | Security |
| `security.boundary.enforce` | Enforce trust boundary | Security |

---

## Laws & Invariants

- **LAW-023 (Security Floor):** Baseline cannot be weakened; tightening kept.
- **LAW-024 (Immutable Record):** Security events in audit chain.
- **LAW-004 (Constitutional Governance):** Security governed, not bypassed.
- **CEL-07 (Dirty State Not Measurable):** Security checks read committed state.
- **CEL-16 (Authorities Independent):** Security doesn't embed other domain primitives.

---

## UMB References

- **UMB-015:** Security Architecture (core security model)
- **UMB-017:** Certification Architecture (security certification)
- **UMB-007:** Traceability Architecture (security traceability)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/certification/` (10 files), `engine/validation/`, `engine/acceptance/`
- **JS Platform:** `lib/authz.js`, `lib/security.js`, `lib/webauthn.js`, `lib/mfa.js`, `lib/idempotency.js`
- **Routes:** `lib/routes/authz.js`, `lib/routes/security.js`, `lib/routes/auth.js`
- **Tests:** `test/authz.js`, `test/security.js`, `test/webauthn.js`, `test/mfa.js`, `test/security.js`

---

## Registry Mapping

```json
{
  "foundation": "Security",
  "domains": ["Security", "Encryption", "Cryptography", "Key Management", "Credentials", "Authentication", "Threats", "Attacks", "Vulnerabilities", "Fraud", "Zero Trust", "Intrusion", "Malware", "Passwords", "Passkeys", "MFA", "SSO"],
  "owner": "Security",
  "primitives": ["security_policy", "encryption_key", "credential", "auth_factor", "threat", "vulnerability", "security_event", "trust_boundary"],
  "capabilities": ["security.policy.set", "security.key.rotate", "security.credential.verify", "security.factor.enroll", "security.threat.detect", "security.vulnerability.scan", "security.event.log", "security.boundary.enforce"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*