# Authority Domain Expertise Model

**Foundation:** Authority
**Architecture Domain:** Constitution
**Canonical Owner:** Authority
**Registry Entry:** `_registry/business-domains.json` → foundation: "Authority"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Authority foundation. The Authority foundation governs permissions, access control, authorization (RBAC/ABAC), delegation, ownership, entitlements, rights, and grants. Expertise in this domain covers the design, implementation, and governance of authorization systems that enforce constitutional authority boundaries.

---

## Expertise Areas

### 1. Authorization Models
- **RBAC**: Role-based access control with role hierarchies
- **ABAC**: Attribute-based access control with policy evaluation
- **ReBAC**: Relationship-based access control (graph-based)
- **PBAC**: Policy-based access control (OPA/Rego, Cedar)

### 2. Permission Architecture
- **Permission primitives**: Resource, action, condition, effect
- **Permission sets**: Bundles, profiles, templates
- **Dynamic permissions**: Context-aware, time-bound, location-bound
- **Permission inheritance**: Role hierarchies, group nesting, delegation chains

### 3. Delegation & Impersonation
- **Delegation tokens**: Scoped, time-limited, auditable
- **Impersonation**: Service-to-service, admin-to-user, audit trails
- **Proxy authorization**: On-behalf-of flows, token exchange
- **Revocation**: Immediate, cascading, scheduled

### 4. Ownership & Entitlements
- **Ownership model**: Single owner, shared ownership, stewardship
- **Entitlement calculation**: Quotas, limits, consumption tracking
- **Rights management**: Grant, revoke, modify, transfer
- **Succession**: Ownership transfer, emergency access

### 5. Authorization Governance
- **Policy authoring**: Versioned, tested, reviewed policies
- **Policy simulation**: Dry-run, impact analysis, what-if
- **Compliance mapping**: Regulatory requirements to policies
- **Access reviews**: Periodic, triggered, automated certification

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `AuthPolicy` | Authorization policy definition | POLICY | CONSTITUTIONAL |
| `PermissionSet` | Named collection of permissions | STANDARD | ARCHITECTURAL |
| `RoleDefinition` | Role with permissions and hierarchy | STANDARD | ARCHITECTURAL |
| `DelegationGrant` | Delegation token with scope and expiry | FACT | ENGINEERING |
| `OwnershipRecord` | Canonical ownership assertion | FACT | CONSTITUTIONAL |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `authority.evaluate` | Evaluate authorization decisions | Policy engine certification |
| `authority.delegate` | Create and manage delegation grants | Audit trail verification |
| `authority.review` | Conduct access reviews and certifications | Review workflow completion |
| `authority.simulate` | Simulate policy changes | Simulation engine validation |
| `authority.govern` | Govern policy lifecycle | Constitutional ratification |

---

## Evolution Rules

1. **Authorization policies require constitutional authority** — CEL-05 (no self-authority)
2. **Permission changes are audited immutably** — Audit foundation contract
3. **Delegation grants expire and cannot be extended** — New grant required
4. **Ownership transfers require dual authorization** — CEL-05 (no single authority)
5. **Policy versions are immutable** — SUPERSESSION for changes

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Identity** | `authority.subject` | Subject identity via Identity foundation |
| **Audit** | `authority.audit` | Authorization decisions via Audit foundation |
| **Security** | `authority.crypto` | Cryptographic tokens via Security foundation |
| **Knowledge** | `authority.cko` | Policies as CKOs via Knowledge foundation |
| **Context** | `authority.context` | Context-aware decisions via Context foundation |

---

## Registry Mapping

```json
{
  "foundation": "Authority",
  "domains": ["Constitution", "Authorization", "RBAC", "ABAC", "Delegation", "Ownership"],
  "owner": "Authority",
  "primitives": ["AuthPolicy", "PermissionSet", "RoleDefinition", "DelegationGrant", "OwnershipRecord"],
  "capabilities": ["authority.evaluate", "authority.delegate", "authority.review", "authority.simulate", "authority.govern"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/constitution/authority.py`
- **JS Platform**: `lib/authz.js`
- **Routes**: `lib/routes/authz.js`
- **Tests**: `test/authz.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Policy decidability | CEL-03 | Policy engine termination proof |
| No privilege escalation | CEL-05 | Delegation chain validation |
| Audit completeness | CEL-09 | Decision logging certification |
| Context isolation | CEL-16 | Domain boundary enforcement |
| Configuration-driven | CEL-15 | Policy-as-code deployment |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*