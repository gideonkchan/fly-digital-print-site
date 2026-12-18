# Moving customers, credit and orders from the old store to Shopify

Status: design, 8 Dec 2026. The scripts it names are in `scripts/migrate/` and pass their tests on made-up data against a simulated store; nothing has run on real data or on a real Shopify store yet.

What moves was decided on 8 Dec:
- **Into Shopify:** every customer (2,734, 2,704 of them in the Wholesale group; §2.1), their company names, every store-credit balance, and the last 24 months of orders as history.
- **As a file the shop keeps:** the full order history since 10 Sep 2014 (54,300 orders on 8 Dec, §2.1).
- **Not moving:** saved cards (each reseller re-enters a card once) and passwords (nobody can move these; customers sign in with a one-time code sent to their email).

## 1. Rules for the data

These hold at every step, in rehearsal and for real.

1. **Real customer data never goes into any repository, issue, pull request, chat log, CI run or screenshot.** This repo holds only code, made-up sample data and this design.
2. **Real data stays on the owner's computer**, in one folder outside every repo (`~/fly-migration/`). The scripts run there. They print counts, totals and pass/fail only, never a name, email, address or order line.
   - The owner starts them himself, or a Claude session attached to his computer runs them.
   - Such a session only starts the scripts and reads `report.txt`. It never opens, lists the contents of, or searches any other file under `~/fly-migration/`, so no real record ever enters its chat log.
3. **The database export is read only.** Nothing is ever written to the old store.
4. **Only the tables in §2 are exported.** Card data, password hashes, admin users, configuration and API keys are not needed, so they are not taken. Where a needed table also holds something sensitive, the transform drops it at once (§3).
5. **The move itself emails nobody.** Imported customers get no invitation, and imported orders send no receipt or shipping email (§4). The only messages to customers are the switch announcement in rule 6 and Patrick's own reward points notice (§6 step 4), both written by the shop.
6. **The owner's explicit yes is needed for each of these steps:** the export, every write to the shop's real Shopify store, sending the history file to the shop, the switch announcement to customers (§7; Patrick sends the reward points notice himself, owner 17 Dec), and deleting the export at the end.

## 2. Source: a read-only export of the old store's database

The admin's own exports can't be used: they have no order lines and no credit balances (read 7 Dec). The source is the store's MySQL database, exported with the hosting control panel's phpMyAdmin. That's a read-only download.

**Tables (Magento 1 names; the live store has no table prefix, §2.1):**

