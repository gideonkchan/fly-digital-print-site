#!/usr/bin/env bash
# Loads the moved store onto the test server (see README.md). Run as root, in /opt/fdp/site/magento/server:
#   bash setup.sh                         uses /opt/fdp/incoming/store.sql.gz and /opt/fdp/incoming/m249.tgz
#   bash setup.sh STORE.sql.gz M249.tgz   uses these two files instead
#   FORCE=1 bash setup.sh                 loads them again over a store that is already loaded
# Makes the database password and the site login the first time (kept in ./private, which git ignores).
set -euo pipefail
# The two files' full paths first, since the script then moves to its own folder.
SQL=$(readlink -m "${1:-/opt/fdp/incoming/store.sql.gz}")
TGZ=$(readlink -m "${2:-/opt/fdp/incoming/m249.tgz}")
cd "$(dirname "$(readlink -f "$0")")"
HERE=$(pwd)
say() { echo; echo "== $* =="; }

[ "$(id -u)" = 0 ] || { echo "Please run this as root (log in as root, or put sudo in front)."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker isn't installed yet: run  bash install_docker.sh  first."; exit 1; }
for f in "$SQL" "$TGZ"; do
  [ -f "$f" ] || { echo "Missing $f: copy store.sql.gz and m249.tgz from the laptop first (README step 6)."; exit 1; }
done

say "1/5 Checking the two files (a broken copy stops here)"
gzip -t "$SQL" || { echo "$SQL is damaged or incomplete: copy it again."; exit 1; }
gzip -t "$TGZ" || { echo "$TGZ is damaged or incomplete: copy it again."; exit 1; }
echo "Both files are complete"

say "2/5 Database password and site login"
umask 077
mkdir -p private && chmod 700 private
if [ ! -f private/.env ]; then
  IP="${SERVER_IP:-$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}')}"
  [ -n "$IP" ] || { echo "Can't find this server's address: run it as  SERVER_IP=your.server.ip bash setup.sh"; exit 1; }
  DB_PW=$(openssl rand -hex 24)
  printf 'MARIADB_ROOT_PASSWORD=%s\nDB_PASS=%s\nBASE_URL=http://%s/\n' "$DB_PW" "$DB_PW" "$IP" > private/.env
  echo "Made a new database password (private/.env)"
fi
chmod 600 private/.env
BASE_URL=$(sed -n 's/^BASE_URL=//p' private/.env)
if [ ! -f private/site-login.txt ] || [ ! -f private/htpasswd ]; then
  SITE_PW=$(openssl rand -hex 8)
  printf 'fdp:%s\n' "$(printf '%s\n' "$SITE_PW" | openssl passwd -apr1 -stdin)" > private/htpasswd
  chmod 644 private/htpasswd   # the web server reads it; it holds only a scrambled form of the password
  printf 'Address:  %s\nUser:     fdp\nPassword: %s\n' "$BASE_URL" "$SITE_PW" > private/site-login.txt
  chmod 600 private/site-login.txt
  echo
  echo "  The login for the test site (also saved in private/site-login.txt):"
  echo "    Address:  $BASE_URL"
  echo "    User:     fdp"
  echo "    Password: $SITE_PW"
  echo "  Keep it to the people testing the store."
else
  echo "Site login already made (see it with: cat private/site-login.txt)"
fi

say "3/5 PHP for the store (built once, a few minutes the first time) and the database"
docker compose build --quiet fpm
docker compose up -d db
# Over the network address, so it waits past MariaDB's first-start set-up (which runs without networking).
dbq() { docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -h127.0.0.1 -uroot "$@"' sh "$@"; }
for i in $(seq 1 90); do
  dbq -N -e "SELECT 1" >/dev/null 2>&1 && break
  [ "$i" = 90 ] && { echo "The database did not answer: see  docker compose logs db  (if private/ was deleted after an earlier setup, the old database has another password: run  docker compose down -v  and this again)"; exit 1; }
  sleep 2
done
TABLES=$(dbq -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento2'")
if [ "$TABLES" -gt 0 ]; then
  if [ "${FORCE:-}" != 1 ]; then
    echo "A store is already loaded here ($TABLES tables). To replace it with these files (changes made while"
    echo "testing are lost), run:  FORCE=1 bash setup.sh"
    exit 1
  fi
  echo "FORCE=1: replacing the loaded store"
  docker compose stop fpm web >/dev/null 2>&1 || true
  dbq -e "DROP DATABASE magento2; CREATE DATABASE magento2"
fi

say "4/5 Loading the database (several minutes)"
gunzip -c "$SQL" \
  | docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -h127.0.0.1 -uroot --max-allowed-packet=512M magento2' \
  || { echo "The database load stopped part way. Fix what the message above says, then run:  FORCE=1 bash setup.sh"; exit 1; }
echo "Loaded: $(dbq -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='magento2'") tables," \
  "$(dbq -N -e 'SELECT COUNT(*) FROM magento2.catalog_product_entity') products," \
  "$(dbq -N -e 'SELECT COUNT(*) FROM magento2.customer_entity') customers"

say "5/5 Unpacking the store files"
# In a throwaway container with the store's work volume; the settings file is pointed at this server's database
# and the files are handed to the web user (www-data, uid 33 in the PHP image).
docker compose run --rm --no-deps -T \
  -v "$TGZ:/in/m249.tgz:ro" -v "$HERE/fix_env.php:/in/fix_env.php:ro" \
  --entrypoint bash fpm -c 'set -e
    rm -rf /work/m249
    tar -xzf /in/m249.tgz -C /work
    mkdir -p /work/m249/var /work/m249/generated /work/m249/pub/static
    php /in/fix_env.php /work/m249/app/etc/env.php
    chown -R 33:33 /work/m249'

echo
echo "Done. Start the store with:   docker compose up -d --build"
echo "The first start takes several minutes (watch it with: docker compose logs -f fpm, until \"Preview 2/2\"),"
echo "then open $BASE_URL and sign in with the site login (cat private/site-login.txt)."
