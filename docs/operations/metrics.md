# UCOS Ω∞ Operational Metrics

**Document ID**: UCOS-OPS-002
**Version**: 1.0
**Status**: Active
**Owner**: Governance Bridge
**Registry**: _registry/canonical-owners.json

---

## 1. Purpose

Defines the key metrics, thresholds, and alerting rules for monitoring the health, performance, and constitutional compliance of the UCOS Ω∞ platform.

---

## 2. Metric Categories

### 2.1 Governance Metrics

| Metric | Description | Target | Warning | Critical | Source |
|--------|-------------|--------|---------|----------|--------|
| `governance.evaluation.duration_ms` | Time to evaluate all 5 principles | < 5000ms | > 10000ms | > 30000ms | Bridge `evaluatePrinciples()` |
| `governance.decision_tree.duration_ms` | Time to build decision tree | < 3000ms | > 5000ms | > 15000ms | Bridge `buildDecisionTree()` |
| `governance.pipeline.duration_ms` | Full pipeline (Validation→Cert→Accept) | < 30000ms | > 60000ms | > 120000ms | Bridge `governRepository()` |
| `governance.governed_rate` | % of evaluations resulting in GOVERNED | > 95% | < 90% | < 80% | Pipeline report |
| `governance.violations.total` | Total invariant violations per evaluation | 0 | > 0 | > 5 | Governance report |
| `governance.audit_trail.duration_ms` | Time to create/seal audit trail | < 1000ms | > 2000ms | > 5000ms | Bridge `createAuditTrail()` |
| `governance.verify.duration_ms` | Time to verify artifact integrity | < 500ms | > 1000ms | > 3000ms | Bridge `verifyIntegrity()` |

### 2.2 Registry Metrics

| Metric | Description | Target | Warning | Critical | Source |
|--------|-------------|--------|---------|----------|--------|
| `registry.query.duration_ms` | Registry lookup latency (p99) | < 50ms | > 100ms | > 500ms | `lib/registry.js` |
| `registry.domains.registered` | Total registered domains | 70 | < 65 | < 60 | Domain-map test |
| `registry.entities.total` | Total canonical entities | > 1000 | < 900 | < 800 | Registry index |
| `registry.duplicates.detected` | Duplicate capabilities/owners found | 0 | > 0 | > 0 | CEL-INV-10, CEL-INV-11 |
| `registry.hard_coding.violations` | Literal domain concepts in code | 0 | > 0 | > 0 | Hard-coding ratchet |

### 2.3 Bridge Metrics (JS ↔ Python)

| Metric | Description | Target | Warning | Critical | Source |
|--------|-------------|--------|---------|----------|--------|
| `bridge.spawn.duration_ms` | Python subprocess spawn time | < 500ms | > 1000ms | > 3000ms | `runGovernanceCommand()` |
| `bridge.io.duration_ms` | stdin/stdout JSON serialization | < 100ms | > 200ms | > 500ms | Bridge I/O |
| `bridge.error.rate` | Subprocess non-zero exit rate | 0% | > 1% | > 5% | Bridge errors |
| `bridge.timeout.rate` | Subprocess timeout rate (30s default) | 0% | > 0.1% | > 1% | Bridge timeout |

### 2.4 Context Resolution Metrics

| Metric | Description | Target | Warning | Critical | Source |
|--------|-------------|--------|---------|----------|--------|
| `context.resolve.duration_ms` | Universal Context Object resolution | < 200ms | > 500ms | > 1000ms | UCXI resolution |
| `context.precision.evaluations` | Precedence resolution evaluations | 100% | < 100% | < 100% | Context engine |
| `context.conflicts.detected` | Context conflicts per resolution | 0 | > 0 | > 5 | Multi-context |

### 2.5 Platform Metrics (Commerce)

| Metric | Description | Target | Warning | Critical | Source |
|--------|-------------|--------|---------|----------|--------|
| `platform.api.latency_p99` | API response time p99 | < 200ms | > 500ms | > 1000ms | API gateway |
| `platform.api.error_rate` | 5xx error rate | < 0.1% | > 1% | > 5% | API gateway |
| `platform.checkout.success_rate` | Checkout completion rate | > 99% | < 98% | < 95% | Commerce engine |
| `platform.pricing.accuracy` | Pricing calculation correctness | 100% | < 100% | < 100% | Pricing engine |
| `platform.inventory.accuracy` | Inventory sync accuracy | > 99.9% | < 99.5% | < 99% | Inventory engine |

---

## 3. Alerting Rules

### 3.1 Governance Alerts

```yaml
# governance-evaluation-slow
- alert: GovernanceEvaluationSlow
  expr: histogram_quantile(0.95, rate(governance_evaluation_duration_seconds_bucket[5m])) > 10
  for: 2m
  labels:
    severity: warning
    domain: governance
  annotations:
    summary: "Governance evaluation p95 > 10s"
    runbook: "runbooks/governance-slow.md"

# governance-pipeline-failed
- alert: GovernancePipelineFailed
  expr: increase(governance_pipeline_failed_total[5m]) > 0
  for: 0m
  labels:
    severity: critical
    domain: governance
  annotations:
    summary: "Governance pipeline failed - repository not governed"
    runbook: "runbooks/governance-failed.md"

# governance-violations-detected
- alert: GovernanceViolationsDetected
  expr: governance_violations_total > 0
  for: 1m
  labels:
    severity: warning
    domain: governance
  annotations:
    summary: "Invariant violations detected in governance evaluation"
    runbook: "runbooks/governance-violations.md"
```

### 3.2 Registry Alerts

