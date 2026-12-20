# Magento 2.4.9 version of the store

Patrick's two musts (owner, 20 Dec 2026): keep Authorize.net for its next-day payout, and keep the site looking and working like the current Magento 1 site. Shopify adds its own fee on every sale that goes through another payment company, so this folder builds the store on Magento Open Source 2.4.9 instead. It holds only our own code and setup steps; Magento itself comes from Magento's GitHub.

## What is here

- `app/code/FlyDigital/SizePrice`: our Magento add-on for products priced by width x height. Each such product keeps its media rates ($ per sq ft), minimum billed area and area discounts in three product fields (Size Pricing group). The cart price is worked out on the server (`Model/Calculator.php`, the formula in `docs/migration/pricing-formulas.md`); the product page shows the same price as the customer types (`view/frontend/web/js/estimate.js`).
- `tools/import_catalog.php`: makes the 8 categories and the products from the site's catalog (`src/site.json`), with pictures, without prices.
- `tools/load_prices.php`: reads the private price files at run time and writes them into a local database. It prints counts only. Prices never go in this repo.
- `tools/test_cart.php`: adds size-priced items to a cart and checks the cart price against the formula.
- `tools/shot.mjs`: full-page screenshot of a page (needs a Playwright browser).

## Local setup (as done on 20 Dec)

1. PHP 8.3 with bcmath, intl, soap, xsl, gd, zip; MariaDB 10.11; nginx with Magento's `nginx.conf.sample`.
2. `git clone --depth 1 --branch 2.4.9 https://github.com/magento/magento2.git` then `composer install --no-dev --ignore-platform-req=ext-redis`.
3. `composer require swissup/module-search-mysql-legacy paradoxlabs/authnetcim` (MySQL search stands in for OpenSearch on a computer that has none; a real host should run OpenSearch).
4. `bin/magento setup:install ... --disable-modules=Magento_Elasticsearch,Magento_Elasticsearch8,Magento_OpenSearch` with no `--search-engine` (the search add-on then takes over).
5. Copy `app/code/FlyDigital` into Magento's `app/code`, then `bin/magento module:enable FlyDigital_SizePrice && bin/magento setup:upgrade`.
6. `php tools/import_catalog.php`, then `php tools/load_prices.php` on a computer that has the private price files.

## Not done yet

- His current look as a Magento theme (waits on screenshots of the current site).
- Media choice names (the private files hold the rates only; they read "Media choice 1, 2..." for now), area discounts, and the add-on options (turnaround, grommets, pole pockets, PDF proof, 6-or-more discount, cutting fee).
- Authorize.net in test mode (needs an Authorize.net sandbox login, entered by the owner in the admin).
- Moving customers (with their passwords), orders and store credit from the Magento 1 database.
