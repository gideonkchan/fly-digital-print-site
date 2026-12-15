# Size-priced products: pricing formulas

The 74 products on the site that are priced by width x height get their checkout price from a pricing app (FormulaPrice Pro, the PM's decision on midas #969; the owner approves the charge). Until then they sit on the test store as Drafts at 0.00, tagged needs-price, and they keep that tag until a priced cart line passes for each one. This page keeps the formulas, so that another app could take them over in one session if FormulaPrice goes away. It holds no prices: every rate, minimum and discount stays in the private files on the owner's computer (`~/fly-migration/private/`, on Windows `%USERPROFILE%\fly-migration\private`), never in this repo.

## Where the numbers are

| What | Private file | Count |
|---|---|---|
| Media rate, dollars per square foot, per media choice | `size-rates.json` (item number -> list of rates, in the old store's order) | 88 items, 74 on the site |
| Minimum billed area, square feet | `min-area.json` (item number -> square feet) | 88 items, 74 on the site |
| Area discount (square feet reached -> percent off) | not yet exported; read it in the old admin's custom options | 69 of the 88 (how many of the 74 is not known yet) |

On the site, 54 items have one media choice, 8 have 2, 4 have 3, 1 has 4 and 7 have 6. Most items share one minimum; the rest vary by item.

## The formula

What is known and what is assumed:

- **Fitted, not confirmed.** The rule below is the one fitted to the client's own 8 quoted prices on two products, 101-1001 and 601-1022 (`scripts/pricing-client.json`, "not his confirmed formula"). Only 601-1022's fit (coroplast) has a minimum; the fit for 101-1001 (the 13oz banner) has none, although the banner formula written for FormulaPrice in `app-price.mjs` adds a 6 sq ft minimum, so taking MINIMUM from `min-area.json` for every item extends the fit. The other 72 items assume the same rule until a priced cart line checks each one.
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

## In FormulaPrice

Nothing in this section has been proven in FormulaPrice yet. The FormulaPrice runs of the store check (`scripts/app-price.mjs`) were on the free plan, banner only; the last one, on 7 Dec, ended NOT PROVEN (no price read on the product page or in the cart). Try every form below on the test store before relying on it.

The fields `Width (in)`, `Height (in)` and `Quantity` are named as in `scripts/app-price.mjs`. One item with two media choices and two area steps, with placeholders in capitals (STEP2 is the larger step, so it is tested first):

    max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) * if(Media == 2, RATE2, RATE1) * (1 - if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP2, PCT2, if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP1, PCT1, 0)) / 100) / Quantity

- The formula has no rounding of its own, so the app's rounding decides the cent. Half up is unproven until sample row S (8.125) passes.
- The `Quantity` field is set to "Use as Quantity", so the formula gives the price of one piece and the cart line is that times the quantity.
- `Media` is a dropdown whose choices carry the numbers 1, 2, 3 and so on, as `Thickness` does in the formula written in `app-price.mjs` (`if(Thickness == 6, 2, 0)`). Comparing text labels has not been tried.
- An item with 3, 4 or 6 media choices (12 on the site) chooses its rate with a nested `if`, such as `if(Media == 3, RATE3, if(Media == 2, RATE2, RATE1))`.
- An item with one media choice has no `Media` field, and an item with no area steps drops the discount part.

## Add-ons

The old store also has add-on options on these items, such as turnaround, lamination, grommets, pole pockets and a PDF proof. They are not in the private files yet. Each must be set up as a fixed amount or a percent, and for a percent it must be checked whether it is taken before or after the area discount and the rounding. Each item gets a priced cart line check before it shows "Order online".

## Other notes

- None of the 11 products with quantity-break prices is size-priced, so no item combines a quantity break with an area discount.
- 501-1030 has a media rate but no width or height fields in the old store, and the site shows it as "Ask for a quote". It stays at 0.00 until it has a fixed size, or Patrick answers, so it can be priced.

## What another app must support

A replacement app fits only if it can do all of these: width, height and quantity fields in the formula; `max()` for the minimum; a rate chosen by a dropdown; area steps with a percent off; half-up rounding to the cent; a cart price equal to the product page price; and pricing the cart line on the client's own store plan, which is Basic, not only on the development test store. If the app's cart pricing does not run, the cart charges the product's own 0.00, so this matters.

`scripts/app-price.mjs` checks four of these on the development test store, for its two test products only: the per-line minimum reads Quantity, the cart quantity equals the Quantity field, the cart price equals the product page to the cent, and rounding is half up. It cannot check the Basic plan (see `BASIC_CAVEAT`): ask the app in writing. It runs only for an app that has a profile in its `APPS` list, so a replacement app needs a profile there first.
