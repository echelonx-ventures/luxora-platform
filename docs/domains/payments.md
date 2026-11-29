# Payment gateways

> Generated from `_registry/business-domains.json`, the code and `docs/source/payments.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

Taking money: the gateways a store accepts and their methods, payment attempts and captures, gateway callbacks, payment links, QR and instant-bank collection, mandates, escrow and split payments.

**Foundation domain:** Integration · **Used by:** Shopper, Store administrator, Platform administrator, Developer

## Switches and settings

Each is switched on per store under ⚙️ Capabilities; its parameters are that store's settings.

### UPI collect (`upi_collect`)

Raise a collect request against a payer VPA; settlement credits the single wallet ledger.

| Setting | Meaning | Default |
|---|---|---|
| `new_handle_status` | Status of a freshly added VPA | `"pending_verification"` |
| `collect_expiry_hours` | A collect request expires after this many hours | `1` |
| `min_amount` | Lowest collectable amount (0 disables the floor) | `0.01` |

### QR scan-pay (`qr_pay`)

Issue QR records from the registry's kinds; a scan is counted and (optionally) a payment completed.

| Setting | Meaning | Default |
|---|---|---|
| `default_kind` | QR kind when none is supplied | `"upi"` |

### Payment links (`payment_links`)

Issue a tokenised link that credits the owner's wallet when paid. Single-use by default.

| Setting | Meaning | Default |
|---|---|---|
| `expiry_days` | A link is payable for this many days | `7` |
| `single_use` | A paid link cannot be paid again | `true` |

### Mandates / auto-debit (`mandates`)

Register an auto-debit mandate and charge it up to its cap. Subscriptions ride on this.

| Setting | Meaning | Default |
|---|---|---|
| `default_frequency` | Frequency when none is supplied | `"monthly"` |
| `recharge_window_days` | Days added to the next-charge-at on each charge | `30` |

### Escrow hold & release (`escrow`)

Hold funds at order time and release to the seller only on confirmation. Trade assurance composes this capability.

| Setting | Meaning | Default |
|---|---|---|
| `dispute_freezes` | A dispute prevents release until resolved | `true` |
| `release_kind` | Wallet ledger kind used for a seller release | `"deposit"` |

### Split payments (`split_payments`)

Divide a payment across parties at order time. The parts must sum to the total, or the ledger would drift.

| Setting | Meaning | Default |
|---|---|---|
| `tolerance` | Rounding tolerance when comparing the split sum with the total | `0.01` |
| `settle_immediately` | Pay the parties as soon as the split is made (off: once its payment is captured, or by hand) | `true` |

### Payment offers (`payment_instrument_offers`)

Money off for paying a certain way.

### Instalments without cost (`instalments_without_cost`)

The total spread over months at no interest. The plan is kept on the order and sent to the gateway.

## Architecture

| Module | What it is |
|---|---|
| `lib/refunds.js` | refunds: giving back money an order took, in whole or in part. |
| `lib/features/instalments_without_cost.js` | instalments without cost: the shopper spreads the total over months at no interest; the store bears it. The plan chosen is kept on the order and sent to the gateway, which collects the instalments. |
| `lib/features/payment_instrument_offers.js` | payment offers: money off for paying a certain way |
| `lib/routes/payments.js` | payments domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the payments domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

**Registry lists** (editable in Data Studio): `finUpiStatuses`, `finCollectStatuses`, `finQrKinds`, `finQrStatuses`, `finLinkStatuses`, `finMandateFrequencies`, `finMandateStatuses`, `finEscrowStatuses`, `finSplitStatuses`

## Data model

### `tenant_gateways`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER NOT NULL |
| `provider_id` | TEXT NOT NULL |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `is_primary` | INTEGER NOT NULL DEFAULT 0 |
| `mode` | TEXT NOT NULL DEFAULT 'sandbox' |
| `config` | TEXT DEFAULT '{}' |
| `position` | INTEGER DEFAULT 0 |
| `uid` | TEXT |

### `payments`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `kind` | TEXT NOT NULL DEFAULT 'order' |
| `order_id` | INTEGER |
| `invoice_id` | INTEGER |
| `gateway` | TEXT NOT NULL |
| `method` | TEXT |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `fee` | REAL DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'initiated' |
| `txn_ref` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `provider_payment_id` | TEXT |
| `live` | INTEGER DEFAULT 0 |
| `refunded` | REAL DEFAULT 0 |
| `uid` | TEXT |

### `payment_attempts`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `payment_id` | INTEGER NOT NULL |
| `gateway` | TEXT |
| `attempt` | INTEGER DEFAULT 1 |
| `status` | TEXT NOT NULL DEFAULT 'pending' |
| `txn_ref` | TEXT |
| `error` | TEXT |
| `at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `upi_handles`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `owner` | TEXT NOT NULL |
| `vpa` | TEXT NOT NULL |
| `name` | TEXT |
| `verified` | INTEGER DEFAULT 0 |
| `is_default` | INTEGER DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'active' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `upi_collects`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `owner` | TEXT |
| `payer_vpa` | TEXT |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `note` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'initiated' |
| `txn_ref` | TEXT |
| `expires_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `qr_codes`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `kind` | TEXT NOT NULL DEFAULT 'upi' |
| `payload` | TEXT NOT NULL |
| `label` | TEXT |
| `amount` | REAL |
| `owner` | TEXT |
| `svg` | TEXT |
| `scans` | INTEGER DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'active' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `payment_links`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `token` | TEXT NOT NULL |
| `title` | TEXT |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `owner` | TEXT |
| `gateway` | TEXT |
| `purpose` | TEXT |
| `expires_at` | TEXT |
| `paid_at` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'issued' |
| `txn_ref` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `mandates`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `owner` | TEXT NOT NULL |
| `mandate_id` | TEXT |
| `gateway` | TEXT |
| `max_amount` | REAL |
| `frequency` | TEXT |
| `purpose` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'registered' |
| `next_charge_at` | TEXT |
| `charged_amount` | REAL DEFAULT 0 |
| `charges_done` | INTEGER DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `escrow_holds`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `order_id` | INTEGER |
| `buyer` | TEXT |
| `seller` | TEXT |
| `amount` | REAL NOT NULL |
| `currency` | TEXT |
| `held` | INTEGER DEFAULT 1 |
| `released_at` | TEXT |
| `dispute_opened` | INTEGER DEFAULT 0 |
| `status` | TEXT NOT NULL DEFAULT 'held' |
| `meta` | TEXT DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `split_payments`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `ref` | TEXT |
| `payment_id` | INTEGER |
| `order_id` | INTEGER |
| `splits` | TEXT NOT NULL DEFAULT '[]' |
| `status` | TEXT NOT NULL DEFAULT 'pending' |
| `settled_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

