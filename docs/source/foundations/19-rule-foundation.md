# UCOS Ω∞ — Rule Foundation

**Foundation:** Rule
**Architecture Domain:** Constitutional
**Canonical Owner:** Rule
**Registry Entry:** `_registry/business-domains.json` → foundation: "Rule"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Rule foundation defines rules, constraints, eligibility, conditions, validations, invariants, and requirements. Rules belong to kinds, not whole domains (LAW-020).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Rule | A declarative constraint or validation | `rule` |
| Constraint | A restriction on values or states | `constraint` |
| Eligibility Rule | A rule determining qualification | `eligibility_rule` |
| Condition | A predicate that must hold | `condition` |
| Validation | A data integrity check | `validation` |
| Invariant | A property that must always hold | `invariant` |
| Requirement | A mandatory capability or property | `requirement` |

---

## Schemas

- **Rule Schema:** `rule_id`, `name`, `type`, `kind_id`, `expression`, `severity`, `message`, `enabled`, `version`
- **Constraint Schema:** `constraint_id`, `rule_id`, `field`, `operator`, `value`, `message`, `scope`
- **Eligibility Rule Schema:** `rule_id`, `name`, `subject_kind`, `criteria[]`, `outcome_true`, `outcome_false`, `version`
- **Condition Schema:** `condition_id`, `rule_id`, `expression`, `variables[]`, `evaluation_context`
- **Validation Schema:** `validation_id`, `rule_id`, `target_kind`, `validator`, `parameters{}`, `async`, `timeout`
- **Invariant Schema:** `invariant_id`, `name`, `statement`, `clause_id`, `blocking`, `measurement`, `threshold`
- **Requirement Schema:** `requirement_id`, `name`, `subject_kind`, `capability_id`, `mandatory`, `alternative_ids[]`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `rule.define` | Define a rule | Rule |
| `rule.constraint.add` | Add constraint to rule | Rule |
| `rule.eligibility.evaluate` | Evaluate eligibility | Rule |
| `rule.condition.check` | Check condition | Rule |
| `rule.validation.run` | Run validation | Rule |
| `rule.invariant.measure` | Measure invariant | Rule |
| `rule.requirement.check` | Check requirement | Rule |

---

## Laws & Invariants

- **LAW-020 (Rules Belong To Kinds):** Format/validation rules belong to the kind that needs them.
- **LAW-004 (Constitutional Governance):** Rules govern capabilities and changes.
- **LAW-026 (Every Law Is Enforced):** Rules have executable checks.
- **CEL-04 (Mutation Through Gateway):** Rule changes go through gateway.
- **CEL-09 (Metadata Licence):** Rules must declare complete metadata.

---

## UMB References

- **UMB-008:** Change Architecture (rule versioning)
- **UMB-015:** Security Architecture (rules as security controls)
- **UMB-017:** Certification Architecture (rule certification)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/constitution/law.py`, `engine/constitution/legality.py`, `engine/rules/` (planned)
- **JS Platform:** `lib/rules.js`, `public/js/rules-ui.js`, `lib/states.js`
- **Routes:** `lib/routes/rules.js`, `lib/routes/states.js`
- **Tests:** `test/rules.js`, `test/states.js`, `test/laws.js`

---

## Registry Mapping

```json
{
  "foundation": "Rule",
  "domains": ["Rules", "Constraints", "Eligibility", "Conditions", "Validations", "Invariants", "Requirements"],
  "owner": "Rule",
  "primitives": ["rule", "constraint", "eligibility_rule", "condition", "validation", "invariant", "requirement"],
  "capabilities": ["rule.define", "rule.constraint.add", "rule.eligibility.evaluate", "rule.condition.check", "rule.validation.run", "rule.invariant.measure", "rule.requirement.check"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*