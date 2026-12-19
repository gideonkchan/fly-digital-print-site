# "Order online" links

Each item on the category pages can show an "Order online" link to its product in the online store. The link is hidden until the store has that product.

- **Handle:** the product's short name in the store. An item's own `handle` is used if it has one. Otherwise the handle is the item's name in lower case with dashes. The same product listed under several categories (same name and item number) is one store product and shares one handle; a different product with the same name adds its item number, then a count. Handles follow the order of the items, so a rename or a new same-name item can change a later handle: give an item its own `handle` once its product exists in the store. The 74 size-priced items have their own `handle` (18 Dec). `npm run build` writes every handle to `dist/shop-handles.json`; the store loader makes its products with exactly these.
- **Showing a link:** add the handle to `shop.live` in `src/site.json` once the loader reports the product created and active, or, for a product priced by size, once it is Active with its price rule switched on (added by hand; see below). Items not listed show no button (the Get a quote page was removed on 17 Dec).
- **Safety check:** the build fails if a `live` handle is not an item here, or if two items share a handle.

## Making the products in the store

`scripts/migrate/products.mjs` makes one store product per distinct item (193 now, from 218 listings). Run it on the owner's computer like the order move: test store first (`--dry-run` first), then the real store with `--confirm-store`.

1. `npx vite build --ssr src/entry-server.tsx --outDir dist-products`
2. `node scripts/migrate/products.mjs --store midas-print-test --state <folder> --prices <file> --dry-run`, then the same without `--dry-run`.

- Products are made as Draft, published to the Online Store only, with no email sent. A product already in the store is left as it is; one whose publish step failed is published on the next run. Run `authorize.mjs` again if the token was made before 15 Dec: it now asks for the product and sales-channel permissions.
- `--prices` is a private JSON file `{ "<item number>": "12.50" }` from the old store's catalog. Keep it out of the repo. A product with no price is made at 0.00 and tagged `needs-price`; it must not be activated until it has one.
- Products priced by size (the two in `pricing-client.json` and any "Custom Size" item) are left out unless `--include-size-priced` is given; all 74 were made that way on 15 Dec for the pricing app (Price by Formula).
- It writes `created.json` (handle and status) in the state folder. Add only handles that are Active to `shop.live`.

## Pricing and switching on products already made

Products made before their price was known sit at 0.00, tagged `needs-price`, as Drafts. One run fixes them and puts them on sale behind the store password:

`node scripts/migrate/products.mjs --store <store> --state <folder> --prices <file> --regular <file> --size-rates <file> --update-prices --activate --dry-run`, then the same without `--dry-run` (and with `--confirm-store <store>` for a store other than the test store).

- `--update-prices` sets the price and compare-at price on each product's one variant (the variant itself stays) and removes only the `needs-price` tag. A price must be above 0. A price changed in Shopify (anything but 0.00) is left as is and the product is not switched on. Products with size choices are priced by `--update-sizes`; size-priced products are never given a flat price.
- `--activate` reads each product's prices from the store and makes it Active only when they are above 0 and, for a product with one price, match the price file (a product with size choices must have the sizes set from the current files instead). Nothing goes on sale at 0.00. Products priced by size are made only with `--include-size-priced`, and `--activate` never switches them on.
- `created.json` then lists each handle with its status. The Active ones go in `shop.live`, and the site shows "Order online" for them. Use the `created.json` from a run with `--activate`: only that run reads the status of the products it can switch on from the store, and the run never switches on a product priced by size. The 74 products priced by size are not in `created.json` as Active, because the run never switches them on. Their handles went into `shop.live` by hand on 18 Dec, once all 74 were Active with their Price by Formula rule switched on: their product page shows the app's width and height boxes and the app sets the price. Keep them in the list when you add the Active handles from a run. Supersmooth Banner (handle `supersmooth-banner`) was added the same way, by hand, on 18 Dec, once its price rule was made and it was Active. The 118 fixed-price products were set Active in Shopify admin on 19 Dec and their handles added by hand too, read from the store, so `shop.live` now holds all 193. The `created.json` from the 15 Dec runs still lists those 118 as Draft until step 4f is run again, so never rebuild `shop.live` from it.
- To take a product off sale again, set it back to Draft in Shopify admin and remove its handle from `shop.live`. A later run with `--activate` would switch it on again, so leave that flag off after the first run.
