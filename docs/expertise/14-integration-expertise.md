# Integration Domain Expertise Model

**Foundation:** Integration
**Architecture Domain:** Federation
**Canonical Owner:** Integration
**Registry Entry:** `_registry/business-domains.json` → foundation: "Integration"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Integration foundation. The Integration foundation governs APIs, integrations, connectors, webhooks, interoperability, SDKs, endpoints, protocols, imports, exports, sync, exchange formats, and EDI. Expertise in this domain covers the design, implementation, and governance of integration systems.

---

## Expertise Areas

### 1. API Design & Governance
- **API styles**: REST, GraphQL, gRPC, tRPC, WebSocket, AsyncAPI
- **Design principles**: Resource-oriented, versioning, pagination, errors
- **Contract testing**: Schema validation, consumer-driven contracts
- **API lifecycle**: Design, develop, test, deploy, deprecate, sunset

### 2. Integration Patterns
- **Point-to-point**: Direct, adapter, facade, anti-corruption layer
- **Message-based**: Event-driven, pub/sub, message queues, streams
- **Batch/ETL**: Scheduled, incremental, CDC, data pipelines
- **Hybrid**: API + events, saga orchestration, choreography

### 3. Connector & Protocol Management
- **Connector framework**: Source/sink, configuration, monitoring, scaling
- **Protocol adapters**: HTTP, AMQP, Kafka, MQTT, FTP, database
- **Transformation**: Mapping, enrichment, validation, schema evolution
- **Error handling**: Retry, dead letter, compensation, alerting

### 4. Webhook & Event Systems
- **Webhook design**: Payloads, signatures, retry, idempotency
- **Event schemas**: CloudEvents, AsyncAPI, custom, versioning
- **Delivery guarantees**: At-least-once, exactly-once, ordering
- **Subscription management**: Filtering, fan-out, replay

### 5. Interoperability & Standards
- **Data exchange**: JSON, XML, CSV, Parquet, Avro, Protobuf
- **EDI standards**: X12, EDIFACT, TRADACOMS, HL7, FHIR
- **API standards**: OpenAPI, JSON Schema, RAML, GraphQL SDL
- **Compliance**: PCI, HIPAA, GDPR, SOC2 for integrations

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `APISpec` | API contract specification | STANDARD | ARCHITECTURAL |
| `IntegrationConfig` | Integration connector configuration | STANDARD | ENGINEERING |
| `EventSchema` | Event payload schema | STANDARD | ARCHITECTURAL |
| `WebhookPolicy` | Webhook delivery and retry rules | POLICY | CONSTITUTIONAL |
| `ProtocolAdapter` | Protocol adapter specification | STANDARD | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `integration.api` | Design and manage APIs | Contract test certification |
| `integration.connect` | Build and operate connectors | Connector test suite |
| `integration.event` | Publish and consume events | Event delivery metrics |
| `integration.webhook` | Manage webhook subscriptions | Delivery success rates |
| `integration.transform` | Transform data between formats | Transformation test coverage |

---

## Evolution Rules

1. **API specs are versioned and immutable** — New versions via registration
2. **Integration configs are generated from declarations** — CEL-17
3. **Event schemas follow semantic versioning** — Breaking = new version
4. **Webhook policies require constitutional authority** — CEL-05
5. **Protocol adapters are technology adapters** — CEL-20

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Security** | `integration.auth` | API authentication via Security foundation |
| **Audit** | `integration.audit` | Integration events via Audit foundation |
| **Context** | `integration.context` | Context propagation via Context foundation |
| **Runtime** | `integration.runtime` | Execution via Runtime foundation |
| **Knowledge** | `integration.cko` | Integration specs as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Integration",
  "domains": ["Federation", "APIs", "Connectors", "Webhooks", "EDI", "Interoperability"],
  "owner": "Integration",
  "primitives": ["APISpec", "IntegrationConfig", "EventSchema", "WebhookPolicy", "ProtocolAdapter"],
  "capabilities": ["integration.api", "integration.connect", "integration.event", "integration.webhook", "integration.transform"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/federation/integration.py`
- **JS Platform**: `lib/connect.js`, `lib/api.js`
- **Routes**: `lib/routes/integration.js`
- **Tests**: `test/integration.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| API contract compliance | CEL-18 | OpenAPI validation |
| Connector reliability | CEL-11 | SLA metrics |
| Event delivery guarantees | CEL-03 | Delivery verification |
| Webhook security | CEL-06 | Signature validation |
| Adapter isolation | CEL-20 | Adapter layer audit |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*