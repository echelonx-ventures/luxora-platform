# UCOS Ω∞ — Universal Laws (Constitutional Execution Law)

**Foundation:** Constitutional
**Architecture Domain:** Constitutional
**Canonical Owner:** Rule
**Registry Entry:** `_registry/business-domains.json` → foundation: "Rule"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document enumerates all 21 clauses of the Constitutional Execution Law (UCOS-CEL-0001). Every executable artifact in the repository must satisfy all 21 laws. The laws are data in `related/ucos-consolidation/engine/constitution/law.py` — extending the law is by appending a clause, never editing a function.

The supreme clause: **Execution is a privilege granted by proof, never a default granted by silence.**

---

## The 21 Constitutional Execution Laws

### CEL-01: Dependencies are discovered, never declared as an order
Every executable artifact, capability, engine, registry, authority, governance object, knowledge object and constitutional object SHALL declare what it requires, and the repository SHALL derive the dependency graph from those declarations. A declared execution sequence is not a dependency and confers no execution right.

**Refuses:** an execution whose dependency graph names an unregistered referent
**Realized by:** UCOS-CDG-000001
**Invariants:** CEL-INV-02, CEL-INV-03

---

### CEL-02: Execution order is derived by topological ordering
Execution SHALL occur only in an order derived from the dependency graph by the single ordering authority. A caller SHALL NOT supply, override, hint at or partially constrain the order.

**Refuses:** any execution request carrying a caller-supplied order
**Realized by:** UCOS-CEP-EXEC-000001
**Invariants:** CEL-INV-09

---

### CEL-03: Legality is proven before execution, or execution is refused
Every execution request SHALL prove dependency, governance, authority, identity, registry, certification, verification, traceability and evidence closure. There is no partial legality, no assumed legality and no trust-based legality: an unproven obligation is a refused request.

**Refuses:** an execution over a subject with any unclosed obligation
**Realized by:** UCOS-CLE-000001
**Invariants:** CEL-INV-08, CEL-INV-12

---

### CEL-04: Mutation occurs only through the gateway
Every mutation of repository truth SHALL execute the sequence proposal, evidence, validation, verification, certification, registration, truth update. A mutation that skips a stage does not apply — not partially, not provisionally, not pending review.

**Refuses:** a truth update that did not discharge every gateway stage
**Realized by:** UCOS-CMG-EXEC-000001

---

### CEL-05: No subject is its own authority
Authority, certification and ownership relations SHALL be acyclic, and no subject SHALL certify, validate, verify or ratify itself. A subject that derives its own permission to exist has proven nothing.

**Refuses:** a cycle in the authority, certification or ownership relation, and any self-attestation
**Realized by:** UCOS-CAG-000001
**Invariants:** CEL-INV-04, CEL-INV-05, CEL-INV-06, CEL-INV-07

---

### CEL-06: Replay runs to a deterministic fixed point
Every mutation SHALL trigger recompute, revalidate, reverify, recertify, reregister and replay until two consecutive rounds are byte-identical. Certification against a state that has not converged is void.

**Refuses:** a certification taken before the fixed point, and a run that does not converge within its declared bound
**Realized by:** UCOS-ARE-000001

---

### CEL-07: Dirty state is not measurable
Verification, certification, registration, measurement and governance SHALL read only constitutionally committed state. A reading taken while a mutation is open describes a state that never existed and is therefore not evidence.

**Refuses:** any measurement, certification or registration taken against an open mutation or an unsealed state
**Realized by:** UCOS-DPE-000001

---

### CEL-08: Reuse precedes creation
Creation SHALL be permitted only after discovery, assimilation, search, reuse analysis and gap analysis prove that no canonical capability, owner, artifact or knowledge already covers the goal. Duplication is not inefficiency; it is a second truth.

**Refuses:** a creation where a canonical owner, capability, artifact or knowledge already exists
**Realized by:** UCOS-RTAG-000001
**Invariants:** CEL-INV-10, CEL-INV-11

---

### CEL-09: Metadata is the licence to exist
Every executable artifact SHALL declare its canonical owner, authorities, dependencies, constraints, inputs, outputs, registrations, certifications, and its validation, verification, replay, governance, evolution, lineage and traceability rules. Without complete metadata an artifact is not executable, not governable, not certifiable and not registerable.

