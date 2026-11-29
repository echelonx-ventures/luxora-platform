# Cart and checkout

> Generated from `_registry/business-domains.json`, the code and `docs/source/cart.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

From the bag to a placed order: bag lines and their terms, service fees and tips, buy now, try and buy, the payment step and the order it writes.

**Foundation domain:** Commerce · **Used by:** Guest, Shopper

## Switches and settings

Each is switched on per store under ⚙️ Capabilities; its parameters are that store's settings.

### Buy now (`buy_now`)

Skip the cart: a product's Buy Now goes straight to checkout.

### Fiscal context picker (`fiscal_selection`)

Customer-facing selection of a tax/invoice context at checkout. Platform policy may refuse this independently.

### Service fees (`service_fees`)

Fees a store adds to an order when their conditions hold — a small-order fee, a late-night fee, a service or packing fee — waived for members or with free shipping where the rule says, taxed or not.

### Tips (`tips`)

A tip the shopper adds for whoever serves them, among the amounts offered or their own up to a limit.

| Setting | Meaning | Default |
|---|---|---|
| `choices` | Tip amounts offered (comma separated) | `"2,5,10"` |
| `max` | Largest tip | `50` |
| `label` | What the tip line is called | `"Tip"` |

### Try and buy (`try_and_buy`)

An item taken on trial costs a deposit share at checkout; within the window the shopper keeps it (the rest is charged to their wallet) or returns it (the deposit comes back). What is not returned when the window closes is kept.

| Setting | Meaning | Default |
|---|---|---|
| `deposit_percent` | Share of the price paid at checkout (%) | `0` |
| `window_days` | Days to decide | `7` |
| `max_qty` | Most of one item on trial | `3` |
| `allow_attr` | The item fact that allows a trial (empty: every item) | `""` |
| `ledger_kind` | Wallet ledger kind for the rest of the price | `"redeem"` |
| `refund_kind` | Wallet ledger kind for a returned deposit | `"refund"` |

## Architecture

| Module | What it is |
|---|---|
| `lib/fees.js` | service fees: what a store adds to an order when its rules say. |
| `lib/lineterms.js` | line terms: what makes one bag line differ from the product's list price, and what must happen when it is ordered. |
| `lib/tips.js` | tips: what a shopper adds for whoever serves them. |
| `lib/trials.js` | try and buy: take it home, pay for what you keep. |
| `lib/routes/cart.js` | cart domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the cart domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

**Registry lists** (editable in Data Studio): `trialStatuses`

## Data model

### `cart_items`

| Column | Type |
|---|---|
| `owner` | TEXT NOT NULL |
| `product_id` | TEXT NOT NULL |
| `qty` | INTEGER NOT NULL DEFAULT 1 |
| `sku_id` | INTEGER |
| `line` | TEXT NOT NULL DEFAULT '' |
| `terms` | TEXT NOT NULL DEFAULT '{}' |
| `added_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `slot_id` | INTEGER |
| `store_id` | INTEGER |
| `gift_wrap` | INTEGER DEFAULT 0 |
| `uid` | TEXT |

### `order_charge_rules`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `code` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `amount` | REAL NOT NULL DEFAULT 0 |
| `percent` | REAL NOT NULL DEFAULT 0 |
| `below_amount` | REAL |
| `from_hour` | INTEGER |
| `to_hour` | INTEGER |
| `waive_for_members` | INTEGER NOT NULL DEFAULT 0 |
| `waive_with_free_shipping` | INTEGER NOT NULL DEFAULT 0 |
| `taxable` | INTEGER NOT NULL DEFAULT 0 |
| `active` | INTEGER NOT NULL DEFAULT 1 |
| `position` | INTEGER NOT NULL DEFAULT 0 |

### `bag_tips`

| Column | Type |
|---|---|
| `tenant_id` | INTEGER NOT NULL |
| `owner` | TEXT NOT NULL |
| `amount` | REAL NOT NULL |