| Area | Tables | Needed for |
|---|---|---|
| Customers | `customer_entity`, `customer_entity_varchar`, `customer_entity_int`, `customer_entity_datetime`, `customer_entity_text`, `customer_entity_decimal` (store credit), `eav_attribute`, `eav_entity_type`, `customer_group`, `tax_class` | name, email, group (wholesale or retail), tax class, created date |
| Addresses | `customer_address_entity` and its `_varchar`, `_int`, `_text` tables, `directory_country_region` | company name, addresses, phone |
| Marketing consent | `newsletter_subscriber` | only those who opted in are marked as subscribed |
| Store credit | the customer attribute `credit_value` (in `customer_entity_decimal`, in the Customers row above; the transform stops if it is missing while the ledger has rows) and its ledger `credit_transaction` (§2.1) | balance per customer, checked against the ledger |
| Reward points | not exported; points spent on past orders come with the order (`rewardpoints_base_discount`, §3) | balances don't move (decided 8 Dec, §8 question 4) |
| Orders | `sales_flat_order`, `sales_flat_order_item`, `sales_flat_order_address`, `sales_flat_order_status_history`, `sales_flat_shipment_track` | the history file and the 24 months in Shopify |
| Ship dates | `sales_flat_shipment`, **only the columns `order_id` and `created_at`**, exported as the result of `SELECT order_id, created_at FROM sales_flat_shipment` (the table also holds label files and address links that the move doesn't need) | the old ship date on each order (§4, step `shipdates`) |
| Refunds | `sales_flat_creditmemo`, `sales_flat_creditmemo_item` | full and partial refunds on old orders |
| Payment method | `sales_flat_order_payment`, **only the columns `parent_id` and `method`**, exported as the result of `SELECT parent_id, method FROM sales_flat_order_payment` | which customers paid by purchase order (§3, companies) |

### 2.1 What the live store has (read-only check, 8 Dec; counts only)

A read-only look in phpMyAdmin (owner step O10) found the following.
- **The database:** one live store database, Magento 1 with the `sales_flat_*` tables and no table prefix. MariaDB 10.1, server charset latin1, 421 tables, about 1.9 GB. Every order is in USD. The other databases on the account have no orders after 2020, or none at all, and are not part of this move.
- **Customers:**
  - 2,734 customers with 3,496 addresses, and no duplicate emails.
  - 582 newsletter rows.
  - 14 customer groups. 2,704 customers are in "Wholesale" (tax class Wholesale), 10 in "Retailer", and 20 in the other 12 groups.
- **Orders:**
  - 54,300 orders in all, 4,850 of them in the last 24 months, and no guest orders in that window.
  - The order states are Magento's own (canceled, closed, complete, holded, new, processing). The statuses include the shop's own, such as printing, pre-press review and ready for pickup. The transform maps orders by state (§3), so these statuses need nothing extra.
  - Refunds: 1,182 credit memos with 1,758 lines.
- **Payment methods:**
  - Last 24 months: `authnetcim` 3,041, `authorizenet` 1,795 and `free` 14.
  - Purchase order: 1,074 orders in all, none in the last 24 months.
- **Store credit** (O14, 8 Dec):
  - Each customer's balance is the customer attribute `credit_value`: 97 customers above zero, 10,941.37 in all, the largest 4,000.00, so none is near Shopify's $15,000 cap.
  - `credit_transaction` is its ledger: 3,241 rows for 332 customers. Each customer's latest row (highest `transaction_id`, which is also the newest by time for every customer) holds the same total, and for all 332 the latest `end_balance` equals the sum of their `amount_credit`. The 100,299 seen in O10 is then presumably a past balance (inferred: the latest balances add up to the attribute total; not checked row by row).
  - Orders record credit spent in `base_customercredit_discount`: 66 orders in the last 24 months, 4,779.68 in all.
  - `credit_code` is empty. There are no gift cards.
- **Reward points** (O14, 8 Dec):
  - The live system is `rewardpoints_*`. 790 of the 1,629 rows in `rewardpoints_customer` hold points, 2,398,456 points in all, the largest 468,344.
  - The shop's two rates in `rewardpoints_rate`: 250 points = $1.00 and $1.00 = 1 point. That these are the spending and earning rates is read from the extension's usual meaning of `direction`, not checked. At 250 points a dollar, all points together are worth about $9,594 and the largest balance about $1,873.
  - Last 24 months: points were earned on 4,556 of 4,850 orders, and spent on 133 orders, 2,167.77 off in all (`rewardpoints_base_discount`). The newest order that earned points is from 9 Oct 2026, so earning seems to have stopped two months ago.
  - The `m_rewards_*` tables are a second extension: 2 transactions, and a purchase row for almost every order since 2014. Nothing in them is a balance.
- **Tax** (O14): the customer tax classes are just "Retail" and "Wholesale", so the old store has no exempt class. In the last 24 months, 210 of the Wholesale group's 3,310 orders and 14 of group 6's 183 were taxed; every other group paid no tax. No order or line has hidden tax. The tables are `utf8_general_ci`.
- **Settings:** prices and shipping exclude tax, base currency USD, default country US.

**Not exported:** the rest of `sales_flat_order_payment` (card details; if the whole table is exported by mistake, the transform drops every other column as it reads the file), anything for Authorize.Net or saved cards, `sales_flat_quote*` (abandoned carts), `admin_*`, `api_*`, `core_config_data`, logs and sessions.

**Dropped at once by the transform:** the password hash, reset tokens and date of birth (stored with the other customer fields in `customer_entity_varchar` and `_datetime`). Exporting with a query that leaves them out is also possible, but would make the owner's step harder.

## 3. Transform: export → clean files (on the owner's computer)

`scripts/migrate/transform.mjs` reads the SQL dump and writes plain files to `~/fly-migration/clean/`:
- `customers.jsonl`
- `companies.jsonl`
- `credit.jsonl`
- `orders-24m.jsonl`
- `history/orders.csv` and `history/order-lines.csv`

It also writes a `report.txt` that holds only counts and totals.

**Customers**
- **Key:** the old customer number (`entity_id`). The email, lower case and trimmed, is the match key in Shopify.
- **Two old accounts with one email** become one Shopify customer:
  - the account with the most recent order wins for name, group and tax class (with no orders on either, the newest account wins);
  - credit balances are added together;
  - if the two disagree on group or tax class, the customer is held back for the owner.

  The report counts them; it never lists them.
- **Kept:** first and last name, email, phone, addresses (default billing and shipping first), group, created date, the newsletter flag, and the tax class.
- **Shopify is stricter than the old store:**
  - phone numbers are rewritten in international form (+1…);
  - an invalid number, or one already on another customer (staff often share a company phone), stays on the address only, not the account;
  - an invalid email is held back.

  Each case is counted in the report.
- **Tags:**
  - `magento-import`;
  - `wholesale` or `retail`, from the group;
  - `inactive-24m` for an account with no order in the last 24 months.

**Companies** (owner decided 8 Dec: O12, §8)
- **Every wholesale customer** keeps the company name on their account and addresses and the tag `wholesale`. The move doesn't change anyone's tax-exempt status (owner, 8 Dec: "don't change anything about tax-exempt status. These were handled by tax specialist"; §8 question 3). No customer is made exempt, and no update ever clears an exemption set in Shopify.
- **A Shopify B2B company is made only for customers who used "Pre-Authorized Order" (purchase order) in the last 24 months.** It gets one location (the default shipping address; billing from the default billing address), the payment terms the shop chooses (§8), and no tax setting of its own (tax-exempt status is left as it is, §8 question 3).
- **Why not a company for all 2,704:** a buyer linked to a company checks out through B2B checkout. There:
  - the price app's cart price has only been proven in normal checkout (price check (i));
  - store credit on a customer doesn't apply;
  - Basic allows at most 3 B2B catalogs.

  Making companies only where net terms need them keeps every other reseller on the proven path. Any customer can be made a company later.

**Store credit**
- **Where it goes:** on the customer for normal checkout. For a B2B company buyer it goes on the company location instead, because Shopify applies customer credit only in normal checkout.
- **Limit:** Shopify caps one account at $15,000. The report counts any balance above that (§8 question 5).
- **Balance:** the customer attribute `credit_value`, in US dollars (§2.1). This is the transform's default credit map.
- **Check:** the balance must equal the `end_balance` of that customer's latest ledger row; a customer where they differ, or who has a balance and no ledger, is counted in the report and held back for the owner. Where the two agree but the sum of `amount_credit` is off (rounding: the first real transform, 8 Dec, found 18, 15 of them by one cent), the balance loads and the report counts them by size. Balances under half a cent count as zero. The total of all balances is reported to the cent.
- Zero balances are skipped.

**Orders (last 24 months, counted back from the export date)**
- **Order:**
  - the number: the old increment id, kept as the order name `#M100012345`;
  - the placed date, the status and the email.
- **Currency:** every order must be in US dollars (`base_currency_code` and `order_currency_code`); any other is held back. All amounts are taken from the `base_` columns.
- **Lines:** each one becomes a custom line in Shopify: the title, SKU, quantity and unit price as charged, plus the chosen options (size, material, pole pockets and so on) as line properties.
  - They are custom lines, not today's products, so old orders never move stock or point at products that have changed.
  - Child rows (`parent_item_id` set, from configurable or bundle products) are skipped, so nothing is counted twice.
  - Options are read from `product_options`, which the old store keeps as PHP-serialized text; the transform decodes it.
  - The SKU is the product code the old admin shows (401-1003): the old store appends each custom option's code to a line's SKU, and the transform drops that tail (counted as `order lines: SKU shortened to the product code`; a SKU in another form is kept). Option text is shown as typed: the old store keeps it HTML-escaped (`3/16&quot;`), and the transform decodes it. The values themselves are kept as stored (8.5/11); the old admin adds the unit when it shows them. Orders loaded on 11 and 12 Dec keep the long SKU and escaped text unless they are reloaded.
- **Totals:**
  - shipping as one shipping line with the method name;
  - tax as one tax line titled "Sales tax", with the old amount and its rate worked out from it;
  - the discount as one fixed discount amount. The old store keeps discounts as negative numbers.
- **Check, to the cent:**

  `sum(base_row_total) + fee + base_shipping_amount + base_tax_amount + base_discount_amount (negative) − credit − points = base_grand_total`

  - The fee is `base_extra_fee_rule_amount`, the live store's extra charge on an order (found by the first real transform, 8 Dec: 39 orders). It comes over as its own line, "Extra fee (old store)", and has its own column in the history file.
  - **Rounding:** the old store rounds the total once, from its unrounded parts; the transform rounds each part. An order exactly one cent off (247 in the first real transform) takes the cent on its shipping, or else its tax, or else its discount (while it stays a discount), so its total is the old total to the cent. The history file keeps the old figures. The report counts each kind. More than a cent off is still held back.

  - Credit is `base_customercredit_discount` and points are `rewardpoints_base_discount`, both positive (§2.1).
  - Some extensions fold credit or points (or both) into `base_discount_amount` instead. Each of the four combinations is tried, and the first that adds up is used; credit inside the discount is taken back out and recorded as a payment. The report counts orders of each kind, so the dry run shows which the store uses.
  - Held as well: a negative credit, points or gift card amount, and a discount larger than the items, which Shopify can't take off the lines.
  - Points spent become part of the order's discount in Shopify (code `OLD-STORE-POINTS` when there's no coupon), because points were a discount, not a payment.
  - If the store's prices include tax (a non-zero `base_hidden_tax_amount` on an order or line, or a line whose `base_original_price` equals `base_price_incl_tax` rather than `base_price`), the transform stops before writing anything.
  - An order that doesn't add up is held back and counted.
