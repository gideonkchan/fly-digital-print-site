# Old address to new address (for the domain switch)

When www.flydigitalprint.com moves to this site, every old address below should answer with a **301** to its new address,
so links, bookmarks and search results keep working. Nothing here is live yet: the site runs on `flydigitalprint.midaslab.app`
until the owner moves the domain (his go only; rule 4).

- **Source:** `docs/product/cases/fly-digital-print/url-inventory.md` in midasappai/midas (79 public paths, captured 14 Nov 2026).
  That table names paths of an older Midas layout (`/products/<subcategory>`); this list uses **this site's real pages**
  (one page per category, each subcategory a section on it), so every target below is a page `npm run build` makes.
- **Both hosts:** every row applies to `flydigitalprint.com` and `www.flydigitalprint.com`; the apex should 301 to `www`.
- **Rules:** same site only, one hop (no chains), each target answers 200. Old paths are matched with and without a trailing slash.
- **Canonical links** already point at `https://www.flydigitalprint.com/<path>/` (`siteUrl` in `src/site.json`), so the new pages
  are the ones search engines keep after the switch.
- **Check at the switch:** request each old path and confirm it ends, in one 301, on a page that answers 200; paste the counts on #1852.

## Every captured path (79)

| # | Old path | New path | Kind | Note |
|---|---|---|---|---|
| 1 | `/` | `/` | home | Home |
| 2 | `/about-fly-digital-print` | `/about/` | info |  |
| 3 | `/artwork_setup_fly_dp` | `/artwork-setup/` | info |  |
| 4 | `/artwork_setup_fly_dp/` | `/artwork-setup/` | info (duplicate of the one above) | duplicate of the row above |
| 5 | `/career` | `/about/` | 404 today | 404 today |
| 6 | `/faqs_in_printing_fly_dp` | `/faq/` | info |  |
| 7 | `/faqs_in_printing_fly_dp/` | `/faq/` | info (duplicate) | duplicate of the row above |
| 8 | `/loyalty_reward_program` | `/` | info (needs accounts) | programme not on the new site (needs accounts) |
| 9 | `/promotions.html` | `/products/` | product list | promotions not on the new site; no prices |
| 10 | `/reprint_policy_fly_dp/` | `/reprint-policy/` | info |  |
| 11 | `/sample-request` | `/samples/` | form |  |
| 12 | `/templates/` | `/artwork-setup/` | 404 today (menu link is broken) | 404 today; a /templates page only once he gives files |
| 13 | `/white-privacy-policy` | `/privacy-policy/` | info | new page, the old page's text word for word |
| 14 | `/white-terms-conditions` | `/terms-and-conditions/` | info | new page, the old page's text word for word |
| 15 | `/wholesale-3m-products.html` | `/3m-products/` | category | his category page |
| 16 | `/wholesale-3m-products/wholesale-floors-sidewalk.html` | `/3m-products/` | subcategory | subcategory: a section of its category page |
| 17 | `/wholesale-3m-products/wholesale-vehicle-graphics.html` | `/3m-products/` | subcategory | subcategory: a section of its category page |
| 18 | `/wholesale-3m-products/wholesale-vehicle-graphics/wholesale-adhesive-vinyl-car-wrap-premium-3m-ij180cv3-lamination-3m-8518.html` | `/3m-products/` | product | product: on its category page, under its subcategory |
| 19 | `/wholesale-3m-products/wholesale-walls-graphics.html` | `/3m-products/` | subcategory | subcategory: a section of its category page |
| 20 | `/wholesale-3m-products/wholesale-windows.html` | `/3m-products/` | subcategory | subcategory: a section of its category page |
| 21 | `/wholesale-adhesive-vinyl.html` | `/adhesives/` | category | his category page |
| 22 | `/wholesale-adhesive-vinyl/wholesale-adhesive-poster-paper.html` | `/adhesives/` | subcategory | subcategory: a section of its category page |
| 23 | `/wholesale-adhesive-vinyl/wholesale-adhesive-textiles.html` | `/adhesives/` | subcategory | subcategory: a section of its category page |
| 24 | `/wholesale-adhesive-vinyl/wholesale-adhesive-vinyls.html` | `/adhesives/` | subcategory | subcategory: a section of its category page |
| 25 | `/wholesale-adhesive-vinyl/wholesale-cut-vinyl.html` | `/adhesives/` | subcategory | subcategory: a section of its category page |
| 26 | `/wholesale-banner-printing-678.html` | `/banners/` | category | his category page |
| 27 | `/wholesale-banner-printing-678/wholesale-banner-blockout-banner.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 28 | `/wholesale-banner-printing-678/wholesale-banners-backlit-banner.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 29 | `/wholesale-banner-printing-678/wholesale-banners-mesh-banner.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 30 | `/wholesale-banner-printing-678/wholesale-banners-street-banners.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 31 | `/wholesale-banner-printing-678/wholesale-banners-supersmooth-banner.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 32 | `/wholesale-banner-printing-678/wholesale-propylene-styrene.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 33 | `/wholesale-banner-printing-678/wholesale-vinyl-banners.html` | `/banners/` | subcategory | subcategory: a section of its category page |
| 34 | `/wholesale-board-printing.html` | `/rigids/` | category | his category page |
| 35 | `/wholesale-board-printing/acrylic.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 36 | `/wholesale-board-printing/wholesale-aluminum-sheets.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 37 | `/wholesale-board-printing/wholesale-coroplast.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 38 | `/wholesale-board-printing/wholesale-giant-checks-shakers.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 39 | `/wholesale-board-printing/wholesale-magnetics.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 40 | `/wholesale-board-printing/wholesale-mounted-products.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 41 | `/wholesale-board-printing/wholesale-printed-rigid-boards.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 42 | `/wholesale-board-printing/wholesale-propylene-styrene.html` | `/rigids/` | subcategory | subcategory: a section of its category page |
| 43 | `/wholesale-displays-hardware.html` | `/hardware-only/` | category | his category page |
| 44 | `/wholesale-displays-hardware/a-frames.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 45 | `/wholesale-displays-hardware/accessories.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 46 | `/wholesale-displays-hardware/bars-frames.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 47 | `/wholesale-displays-hardware/displays-stands.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 48 | `/wholesale-displays-hardware/easels.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 49 | `/wholesale-displays-hardware/retractable-stands.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 50 | `/wholesale-displays-hardware/x-stands.html` | `/hardware-only/` | subcategory | subcategory: a section of its category page |
| 51 | `/wholesale-large-format-printed-paper.html` | `/paper-and-other/` | category | his category page |
| 52 | `/wholesale-large-format-printed-paper/packaging-mock-up.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 53 | `/wholesale-large-format-printed-paper/wholesale-backlit-film.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 54 | `/wholesale-large-format-printed-paper/wholesale-heat-transfer-graphics.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 55 | `/wholesale-large-format-printed-paper/wholesale-poster-paper.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 56 | `/wholesale-large-format-printed-paper/wholesale-propylene-styrene.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 57 | `/wholesale-large-format-printed-paper/wholesale-static-cling-window-cling.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 58 | `/wholesale-large-format-printed-paper/wholesale-wall-cover.html` | `/paper-and-other/` | subcategory | subcategory: a section of its category page |
| 59 | `/wholesale-printed-displays.html` | `/displays-and-prints/` | category | his category page |
| 60 | `/wholesale-printed-displays/a-frame-signs.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 61 | `/wholesale-printed-displays/banner-stands.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 62 | `/wholesale-printed-displays/canopy-tents.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 63 | `/wholesale-printed-displays/custom-printed-luggage.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 64 | `/wholesale-printed-displays/flags.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 65 | `/wholesale-printed-displays/pop-up-displays.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 66 | `/wholesale-printed-displays/pop-up-displays/wholesale-8x8-straight-pop-up-display-dye-sub.html` | `/displays-and-prints/` | product | product: on its category page, under its subcategory |
| 67 | `/wholesale-printed-displays/wholesale-deluxe-retractable-stands.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 68 | `/wholesale-printed-displays/wholesale-retractables-standard.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 69 | `/wholesale-printed-displays/wholesale-table-throws.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 70 | `/wholesale-printed-displays/wholesale-trapeze-bars.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 71 | `/wholesale-printed-displays/wholesale-x-stands.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 72 | `/wholesale-printed-displays/window-roller-shades.html` | `/displays-and-prints/` | subcategory | subcategory: a section of its category page |
| 73 | `/wholesale-textile-printing.html` | `/textiles/` | category | his category page |
| 74 | `/wholesale-textile-printing/wholesale-canvas-rolled.html` | `/textiles/` | subcategory | subcategory: a section of its category page |
| 75 | `/wholesale-textile-printing/wholesale-printed-textiles.html` | `/textiles/` | subcategory | subcategory: a section of its category page |
| 76 | `/wholesale-textile-printing/wholesale-stretched-canvas.html` | `/textiles/` | subcategory | subcategory: a section of its category page |
| 77 | `/catalog/seo_sitemap/category/` | `/products/` | HTML sitemap | old HTML sitemap |
| 78 | `/Quotation/Quote/List/` | `/contact/` | form (estimate request + login area) | estimate request; the quote page was removed (owner, 17 Dec) |
| 79 | `/no-route` | `/` | 404 page | old 404 page |

