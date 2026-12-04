# UCOS Ω∞ — Offering Foundation

**Foundation:** Offering
**Architecture Domain:** Commerce
**Canonical Owner:** Offering
**Registry Entry:** `_registry/business-domains.json` → foundation: "Offering"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Offering foundation defines offerings, plan tiers, licensing, metering, monetization, billing, invoices, quotas, and usage-based pricing. Every choice offered anywhere is a selection from the domain that owns the subject (LAW-018).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Offering | A commercial offer with terms | `offering` |
| Plan Tier | A pricing tier with features | `plan_tier` |
| License | A grant of usage rights | `license` |
| Meter | A usage measurement | `meter` |
| Monetization Rule | A rule for deriving revenue | `monetization_rule` |
| Invoice | A bill for goods/services | `invoice` |
| Quota | A usage limit | `quota` |
| Usage-Based Pricing | Pricing based on measured usage | `usage_pricing` |

---

## Schemas

- **Offering Schema:** `offering_id`, `name`, `type`, `description`, `plan_tiers[]`, `pricing_model`, `terms`, `status`, `effective_from`, `effective_to`
- **Plan Tier Schema:** `tier_id`, `offering_id`, `name`, `price`, `currency`, `billing_cycle`, `features[]`, `quotas[]`, `limits{}`, `sort_order`
- **License Schema:** `license_id`, `party_id`, `offering_id`, `tier_id`, `status`, `issued_at`, `expires_at`, `seats`, `entitlements[]`
- **Meter Schema:** `meter_id`, `offering_id`, `name`, `unit`, `aggregation`, `source`, `reset_cadence`, `price_per_unit`
- **Monetization Rule Schema:** `rule_id`, `offering_id`, `condition`, `action`, `parameters{}`, `priority`, `status`
- **Invoice Schema:** `invoice_id`, `party_id`, `offering_id`, `period_start`, `period_end`, `lines[]`, `subtotal`, `tax`, `total`, `currency`, `status`, `issued_at`, `due_at`, `paid_at`
- **Quota Schema:** `quota_id`, `offering_id`, `tier_id`, `metric_id`, `limit`, `period`, `action_on_exceed`, `notify_at`
- **Usage Pricing Schema:** `pricing_id`, `offering_id`, `meter_id`, `price`, `currency`, `tiers[]`, `effective_from`, `effective_to`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `offering.create` | Create an offering | Offering |
| `offering.tier.define` | Define a plan tier | Offering |
| `offering.license.grant` | Grant a license | Offering |
| `offering.meter.record` | Record meter reading | Offering |
| `offering.invoice.generate` | Generate invoice | Offering |
| `offering.quota.check` | Check quota | Offering |
| `offering.pricing.compute` | Compute usage-based price | Offering |

---

## Laws & Invariants

- **LAW-018 (Selection From Owners):** Every choice is a selection from the owning domain.
- **LAW-019 (Nothing Invented):** Missing offerings show as incomplete.
- **CEL-09 (Metadata Licence):** Offerings must declare complete metadata.
- **CEL-18 (Registry Licence):** Unregistered offerings refuse execution.

---

## UMB References

- **UMB-001:** Master Book Architecture (offering knowledge layer)
- **UMB-008:** Change Architecture (offering versioning)
- **UMB-011:** Publication Architecture (offering catalog publishing)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/commerce/offering.py` (planned)
- **JS Platform:** `lib/offers.js`, `lib/price-book.js`, `lib/billing.js`, `lib/invoices.js`
- **Routes:** `lib/routes/offers.js`, `lib/routes/billing.js`, `lib/routes/invoices.js`
- **Tests:** `test/offers.js`, `test/price-book.js`, `test/billing.js`, `test/invoices.js`

---

## Registry Mapping

```json
{
  "foundation": "Offering",
  "domains": ["Offerings", "Plan Tiers", "Licensing", "Metering", "Monetization", "Billing", "Invoices", "Quotas", "Usage-Based Pricing"],
  "owner": "Offering",
  "primitives": ["offering", "plan_tier", "license", "meter", "monetization_rule", "invoice", "quota", "usage_pricing"],
  "capabilities": ["offering.create", "offering.tier.define", "offering.license.grant", "offering.meter.record", "offering.invoice.generate", "offering.quota.check", "offering.pricing.compute"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*