# Platform billing

> Generated from `_registry/business-domains.json`, the code and `docs/source/platform_billing.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

What the platform charges its stores: plans, subscriptions to plans, usage metering, invoices and credit notes.

**Foundation domain:** Value · **Used by:** Store administrator, Platform administrator

## Architecture

| Module | What it is |
|---|---|
| `lib/billing.js` | first-class Billing engine (line items + tax + usage metering + credit notes + dunning + aging). Used for subscription invoices, plan-change proration, metered usage (AI units, orders over plan cap, storage), refunds-to-wallet, and platform revenue. All amounts in a single currency (platform billing currency, default USD); taxes flow through the Tax engine. Complements offers.js (discounts on invoices) + connect.js (gateway payment). |
| `lib/price-book.js` | the price book: what everything a store can get costs, and the platform's own billing of it (no outside billing service). lib/seed/price-book.json declares the shape. |
| `lib/routes/platform_billing.js` | platform_billing domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the platform_billing domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

## Data model

### `plans`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `price_month` | REAL NOT NULL DEFAULT 0 |
| `currency` | TEXT |
| `max_products` | INTEGER NOT NULL DEFAULT 100 |
| `max_orders_month` | INTEGER NOT NULL DEFAULT 100 |
| `features` | TEXT DEFAULT '{}' |
| `position` | INTEGER DEFAULT 0 |
| `uid` | TEXT |

### `invoices`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL REFERENCES tenants(id) |
| `number` | TEXT NOT NULL UNIQUE |
| `period_start` | TEXT |
| `period_end` | TEXT |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'draft' |
| `issued_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `paid_at` | TEXT |
| `note` | TEXT DEFAULT '' |
| `trace_id` | TEXT |
| `uid` | TEXT |

### `billing_items`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL |
| `item` | TEXT NOT NULL |
| `model` | TEXT NOT NULL |
| `amount` | REAL DEFAULT 0 |
| `currency` | TEXT DEFAULT '' |
| `interval_key` | TEXT DEFAULT '' |
| `units` | INTEGER DEFAULT 1 |
| `status` | TEXT NOT NULL |
| `period_start` | TEXT |
| `period_end` | TEXT |
| `invoice_id` | INTEGER |
| `origin` | TEXT DEFAULT '' |
| `note` | TEXT DEFAULT '' |
| `started_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `ended_at` | TEXT |

### `invoice_lines`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `invoice_id` | INTEGER NOT NULL |
| `tenant_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL DEFAULT 'plan' |
| `description` | TEXT NOT NULL |
| `qty` | REAL DEFAULT 1 |
| `unit_amount` | REAL DEFAULT 0 |
| `amount` | REAL DEFAULT 0 |
| `tax` | REAL DEFAULT 0 |
| `tax_class` | TEXT DEFAULT 'standard' |
| `ref` | TEXT DEFAULT '' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `uid` | TEXT |

### `usage_records`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL |
| `ref` | TEXT DEFAULT '' |
| `description` | TEXT NOT NULL DEFAULT '' |
| `qty` | REAL DEFAULT 1 |
| `unit_amount` | REAL DEFAULT 0 |
| `amount` | REAL DEFAULT 0 |
| `currency` | TEXT |
| `period` | TEXT NOT NULL DEFAULT '' |
| `billed` | INTEGER DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `uid` | TEXT |

### `credit_notes`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `number` | TEXT NOT NULL UNIQUE |
| `invoice_id` | INTEGER |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `reason` | TEXT DEFAULT '' |
| `status` | TEXT NOT NULL DEFAULT 'issued' |
| `to_wallet` | INTEGER DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `uid` | TEXT |

### `billing_events`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `invoice_id` | INTEGER |
| `kind` | TEXT NOT NULL |
| `detail` | TEXT DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `uid` | TEXT |

