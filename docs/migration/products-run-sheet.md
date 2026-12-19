# Product load: run sheet (test store first)

Who runs it: the owner, on his Windows PC, in PowerShell. Test mode only: steps 4d, 4e and 4f write to Patrick's own store, all behind his store password, and the store takes test payments only. Every product is made as a Draft, published to the Online Store only, behind the store password. Nothing is sent to anyone. The loader prints counts only. Safe to run again.

Decided by the PM on midas #969 (15 Dec): the 74 size-priced products are loaded as Drafts at 0.00 (step 4b) and get their price from the Price by Formula app (all 74 switched on 18 Dec; Patrick keeps the app); their formulas are in `pricing-formulas.md`. Also decided: the 10 quantity-break products stay at their single price and 701-1128 goes to Patrick; Patrick ends the sale prices himself. Size add-ons are built (step 4c). The 1 listing with no price or item number, Supersmooth Banner, loads at 0.00, tagged needs-price. Patrick gave it a per-square-foot rate on 18 Dec, and it now has its own size price rule and is Active, without the tag (18 Dec; see pricing-formulas.md). It still has no item number.

Changed 17 Dec: Patrick no longer sells Heat Transfer Graphics or Window Roller Shades, so the site lists 193 products, not 195, and the counts below are for 193. Both stores still hold the two as Drafts from the 15 Dec runs; the loader leaves them alone and never makes them Active. Deleting them in Shopify waits for the owner's yes.

## Before you start
- The checkout is at `%USERPROFILE%\fly-migration-code\site`, on the commit the session names, which is always on main: `git fetch https://github.com/gideonkchan/fly-digital-print-site main` then `git checkout <commit>`.
- The build tools are installed once with `npm.cmd ci` in that folder. PowerShell often blocks the plain `npm` and `npx` shortcuts ("running scripts is disabled"); `npm.cmd` and `npx.cmd` do the same job with no setting change.
- The price files are in `%USERPROFILE%\fly-migration\private\` and in no repo: `prices.json` (item -> price), `regular.json` (item -> regular price; the old-store notes call it regular-prices.json), `size-rates.json` (the item numbers priced by width x height; the notes call it custom-size-media-rates.json). Make the folder once with `New-Item -ItemType Directory -Force $env:USERPROFILE\fly-migration\private`, copy the files in (Copy-Item or by hand, never with `>`, which saves them as UTF-16), and check with `Get-ChildItem $env:USERPROFILE\fly-migration\private`. `min-area.json` (minimum billed square feet) is kept there too; the loader doesn't read it, the pricing app setup does.
- Store: `midas-print-test` (the test store). A real store name needs `--confirm-store <name>` and the owner's yes in chat.

## 1. Sign in again (16 permissions)
The migration app's two values are set in this PowerShell window (`$env:SHOPIFY_DEV_CLIENT_ID` and `$env:SHOPIFY_DEV_CLIENT_SECRET`); they are typed here only, the secret hidden, and never pasted anywhere else. Paste these lines one at a time: a prompt takes the next pasted line as its answer. Without them the script stops with `FAIL: store, client id, client secret and out are required`.

    cd $env:USERPROFILE\fly-migration-code\site
    $env:SHOPIFY_DEV_CLIENT_ID = Read-Host "Migration app client ID"
    $s = Read-Host "Migration app client secret" -AsSecureString
    $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); $env:SHOPIFY_DEV_CLIENT_SECRET = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)
    node scripts\migrate\authorize.mjs --store midas-print-test --out $env:USERPROFILE\fly-migration\state\midas-print-test.token.json
    Remove-Item Env:SHOPIFY_DEV_CLIENT_SECRET -ErrorAction SilentlyContinue; Remove-Variable s, b -ErrorAction SilentlyContinue
Open the printed link (it holds the app's public id, no secret) signed in as the store owner and approve. Expect: `Saved a token for midas-print-test (N scopes) to the file you named.` and no `NOT GRANTED:` line. N can be below 16: Shopify reports only the write permission where it grants both read and write; the script checks all 16 itself.

## 2. Build the item list
    npx.cmd vite build --ssr src/entry-server.tsx --outDir dist-products
Run it again before every load. Expect: the build finishes, `dist-products\entry-server.js` exists.

## 3. Practice run (changes nothing)
    node scripts\migrate\products.mjs --store midas-print-test --state $env:USERPROFILE\fly-migration\state --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --dry-run
Expect these lines: `products in the site: 193`, `would make: 119`, `left out: priced by size (needs the pricing app): 74`, `no price yet (made at 0.00, tagged needs-price): 1`. A different count means stop and send the output back.

## 4. The real run on the test store
Same command without `--dry-run`, with the saved sign-in added: `--token-file $env:USERPROFILE\fly-migration\state\midas-print-test.token.json`. Expect: `made: 119`, no `failed:` line, `wrote created.json (handles and status)`. Run it a second time: expect `already made (from the saved list): 119` and no `made:` line. Look at the store: 119 Draft products, none on sale to the public.

## 4b. The 74 size-priced products (done on the test store 15 Dec, 17:33Z)
Practice run: the step 3 command with `--include-size-priced` added. It doesn't read what is already in the store, so expect `products in the site: 193`, `would make: 193`, `no price yet (made at 0.00, tagged needs-price): 75`. Real run: the step 4 command with `--include-size-priced` added. Expect `already made (from the saved list): 119`, `made: 74`, `no price yet (made at 0.00, tagged needs-price): 75` (the 74 plus the 1 made in step 4, counted again), no `failed:` line, `wrote created.json (handles and status)`. A run after this, with the flag, expects `already made (from the saved list): 193`, `no price yet …: 75` and no `made:` line; these counts replace step 4's. Without the flag it prints `left out: priced by size` for the 74 instead; nothing in the store changes either way.

## 4c. Size choices for the items sold in fixed sizes
One more private file, `sizes.json`, in the same folder: item number -> a list of `{ "size": name, "add": amount }`, the amount added to the item's price for that size (0 for the base size). It holds 5 items on the site (15 sizes in all). The session gives it in chat as a PowerShell block of this form, which saves it as UTF-8 (paste it whole; the single quotes in `@'` and `'@` keep `"` and `$` as they are, and `'@` must start its own line):

    @'
    { "<item>": [ { "size": "<name>", "add": "0.00" }, ... ] }
    '@ | Set-Content -Encoding UTF8 $env:USERPROFILE\fly-migration\private\sizes.json