**Refuses:** an artifact missing any mandated metadata facet
**Realized by:** UCOS-CMM-000001
**Invariants:** CEL-INV-01

---

### CEL-10: The system enforces; people do not follow
Execution, dependency, registration, certification, governance, replay and evolution order SHALL each be derived by the repository. A rule whose only enforcement is a person remembering it is not a constitutional rule.

**Refuses:** any ordering, sequencing or gating decision taken outside the derived plan
**Realized by:** UCOS-CEP-EXEC-000001

---

### CEL-11: Every cycle elevates
A completed constitutional cycle SHALL produce new knowledge, new evidence and a capability reading that does not regress, and that output SHALL be the input of the next cycle. A cycle that leaves the repository exactly as it found it has not run.

**Refuses:** a cycle whose capability reading regresses against its predecessor
**Realized by:** UCOS-UACE-000001

---

### CEL-12: Hard coding is architecturally forbidden
No executable artifact SHALL contain literal values for domain concepts — country, currency, calendar, locale, text direction, category, brand, tenant, organisation, person, marketplace, store, industry, service, product, offering, subscription, contract — that are not derived from the canonical registry. A literal that encodes a domain concept is a second truth and refuses execution.

**Refuses:** an artifact containing a literal domain concept not resolved from the registry
**Realized by:** UCOS-HCG-000001
**Invariants:** CEL-INV-13

---

### CEL-13: Projection is the only derivation
Every document, business object and reality artifact SHALL be derived from the registry by the projection engine. No artifact SHALL be authored directly, and no derived artifact SHALL be stored as a second source. A stored projection that diverges from the current registry state refuses execution.

**Refuses:** a document or object not produced by the projection engine, or a stored projection that has drifted from the registry
**Realized by:** UCOS-PRJ-000001
**Invariants:** CEL-INV-14

---

### CEL-14: Explainability is a precondition of execution
Every execution request SHALL declare what it does, why it is permitted, which policy allows it, what evidence supports it, what confidence exists and what alternatives were evaluated. An execution that cannot answer these questions refuses to run.

**Refuses:** an execution request missing any mandated explainability facet
**Realized by:** UCOS-EXP-000001
**Invariants:** CEL-INV-15

---

### CEL-15: Configuration drives behaviour, code does not
Behaviour SHALL be driven by metadata, ontologies, policies, rules, registries and configuration. Product-specific code that encodes business behaviour refuses execution. Launching, extending or changing the platform is configuration performable from the console or the API.

**Refuses:** an artifact whose behaviour is encoded in product-specific logic rather than declared configuration
**Realized by:** UCOS-COC-000001
**Invariants:** CEL-INV-16

---

### CEL-16: Authorities are independent and non-embedding
No domain SHALL own another domain's concern — identity, geography, time, value, security, knowledge, intelligence, analytics or governance. A domain relates to others through declared contracts; it does not embed their data or logic. A place stores no currency, a store stores no country, a calendar stores no locale.

**Refuses:** a domain artifact that embeds another domain's primitive or schema type
**Realized by:** UCOS-IAU-000001
**Invariants:** CEL-INV-17

---

### CEL-17: Generated artifacts are the only artifacts
Everything SHALL be generated from declarations: data models, APIs, interfaces, workflows, state machines, reports, dashboards, permissions, integrations, documentation, SDKs and tests. A hand-written artifact that could have been generated refuses execution. One generated API serves everyone.

**Refuses:** a hand-written artifact for which a generator exists and is current
**Realized by:** UCOS-GEN-000001
**Invariants:** CEL-INV-18

---

### CEL-18: Registry is the licence to exist
Every executable artifact SHALL be registered, describable and searchable. If it exists it is in the registry. An unregistered artifact refuses execution. Discovery, description and search are not optional capabilities.

**Refuses:** an executable artifact not present in the canonical registry
**Realized by:** UCOS-REG-000001
**Invariants:** CEL-INV-19

---

### CEL-19: Extensibility is by registration, never redesign
Every domain SHALL be complete from zero to infinite and assume no Earth, country, calendar, value unit, language or text direction. New kinds, places, categories and domains arrive by registration and configuration only. A concept that requires code change to exist refuses execution.

**Refuses:** a domain or concept that cannot be added solely through registration
**Realized by:** UCOS-EXT-000001
**Invariants:** CEL-INV-20

---

