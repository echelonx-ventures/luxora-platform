# UCOS Ω∞ — Search Foundation

**Foundation:** Search
**Architecture Domain:** Knowledge
**Canonical Owner:** Search
**Registry Entry:** `_registry/business-domains.json` → foundation: "Search"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Search foundation defines search, discovery, recommendations, ranking, retrieval, and queries. Search filters by owner and category for register entries (GAP-25).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Search Index | A searchable index of artifacts | `search_index` |
| Query | A search request | `query` |
| Result | A search result item | `result` |
| Ranking Rule | A rule for ordering results | `ranking_rule` |
| Facet | A filterable dimension | `facet` |
| Recommendation | A personalized suggestion | `recommendation` |

---

## Schemas

- **Search Index Schema:** `index_id`, `name`, `source`, `fields[]`, `analyzers{}`, `status`, `last_rebuilt`
- **Query Schema:** `query_id`, `text`, `filters{}`, `facets[]`, `sort`, `page`, `page_size`, `user_id`, `timestamp`
- **Result Schema:** `result_id`, `query_id`, `subject_id`, `subject_type`, `score`, `snippet`, `metadata{}`, `rank`
- **Ranking Rule Schema:** `rule_id`, `index_id`, `name`, `expression`, `weight`, `conditions[]`, `enabled`
- **Facet Schema:** `facet_id`, `index_id`, `field`, `type`, `label`, `order`, `size`
- **Recommendation Schema:** `recommendation_id`, `user_id`, `subject_id`, `subject_type`, `reason`, `score`, `generated_at`, `expires_at`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `search.index.build` | Build a search index | Search |
| `search.query.execute` | Execute a search query | Search |
| `search.facet.list` | List facets | Search |
| `search.ranking.define` | Define ranking rule | Search |
| `search.recommend.generate` | Generate recommendations | Search |

---

## Laws & Invariants

- **LAW-013 (Registry First):** Search operates on registered artifacts.
- **LAW-005 (Explainability):** Search results explain why, what evidence, confidence.
- **CEL-13 (Projection Only):** Search indexes are projections from registry.
- **CEL-14 (Explainability Precondition):** Search must be explainable.

---

## UMB References

- **UMB-006:** Knowledge Graph Architecture (search over graph)
- **UMB-013:** Search Architecture (core search model)
- **UMB-011:** Publication Architecture (search result publishing)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/knowledge/search.py` (planned)
- **JS Platform:** `lib/search.js`, `lib/recommendations.js`
- **Routes:** `lib/routes/search.js`, `lib/routes/recommendations.js`
- **Tests:** `test/search.js`, `test/recommendations.js`

---

## Registry Mapping

```json
{
  "foundation": "Search",
  "domains": ["Search", "Discovery", "Recommendations", "Ranking", "Retrieval", "Queries"],
  "owner": "Search",
  "primitives": ["search_index", "query", "result", "ranking_rule", "facet", "recommendation"],
  "capabilities": ["search.index.build", "search.query.execute", "search.facet.list", "search.ranking.define", "search.recommend.generate"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*