Never save it with `>`. Size names use plain `"` for inches and `x`, never curly quotes or `×`, which a PowerShell 5.1 window can turn into `?`.

Practice run (changes nothing):

    node scripts\migrate\products.mjs --store midas-print-test --state $env:USERPROFILE\fly-migration\state --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --include-size-priced --sizes $env:USERPROFILE\fly-migration\private\sizes.json --dry-run

Expect `products in the site: 193`, `no price yet (made at 0.00, tagged needs-price): 75`, `with size choices: 5`, `would make: 193`.

Real run:

    node scripts\migrate\products.mjs --store midas-print-test --state $env:USERPROFILE\fly-migration\state --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --include-size-priced --sizes $env:USERPROFILE\fly-migration\private\sizes.json --update-sizes --token-file $env:USERPROFILE\fly-migration\state\midas-print-test.token.json

Expect `already made (from the saved list): 193`, `no price yet (made at 0.00, tagged needs-price): 75`, `with size choices: 5`, `size choices set: 5`, no `failed:` line, `wrote created.json (handles and status)`. Run it again: expect `size choices already set: 5` and no `size choices set:` line. Without `--update-sizes` it prints `size choices not set (made before; run with --update-sizes): 5` and changes nothing.

It replaces only those 5 products' options and variants; their status and tags stay. Anything changed by hand on those 5 products' variants in Shopify is replaced, including a sale price that was ended by hand (the compare-at price comes back from `regular.json`), so run it before anyone edits them. Today none of the 5 has a regular price.

