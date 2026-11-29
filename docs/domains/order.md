# Orders

> Generated from `_registry/business-domains.json`, the code and `docs/source/order.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

What was bought and what happens to it: orders and their lines, their life from placement to delivery, and substitutions proposed when an item is out.

**Foundation domain:** Commerce · **Used by:** Shopper, Store staff, Store administrator

## Switches and settings

Each is switched on per store under ⚙️ Capabilities; its parameters are that store's settings.

### Substitutions (`substitutions`)

When an item is unavailable at picking: the shopper's own choice per line — refund, best match, ask me, or a named item — and the picker's proposal; a cheaper substitute refunds the difference. Policies are substitutionPolicies rows.

| Setting | Meaning | Default |
|---|---|---|
| `charge_more` | Charge the shopper when a substitute costs more | `false` |
| `refund_kind` | Wallet ledger kind used for a refunded difference | `"refund"` |

## Architecture

| Module | What it is |
|---|---|
| `lib/invoices.js` | tax invoices and credit notes for a store's orders. |
| `lib/order-records.js` | orders on the kernel (P24, owner Commerce). |
| `lib/orders.js` | an order after checkout: moving it on and cancelling it. |
| `lib/row-records.js` | rows kept on the kernel by one engine (P24). |
| `lib/substitutions.js` | Substitutions: what happens when an item is unavailable at picking. For each line, the shopper chooses a policy — a substitutionPolicies row declaring whether it allows a substitute at all, whether one is applied without asking, and whether the shopper names the item — and it rides on the bag line as its `substitute` term (lib/lineterms.js). At picking, staff either propose a substitute or mark the line unavailable. A proposal the policy accepts on its own is applied at once; otherwise the shopper accepts or rejects it. A cheaper substitute refunds the difference to the shopper's wallet; a dearer one is charged only where the store allows it; a rejected substitute or an unavailable line is refunded. Every decision is the `substitution` state machine. Capability: substitutions. |
| `lib/routes/order.js` | order domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the order domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

**Registry lists** (editable in Data Studio): `shopEvents`, `shopDocKinds`, `shopDocStatuses`, `substitutionPolicies`, `substitutionStatuses`

## Data model

### `orders`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL DEFAULT 1 |
| `owner` | TEXT NOT NULL |
| `num` | TEXT NOT NULL UNIQUE |
| `name` | TEXT |
| `address` | TEXT |
| `city` | TEXT |
| `state` | TEXT |
| `zip` | TEXT |
| `ship_option` | TEXT |
| `pay_method` | TEXT |
| `sub` | REAL |
| `ship_fee` | REAL |
| `gift_used` | REAL |
| `tax` | REAL |
| `total` | REAL |
| `eta_days` | INTEGER DEFAULT 5 |
| `status` | TEXT DEFAULT 'processing' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `store_id` | INTEGER |
| `slot_id` | INTEGER |
| `promise_minutes` | INTEGER |
| `delivery_kind` | TEXT DEFAULT 'standard' |
| `cancel_reason` | TEXT |
| `seller_id` | INTEGER |
| `escrow_ref` | TEXT |
| `invoice_ref` | TEXT |
| `gift_wrap` | INTEGER DEFAULT 0 |
| `gift_message` | TEXT |
| `contexts` | TEXT DEFAULT '{}' |
| `currency` | TEXT DEFAULT '' |
| `fx` | REAL DEFAULT 1 |
| `trace_id` | TEXT |
| `charges` | TEXT NOT NULL DEFAULT '[]' |
| `delivered_at` | TEXT |
| `gift_returned` | REAL DEFAULT 0 |
| `email` | TEXT DEFAULT '' |
| `country` | TEXT DEFAULT '' |
| `buyer_tax_id` | TEXT DEFAULT '' |
| `lang` | TEXT DEFAULT '' |
| `deleted_at` | TEXT |
| `uid` | TEXT |

### `order_items`

| Column | Type |
|---|---|
| `order_id` | INTEGER NOT NULL |
| `product_id` | TEXT NOT NULL |
| `qty` | INTEGER NOT NULL |
| `price` | REAL NOT NULL |
| `sku_id` | INTEGER |
| `terms` | TEXT DEFAULT '{}' |
| `uid` | TEXT |

### `order_substitutions`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `order_id` | INTEGER NOT NULL |
| `product_id` | TEXT NOT NULL |
| `substitute_id` | TEXT |
| `qty` | INTEGER NOT NULL DEFAULT 1 |
| `original_unit` | REAL NOT NULL DEFAULT 0 |
| `substitute_unit` | REAL |
| `refund` | REAL NOT NULL DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'proposed' |
| `decided_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `invoice_documents`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `order_id` | INTEGER |
| `owner` | TEXT |
| `doc_kind` | TEXT NOT NULL |
| `invoice_number` | TEXT |
| `place_of_supply` | TEXT |
| `gstin` | TEXT |
| `pan` | TEXT |
| `taxable` | REAL |
| `tax` | REAL |
| `total` | REAL |
| `currency` | TEXT |
| `body` | TEXT |
| `rendered` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'generated' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `invoice_series`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER NOT NULL |
| `series` | TEXT NOT NULL |
| `next` | INTEGER NOT NULL DEFAULT 1 |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/substitutions` | `apiSubstitutionsMine` | the signed-in shopper's substitutions and what they may do with each |
| `POST /api/substitutions/:id` | `apiSubstitutionDecide` | the shopper accepts or rejects a proposed substitute |
| `GET /api/admin/substitutions/:orderId` | `apiAdminSubstitutions` | an order's lines at picking, with the shopper's choice for each, and the decisions so far |
| `POST /api/admin/substitutions/:orderId` | `apiAdminSubstitutionAct` | at picking: propose a substitute for a line, or mark it unavailable to refund it |
| `POST /api/orders/:id/cancel` | `apiOrderCancel` | the shopper cancels their own order before it is handed over; what was paid is refunded |
| `GET /api/orders/:id/invoice` | `apiOrderInvoice` | the shopper's own invoice and credit notes for an order |
| `GET /api/admin/orders/:id/invoice` | `apiAdminOrderInvoice` | an order's invoice and credit notes, for staff |
| `GET /api/orders` | `apiOrders` | the shopper's orders, each with its items, payment, tracking, refunds and what they may do with it |
| `GET /api/admin/orders` | `apiAdminOrders` | the store's latest 200 orders with their items and payment, for staff |
| `PUT /api/admin/orders/:id/status` | `apiAdminOrderStatus` | staff move an order to another state; a void state cancels it and refunds what was paid |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Order (`order`)

```mermaid
stateDiagram-v2
  state "Processing" as processing
  state "Awaiting payment" as pending_payment
  state "Shipped" as shipped
  state "Delivered" as delivered
  state "Cancelled" as cancelled
  state "Refunded" as refunded
  [*] --> processing
  cancelled --> [*]
  refunded --> [*]
  note right of processing : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `processing` | Processing | open, accepted, cancellable, shippable, fulfilment |
