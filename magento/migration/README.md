# Moving the current store from Magento 1 to the new Magento 2.4.9 store

Everything here runs on the owner's computer. The Magento 1 database export and the moved store stay in `magento/migration/private/`, which git ignores; nothing real goes to GitHub, a chat or anywhere else. The run prints counts and pass/fail only.

What moves: products with every option and its price rule, descriptions and pictures' records, categories, customers with their current passwords (Magento 2 accepts Magento 1 password hashes and upgrades them at the first sign-in), addresses, orders, invoices, shipments and refunds. Store credit and reward points are add-ons with no place in plain Magento 2; their tables are skipped and moved later into whichever Magento 2 add-on is chosen (balances are counted in `docs/migration/design.md` §2.1).

## Before you start (owner's steps)

1. **Docker Desktop** installed and running.
2. **This folder** on your computer: download `main` of `gideonkchan/fly-digital-print-site` (Code > Download ZIP) and unzip it to a folder of its own such as `C:\fdp`, not Downloads, because Windows' Disk Cleanup can empty the Downloads folder. Keep the folder name `migration`, since Docker names the kit's saved volume after it.
3. **Disk space:** about 25 GB free on C:. Docker keeps its own data there wherever the kit is: Magento's code (volume `migration_work`) and both databases (volume `migration_dbdata`). The kit's `private` folder holds the export and the saved copies in `private/out`. The run stops in the middle if the disk fills up. Older versions of the kit kept the databases in `private/db`; delete that folder if it's there, since it holds several GB.
4. **The Magento 1 database export** (needs your yes; it now includes customers' password hashes so they keep their passwords): in the hosting control panel open phpMyAdmin, pick the live store database, Export > Quick > SQL, and save the file as `magento/migration/private/m1.sql`.
5. **The Magento 1 crypt key** (a secret; never paste it in a chat): in the control panel's File Manager open `app/etc/local.xml`, copy the text between `<key><![CDATA[` and `]]></key>`, and save it alone in `magento/migration/private/crypt_key.txt`. The move tool won't start without it, so the kit checks for it first and stops at step 1 with a clear message if it's missing.
6. **The Magento 1 version** is 1.9.2.0 (read from `app/Mage.php` on his server on 20 Dec; his admin footer shows Caldera's name instead). It's set in `docker-compose.yml` as `M1_VERSION`.

## Run it

In a terminal, in `magento/migration`:

    docker compose up --abort-on-container-exit

It takes an hour or more. If it stops after the data move (step 7 or 8), a rerun skips steps 4 to 6 and picks up at step 7; to redo the move anyway, run `$env:REDO_MOVE=1` in PowerShell before starting it, and `Remove-Item Env:REDO_MOVE` afterwards so later runs don't redo it too. When it ends, the last lines show counts side by side, like `Customers  M1 2734  M2 2734`, and the moved store is saved as `private/out/magento2-moved.sql.gz`. Magento's own code is kept in a Docker volume named `migration_work`, because unpacking it onto a Windows folder is too slow; `docker volume rm migration_work migration_dbdata` frees that space when the move is done (the second one holds both databases). Send Claude only those count lines.

## Preview the moved store

After a finished move, in the same folder:

    docker compose up fpm web

The first time it builds PHP for the preview, a few minutes. When it prints "Preview 2/2", open http://localhost:8080/ in your browser. It only answers on this computer, and the preview has no internet connection, so it can't email anyone or reach a payment service. Pages build slowly the first time. Prices show only to signed-in customers, so use Create an Account with made-up details; checkout offers only "Check / Money order". It changes the moved database inside Docker (web address, theme, home page, payments and email off). The saved copy in `private/out` stays as it was, and the next move run starts the move over rather than reuse the previewed database. For the admin, make your own account with `docker compose exec -u www-data fpm php /work/m249/bin/magento admin:user:create` (it asks for a user name and password) and open the admin address the preview prints. Product pictures are files on the old server, not in the database: `docker compose run --rm media` copies them from the current site's public picture addresses (it only reads the site, a tenth of a second apart, stops if the site pushes back, and can be run again). Then, with the preview running, clear Magento's caches with `docker compose exec -u www-data fpm php /work/m249/bin/magento cache:flush` and reload the page. Stop it with Ctrl+C, then `docker compose --profile preview down`.

## Copy the moved store to the test server

The test server (the rented Linode; steps in `magento/server/README.md`) runs the same moved store. To pack it, in PowerShell in this folder, after a finished move:

    docker compose run --rm --entrypoint bash app /kit/export_for_server.sh

It starts the database if it isn't running, waits for it, and writes two files into `private\out`: `store.sql.gz` (the moved database) and `m249.tgz` (the store's code, settings and pictures, without caches and logs, which the server makes again). It prints their sizes at the end. The files are written inside Docker, so nothing passes through a PowerShell redirect (which would break them).

**These two files hold customer data and the store's secret key** (`app/etc/env.php` is inside `m249.tgz`, because the store can't read its saved settings without it). Copy them only to your own server, with `scp`, never by email or any upload site. Windows has `scp` built in:

    scp private\out\store.sql.gz private\out\m249.tgz root@SERVER_IP:/opt/fdp/incoming/

(`SERVER_IP` is the Linode's IP address; `/opt/fdp/incoming` is made by the server's `install_docker.sh`.)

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

## Store credit balances

The old store's store credit balances (Magestore Customer Credit) don't move with the rest. To make a file of them for the new store's store credit add-on, in PowerShell in this folder, after a finished move:

    docker compose run --rm --entrypoint bash app /kit/credit_balances.sh

It writes `private\out\store-credit-balances.csv` (customer emails and balances: keep it private like the other files there) and prints one line with the count and total. Send Claude only that line. The file is loaded into the add-on's import page once the add-on is installed.