## 4d. Patrick's store (jk8019-7e), with the owner's yes
The same load on Patrick's own store, all Drafts, behind his store password; done 15 Dec ~20:20Z on the owner's yes. Its own state folder, `state-jk8019-7e-products`, because the saved list is keyed by product handle only: the test store's folder would make the loader skip all 193. Its own token file, from step 1 with `--store jk8019-7e --out $env:USERPROFILE\fly-migration\state\jk8019-7e-products.token.json`, opened signed in as the store's collaborator.

    node scripts\migrate\products.mjs --store jk8019-7e --state $env:USERPROFILE\fly-migration\state-jk8019-7e-products --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --include-size-priced --sizes $env:USERPROFILE\fly-migration\private\sizes.json --dry-run

Expect `products in the site: 193`, `no price yet …: 75`, `with size choices: 5`, `would make: 193`. The real run is the same without `--dry-run`, with `--token-file $env:USERPROFILE\fly-migration\state\jk8019-7e-products.token.json --confirm-store jk8019-7e`: expect `made: 193`, no `failed:` line; run again, `already made (from the saved list): 193`.

## 4e. Categories and pictures (after the products are made)
One collection per category page on the site (its title, description and picture), filled automatically by the category tag each product already has, and each product's picture from the site (its own, else its section's). It reads the product ids from the same `--state` folder as the product load, so use the folder of the store you loaded. Shopify copies each picture from this repository's public files at a fixed commit. The products stay Drafts and the collections are published to the Online Store only; the script stops before any write if the store password is off. A collection with the same handle that someone made by hand is left as it is (`collections: handle taken by another collection (left as is)`). The site has no description for single products, so products get only their picture.

Practice run (changes nothing), on Patrick's store (the test store works the same with its own folder and token):

    node scripts\migrate\catalog-look.mjs --store jk8019-7e --state $env:USERPROFILE\fly-migration\state-jk8019-7e-products --dry-run

Expect `categories in the site: 8`, `products with a picture on the site: 169`, `collections: would make: 8`, `pictures: would add: 169`. On a store already run on 15 Dec (both stores were), expect `collections: already made: 8` and `pictures: already added: 169` instead. A `pictures: product not made yet` line means the folder is not the one the products were loaded with: stop.

Real run:

    node scripts\migrate\catalog-look.mjs --store jk8019-7e --state $env:USERPROFILE\fly-migration\state-jk8019-7e-products --token-file $env:USERPROFILE\fly-migration\state\jk8019-7e-products.token.json --confirm-store jk8019-7e

