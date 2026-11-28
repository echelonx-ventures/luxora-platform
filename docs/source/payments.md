# Payment gateways — the parts only a person can write

## Flows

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

## Manual: shopper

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

## Manual: store_admin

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

## Manual: platform_admin

- **🔌 Provider Registry** in the platform console lists the payment providers every store can enable,
  each with the countries it serves, its methods and its fee. **Countries** changes where a provider is
  offered. **Register a new provider** adds one from its integration spec (endpoint, authentication,
  request and response mapping, webhook events) and the credential fields stores fill in; it appears in
  every store's gateway list at once. Removing it removes it from every store.
- **🛡️ Provisioning** → *Check pending gateway payments every (minutes, 0 = never)* sets how often live
  payments still pending are looked up, in case a webhook never arrived.
- **⚙️ Capabilities**: the platform's defaults for each rail's settings; a preset or a store can
  change them.

## Manual: developer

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
