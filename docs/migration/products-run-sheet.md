# Product load: run sheet (test store first)

Who runs it: the owner, on his Windows PC, in PowerShell. Test mode only. Every product is made as a Draft, published to the Online Store only, behind the store password. Nothing is sent to anyone. The loader prints counts only. Safe to run again.

Not yet decided (so this sheet stops before them): the pricing app for the 74 size-priced products (the PM and CA decide on #969), quantity-break prices (11 products), size add-ons (about 7), the 3 listings with no item number, the sale end dates.

## Before you start
- The checkout is at `%USERPROFILE%\fly-migration-code\site`, on the commit the session names.
- The three price files are in `%USERPROFILE%\fly-migration\private\` and in no repo: `prices.json` (item -> price), `regular.json` (item -> regular price), `size-rates.json` (the item numbers priced by width x height).
- Store: `midas-print-test` (the test store). A real store name needs `--confirm-store <name>` and the owner's yes in chat.

## 1. Sign in again (16 permissions)
The migration app's two values are set in this PowerShell window the same way as for the earlier loads (`$env:SHOPIFY_DEV_CLIENT_ID` and `$env:SHOPIFY_DEV_CLIENT_SECRET`); never paste them anywhere else.

    cd $env:USERPROFILE\fly-migration-code\site
    node scripts\migrate\authorize.mjs --store midas-print-test --out $env:USERPROFILE\fly-migration\state\midas-print-test.token.json
Open the printed link (it holds the app's public id, no secret) signed in as the store owner and approve. Expect: `Saved a token for midas-print-test (N scopes) to the file you named.` and no `NOT GRANTED:` line. N can be below 16: Shopify reports only the write permission where it grants both read and write; the script checks all 16 itself.

## 2. Build the item list
    npx vite build --ssr src/entry-server.tsx --outDir dist-products
Run it again before every load. Expect: the build finishes, `dist-products\entry-server.js` exists.

## 3. Practice run (changes nothing)
    node scripts\migrate\products.mjs --store midas-print-test --state $env:USERPROFILE\fly-migration\state --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --dry-run
Expect these lines: `products in the site: 195`, `would make: 121`, `left out: priced by size (needs the pricing app): 74`, `no price yet (made at 0.00, tagged needs-price): 3`. A different count means stop and send the output back.

## 4. The real run on the test store
Same command without `--dry-run`, with the saved sign-in added: `--token-file $env:USERPROFILE\fly-migration\state\midas-print-test.token.json`. Expect: `made: 121`, no `failed:` line, `wrote created.json (handles and status)`. Run it a second time: expect `already made (from the saved list): 121` and no `made:` line. Look at the store: 121 Draft products, none on sale to the public.

## 5. Send back
Paste the printed counts only. Never send the price files or the token file.

## Stops
- A count differs from the expected one.
- A `failed:` or `publish failed (run again)` line appears (run it once more; if it stays, send the output back).
- The sign-in asks for a store other than midas-print-test.