### `payment_refunds`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `payment_id` | INTEGER NOT NULL |
| `order_id` | INTEGER |
| `amount` | REAL NOT NULL |
| `currency` | TEXT DEFAULT '' |
| `reason` | TEXT DEFAULT '' |
| `actor` | TEXT DEFAULT '' |
| `done` | INTEGER NOT NULL DEFAULT 0 |
| `gateway_ref` | TEXT DEFAULT '' |
| `error` | TEXT DEFAULT '' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/fintech/upi` | `apiFinUpi` | the signed-in owner's UPI addresses and their default |
| `POST /api/fintech/upi` | `apiFinUpiAdd` | adds a UPI address for the signed-in owner |
| `POST /api/fintech/upi/collect` | `apiFinUpiCollect` | asks a payer's UPI address for an amount, credited to the signed-in owner when settled |
| `POST /api/fintech/upi/collect/:id` | `apiFinUpiSettle` | settles a UPI collect request as paid or failed, once |
| `POST /api/fintech/qr` | `apiFinQrCreate` | issues a QR record of a registry kind |
| `POST /api/fintech/qr/:id/scan` | `apiFinQrScan` | counts a scan of a QR record |
| `POST /api/fintech/links` | `apiFinLinkCreate` | issues a payment link payable until it expires |
| `POST /api/fintech/links/:token/pay` | `apiFinLinkPay` | pays a payment link by its token, crediting its owner |
| `POST /api/fintech/mandates` | `apiFinMandateRegister` | registers an auto-debit mandate with a cap for the signed-in owner |
| `POST /api/fintech/mandates/:id/charge` | `apiFinMandateCharge` | charges a mandate from its owner's wallet, within its cap |
| `POST /api/fintech/escrow` | `apiFinEscrowHold` | holds an amount in escrow for a seller |
| `POST /api/fintech/escrow/:id/release` | `apiFinEscrowRelease` | pays an escrow hold to its seller, unless it is in dispute |
| `POST /api/fintech/escrow/:id/dispute` | `apiFinEscrowDispute` | opens or closes a dispute on an escrow hold |
| `POST /api/fintech/splits` | `apiFinSplit` | divides a payment between parties; each is paid now, or once the payment is captured where the store settles later |
| `POST /api/fintech/splits/:id/settle` | `apiFinSplitSettle` | settles a pending split by hand: every party is paid, once |
| `GET /api/admin/notifiers` | `apiAdminNotifiers` | lists every email / SMS provider the platform declares, with its fields, whether this store has it enabled and live, and its stored values masked |
| `PUT /api/admin/notifiers` | `apiAdminNotifiersPut` | saves the store's email / SMS senders: enabled, mode and credentials, encrypted; a masked or empty value keeps what is stored |
| `POST /api/admin/notifiers/test/:channel` | `apiAdminNotifierTest` | sends one test message to the signed-in admin's own address through the store's transport |
| `GET /api/admin/gateways` | `apiAdminGateways` | lists the payment gateways the store can use in its country: the ones it holds, with credentials masked, then the rest it could enable |
| `PUT /api/admin/gateways` | `apiAdminGatewaysPut` | replaces the store's gateway list: enabled, primary, mode and credentials (encrypted); a masked or omitted value keeps the stored one |
| `POST /api/admin/gateways/:id/test` | `apiAdminGatewayTest` | checks a gateway's credentials are complete and, for a live gateway, asks the provider |
| `GET /api/admin/payments` | `apiAdminPayments` | the latest 200 payments with what can be done with each, and the refunds owed to customers |
| `POST /api/admin/payments/:id/refund` | `apiAdminPaymentRefund` | refunds all or part of a payment through its gateway, or records one made in the gateway's dashboard |
| `POST /api/admin/payments/:id/reconcile` | `apiAdminPaymentReconcile` | staff: ask the gateway now (live), or record money received offline (cash, a transfer) |
| `POST /api/admin/payments/:id/received` | `apiAdminPaymentReceived` | records a payment settled offline (cash, a transfer) as received, releasing its order |
| `POST /api/admin/gateway/preview/:id` | `apiGatewayPreview` | shows the call this store would make to a gateway from its integration spec — method, endpoint and body, with credentials as placeholders |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### Payment (`payment`)

```mermaid
stateDiagram-v2
  [*] --> initiated
  failed --> [*]
  refunded --> [*]
  note right of initiated : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `initiated` |  | awaiting, created |
