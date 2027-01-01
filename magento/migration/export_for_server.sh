#!/usr/bin/env bash
# Packs the moved store for the test server (see "Copy the moved store to the test server" in README.md).
# Runs in the "app" container on the owner's computer, from magento/migration:
#   docker compose run --rm --entrypoint bash app /kit/export_for_server.sh
# Writes two files into private/out: store.sql.gz (the moved database) and m249.tgz (the store's code, settings
# and pictures). Both hold customer data and the store's secret key: they go only to the owner's own server.
# Everything is written inside the container, never through a PowerShell redirect (which breaks binary files).
set -euo pipefail
cd /work/m249 2>/dev/null && [ -f app/etc/env.php ] || { echo "No moved store yet: run the move first (docker compose up --abort-on-container-exit)"; exit 1; }

echo "== Export 1/3: database tools =="
if ! command -v mariadb-dump >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq mariadb-client >/dev/null
fi
for i in $(seq 1 60); do mariadb-admin --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" ping --silent 2>/dev/null && break; [ "$i" = 60 ] && { echo "The database did not answer: stopping"; exit 1; }; sleep 2; done
TABLES=$(mariadb --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento2'")
[ "$TABLES" -gt 0 ] || { echo "The magento2 database is empty: run the move first"; exit 1; }
mkdir -p /out

echo "== Export 2/3: database ($TABLES tables) into private/out/store.sql.gz =="
# Written to a .part file first, so a stopped run never leaves a file that looks finished.
mariadb-dump --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" --single-transaction --routines --max-allowed-packet=512M magento2 \
  | gzip > /out/store.sql.gz.part
mv -f /out/store.sql.gz.part /out/store.sql.gz

echo "== Export 3/3: store files into private/out/m249.tgz (a few minutes) =="
# Caches, logs, sessions and generated files are left out: Magento makes them again on the server.
tar -C /work --anchored \
  --exclude=m249/var/cache --exclude=m249/var/page_cache --exclude=m249/var/view_preprocessed \
  --exclude=m249/var/session --exclude=m249/var/log --exclude=m249/var/report --exclude=m249/var/tmp \
  --exclude=m249/var/backups --exclude=m249/var/export \
  --exclude=m249/generated/code --exclude=m249/generated/metadata \
  --exclude=m249/pub/static/frontend --exclude=m249/pub/static/adminhtml --exclude=m249/pub/static/deployed_version.txt \
  --exclude=m249/pub/media/catalog/product/cache \
  -czf /out/m249.tgz.part m249
mv -f /out/m249.tgz.part /out/m249.tgz

echo
echo "Done. In private/out:"
for f in store.sql.gz m249.tgz; do
  printf '  %-14s %s\n' "$f" "$(numfmt --to=iec --suffix=B "$(stat -c %s "/out/$f")")"
done
echo "They hold customer data and the store's secret key: copy them only to your own server (scp), never by email or upload."
