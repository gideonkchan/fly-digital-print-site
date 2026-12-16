# Backend tour for Patrick

For: the owner, to walk Patrick through his new Shopify backend (store `jk8019-7e`) and his Midas site. Each step says what Patrick does, where, and what he sees. The store password stays on for the whole tour, nothing is paid, and nothing is sent to anyone but the owner (if the demo order is completed, Shopify's staff order notice goes to whoever is listed under Settings > Notifications > Staff notifications, so the demo setup completes it only when nobody is listed). This page holds no prices and no customer data: the demo uses one made-up customer named DEMO Reseller, whose email is a mailbox the owner reads, and every item made only for the demo has DEMO in its name. Five of his real products are set to Active for the price demo (the banner 101-1001, the coroplast 601-1022 and the 3M films 201-1028, 201-1030 and 201-1032); the password still hides them from customers. Amounts and terms on demo items (the 10% discount, Net 30) are demo values, not Patrick's decisions.

Before the tour, the owner runs these once (they are in the run sheet, [products-run-sheet.md](migration/products-run-sheet.md), steps 4d and 4e, and in the demo setup prompt): the product load, the categories and pictures run, and the demo setup. If a step below shows something different, mark it "not yet" and skip it with Patrick. During the tour, don't save changes or change the status of his real products: the loader never goes back over a product it already made, so any edit stays (only the size step in run sheet 4c replaces the size choices of the 5 fixed-size products).

## The tour

1. **His store.** Patrick signs in at admin.shopify.com and picks his store. **Where:** Home, then Online Store > Preferences. **He sees:** his store name, and that the store is password protected, so customers can't see it yet.
2. **His catalog.** **Where:** Products. **He sees:** his 195 products, plus the DEMO items, with his item numbers, each with his site's photo where the site has one. All are Draft except the five priced for the demo. The filter tag `needs-price` lists the products still waiting for a price.
3. **His categories.** **Where:** Products > Collections. **He sees:** the 8 categories from his site, each with its photo and description. A collection fills itself: any product tagged with the category's name joins it.
4. **Change a product himself.** He opens the banner (item 101-1001). **Where:** Products > the product. **He sees:** where he would change the title, description, photo, tags and status and save them on his own, with no developer. (Show, don't save, on his real products.)
5. **The size calculator.** **Where:** Online Store > Themes > Customize (the admin preview, which works with the password on), then the banner product page (item 101-1001). He types a width and height and picks a material. **He sees:** the price worked out from the area, with the minimum area applied, and the same price in the cart. On 13 Dec the cart and checkout matched the page price on his store, on test products. Check it in the rehearsal on these products first. If the price doesn't show, or the cart price differs, skip the step and add it to "Not yet". The five priced products are set to Active for this, which the password still hides from customers. The coroplast and the three 3M films work the same way.
6. **His price rules.** **Where:** Apps > FormulaPrice. **He sees:** the 3 rules the demo setup made on the free plan (banner, coroplast, 3M film), and where to change a rate. Check in the rehearsal that the 3M film rule covers 201-1028, 201-1030 and 201-1032. The other size-priced products need the paid plan, which is his choice (see "his steps at the switch").
7. **Fixed sizes.** He opens item 801-1018 (check in the rehearsal that it shows its size choices). **Where:** Products > the product > Variants. **He sees:** one choice per size, each with its own price.
8. **Order stages.** **Where:** Orders, the saved views at the top: Proof sent, In production, Ready to ship. **He sees:** the demo order under Proof sent, if the demo setup completed it (a draft order doesn't show in these views). Changing the order's tag moves it to the next view.
9. **Due date.** **Where:** Orders > the demo order (or Orders > Drafts if it is still a draft). **He sees:** the Due date field on the order page, which his staff set when the job is booked. Shopify has no due date of its own: this is a field the demo setup added, so skip the step if it isn't there.
10. **Purchase-order customers.** **Where:** the DEMO order (under Orders, or Orders > Drafts if it is still a draft). **He sees:** an order made by staff for a customer, with payment terms instead of payment at checkout. This is one way to handle "Pre-Authorized Order" customers on his plan, if he keeps purchase orders (Ask 1 in [parity.md](parity.md)). If the demo setup could make a DEMO company (Customers > Companies, with payment terms), show that too: B2B companies with payment terms are what the [migration design](migration/design.md) plans for these customers.
11. **A reseller's account.** **Where:** Customers > DEMO Reseller. **He sees:** the tag `demo-reseller`, tax not collected for this customer, the store credit balance and the order history. Real customers are in the same list; the tour doesn't open them.
12. **Loyalty discount.** **Where:** Customers > Segments > DEMO resellers, then Discounts > DEMO loyalty 10%. **He sees:** a discount that only that group of customers gets, if he keeps loyalty discounts (Ask 2 in [parity.md](parity.md) recommends ending them).
13. **The customer's side.** The owner signs in as the demo customer in the store preview, with the one-time code Shopify emails to the demo customer's mailbox. **He sees:** the customer's orders, "Buy again" on a past order, and the store credit at checkout if checkout gets that far with no payment method on. A draft order doesn't show there, so Buy again shows only if the demo order was completed. Skip the step if the sign-in doesn't work.
14. **Shipping, emails and tax.** **Where:** Settings > Shipping and delivery, Settings > Notifications, Settings > Taxes and duties. **He sees:** UPS calculated rates for the United States and the order emails with his logo, where the demo setup could set them, and the tax settings.
15. **His site's words (Midas).** **Where:** the published preview of his site, and the Settings tab on a staging copy of his project. **He sees:** the Cart and "Sign in / My orders" links in the header (check in the rehearsal where each goes while the store password is on), and where he changes his site's text himself. No item shows "Order online" yet.

## Not yet

- **Prices for the rest:** 77 products are still at 0.00 with the `needs-price` tag, and most size-priced products need the paid FormulaPrice plan.
- **The base price line:** the theme still shows the product's base price above the calculator; hiding it is a theme change still to make.
- **Cutting and over-size fees:** not set up; the amounts are still to come from Patrick. A PDF proof option shows on a calculator only if the demo rule has one; check in the rehearsal. The real add-on amounts aren't in the price files yet.
- **Stage emails:** moving an order through stages doesn't email the customer yet; that needs an app.
- **Due date at checkout:** customers can't choose a due date yet; staff set it on the order.
- **The customer's own carrier account:** no checkout field yet (Ask 8 in [parity.md](parity.md)).
- **Reseller sign-up form:** the Open an account page now collects a reseller's business details and resale ID and emails them to support@flydigitalprint.com, but it is not on his live site until the owner says yes to publishing it. Approving the reseller is still by hand: he reads the email, then adds the customer in Shopify (rows 19 and 20 in [parity.md](parity.md)).
- **Upload file check and the print-floor feed:** left out unless Patrick asks.
- **Settings tab on his live Midas project:** shown on staging only for now.
- **"Order online" links:** none yet. A product gets one once it is Active in his store and its handle is added to `shop.live` in `src/site.json` (see [shop-links.md](shop-links.md)).
- The full list is under "Not yet" and "Ask Patrick" in [parity.md](parity.md).

## His steps at the switch

- **Payments:** turning on Shopify Payments, and a manual payment method named "Pre-Authorized Order" if he keeps it, are his own steps.
- **FormulaPrice paid plan:** his choice and his bill, for the rest of the size-priced products.
- **His answers to the "Ask Patrick" list** in [parity.md](parity.md), including loyalty discounts and pay-later customers.
- **Staff sign-ins:** who gets a staff account.
- **Going live:** removing the store password, pointing his domain and mail, and publishing his site, each only when he says yes.
- **Cleanup:** removing everything with DEMO in its name before launch, and setting the five demo-priced products back to Draft (with their rules removed) unless their own cart check passed.
