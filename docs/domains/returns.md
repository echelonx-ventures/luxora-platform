# Returns and refunds

> Generated from `_registry/business-domains.json`, the code and `docs/source/returns.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

Sending something back: return requests, their inspection and refund, and payment disputes.

**Foundation domain:** Commerce · **Used by:** Shopper, Store staff, Store administrator

## Architecture

| Module | What it is |
|---|---|
| `lib/returns.js` | returns: what a shopper sends back from an order, and what they get for it. |
| `lib/routes/returns.js` | returns domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the returns domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

## Data model

### `returns`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT NOT NULL UNIQUE |
| `order_id` | INTEGER |
| `product_id` | TEXT |
| `qty` | INTEGER DEFAULT 1 |
| `reason` | TEXT |
| `status` | TEXT DEFAULT 'requested' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `note` | TEXT DEFAULT '{}' |
| `deleted_at` | TEXT |
| `uid` | TEXT |

### `disputes`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `payment_id` | INTEGER |
| `order_id` | INTEGER |
| `ref` | TEXT NOT NULL UNIQUE |
| `reason` | TEXT |
| `amount` | REAL |
| `currency` | TEXT |
| `state` | TEXT NOT NULL DEFAULT 'opened' |
| `resolution` | TEXT |
| `closed_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `POST /api/returns` | `apiReturnCreate` | the shopper asks to return one item of an order, or everything left on it |
| `PUT /api/admin/returns/:id/disposition` | `apiReturnDisposition` | records what was decided about a returned item (refund, replace, restock, credit, reject) and moves the return where it says |
| `GET /api/admin/returns` | `apiAdminReturns` | every return in the store with its order number, and the decisions staff may record about an item (the store's logisticsDispositions list) |
| `PUT /api/admin/returns/:id` | `apiAdminReturnUpdate` | staff move a return on; refunded sends the money first, and the item back to the shelf |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Return (`return`)

```mermaid
stateDiagram-v2
  [*] --> requested
  refunded --> [*]
  rejected --> [*]
  note right of requested : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `requested` |  |  |
| `approved` |  |  |
| `received` |  |  |
| `refunded` |  | terminal, refunded |
| `rejected` |  | terminal, refused |

Actions: 

### Payment dispute (`dispute`)

```mermaid
stateDiagram-v2
  [*] --> opened
  won --> [*]
  lost --> [*]
  closed --> [*]
  note right of opened : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `opened` |  |  |
| `won` |  | terminal, success |
| `lost` |  | terminal, failure |
| `closed` |  | terminal |

The full list of states is the registry's `finDisputeStates`, edited in Data Studio.

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Shopper / Store staff / Store administrator]) --> UI[store console]
  UI --> API[4 API routes]
  API --> ENG[returns.js, returns.js]
  ENG --> DB[(returns, disputes)]
  ENG --> SM{{2 state machines}}
```

## User interface

**Store console:** ↩️ Returns

## User flows

**Asking for a return.** A shopper asks to return one item of an order, or everything left on it. The
return is checked against the order:
- the order has been handed over and is not void;
- the item was bought on it, and no more is asked back than is left (counting returns already open or
  refunded);
- it is inside the store's return period, counted from delivery (or, before delivery is recorded, from
  the order's delivery estimate). A return period of 0 means no limit.

Each item becomes a return with its own reference (`RET-…`), **Requested**.

**What a return is worth.** The item's share of what was paid for the order — after its discounts, with
its tax and any gift balance spent — but never the delivery fee.

**A return's states.** **Requested**, **Approved**, **Received**, then **Refunded** or **Rejected**. Staff
move it between them; refunded and rejected close it. The shopper is told each time it moves.

**Refunding.** Moving a return to refunded sends the money first, the way it was paid (lib/refunds.js),
or as store credit where the store's decision says so. If the refund cannot be sent, the return stays
where it was and staff are told why. Once sent, the item goes back on the shelf unless staff say not to,
and the shopper is told what was refunded. When everything on an order has come back, the order's
offers are taken back too.

**What is decided about the item** (through the API): refund, replace, put back on the shelf, store
credit, or reject. Each decision moves the return where it says and is kept on the return. The
decisions are a registry list a store can extend.

## Manuals

### Shopper

1. Open **Your orders** and find an order that has arrived.
2. Choose **Return** on an item, or on the whole order.
3. Say how many (when you bought more than one) and why.

You get a return reference straight away. You are told when the store approves, receives and refunds it.
The refund goes back the way you paid; gift balance goes back to your wallet. Delivery fees are not
refunded. After the store's return period ends, the order can no longer be returned.

### Store staff

Open **Returns** in the store console. What you can change depends on your staff role.

- Each return shows its reference, order, item, quantity, reason and state. Type in **Filter** to find
  one.
- **Edit** a return to move it on: **Approved** when you accept it, **Received** when it arrives,
  **Refunded** to send the money back, or **Rejected**.
- Moving it to **Refunded** sends the item's share of what was paid. If the payment provider refuses, the
  return stays where it was and you see why; try again once it is fixed.

### Store administrator

Everything staff can do, plus:
- **Return period**: **Settings → Commerce** → *Days a customer may return an item*. 0 means no limit.
- **Who handles returns**: give the returns section to the staff roles that should.
- **Through the API**, `PUT /api/admin/returns/:id` takes a different refund amount or `restock: false`,
  and `PUT /api/admin/returns/:id/disposition` records what was decided about the item (refund, replace,
  restock, credit, reject).