- **Payment:** the part paid by credit is recorded as its own payment, "Store credit (old store)"; the rest as "Card or purchase order (old store)".
- **Refunds:** each credit memo becomes a refund on the Shopify order (no email), so the shop's net sales by month match the old store. Magento's "closed" means fully refunded.
- **Guest orders** (`customer_is_guest = 1`, no account; none in the live store's last 24 months, §2.1):
  - they go into Shopify linked to a customer found or created by their email, tagged `guest-order`;
  - these customers are counted on their own line in the report, so they aren't mistaken for duplicates.
- **Status:**
  - complete, closed and canceled orders come in as finished;
  - orders still being worked on (states new, processing and holded) are handled at the switch (§6 step 5).
- **Also kept:** tracking numbers as a fulfilment on the order, the billing and shipping addresses, and the status comments as one order note.
- **Not kept:** payment details beyond the method name.

**History file (all orders since 2014):** one row per order and one row per order line, in the same columns as above, as CSV files that open in Excel. It is made on the owner's computer, and the owner gives it to the shop (an owner step).

## 4. Load: clean files → Shopify (Admin GraphQL API, version 2026-10)

`scripts/migrate/load.mjs` reads the clean files and writes to one named store. It takes `--store` and `--dry-run`, and asks for the store name to be typed back before any write to a store that isn't `midas-print-test`. The steps run in order, and each one can be run again safely.

1. **Customers:** `customerCreate`, keyed on the email, then the address mutations (`CustomerInput.addresses` is deprecated). It carries:
   - the tags from §3 (`magento-import`, `wholesale` or `retail`, `inactive-24m`, `guest-order`);
   - the original created date in a metafield;
   - no tax-exempt status: it is left as it is (§3); an update never sends it;
   - `emailMarketingConsent`, only for opted-in subscribers.

   No invitation is sent. Addresses are only ever added, never changed or deleted. Two addresses count as the same only when the recipient's name and the street, city, zip and country all match, so the same street for another person is kept (spot check, 12 Dec). `--recheck-addresses` (only with `--steps customers`) adds any address missing from Shopify for customers that are otherwise unchanged, without updating them; with `--dry-run` it reads Shopify and counts the addresses it would add (`addresses: would create`), so the count is seen before anything is written. Every page of a customer's Shopify addresses is read, and zips are compared without spaces or dashes, because Shopify writes some postcodes in its own format (the 12 Dec dry run found 7 customers with more than 50 addresses and 4 reformatted zips).
   **Newsletter-only subscribers (owner's yes, 11 Dec), step `subscribers`, right after customers:** a newsletter row with no customer id, marked subscribed, whose email is not an account becomes an email-only customer tagged `magento-import` and `newsletter-only`, with `emailMarketingConsent` SUBSCRIBED at single opt-in, so Shopify sends no confirmation. If that email placed a guest order, the guest customer is marked as subscribed instead. Someone already marked subscribed is never touched again, so a later unsubscribe in Shopify stands, and an email in `subscribers.jsonl` counts as subscribed in the customers step too, so an older `customers.jsonl` never unsubscribes it. An email whose newsletter rows say unsubscribed (status 3, none subscribed) is listed with `subscribed: false`, and the step unsubscribes it if this move had marked it subscribed; a row going missing never unsubscribes anyone. A guest customer's consent comes only from these rows, so the customers step never unsubscribes a guest; only a status-3 row does. With no newsletter table in the export, no subscribers file is written (an older one is removed) and `--only subscribers` stops. A customer who was in Shopify before the move is left as it is. `transform --only subscribers` writes `subscribers.jsonl` and `report-subscribers.txt` alone, for a store already loaded from the other clean files (12 Dec); `verify` checks that each one is in Shopify, subscribed, with one account.

   **Old ship dates (owner, 12 Dec), step `shipdates`, after orders:** Shopify's `orderCreate` takes no past fulfilment date, so a fulfilled order shows the load day. The transform takes each finished order's first shipment time from `sales_flat_shipment` (else its first tracking number's time), as the shop's Pacific day ("Mar 4, 2025"), and writes `shipdates.jsonl`. New orders carry it at create as the custom attribute "Shipped on the old store" (the order's Additional details); the step adds it with `orderUpdate` to orders loaded before, sending every other attribute back unchanged (`orderUpdate` replaces the list) and no email. `transform --only shipdates` writes `shipdates.jsonl` and `report-shipdates.txt` alone; `verify` checks each order in Shopify carries its date. The 8 Dec export had no `sales_flat_shipment`, so on 13 Dec only the 373 orders with a dated tracking number got the note. A read-only query (13 Dec) found shipments with a date for 4,741 orders since 8 Dec 2024, so the switch export includes that table and the step then adds the rest (and moves a date where the shipment's differs from the tracking time).
2. **Companies (net-terms customers only):** `companyCreate` with the customer as the main contact, then, only for a location to be made exempt (never in the real run, §3), its tax settings (`companyLocationTaxSettingsUpdate`, as the store check already does) and payment terms.
3. **Store credit:** Shopify can only add credit or take it away; there is no way to set a balance.
   - So for each customer, `load` reads the balance in Shopify first. It adds the difference with `storeCreditAccountCredit`, or takes it away with `storeCreditAccountDebit`.
   - The credit runs with `notify: false` and no expiry. A debit has no notify option; the dry run checks that it sends nothing too (§6 step 3).
   - A second run finds no difference and changes nothing.
   - It goes on the customer, or on the company location for a B2B buyer.
4. **Orders:** `orderCreate`:
   - the original date (`processedAt`), with the order marked paid, fulfilled and closed (or cancelled), then its refunds (`refundCreate`, `notify: false`, `processedAt` set to the credit memo's date, and `restockType: NO_RESTOCK` on each refund line), so they fall in the right month;
   - `sendReceipt: false` and `sendFulfillmentReceipt: false`;
   - stock left alone (`inventoryBehaviour: BYPASS`);
   - linked to the customer and, where it has one, the company location;
   - tagged `magento-import`.

**Access:** the app needs `read_all_orders` as well as the order, customer, company and store-credit scopes. Without it, Shopify returns only the last 60 days of orders to the searches and `verify`.

**Whose store, and which app (decided 9 Dec):** the shop owns its real store from the start: the shop's owner creates it in his own Shopify account and pays for it, so the shop is the Store Owner and the seller of record (Shopify's terms, §2.1.1 and §4.2), and no ownership transfer is ever needed. Our test app ("Lab print checks") can't load into it: the client credentials grant the scripts use "only works when the app and the store belong to the same Shopify organization". So:
- the shop gives our owner ("the owner" everywhere else in this design) the **App developer** role in the shop's organization (role name as on [Dev Dashboard user permissions](https://shopify.dev/docs/apps/build/dev-dashboard/user-permissions); confirm it in the shop's own settings), plus store staff access;
- our owner creates a migration app in the shop's own Dev Dashboard, with the migration's scopes (as granted to the test app, version lab-print-checks-3): `read_customers`, `write_customers`, `read_orders`, `write_orders`, `read_all_orders`, `read_companies`, `write_companies`, `read_store_credit_accounts`, `read_store_credit_account_transactions`, `write_store_credit_account_transactions`, `read_locations`, `read_payment_terms`; installs it on the store, and asks for `read_all_orders` access;
- the scripts then run unchanged with that app's client id and secret (`SHOPIFY_DEV_CLIENT_ID`, `SHOPIFY_DEV_CLIENT_SECRET`), on the owner's computer only;
- its tokens last 24 hours. `load` takes one at the start, so a run longer than that stops on an expired token and is started again: it skips what is already there. An order it was making when it stopped may show as "held" on the next run; if a later run still doesn't find it in Shopify, run once more with `--recreate-pending`.

**What happened on Patrick's store (10 Dec):** his Basic plan allows no users besides the store owner (Shopify's "users by plan" page: Basic 0, Grow 5, Advanced 15; the owner doesn't count), so the owner could not be added as staff or as App developer. The owner chose to be a **collaborator** (free, not counted as a user). A collaborator is not a user of the shop's organization, so the app made in our own organization is used, and it signs in once with the authorization code grant. The steps:
- the owner sends "Request store access" from his Dev Dashboard (Stores) with the shop's permanent `.myshopify.com` address and the 4-digit code from the shop's Settings → Users → Security; the shop accepts it under Users → Requests;
- the app's custom-distribution install link is made for that store in the app's Distribution card; the shop's owner installs through it;
- the app version lists `http://localhost:<port>/callback` under "Allowed redirection URL(s)", and the owner's public IP is on the app's allowlist (Shopify: installs outside the app's organization, from 20 Nov 2026 for new installs and 1 Jan 2027 for existing ones; it limits Admin API requests only);
- `scripts/migrate/authorize.mjs --store <name> --out <token file>` prints a link; the owner opens it, Shopify sends the browser back to localhost, and the script checks the state, the store and Shopify's signature, swaps the code for a token, and saves it to the file (never printed). It reports any of the 12 scopes not granted, and an end time if the token expires;
- `load.mjs` and `credit-proof.mjs` take `--token-file <file>` (a file for another store, or an expired token, is refused). Without it they use `SHOPIFY_ADMIN_TOKEN`, then client credentials.

Unproven until the first run: that a localhost redirect is accepted (the script listens on 127.0.0.1 and, where it exists, ::1, since "localhost" can be either on Windows; the token file stays outside the checkout and `*.token.json` is git-ignored), that a custom-distribution install grants all 12 scopes (the script says which are missing), that a token with an end time (it is not refreshed; run `authorize.mjs` again) isn't what Shopify returns, that the allowlist holds for a load that runs for hours on a home connection, and that this plan is not a trial for the orders-per-minute limit (`load` already slows to 5 a minute when the shop's plan name says trial).

The app belongs to the shop, so it stays the shop's after the switch, or the shop deletes it.

**Running again:**
- `load` keeps a map, `~/fly-migration/state/ids.jsonl`, from each old id (customer, company, order) to the Shopify id it made.
- Before any write, it checks the map, then Shopify itself:
  - customers by `email:` search;
  - orders by `name:#M…` search.
- If it finds the record, it updates it or reports `skipped`, never a duplicate.
- Every record also carries the old id in a metafield, so it can be traced back.

**Pace:**
- Basic's limit is 100 API points a second; the script waits when Shopify asks it to.
- The real rate is measured during the dry run (§6 step 3), before any time is promised for the switch.
- **Development and trial stores create at most 5 orders a minute.** That is 12 minutes for the rehearsal's 60 orders. For the real 24 months (4,850 orders, §2.1) it would be about 16 hours. So the real load runs once the shop's store is on its paid Basic plan, where Shopify documents no such limit. If one appears there, the load simply runs longer, in the background, with the store still closed.
- Shopify's staff "new order" emails are switched off on the store during the load (a precondition of §6 step 3).
- A customer whose phone Shopify refuses (its own number check, stricter than the transform's) is made without the phone, which stays on the addresses, and counted as `customers: created without the phone (Shopify refused it)`, with the refusal and the old ids in errors.jsonl so the owner can find them. A phone Shopify calls already taken (held by a customer who was in Shopify before the move) is not dropped: that customer stays a failure for the owner, since it may be a duplicate account.

**After the load, `scripts/migrate/verify.mjs` reads Shopify back and checks against the clean files:**
- counts of customers, companies and orders;
- each customer's credit balance, and the total, to the cent;
- order totals and net sales (after refunds) by month, to the cent;
- that no customer has more than one account.

It prints PASS or FAIL per line. It runs at the end of `load.mjs --verify`, or on its own, reading only: `node scripts/migrate/verify.mjs --store <name> --clean <dir> --state <dir> [--token-file <file>] [--include-in-progress] [--skip-credit]`, with the same two options as the load run it checks (exit 0 when every line passes, 1 when a line fails or the script stops on an error, 2 for wrong usage).

## 5. Rehearsal on the test store, made-up data only

`scripts/migrate/sample-export.mjs` writes a made-up dump in the same table shape as the real one. Every email is on `example.com`, and every name is clearly fake. It holds:
- 40 customers, 30 of them wholesale, with duplicates, an apostrophe and an accented name;
- 30 companies, one of them tax-exempt (made-up data only: the real run makes nobody exempt, §3);
- credit for 12 customers, one with a balance that doesn't match its transactions, so the hold-back path is proven;
- a duplicate email with a conflicting group, a shared phone and an invalid email;
- 60 orders over 30 months, including:
  - cancelled orders, and fully and partly refunded ones;
  - discounted, taxed and part-credit-paid orders;
  - a configurable product with a child row;
  - guest orders, one order in a pending state, and multi-line orders with options. The 5-a-minute limit makes the load about 12 minutes; the workflow's time limit is raised to 40 minutes for this choice only.

**Store credit can't be rehearsed on the test store:** Shopify doesn't support store credit on development stores. The transform's credit checks are proven on the made-up data. The credit write itself is first proven on the shop's own store while it's closed (§6 step 3), on 3 made-up customers that are then removed, before any real balance is written.

The rehearsal runs `transform → load → verify` against `midas-print-test` from a new choice, `migrate-rehearsal`, in the manual store-check workflow. That workflow has no trigger except a manual start. Then it removes everything tagged `magento-import` from the test store.

**Pass:**
- `verify` says PASS on every line;
- only the expected rows were held back;
- a second run reports only `skipped`;
- no email went out (checked on the test store's notification log).

The test store holds only our own sample data, so cleaning it up needs no owner step.

## 6. Real dry run, then the switch

1. **O10 and O14, done 8 Dec (§2.1).** **O14 (owner, read only, through a browser session; done):** run the `SELECT` queries in `docs/migration/o14.sql` in phpMyAdmin, one at a time. They return counts, sums, column names and shop settings only, never a customer's own row, and nothing is downloaded. Their answers set the credit map, the tables O11 exports (`customer_entity_decimal` and `credit_transaction`), and the to-the-cent check. O14 comes before O11.
2. **O11 (owner, his yes, about 15 minutes):** export the §2 tables to `~/fly-migration/raw/`. Then `transform` runs there under rule 2. Only the report (counts only) comes back here.
3. **Real dry run, with his yes:** load into the shop's own Shopify store while it is still closed to the public. **Preconditions:** the store is on its paid Basic plan, not a trial, because of the 5-a-minute order limit (§4); no payment provider is needed yet; and the migration app is installed in the shop's organization (§4, "Whose store"); and the store's staff "New order" notification is turned off (Settings → Notifications → Staff notifications), because `orderCreate` can't suppress it and on 11 Dec it sent the shop owner one email per imported order. It is turned back on after `verify` passes.
   - **Store credit first:** credit is first written for 3 made-up customers and then removed, which proves the credit step and that it sends no email.
     - `scripts/migrate/credit-proof.mjs --store <name> --confirm-store <name> --email-base <his address>` makes the 3 customers (tagged `credit-proof`, addresses `<him>+fly-credit-proof-N@…`, so any email would reach only him), adds $1.00 with `notify: false`, takes it away, and deletes them. It prints PASS/FAIL only, never an address, and stops without a change if another customer already uses one of those addresses.
     - `--email-base` is required. Clean-up looks the customers up again by exact address and retries, so one lost or refused call never leaves a proof customer behind unreported.
     - Pass: every line PASS, and nothing in his inbox for those addresses the next day.
   - **Then the real load.** It sends nothing, and the store is not live yet.
   - **Then `verify`:** the owner spot-checks 10 customers and 10 orders in both admins, and checks the store's notification log for anything sent.
   - **Undo:** if anything about the dry run must change (the transform, the credit map), every record tagged `magento-import` is removed from the store before loading again. That removal is a delete on the shop's store, so it needs the owner's yes and the shop's agreement. It also removes anything set on those customers in Shopify since, tax exemptions included, so it is done before the shop sets any there.
4. **Points notice (owner, 17 Dec): Patrick sends it himself, and the switch does not wait for it.** Customers holding reward points are told that points end at the switch (§8 question 4). The shop writes it and picks who gets it from its own old admin; the export is never opened for it (rule 2).
5. **At the switch, with his yes:**
   - stop new orders on the old store;
   - export once more, with every §2 table including the ship dates (`sales_flat_shipment`), which the 8 Dec export left out;
   - `transform` compares the full new export with the dry-run one, record by record, by the old ids:
     - every customer that changed (email, address, group, tax class, opt-out) is updated;
     - every new customer and order is added;
     - every credit balance is brought to its final value (step 3 of §4);
     - orders whose status changed since the dry run are updated: a cancel becomes `orderCancel` (`notifyCustomer: false`, `restock: false`, no refund, since any refund comes from its credit memo), a new shipment becomes a fulfilment, and a new credit memo becomes a refund, as in §4;
     - a customer or order deleted on the old store since the dry run is only counted in the report and left in Shopify, for the owner to decide;
   - **orders still being worked on** come in as open orders tagged `in-progress-at-switch`, with what was already paid. The shop finishes them in Shopify, and ShipRush is connected to Shopify at the same time (G15). The old admin stays open, read only, for reference.
   - `verify` again.
6. **After the switch:** the owner gives the shop the history file. The raw export is deleted from his computer once the shop confirms (his step).

## 7. What a customer sees on day one

- Their account is there. They sign in with their email and a one-time code; no new password is needed.
- Their company name, addresses and credit are there (and their B2B company, if they have one). Their last 24 months of orders are under "Orders".
- They re-enter a card once (decided 8 Dec). The switch announcement says so.
- Their reward points are gone (decided 8 Dec); Patrick tells them himself (owner, 17 Dec).

## 8. Open questions (for the shop, through the owner)

1. **O12, decided (owner in chat, 8 Dec): companies only for net-terms (purchase-order) customers.** No order in the last 24 months was paid by purchase order (§2.1), so under §3's rule no companies are expected. Question 2 applies only if any are made.
2. **Payment terms** for purchase-order customers: net 15, 30 or something else? Recommendation: one term for all of them, chosen by the shop.
3. **Tax-exempt status: decided (owner in chat, 8 Dec):** "don't change anything about tax-exempt status. These were handled by tax specialist." The transform marks nobody exempt and makes no list of customers for it. The loader never sends tax-exempt status on an update (§4), so an exemption set in Shopify is kept at the switch.
4. **Reward points: decided (owner in chat, 8 Dec): (c), points end at the switch.** Patrick tells the customers holding points himself; the switch does not wait for his notice (owner, 17 Dec; §6 step 4). No points move into Shopify. Points already spent on past orders still count in those orders' totals (§3).
5. **Store credit above Shopify's cap:** settled by O14. No balance is above $15,000; the largest is $4,000.
6. **Accounts with no orders in 24 months:** they all move (decided 8 Dec). They are tagged `inactive-24m` (§3), so the shop can leave them out of emails.

## 9. Facts to confirm on the test store

These are each proven by the rehearsal, not assumed.
- **Companies, a tax-exempt location and payment terms** on the test store.
- **That `processedAt`** keeps a date from before the store was created, and that the old order number is kept as the order name.
- **That no email is sent** for imported customers, orders, fulfilments or refunds. Credit is checked on the shop's store in the dry run (§6 step 3).
- **What `orderCreate` does with a guest email:** links it to an existing customer, makes a new one, or neither. The guest rule in §3 is adjusted to what it does.
- **Tax lines** accept the old amount with a rate worked out from it.
- **Refunds** accept a past date and a manual payment on an imported order.
- **That store credit really isn't available on a development store** (shopify.dev's development store page, read by our research, not by the reviewer). If it is, the credit step is rehearsed here too.

## 10. Shopify facts this design rests on

Read 8 Dec 2026 from Shopify's own docs, at Admin API 2026-10:
- **B2B on Basic:** companies, locations, net terms and PO numbers are on Basic since 2 Apr 2026. Catalogs per company are Plus only, and Basic has at most 3 B2B catalogs. B2B needs new customer accounts. [changelog](https://changelog.shopify.com/posts/key-b2b-features-now-available-on-non-plus-plans), [plan features](https://help.shopify.com/en/manual/b2b/getting-started/plan-features), [considerations](https://help.shopify.com/en/manual/b2b/getting-started/considerations)
- **No CSV import for companies:** they go in by API. [creating companies](https://help.shopify.com/en/manual/b2b/companies-and-customers/creating-companies)
- **Store credit:**
  - on all plans, set by `storeCreditAccountCredit`, with `notify` off by default;
  - $15,000 per account;
  - customer credit applies only in normal checkout, and the customer must be signed in;
  - not on development stores (as read on [development stores](https://shopify.dev/docs/api/development-stores); to be confirmed in §9).

  [store credit](https://help.shopify.com/en/manual/customers/store-credit), [credit input](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/StoreCreditAccountCreditInput)
- **`orderCreate`:**
  - past `processedAt`, any `name`, a company location, and paid or fulfilled status;
  - `sendReceipt`, `sendFulfillmentReceipt` and `inventoryBehaviour: BYPASS` are the defaults;
  - at most 5 orders a minute on development and trial stores.

  [orderCreate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/orderCreate), [options](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/OrderCreateOptionsInput)
- **Shopify's own migration app doesn't read Magento,** so a custom import it is. [Store Migration](https://apps.shopify.com/store-migration)
- **Accounts and passwords:**
  - new customer accounts sign in with an email code;
  - passwords can't be imported;
  - legacy accounts have been deprecated since 26 Feb 2026 ([changelog](https://changelog.shopify.com/posts/legacy-customer-accounts-are-now-deprecated)).

  [customer accounts](https://help.shopify.com/en/manual/customers/customer-accounts), [import customers](https://help.shopify.com/en/manual/customers/import-export-customers)
- **API limit:** 100 points a second on Basic. [rate limits](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits)