## Patterns (old store system addresses, not linked from public pages)

| Old path (prefix) | New path | Note |
|---|---|---|
| `/wholesale-*.html` and `/wholesale-*/...` not listed above (other product pages) | its category page, by the first path segment: `/wholesale-3m-products` → `/3m-products/`, `/wholesale-adhesive-vinyl` → `/adhesives/`, `/wholesale-banner-printing-678` → `/banners/`, `/wholesale-board-printing` → `/rigids/`, `/wholesale-displays-hardware` → `/hardware-only/`, `/wholesale-large-format-printed-paper` → `/paper-and-other/`, `/wholesale-printed-displays` → `/displays-and-prints/`, `/wholesale-textile-printing` → `/textiles/` | product pages beyond page 1 of his long lists were not captured; the category of the first segment is the nearest live page |
| `/catalog/product/view/id/*` | `/products/` | |
| `/catalog/category/view/id/*` | `/products/` | |
| `/catalogsearch/result/*` | `/products/` | search is not on the new site |
| `/index.php/<path>` | the row for `/<path>` | Magento's alternative spelling |
| `/customer/account/create*` | `/open-an-account/` | reseller sign-up; checked before the `/customer/*` row |
| `/checkout/*`, `/customer/*`, `/wishlist/*`, `/sales/*` | `/` | cart and accounts are not on the new site (store move is a separate lane) |
| `/Quotation/*` | `/contact/` | the quote page was removed (owner, 17 Dec) |
| `/sitemap.xml`, `/robots.txt` | served by the new site itself | not redirected |

## New pages (built by this repo)

`/`, `/products/`, `/banners/`, `/3m-products/`, `/adhesives/`, `/paper-and-other/`, `/textiles/`, `/rigids/`,
`/displays-and-prints/`, `/hardware-only/`, `/samples/`, `/about/`, `/faq/`, `/artwork-setup/`,
`/reprint-policy/`, `/privacy-policy/`, `/terms-and-conditions/`, `/open-an-account/`, `/contact/`.
