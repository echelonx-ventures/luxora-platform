# Currencies and exchange

> Generated from `_registry/business-domains.json`, the code and `docs/source/currency.md` — edit those, then run `node scripts/domain-docs.js`.

## Overview

Every unit of value and how they convert: currencies, points and credits, and exchange rates.

**Foundation domain:** Value · **Used by:** Store administrator, Platform administrator

## Architecture

| Module | What it is |
|---|---|
| `lib/local-currency.js` | the currency a visit is sold in (Value). Every fact is derived, none is a store's saved setting: - currencies are Value's master registry (active ones count); - the currency in use at a place is Value's setting at the place, answered by the resolver up the place tree (lib/places.js facts); - the places a store serves are the serves relationship, each with its time window (lib/stores.js); - what the store sells in — its own currency, whether it sells in each place's currency, and the extra currencies a shopper may choose — are settings on the kernel (lib/seed/local-currency.json), assigned with time windows and resolved from the store's node: the store's own value, else one set for a place it serves, else the whole namespace's, which is the platform's default set from the Master Platform. What a visit is shown and charged in, in order: 1. the shopper's choice, where the store lets shoppers choose (storefront.currency_switch) and sells in it; 2. the currency of the place the shopper is in, when the store serves it (or a place above it) and sells in each place's own currency; 3. the store's own currency, else its jurisdiction's. |
| `lib/value-units.js` | units of value on the kernel (P10, owner Value). |
| `lib/routes/currency.js` | currency domain routes (moved from lib/api.js; _registry/business-domains.json). Each handler answers one route of the currency domain. What it needs from the shared HTTP kit (lib/api.js) is passed in as `kit`. |

## Data model

### `currencies`

| Column | Type |
|---|---|
| `code` | TEXT PRIMARY KEY |
| `name` | TEXT NOT NULL |
| `symbol` | TEXT NOT NULL |
| `decimals` | INTEGER NOT NULL DEFAULT 2 |
| `usd` | REAL NOT NULL DEFAULT 1 |
| `position` | INTEGER DEFAULT 0 |
| `active` | INTEGER DEFAULT 1 |
| `class` | TEXT |
| `settleable` | INTEGER DEFAULT 1 |
| `uid` | TEXT |

### `fx_rates`

| Column | Type |
|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `currency` | TEXT NOT NULL |
| `usd` | REAL NOT NULL |
| `source` | TEXT DEFAULT 'manual' |
| `note` | TEXT DEFAULT '' |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) |
| `uid` | TEXT |

## API reference

Every call is JSON over HTTPS; store calls carry the store (`?store=`) and the session; mutating calls accept an `Idempotency-Key` header where noted.

