#!/usr/bin/env bash
# Preview: opens the moved 2.4.9 store with the Fly theme at http://localhost:8080/ on this computer only.
# Runs in the "fpm" container, which has no internet (see docker-compose.yml), after a finished move.
# The test server (magento/server) runs this same script with BASE_URL set to its own address.
# It changes the moved database in Docker (web address, theme, home page, email and payments off); the
# saved copy in private/out stays as it was, and the next move run redoes the move instead of reusing this.
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080/}"
BASE_URL="${BASE_URL%/}/"
LAPTOP=0; [ "$BASE_URL" = "http://localhost:8080/" ] && LAPTOP=1
if [ "$LAPTOP" = 1 ]; then NO_STORE="run the move first (docker compose up --abort-on-container-exit)"; else NO_STORE="load it first (bash setup.sh)"; fi
cd /work/m249 2>/dev/null && [ -f app/etc/env.php ] || { echo "No moved store yet: $NO_STORE"; exit 1; }
for i in $(seq 1 60); do mysqladmin --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" ping --silent && break; [ "$i" = 60 ] && { echo "The database did not answer: stopping"; exit 1; }; sleep 2; done
sql() { mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2 -e "$1"; }
cfg() { sql "DELETE FROM core_config_data WHERE path='$1'"; php bin/magento config:set "$1" "$2" >/dev/null; }

echo "== Preview 1/2: web address, no email, no payments, theme, home page =="
# The next move run starts the move over, so the saved copy never holds these preview changes.
# (Only where the move ran: the test server has no fdp_kit database.)
HAS_KIT=$(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='fdp_kit'")
[ "$HAS_KIT" = 0 ] || mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "DROP TABLE IF EXISTS fdp_kit.move_done"
rm -rf app/code/FlyDigital app/design/frontend/FlyDigital && mkdir -p app/design/frontend
cp -r /fdp-app/code/FlyDigital app/code/ && cp -r /fdp-app/design/frontend/FlyDigital app/design/frontend/
# The old store's web addresses, cookie domain and admin address point at flydigitalprint.com.
sql "DELETE FROM core_config_data WHERE path IN ('web/unsecure/base_url','web/secure/base_url','web/unsecure/base_link_url','web/secure/base_link_url','web/unsecure/base_static_url','web/secure/base_static_url','web/unsecure/base_media_url','web/secure/base_media_url','web/cookie/cookie_domain','web/cookie/cookie_path','web/secure/use_in_frontend','web/secure/use_in_adminhtml','web/url/redirect_to_base','admin/url/use_custom','admin/url/custom','admin/url/use_custom_path','admin/url/custom_path')"
php bin/magento config:set web/unsecure/base_url "$BASE_URL" >/dev/null
php bin/magento config:set web/secure/base_url "$BASE_URL" >/dev/null
# Real customers are in this copy: no email at any scope, no live payment or shipping-rate services,
# no extra scripts in the page head, and new test accounts work without an emailed confirmation.
cfg system/smtp/disable 1
sql "UPDATE core_config_data SET value='0' WHERE path LIKE 'payment/%/active' OR path LIKE 'carriers/%/active'"
cfg payment/checkmo/active 1
cfg carriers/flatrate/active 1
sql "DELETE FROM core_config_data WHERE path='design/head/includes'"
cfg customer/create_account/confirm 0
# A test copy: every page asks search engines not to list it.
sql "DELETE FROM core_config_data WHERE path='design/search_engine_robots/default_robots'; INSERT INTO core_config_data (scope, scope_id, path, value) VALUES ('default', 0, 'design/search_engine_robots/default_robots', 'NOINDEX,NOFOLLOW')"
# Narrower (website or store) rows would override the theme, home page and titles set below.
sql "DELETE FROM core_config_data WHERE scope<>'default' AND path IN ('design/theme/theme_id','web/default/cms_home_page','design/head/default_title','design/head/title_suffix')"
# Custom-size products with the old add-on's own type (also switched by the move from now on): Magento 2 skips them.
sql "UPDATE catalog_product_entity SET type_id='simple' WHERE type_id='customsize'"
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N magento2 < /kit/fix_attributes.sql
# Old-theme leftovers (also removed by the move from now on): they stop every page.
sql "DELETE FROM design_change; DELETE FROM core_config_data WHERE path='design/theme/ua_regexp'; UPDATE cms_page SET custom_theme=NULL, custom_theme_from=NULL, custom_theme_to=NULL WHERE custom_theme REGEXP '[^0-9]'"
php bin/magento deploy:mode:set developer --skip-compilation >/dev/null
php bin/magento setup:upgrade >/dev/null
MAGENTO_ROOT=/work/m249 SITE_JSON=/fdp-src/site.json php /fdp-tools/setup_store.php
php bin/magento indexer:reindex >/dev/null
# Full-page cache off: with it on, Magento tells the browser to keep each page for a day, so a restart with
# new theme files still shows the old pages in the browser.
php bin/magento cache:disable full_page >/dev/null
php bin/magento cache:flush >/dev/null
ADMIN_URI=$(php bin/magento info:adminuri | sed -n 's/^Admin URI: //p')
chown -R www-data:www-data var generated pub/static pub/media app/etc

echo "== Preview 2/2: open $BASE_URL in your browser (pages build slowly the first time) =="
if [ "$LAPTOP" = 1 ]; then STOP=" Stop with Ctrl+C."; else STOP=""; fi
echo "Prices show only when signed in: use Create an Account with made-up details.$STOP"
echo "Admin: make your own account with: docker compose exec -u www-data fpm php /work/m249/bin/magento admin:user:create"
echo "then open ${BASE_URL%/}$ADMIN_URI"
exec php-fpm
