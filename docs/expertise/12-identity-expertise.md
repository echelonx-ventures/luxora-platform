# Identity Domain Expertise Model

**Foundation:** Identity
**Architecture Domain:** Foundations
**Canonical Owner:** Identity
**Registry Entry:** `_registry/business-domains.json` → foundation: "Identity"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Identity foundation. The Identity foundation governs identity, identifiers, entities, existence, intent, naming, UUIDs, and canonical IDs. Expertise in this domain covers the design, implementation, and governance of identity systems.

---

## Expertise Areas

### 1. Identity Models
- **Entity identity**: Persons, organizations, devices, services, agents
- **Identifier schemes**: UUID, ULID, DID, Handle, Email, Phone, Custom
- **Identity proofing**: Verification levels, evidence, assurance
- **Pseudonymity & anonymity**: Linkable, unlinkable, selective disclosure

### 2. Authentication & Verification
- **Auth factors**: Knowledge, possession, inherence, context
- **MFA/2FA**: TOTP, WebAuthn, push, SMS, hardware keys
- **Passwordless**: Magic links, passkeys, biometrics, certificates
- **Session management**: Tokens, refresh, revocation, device trust

### 3. Identity Federation & SSO
- **Protocols**: SAML, OIDC, OAuth 2.0, WS-Federation, SCIM
- **Trust frameworks**: Metadata, certificates, policy enforcement
- **Identity providers**: Enterprise, social, government, decentralized
- **Just-in-time provisioning**: Account linking, attribute mapping

### 4. Authorization Context
- **Identity claims**: Attributes, roles, groups, permissions, entitlements
- **Token formats**: JWT, SAML assertions, PASETO, custom
- **Claim transformation**: Mapping, filtering, enrichment, validation
- **Contextual identity**: Device, location, network, behavioral

### 5. Identity Lifecycle & Governance
- **Provisioning**: Creation, activation, modification, deprovisioning
- **Access reviews**: Certification, attestation, remediation
- **Privileged access**: PAM, just-in-time, session recording
- **Identity analytics**: Risk scoring, anomaly detection, compliance

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `IdentitySchema` | Entity identity schema definition | STANDARD | ARCHITECTURAL |
| `AuthPolicy` | Authentication policy and rules | POLICY | CONSTITUTIONAL |
| `IdPConfig` | Identity provider configuration | STANDARD | ENGINEERING |
| `ProvisioningRule` | Identity lifecycle automation rule | RULE | ENGINEERING |
| `AccessCertification` | Access review certification record | EVIDENCE | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `identity.resolve` | Resolve identifier to entity | Resolution accuracy benchmarks |
| `identity.authenticate` | Authenticate entity | Auth success/failure metrics |
| `identity.federate` | Federate with external IdPs | Federation test suite |
| `identity.provision` | Provision/deprovision identities | Lifecycle automation tests |
| `identity.govern` | Govern identity lifecycle | Certification completion rates |

---

## Evolution Rules

1. **Identity schemas are versioned and immutable** — SUPERSESSION for changes
2. **Auth policies require constitutional authority** — CEL-05
3. **IdP configs are generated from declarations** — CEL-17
4. **Provisioning rules follow lifecycle transitions** — CEL-12
5. **Access certifications are immutable evidence** — CEL-04

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Authority** | `identity.authz` | Authorization via Authority foundation |
| **Security** | `identity.crypto` | Cryptographic ops via Security foundation |
| **Audit** | `identity.audit` | Identity events via Audit foundation |
| **Context** | `identity.context` | Contextual identity via Context foundation |
| **Knowledge** | `identity.cko` | Identity schemas as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Identity",
  "domains": ["Foundations", "Identity", "Authentication", "Federation", "IAM", "Zero Trust"],
  "owner": "Identity",
  "primitives": ["IdentitySchema", "AuthPolicy", "IdPConfig", "ProvisioningRule", "AccessCertification"],
  "capabilities": ["identity.resolve", "identity.authenticate", "identity.federate", "identity.provision", "identity.govern"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/identity/resolution.py`
- **JS Platform**: `lib/identity.js`
- **Routes**: `lib/routes/identity.js`
- **Tests**: `test/identity.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Resolution uniqueness | CEL-18 | Registry mapping |
| Auth policy enforcement | CEL-03 | Policy engine certification |
| Federation security | CEL-06 | Protocol compliance tests |
| Provisioning accuracy | CEL-04 | Gateway mutation audit |
| Certification completeness | CEL-11 | Review cycle metrics |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*