Expect `collections: made: 8`, `pictures: added: 169`, no `failed` line. On a store already run on 15 Dec (both stores were), expect `collections: already made: 8` and `pictures: already added: 169` instead. Shopify fetches the pictures after the run, so run it again after a minute: expect `collections: already made: 8` and `pictures: already added: 169` (a `pictures: still loading (run again in a minute)` line means wait and run again). A `pictures: Shopify could not load it (send back the output)` line means stop and send the output back. A `collections: handle taken by another collection (left as is)` line means a collection with that name was already made by hand: it is left alone, so send the output back. The run stops before any write with `the store password is off` if the storefront password is off. The 24 products with no picture on the site get none. (The 15 Dec runs counted 171: before 17 Dec, "Blockout Banner - 18oz. Scrim" and "Supersmooth Blockout Banner - 12 oz." took the banner stand's picture, so on both stores those two products show a banner stand. Remove that picture by hand in Shopify admin, on each of the two products, under Media; later runs leave them alone.)

## 4f. Patrick's store: put the priced products on sale behind the password (with the owner's yes)
Done by hand on 19 Dec with the owner's yes: the 118 priced products were set Active in Shopify admin (after a price read found 118 above 0.00), and their handles were added to `shop.live`. Heat Transfer Graphics and Window Roller Shades (no longer sold) stay Draft until they are deleted. Running this step now would print `already Active: 118` and no `set Active` line (it still prints `price set: 113` once, since the 15 Dec load kept no record of prices; nothing changes on the store).

Switches on the 118 products that have a price, so the site's "Order online" button can lead to them. They stay behind the store password and the store takes test payments only, so nobody outside can buy. This run never switches on size-priced products (the pricing app prices them; all 74 were switched on by hand on 18 Dec), and a product someone set to Archived or Unlisted stays as it is. Build the item list first (step 2).

Practice run (changes nothing; it doesn't read the store):

    node scripts\migrate\products.mjs --store jk8019-7e --state $env:USERPROFILE\fly-migration\state-jk8019-7e-products --prices $env:USERPROFILE\fly-migration\private\prices.json --regular $env:USERPROFILE\fly-migration\private\regular.json --size-rates $env:USERPROFILE\fly-migration\private\size-rates.json --include-size-priced --sizes $env:USERPROFILE\fly-migration\private\sizes.json --update-prices --activate --dry-run

Expect `products in the site: 193`, `would make: 193` (the practice run doesn't read the store, so it counts all of them), `could be Active (has a price above 0): 118`, `would get its price (if made before at 0.00): 113`, `no price yet …: 75`, `with size choices: 5`.

Real run: the same without `--dry-run`, with `--token-file $env:USERPROFILE\fly-migration\state\jk8019-7e-products.token.json --confirm-store jk8019-7e`. Expect `already made (from the saved list): 193`, `no price yet …: 75`, `with size choices: 5`, `size choices already set: 5`, `price set: 113` (the 15 Dec load kept no record of prices, so the same prices are written once more; nothing changes on the store), `set Active: 118`, no line with `failed` or `run again`, `wrote created.json (handles and status)`. Run it again: expect `price already set: 113`, `already Active: 118`, and no `price set` or `set Active` line.

A price someone changed in Shopify (anything but 0.00) is never written over. (This covers the 113 products with one price; the run doesn't compare the store's prices for the 5 with size choices, so leave their prices alone before this run.) Such a product prints `price changed in Shopify (left as is)` and is not switched on; if it was already on sale it prints `Active with another price (left out of the site list)` and stays on sale, but the site won't link to it. The first line also shows when the price file changed since step 4d (the store still has the old price). Either line means: send the output back. So does `size choices not set (made before; run with --update-sizes)`, which means the price, regular-price or size file changed for one of the 5 with size choices since step 4d, and `left Draft (price not on the store yet)`, which comes with `price changed in Shopify` or `size choices not set`, or with any other price problem (on a product that was already on sale, these come with `Active with another price` instead). The 74 size-priced products switched on by hand (first the five for the price demo: the banner 101-1001, the coroplast 601-1022 and the 3M films 201-1028, 201-1030 and 201-1032; then the other 69 on 18 Dec) are not the 5 with size choices: they are priced by width and height, so this run doesn't touch them or count them as Active.

Then copy the Active handles (public product names, no prices) and paste them back in chat; they are added to the site's `shop.live` list, next to the 74 size-priced handles and Supersmooth Banner's, already there (this run doesn't list those as Active):

    ((Get-Content -Raw -Encoding UTF8 $env:USERPROFILE\fly-migration\state-jk8019-7e-products\created.json | ConvertFrom-Json) | Where-Object { $_.status -eq 'ACTIVE' }).handle -join ',' | Set-Clipboard

## 5. Send back
Paste the printed counts only. Never send the price files or the token file.

## Stops
- A count differs from the expected one.
- A `failed:`, `size choices failed:` or `publish failed (run again)` line appears (run it once more; if it stays, send the output back). A `size choices left out (no price for the item):` line, or the run stopping with a long error, means stop and send the output back.
- The sign-in asks for a store other than midas-print-test (or jk8019-7e in 4d, 4e and 4f).
- A price file line: `no file at that path` (the file is missing or named differently), `the file could not be opened` (a folder, or no permission), `the file is saved as UTF-16; save it as UTF-8`, `the file is not UTF-8; save it as UTF-8`, `the file could not be read as JSON`, or `the file is not a JSON object`. The same reasons come with `--sizes:` for the sizes file, which can also say `each entry must be a list of { "size": name, "add": amount like 0 or 3.50 }, with no size twice`. The loader never prints the file's text.

