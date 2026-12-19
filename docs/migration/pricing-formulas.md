# Size-priced products: pricing formulas

The 74 products on the site that are priced by width x height get their checkout price from a pricing app (Price by Formula, formerly FormulaPrice; Patrick is keeping its Pro plan, 18 Dec). They were loaded as Drafts at 0.00, tagged needs-price, and stayed so until they were switched on. On 18 Dec one product per rate group (12 of 12) matched the old store in a real cart, and the other 69 on Patrick's store then had their price rule switched on, lost the tag and were set Active by hand, behind the store password (the five demo products were already Active with the rules made for the demo) (the loader's `--activate` never switches on a product priced by width x height). A product shows "Order online" on the site once it is Active and its handle is in `shop.live`; all 74 handles were added on 18 Dec, and Supersmooth Banner's (the 75th) later that day. This page keeps the formulas, so that another app could take them over in one session if Price by Formula goes away. It holds no prices: every rate, minimum and discount stays in the private files on the owner's computer (`~/fly-migration/private/`, on Windows `%USERPROFILE%\fly-migration\private`), never in this repo.

## Where the numbers are

| What | Private file | Count |
|---|---|---|
| Media rate, dollars per square foot, per media choice | `size-rates.json` (item number -> list of rates, in the old store's order) | 88 items, 74 on the site |
| Minimum billed area, square feet | `min-area.json` (item number -> square feet) | 88 items, 74 on the site |
| Area discount (square feet reached -> percent off) | not yet exported; read it in the old admin's custom options | 69 of the 88 (how many of the 74 is not known yet) |

On the site, 54 items have one media choice, 8 have 2, 4 have 3, 1 has 4 and 7 have 6. Most items share one minimum; the rest vary by item.

## The formula

What is known and what is assumed:

- **Fitted, not confirmed.** The rule below is the one fitted to the client's own 8 quoted prices on two products, 101-1001 and 601-1022 (`scripts/pricing-client.json`, "not his confirmed formula"). Only 601-1022's fit (coroplast) has a minimum; the fit for 101-1001 (the 13oz banner) has none, although the banner formula kept in `app-price.mjs` adds a minimum, so taking MINIMUM from `min-area.json` for every item extends the fit. The other 72 items assume the same rule; on 18 Dec one item per rate group was checked in a real cart, and the rest are checked in the rehearsal.
- **Fitted: sides as typed.** Width and height are used as typed, with no rounding up. In `scripts/area-price.mjs` this needs `"sizeRounding": "none"` on each product; without it the script rounds each side up to the next inch.
- **Fitted: minimum per cart line.** The minimum applies to the whole cart line, not to each piece, so 25 small pieces share one minimum (`scripts/pricing-client.json`, row 8).
- **No unit floor.** No minimum price per piece is known in the old store (only the minimum area), so `minUnitCents` stays unset.
- **Unconfirmed: the area discount.** Not known yet: whether the old store takes the area discount before or after rounding, whether a step is reached by the line's area or each piece's, and whether that area counts the minimum or only what was typed. Check it against a priced cart line in the old store before any discounted item goes live.

Without a discount:

    area   = Width (in) x Height (in) / 144 x Quantity     (square feet on the line)
    billed = max(area, MINIMUM)                             (MINIMUM from min-area.json)
    unit   = billed x RATE(Media) / Quantity, rounded half up to the cent
    line   = unit x Quantity

With an area discount, the proposal (unconfirmed, see above) is to take the percent of the highest step that `billed` reaches inside the same rounding:

    unit   = billed x RATE(Media) x (1 - PERCENT / 100) / Quantity, rounded half up to the cent

This differs from the quantity `breaks` in `scripts/area-price.mjs`, which round the unit first, take the percent, and round again: the two can differ by a cent (sample row S in `scripts/app-price.mjs`, 8.125, with an illustrative 10% off: 7.31 rounded once, 7.32 rounded twice). When the area step is added to `area-price.mjs`, it must follow whichever order the old store is shown to use, and so must the app's formula.

`RATE(Media)` is the full rate of the media the customer picks, from `size-rates.json`. `scripts/pricing-client.json` writes the same thing as a base rate plus an add-on per option (601-1022's thickness); the two forms give the same price.

## In Price by Formula

Superseded on 18 Dec: the rules on Patrick's store were built in Price by Formula's own rule form, and one product from each of the 12 rate groups matched the old store's prices in a real cart. The note below is from 7 Dec and kept for history. Nothing in this section had been proven in FormulaPrice then. The formula form, the field names and the "Use as Quantity" setting come from the formulas written for Apippa (task T823) and kept in `scripts/app-price.mjs`; whether FormulaPrice accepts the same syntax and has that setting is not confirmed. Its store check runs were on the free plan, banner only; the last one, on 7 Dec, ended NOT PROVEN because the storefront answered 429 (too many requests), so no price was read on the product page or in the cart. That said nothing then about FormulaPrice itself. The formula form and notes below are the 7 Dec form, kept for a replacement app.

The fields `Width (in)`, `Height (in)` and `Quantity` are named as in `scripts/app-price.mjs` (Apippa's names). One item with two media choices and two area steps, with placeholders in capitals (STEP2 is the larger step, so it is tested first):

    max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) * if(Media == 2, RATE2, RATE1) * (1 - if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP2, PCT2, if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP1, PCT1, 0)) / 100) / Quantity

