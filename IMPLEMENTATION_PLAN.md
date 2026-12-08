# LUXORA Platform - Complete Implementation Plan

**Generated:** 2026-12-07  
**Scope:** 144 gaps → Production-ready for all user types  
**Architecture:** UCOS Ω∞ Constitutional Architecture  
**Tracking:** `IMPLEMENTATION_TRACKER.json` (live), this plan (static reference)

---

## PHASE OVERVIEW

| Phase | Priority | Gaps | Est. Duration | Focus |
|-------|----------|------|---------------|-------|
| **Phase 0** | P0 Critical Infra | 5 | 18-24 weeks | Foundation: PG hardening, horizontal scaling, observability, CI/CD, DR |
| **Phase 1** | P1 Platform Surfaces | 7 | 30-40 weeks | Console UIs: Platform, Store, GOIP, Wallet, Kernel, Data Studio, GraphQL |
| **Phase 2** | P2 Domain Completion | 8 | 40-56 weeks | E17/E18 engines, Fintech live, Marketplace seller portal, Trade docs, Mobile SDK, POS, Real-time |
| **Phase 3** | P3 Strategic | 6 | 52-104 weeks | ERP/CRM connectors, Banking/Insurance, Gov/G2C, Compliance, AI Governance, White-label SaaS |
| **Phase 4** | Small Granular | 10 | 4-6 weeks | UCOS trace/completeness/monitor, Provider spec gen, CSP UI, Expression UI, Time conversions, Logging, Lease config, Mailer preview |

**Total Estimated Duration:** 144-230 weeks (3-5 years full-time team)  
**Parallelizable:** Phases 1-4 can run in parallel with dedicated teams per domain

---

## PHASE 0: P0 CRITICAL INFRASTRUCTURE (Foundation)

*Must complete before any production deployment*

### GAP-P0-001: PostgreSQL Production Hardening
**Files:** `lib/pg.js`, `lib/pgbridge.js`, `lib/migrate.js`  
**Effort:** LARGE (4-6 weeks)  
**Assignee:** Platform Team