```yaml
# registry-query-slow
- alert: RegistryQuerySlow
  expr: histogram_quantile(0.99, rate(registry_query_duration_seconds_bucket[5m])) > 0.1
  for: 5m
  labels:
    severity: warning
    domain: registry
  annotations:
    summary: "Registry query p99 > 100ms"
    runbook: "runbooks/registry-slow.md"

# registry-hard-coding-violation
- alert: RegistryHardCodingViolation
  expr: registry_hard_coding_violations > 0
  for: 0m
  labels:
    severity: critical
    domain: registry
  annotations:
    summary: "Hard-coded domain literals detected in code"
    runbook: "runbooks/hard-coding-violation.md"
```

### 3.3 Bridge Alerts

```yaml
# bridge-spawn-slow
- alert: BridgeSpawnSlow
  expr: histogram_quantile(0.95, rate(bridge_spawn_duration_seconds_bucket[5m])) > 1
  for: 5m
  labels:
    severity: warning
    domain: bridge
  annotations:
    summary: "Python subprocess spawn p95 > 1s"
    runbook: "runbooks/bridge-slow.md"

# bridge-error-rate
- alert: BridgeErrorRateHigh
  expr: rate(bridge_errors_total[5m]) / rate(bridge_calls_total[5m]) > 0.01
  for: 2m
  labels:
    severity: critical
    domain: bridge
  annotations:
    summary: "Bridge error rate > 1%"
    runbook: "runbooks/bridge-errors.md"
```

### 3.4 Platform Alerts

```yaml
# platform-api-latency
- alert: PlatformAPILatencyHigh
  expr: histogram_quantile(0.99, rate(platform_api_duration_seconds_bucket[5m])) > 0.5
  for: 5m
  labels:
    severity: warning
    domain: platform
  annotations:
    summary: "Platform API p99 > 500ms"

# platform-checkout-failures
- alert: PlatformCheckoutFailures
  expr: rate(platform_checkout_failed_total[5m]) / rate(platform_checkout_total[5m]) > 0.02
  for: 2m
  labels:
    severity: critical
    domain: platform
  annotations:
    summary: "Checkout failure rate > 2%"
```

---

## 4. Dashboard Panels

### 4.1 Governance Dashboard
- **Governance Evaluation Latency** (heatmap, 1h/6h/24h)
- **Pipeline Success Rate** (time series, target line at 95%)
- **Invariant Violations** (bar chart by invariant ID)
- **Decision Tree Build Time** (time series)
- **Audit Trail Creation Time** (time series)
- **Governed vs Not-Governed** (pie chart)

### 4.2 Registry Dashboard
- **Query Latency** (heatmap, p50/p95/p99)
- **Registered Domains** (gauge, target 70)
- **Entity Count** (time series)
- **Hard-Coding Violations** (counter, target 0)
- **Duplicate Detection** (counter, target 0)

### 4.3 Bridge Dashboard
- **Subprocess Spawn Time** (heatmap)
- **Error Rate** (time series, % scale)
- **Timeout Rate** (time series, % scale)
- **Call Volume** (time series, req/s)

### 4.4 Platform Dashboard
- **API Latency** (heatmap, p50/p95/p99)
- **Error Rate** (time series, % scale)
- **Checkout Success** (time series, target 99%)
- **Pricing Accuracy** (gauge, target 100%)

---

## 5. SLO Definitions

| SLO | Target | Measurement Window | Error Budget |
|-----|--------|-------------------|--------------|
| Governance Evaluation Availability | 99.9% | 30 days | 43 min/month |
| Governance Evaluation Latency (p95) | < 10s | 30 days | 1% of requests |
| Registry Query Availability | 99.99% | 30 days | 4 min/month |
| Registry Query Latency (p99) | < 100ms | 30 days | 1% of requests |
| Bridge Availability | 99.9% | 30 days | 43 min/month |
| Platform API Availability | 99.95% | 30 days | 21 min/month |
| Platform API Latency (p99) | < 500ms | 30 days | 1% of requests |

---

## 6. Metric Collection

### 6.1 Bridge Instrumentation
```javascript
// In lib/governance-bridge.js - add to runGovernanceCommand()
const start = process.hrtime.bigint();
// ... execute command ...
const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;

// Emit metrics
metrics.histogram('governance.bridge.duration_ms', durationMs, {
  command: command,
  success: code === 0
});
```

### 6.2 Python Engine Instrumentation
```python
# In engine/governance/cli.py - add to each command
import time
start = time.perf_counter()
# ... execute ...
duration_ms = (time.perf_counter() - start) * 1000

# Emit metrics
metrics.histogram('governance.python.duration_ms', duration_ms, {
    'command': command,
    'success': True
})
```

### 6.3 Registry Instrumentation
```javascript
// In lib/registry.js
const start = process.hrtime.bigint();
const result = await registry.lookup(key);
const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;

metrics.histogram('registry.query.duration_ms', durationMs, {
  domain: domain,
  hit: !!result
});
```

---

## 7. Retention & Storage

| Metric Type | Resolution | Retention | Storage |
|-------------|------------|-----------|---------|
| High-resolution (10s) | 10 seconds | 7 days | Prometheus/TSDB |
| Medium-resolution (1m) | 1 minute | 30 days | Prometheus/TSDB |
| Low-resolution (1h) | 1 hour | 1 year | Aggregated/Downsampled |
| Audit metrics | Event | 7 years | Append-only store |

---

## 8. Version History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-02 | Governance Bridge | Initial version |

---

## 9. Related Documents

- [Operational Procedures](procedures.md)
- [Incident Response Playbook](incident-response.md)
- [Operational Runbooks](runbooks/)
- [Operational SLAs](sla.md)