| `pending` |  | awaiting, held |
| `approved` |  | authorized, awaiting_capture |
| `captured` |  | settled, refundable, booked, success |
| `succeeded` |  | settled, booked, success |
| `retrying` |  | retrying |
| `failed` |  | failure, terminal |
| `refunded` |  | reversed, terminal |
| `disputed_lost` |  | lost, booked |
| `disputed_won` |  | booked, settled |

Actions: 

### UPI handle (`upi_handle`)

```mermaid
stateDiagram-v2
  [*] --> pending_verification
  note right of pending_verification : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `pending_verification` |  | visible |
| `active` |  | usable, visible |

The full list of states is the registry's `finUpiStatuses`, edited in Data Studio.

Actions: 

### UPI collect request (`upi_collect`)

```mermaid
stateDiagram-v2
  [*] --> initiated
  success --> [*]
  failed --> [*]
  note right of initiated : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `initiated` |  |  |
| `success` |  | success, terminal |
| `failed` |  | failure, terminal |

The full list of states is the registry's `finCollectStatuses`, edited in Data Studio.

Actions: 

### QR code (`qr_code`)

```mermaid
stateDiagram-v2
  [*] --> active
  note right of active : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `active` |  | live |

The full list of states is the registry's `finQrStatuses`, edited in Data Studio.

Actions: 

### Payment link (`payment_link`)

```mermaid
stateDiagram-v2
  [*] --> issued
  paid --> [*]
  note right of issued : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `issued` |  | payable |