### `usage_events`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER |
| `entity` | TEXT NOT NULL |
| `entity_id` | INTEGER |
| `event_type` | TEXT NOT NULL |
| `quantity` | REAL NOT NULL DEFAULT 1 |
| `unit` | TEXT NOT NULL DEFAULT 'count' |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/admin/billing` | `apiAdminBilling` | — |
| `POST /api/billing/invoices/:id/pay` | `apiBillingPay` | — |
| `GET /api/platform/plans` | `apiPlatformPlans` | — |
| `POST /api/platform/plans` | `apiPlatformPlanSave` | — |
| `PUT /api/platform/plans/:id` | `apiPlatformPlanSave` | — |
| `GET /api/platform/invoices` | `apiPlatformInvoices` | — |
| `POST /api/platform/invoices/:id/refund` | `apiPlatformInvoiceRefund` | — |
| `POST /api/platform/billing/dunning` | `apiPlatformDunning` | — |
| `GET /api/platform/billing/aging` | `apiPlatformAging` | — |
| `POST /api/platform/usage` | `apiPlatformUsage` | — |
| `GET /api/admin/billing/detail` | `apiAdminBillingDetail` | — |
| `POST /api/platform/invoices/:id/pay` | `apiPlatformInvoicePay` | — |
| `GET /api/platform/revenue` | `apiPlatformRevenue` | — |
| `GET /api/platform/billing/pricing` | `apiPlatformPricing` | the price book as the platform sets it: every item with its list price and where it comes from (the item, its group or its kind; the catalogue; free), the billing settings and the choices |
| `GET /api/platform/billing/pricing/stores/:id` | `apiPlatformPricingStore` | one store's prices and billing: what each item costs it and why, its settings, what it has taken |
| `PUT /api/platform/billing/pricing/price` | `apiPlatformPricingSet` | sets a price: `kind`, `key` and `level` (item, group or kind); `terms` (null clears); for every store (the list price), one store (`tenant_id`) or a place (`place`); from `from` until `to` |
| `PUT /api/platform/billing/pricing/settings` | `apiPlatformPricingSettings` | the billing settings — charge or everything free, grace days, on unpaid, fallback plan — for every store, or one (`tenant_id`; a blank value returns it to the platform's) |
| `POST /api/platform/billing/pricing/run` | `apiPlatformPricingRun` | runs the billing sweep now: renewals, trials ending, unpaid falling back, paid coming back, usage |
| `GET /api/admin/billing/pricing` | `apiAdminPricing` | what the store pays for what it can get, why, and what it has taken |
| `POST /api/admin/billing/addons` | `apiAdminAddonBuy` | buys `units` of an add-on (more products, more orders a month…), billed at the store's price for it |
| `DELETE /api/admin/billing/addons/:key` | `apiAdminAddonRelease` | gives up an add-on: nothing more is billed and its allowance goes |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Invoice (`invoice`)

```mermaid
stateDiagram-v2
  [*] --> draft
  paid --> [*]
  note right of draft : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `draft` | draft | collectable, open |
| `overdue` | overdue | collectable, open, late |
| `paid` | paid | terminal, success |

Actions: 

### Credit note (`credit_note`)

```mermaid
stateDiagram-v2
  [*] --> issued
  voided --> [*]
  note right of issued : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `issued` |  | live |
| `voided` |  | void, terminal |

Actions: 

### Platform plan subscription (`plan_subscription`)

```mermaid
stateDiagram-v2
  [*] --> trialing
  cancelled --> [*]
  note right of trialing : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `trialing` |  | current, trial |
| `active` |  | current, paying |
| `past_due` |  |  |
| `cancelled` |  | terminal |

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Store administrator / Platform administrator]) --> UI[store console, platform console]
  UI --> API[21 API routes]
  API --> ENG[billing.js, price-book.js, platform_billing.js]
  ENG --> DB[(plans, invoices, billing_items, invoice_lines, usage_records, credit_notes, …)]
  ENG --> SM{{3 state machines}}
```

## User interface

**Store console:** 🧮 Billing

**Platform console:** 🔁 Subscriptions · 💼 Plans · 🧾 Invoices · 💳 Billing Ops

## User flows

_Not yet written — `docs/source/platform_billing.md`, section `## Flows`._

## Manuals

### Store administrator

_Not yet written — `docs/source/platform_billing.md`, section `## Manual: store_admin`._

### Platform administrator

_Not yet written — `docs/source/platform_billing.md`, section `## Manual: platform_admin`._

