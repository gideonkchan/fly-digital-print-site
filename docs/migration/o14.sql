-- O14: read-only checks on the live store's database, run one at a time in phpMyAdmin's SQL tab.
-- Every query is a SELECT and returns counts, sums, column names or shop settings only: never a customer's own row.
-- MariaDB 10.1 has no window functions, so "latest per customer" uses a MAX(id) subquery.
-- "Latest" means the highest transaction_id (ids only grow); Q3e checks that it agrees with transaction_time.

-- Q1. Credit and points columns on orders, order lines, invoices and refunds (names only).
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('sales_flat_order', 'sales_flat_order_item', 'sales_flat_invoice', 'sales_flat_creditmemo')
  AND (COLUMN_NAME LIKE '%credit%' OR COLUMN_NAME LIKE '%reward%')
ORDER BY TABLE_NAME, COLUMN_NAME;

-- Q1b. For EACH decimal or int column Q1 lists on sales_flat_order, how many orders in the last 24 months use it.
--      Replace <col> with the column name and run once per column.
SELECT '<col>' AS col, COUNT(*) AS orders_nonzero, SUM(<col>) AS total
FROM sales_flat_order WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 MONTH) AND IFNULL(<col>, 0) <> 0;

-- Q2. Customer attributes about credit or points (names only).
SELECT a.attribute_id, a.attribute_code, a.backend_type FROM eav_attribute a
JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
WHERE t.entity_type_code = 'customer' AND (a.attribute_code LIKE '%credit%' OR a.attribute_code LIKE '%point%');

-- Q2b. For EACH attribute Q2 lists with backend_type decimal or int: replace <type> and <id>.
SELECT <id> AS attribute_id, COUNT(*) AS customers_nonzero, SUM(value) AS total, MAX(value) AS largest
FROM customer_entity_<type> WHERE attribute_id = <id> AND IFNULL(value, 0) <> 0;

-- Q3a. Each customer's latest credit_transaction row: the end_balance figures.
SELECT COUNT(*) AS customers, SUM(t.end_balance > 0) AS above_zero, SUM(t.end_balance) AS total,
       MAX(t.end_balance) AS largest, SUM(t.end_balance > 15000) AS above_15000, SUM(t.end_balance > 1000) AS above_1000
FROM credit_transaction t
JOIN (SELECT customer_id, MAX(transaction_id) AS last_id FROM credit_transaction WHERE customer_id IS NOT NULL GROUP BY customer_id) l ON l.last_id = t.transaction_id;

-- Q3b. Customers whose latest end_balance differs from the sum of their amount_credit.
SELECT COUNT(*) AS customers_differ
FROM credit_transaction t
JOIN (SELECT customer_id, MAX(transaction_id) AS last_id, SUM(amount_credit) AS summed FROM credit_transaction WHERE customer_id IS NOT NULL GROUP BY customer_id) l
  ON l.last_id = t.transaction_id
WHERE ABS(t.end_balance - l.summed) > 0.005;

-- Q3c. The ledger by transaction type.
SELECT type_transaction_id, COUNT(*) AS n, SUM(amount_credit) AS amount, SUM(spent_credit) AS spent, SUM(received_credit) AS received,
       MIN(transaction_time) AS first_at, MAX(transaction_time) AS last_at
FROM credit_transaction GROUP BY type_transaction_id;

-- Q3d. How the latest balances spread, in bands (counts only).
SELECT SUM(t.end_balance <= 0) AS zero_or_less, SUM(t.end_balance > 0 AND t.end_balance <= 100) AS up_to_100,
       SUM(t.end_balance > 100 AND t.end_balance <= 1000) AS up_to_1000, SUM(t.end_balance > 1000 AND t.end_balance <= 15000) AS up_to_15000,
       SUM(t.end_balance > 15000) AS above_15000
FROM credit_transaction t
JOIN (SELECT customer_id, MAX(transaction_id) AS last_id FROM credit_transaction WHERE customer_id IS NOT NULL GROUP BY customer_id) l ON l.last_id = t.transaction_id;

-- Q3f. Ledger rows with no customer (counted on their own; the other Q3 queries leave them out).
SELECT COUNT(*) AS rows_without_customer, SUM(amount_credit) AS amount FROM credit_transaction WHERE customer_id IS NULL;

-- Q3e. Customers whose highest-id row is not also their latest by time (should be 0).
SELECT COUNT(*) AS customers_out_of_order
FROM credit_transaction t
JOIN (SELECT customer_id, MAX(transaction_id) AS last_id, MAX(transaction_time) AS last_time FROM credit_transaction WHERE customer_id IS NOT NULL GROUP BY customer_id) l
  ON l.last_id = t.transaction_id
WHERE t.transaction_time < l.last_time;

-- Q4a. The points rates (shop settings, no customer data).
SELECT rate_id, website_ids, customer_group_ids, direction, points, money, sort_order FROM rewardpoints_rate;

-- Q4b. Are points still earned and spent? Orders in the last 24 months, and the newest order with points.
SELECT COUNT(*) AS orders_24m, SUM(IFNULL(rewardpoints_earn, 0) > 0) AS earned_on, SUM(IFNULL(rewardpoints_spent, 0) > 0) AS spent_on,
       SUM(IFNULL(rewardpoints_base_discount, 0)) AS points_discount_total
FROM sales_flat_order WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 MONTH);
SELECT MAX(created_at) AS newest_order_earning_points FROM sales_flat_order WHERE IFNULL(rewardpoints_earn, 0) > 0;

-- Q4c. The other points tables: when their purchases happened (assumes order_id holds the order's entity_id;
--      if rows_joined is far below rows_all, it doesn't, and the dates don't count).
SELECT COUNT(*) AS rows_all, SUM(order_id IS NULL) AS no_order FROM m_rewards_purchase;
SELECT COUNT(*) AS rows_joined, MIN(o.created_at) AS first_at, MAX(o.created_at) AS last_at
FROM m_rewards_purchase p JOIN sales_flat_order o ON o.entity_id = p.order_id;

-- Q5. Tax classes, and taxed orders in the last 24 months by customer group.
SELECT class_id, class_name, class_type FROM tax_class;
SELECT customer_group_id, COUNT(*) AS orders, SUM(base_tax_amount > 0) AS taxed
FROM sales_flat_order WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 MONTH) GROUP BY customer_group_id;

-- Q6. Hidden tax in the last 24 months (the transform stops on any; design §3).
SELECT SUM(IFNULL(base_hidden_tax_amount, 0) <> 0) AS orders_hidden_tax
FROM sales_flat_order WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 MONTH);
SELECT COUNT(DISTINCT i.order_id) AS orders_with_line_hidden_tax
FROM sales_flat_order_item i JOIN sales_flat_order o ON o.entity_id = i.order_id
WHERE o.created_at >= DATE_SUB(NOW(), INTERVAL 24 MONTH) AND IFNULL(i.base_hidden_tax_amount, 0) <> 0;

-- Q7. Character set of the tables the export reads.
SELECT TABLE_NAME, TABLE_COLLATION FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('customer_entity', 'customer_entity_varchar', 'customer_address_entity_varchar', 'sales_flat_order', 'sales_flat_order_item', 'sales_flat_order_address', 'credit_transaction');