| `paid` |  | success, terminal |

The full list of states is the registry's `finLinkStatuses`, edited in Data Studio.

Actions: 

### Recurring mandate (`mandate`)

```mermaid
stateDiagram-v2
  [*] --> registered
  note right of registered : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `registered` |  | chargeable |
| `active` |  | chargeable |

The full list of states is the registry's `finMandateStatuses`, edited in Data Studio.

Actions: 

### Escrow hold (`escrow`)

```mermaid
stateDiagram-v2
  [*] --> held
  released --> [*]
  note right of held : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `held` |  | holding |
| `released` |  | released, terminal |
| `disputed` |  | in_dispute |

The full list of states is the registry's `finEscrowStatuses`, edited in Data Studio.

Actions: 

### Split payment (`split_payment`)

```mermaid
stateDiagram-v2
  [*] --> pending
  settled --> [*]
  note right of pending : free — no moves declared, any state may follow any other
```

| State | Shown as | Means |
|---|---|---|
| `pending` |  |  |
| `settled` |  | settled, terminal |

The full list of states is the registry's `finSplitStatuses`, edited in Data Studio.

Actions: 

## Data flow

```mermaid
flowchart LR
  U([Shopper / Store administrator / Platform administrator / Developer]) --> UI[store console, platform console]
  UI --> API[26 API routes]
  API --> ENG[refunds.js, instalments_without_cost.js, payment_instrument_offers.js, payments.js]
  ENG --> DB[(tenant_gateways, payments, payment_attempts, upi_handles, upi_collects, qr_codes, …)]
  ENG --> SM{{8 state machines}}
```

## User interface

**Store console:** 💳 Payment Gateways

**Platform console:** 🔁 Subscriptions · 💳 Payments · 🧮 Settlements · 🔒 Escrow

## User flows

**Which gateways a shopper sees.** A store enables gateways from the platform's provider registry. At
checkout a shopper is offered each enabled gateway that serves their country and that the store's
checkout rules allow, with only the payment methods those rules allow. A gateway left with no method is
not offered. The store's primary gateway is listed first.

**Taking the money.** Checkout charges the amount the shopper was shown, in the currency they were shown
it in:
- **A live gateway** (mode *live*, with credentials) is asked to take the payment. If it needs the
  shopper on its own page, the shopper is sent there; the order waits as **Awaiting payment** until
  the gateway confirms.
- **A sandbox gateway** is simulated: the payment is captured at once, or held as pending for a
  method settled offline (cash on delivery, a bank transfer). Simulated payments are refused in
  production.
- **A declined payment** undoes the order: its stock and its gift-balance hold go back.

**When the gateway confirms.** The gateway's webhook, a look-up staff ask for, or the regular sweep moves
a pending payment:
- **Captured**: the order is released to fulfilment and the store is told. A capture whose amount is
  not what was charged is refused and recorded in the audit trail.
- **Failed or abandoned**: the order is cancelled, and its stock, gift balance and offers go back.
- **Paid after the order was cancelled**: the money is refunded straight away.

Each move is claimed once, so a webhook and the sweep arriving together apply it only once. The sweep
looks up live payments still pending from the last 7 days, at the interval the platform sets.

**Money settled offline.** A cash or bank-transfer payment stays pending until staff record it as
received; that releases the order.

**Refunds.** A refund goes back through the gateway it came from, all of it or part. Two refunds can
never add up to more than was paid. If the gateway refuses, nothing is counted as refunded and the
refund is listed as owed, so staff can send it again. A refund made in the gateway's own dashboard can
be recorded instead (`manual: true`). When a payment is refunded in full, the order's offers are taken
back.

**Credentials.** Gateway keys are encrypted before they are stored and only ever shown masked. Saving
the gateway list without retyping a key keeps the stored one.

**The other rails** (each only where its capability is switched on; each reads its own settings under
⚙️ Capabilities):
- **UPI collect**: ask a payer's UPI address for an amount (not below the store's minimum). The
  request expires after the store's hours; settling it credits the payee's wallet, once.