### CEL-20: Technology is an adapter, never a dependency
Nothing SHALL depend on a vendor, database, cloud or framework. Each is an adapter chosen by configuration, per domain or per tenant. An artifact that names a vendor, database or driver outside the adapter layer refuses execution.

**Refuses:** an artifact outside the adapter layer naming a vendor, database or driver
**Realized by:** UCOS-TAD-000001
**Invariants:** CEL-INV-21

---

### CEL-21: Context resolves down, never up
Configuring a place SHALL project what applies there — expression, value units, tax, compliance, catalogue, pricing — inherited down the place hierarchies. A setting at a subdivision applies there and below, never above. A resolution that reaches upward in the hierarchy refuses execution.

**Refuses:** a context resolution that reads from a parent or ancestor instead of the nearest applicable override
**Realized by:** UCOS-CTX-000001
**Invariants:** CEL-INV-22

---

## Acceptance Criteria

All 26 acceptance criteria (AC-CEL-01 through AC-CEL-26) are defined in `law.py` and bound to their measuring invariants. A criterion with no measuring invariant would be prose; every entry names one.

| Criterion | Statement | Invariant |
|-----------|-----------|-----------|
| AC-CEL-01 | A capability cannot execute unless its dependencies are complete. | CEL-INV-02 |
| AC-CEL-02 | A registry cannot update unless governance is complete. | CEL-INV-08 |
| AC-CEL-03 | A certification cannot occur unless authority is complete. | CEL-INV-08 |
| AC-CEL-04 | A mutation cannot occur unless verification is complete. | CEL-INV-08 |
| AC-CEL-05 | A replay cannot stop until a deterministic fixed point is achieved. | CEL-INV-08 |
| AC-CEL-06 | An artifact cannot exist without canonical ownership. | CEL-INV-01 |
| AC-CEL-07 | An executable cannot run without constitutional metadata. | CEL-INV-01 |
| AC-CEL-08 | A capability cannot be created if a canonical capability already exists. | CEL-INV-10 |
| AC-CEL-09 | A governance action cannot execute without constitutional authority. | CEL-INV-04 |
| AC-CEL-10 | A constitutional violation cannot be hidden. | CEL-INV-08 |
| AC-CEL-11 | A dependency cannot be skipped. | CEL-INV-03 |
| AC-CEL-12 | An execution order cannot be manually overridden. | CEL-INV-09 |
| AC-CEL-13 | A circular authority cannot be certified. | CEL-INV-05 |
| AC-CEL-14 | A dirty state cannot be measured. | CEL-INV-08 |
| AC-CEL-15 | An unverifiable state cannot be certified. | CEL-INV-12 |
| AC-CEL-16 | A trust-based decision cannot be accepted. | CEL-INV-07 |
| AC-CEL-17 | A hard-coded domain literal cannot execute. | CEL-INV-13 |
| AC-CEL-18 | An unprojected artifact cannot be treated as truth. | CEL-INV-14 |
| AC-CEL-19 | An unexplainable execution cannot run. | CEL-INV-15 |
| AC-CEL-20 | Behaviour encoded in code rather than configuration cannot execute. | CEL-INV-16 |
| AC-CEL-21 | An artifact embedding another domain's primitive cannot execute. | CEL-INV-17 |
| AC-CEL-22 | A hand-written artifact with a current generator cannot execute. | CEL-INV-18 |
| AC-CEL-23 | An unregistered executable cannot run. | CEL-INV-19 |
| AC-CEL-24 | A domain requiring code change to extend cannot be added. | CEL-INV-20 |
| AC-CEL-25 | A vendor dependency outside the adapter layer cannot execute. | CEL-INV-21 |
| AC-CEL-26 | A context resolution that reaches upward cannot execute. | CEL-INV-22 |

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/constitution/law.py`
- **Legality Engine:** `related/ucos-consolidation/engine/constitution/legality.py`
- **Metadata Mandate:** `related/ucos-consolidation/engine/constitution/metadata.py`
- **Dependency Graph:** `related/ucos-consolidation/engine/constitution/dependency.py`

---

## Registry Mapping

```json
{
  "foundation": "Rule",
  "domains": ["Constitutional Laws", "Execution Laws", "Invariants", "Acceptance Criteria"],
  "owner": "Rule",
  "primitives": ["clause", "invariant", "acceptance_criterion"],
  "capabilities": ["law.define", "law.invariant.measure", "law.criterion.verify"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*