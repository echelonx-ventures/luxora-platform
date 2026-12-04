# Operations Domain Expertise Model

**Foundation:** Operations
**Architecture Domain:** Operations
**Canonical Owner:** Operations
**Registry Entry:** `_registry/business-domains.json` → foundation: "Operations"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Operations foundation. The Operations foundation governs operations, deployment, environments, monitoring, observability, reliability, availability, scalability, resilience, disaster recovery, continuity, incidents, backups, infrastructure, cloud, edge, clusters, performance, capacity planning, SRE, and DevOps. Expertise in this domain covers the design, implementation, and governance of operational systems.

---

## Expertise Areas

### 1. Deployment & Release
- **Deployment strategies**: Blue-green, canary, rolling, feature flags
- **Release management**: Versioning, changelogs, rollback, approval gates
- **Environment promotion**: Dev → Staging → Prod, promotion criteria
- **Infrastructure as Code**: Terraform, Pulumi, CloudFormation, GitOps

### 2. Monitoring & Observability
- **Metrics**: RED (Rate, Errors, Duration), USE (Utilization, Saturation, Errors)
- **Logging**: Structured, correlated, sampled, retention
- **Tracing**: Distributed, span context, sampling, service maps
- **Alerting**: Threshold, anomaly, forecast, notification routing

### 3. Reliability Engineering
- **SLO/SLI**: Definition, measurement, error budgets, burn rate
- **Chaos engineering**: Experiments, blast radius, automation
- **Capacity planning**: Demand forecasting, scaling policies, quotas
- **Disaster recovery**: RPO/RTO, failover, backup validation, drills

### 4. Incident Management
- **Incident lifecycle**: Detection, triage, mitigation, resolution, postmortem
- **On-call**: Rotations, escalation, runbooks, handoffs
- **War rooms**: Communication, coordination, stakeholder updates
- **Blameless postmortems**: Timeline, root cause, action items, tracking

### 5. Infrastructure & Platform
- **Cloud platforms**: Multi-cloud, hybrid, edge, serverless, Kubernetes
- **Networking**: VPC, service mesh, DNS, load balancing, zero trust
- **Storage**: Block, file, object, database, cache, backup
- **Security hardening**: CIS benchmarks, vulnerability scanning, compliance

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `DeploymentPipeline` | CI/CD pipeline specification | STANDARD | ARCHITECTURAL |
| `SLODefinition` | Service level objective specification | STANDARD | CONSTITUTIONAL |
| `Runbook` | Operational procedure document | STANDARD | ENGINEERING |
| `IncidentRecord` | Incident timeline and resolution | EVIDENCE | ENGINEERING |
| `CapacityPlan` | Capacity forecast and scaling rules | FACT | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `operations.deploy` | Execute deployments | Deployment success rate |
| `operations.monitor` | Monitor system health | Alert precision/recall |
| `operations.incident` | Manage incidents | MTTR, MTBF metrics |
| `operations.capacity` | Plan and manage capacity | Forecast accuracy |
| `operations.recover` | Execute disaster recovery | DR drill success rate |

---

## Evolution Rules

1. **Deployment pipelines are versioned and immutable** — SUPERSESSION for changes
2. **SLO definitions require constitutional authority** — CEL-05
3. **Runbooks are generated from declarations** — CEL-17
4. **Incident records are immutable evidence** — CEL-04
5. **Capacity plans are updated on schedule** — Lifecycle transitions

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Runtime** | `operations.runtime` | Runtime execution via Runtime foundation |
| **Security** | `operations.security` | Infrastructure security via Security foundation |
| **Audit** | `operations.audit` | Operational events via Audit foundation |
| **Integration** | `operations.ci` | CI/CD via Integration foundation |
| **Knowledge** | `operations.cko` | Operational specs as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Operations",
  "domains": ["Operations", "SRE", "DevOps", "Monitoring", "Incident Management", "Disaster Recovery"],
  "owner": "Operations",
  "primitives": ["DeploymentPipeline", "SLODefinition", "Runbook", "IncidentRecord", "CapacityPlan"],
  "capabilities": ["operations.deploy", "operations.monitor", "operations.incident", "operations.capacity", "operations.recover"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/runtime/operations.py`
- **JS Platform**: `lib/operations.js`
- **Routes**: `lib/routes/operations.js`
- **Tests**: `test/operations.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Deployment safety | CEL-04 | Gateway mutation control |
| SLO compliance | CEL-11 | Error budget tracking |
| Incident response | CEL-03 | Runbook execution verification |
| DR readiness | CEL-11 | DR drill certification |
| Capacity accuracy | CEL-09 | Forecast validation |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*