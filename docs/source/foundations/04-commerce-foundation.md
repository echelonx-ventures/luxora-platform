# UCOS Ω∞ — Commerce Foundation

**Foundation:** Commerce
**Architecture Domain:** Commerce
**Canonical Owner:** Commerce
**Registry Entry:** `_registry/business-domains.json` → foundation: "Commerce"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Commerce foundation defines products, catalog, orders, cart, checkout, pricing, offers, promotions, inventory, fulfillment, shipping, marketplace, sellers, subscriptions, payments, refunds, returns, loyalty, brands, SKUs, suppliers, procurement, trade, auctions, rides, mobility, manufacturing, finance, banking, lending, loans, insurance, wallets, and tax.

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Product | A sellable item in the catalog | `product` |
| Order | A customer's purchase request | `order` |
| Cart | A session's pending items | `cart` |
| Checkout | The purchase completion flow | `checkout` |
| Offer | A commercial proposal | `offer` |
| Promotion | A time-limited incentive | `promotion` |
| Inventory | Stock levels and allocation | `inventory` |
| Fulfillment | Delivery of goods/services | `fulfillment` |
| Shipment | Physical delivery tracking | `shipment` |
| Marketplace | Multi-seller commerce platform | `marketplace` |
| Subscription | Recurring commercial relationship | `subscription` |
| Payment | Financial transaction | `payment` |
| Refund | Return of payment | `refund` |
| Return | Return of goods | `return` |
| Loyalty | Customer reward program | `loyalty` |

---

## Schemas

- **Product Schema:** `product_id`, `sku`, `name`, `description`, `type_id`, `attributes{}`, `price_id`, `inventory_id`, `status`, `created_at`, `updated_at`
- **Order Schema:** `order_id`, `party_id`, `store_id`, `items[]`, `total`, `currency`, `status`, `placed_at`, `fulfilled_at`
- **Cart Schema:** `cart_id`, `party_id`, `store_id`, `items[]`, `expires_at`
- **Checkout Schema:** `checkout_id`, `cart_id`, `payment_method`, `shipping_address`, `billing_address`, `status`
- **Offer Schema:** `offer_id`, `seller_id`, `product_id`, `price`, `currency`, `terms`, `valid_from`, `valid_to`
- **Promotion Schema:** `promotion_id`, `name`, `type`, `conditions`, `discount`, `starts_at`, `ends_at`, `usage_limit`
- **Inventory Schema:** `inventory_id`, `product_id`, `location_id`, `quantity_available`, `quantity_reserved`, `reorder_point`
- **Fulfillment Schema:** `fulfillment_id`, `order_id`, `type`, `status`, `tracking`, `items[]`, `estimated_delivery`
- **Marketplace Schema:** `marketplace_id`, `name`, `sellers[]`, `commission_rules`, `policies`
- **Subscription Schema:** `subscription_id`, `party_id`, `plan_id`, `status`, `current_period_start`, `current_period_end`, `cancel_at`
- **Payment Schema:** `payment_id`, `order_id`, `amount`, `currency`, `method`, `status`, `gateway_ref`, `processed_at`
- **Refund Schema:** `refund_id`, `payment_id`, `amount`, `reason`, `status`, `processed_at`
- **Return Schema:** `return_id`, `order_id`, `items[]`, `reason`, `status`, `refund_id`, `received_at`
- **Loyalty Schema:** `loyalty_id`, `party_id`, `program_id`, `points_balance`, `tier`, `earned_at`, `expires_at`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `commerce.product.create` | Create a product | Commerce |
| `commerce.order.place` | Place an order | Commerce |
| `commerce.cart.manage` | Manage cart | Commerce |
| `commerce.checkout.complete` | Complete checkout | Commerce |
| `commerce.offer.create` | Create an offer | Commerce |
| `commerce.promotion.apply` | Apply promotion | Commerce |
| `commerce.inventory.allocate` | Allocate inventory | Commerce |
| `commerce.fulfillment.create` | Create fulfillment | Commerce |
| `commerce.marketplace.manage` | Manage marketplace | Commerce |
| `commerce.subscription.manage` | Manage subscription | Commerce |
| `commerce.payment.process` | Process payment | Commerce |
| `commerce.refund.issue` | Issue refund | Commerce |
| `commerce.return.process` | Process return | Commerce |
| `commerce.loyalty.accrue` | Accrue loyalty points | Commerce |

---

## Laws & Invariants

- **LAW-001 (Zero Hard Coding):** No business concept (product, service, offer, subscription, contract) is modelled as a primitive.
- **LAW-008 (Independent Authorities):** A store stores no country; a place stores no currency.
- **LAW-017 (Platform-Owned Master Data):** Master data belongs to the platform; tenants select through views.
- **LAW-018 (Selection From Owners):** Every choice is a selection from the owning domain.
- **CEL-12 (Hard Coding Forbidden):** No literal domain concepts in artifacts.
- **CEL-17 (Generated Artifacts):** Commerce artifacts generated from declarations.

---

## UMB References

- **UMB-001:** Master Book Architecture (commerce knowledge layer)
- **UMB-003:** Identity Architecture (product identity)
- **UMB-006:** Knowledge Graph Architecture (commerce relationships)
- **UMB-012:** Synchronization Architecture (commerce data sync)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/commerce/` (planned)
- **JS Platform:** `lib/orders.js`, `lib/returns.js`, `lib/refunds.js`, `lib/listings.js`, `lib/negotiation.js`, `lib/auctions.js`, `lib/conversations.js`, `lib/groupbuy.js`, `lib/substitutions.js`, `lib/tell.js`, `lib/offers.js`, `lib/qcommerce.js`, `lib/fintech.js`, `lib/trade.js`, `lib/marketplace-ext.js`, `lib/pickup.js`, `lib/delivery-windows.js`, `lib/serviceable-areas.js`, `lib/preorders.js`
- **Routes:** `lib/routes/orders.js`, `lib/routes/returns.js`, `lib/routes/checkout.js`, `lib/routes/marketplace.js`, `lib/routes/subscriptions.js`
- **Tests:** `test/orders.js`, `test/returns.js`, `test/checkout.js`, `test/marketplace.js`, `test/shopper.js`

---

## Registry Mapping

```json
{
  "foundation": "Commerce",
  "domains": ["Products", "Orders", "Cart", "Checkout", "Offers", "Promotions", "Inventory", "Fulfillment", "Shipping", "Marketplace", "Sellers", "Subscriptions", "Payments", "Refunds", "Returns", "Loyalty", "Brands", "SKUs", "Suppliers", "Procurement", "Trade", "Auctions", "Rides", "Mobility", "Manufacturing", "Finance", "Banking", "Lending", "Loans", "Insurance", "Wallets", "Tax"],
  "owner": "Commerce",
  "primitives": ["product", "order", "cart", "checkout", "offer", "promotion", "inventory", "fulfillment", "shipment", "marketplace", "subscription", "payment", "refund", "return", "loyalty"],
  "capabilities": ["commerce.product.create", "commerce.order.place", "commerce.cart.manage", "commerce.checkout.complete", "commerce.offer.create", "commerce.promotion.apply", "commerce.inventory.allocate", "commerce.fulfillment.create", "commerce.marketplace.manage", "commerce.subscription.manage", "commerce.payment.process", "commerce.refund.issue", "commerce.return.process", "commerce.loyalty.accrue"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*