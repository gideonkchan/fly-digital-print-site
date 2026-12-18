# Fly Digital Print: what the old store does, and where each job goes on the new one

Source: a review of the old store's jobs, December 2026. Plain jobs only; no technical detail is recorded here.

"Used?" means used in the last 12 months (yes / no / unclear). "Patrick's decision" is what he or the owner decided; anything not dropped is keep, ask or not used.

| # | Area | Job someone does today | Used? | Who uses it | Patrick's decision | New home | Gap and lane |
|---|---|---|---|---|---|---|---|
| 1 | Orders | Look up past orders and their history | yes | customers, staff | keep | Shopify admin | Move the order history to the new store. |
| 2 | Orders | Move an order through production stages | yes | staff | keep | Shopify app | Order status app (CB Order Status Manager, free plan): five stages saved as FDP order tags; signed-in customers see the stage; stage emails off for now (owner, 17 Dec). |
| 3 | Orders | Show and set a due date on every order | yes | staff, customers | keep | Shopify | Needed by date box on the cart page, saved on the order as a cart attribute (Additional details); staff can still set the Due date field. |
| 4 | Orders | Upload artwork with an order or after ordering, with a "graphic uploaded" yes/no flag staff can see | yes | customers, staff | keep | new site | After ordering, through the Artwork check link in the order confirmation email (file emailed to support); the flag is the Artwork received stage in the order status app. No upload at checkout. |
| 5 | Orders | Send an invoice that carries the order number, attached to the email | yes | customers, staff | keep | Shopify admin | Invoice template that uses the order number. |
| 6 | Orders | Ship an order | yes | staff | keep | the shop's current shipping setup | Connect it to the new store at the switch. |
| 7 | Orders | Refund an order (to the card or as store credit) | yes | staff | keep | Shopify admin | Refund as store credit: see the store credit row. |
| 8 | Orders | Print an order from the admin | unclear | staff | keep | Shopify admin | An order-printing app covers it. |
| 9 | Orders | Unused checkout extras | no | nobody | not used | none | None. |
| 10 | Payments | Pay with a saved card | yes | customers | keep | Shopify admin | None. |
| 11 | Payments | Pay with a card without saving it | yes | customers | keep | Shopify admin | None. |
| 12 | Payments | Pay-later arrangements for some customers | unclear | some customers | dropped (Patrick, 17 Dec: no payment terms) | none | Every order is paid in full. |
| 13 | Payments | Check out with nothing to pay when store credit covers the total | unclear | customers | keep (follows store credit) | Shopify admin | None. |
| 14 | Shipping | Offer a second carrier's rates at checkout | unclear | customers | dropped (Patrick, 17 Dec: UPS is enough) | none | UPS calculated rates only. |
| 15 | Shipping | Let a customer enter their own carrier account number so the carrier bills them | yes | customers | keep (Patrick, 17 Dec) | Shopify | Optional box on the cart page for the customer's UPS account number and zip code, saved on the order as a cart attribute. A packing fee applies to these orders (amount in the shop's private notes); staff add it to the order before it ships. |
| 16 | Shipping | Offer free pickup, and mark orders ready for pickup and picked up | yes | customers | keep | Shopify admin | Local pickup. |
| 17 | Shipping | Quote shipping rates at checkout | unclear | customers | keep | Shopify admin | The new store's calculated rates replace it. Compare with the old figures before launch. |
| 18 | Customers | Customers sign in to order | yes | customers | keep | Shopify admin | Check sign-in works as before. |
| 19 | Customers | Approve a reseller account by hand | yes | staff, customers | keep | Midas forms + Shopify app | An approval step with its emails. Patrick approves a new account with or without a resale permit; without one, the customer pays sales tax (Patrick, 17 Dec). |
| 20 | Customers | Collect reseller details at sign-up | yes | customers | keep | Midas forms | Map each detail to a customer field. The Open an account form takes a copy of the resale permit as an optional upload (Patrick, 17 Dec). |
| 21 | Customers | Mark a customer tax exempt | unclear | staff | keep | Shopify admin | Customer tax exemption, only for customers who sent a resale permit (Patrick, 17 Dec). |
| 22 | Customers | Hold store credit: staff adjust it, refunds go to it, customers pay with it | yes | customers, staff | keep | Shopify admin | Move the balances at the switch. |
| 23 | Customers | Group customers for pricing | yes | staff | keep | Shopify admin | Customer tags. |
| 24 | Customers | Give loyalty-tier customers an automatic discount | yes | customers | dropped (Patrick, 17 Dec: no rewards or points on the new site) | none | Tell the loyalty-tier customers once at the switch. |
| 25 | Customers | Keep staff notes on a customer | no (old notes only) | staff | keep (data only) | Shopify admin | Move the notes as customer notes. |
| 26 | Customers | See who is on the site right now | yes | staff | keep | Shopify admin | Shopify live view. |
| 27 | Quotes | Receive a quote request (with artwork) and send the quote back | yes | customers, staff | keep | Midas forms + Shopify admin | The Get a quote page was removed (owner, 17 Dec): customers ask by phone, email or the Contact form, then staff send a draft-order invoice. |
| 28 | Rewards | Earn and spend reward points | yes | customers | dropped ([Patrick](https://github.com/midasappai/midas/issues/1852#issuecomment-7082590387)) | none | Points end at the switch (decided 8 Dec); Patrick tells the holders himself, and the switch does not wait for it (owner, 17 Dec). |
| 29 | Rewards | Earn points for social shares and referrals | no | nobody | dropped ([Patrick](https://github.com/midasappai/midas/issues/1852#issuecomment-7082590387)) | none | None. |
| 30 | Promotions | Add paid extras at the cart: cutting fee, over-size fee, PDF proof fee | yes | customers | keep | Shopify app | Cutting fee in the 3M film price rule (Price by Formula); whether other vinyl rules get it is still to check. The online PDF proof is a choice in each size price rule that offered it on the old store. Over-size fee waits on Patrick. |
| 31 | Promotions | Use coupons and cart discounts | no | nobody recently | keep (capability) | Shopify admin | None. |
| 32 | Promotions | Run catalogue-wide price rules | no | nobody | keep (capability) | Shopify admin | Patrick (17 Dec) wants 6 or more pieces to cost less, at a rate in the shop's private notes: not set up yet. Shopify's automatic discount counts all items in the cart toward a minimum of 6, so a per-item rule needs one discount per product or an app; to settle with Patrick, and it waits on the owner's yes on his store. |
| 33 | Catalogue | Browse and buy products by category | yes | customers | keep | Shopify admin | None. |
| 34 | Catalogue | Sell custom-size products priced by size | yes | customers | keep | Shopify app | All 74 size-priced products have a Price by Formula rule (18 Dec); one product per rate group (12 of 12) matched the old store's prices in a real cart. All 74 are Active as of 18 Dec, and Patrick is keeping the app. 501-1030's width and height fields are still to confirm (Ask 9). |
| 35 | Catalogue | Choose product options that change the price | unclear | customers | keep | Shopify admin | Size choices are variants with their own prices; two of the five size-choice products checked against the price list on 17 Dec match. Paid extras are in the price rules (row 30). |
| 36 | Catalogue | Check an uploaded file before accepting it | unclear | customers | keep | new site | Artwork check page, linked from the order confirmation email ([artwork-check.md](artwork-check.md)). |
| 37 | Catalogue | Send order details to the print floor automatically | unclear | unclear | ask | not yet | Patrick (17 Dec) said "leave it both"; read here as keeping the artwork check and leaving the print-floor feed out. To confirm with him. Ask 6. |
| 38 | Catalogue | Let customers leave reviews and ratings | no (old reviews only) | customers | keep | Shopify app | Move the approved reviews. |
| 39 | Catalogue | Keep old web addresses working | yes | search engines | keep | Shopify admin | Import the old addresses as redirects. |
| 40 | Catalogue | Search the catalogue, and see what customers searched for | yes | customers | keep | Shopify admin + a search box on the new Products page | None. |
| 41 | Catalogue | List the site for search engines (sitemap) | no | search engines | keep | Shopify admin | Automatic. |
| 42 | Pages | Show information pages: about, artwork help, FAQs, reprint policy, privacy, terms, sample request, newsletter, loyalty page, error page | yes | customers | keep | new site + Shopify admin | Privacy and Terms are on the new site word for word. The loyalty page is dropped (Patrick, 17 Dec: no rewards or points). |
| 43 | Pages | Show a header announcement and reusable blocks (call us, upload instructions, footer links) | yes | customers | keep | Shopify admin | Theme sections. The turnaround and artwork notice is on the new site. |
| 44 | Pages | Show a banner slideshow on the home page | yes | customers | keep | Shopify admin | Theme slideshow. The new site has a home banner. |
| 45 | Pages | Build and receive forms (estimate request, sample, feedback) | yes | customers | keep | Midas forms | Sample and feedback (Contact) forms; the estimate request form was removed with the Get a quote page (owner, 17 Dec). |
| 46 | Pages | Run a blog | no | nobody | dropped (Patrick, 17 Dec: no blog) | none | None. |
| 47 | Pages | Show a cookie notice | yes | customers | keep | Shopify admin | Privacy banner. |
| 48 | Pages | Offer live chat | yes | customers | dropped (owner, 7–8 Dec ([1](https://github.com/midasappai/midas/issues/1852#issuecomment-7504215706), [2](https://github.com/midasappai/midas/issues/1852#issuecomment-7505098209), [3](https://github.com/midasappai/midas/issues/1852#issuecomment-7505371556))) | none | None. |
| 49 | Pages | Show featured pop-ups, widgets, or send mobile push messages | no | nobody | not used | none | None. |
| 50 | Email | Send the shop's branded emails | yes | customers, staff | keep | Shopify admin + Midas forms | These emails need a new home. |
| 51 | Email | Send order, invoice, shipment and refund emails and their comment emails | yes | customers, staff | keep | Shopify admin | None. |
| 52 | Email | Send follow-up emails after an order ships (and abandoned cart, review request, birthday templates) | yes (low) | customers | keep | Shopify admin | Shopify's own follow-up emails. |
| 53 | Email | Send the store's emails from the shop's own domain | yes | customers | keep | Shopify admin | Set up the sending domain. |
| 54 | Checkout | Check out in one step | yes | customers | keep | Shopify admin | None. |
| 55 | Checkout | Charge sales tax correctly | yes | customers | keep | Shopify admin | Check the tax rates. |
| 56 | Reports | See sales, tax, refund, coupon, abandoned cart and search reports | yes | staff | keep | Shopify admin | None. |
| 57 | Staff | Give staff their own sign-ins | yes | staff | keep (later) | Shopify admin | No staff sign-ins for now (owner, 17 Dec); Patrick uses the owner account. Ask 7. |
| 58 | Staff | Import or export products and orders in bulk by file | no | nobody | not used | none | None. |
| 59 | Store | Sell in US dollars | yes | everyone | keep | Shopify admin | None. |

## Totals

- Jobs found: 59
- Used in the last 12 months: 40
- Keep: 48
- Dropped: 7
- Ask Patrick: 1
- Not used: 3
- New home "not yet" (each needs a build): 1

## Not yet (each needs a build)

Also partly open inside their new homes: reseller approval, the over-size fee, and whether the cutting fee goes on the other vinyl rules (row 30).

1. Send order details to the print floor automatically. Suggested: leave it out unless Patrick asks (Ask 6).

Built in December 2026: order stages (row 2), the needed-by date (row 3), artwork after ordering with a flag (row 4), the carrier account box (row 15), the cutting fee for the 3M film products (row 30) and the artwork check (row 36).


## Ask Patrick (recommended answer in brackets)

Answered by Patrick on 17 Dec:

1. Pay-later arrangements: none. Every order is paid in full.
2. Loyalty-tier discount: none. There are no rewards or points on the new site.
3. Reward points at the switch: they end (decided 8 Dec). Patrick tells the holders himself; the switch does not wait for it (owner, 17 Dec).
4. Second carrier: no, UPS only.
5. Blog: none.
7. Staff sign-ins: none for now (owner, 17 Dec).
8. Customer's own carrier account: still needed (UPS account number and zip code), with a packing fee.

Still open:

6. Is the automatic print-floor feed used? (No; leave it out.) Patrick answered "leave it both", which reads as keeping the artwork check and leaving the feed out; to confirm. The upload file check is now the Artwork check page.
9. Stretched Canvas 501-1030: should its price rule ask for width and height? (Yes, as built on 18 Dec; the old store had no size fields for it.)
