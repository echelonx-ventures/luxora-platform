# UCOS Ω∞ — Value Foundation

**Foundation:** Value
**Architecture Domain:** Foundations
**Canonical Owner:** Value
**Registry Entry:** `_registry/business-domains.json` → foundation: "Value"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Value foundation defines value, currencies, money, monetary values, exchange rates, FX, economics, wealth, credit, tokens, and asset values. The FX anchor unit should be configurable (GAP-32).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Currency | A monetary unit | `currency` |
| Exchange Rate | A rate between two currencies | `exchange_rate` |
| Monetary Value | An amount in a currency | `monetary_value` |
| Price | A value for a good/service | `price` |
| FX Anchor | The reference currency for FX | `fx_anchor` |
| Token | A digital value representation | `token` |
| Asset Value | A valuation of an asset | `asset_value` |

---

## Schemas

- **Currency Schema:** `currency_id`, `code`, `name`, `symbol`, `decimals`, `minor_unit`, `is_fiat`, `issuer`, `status`, `fx_anchor_weight`
- **Exchange Rate Schema:** `rate_id`, `from_currency_id`, `to_currency_id`, `rate`, `source`, `valid_from`, `valid_to`, `status`
- **Monetary Value Schema:** `value_id`, `amount`, `currency_id`, `precision`, `formatted`
- **Price Schema:** `price_id`, `offering_id`, `currency_id`, `amount`, `type`, `conditions{}`, `effective_from`, `effective_to`, `status`
- **FX Anchor Schema:** `anchor_id`, `currency_id`, `is_primary`, `weights{}`, `updated_at`, `updated_by`
- **Token Schema:** `token_id`, `name`, `symbol`, `decimals`, `standard`, `contract_address`, `chain_id`, `status`
- **Asset Value Schema:** `valuation_id`, `asset_id`, `asset_type`, `value`, `currency_id`, `method`, `as_of`, `confidence`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `value.currency.register` | Register a currency | Value |
| `value.fx.rate.set` | Set exchange rate | Value |
| `value.fx.convert` | Convert between currencies | Value |
| `value.price.compute` | Compute a price | Value |
| `value.anchor.configure` | Configure FX anchor | Value |
| `value.token.register` | Register a token | Value |
| `value.asset.valuate` | Valuate an asset | Value |

---

## Laws & Invariants

- **LAW-008 (Independent Authorities):** Value doesn't embed Geo or Party primitives.
- **LAW-014 (Infinite Extensibility):** New currencies, tokens by registration.
- **LAW-016 (Contextual Distribution):** Currency resolves down place hierarchy.
- **CEL-16 (Authorities Independent):** Value owns currency, not Geo.
- **CEL-21 (Context Resolves Down):** Currency inherits down place tree.

---

## UMB References

- **UMB-001:** Master Book Architecture (value knowledge layer)
- **UMB-004:** Nomenclature Architecture (currency naming)
- **UMB-008:** Change Architecture (currency versioning)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/value/` (planned)
- **JS Platform:** `lib/pricing.js`, `lib/billing.js`, `lib/price-book.js`, `lib/value-units.js`, `lib/local-currency.js`
- **Routes:** `lib/routes/pricing.js`, `lib/routes/billing.js`, `lib/routes/currency.js`
- **Tests:** `test/pricing.js`, `test/billing.js`, `test/price-book.js`, `test/local-currency.js`

---

## Registry Mapping

```json
{
  "foundation": "Value",
  "domains": ["Value", "Currencies", "Money", "Monetary Values", "Exchange Rates", "FX", "Economics", "Wealth", "Credit", "Tokens", "Asset Values"],
  "owner": "Value",
  "primitives": ["currency", "exchange_rate", "monetary_value", "price", "fx_anchor", "token", "asset_value"],
  "capabilities": ["value.currency.register", "value.fx.rate.set", "value.fx.convert", "value.price.compute", "value.anchor.configure", "value.token.register", "value.asset.valuate"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*