| Method and path | Handler | What it does |
|---|---|---|
| `GET /api/currency/store` | `apiStoreSelling` | what the store sells in: each value, where it comes from (the store, a place it serves, the platform), and what is set at the store with its window |
| `PUT /api/currency/store` | `apiStoreSellingSet` | the store sets, schedules (from, to) or clears (null) its own values; a cleared one inherits again |
| `GET /api/platform/currency` | `apiPlatformSelling` | the platform's defaults every store inherits unless it sets its own (Master Platform) |
| `PUT /api/platform/currency` | `apiPlatformSellingSet` | the platform owner sets or schedules (from, to) the defaults every store inherits |
| `GET /api/currency` | `apiCurrency` | the currency this visit is sold in, why, and the currencies the shopper may choose from |
| `POST /api/currency` | `apiCurrencyChoose` | the shopper chooses a currency the store sells in; an empty choice returns to the place's or the store's |
| `GET /api/fx` | `apiFxConvert` | — |
| `GET /api/platform/fx` | `apiPlatformFx` | — |
| `POST /api/platform/fx/rates` | `apiPlatformFxRates` | — |
| `PUT /api/platform/fx/provider` | `apiPlatformFxProvider` | — |
| `POST /api/platform/fx/sync` | `apiPlatformFxSync` | — |
| `GET /api/platform/fx/anchor` | `apiPlatformAnchor` | ---------- FX Anchor Unit (Value's base for all rate math) ---------- |
| `PUT /api/platform/fx/anchor` | `apiPlatformAnchorSet` | — |

## Data flow

```mermaid
flowchart LR
  U([Store administrator / Platform administrator]) --> UI[platform console]
  UI --> API[13 API routes]
  API --> ENG[local-currency.js, value-units.js, currency.js]
  ENG --> DB[(currencies, fx_rates)]

```

## User interface

**Platform console:** 💰 Currencies · 📈 Exchange Rates · 🪙 Currency Universe

## User flows

**What a price is kept in.** A store keeps every price in its base currency: the currency of its
jurisdiction, or the one its settings choose. Nothing is stored twice. A price in another currency is
the base price at the platform's exchange rate at that moment.

**Which currency a shopper is sold in.** The platform picks the first of these that applies:
1. **The shopper's choice**, when the store lets shoppers choose (the Multi-Currency Shopper module) and
   sells in that currency.
2. **The currency where the shopper is**, when the store serves that place and sells in each place's own
   currency (the default). The shopper says where they are in the **Deliver to** box: a country, or a
   region inside one. A region has its country's currency unless the region has its own.
3. **The store's own currency.** A shopper in a place the store does not serve sees this one.

The storefront says which currency applies and why: chosen, where you are, or the store's.

**What a store sells in.** Its own currency, the currency of each place it serves, and any extra
currencies it lists. None of this is saved with the store. Each is a value with a start and an optional
end, and the answer is the first one found:
- the value set for the store itself;
- else a value set for a place the store serves;
- else the platform's default, set by the platform owner for every store.

A store can schedule a value to start or end at a given time. Clearing its own value hands it back to the
platform's default. Extra currencies need the platform's leave, as choosing a currency other than the
jurisdiction's does.

**From the page to the payment.** Every price the shopper sees comes from the same place: product pages,
the cart, delivery fees, the checkout quote and the charge. So the charge is what the quote said. The
order keeps the currency it was sold in and the exchange rate used, and the payment is taken in that
currency. A refund is in the order's currency.

**Exchange rates.** Each currency has a value against the platform's anchor currency. A rate between two
currencies is the ratio of their values. Rates are set by hand or pulled from a feed, and every change
is kept in the history.

## Manuals

### Store administrator

**Selling in more than one currency.** Open **Settings**.

- **Places Served** lists the places your store serves, each with its currency. Pick a country and choose
  **Serve this place** to add one. **Stop serving** removes one. Your jurisdiction is always served; to
  drop it, move your jurisdiction first, under **Country**.
- **Sell in each place's own currency**: **Yes** shows and charges a shopper in a place you serve in
  that place's currency. **No** uses your store's currency everywhere. Leave it on **the platform's** to
  follow the platform's default, which can change.
- **Extra currencies shoppers may choose**: currencies a shopper may pick from the switch at the top of
  the storefront, as well as your own and your places'. Pick none to use the platform's list. This needs
  the Multi-Currency Shopper module, and the platform must allow currency overrides.
- **Currency**: your store's own currency. Leave it blank to use your jurisdiction's.
- **Reset** returns all three to the platform's defaults.

To start or stop a value at a set time, send it with `from` and `to` to `PUT /api/currency/store`.
`GET /api/currency/store` shows each value, where it comes from (your store, a place you serve, or the
platform), and everything set for your store with its dates.

Prices stay in your base currency. You never enter a price per currency.

**Check your payment methods.** A payment provider may not take every currency. Before you serve a new
place, make sure a payment method you offer there takes its currency.

### Platform administrator

Open **Platform console → Currency**.

- **What stores sell in — the platform's defaults** sets, for every store that has not set its own,
  whether it sells in each served place's own currency and which extra currencies shoppers may choose.
  **From** and **Until** schedule a change; leave them blank to change it now, for good.
- **Currencies** lists every currency: its code, symbol, decimals and value against the anchor.
- **Set rates** takes new values for one or more currencies at once. Each change is kept in the history
  with its note.
- **Feed** picks where rates come from. A feed source needs its web address. **Sync now** pulls the
  feed's rates and shows how many were applied and skipped, and when.
- **History** shows the last 60 rate changes, newest first.

**Currency overrides.** Under **Provisioning**, **Currency overrides allowed** decides whether a store may
choose a currency other than its jurisdiction's, or list extra currencies for shoppers to choose. Selling
in the currency of each place a store serves needs no override.