**Tasks:**
- [ ] Connection pool optimization: `pg.Pool` with `max: 100`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 5000`
- [ ] Prepared statement cache: `statement_cache_size` per connection; LRU eviction
- [ ] Advisory locks for distributed coordination: `pg_advisory_xact_lock()` for wallet operations, capability changes
- [ ] Logical replication setup: `pglogical` or native logical replication for read replicas
- [ ] PITR (Point-in-Time Recovery): `wal_level = logical`, `archive_mode = on`, `archive_command` to S3/GCS
- [ ] Read replica lag monitoring: `pg_last_wal_receive_lsn()` vs `pg_last_wal_replay_lsn()` < 1s
- [ ] pgbench validation: 10k TPS sustained on production-class hardware
- [ ] Migration runner: idempotent, transactional, rollback-capable, parallel-safe

**Acceptance:** pgbench 10k TPS; PITR restore < 5min; replica lag < 1s; zero data loss on failover

---

### GAP-P0-002: Horizontal Scaling Foundation
**Files:** `lib/cluster.js`, `server.js`  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** Platform Team

**Tasks:**
- [ ] Session affinity: Sticky sessions via Redis-backed session store (`ioredis` cluster mode)
- [ ] Distributed cache invalidation: Redis pub/sub `cache:invalidate:{pattern}` → all nodes evict
- [ ] Queue partitioning: BullMQ with Redis Cluster; separate queues per tenant/domain
- [ ] Horizontal wallet sharding: Consistent hashing on `holderKey` → shard ID; cross-shard transactions via saga
- [ ] Zero-downtime deploy: Blue/green with health checks; drain connections before shutdown
- [ ] Cluster membership: `lib/cluster.js` → etcd/Consul for service discovery; health endpoints
- [ ] Leader election: Single leader for keyring rotation, schema migrations, seed reconciliation
- [ ] Config broadcast: Atomic config updates via Redis pub/sub; all nodes reload within 1s

**Acceptance:** 10+ nodes linear scale; wallet sharding by owner hash; zero-downtime deploy verified

---

### GAP-P0-003: Observability Stack
**Files:** `lib/metrics.js`, `lib/logger.js`  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Platform Team

**Tasks:**
- [ ] OpenTelemetry instrumentation: `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`
- [ ] Trace context propagation: W3C TraceContext headers across all service calls
- [ ] Custom spans: Wallet operations, GOIP chain stages, capability resolution, authz checks
- [ ] Log aggregation: Structured JSON logs → Loki/ELK via fluent-bit/Fluentd
- [ ] Log levels: `trace`, `debug`, `info`, `warn`, `error`, `fatal` with correlation IDs
- [ ] Alerting rules: PrometheusRule CRDs for latency (p99 > 500ms), error rate (> 1%), saturation (CPU > 80%), wallet balance drift
- [ ] SLO dashboards: Grafana dashboards for latency/error/budget per domain (GOIP, Wallet, AuthZ, Entity)
- [ ] Distributed tracing UI: Jaeger/Tempo integration; trace search by tenant, operation, error

**Acceptance:** Full OTel traces; Loki ingestion; PagerDuty alerts; SLO dashboards per domain

---

### GAP-P0-004: CI/CD Pipeline
**Files:** `.githooks`, `package.json`, `.github/workflows/` (new)  
**Effort:** MEDIUM (2-3 weeks)  
**Assignee:** Platform Team

**Tasks:**
- [ ] GitHub Actions workflow: `.github/workflows/ci.yml` (lint → test → build → security-scan)
- [ ] Staging deployment: `.github/workflows/staging.yml` (deploy to staging env; run integration tests)
- [ ] Canary deployment: `.github/workflows/canary.yml` (5% → 25% → 100% over 30min; auto-rollback on error budget)
- [ ] Production promotion: Manual approval gate; blue/green swap; smoke tests
- [ ] Rollback automation: `gh workflow run rollback.yml` with version tag; automated on error budget burn
- [ ] Dependency scanning: `npm audit`, `snyk test`, `trivy fs` in CI
- [ ] Container build: Multi-stage Dockerfile; SBOM generation (`syft`); cosign signing
- [ ] Test matrix: Node 22, 24; SQLite + Postgres; unit + integration + e2e

**Acceptance:** GH Actions: lint→test→build→staging→canary→prod; auto-rollback on error budget burn

---

### GAP-P0-005: Disaster Recovery / RPO/RTO
**Files:** `scripts/backup.js`, `scripts/restore.js`  
**Effort:** LARGE (4-6 weeks)  
**Assignee:** Platform Team

**Tasks:**
- [ ] Point-in-time recovery: Base backup + WAL archive → restore to any second
- [ ] Cross-region replication: Primary (us-east-1) → Replica (eu-west-1) via logical replication
- [ ] Automated failover: Patroni/etcd or cloud-managed (RDS/Aurora) with health checks
- [ ] RPO/RTO definition: RPO < 1min (async replication), RTO < 15min (auto-failover + DNS swap)
- [ ] Monthly failover drills: Automated chaos engineering; verify data consistency post-failover
- [ ] Backup verification: `pg_verifybackup` + test restore to staging; checksum validation
- [ ] Keyring backup: Master key split (Shamir) → HSM + offline; rotation keys backed up
- [ ] Runbook documentation: Step-by-step DR procedures; contact tree; escalation matrix

**Acceptance:** RPO < 1min, RTO < 15min; automated failover tested monthly; cross-region replica

---

## PHASE 1: P1 HIGH PLATFORM SURFACES (Console UIs)

*Required for operator productivity; can parallelize across teams*

### GAP-P1-001: Platform Console — Registry Management
**Files:** `public/platform.html`, `public/js/platform.js` (new modules)  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** Console Team

**Screens to Build:**
- [ ] Meta Lists Browser: CRUD for 100+ lists (countries, currencies, tax_modes, provider_defs, etc.)
- [ ] Capability Atom Browser: Search/filter 295 atoms; view params, sections, dependencies; enable/disable per tenant
- [x] GOIP Fabric Editors: 18 engines (value exchange, context, conditions, eligibility, benefit, execution, settlement, audit) — **DONE 2026-12-08**
- [x] Kernel Kind/Hierarchy/Identifier Viewers: Tree visualizers; attribute editors; identifier scheme manager — **DONE 2026-12-08**
- [x] UCOS Registry Browser: Domains, primitives, terms, alignment map; read-only with search — **DONE 2026-12-08**
- [x] Tenant Provisioning Wizard: Deploy mode, gateways, carriers, currency, country, catalog seeding — **DONE 2026-12-08**

**Tech:** Vanilla JS modules; Web Components for reusable widgets; IndexedDB for offline drafts

---

### GAP-P1-002: Store Console — Capability Composer
**Files:** `public/console.html`, `public/js/console.js` (new modules)  
**Effort:** LARGE (4-6 weeks)  
**Assignee:** Console Team

**Features:**
- [ ] Drag-drop Atom Browser: Categorized by domain; search; filter by preset/tenant/platform
- [ ] Preset Builder: Visual composition; dependency graph (DAG); circular dependency detection
- [ ] Enable/Disable Preview: Simulate capability resolution for current tenant; show effective params
- [ ] Version History: Track preset assignments over time; rollback to previous composition
- [ ] Bulk Operations: Apply preset to multiple stores; export/import capability configs

---

### GAP-P1-003: Data Studio Enhancements
**Files:** `public/js/admin.js` (extend)  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Console Team

**Features:**
- [ ] ER Diagram Visualizer: `entity_ext` relations; foreign key graph; zoom/pan/filter
- [ ] Bulk Import/Export: CSV/JSON with validation; progress tracking; error reporting per row
- [ ] Schema Diff: Compare entity definitions across tenants; highlight added/removed/changed fields
- [ ] Attribute History Timeline: Bi-temporal view of field changes; valid/recorded time slider
- [ ] Query Builder: Visual WHERE clause builder; saved queries; shareable links

---

### GAP-P1-004: GOIP Console (New)
**Files:** `public/goip.html`, `public/js/goip.js` (new)  
**Effort:** LARGE (8-10 weeks)  
**Assignee:** Console Team

**Fabric Editors (18 engines):**
- [ ] Value Exchange Chain: 8-stage visual editor; stage owners; test harness
- [ ] Context Dimensions: 25 dimensions; temporal/spatial/economic/reality; registry delegation
- [ ] Condition Engine: Rule builder (expression.js); test cases; versioning
- [ ] Eligibility Engine: Audience rules; segment builder; dry-run simulator
- [ ] Benefit Registry: 25 types → handler mapping; parameter schema; test calculator
- [ ] Execution Engine: Channel orchestration; retry policies; dead letter queue
- [ ] Settlement Tracker: 11 stages; ledger integration; reconciliation reports
- [ ] Intelligence Dashboards: 15 engines; model metrics; feature importance; drift alerts
- [ ] Governance Workflow: 10 actions; state machine visualizer; approval chains

---

### GAP-P1-005: Wallet Console (New)
**Files:** `public/wallet.html`, `public/js/wallet.js` (new)  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Console Team

**Features:**
- [ ] Balance Viewer: Real-time posted/reserved/available; multi-currency; sparklines
- [ ] Hold Manager: Active/pending/expired holds; filter by wallet, definition, time; manual release
- [ ] Journal Browser: Hash-chained log viewer; filter by type, wallet, date; verify chain button
- [ ] Definition Editor: Value classes, operations, overdraft limits; hierarchy tree
- [ ] Reversal Wizard: Linked reversal creation; preview postings; idempotency key tracking

---

### GAP-P1-006: Kernel Console (New)
**Files:** `public/kernel.html`, `public/js/kernel.js` (new)  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Console Team

**Features:**
- [ ] Kind Browser: List all kinds; attribute editor (type, constraints, check rules); create custom kinds
- [ ] Hierarchy Tree: Drag-drop placements; valid-time ranges; multiple hierarchies per namespace
- [ ] Identifier Scheme Manager: 20 schemes; check rule tester (GS1, Luhn, ISBN, VIN, IMEI); custom schemes
- [ ] Event Log Viewer: Paginated; filter by kind, node, time; `verifyEvents()` integration; export

---

### GAP-P1-007: GraphQL API
**Files:** `lib/api.js` (new module `lib/graphql.js`), `lib/capabilities.js` (schema generation)  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** API Team

**Implementation:**
- [ ] Schema Stitching: Generate GraphQL types from capability atoms (295 → types/fields)
- [ ] Relay Compliance: `node` interface, `connection` pagination, global IDs
- [ ] Persisted Queries: SHA-256 hash allowlist; `POST /graphql` with `extensions.persistedQuery`
- [ ] Complexity Limiting: `graphql-depth-limit`, `graphql-cost-analysis`; per-tenant budgets
- [ ] AuthZ Integration: `store:*` / `platform:*` grants → field-level directives
- [ ] Subscriptions: Redis pub/sub backend (see GAP-P2-008); filter by tenant
- [ ] Playground: GraphiQL in Platform Console; docs explorer; query history

---

## PHASE 2: P2 MEDIUM DOMAIN COMPLETION

*Domain-specific engines; can parallelize by domain team*

### GAP-P2-001: E17 Mobility Engines Completion
**Files:** `lib/mobility.js`  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Mobility Team

**Tasks:**
- [ ] Fare Engine: Distance/time/surge/demand; capability-driven params; unit tests 100%
- [ ] Match Algorithm: Nearest available; ETA optimization; batching; benchmarks vs baseline
- [ ] Cancellation Penalty Matrix: Rider/driver/time-based; configurable per market
- [ ] Driver App Integration Points: WebSocket events; location streaming; status machine
- [ ] Integration Tests: End-to-end ride lifecycle; chaos testing (network partition, crash)

---

### GAP-P2-002: E18 Operations Engines Completion
**Files:** `lib/operations.js`  
**Effort:** LARGE (8-12 weeks)  
**Assignee:** Operations Team

**Engines:**
- [ ] GL Posting Rules: Chart of accounts; double-entry; period close; reversal
- [ ] Payroll Calculation Engine: Components (basic, HRA, allowance, deduction); tax regimes; statutory compliance
- [ ] SLA Escalation: Multi-level; business hours calendar; notification channels; breach tracking
- [ ] Capacity Planning: Resource pools; demand forecasting; utilization heatmaps
- [ ] Resource Allocation Optimizer: Constraint solver (OR-Tools); shift scheduling; skill matching

---

### GAP-P2-003: Fintech Connectors Live
**Files:** `lib/fintech.js`, provider specs in `lib/registry.js`  
**Effort:** LARGE (12-16 weeks)  
**Assignee:** Fintech Team

**Connectors (each: spec → implementation → certification → sandbox → production):**
- [ ] NPCI UPI: Intent/collect/QR; PSP onboarding; certification
- [ ] QR ISO 18004: Bharat QR, UPI QR, proprietary; dynamic/static
- [ ] Mandate eNACH: NACH debit/credit; mandate registration; revocation
- [ ] Escrow: Legal review; trustee integration; dispute resolution
- [ ] Split Settlement: Multi-party; percentage/fixed; automatic reconciliation
- [ ] KYC Aadhaar/Vid: eKYC, Video KYC, CKYC; consent management
- [ ] BNPL Partner: Credit assessment; repayment schedules; collections
- [ ] Loan Origination: Application → underwriting → disbursement → servicing
- [ ] Insurance IRDAI: Policy admin; claims; reinsurance; regulatory reporting

---

### GAP-P2-004: Marketplace Seller Portal
**Files:** `lib/marketplace-ext.js`, `public/seller.html`, `public/js/seller.js` (new)  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** Marketplace Team

**Features:**
- [ ] Seller Dashboard: GMV, orders, performance, payouts, health score
- [ ] Onboarding Wizard: KYC, bank account, catalog, shipping, tax; progress tracking
- [ ] Offer Manager: Create/edit offers; stacking preview; schedule; GOIP integration
- [ ] FBA Inbound: Shipment creation; label printing; receiving QC; inventory reconciliation
- [ ] Performance Scorecard: ODR, LSR, VFR, response time; tier thresholds; appeal flow
- [ ] Claims Center: Buyer claims; evidence upload; mediation; refund/replacement
- [ ] Sponsored Ads Manager: Campaigns, keywords, bids, budgets, ROAS reporting

---

### GAP-P2-005: Trade/B2B Document Generation
**Files:** `lib/trade.js`, `lib/docgen.js` (new)  
**Effort:** MEDIUM (3-4 weeks)  
**Assignee:** Trade Team

**PDF Templates (using `pdfkit` or `puppeteer`):**
- [ ] Commercial Invoice: Incoterms, HSN, GST, currency, bank details
- [ ] Packing List: Items, quantities, weights, dimensions, marks & numbers
- [ ] Certificate of Origin: Preferential/non-preferential; chamber of commerce attestation
- [ ] Letter of Credit: UCP 600 compliant; draft generation; amendment tracking
- [ ] RFQ Response: Technical/commercial; line items; validity; terms
- [ ] Tender Bid: BOQ, pricing schedule, technical compliance, EMD
- [ ] Price List: Tiered pricing; validity; customer-specific; version control

---

### GAP-P2-006: Mobile SDK (iOS/Android)
**Files:** `sdk/ios/`, `sdk/android/` (new repos or monorepo)  
**Effort:** LARGE (8-12 weeks)  
**Assignee:** Mobile Team

**Deliverables:**
- [ ] Swift SDK (iOS 15+): Capability contracts; offline queue (CoreData); FCM/APNs; biometric (FaceID/TouchID)
- [ ] Kotlin SDK (Android 8+): Same features; Room DB; FCM; BiometricPrompt
- [ ] Capability Contracts: Type-safe wrappers for 295 atoms; codegen from registry
- [ ] Offline Queue: CRDT for cart; conflict resolution; sync on reconnect
- [ ] Push Integration: FCM (Android), APNs (iOS); rich notifications; deep links
- [ ] App Store Ready: Privacy manifests; export compliance; TestFlight/Play Console

---

### GAP-P2-007: POS Offline-First
**Files:** `pos/electron/` or `pos/tauri/` (new)  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** POS Team

**Features:**
- [ ] Local SQLite DB: Full product catalog, customer, cart, payments
- [ ] CRDT for Cart: Yjs or Automerge; conflict-free merge on sync
- [ ] ESC/POS Printer: USB/Bluetooth/Network; receipt templates; multi-language
- [ ] Scanner Integration: USB HID, Bluetooth SPP, Camera (ML Kit/ML Vision)
- [ ] Offline→Online Sync: Queue mutations; replay on reconnect; idempotency; conflict UI
- [ ] Payment Terminal: Integrated (Verifone/Ingenico/Nexgo) or semi-integrated (ZVT/SP900)

---

### GAP-P2-008: Real-Time Subscriptions
**Files:** `lib/events.js`, `lib/media-sessions.js`, `lib/realtime.js` (new)  
**Effort:** MEDIUM (4-6 weeks)  
**Assignee:** API Team

**Implementation:**
- [ ] WebSocket Server: `ws` or `uWebSockets.js`; per-tenant namespaces; auth via JWT
- [ ] GraphQL Subscriptions: `graphql-subscriptions` + Redis pub/sub; filter by tenant/entity
- [ ] Redis Pub/Sub Backend: Cluster mode; message persistence (Redis Streams); TTL
- [ ] Presence: Online/offline; last seen; typing indicators; cursor positions
- [ ] Reconnection with Catch-up: Resume token; missed event replay; ordering guarantees
- [ ] Event Types: Order updates, inventory changes, chat messages, wallet notifications, GOIP events

---

## PHASE 3: P3 STRATEGIC DIFFERENTIATION

*Long-term strategic moats; multi-quarter efforts*

### GAP-P3-001: ERP/CRM/CDP Pre-built Connectors
**Files:** `lib/connect.js`, `connectors/` (new)  
**Effort:** LARGE (per connector 4-6 weeks)  
**Assignee:** Integrations Team

**Connectors (each: OAuth/app auth → entity mapping → sync engine → webhook receiver → monitoring):**
- [ ] SAP OData: Business Partner, Sales Order, Material, Invoice; batch/real-time
- [ ] Salesforce REST: Account, Opportunity, Order, Product; Bulk API 2.0; CDC
- [ ] Segment API: Track, Identify, Group, Alias; reverse ETL
- [ ] HubSpot API: CRM objects, Marketing events, CMS; webhooks
- [ ] NetSuite SuiteTalk: RESTlets, SuiteScript; custom records
- [ ] Microsoft Dynamics: Dataverse/Web API; virtual tables
- [ ] Oracle Fusion: REST APIs; HCM, ERP, SCM modules

---

### GAP-P3-002: Banking/Insurance Integration
**Files:** `lib/fintech.js`, `connectors/banking/`, `connectors/insurance/`  
**Effort:** LARGE (12-16 weeks)  
**Assignee:** Fintech Team

**Standards:**
- [ ] ISO 20022: pain.001 (Credit Transfer), pain.002 (Status), camt.053 (Statement)
- [ ] Open Banking UK: OBIE specs; consent; AIS/PIS; dynamic client registration
- [ ] Open Banking EU: PSD2/RTS; Berlin Group NextGenPSD2
- [ ] Open Banking India: RBI Account Aggregator; Sahamati; FIU/FIP
- [ ] Guidewire/Duck Creek: Policy admin; billing; claims; reinsurance
- [ ] Actuarial Engines: MOOSE, Prophet, PolySystems integration

---

### GAP-P3-003: Government/G2C Integration
**Files:** `lib/fintech.js`, `lib/tax.js`, `connectors/gov/`  
**Effort:** LARGE (8-12 weeks)  
**Assignee:** GovTech Team

**Integrations:**
- [ ] Peppol BIS 3.0: Access point; SMP/SML; document exchange (Invoice, CreditNote, Order)
- [ ] eIDAS Qualified Signatures: QSCD; remote signing; timestamping; validation
- [ ] GeM/GePNIC: Procurement; bid submission; contract management; vendor assessment
- [ ] GSTN e-Invoice: IRN generation; QR code; signed JSON; GSTR-1 auto-populate
- [ ] TReDS: Trade receivables discounting; factoring; bill discounting; MSME

---

### GAP-P3-004: Compliance Certifications
**Files:** `lib/compliance.js`, `lib/governance.js`, `compliance/` (new)  
**Effort:** LARGE (6-12 months)  
**Assignee:** Security/Compliance Team

**Certifications:**
- [ ] SOC 2 Type II: Trust services criteria (Security, Availability, Confidentiality); evidence pack automation
- [ ] PCI-DSS SAQ-A: Cardholder data flow; ASV scans; penetration testing; AOV
- [ ] GDPR: DPIA automation; ROPA generation; DSAR workflow; breach notification (72h)
- [ ] HIPAA: BAA management; PHI encryption; audit logs; minimum necessary
- [ ] Automated Control Testing: Continuous compliance; drift detection; remediation tracking

---

### GAP-P3-005: AI Governance (LAW-027)
**Files:** `lib/ai.js`, `lib/assistant.js`, `lib/mcp.js`, `lib/ai-governance.js` (new)  
**Effort:** LARGE (6-8 weeks)  
**Assignee:** AI Team

**Components:**
- [ ] Model Registry: Lineage (data → training → deployment); versioning; approval gates
- [ ] Prompt Management: Versioned templates; A/B testing; rollback; parameter schemas
- [ ] Decision Audit Trail: Every AI decision logged (input, output, model, confidence, latency)
- [ ] Explainability: SHAP/LIME integration; feature attribution; counterfactuals
- [ ] Bias Detection: Demographic parity; equalized odds; disparate impact; scheduled audits
- [ ] Model Cards: Standardized documentation (Google Model Card toolkit)

---

### GAP-P3-006: White-Label SaaS Automation
**Files:** `scripts/white-label.js`, `lib/platform-setup.js`, `lib/tenant-isolation.js` (new)  
**Effort:** LARGE (8-12 weeks)  
**Assignee:** Platform Team

**Features:**
- [ ] ACME/Let's Encrypt Auto-SSL: `acme-client`; DNS-01 challenge; wildcard certs; auto-renewal
- [ ] VPC-per-Tenant or Namespace Isolation: Network policies; dedicated egress IPs; private link
- [ ] Per-Tenant Usage Meters: GOIP billing meters → tenant invoices; Stripe/Chargebee integration
- [ ] Custom Branding UI: Logo, colors, fonts, favicon, email templates, domain mapping
- [ ] Tenant Lifecycle: Provision → configure → brand → launch → suspend → delete (GDPR)

---

## PHASE 4: SMALL GRANULAR GAPS

*Quick wins; 1-2 weeks each; can interleave*

| Gap | File | Task | Effort |
|-----|------|------|--------|
| GAP-SM-001 | `lib/ucos-trace.js` | Add trace points for all 47 domains | 1 week |
| GAP-SM-002 | `lib/ucos-completeness.js` | Completeness rules for E17/E18 atoms | 1 week |
| GAP-SM-003 | `lib/ucos-monitor.js` | Constitutional drift alerts (laws, registry, capabilities) | 1 week |
| GAP-SM-004 | `lib/providers.js` | Spec generator from OpenAPI; auto-register on insert | 1 week |
| GAP-SM-005 | `lib/security.js:227` | CSP `img-src` hosts management UI in Platform Console | 2 days |
| GAP-SM-006 | `lib/expression.js` | Translation editor in Data Studio; missing key detection | 1 week |
| GAP-SM-007 | `lib/time.js` | Hijri, Persian, Hebrew, Buddhist, Japanese era conversions | 2 weeks |
| GAP-SM-008 | `lib/subdivisions.js` | Structured logging; configurable verbosity for auto-repair | 2 days |
| GAP-SM-009 | `lib/cluster.js` | Lease TTL configurable via platform policy; health metrics | 2 days |
| GAP-SM-010 | `lib/mailer.js` | `POST /api/mailer/preview` endpoint with template + data | 3 days |

---

## TRACKING SYSTEM

**Live Tracker:** `IMPLEMENTATION_TRACKER.json`  
**Schema per gap:**
```json
{
  "id": "GAP-P0-001",
  "phase": 0,
  "priority": "P0",
  "title": "PostgreSQL Production Hardening",
  "status": "NOT_STARTED | IN_PROGRESS | IN_REVIEW | DONE | BLOCKED",
  "assignee": "Platform Team",
  "started": "2026-12-07",
  "completed": null,
  "tasks": [
    { "id": "T1", "title": "Connection pool optimization", "status": "NOT_STARTED", "assignee": "dev1" },
    ...
  ],
  "acceptance_criteria": "pgbench 10k TPS; PITR restore < 5min; replica lag < 1s",
  "blockers": [],
  "notes": ""
}
```

**Update Cadence:** Daily standup updates; weekly sprint review; monthly phase gate

---

## DEPENDENCY GRAPH

```
Phase 0 (P0) ──┬──→ Phase 1 (P1) ──┬──→ Phase 2 (P2)
               │                   │
               └──→ Phase 3 (P3) ←─┘
               │
               └──→ Phase 4 (Small) ← Can start anytime
