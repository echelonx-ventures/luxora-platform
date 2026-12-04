# UCOS Ω∞ — Integration Foundation

**Foundation:** Integration
**Architecture Domain:** Federation
**Canonical Owner:** Integration
**Registry Entry:** `_registry/business-domains.json` → foundation: "Integration"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Integration foundation defines APIs, integrations, connectors, webhooks, interoperability, SDKs, endpoints, protocols, imports, exports, sync, exchange formats, and EDI. The generated API serves everyone — console, storefronts, apps, agents, partners — with no private back door (LAW-012).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| API Endpoint | A callable interface endpoint | `api_endpoint` |
| Integration | A connection between systems | `integration` |
| Connector | A reusable integration component | `connector` |
| Webhook | An HTTP callback for events | `webhook` |
| SDK | A software development kit | `sdk` |
| Protocol | A communication protocol definition | `protocol` |
| Import Job | A data import operation | `import_job` |
| Export Job | A data export operation | `export_job` |
| Sync Job | A bidirectional sync operation | `sync_job` |
| Exchange Format | A data exchange format | `exchange_format` |

---

## Schemas

- **API Endpoint Schema:** `endpoint_id`, `path`, `method`, `input_schema`, `output_schema`, `auth_required`, `rate_limit`, `version`, `deprecated`
- **Integration Schema:** `integration_id`, `name`, `type`, `provider`, `config{}`, `endpoints[]`, `webhooks[]`, `status`, `health_check`
- **Connector Schema:** `connector_id`, `name`, `category`, `capabilities[]`, `config_schema`, `auth_schemes[]`, `version`, `maintainer`
- **Webhook Schema:** `webhook_id`, `integration_id`, `event`, `url`, `secret`, `retry_policy`, `status`, `last_triggered`
- **SDK Schema:** `sdk_id`, `name`, `language`, `version`, `package_url`, `documentation_url`, `generated_from`, `status`
- **Protocol Schema:** `protocol_id`, `name`, `version`, `specification`, `endpoints[]`, `schemas[]`, `status`
- **Import Job Schema:** `job_id`, `integration_id`, `source`, `format`, `mapping`, `schedule`, `status`, `last_run`, `records_processed`
- **Export Job Schema:** `job_id`, `integration_id`, `destination`, `format`, `query`, `schedule`, `status`, `last_run`, `records_exported`
- **Sync Job Schema:** `job_id`, `integration_id`, `direction`, `conflict_resolution`, `schedule`, `status`, `last_run`, `changes_synced`
- **Exchange Format Schema:** `format_id`, `name`, `version`, `schema`, `encoding`, `compression`, `status`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `integration.endpoint.call` | Call an API endpoint | Integration |
| `integration.connector.register` | Register a connector | Integration |
| `integration.webhook.register` | Register a webhook | Integration |
| `integration.webhook.deliver` | Deliver webhook | Integration |
| `integration.sdk.generate` | Generate SDK | Integration |
| `integration.import.run` | Run import job | Integration |
| `integration.export.run` | Run export job | Integration |
| `integration.sync.run` | Run sync job | Integration |

---

## Laws & Invariants

- **LAW-012 (Generated Platform):** API generated from declarations, one API for everyone.
- **LAW-015 (Technology Agnostic):** Integration protocols are adapters.
- **LAW-025 (Packages Compose):** Integration packages compose domains.
- **CEL-17 (Generated Artifacts):** API endpoints generated, not hand-written.
- **CEL-20 (Technology Is Adapter):** Integration vendors as adapters.

---

## UMB References

- **UMB-001:** Master Book Architecture (integration knowledge layer)
- **UMB-011:** Publication Architecture (API documentation publishing)
- **UMB-012:** Synchronization Architecture (sync jobs)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/federation/integration.py` (planned)
- **JS Platform:** `lib/connect.js`, `lib/api.js`, `scripts/openapi.js`
- **Routes:** `lib/routes/integration.js`, `lib/routes/webhooks.js`, `lib/routes/connectors.js`
- **Tests:** `test/connect.js`, `test/api.js`, `test/integrations.js`

---

## Registry Mapping

```json
{
  "foundation": "Integration",
  "domains": ["APIs", "Integrations", "Connectors", "Webhooks", "Interoperability", "SDKs", "Endpoints", "Protocols", "Imports", "Exports", "Sync", "Exchange Formats", "EDI"],
  "owner": "Integration",
  "primitives": ["api_endpoint", "integration", "connector", "webhook", "sdk", "protocol", "import_job", "export_job", "sync_job", "exchange_format"],
  "capabilities": ["integration.endpoint.call", "integration.connector.register", "integration.webhook.register", "integration.webhook.deliver", "integration.sdk.generate", "integration.import.run", "integration.export.run", "integration.sync.run"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*