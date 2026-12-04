# UCOS Ω∞ — Authority Foundation

**Foundation:** Authority
**Architecture Domain:** Constitutional
**Canonical Owner:** Authority
**Registry Entry:** `_registry/business-domains.json` → foundation: "Authority"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Authority foundation defines permissions, access control, authorization (RBAC/ABAC), delegation, ownership, entitlements, rights, and grants. No subject is its own authority (LAW-007, CEL-05).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Permission | A declared permission that can be granted | `permission` |
| Role | A collection of permissions | `role` |
| Grant | A permission assigned to a party | `grant` |
| Delegation | Transfer of authority from one party to another | `delegation` |
| Entitlement | A computed effective permission for a party | `entitlement` |
| Access Policy | Rules governing access to a resource | `access_policy` |

---

## Schemas

- **Permission Schema:** `permission_id`, `name`, `description`, `resource`, `action`, `constraints`
- **Role Schema:** `role_id`, `name`, `description`, `permissions[]`, `inherits[]`
- **Grant Schema:** `grant_id`, `party_id`, `permission_id`, `resource_id`, `granted_by`, `granted_at`, `expires_at`, `conditions`
- **Delegation Schema:** `delegation_id`, `delegator_id`, `delegatee_id`, `permissions[]`, `scope`, `expires_at`, `revocable`
- **Access Policy Schema:** `policy_id`, `resource_type`, `rules[]`, `default_deny`, `version`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `authority.grant` | Grant a permission to a party | Authority |
| `authority.revoke` | Revoke a grant | Authority |
| `authority.delegate` | Delegate authority to another party | Authority |
| `authority.check` | Check if a party has a permission | Authority |
| `authority.entitlements` | Compute effective entitlements for a party | Authority |

---

## Laws & Invariants

- **LAW-007 (Single Ownership And Contract):** No concept exists without an owner, no capability without a boundary, no boundary without a contract.
- **LAW-004 (Constitutional Governance):** Every capability, change, evolution, and autonomous action is governed.
- **CEL-05 (No Subject Is Its Own Authority):** Authority relations are acyclic; no self-attestation.
- **CEL-16 (Authorities Are Independent):** No domain owns another domain's concern.

---

## UMB References

- **UMB-001:** Master Book Architecture (authority as navigational concept)
- **UMB-008:** Change Architecture (authority over changes)
- **UMB-017:** Certification Architecture (authority to certify)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/constitution/authority.py`, `engine/governance/contracts.py`
- **JS Platform:** `lib/authz.js`, `lib/prbac.js`
- **Routes:** `lib/routes/authz.js`, `lib/routes/roles.js`
- **Tests:** `test/authz.js`, `test/prbac.js`

---

## Registry Mapping

```json
{
  "foundation": "Authority",
  "domains": ["Authority", "Security"],
  "owner": "Authority",
  "primitives": ["permission", "role", "grant", "delegation", "entitlement", "access_policy"],
  "capabilities": ["authority.grant", "authority.revoke", "authority.delegate", "authority.check", "authority.entitlements"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*