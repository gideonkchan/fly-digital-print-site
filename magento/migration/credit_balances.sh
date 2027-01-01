#!/usr/bin/env bash
# Store credit balances from the old store, as a file for the new store's store credit add-on.
# Run on the laptop, in magento/migration, after a finished move (the old database must still be loaded):
#   docker compose run --rm --entrypoint bash app /kit/credit_balances.sh
# Writes private/out/store-credit-balances.csv (customer emails and balances: keep it private, like the
# other files in private/out). It prints only the count and the total.
# The old store (Magestore Customer Credit) keeps each customer's balance in the customer attribute credit_value.
# Columns follow Mirasvit Store Credit's transaction import: transaction_id (a counter), customer_email, updated_at,
# balance_delta, balance_amount, action (refill), message, is_notified (0), website_id (the website code). Check them against the add-on's own sample file before importing.
set -euo pipefail
command -v mysql >/dev/null || { export DEBIAN_FRONTEND=noninteractive; apt-get update -qq >/dev/null && apt-get install -y -qq mariadb-client >/dev/null; }
for i in $(seq 1 60); do mysqladmin --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" ping --silent 2>/dev/null && break; [ "$i" = 60 ] && { echo "The database did not answer: stopping"; exit 1; }; sleep 2; done
q() { mysql --skip-ssl -h"$DB_HOST" -uroot -p"$DB_PASS" -N -B -e "$1"; }

TYPE=$(q "SELECT a.backend_type FROM magento1.eav_attribute a JOIN magento1.eav_entity_type t ON t.entity_type_id=a.entity_type_id WHERE t.entity_type_code='customer' AND a.attribute_code='credit_value'")
[ -n "$TYPE" ] || { echo "The old store has no credit_value customer attribute: nothing to do"; exit 1; }
[ "$TYPE" = static ] && { echo "credit_value is a static column here, which this script doesn't expect: stopping"; exit 1; }

SQL="SELECT c.email, ROUND(CAST(v.value AS DECIMAL(12,4)), 2) AS bal, COALESCE(w.code, 'base') AS site
  FROM magento1.customer_entity c
  JOIN magento1.customer_entity_${TYPE} v ON v.entity_id=c.entity_id
  JOIN magento1.eav_attribute a ON a.attribute_id=v.attribute_id AND a.attribute_code='credit_value'
  JOIN magento1.eav_entity_type t ON t.entity_type_id=a.entity_type_id AND t.entity_type_code='customer'
  LEFT JOIN magento2.store_website w ON w.website_id=c.website_id
  WHERE ROUND(CAST(v.value AS DECIMAL(12,4)), 2) > 0
  ORDER BY c.entity_id"

OUT=/out/store-credit-balances.csv
NOW=$(date -u "+%Y-%m-%d %H:%M:%S")
umask 077
{
  echo "transaction_id,customer_email,updated_at,balance_delta,balance_amount,action,message,is_notified,website_id"
  q "$SQL" | awk -F'\t' -v now="$NOW" '{ gsub(/"/, "\"\"", $1); printf "%d,\"%s\",%s,%s,%s,refill,\"Balance moved from the old store\",0,%s\n", NR, $1, now, $2, $2, $3 }'
} > "$OUT.part"
mv -f "$OUT.part" "$OUT"

N=$(($(wc -l < "$OUT") - 1))
TOTAL=$(q "SELECT COALESCE(ROUND(SUM(bal), 2), 0) FROM ($SQL) x")
MISSING=$(q "SELECT COUNT(*) FROM ($SQL) x LEFT JOIN magento2.customer_entity m ON m.email = x.email WHERE m.entity_id IS NULL")
echo "Done: private/out/store-credit-balances.csv"
echo "Customers with a balance: $N   Total: $TOTAL   Not found in the new store by email: $MISSING"
echo "Send Claude only that last line."
