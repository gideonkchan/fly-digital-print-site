#!/usr/bin/env bash
# Runs inside the "app" container. Each step prints counts and pass/fail only, never a customer record.
set -euo pipefail
step() { echo; echo "== $* =="; }
# Runs a command with its output kept out of view, and shows the end of it if the command fails.
# (Some Magento commands print their error to the normal output, which would otherwise be hidden.)
quiet() {
  if ! "$@" > /tmp/kit-cmd.log 2>&1; then
    # Stack-trace and option-list lines are dropped so the message itself fits, and email addresses and the value in a
    # "Duplicate entry" error are masked, so no customer detail is printed.
    echo "This command failed: ${*:1:3}"
    grep -vE '^#[0-9]+ |\[--' /tmp/kit-cmd.log | tail -n 25 \
      | sed -E "s/[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]+/[email]/g; s/(Duplicate entry )'[^']*'/\1'...'/g" || true
    exit 1
  fi
}

step "1/8 Tools (kit version 31 Dec M, crypt key checked first)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq git unzip mariadb-client libicu-dev libxslt1-dev libzip-dev libpng-dev libjpeg-dev libfreetype6-dev >/dev/null
docker-php-ext-configure gd --with-freetype --with-jpeg >/dev/null
# Magento 2.4.8 also requires ext-ftp, which the php image leaves out.
docker-php-ext-install -j4 bcmath ftp intl pdo_mysql soap xsl zip gd sockets >/dev/null
php -r "copy('https://getcomposer.org/installer', 'composer-setup.php');" && php composer-setup.php --quiet && mv composer.phar /usr/local/bin/composer
# The php image has no php.ini, so PHP would stop at 128 MB; Magento's install and move need more.
echo 'memory_limit=-1' > /usr/local/etc/php/conf.d/zz-kit.ini
# Check the crypt key now rather than after an hour of downloads (it is never printed).
php /kit/prepare_config.php --check-key
export COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_MEMORY_LIMIT=-1 COMPOSER_PROCESS_TIMEOUT=3600