- The formula has no rounding of its own, so the app's rounding decides the cent. Half up is unproven until sample row S (8.125) passes.
- The `Quantity` field is set to "Use as Quantity" (Apippa's setting; FormulaPrice's equivalent is not confirmed), so the formula gives the price of one piece and the cart line is that times the quantity.
- `Media` is a dropdown whose choices carry the numbers 1, 2, 3 and so on, as the coroplast `Thickness` dropdown does in `app-price.mjs` (`if(Thickness == T, ADDON, 0)`, with its values in that file). Comparing text labels has not been tried.
- An item with 3, 4 or 6 media choices (12 on the site) chooses its rate with a nested `if`, such as `if(Media == 3, RATE3, if(Media == 2, RATE2, RATE1))`.
- An item with one media choice has no `Media` field, and an item with no area steps drops the discount part.

## Add-ons

The old store also has add-on options on these items, such as turnaround, lamination, grommets, pole pockets and a PDF proof. Most are not in the private files yet (Patrick's 18 Dec answers below settle some). Each must be set up as a fixed amount or a percent, and for a percent it must be checked whether it is taken before or after the area discount and the rounding. One item per rate group was checked in a real cart on 18 Dec; the rest are checked in the rehearsal before the store goes live.

Changed on 19 Dec with the owner's yes, in every rule (as read in each rule before the change: the cart showed option values, not labels; turnaround choices read like Ships usually in 1-2 Days, some with notes; Other (Custom Placement) grommets had a charge in 6 banner rules): the cart shows each option by its label; the turnaround choices read Standard 2-3 Business Days and Optional Next Day Turnaround (the old notes such as Contour Cuts 2-3 Days and 2-3 Days for Sewn Pocket Finishing were dropped, and White Alumboard and White Aluminum Sheet keep their single 3-4 day choice); the grommet choice Other (Custom Placement) is free on every product, and the standard grommet choices keep their charges (owner, 19 Dec).

Patrick's answers of 18 Dec, as built into each rule's Total formula (all 72 rules, and Supersmooth Banner's, on 18 Dec): the PDF proof is added once per cart line, outside the quantity; turnaround is a percent of the whole price before the cutting fee, fixed extras included (the next-day rate is in the private files). As built, and still to confirm with Patrick (Ask 13 in parity.md), the area discount applies to the printed area only. Then the whole is multiplied by the 6-or-more discount, and the cutting fee is added after it, so it is never discounted. The cutting fee applies once a cart line has more than 50 pieces: a fixed amount for every started 50 pieces (so twice for 51 to 100, three times for 101 to 150). The formula ends (the app writes the field as `quantity`):

```
... / quantity * if(quantity >= 6, DISCOUNT, 1) + if(quantity > 50, CUT * ceil(quantity / 50), 0) / quantity
```

with DISCOUNT (the multiplier, 1 minus the rate) and CUT in the private files. The app rounds the price per piece to the cent, so a fixed amount spread over many pieces can be a few cents off on the line total; check a 51-piece line in the rehearsal.

## Other notes

- None of the 11 products with quantity-break prices (10 at their single price, plus 701-1128, whose break looks like a data error) is size-priced, so no item combines a quantity break with an area discount.
- 501-1030 has a media rate but no width or height fields in the old store. Its 18 Dec price rule asks for width and height like the others, as Patrick confirmed on 18 Dec.
- Supersmooth Banner had no price on the old store. Patrick gave it a per-square-foot rate on 18 Dec (in the private files); it has its own rule, a copy of 101-1009's with that rate, and is Active (18 Dec).

## What another app must support

A replacement app fits only if it can do all of these: width, height and quantity fields in the formula; `max()` for the minimum; a rate chosen by a dropdown; area steps with a percent off; `if()` and `ceil()` on the quantity, and a fixed amount per cart line divided by the quantity (the PDF proof and the cutting fee); half-up rounding to the cent; a cart price equal to the product page price; and pricing the cart line on the client's own store plan, which is Basic, not only on the development test store. If the app's cart pricing does not run, the cart charges the product's own 0.00, so this matters.

`scripts/app-price.mjs` checks four things on the development test store, for its two test products only: the minimum is per cart line (it reads Quantity), the cart quantity equals the Quantity field, the cart price equals the product page to the cent, and rounding is half up. The minimum check needs the coroplast test product, so it waits for a paid plan (the free plan covers the banner only). It does not check area steps. It cannot check the Basic plan (see `BASIC_CAVEAT`): ask the app in writing. It runs only for an app that has a profile in its `APPS` list, so a replacement app needs a profile there first.