| `pending_payment` | Awaiting payment | awaiting_payment, cancellable, not_shippable |
| `shipped` | Shipped | open, fulfilment, in_transit, cancellable, dispatched |
| `delivered` | Delivered | fulfilled, success, fulfilment, dispatched |
| `cancelled` | Cancelled | aborted, void, terminal, failure, not_shippable |
| `refunded` | Refunded | void, terminal |

Actions: 

### Substitution (`substitution`)

```mermaid
stateDiagram-v2
  [*] --> proposed
  proposed --> applied
  proposed --> rejected
  proposed --> refunded
  rejected --> refunded
  applied --> [*]
  refunded --> [*]
```

| State | Shown as | Means |
|---|---|---|
| `proposed` |  | awaiting_shopper |
| `applied` |  | terminal, success |
| `rejected` |  | decision |
| `refunded` |  | terminal |

The full list of states is the registry's `substitutionStatuses`, edited in Data Studio.

Actions: `apply` → applied · `reject` → rejected · `refund` → refunded

## Data flow

```mermaid
flowchart LR
  U([Shopper / Store staff / Store administrator]) --> UI[invoice.html, orders.html, store console, platform console]
  UI --> API[10 API routes]
  API --> ENG[invoices.js, order-records.js, orders.js, row-records.js, substitutions.js, order.js]
  ENG --> DB[(orders, order_items, order_substitutions, invoice_documents, invoice_series)]
  ENG --> SM{{2 state machines}}
```

