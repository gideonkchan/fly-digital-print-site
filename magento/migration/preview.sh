#!/usr/bin/env bash
# Preview: opens the moved 2.4.9 store with the Fly theme at http://localhost:8080/ on this computer only.
# Runs in the "fpm" container after a finished move. It changes the moved database in Docker (web address,
# theme, home page, email off); the saved copy in private/out stays as it was.
set -euo pipefail
cd /work/m249 2>/dev/null && [ -f app/etc/env.php ] || { echo "No moved store yet: run the move first (docker compose up --abort-on-container-exit)"; exit 1; }

echo "== Preview 1/3: PHP's tools (a few minutes) =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq mariadb-client libicu-dev libxslt1-dev libzip-dev libpng-dev libjpeg-dev libfreetype6-dev >/dev/null
docker-php-ext-configure gd --with-freetype --with-jpeg >/dev/null
docker-php-ext-install -j4 bcmath ftp intl pdo_mysql soap xsl zip gd sockets >/dev/null
printf 'memory_limit=2G\nmax_execution_time=1800\n' > /usr/local/etc/php/conf.d/zz-kit.ini
printf '[client]\nskip-ssl\n' > /root/.my.cnf
sql() { mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2 -e "$1"; }

echo "== Preview 2/3: web address, theme, home page =="
rm -rf app/code/FlyDigital app/design/frontend/FlyDigital && mkdir -p app/design/frontend
cp -r /fdp-app/code/FlyDigital app/code/ && cp -r /fdp-app/design/frontend/FlyDigital app/design/frontend/
# The old store's web addresses and cookie domain point at flydigitalprint.com; the preview uses localhost.
sql "DELETE FROM core_config_data WHERE path IN ('web/unsecure/base_url','web/secure/base_url','web/unsecure/base_link_url','web/secure/base_link_url','web/unsecure/base_static_url','web/secure/base_static_url','web/unsecure/base_media_url','web/secure/base_media_url','web/cookie/cookie_domain','web/cookie/cookie_path','web/secure/use_in_frontend','web/secure/use_in_adminhtml','web/url/redirect_to_base')"
php bin/magento config:set web/unsecure/base_url http://localhost:8080/ >/dev/null
php bin/magento config:set web/secure/base_url http://localhost:8080/ >/dev/null
# Real customers are in this copy: Magento sends no email at all from the preview.
php bin/magento config:set system/smtp/disable 1 >/dev/null
php bin/magento deploy:mode:set developer --skip-compilation >/dev/null
php bin/magento setup:upgrade >/dev/null
MAGENTO_ROOT=/work/m249 SITE_JSON=/fdp-src/site.json php /fdp-tools/setup_store.php
php bin/magento cache:flush >/dev/null
chown -R www-data:www-data var generated pub/static pub/media

echo "== Preview 3/3: open http://localhost:8080/ in your browser (pages build slowly the first time) =="
echo "Prices show only when signed in: use Create an Account with made-up details. Stop with Ctrl+C."
exec php-fpm
