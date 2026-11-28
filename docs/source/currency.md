# Currencies and exchange — the parts only a person can write

## Flows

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

## Manual: store_admin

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

## Manual: platform_admin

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
