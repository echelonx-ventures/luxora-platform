# UCOS Ω∞ — Foundation Index

**Version:** 1.0
**Date:** 2026-12-02
**Status:** Active — Phase 1 Foundation Audit

---

## The 22 Universal Foundations

Every domain in the UCOS platform is a sub-entity of exactly one foundation. A foundation is the irreducible knowledge area that owns the primitives, schemas, rules, and capabilities for its concern. No foundation can be decomposed further; every foundation is complete from zero to infinite.

| # | Foundation | Domain | Canonical Owner | Status |
|---|------------|--------|-----------------|--------|
| 1 | [Agent](./01-agent-foundation.md) | Intelligence | Agent | Documented |
| 2 | [Audit](./02-audit-foundation.md) | Security | Audit | Documented |
| 3 | [Authority](./03-authority-foundation.md) | Constitutional | Authority | Documented |
| 4 | [Commerce](./04-commerce-foundation.md) | Commerce | Commerce | Documented |
| 5 | [Communication](./05-communication-foundation.md) | Runtime | Communication | Documented |
| 6 | [Compliance](./06-compliance-foundation.md) | Security | Compliance | Documented |
| 7 | [Content](./07-content-foundation.md) | Knowledge | Content | Documented |
| 8 | [Experience](./08-experience-foundation.md) | Runtime | Experience | Documented |
| 9 | [Expression](./09-expression-foundation.md) | Knowledge | Expression | Documented |
| 10 | [Geo](./10-geo-foundation.md) | Foundations | Geo | Documented |
| 11 | [Guidance](./11-guidance-foundation.md) | Knowledge | Guidance | Documented |
| 12 | [Identity](./12-identity-foundation.md) | Foundations | Identity | Documented |
| 13 | [Insight](./13-insight-foundation.md) | Intelligence | Insight | Documented |
| 14 | [Integration](./14-integration-foundation.md) | Federation | Integration | Documented |
| 15 | [Offering](./15-offering-foundation.md) | Commerce | Offering | Documented |
| 16 | [Operations](./16-operations-foundation.md) | Operations | Operations | Documented |
| 17 | [Party](./17-party-foundation.md) | Foundations | Party | Documented |
| 18 | [Registry](./18-registry-foundation.md) | Nuclei | Registry | Documented |
| 19 | [Rule](./19-rule-foundation.md) | Constitutional | Rule | Documented |
| 20 | [Search](./20-search-foundation.md) | Knowledge | Search | Documented |
| 21 | [Security](./21-security-foundation.md) | Security | Security | Documented |
| 22 | [Value](./22-value-foundation.md) | Foundations | Value | Documented |

---

## Foundation Principles

1. **One Owner Per Foundation.** Each foundation has exactly one canonical owner (recorded in `_registry/canonical-owners.json`).
2. **Registry First.** Every foundation is registered in `_registry/business-domains.json` with its owning domain.
3. **No Embedding.** No foundation embeds another foundation's primitives (LAW-008).
4. **Projection Only.** Foundation documents are projections from the registry, not authored sources (LAW-003).
5. **Configuration Over Code.** Foundation behaviour is driven by metadata, not product-specific code (LAW-006).

---

## Cross-References

- **Business Domains Registry:** `_registry/business-domains.json` (70 domains, 22 foundations)
- **Canonical Owners:** `_registry/canonical-owners.json` (50 owners across 16 architecture domains)
- **Architecture Vision:** `docs/ARCHITECTURE-VISION.md` (16 architecture domains)
- **Constitutional Laws:** `related/ucos-consolidation/engine/constitution/law.py` (21 CEL clauses)
- **Master Book:** `related/ucos-consolidation/00-BOOK/MASTER-BOOK/` (UMB-000 through UMB-020)

---

## Audit Checklist

- [x] All 22 foundations identified from `_registry/business-domains.json`
- [x] Each foundation has a canonical owner in `_registry/canonical-owners.json`
- [x] Each foundation has a document in `docs/source/foundations/`
- [ ] Each foundation document references its UMB source (if applicable)
- [ ] Each foundation document declares its primitives, schemas, and capabilities
- [ ] Each foundation document declares its domain ownership mapping

---

*This index is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*