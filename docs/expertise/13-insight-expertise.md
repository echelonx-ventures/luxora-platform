# Insight Domain Expertise Model

**Foundation:** Insight
**Architecture Domain:** Intelligence
**Canonical Owner:** Insight
**Registry Entry:** `_registry/business-domains.json` → foundation: "Insight"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Insight foundation. The Insight foundation governs analytics, metrics, KPIs, reports, dashboards, insights, intelligence, forecasts, experiments, benchmarks, scores, scoring, trends, and segmentation. Expertise in this domain covers the design, implementation, and governance of analytics and business intelligence systems.

---

## Expertise Areas

### 1. Metrics & KPI Framework
- **Metric definition**: Numerator, denominator, filters, segmentation
- **KPI hierarchy**: Strategic, tactical, operational, leading/lagging
- **Target setting**: Baselines, thresholds, goals, SLA/SLO
- **Metric governance**: Ownership, review cadence, deprecation

### 2. Analytics Architecture
- **Data modeling**: Star schema, snowflake, data vault, activity schema
- **Computation engine**: SQL, streaming, batch, incremental, materialized views
- **Semantic layer**: Metrics layer, headless BI, metadata-driven
- **Performance**: Query optimization, caching, pre-aggregation

### 3. Reporting & Dashboards
- **Report types**: Operational, analytical, executive, regulatory, ad-hoc
- **Dashboard design**: Layout, interactivity, drill-down, alerting
- **Distribution**: Scheduled, embedded, API, self-service
- **Governance**: Certification, lineage, freshness, access control

### 4. Experimentation & Testing
- **Experiment design**: Hypothesis, randomization, power analysis
- **A/B testing**: Assignment, analysis, sequential testing, bandits
- **Feature flags**: Rollout, targeting, kill switches, analytics
- **Causal inference**: RCTs, quasi-experiments, synthetic controls

### 5. Forecasting & Intelligence
- **Time series**: ARIMA, Prophet, LSTM, transformer models
- **Anomaly detection**: Statistical, ML-based, root cause analysis
- **Predictive modeling**: Classification, regression, ranking
- **Decision intelligence**: Optimization, simulation, scenario planning

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `MetricDefinition` | Canonical metric specification | STANDARD | ARCHITECTURAL |
| `KPISpec` | KPI with targets and ownership | STANDARD | CONSTITUTIONAL |
| `DashboardSpec` | Dashboard layout and data bindings | STANDARD | ENGINEERING |
| `ExperimentDesign` | Experiment specification | STANDARD | ENGINEERING |
| `ForecastModel` | Forecast model configuration | STANDARD | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `insight.metric` | Define and compute metrics | Metric certification tests |
| `insight.dashboard` | Build and manage dashboards | Visual regression testing |
| `insight.experiment` | Design and run experiments | Statistical rigor validation |
| `insight.forecast` | Generate forecasts | Backtest accuracy metrics |
| `insight.analyze` | Ad-hoc analysis | Query engine certification |

---

## Evolution Rules

1. **Metric definitions are versioned and immutable** — SUPERSESSION for changes
2. **KPI specs require constitutional authority** — CEL-05
3. **Dashboard specs are generated from declarations** — CEL-17
4. **Experiment designs require statistical review** — CEL-09
5. **Forecast models are retrained on schedule** — Lifecycle transitions

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Value** | `insight.revenue` | Revenue metrics via Value foundation |
| **Commerce** | `insight.commerce` | Commerce analytics via Commerce foundation |
| **Identity** | `insight.user` | User analytics via Identity foundation |
| **Context** | `insight.context` | Contextual analytics via Context foundation |
| **Knowledge** | `insight.cko` | Metric specs as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Insight",
  "domains": ["Intelligence", "Analytics", "BI", "Metrics", "Experimentation", "Forecasting"],
  "owner": "Insight",
  "primitives": ["MetricDefinition", "KPISpec", "DashboardSpec", "ExperimentDesign", "ForecastModel"],
  "capabilities": ["insight.metric", "insight.dashboard", "insight.experiment", "insight.forecast", "insight.analyze"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/intelligence/analytics.py`
- **JS Platform**: `lib/insight.js`, `lib/analytics.js`
- **Routes**: `lib/routes/insight.js`
- **Tests**: `test/insight.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Metric accuracy | CEL-03 | Computation verification |
| Dashboard integrity | CEL-17 | Generated dashboard verification |
| Experiment validity | CEL-09 | Statistical review |
| Forecast transparency | CEL-14 | Model card documentation |
| Data lineage | CEL-18 | Registry mapping |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*