```

**Hard Dependencies:**
- Phase 0 must complete before production deploy
- Phase 1 consoles need Phase 0 observability for debugging
- Phase 2 domain engines need Phase 0 horizontal scaling for load
- Phase 3 connectors need Phase 0 DR for data residency
- Phase 4 can run in parallel throughout

---

## RESOURCE ALLOCATION (Recommended)

| Team | Size | Focus |
|------|------|-------|
| Platform Team | 4-6 | Phase 0, Phase 3-006, Phase 4 infra gaps |
| Console Team | 3-4 | Phase 1 (all 7 console gaps) |
| API Team | 2-3 | Phase 1-007 (GraphQL), Phase 2-008 (Real-time) |
| Mobility Team | 2-3 | Phase 2-001 |
| Operations Team | 3-4 | Phase 2-002 |
| Fintech Team | 4-6 | Phase 2-003, Phase 3-002 |
| Marketplace Team | 3-4 | Phase 2-004 |
| Trade Team | 2 | Phase 2-005 |
| Mobile Team | 3-4 | Phase 2-006 |
| POS Team | 2-3 | Phase 2-007 |
| Integrations Team | 3-4 | Phase 3-001 |
| GovTech Team | 2-3 | Phase 3-003 |
| Security/Compliance | 2-3 | Phase 3-004 |
| AI Team | 2-3 | Phase 3-005 |

**Total:** ~45-55 engineers for full parallelization

---

## SUCCESS METRICS (Production Readiness)

| Metric | Target |
|--------|--------|
| API p99 latency | < 200ms |
| Error rate | < 0.1% |
| Availability | 99.99% |
| Deploy frequency | Daily |
| MTTR | < 15min |
| Test coverage | > 90% (unit), > 80% (integration) |
| Security findings | 0 critical, 0 high |
| Constitutional law compliance | 100% (26/26) |
| Capability atom coverage | 295/295 testable |
| GOIP fabric coverage | 18/18 engines tested |

---

## NEXT IMMEDIATE ACTIONS

1. **Create `IMPLEMENTATION_TRACKER.json`** with all 144 gaps as trackable items
2. **Set up GitHub Project** with phases as milestones, gaps as issues
3. **Begin Phase 0, GAP-P0-001** (PostgreSQL hardening) - foundational for all else
4. **Establish CI/CD (GAP-P0-004)** in parallel - enables all future work
5. **Weekly sync** to update tracker, unblock, reprioritize

---

*This plan is the authoritative reference. `IMPLEMENTATION_TRACKER.json` is the live status.*