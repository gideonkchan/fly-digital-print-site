#!/usr/bin/env bash
# Runs inside the "app" container. Each step prints counts and pass/fail only, never a customer record.
set -euo pipefail
step() { echo; echo "== $* =="; }

step "1/8 Tools (kit version 21 Dec B, imports from /m1.sql in the app)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq git unzip mariadb-client libicu-dev libxslt1-dev libzip-dev libpng-dev libjpeg-dev libfreetype6-dev >/dev/null
docker-php-ext-configure gd --with-freetype --with-jpeg >/dev/null
docker-php-ext-install -j4 bcmath intl pdo_mysql soap xsl zip gd sockets >/dev/null
php -r "copy('https://getcomposer.org/installer', 'composer-setup.php');" && php composer-setup.php --quiet && mv composer.phar /usr/local/bin/composer
export COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_MEMORY_LIMIT=-1

step "2/8 Load the Magento 1 export into its own database (read-only copy)"
# The database here has no TLS; newer MariaDB clients insist on it unless told not to.
printf '[client]\nskip-ssl\n' > /root/.my.cnf
for i in $(seq 1 60); do mysqladmin --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" ping --silent && break; [ "$i" = 60 ] && { echo "The database did not answer: stopping"; exit 1; }; sleep 2; done
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "CREATE DATABASE IF NOT EXISTS magento1"
if [ "$(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento1'")" = "0" ]; then
  mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento1 < /m1.sql
fi
echo "Magento 1 tables: $(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento1'")"

step "3/8 Magento 2.4.8 and the move tool 2.4.8.1 (the tool has no 2.4.9 release yet; step 7 upgrades)"
[ -d m2 ] || git clone -q --depth 1 --branch 2.4.8-p5 https://github.com/magento/magento2.git m2
cd m2
composer install -q --no-dev --ignore-platform-req=ext-redis
composer config repositories.dmt vcs https://github.com/magento/data-migration-tool
composer require -q --update-no-dev --ignore-platform-req=ext-redis magento/data-migration-tool:2.4.8.1 swissup/module-search-mysql-legacy paradoxlabs/authnetcim
mkdir -p app/code && cp -r /fdp-app/code/FlyDigital app/code/

step "4/8 Empty Magento 2 store"
php bin/magento setup:install --base-url=http://localhost/ --db-host="$DB_HOST" --db-name=magento2 --db-user=root --db-password="$DB_PASS" \
  --admin-firstname=Move --admin-lastname=Admin --admin-email=move@example.test --admin-user=moveadmin --admin-password="Move$(date +%s)a1" \
  --language=en_US --currency=USD --timezone=America/Los_Angeles --use-rewrites=1 --cleanup-database \
  --disable-modules=Magento_Elasticsearch,Magento_Elasticsearch8,Magento_OpenSearch >/dev/null
echo "Magento 2 installed"

step "5/8 Move settings, then data"
php /kit/prepare_config.php vendor/magento/data-migration-tool "$DB_HOST" "$DB_PASS"
CFG=vendor/magento/data-migration-tool/etc/opensource-to-opensource/fdp-config.xml
php bin/magento migrate:settings -r "$CFG" || true
php /kit/add_ignores.php vendor/magento/data-migration-tool var/migration.log
php bin/magento migrate:settings -r "$CFG"
moved=0
for i in 1 2 3; do
  if php bin/magento migrate:data -r "$CFG"; then moved=1; break; fi
  php /kit/add_ignores.php vendor/magento/data-migration-tool var/migration.log
done
[ "$moved" = 1 ] || { echo "The data move failed three times: stopping. Send Claude the last lines above (no customer data is printed)."; exit 1; }

step "6/8 Custom-size settings into our pricing add-on"
php bin/magento module:enable FlyDigital_SizePrice FlyDigital_Storefront >/dev/null && php bin/magento setup:upgrade >/dev/null
php /kit/after_move.php "$DB_HOST" "$DB_PASS"

step "7/8 Upgrade to 2.4.9"
cd /work && [ -d m249 ] || git clone -q --depth 1 --branch 2.4.9 https://github.com/magento/magento2.git m249
cd m249 && composer install -q --no-dev --ignore-platform-req=ext-redis
composer require -q --update-no-dev --ignore-platform-req=ext-redis swissup/module-search-mysql-legacy paradoxlabs/authnetcim
mkdir -p app/code && cp -r /fdp-app/code/FlyDigital app/code/ && cp ../m2/app/etc/env.php ../m2/app/etc/config.php app/etc/
php bin/magento setup:upgrade >/dev/null && php bin/magento indexer:reindex >/dev/null
echo "Upgraded to $(php bin/magento --version)"

step "8/8 Counts and the result file"
q() { mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "$1"; }
echo "Customers  M1 $(q 'SELECT COUNT(*) FROM magento1.customer_entity')  M2 $(q 'SELECT COUNT(*) FROM magento2.customer_entity')"
echo "Orders     M1 $(q 'SELECT COUNT(*) FROM magento1.sales_flat_order')  M2 $(q 'SELECT COUNT(*) FROM magento2.sales_order')"
echo "Products   M1 $(q 'SELECT COUNT(*) FROM magento1.catalog_product_entity')  M2 $(q 'SELECT COUNT(*) FROM magento2.catalog_product_entity')"
echo "Options    M1 $(q 'SELECT COUNT(*) FROM magento1.catalog_product_option')  M2 $(q 'SELECT COUNT(*) FROM magento2.catalog_product_option')"
mysqldump --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" --single-transaction magento2 | gzip > /work/magento2-moved.sql.gz
echo "Done: private/work/magento2-moved.sql.gz (real data: keep it on this computer)"
