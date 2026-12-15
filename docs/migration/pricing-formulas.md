# Size-priced products: pricing formulas

The 74 products on the site that are priced by width x height get their checkout price from a pricing app (FormulaPrice, plan decision P-562). This page keeps the formulas, so that another app could take them over in one session if FormulaPrice goes away. It holds no prices: every rate, minimum and discount stays in the private files on the owner's computer (`fly-migration\private`), never in this repo.

## Where the numbers are

| What | Private file | Count |
|---|---|---|
| Media rate, dollars per square foot, per media choice | `size-rates.json` (item number -> list of rates, in the old store's order) | 88 items, 74 on the site |
| Minimum billed area, square feet | `min-area.json` (item number -> square feet) | 88 items, 74 on the site |
| Area discount (square feet reached -> percent off) | not yet exported; read it in the old admin's custom options | 69 of the 88 |

On the site, 54 items have one media choice, 8 have 2, 4 have 3, 1 has 4 and 7 have 6. Most items share one minimum; the rest vary by item.

## The formula

Width and height are typed in inches and used as typed (no rounding of sides). Quantity is the number of pieces on one cart line.

    area     = Width (in) x Height (in) / 144 x Quantity            (square feet on the line)
    billed   = max(area, MINIMUM)                                    (MINIMUM from min-area.json)
    discount = the percent of the highest area step that `billed` reaches, else 0
    unit     = billed x RATE(Media) x (1 - discount / 100) / Quantity, rounded half up to the cent
    line     = unit x Quantity

`RATE(Media)` is the rate of the media the customer picks, from `size-rates.json`. In FormulaPrice terms, for one item with two media choices:

    max(Width (in) * Height (in) / 144 * Quantity, MINIMUM) * if(Media == "<first>", RATE1, RATE2) * (1 - DISCOUNT / 100) / Quantity

The fields are named as in `scripts/app-price.mjs` (`Width (in)`, `Height (in)`, `Quantity`), with one `Media` choice field where an item has more than one rate.

## Add-ons

The old store also has add-on options on these items, such as turnaround, lamination, grommets, pole pockets and a PDF proof. They are not in the private files yet. Each must be set up in the app as a fixed amount or a percent of the unit price, as the old admin shows it, and checked with a priced cart line before the item shows "Order online".

## Exceptions

- 501-1030 has a media rate but no width or height fields in the old store. It needs a fixed size, or a question to Patrick, before it can be priced.
- The minimum applies to the whole cart line, not to each piece, so 25 small pieces share one minimum (see `scripts/pricing-client.json`, row 8).

## What another app must support

A replacement app fits only if it can do all of these: width, height and quantity fields in the formula; `max()` for the minimum; a rate chosen by an option; area steps with a percent off; half-up rounding to the cent; and a cart price equal to the product page price (checked by `scripts/app-price.mjs`).
