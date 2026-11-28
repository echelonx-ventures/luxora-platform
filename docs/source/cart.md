# Cart and checkout — the parts only a person can write

## Flows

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

## Manual: guest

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

## Manual: shopper

Everything a guest can do, plus:
- **Your bag follows your account** on every device. A bag you filled before signing in joins it.
- **Save for later** moves a line out of your bag to a list below it; move it back when you want it.
- **Tips**: where the store takes them, pick an amount in the bag.
- **Gift balance**: it is taken off your order automatically.
- **Try before you buy**: where the store offers it, take an item on trial and pay only the deposit.
  Under **On trial** on **Your orders**, choose **Keep** (the rest is charged to your wallet) or
  **Return** (your deposit comes back) before the window closes. What you do not return is kept.
- **Business purchases**: enter your tax number at checkout to have it on the invoice.
