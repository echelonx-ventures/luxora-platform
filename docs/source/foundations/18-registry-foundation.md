# UCOS Ω∞ — Registry Foundation

**Foundation:** Registry
**Architecture Domain:** Nuclei
**Canonical Owner:** Registry
**Registry Entry:** `_registry/business-domains.json` → foundation: "Registry"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Registry foundation defines registries, registers, schemas, metadata, attributes, fields, kinds, declarations, record types, data models, and catalogues. Everything is discoverable: if it exists it is registered, describable and searchable (LAW-013).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Registry | A named collection of registered items | `registry` |
| Register | A specific register within a registry | `register` |
| Schema | A data structure definition | `schema` |
| Metadata | Descriptive information about an artifact | `metadata` |
| Attribute | A typed field in a schema | `attribute` |
| Field | A concrete field instance | `field` |
| Kind | A type of entity or artifact | `kind` |
| Declaration | A registered artifact declaration | `declaration` |
| Record Type | A registered record structure | `record_type` |
| Data Model | A composed set of record types | `data_model` |
| Catalogue | A browsable collection of registered items | `catalogue` |

---

## Schemas

- **Registry Schema:** `registry_id`, `name`, `domain`, `owner`, `description`, `version`, `status`, `created_at`
- **Register Schema:** `register_id`, `registry_id`, `name`, `item_type`, `key_field`, `version_field`, `status`
- **Schema Schema:** `schema_id`, `name`, `version`, `fields[]`, `constraints[]`, `indexes[]`, `owner`, `status`
- **Metadata Schema:** `metadata_id`, `subject_id`, `subject_type`, `key`, `value`, `source`, `updated_at`
- **Attribute Schema:** `attribute_id`, `schema_id`, `name`, `type`, `required`, `default`, `constraints{}`, `description`
- **Field Schema:** `field_id`, `record_type_id`, `attribute_id`, `value`, `source`, `version`
- **Kind Schema:** `kind_id`, `name`, `base_kind_id`, `attributes[]`, `constraints[]`, `lifecycle`, `owner`
- **Declaration Schema:** `declaration_id`, `kind_id`, `data{}`, `metadata{}`, `registered_by`, `registered_at`, `status`
- **Record Type Schema:** `type_id`, `name`, `kind_id`, `fields[]`, `relationships[]`, `indexes[]`, `version`
- **Data Model Schema:** `model_id`, `name`, `record_types[]`, `relationships[]`, `version`, `owner`
- **Catalogue Schema:** `catalogue_id`, `name`, `query`, `facets[]`, `sort`, `page_size`, `owner`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `registry.create` | Create a registry | Registry |
| `registry.register.create` | Create a register | Registry |
| `registry.schema.define` | Define a schema | Registry |
| `registry.metadata.set` | Set metadata | Registry |
| `registry.kind.define` | Define a kind | Registry |
| `registry.declare` | Declare an artifact | Registry |
| `registry.record_type.define` | Define a record type | Registry |
| `registry.catalogue.query` | Query a catalogue | Registry |

---

## Laws & Invariants

- **LAW-002 (Knowledge Once):** Every concept defined once in registry.
- **LAW-003 (Projection Law):** Registry is truth; documents are projections.
- **LAW-013 (Registry First):** If it exists, it's registered.
- **LAW-017 (Platform-Owned Master Data):** Master data in registry.
- **CEL-09 (Metadata Licence):** Complete metadata required.
- **CEL-18 (Registry Licence):** Unregistered refuses execution.

---

## UMB References

- **UMB-005:** Registry Architecture (core registry model)
- **UMB-006:** Knowledge Graph Architecture (registry as knowledge)
- **UMB-011:** Publication Architecture (catalogue publishing)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/registry/` (12 files)
- **JS Platform:** `lib/registry.js`, `lib/canonical.js`, `lib/lists.js`, `lib/options.js`
- **Routes:** `lib/routes/registry.js`, `lib/routes/canonical.js`
- **Tests:** `test/registry-gate.js`, `test/canonical.js`, `test/lists.js`

---

## Registry Mapping

```json
{
  "foundation": "Registry",
  "domains": ["Registries", "Registers", "Schemas", "Metadata", "Attributes", "Fields", "Kinds", "Declarations", "Record Types", "Data Models", "Catalogues"],
  "owner": "Registry",
  "primitives": ["registry", "register", "schema", "metadata", "attribute", "field", "kind", "declaration", "record_type", "data_model", "catalogue"],
  "capabilities": ["registry.create", "registry.register.create", "registry.schema.define", "registry.metadata.set", "registry.kind.define", "registry.declare", "registry.record_type.define", "registry.catalogue.query"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*