- **QR scan-pay**: a QR record of a registry kind; each scan is counted.
- **Payment links**: a link payable until it expires (the store's days); once paid it credits the owner's
  wallet. A single-use link is paid only once.
- **Mandates**: an auto-debit with a cap; each charge comes from the owner's wallet, never past the
  cap or the balance. The next charge date moves on by the store's window.
- **Escrow**: money held for a seller and paid to them on release. A hold in dispute is not released
  until the dispute is closed (where the store's setting says so).
- **Split payments**: a payment divided between parties. The parts must add up to the total, within the
  store's tolerance, and every party is paid, or none is.

These rails are simulated: they move money only inside the store's wallets. In production they are
refused until a live provider is connected.

## Manuals

### Shopper

At checkout, under **Payment**:
1. Choose how to pay from the options the store offers where you are.
2. Where offered, choose to **pay in instalments, no interest**, or see the money off for paying a
   certain way.
3. **Place your order**. If your payment provider needs you on its own page, you are taken there; once
   you have paid, you come back to **Your orders**.

If the payment is declined, nothing is ordered and you can try another way. An order paid on the
provider's page shows as awaiting payment until the provider confirms it. If you leave without paying,
the order is cancelled once the provider reports it. Cash on delivery and bank transfer orders are confirmed by the store once the
money arrives. A refund goes back the way you paid.

### Store administrator

Open **💳 Payment Gateways** in the store console. You can change it if your role has the payments
section.

- **Payment gateways** lists the gateways available in your country, with their methods and fees.
  1. Choose **Configure** on a gateway and enter its credentials. They are staged, not saved yet.
  2. Tick **Enabled**, set the mode to **sandbox** while testing or **live** to take real money, and
     pick the **Primary** gateway.
  3. Choose **Save gateway config**. **Test** checks the credentials are complete, and for a live
     gateway asks the provider.
- **Payments ledger** shows the latest 200 payments: when, order, gateway, method, amount, refunds,
  status and reference.
  - **Check with gateway** on a live payment still pending asks the provider where it stands.
  - **Record received** on a cash or transfer payment once the money has arrived. That releases the
    order.
  - **Refund** on a captured payment: enter how much (up to what is left).
- **Refunds owed to customers** (shown above the ledger when there are any): refunds the gateway
  refused. Deal with the reason, then **Refund** the payment again.
- **Email & SMS senders** on the same screen: see the communication manual.

The other rails (UPI collect, QR, links, mandates, escrow, split payments) are switched on, and their
settings changed, under **⚙️ Capabilities**. Escrow holds are made on **💸 Fintech Ops**.

### Platform administrator

- **🔌 Provider Registry** in the platform console lists the payment providers every store can enable,
  each with the countries it serves, its methods and its fee. **Countries** changes where a provider is
  offered. **Register a new provider** adds one from its integration spec (endpoint, authentication,
  request and response mapping, webhook events) and the credential fields stores fill in; it appears in
  every store's gateway list at once. Removing it removes it from every store.
- **🛡️ Provisioning** → *Check pending gateway payments every (minutes, 0 = never)* sets how often live
  payments still pending are looked up, in case a webhook never arrived.
- **⚙️ Capabilities**: the platform's defaults for each rail's settings; a preset or a store can
  change them.

### Developer

- **Gateways**: `GET /api/admin/gateways` lists them with masked credentials. `PUT /api/admin/gateways`
  takes `{ gateways: [{ id, enabled, primary, mode, config }] }`. The list replaces the store's
  whole list: send every gateway, or the ones left out are deleted with their credentials. A masked or
  empty value keeps the stored one. An `id` the platform does not declare is refused (400).
- **Payments**: `GET /api/admin/payments` returns `{ payments, owed }`.
  - `POST /api/admin/payments/:id/refund` takes `{ amount?, reason?, manual? }`; leave out `amount`
    for all that is left.
  - `POST /api/admin/payments/:id/reconcile` asks the gateway (live payments only; 409 otherwise, 502
    when the gateway cannot be reached).
  - `POST /api/admin/payments/:id/received` records an offline payment (409 for a gateway payment).
- **Webhooks**: providers post to `POST /api/webhooks/inbound/:provider?store=…`, checked against the
  webhook secret in the gateway's credentials where the provider signs its events.
- **Rails** under `/api/fintech/…` answer 404 where the store has not switched the capability on.
  Errors come back as `{ error }` with status 400.

