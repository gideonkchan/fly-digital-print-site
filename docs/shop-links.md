# "Order online" links

Each item on the category pages can show an "Order online" link to its product in the online store. The link is hidden until the store has that product.

- **Handle:** the product's short name in the store. An item's own `handle` is used if it has one. Otherwise the handle is the item's name in lower case with dashes. If two items share a name, the second adds its item number, then a count. `npm run build` writes every handle to `dist/shop-handles.json`; the store loader makes its products with exactly these.
- **Showing a link:** add the handle to `shop.live` in `src/site.json` once the loader reports the product created and active. Items not listed keep "Ask for a quote".
- **Safety check:** the build fails if a `live` handle is not an item here, or if two items share a handle.
