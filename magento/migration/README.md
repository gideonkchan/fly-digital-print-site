# Moving the current store from Magento 1 to the new Magento 2.4.9 store

Everything here runs on the owner's computer. The Magento 1 database export and the moved store stay in `magento/migration/private/`, which git ignores; nothing real goes to GitHub, a chat or anywhere else. The run prints counts and pass/fail only.

What moves: products with every option and its price rule, descriptions and pictures' records, categories, customers with their current passwords (Magento 2 accepts Magento 1 password hashes and upgrades them at the first sign-in), addresses, orders, invoices, shipments and refunds. Store credit and reward points are add-ons with no place in plain Magento 2; their tables are skipped and moved later into whichever Magento 2 add-on is chosen (balances are counted in `docs/migration/design.md` §2.1).

## Before you start (owner's steps)

1. **Docker Desktop** installed and running.
2. **This folder** on your computer: download `main` of `gideonkchan/fly-digital-print-site` (Code > Download ZIP) and unzip it to a folder of its own such as `C:\fdp`, not Downloads, because Windows' Disk Cleanup can empty the Downloads folder. Keep the folder name `migration`, since Docker names the kit's saved volume after it.
3. **Disk space:** about 25 GB free if the kit is on C:, as `C:\fdp` is. That covers Docker's own data, which stays on C: wherever the kit is, plus the kit's `private` folder (the export, both databases in `private/db` and the saved copies in `private/out`, together about 4 times the export's size). With the kit on another drive, that drive needs the `private` share. The run stops in the middle if the disk fills up. Start with an empty `private` folder; don't carry over `private/db` from an earlier copy of the kit, and delete any old copy, since its `private/db` holds several GB.
4. **The Magento 1 database export** (needs your yes; it now includes customers' password hashes so they keep their passwords): in the hosting control panel open phpMyAdmin, pick the live store database, Export > Quick > SQL, and save the file as `magento/migration/private/m1.sql`.
5. **The Magento 1 crypt key** (a secret; never paste it in a chat): in the control panel's File Manager open `app/etc/local.xml`, copy the text between `<key><![CDATA[` and `]]></key>`, and save it alone in `magento/migration/private/crypt_key.txt`. The move tool won't start without it, so the kit checks for it first and stops at step 1 with a clear message if it's missing.
6. **The Magento 1 version** is 1.9.2.0 (read from `app/Mage.php` on his server on 20 Dec; his admin footer shows Caldera's name instead). It's set in `docker-compose.yml` as `M1_VERSION`.

## Run it

In a terminal, in `magento/migration`:

    docker compose up --abort-on-container-exit

It takes an hour or more. When it ends, the last lines show counts side by side, like `Customers  M1 2734  M2 2734`, and the moved store is saved as `private/out/magento2-moved.sql.gz`. Magento's own code is kept in a Docker volume named `migration_work`, because unpacking it onto a Windows folder is too slow; `docker volume rm migration_work` frees that space when the move is done. Send Claude only those count lines.

## What each step does

1. Installs PHP's tools inside the container.
2. Loads `m1.sql` into a database called `magento1` (a copy; the live store is never touched). Rows of visitor logs, report events, old sessions and import batches are left out (`skip_logs.awk`) to save disk space; their tables stay, empty. What this gives up is low value: visitor records, customers' recently viewed and compared products, and the raw report events (views, compares, cart and wishlist adds) behind the reports (the totals already counted are kept).
3. Gets Magento 2.4.8 and Magento's move tool 2.4.8.1 (the tool has no 2.4.9 release yet), plus the MySQL search and Authorize.net add-ons. Our own two add-ons come in at step 6, after the move.
4. Installs an empty Magento 2 store.
5. Moves settings, then data. The first try stops at every Magento 1 add-on table Magento 2 doesn't know; `add_ignores.php` tells the tool to skip those and the step runs again (up to three times).
6. `after_move.php` turns the custom-size add-on's settings into our pricing add-on's: each size-priced product's Media rates, its minimum billed area, add-ons per square foot or per piece, and the PDF proof fee. It prints counts and checks that no unknown price type is left.
7. Upgrades the moved store to Magento 2.4.9.
8. Prints the counts and saves the moved store.

## After the run

- Claude checks the counts, then the moved store is loaded on the new host (to be chosen) with the Fly theme, and checked page by page against the current site before any switch.
- Still to settle: where the area discounts (250 sq ft and up) live in the Magento 1 add-on, and the Magento 2 add-ons for one-step checkout, store credit and reward points.