### `trials`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tenant_id` | INTEGER NOT NULL |
| `order_id` | INTEGER NOT NULL |
| `product_id` | TEXT NOT NULL |
| `owner` | TEXT NOT NULL |
| `qty` | INTEGER NOT NULL DEFAULT 1 |
| `unit` | REAL NOT NULL |
| `deposit` | REAL NOT NULL DEFAULT 0 |
| `charged` | REAL NOT NULL DEFAULT 0 |
| `refunded` | REAL NOT NULL DEFAULT 0 |
| `notified_short` | INTEGER NOT NULL DEFAULT 0 |
| `ends_at` | TEXT NOT NULL |
| `status` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `decided_at` | TEXT |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `POST /api/cart/tip` | `apiCartTip` | sets the tip on the bag (0 removes it) |
| `GET /api/trials` | `apiTrialsMine` | the signed-in shopper's items on trial and what they may do with each |
| `POST /api/trials/:id` | `apiTrialDecide` | the shopper keeps or returns an item on trial |
| `GET /api/admin/trials` | `apiAdminTrials` | every item on trial in the store, for staff |
| `GET /api/admin/charges` | `apiAdminCharges` | the store's service fee rules |
| `POST /api/admin/charges` | `apiAdminChargeSave` | adds or changes a service fee rule |
| `DELETE /api/admin/charges/:code` | `apiAdminChargeDelete` | removes a service fee rule |
| `GET /api/admin/tips` | `apiAdminTips` | what the store offers shoppers as tips |
| `GET /api/cart` | `apiCartGet` | the bag: its lines with their terms and prices, saved items, promotions, extras and total |
| `POST /api/cart` | `apiCartAdd` | adds a product (a variant, a line's terms) to the bag, each checked by the feature that owns it |
| `PUT /api/cart` | `apiCartPut` | sets a bag line's quantity, within the store's most per line |
| `DELETE /api/cart/:id` | `apiCartDel` | removes a line from the bag (one line of a product with ?line=, else every line of it) |
| `POST /api/checkout` | `apiCheckout` | places the order: one checkout per bag at a time, across servers |
| `POST /api/checkout/quote` | `apiCheckoutQuote` | the checkout page's summary, priced by the same code checkout charges with |

## Process flows

Each record's life is a declared state machine (`lib/seed/states.json`): the moves it may make, and the actions that make them.

### An item tried before buying (`trial`)

```mermaid
stateDiagram-v2
  [*] --> on_trial
  on_trial --> kept
  on_trial --> returned
  on_trial --> lapsed
  kept --> [*]
  lapsed --> [*]
  returned --> [*]
```

| State | Shown as | Means |
|---|---|---|
| `on_trial` |  | open |
| `kept` |  | terminal, kept, success, by_shopper |
| `lapsed` |  | terminal, kept |
| `returned` |  | terminal, returned, by_shopper |

The full list of states is the registry's `trialStatuses`, edited in Data Studio.

Actions: `keep` → kept · `return` → returned · `lapse` → lapsed

## Data flow

```mermaid
flowchart LR
  U([Guest / Shopper]) --> UI[cart.html, checkout.html, store console]
  UI --> API[14 API routes]
  API --> ENG[fees.js, lineterms.js, tips.js, trials.js, cart.js]
  ENG --> DB[(cart_items, order_charge_rules, bag_tips, trials)]
  ENG --> SM{{1 state machines}}
```

## User interface

**Pages:** `cart.html`, `checkout.html`

**Store console:** 🧾 Service Fees · 💝 Tips · 👟 Try and Buy

## User flows

**Adding to the bag.** Only a published product that is not in the bin can be added. The bag checks
each line before it takes it:
- a variant must be one of the product's active variants;
- a line's terms (a booking time, a trial, an amount or a seat to choose) are checked by the feature
  that owns them; the same product with the same terms is one line, with different terms another;
- a bookable product needs its time chosen first;
- a product that needs a case (a prescription item) needs a valid case of that kind;
- the quantity is capped by the store's most per line, by what the line's terms allow and by stock.

A product that is sold out is refused.

**Who owns a bag.** A guest's bag belongs to their visit; a signed-in shopper's to their account. When a
guest signs in, the visit's bag, saved items and recently viewed are moved into the account's.

**What the bag adds up.** The subtotal of the lines at their prices (a volume price when the quantity
earns one), less the store's promotions and a coupon where the store takes coupons. Then the extras:
- **Delivery**: free above the store's threshold or when an offer makes it free, else the carrier's
  fee or live rate;
- **Service fees** (where switched on): each of the store's fee rules whose conditions hold — the order
  is under an amount, the store's local hour is in a window, or always — unless it is waived for
  members or when delivery is free. A rule says whether its fee is taxed;
- **A tip** (where switched on), chosen by the shopper;
- **Tax**, by the store's tax rules;
- **Gift balance**, taken off automatically when the shopper has one.

**The quote and the charge are the same sum.** The checkout page's summary is priced by the same code
that charges the order, so a live carrier rate, a free-delivery membership or a per-line tax shows
before paying.

**Placing the order.** One checkout per bag runs at a time, across every server. Checkout refuses:
- an empty bag, or a line whose terms no longer hold (an offer ended, a hold lapsed);
- a guest, where the store needs shoppers to sign in;
- a missing name, or a missing address when not collecting from a pickup point;
- a tax number that is not valid for the store's country;
- a payment method not available for this shopper, this amount or this place;
- an order over the store's monthly order limit on its plan.

The gift balance it spends is held first. The order is written, screened for risk where the store
screens (a blocked order is removed and the shopper told), its stock is taken, and the payment is
taken in the currency the shopper was shown. A declined payment undoes the order. The confirmation goes
to the account's email, or to the email a guest gives.

**Try and buy.** Where the store allows it, a signed-in shopper may take an item on trial. The line costs
only the deposit share at checkout. Within the window the shopper keeps the item (the rest of the price
is charged to their wallet) or returns it (the deposit comes back). When the window closes, what was not
returned is kept. A keep the wallet cannot pay stays open, and the shopper is told once.

## Manuals

### Guest

You can shop without an account.

- **Add to bag** on a product page puts it in your bag. Pick the variant, time or other choice the
  product asks for first. **Buy now** (where offered) takes you straight to checkout.
- **Your bag** shows each line, its price and when it should arrive. Change the quantity, or
  **Remove** a line. A line that can no longer be bought as it is shows why.
- **Coupon**: enter a code and choose **Apply**, where the store takes coupons.
- **Checkout**:
  1. Enter your name, address and an email for your order confirmation. Where the store has pickup
     points, you can collect from one instead; then no address is needed.
  2. Choose how to pay.
  3. Check the items, choose a delivery option and a delivery time where offered, then **Place your
     order**.
- Some stores ask you to sign in before checkout. Signing in keeps your bag.

### Shopper

Everything a guest can do, plus:
- **Your bag follows your account** on every device. A bag you filled before signing in joins it.
- **Save for later** moves a line out of your bag to a list below it; move it back when you want it.
- **Tips**: where the store takes them, pick an amount in the bag.
- **Gift balance**: it is taken off your order automatically.
- **Try before you buy**: where the store offers it, take an item on trial and pay only the deposit.
  Under **On trial** on **Your orders**, choose **Keep** (the rest is charged to your wallet) or
  **Return** (your deposit comes back) before the window closes. What you do not return is kept.
- **Business purchases**: enter your tax number at checkout to have it on the invoice.

