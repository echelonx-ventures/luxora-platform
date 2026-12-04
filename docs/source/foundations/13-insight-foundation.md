# UCOS Ω∞ — Insight Foundation

**Foundation:** Insight
**Architecture Domain:** Intelligence
**Canonical Owner:** Insight
**Registry Entry:** `_registry/business-domains.json` → foundation: "Insight"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Insight foundation defines analytics, metrics, KPIs, reports, dashboards, insights, intelligence, forecasts, experiments, benchmarks, scores, scoring, trends, and segmentation.

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Metric | A measurable quantity | `metric` |
| KPI | A key performance indicator | `kpi` |
| Report | A structured analytical output | `report` |
| Dashboard | A composed view of metrics | `dashboard` |
| Insight | A derived analytical finding | `insight` |
| Forecast | A predicted future value | `forecast` |
| Experiment | A controlled test with hypothesis | `experiment` |
| Benchmark | A comparative reference | `benchmark` |
| Score | A computed evaluation | `score` |
| Trend | A directional pattern over time | `trend` |
| Segment | A population subset for analysis | `segment` |

---

## Schemas

- **Metric Schema:** `metric_id`, `name`, `definition`, `unit`, `dimension`, `aggregation`, `frequency`, `source`, `owner`
- **KPI Schema:** `kpi_id`, `metric_id`, `target`, `threshold`, `direction`, `owner`, `review_cadence`
- **Report Schema:** `report_id`, `name`, `type`, `query`, `schedule`, `format`, `recipients[]`, `status`
- **Dashboard Schema:** `dashboard_id`, `name`, `widgets[]`, `layout`, `refresh_interval`, `permissions[]`, `owner_id`
- **Insight Schema:** `insight_id`, `title`, `finding`, `evidence[]`, `confidence`, `impact`, `actionable`, `generated_at`, `model_id`
- **Forecast Schema:** `forecast_id`, `metric_id`, `horizon`, `method`, `predictions[]`, `confidence_interval`, `generated_at`, `model_id`
- **Experiment Schema:** `experiment_id`, `hypothesis`, `variants[]`, `population`, `metrics[]`, `status`, `started_at`, `ended_at`, `conclusion`
- **Benchmark Schema:** `benchmark_id`, `name`, `metric_id`, `reference_value`, `source`, `period`, `updated_at`
- **Score Schema:** `score_id`, `name`, `formula`, `inputs[]`, `range`, `interpretation`, `model_id`
- **Trend Schema:** `trend_id`, `metric_id`, `period`, `direction`, `magnitude`, `significance`, `detected_at`
- **Segment Schema:** `segment_id`, `name`, `criteria`, `population_size`, `metrics[]`, `created_at`, `updated_at`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `insight.metric.define` | Define a metric | Insight |
| `insight.kpi.set` | Set a KPI target | Insight |
| `insight.report.generate` | Generate a report | Insight |
| `insight.dashboard.build` | Build a dashboard | Insight |
| `insight.insight.derive` | Derive an insight | Insight |
| `insight.forecast.generate` | Generate a forecast | Insight |
| `insight.experiment.run` | Run an experiment | Insight |
| `insight.benchmark.compare` | Compare against benchmark | Insight |
| `insight.score.compute` | Compute a score | Insight |
| `insight.trend.detect` | Detect a trend | Insight |
| `insight.segment.define` | Define a segment | Insight |

---

## Laws & Invariants

- **LAW-005 (Explainability):** Every insight answers what, why, who, policy, evidence, confidence, alternatives.
- **LAW-011 (Architectural Freeze):** Insight primitives frozen; change through configuration.
- **CEL-14 (Explainability Precondition):** Insights must be explainable to execute.
- **CEL-17 (Generated Artifacts):** Reports, dashboards generated from declarations.

---

## UMB References

- **UMB-006:** Knowledge Graph Architecture (insight relationships)
- **UMB-011:** Publication Architecture (report publishing)
- **UMB-016:** Control Tower Architecture (insight monitoring)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/intelligence/insight.py` (planned)
- **JS Platform:** `lib/dashboards.js`, `lib/rules.js`, `lib/recommendations.js`
- **Routes:** `lib/routes/analytics.js`, `lib/routes/dashboards.js`, `lib/routes/reports.js`
- **Tests:** `test/dashboards.js`, `test/rules.js`, `test/recommendations.js`, `test/analytics.js`

---

## Registry Mapping

```json
{
  "foundation": "Insight",
  "domains": ["Analytics", "Metrics", "KPIs", "Reports", "Dashboards", "Insights", "Intelligence", "Forecasts", "Experiments", "Benchmarks", "Scores", "Scoring", "Trends", "Segmentation"],
  "owner": "Insight",
  "primitives": ["metric", "kpi", "report", "dashboard", "insight", "forecast", "experiment", "benchmark", "score", "trend", "segment"],
  "capabilities": ["insight.metric.define", "insight.kpi.set", "insight.report.generate", "insight.dashboard.build", "insight.insight.derive", "insight.forecast.generate", "insight.experiment.run", "insight.benchmark.compare", "insight.score.compute", "insight.trend.detect", "insight.segment.define"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*