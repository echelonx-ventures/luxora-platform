# UCOS Ω∞ — Party Foundation

**Foundation:** Party
**Architecture Domain:** Foundations
**Canonical Owner:** Party
**Registry Entry:** `_registry/business-domains.json` → foundation: "Party"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Party foundation defines parties, tenants, organizations, persons, people, customers, users, employees, staff, roles, actors, members, citizens, households, partners, vendors, providers, institutions, societies, and communities. Every concept exists with an owner (LAW-007).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Party | A legal or natural person | `party` |
| Tenant | A platform tenant | `tenant` |
| Organization | A structured group of parties | `organization` |
| Person | A natural person | `person` |
| Role | A functional role a party can hold | `role` |
| Membership | A party's membership in an organization | `membership` |
| Household | A group of related persons | `household` |

---

## Schemas

- **Party Schema:** `party_id`, `type`, `name`, `legal_name`, `status`, `created_at`, `metadata{}`, `primary_contact_id`
- **Tenant Schema:** `tenant_id`, `party_id`, `plan_id`, `status`, `settings{}`, `created_at`, `trial_ends_at`
- **Organization Schema:** `org_id`, `party_id`, `parent_org_id`, `type`, `industry`, `size`, `jurisdiction_id`, `status`
- **Person Schema:** `person_id`, `party_id`, `given_name`, `family_name`, `email`, `phone`, `locale_id`, `timezone_id`, `status`
- **Role Schema:** `role_id`, `name`, `description`, `permissions[]`, `scope`, `party_type`, `status`
- **Membership Schema:** `membership_id`, `party_id`, `org_id`, `role_id`, `status`, `started_at`, `ended_at`, `approved_by`
- **Household Schema:** `household_id`, `name`, `members[]`, `head_party_id`, `address_id`, `status`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `party.create` | Create a party | Party |
| `party.tenant.provision` | Provision a tenant | Party |
| `party.org.create` | Create an organization | Party |
| `party.person.create` | Create a person | Party |
| `party.role.assign` | Assign a role | Party |
| `party.membership.grant` | Grant membership | Party |
| `party.household.create` | Create a household | Party |

---

## Laws & Invariants

- **LAW-007 (Single Ownership):** Every party has one canonical owner.
- **LAW-008 (Independent Authorities):** Party doesn't embed Identity or Security primitives.
- **LAW-017 (Platform-Owned Master Data):** Master party data belongs to platform.
- **CEL-09 (Metadata Licence):** Parties must declare complete metadata.
- **CEL-18 (Registry Licence):** Unregistered parties refuse execution.

---

## UMB References

- **UMB-003:** Identity Architecture (party identity)
- **UMB-005:** Registry Architecture (party in registry)
- **UMB-007:** Traceability Architecture (party traceability)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/foundations/party.py` (planned)
- **JS Platform:** `lib/parties.js`, `lib/crm.js`, `lib/leave.js`
- **Routes:** `lib/routes/parties.js`, `lib/routes/tenants.js`, `lib/routes/crm.js`
- **Tests:** `test/parties.js`, `test/crm.js`, `test/leave.js`

---

## Registry Mapping

```json
{
  "foundation": "Party",
  "domains": ["Parties", "Tenants", "Organizations", "Persons", "People", "Customers", "Users", "Employees", "Staff", "Roles", "Actors", "Members", "Citizens", "Households", "Partners", "Vendors", "Providers", "Institutions", "Societies", "Communities"],
  "owner": "Party",
  "primitives": ["party", "tenant", "organization", "person", "role", "membership", "household"],
  "capabilities": ["party.create", "party.tenant.provision", "party.org.create", "party.person.create", "party.role.assign", "party.membership.grant", "party.household.create"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*