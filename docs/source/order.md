# Orders — the parts only a person can write

## Flows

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

## Manual: shopper

Open **Your orders**.

- Each order shows its state, what is in it, how it was paid, its tracking numbers and any refunds. An
  order running late says so.
- **Cancel** an order until it is shipped. What you paid comes back the way you paid; gift balance goes
  back to your wallet.
- **Return** items once the order has arrived, within the store's return window.
- **Invoice** opens the order's invoice and any credit notes.
- **Buy again** puts the same items back in your bag.
- **Substitutions**: when the store proposes a substitute, accept or reject it under **Substitutions**.

## Manual: store_staff

Open **Orders** in the store console. What you can see and change depends on your staff role.

- The list shows the latest 200 orders. Type in **Filter** to find one.
- **Ship** on an order ready to go buys a shipping label: enter the parcel's weight and, if you know
  them, its dimensions. An order already in transit shows **Label** to see or add labels; buy another
  only for a second parcel.
- **Edit** changes an order's state. Moving it to cancelled or refunded gives back its stock and
  refunds it, and cannot be undone.
- **Substitutions**: enter the order id and choose **Open order**. For each line, **Propose** a
  substitute (where the shopper allowed one) or mark it **Unavailable** to refund it.

## Manual: store_admin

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