step "2/8 Load the Magento 1 export into its own database (read-only copy)"
# The database here has no TLS; newer MariaDB clients insist on it unless told not to.
printf '[client]\nskip-ssl\n' > /root/.my.cnf
for i in $(seq 1 60); do mysqladmin --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" ping --silent && break; [ "$i" = 60 ] && { echo "The database did not answer: stopping"; exit 1; }; sleep 2; done
# A finished load leaves a marker with the export's size (in its own database, so the move tool never
# sees it). Without it (first run, a load that stopped part way, or a new m1.sql), start the copy over.
# The old store has rows its own foreign keys don't allow (Magento 1 ran with checks off), so the load
# runs with foreign key checks off, as the old store did.
# Visitor logs, report events and old sessions are left out (skip_logs.awk) to save disk space; they have little
# value in the new store. The marker is load_done_v2 so a copy loaded before this filter is loaded again.
M1_SIZE=$(stat -c %s /m1.sql)
LOADED=$(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='fdp_kit' AND table_name='load_done_v2'")
[ "$LOADED" = "1" ] && LOADED=$(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM fdp_kit.load_done_v2 WHERE m1_bytes=$M1_SIZE")
if [ "$LOADED" != "1" ]; then
  mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "DROP DATABASE IF EXISTS fdp_kit; DROP DATABASE IF EXISTS magento1; CREATE DATABASE magento1"
  { echo "SET FOREIGN_KEY_CHECKS=0;"; awk -f /kit/skip_logs.awk /m1.sql; echo "SET FOREIGN_KEY_CHECKS=1;"; } \
    | mysql --skip-ssl --max-allowed-packet=512M -h"$DB_HOST" -uroot -p"$DB_PASS" magento1
  mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "DROP DATABASE IF EXISTS fdp_kit; CREATE DATABASE fdp_kit; CREATE TABLE fdp_kit.load_done_v2 (m1_bytes BIGINT, done_at DATETIME); INSERT INTO fdp_kit.load_done_v2 VALUES ($M1_SIZE, NOW())"
fi
echo "Magento 1 tables: $(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento1'")"

step "3/8 Magento 2.4.8 and the move tool 2.4.8.1 (the tool has no 2.4.9 release yet; step 7 upgrades)"
[ -d m2 ] || git clone -q --depth 1 --branch 2.4.8-p5 https://github.com/magento/magento2.git m2
cd m2
composer install --no-dev --no-progress --ignore-platform-req=ext-redis
# no-api: plain git, so GitHub's 60-calls-an-hour limit for visitors without a token doesn't stop it.
composer config repositories.dmt '{"type":"vcs","url":"https://github.com/magento/data-migration-tool","no-api":true}'
composer require --no-progress --update-no-dev --ignore-platform-req=ext-redis magento/data-migration-tool:2.4.8.1 swissup/module-search-mysql-legacy paradoxlabs/authnetcim
# Our two add-ons come in after the move (step 6), so their setup runs on the moved data.
rm -rf app/code/FlyDigital

# A finished move (steps 4 to 6) leaves a marker next to the load marker, so a rerun after a later step
# stops goes straight to step 7. Loading a new export clears it; REDO_MOVE=1 forces the move again.
MOVED=$(mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='fdp_kit' AND table_name='move_done'")
if [ "${REDO_MOVE:-}" = 1 ]; then MOVED=0; fi
# The move also needs the 2.4.8 settings files in the work volume (gone if that volume was removed).
[ -f app/etc/env.php ] && [ -f app/etc/config.php ] || MOVED=0
if [ "$MOVED" = 1 ]; then
  echo; echo "== Steps 4 to 6 already done on this export: going on to step 7 (set REDO_MOVE=1 to redo them) =="
else
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "DROP TABLE IF EXISTS fdp_kit.move_done"
step "4/8 Empty Magento 2 store"
# A rerun keeps Magento's code in the work volume, including the old install's settings file. With it,
# Magento acts as if installed and looks for a website in the new, empty database, so remove it first.
rm -f app/etc/env.php && rm -rf generated/code generated/metadata var/cache var/page_cache var/di
# Empty the database table by table. (Magento's --cleanup-database drops the whole database, which failed
# when the database files were on a Windows folder.)
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "CREATE DATABASE IF NOT EXISTS magento2"
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT CONCAT('DROP ', IF(table_type='VIEW','VIEW','TABLE'), ' IF EXISTS \`', table_name, '\`;') FROM information_schema.tables WHERE table_schema='magento2'" > /tmp/kit-drop.sql
{ echo "SET FOREIGN_KEY_CHECKS=0;"; cat /tmp/kit-drop.sql; } | mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2
echo "Magento 2 database emptied"
quiet php bin/magento setup:install --base-url=http://localhost/ --db-host="$DB_HOST" --db-name=magento2 --db-user=root --db-password="$DB_PASS" \
  --admin-firstname=Move --admin-lastname=Admin --admin-email=move@example.test --admin-user=moveadmin --admin-password="Move$(date +%s)a1" \
  --language=en_US --currency=USD --timezone=America/Los_Angeles --use-rewrites=1 \
  --disable-modules=Magento_Elasticsearch,Magento_Elasticsearch8,Magento_OpenSearch
echo "Magento 2 installed"

step "5/8 Move settings, then data"
rm -f var/migration.log   # a rerun reads only this run's messages
php /kit/prepare_config.php vendor/magento/data-migration-tool "$DB_HOST" "$DB_PASS"
CFG=vendor/magento/data-migration-tool/etc/opensource-to-opensource/fdp-config.xml
php bin/magento migrate:settings -r "$CFG" || true
php /kit/add_ignores.php vendor/magento/data-migration-tool var/migration.log
php bin/magento migrate:settings -r "$CFG"
moved=0
for i in 1 2 3; do
  # The last try uses -a, which passes over old add-on data the tool can't place instead of stopping.
  AUTO=""; [ "$i" = 3 ] && AUTO="-a"
  if php bin/magento migrate:data -r $AUTO "$CFG"; then moved=1; break; fi
  php /kit/add_ignores.php vendor/magento/data-migration-tool var/migration.log
done
[ "$moved" = 1 ] || { echo "The data move failed three times: stopping. Send Claude the last lines above (no customer data is printed)."; exit 1; }

step "6/8 Custom-size settings into our pricing add-on"
mkdir -p app/code && rm -rf app/code/FlyDigital && cp -r /fdp-app/code/FlyDigital app/code/
quiet php bin/magento module:enable FlyDigital_SizePrice FlyDigital_Storefront
# Search without OpenSearch: the MySQL search add-on (the old store's search setting doesn't exist in 2.4).
quiet php bin/magento config:set catalog/search/engine lmysql
quiet php bin/magento setup:upgrade
php /kit/after_move.php "$DB_HOST" "$DB_PASS"
# The old custom-size add-on gave its products its own type ("customsize"), which Magento 2 doesn't know, so it
# leaves them out of every listing. Our pricing add-on works on plain simple products.
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2 -e "UPDATE catalog_product_entity SET type_id='simple' WHERE type_id='customsize'"
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N magento2 < /kit/fix_attributes.sql
# Magento 1's scheduled design changes and CMS pages' own themes name its old theme ("boilerplate/default"),
# which doesn't exist in Magento 2 and stops the page. The Fly theme replaces them.
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2 -e "DELETE FROM design_change; DELETE FROM core_config_data WHERE path='design/theme/ua_regexp'; UPDATE cms_page SET custom_theme=NULL, custom_theme_from=NULL, custom_theme_to=NULL WHERE custom_theme REGEXP '[^0-9]'"
# A copy of the moved store now, so a problem in the upgrade below doesn't cost the whole move.
mkdir -p /out
mysqldump --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" --single-transaction magento2 | gzip > /out/magento2-after-move-2.4.8.sql.gz
echo "Saved private/out/magento2-after-move-2.4.8.sql.gz"
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -e "CREATE TABLE IF NOT EXISTS fdp_kit.move_done (done_at DATETIME); INSERT INTO fdp_kit.move_done VALUES (NOW())"
fi

step "7/8 Upgrade to 2.4.9"
cd /work && [ -d m249 ] || git clone -q --depth 1 --branch 2.4.9 https://github.com/magento/magento2.git m249
cd m249 && composer install --no-dev --no-progress --ignore-platform-req=ext-redis
composer require --no-progress --update-no-dev --ignore-platform-req=ext-redis swissup/module-search-mysql-legacy paradoxlabs/authnetcim
mkdir -p app/code && rm -rf app/code/FlyDigital && cp -r /fdp-app/code/FlyDigital app/code/ && cp ../m2/app/etc/env.php ../m2/app/etc/config.php app/etc/
# 2.4.9's FedEx update reads these two settings as text; the old store has them saved as NULL ("none
# selected"), which stops the upgrade. An empty text keeps "none selected" and lets the update run.
mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" magento2 -e "UPDATE core_config_data SET value='' WHERE path IN ('carriers/fedex/allowed_methods','carriers/fedex/free_method') AND value IS NULL"
quiet php bin/magento setup:upgrade && quiet php bin/magento indexer:reindex
echo "Upgraded to $(php bin/magento --version)"

step "8/8 Counts and the result file"
q() { mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "$1"; }
echo "Customers  M1 $(q 'SELECT COUNT(*) FROM magento1.customer_entity')  M2 $(q 'SELECT COUNT(*) FROM magento2.customer_entity')"
echo "Orders     M1 $(q 'SELECT COUNT(*) FROM magento1.sales_flat_order')  M2 $(q 'SELECT COUNT(*) FROM magento2.sales_order')"
echo "Products   M1 $(q 'SELECT COUNT(*) FROM magento1.catalog_product_entity')  M2 $(q 'SELECT COUNT(*) FROM magento2.catalog_product_entity')"
echo "Options    M1 $(q 'SELECT COUNT(*) FROM magento1.catalog_product_option')  M2 $(q 'SELECT COUNT(*) FROM magento2.catalog_product_option')"
mkdir -p /out
mysqldump --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" --single-transaction magento2 | gzip > /out/magento2-moved.sql.gz
echo "Done: private/out/magento2-moved.sql.gz (real data: keep it on this computer)"
