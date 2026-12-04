# UCOS Ω∞ — Identity Foundation

**Foundation:** Identity
**Architecture Domain:** Foundations
**Canonical Owner:** Identity
**Registry Entry:** `_registry/business-domains.json` → foundation: "Identity"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Identity foundation defines identity, identifiers, entities, existence, intent, naming, UUIDs, and canonical IDs. Every executable artifact SHALL carry an identifier the identity authority could have minted (CEL-03, identity_complete).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Entity | A thing that exists and has identity | `entity` |
| Identifier | A unique reference for an entity | `identifier` |
| Canonical ID | The authoritative identifier for an entity | `canonical_id` |
| Identity Provider | A source of identity assertions | `identity_provider` |
| Identity Claim | An assertion about an entity's identity | `identity_claim` |
| Existence Proof | Evidence that an entity exists | `existence_proof` |

---

## Schemas

- **Entity Schema:** `entity_id`, `type_id`, `canonical_id`, `name`, `status`, `created_at`, `created_by`, `metadata{}`, `version`
- **Identifier Schema:** `identifier_id`, `entity_id`, `scheme`, `value`, `is_canonical`, `issued_by`, `issued_at`, `expires_at`, `status`
- **Canonical ID Schema:** `canonical_id`, `entity_id`, `value`, `minted_by`, `minted_at`, `hash`
- **Identity Provider Schema:** `provider_id`, `name`, `type`, `config{}`, `supported_claims[]`, `status`
- **Identity Claim Schema:** `claim_id`, `entity_id`, `provider_id`, `claim_type`, `value`, `verified`, `verified_at`, `expires_at`
- **Existence Proof Schema:** `proof_id`, `entity_id`, `proof_type`, `evidence`, `verified`, `verified_at`, `verifier_id`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `identity.entity.create` | Create an entity | Identity |
| `identity.entity.resolve` | Resolve entity by identifier | Identity |
| `identity.canonical.mint` | Mint a canonical ID | Identity |
| `identity.provider.register` | Register identity provider | Identity |
| `identity.claim.verify` | Verify identity claim | Identity |
| `identity.proof.validate` | Validate existence proof | Identity |

---

## Laws & Invariants

- **LAW-001 (Zero Hard Coding):** No business concept (person, organisation) modelled as primitive.
- **LAW-007 (Single Ownership):** Every entity has one canonical owner.
- **LAW-008 (Independent Authorities):** Identity doesn't embed Party or Security primitives.
- **CEL-03 (Legality Proven):** Identity must be complete before execution.
- **CEL-12 (Hard Coding Forbidden):** No literal identity concepts in code.

---

## UMB References

- **UMB-003:** Identity Architecture (core identity model)
- **UMB-005:** Registry Architecture (identity in registry)
- **UMB-007:** Traceability Architecture (identity traceability)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/identity/resolution.py` (planned), `engine/nucleus/authority.py`
- **JS Platform:** `lib/identity.js`, `lib/webauthn.js`, `lib/mfa.js`, `lib/session-sweep.js`
- **Routes:** `lib/routes/identity.js`, `lib/routes/auth.js`
- **Tests:** `test/identity.js`, `test/identity-modes.js`, `test/webauthn.js`, `test/mfa.js`

---

## Registry Mapping

```json
{
  "foundation": "Identity",
  "domains": ["Identity", "Identifiers", "Entities", "Existence", "Intent", "Naming", "UUIDs", "Canonical IDs"],
  "owner": "Identity",
  "primitives": ["entity", "identifier", "canonical_id", "identity_provider", "identity_claim", "existence_proof"],
  "capabilities": ["identity.entity.create", "identity.entity.resolve", "identity.canonical.mint", "identity.provider.register", "identity.claim.verify", "identity.proof.validate"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*