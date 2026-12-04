# Commerce Domain Expertise Model

**Foundation:** Commerce
**Architecture Domain:** Commerce
**Canonical Owner:** Commerce
**Registry Entry:** `_registry/business-domains.json` → foundation: "Commerce"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Commerce foundation. The Commerce foundation governs products, catalog, orders, cart, checkout, pricing, offers, promotions, inventory, fulfillment, marketplace, sellers, merchants, subscriptions, contracts, payments, and all commercial operations. Expertise in this domain covers the design, implementation, and governance of commercial systems.

---

## Expertise Areas

### 1. Product & Catalog Management
- **Product modeling**: Variants, attributes, categories, taxonomies
- **Catalog organization**: Hierarchies, faceted navigation, search optimization
- **Lifecycle**: Draft → Published → Archived, versioning, supersession
- **Localization**: Multi-language, multi-currency, regional assortments

### 2. Pricing & Promotions
- **Price models**: List, sale, tiered, volume, dynamic, negotiated
- **Promotion engine**: Coupons, discounts, BOGO, bundles, loyalty
- **Price books**: Channel-specific, customer-specific, time-bound
- **FX & multi-currency**: Exchange rates, rounding, display currencies

### 3. Order & Checkout
- **Cart persistence**: Session, authenticated, cross-device
- **Checkout flow**: Address, shipping, payment, confirmation
- **Order management**: States, transitions, modifications, cancellations
- **Split fulfillment**: Multiple shipments, dropship, BOPIS

### 4. Marketplace & Multi-merchant
- **Seller onboarding**: KYC, verification, tiered capabilities
- **Commission models**: Percentage, fixed, tiered, category-specific
- **Settlement**: Payouts, holds, disputes, reconciliation
- **Catalog federation**: Shared vs. exclusive inventory

### 5. Payments & Financial Operations
- **Payment methods**: Cards, wallets, BNPL, bank transfers, crypto
- **PSP orchestration**: Routing, fallback, tokenization, 3DS
- **Risk & fraud**: Scoring, rules, ML models, chargeback management
- **Revenue recognition**: Deferred, recognized, subscription metrics

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `ProductSpec` | Complete product definition | STANDARD | ARCHITECTURAL |
| `PriceBook` | Price book with rules and validity | POLICY | ARCHITECTURAL |
| `PromotionRule` | Promotion logic and constraints | RULE | ENGINEERING |
| `OrderTemplate` | Order workflow and state machine | STANDARD | ARCHITECTURAL |
| `SettlementPolicy` | Marketplace settlement rules | POLICY | CONSTITUTIONAL |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `commerce.catalog` | Manage product catalogs | Catalog consistency tests |
| `commerce.price` | Calculate prices with all rules | Price engine certification |
| `commerce.checkout` | Execute checkout flows | E2E test coverage |
| `commerce.order` | Manage order lifecycle | State machine verification |
| `commerce.settle` | Execute marketplace settlements | Reconciliation audit |

---

## Evolution Rules

1. **Price books are versioned and time-bound** — SUPERSESSION for changes
2. **Promotion rules require marketing authority ratification** — CEL-05
3. **Order state transitions are immutable once executed** — CEL-04 (gateway)
4. **Settlement policies require constitutional authority** — CEL-05
5. **Product schemas evolve by registration only** — CEL-19

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Value** | `commerce.pricing` | Pricing calculations via Value foundation |
| **Party** | `commerce.merchant` | Merchant identity via Party foundation |
| **Security** | `commerce.payment` | Payment security via Security foundation |
| **Knowledge** | `commerce.cko` | Commerce rules as CKOs via Knowledge foundation |
| **Context** | `commerce.regional` | Regional rules via Context foundation |

---

## Registry Mapping

```json
{
  "foundation": "Commerce",
  "domains": ["Commerce", "Products", "Orders", "Pricing", "Marketplace", "Payments"],
  "owner": "Commerce",
  "primitives": ["ProductSpec", "PriceBook", "PromotionRule", "OrderTemplate", "SettlementPolicy"],
  "capabilities": ["commerce.catalog", "commerce.price", "commerce.checkout", "commerce.order", "commerce.settle"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/value/pricing.py`
- **JS Platform**: `lib/billing.js`, `lib/pricing.js`, `lib/cart.js`
- **Routes**: `lib/routes/commerce.js`
- **Tests**: `test/commerce.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Price accuracy | CEL-03 | Price engine certification |
| Order integrity | CEL-04 | Gateway mutation control |
| Payment security | CEL-06 | PSP compliance certification |
| Marketplace fairness | CEL-05 | Independent settlement authority |
| Regulatory compliance | CEL-18 | Compliance foundation mapping |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*