## User interface

**Pages:** `invoice.html`, `orders.html`

**Store console:** 🧾 Orders · 🔄 Substitutions

**Platform console:** 🛒 Cart · 💳 Checkout · 🧾 Orders · Fulfilment · ↩️ Returns · Exchanges · ⭐ Reviews · UGC

## User flows

**An order's states.** An order starts **Processing**, or **Awaiting payment** while a payment is still
to come. Staff move it to **Shipped** when it is handed over, then **Delivered**. It can end
**Cancelled** or **Refunded**. What each state means — open, handed over, delivered, void — is said by
the order machine's tags, so a store can rename a state without changing what follows.

**One door for every change.** The shopper's own cancel, the store's order screens, the record editor
and a failed payment all change an order through the same path, so the same things always follow:
- **Handed over** (shipped): the shopper is told.
- **Delivered**: the delivery time is recorded; the order can now be returned.
- **Void** (cancelled or refunded): its stock goes back, its offers are reversed, any gift balance it
  spent goes back to the shopper's wallet, and what was paid is refunded. The shopper is told what was
  refunded and what is still owed.

A void order never comes back. An order still awaiting payment is not moved on until it is paid. Two
people changing the same order at once: the second is asked to reload.

**Refunds go back the way the money came**: through the payment provider for a live payment, recorded for
cash or a simulated payment, and to the wallet for what was paid from a balance. A refund the provider
refuses is kept as owed, so staff can send it again; the store is told.

**Who may cancel.** The shopper may cancel an order until it is handed over. After that, they return it
once it arrives.

**Late orders.** An order past its delivery estimate that is not delivered or void shows as later than
expected. It never shows as delivered before it is.

**Substitutions** (where switched on). For each line the shopper chooses what happens if it is
unavailable: a refund, the best match, ask them first, or an item they name. At picking, staff propose a
substitute or mark the line unavailable. A proposal the shopper's choice already accepts is applied at
once; otherwise the shopper accepts or rejects it. A cheaper substitute refunds the difference to the
wallet; a dearer one is charged only where the store allows it; a rejected substitute or an unavailable
line is refunded.

**Invoices.** One invoice per order, issued once it is paid or handed over, and never changed. Numbers run
in one unbroken series per store and fiscal year. A refund gets its own credit note against the invoice.
What the invoice is titled and what the tax number is called follow the store's tax mode.

## Manuals

### Shopper

Open **Your orders**.

- Each order shows its state, what is in it, how it was paid, its tracking numbers and any refunds. An
  order running late says so.
- **Cancel** an order until it is shipped. What you paid comes back the way you paid; gift balance goes
  back to your wallet.
- **Return** items once the order has arrived, within the store's return window.
- **Invoice** opens the order's invoice and any credit notes.
- **Buy again** puts the same items back in your bag.
- **Substitutions**: when the store proposes a substitute, accept or reject it under **Substitutions**.

### Store staff

Open **Orders** in the store console. What you can see and change depends on your staff role.

- The list shows the latest 200 orders. Type in **Filter** to find one.
- **Ship** on an order ready to go buys a shipping label: enter the parcel's weight and, if you know
  them, its dimensions. An order already in transit shows **Label** to see or add labels; buy another
  only for a second parcel.
- **Edit** changes an order's state. Moving it to cancelled or refunded gives back its stock and
  refunds it, and cannot be undone.
- **Substitutions**: enter the order id and choose **Open order**. For each line, **Propose** a
  substitute (where the shopper allowed one) or mark it **Unavailable** to refund it.

### Store administrator

Everything staff can do, plus:
- **Staff roles** decide who can see and change orders. Give the orders section only to the people who
  pack, ship and answer customers.
- **Refunds owed**: when a payment provider refuses a refund, you are told, and it is listed under
  **Refunds owed to customers** on the **Payments** screen. Once the reason is dealt with, choose
  **Refund** on that payment.
- **Substitutions** are switched on under **Capabilities**. Its settings decide whether a dearer
  substitute is charged to the shopper.
- **Invoices** are numbered and issued on their own. Your tax mode and fiscal year come from your country
  under **Settings**.

