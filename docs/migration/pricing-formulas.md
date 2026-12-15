# Size-priced products: pricing formulas

The 74 products on the site that are priced by width x height get their checkout price from a pricing app (FormulaPrice, plan decision P-562). This page keeps the formulas, so that another app could take them over in one session if FormulaPrice goes away. It holds no prices: every rate, minimum and discount stays in the private files on the owner's computer (`~/fly-migration/private/`, on Windows `%USERPROFILE%\fly-migration\private`), never in this repo.

## Where the numbers are

| What | Private file | Count |
|---|---|---|
| Media rate, dollars per square foot, per media choice | `size-rates.json` (item number -> list of rates, in the old store's order) | 88 items, 74 on the site |
| Minimum billed area, square feet | `min-area.json` (item number -> square feet) | 88 items, 74 on the site |
| Area discount (square feet reached -> percent off) | not yet exported; read it in the old admin's custom options | 69 of the 88 |

On the site, 54 items have one media choice, 8 have 2, 4 have 3, 1 has 4 and 7 have 6. Most items share one minimum; the rest vary by item.

## The formula

What is known and what is assumed:

- **Fitted, not confirmed.** The rule below is the one fitted to the client's own 8 quoted prices on two products, 101-1001 and 601-1022 (`scripts/pricing-client.json`, "not his confirmed formula"). The other 72 items assume the same rule until a priced cart line checks each one.
- **Sides as typed.** Width and height are used as typed, with no rounding up. In `scripts/area-price.mjs` this needs `"sizeRounding": "none"` on each product; without it the script rounds each side up to the next inch.
- **Minimum per cart line.** The minimum applies to the whole cart line, not to each piece, so 25 small pieces share one minimum (`scripts/pricing-client.json`, row 8).
- **No unit floor.** No minimum price per piece is known in the old store (only the minimum area), so `minUnitCents` stays unset.
- **Unconfirmed: the area discount.** Whether the old store takes the area discount before or after rounding, and on the line's area or on each piece's, is not known yet. Check it against a priced cart line in the old store before any discounted item goes live.

Without a discount:

    area   = Width (in) x Height (in) / 144 x Quantity     (square feet on the line)
    billed = max(area, MINIMUM)                             (MINIMUM from min-area.json)
    unit   = billed x RATE(Media) / Quantity, rounded half up to the cent
    line   = unit x Quantity

With an area discount, the proposal (unconfirmed, see above) is to take the percent of the highest step that `billed` reaches inside the same rounding:

    unit   = billed x RATE(Media) x (1 - PERCENT / 100) / Quantity, rounded half up to the cent

This differs from the quantity `breaks` in `scripts/area-price.mjs`, which round the unit first, take the percent, and round again: the two can differ by a cent (8.125 with 10% off is 7.31 rounded once, 7.32 rounded twice). When the area step is added to `area-price.mjs`, it must follow whichever order the old store is shown to use, and so must the app's formula.

`RATE(Media)` is the full rate of the media the customer picks, from `size-rates.json`. `scripts/pricing-client.json` writes the same thing as a base rate plus an add-on per option (601-1022's thickness); the two forms give the same price.

## In FormulaPrice

The fields `Width (in)`, `Height (in)` and `Quantity` are named as in `scripts/app-price.mjs`. One item with two media choices and two area steps, with placeholders in capitals:

    max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) * if(Media == 2, RATE2, RATE1) * (1 - if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP2, PCT2, if(max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) >= STEP1, PCT1, 0)) / 100) / Quantity

- `Media` is a dropdown whose choices carry the numbers 1, 2, 3 and so on, like the `Thickness` field in `app-price.mjs` (`if(Thickness == 6, 2, 0)`), the only kind of comparison checked so far. Comparing text labels has not been checked.
- An item with one media choice has no `Media` field, and an item with no area steps drops the discount part.

## Add-ons

The old store also has add-on options on these items, such as turnaround, lamination, grommets, pole pockets and a PDF proof. They are not in the private files yet. Each must be set up as a fixed amount or a percent, and for a percent it must be checked whether it is taken before or after the area discount and the rounding. Each item gets a priced cart line check before it shows "Order online".

## Exception

- 501-1030 has a media rate but no width or height fields in the old store. It needs a fixed size, or a question to Patrick, before it can be priced.

## What another app must support

A replacement app fits only if it can do all of these: width, height and quantity fields in the formula; `max()` for the minimum; a rate chosen by a dropdown; area steps with a percent off; half-up rounding to the cent; and a cart price equal to the product page price. `scripts/app-price.mjs` checks the last two for its two test products only, and only for an app that has a profile in its `APPS` list, so a replacement app needs a profile there first.
