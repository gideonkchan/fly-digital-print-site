# Moving customers, credit and orders from the old store to Shopify

Status: design, 8 Dec 2026. Nothing here has run yet, on real or made-up data. The scripts it names are the next step.

What moves was decided on 8 Dec:
- **Into Shopify:** every customer (about 2,733, 2,703 of them wholesale), their companies, every store-credit balance, and the last 24 months of orders as history.
- **As a file the shop keeps:** the full order history since 10 Sep 2014 (about 54,261 orders).
- **Not moving:** saved cards (each reseller re-enters a card once) and passwords (nobody can move these; customers sign in with a one-time code sent to their email).

## 1. Rules for the data

These hold at every step, in rehearsal and for real.

1. **Real customer data never goes into any repository, issue, pull request, chat log, CI run or screenshot.** This repo holds only code, made-up sample data and this design.
2. **Real data stays on the owner's computer**, in one folder outside every repo (`~/fly-migration/`). The scripts run there. They print counts, totals and pass/fail only, never a name, email, address or order line.
3. **The database export is read only.** Nothing is ever written to the old store.
4. **Only the tables in §2 are exported.** Card data, password hashes, admin users, configuration and API keys are not needed, so they are not taken. Where a needed table also holds something sensitive, the transform drops it at once (§3).
5. **Nobody is emailed.** Imported customers get no invitation, and imported orders send no receipt or shipping email (§4).
6. **The owner's explicit yes is needed for each of these steps:** the export, every write to the shop's real Shopify store, sending the history file to the shop, and deleting the export at the end.

## 2. Source: a read-only export of the old store's database

The admin's own exports can't be used: they have no order lines and no credit balances (read 7 Dec). The source is the store's MySQL database, exported with the hosting control panel's phpMyAdmin. That's a read-only download.

**Tables (Magento 1 names; the prefix may differ):**

| Area | Tables | Needed for |
|---|---|---|
| Customers | `customer_entity`, `customer_entity_varchar`, `customer_entity_int`, `customer_entity_datetime`, `customer_entity_text`, `eav_attribute`, `customer_group`, `tax_class` | name, email, group (wholesale or retail), tax class, created date |
| Addresses | `customer_address_entity` and its `_varchar`, `_int`, `_text` tables, `directory_country_region` | company name, addresses, phone |
| Marketing consent | `newsletter_subscriber` | only those who opted in are marked as subscribed |
| Store credit | the credit extension's balance and transaction tables (names not yet known: step O10) | balance per customer, with a check against its transactions |
| Orders | `sales_flat_order`, `sales_flat_order_item`, `sales_flat_order_address`, `sales_flat_order_status_history`, `sales_flat_shipment_track` | the history file and the 24 months in Shopify |

**Not exported:** `sales_flat_order_payment` (card details), anything for Authorize.Net or saved cards, `sales_flat_quote*` (abandoned carts), `admin_*`, `api_*`, `core_config_data`, logs and sessions.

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
- **Key:** the email, lower case and trimmed.
- **Duplicates:** two old accounts with one email become one Shopify customer. The report counts them; it never lists them.
- **Kept:** first and last name, email, phone, addresses (default billing and shipping first), group, created date, the newsletter flag, and the tax class.
- **Tags:** `magento-import`, plus `wholesale` or `retail` from the group.

**Companies** (recommended split, owner to confirm: O12, §8)
- **Every wholesale customer** keeps the company name on their account and addresses, the tag `wholesale`, and tax-exempt status where the old store's tax class says exempt (Shopify's customer `taxExempt`).
- **A Shopify B2B company is made only for customers who used "Pre-Authorized Order" (purchase order) in the last 24 months.** It gets one location (the default shipping address; billing from the default billing address), the payment terms the shop chooses (§8), and the same tax setting.
- **Why not a company for all 2,703:** a buyer linked to a company checks out through B2B checkout. There:
  - the price app's cart price has only been proven in normal checkout (price check (i));
  - store credit on a customer doesn't apply;
  - Basic allows at most 3 B2B catalogs.

  Making companies only where net terms need them keeps every other reseller on the proven path. Any customer can be made a company later.
- Resale certificates aren't in the database, so they are an open question for the shop (§8).

**Store credit**
- **Where it goes:** on the customer for normal checkout. For a B2B company buyer it goes on the company location instead, because Shopify applies customer credit only in normal checkout.
- **Limit:** Shopify caps one account at $15,000. The report counts any balance above that; there should be none.
- **Balance:** the balance the extension stores.
- **Check:** the balance must equal the sum of that customer's transactions. Any customer where they differ is counted in the report and held back for the owner. The total of all balances is reported to the cent.
- Zero balances are skipped.

**Orders (last 24 months, counted back from the export date)**
- **Order:** number (the old increment id, kept as the order name `#M100012345` and in a source id), placed date, status (complete, canceled or closed), and the email.
- **Lines:** each one becomes a custom line in Shopify: the title, SKU, quantity and unit price as charged, plus the chosen options (size, material, pole pockets and so on) as line properties. They are custom lines, not today's products, so old orders never move stock or point at products that have changed.
- **Totals:** shipping as one shipping line with the method name; tax as one tax line with the old amount; the discount as one discount amount.
- **Check:** each order's lines + shipping + tax − discount must equal the old grand total to the cent. If not, the order is held back and counted.
- **Also kept:** tracking numbers as a fulfilment on the order, the billing and shipping addresses, and the status comments as one order note.
- **Not kept:** payment details beyond the method name.

**History file (all orders since 2014):** one row per order and one row per order line, in the same columns as above, as CSV files that open in Excel. It is made on the owner's computer, and the owner gives it to the shop (an owner step).

## 4. Load: clean files → Shopify (Admin GraphQL API, version 2026-10)

`scripts/migrate/load.mjs` reads the clean files and writes to one named store. It takes `--store` and `--dry-run`, and asks for the store name to be typed back before any write to a store that isn't `midas-print-test`. The steps run in order, and each one can be run again safely.

1. **Customers:** `customerCreate`, keyed on the email, then the address mutations (`CustomerInput.addresses` is deprecated). It carries:
   - tags `magento-import`;
   - the original created date in a metafield;
   - `taxExempt`;
   - `emailMarketingConsent`, only for opted-in subscribers.

   No invitation is sent.
2. **Companies (net-terms customers only):** `companyCreate` with the customer as the main contact, then the location's tax settings (`companyLocationTaxSettingsUpdate`, as the store check already does) and payment terms.
3. **Store credit:** `storeCreditAccountCredit` with `notify: false` and no expiry. It goes on the customer, or on the company location for a B2B buyer.
4. **Orders:** `orderCreate`:
   - the original date (`processedAt`), with the order marked paid, fulfilled and closed (or cancelled);
   - `sendReceipt: false` and `sendFulfillmentReceipt: false`;
   - stock left alone (`inventoryBehaviour: BYPASS`);
   - linked to the customer and, where it has one, the company location;
   - tagged `magento-import`.

**Running again:** every record carries the old id in a metafield, so a second run skips what exists and reports `skipped`, not a duplicate.

**Pace:**
- Basic's limit is 100 API points a second; the script waits when Shopify asks it to.
- **Development and trial stores create at most 5 orders a minute.** That is 12 minutes for the rehearsal's 60 orders. For the real 24 months (estimate: 5,000–9,000 orders, inference from 54,261 since 2014 and falling sales) it would be 17–30 hours. So the real load runs once the shop's store is on its paid Basic plan, where Shopify documents no such limit. If one appears there, the load simply runs longer, in the background, with the store still closed.
- Shopify's staff "new order" emails are switched off on the store during the load.

**After the load, `scripts/migrate/verify.mjs` reads Shopify back and checks against the clean files:**
- counts of customers, companies and orders;
- the credit total to the cent;
- order totals by month to the cent;
- that no customer has more than one account.

It prints PASS or FAIL per line.

## 5. Rehearsal on the test store, made-up data only

`scripts/migrate/sample-export.mjs` writes a made-up dump in the same table shape as the real one. Every email is on `example.com`, and every name is clearly fake. It holds:
- 40 customers, 30 of them wholesale, with duplicates, an apostrophe and an accented name;
- 30 companies, one of them tax-exempt;
- credit for 12 customers, one with a balance that doesn't match its transactions, so the hold-back path is proven;
- 60 orders over 30 months, including cancelled, refunded, discounted, taxed and multi-line orders with options. The 5-a-minute limit makes the load about 12 minutes; the workflow's time limit is raised to 40 minutes for this choice only.

**Store credit can't be rehearsed on the test store:** Shopify doesn't support store credit on development stores. The transform's credit checks are proven on the made-up data. The credit write itself is first proven on the shop's own store while it's closed (§6 step 3), on 3 made-up customers that are then removed, before any real balance is written.

The rehearsal runs `transform → load → verify` against `midas-print-test` from a new choice, `migrate-rehearsal`, in the manual store-check workflow. That workflow has no trigger except a manual start. Then it removes everything tagged `magento-import` from the test store.

**Pass:**
- `verify` says PASS on every line;
- only the expected rows were held back;
- a second run reports only `skipped`;
- no email went out (checked on the test store's notification log).

The test store holds only our own sample data, so cleaning it up needs no owner step.

## 6. Real dry run, then the switch

1. **O10 (owner, read only):** list the database's credit tables and the row counts of the tables in §2. That fixes the credit table names in the transform.
2. **O11 (owner, his yes):** export the §2 tables to `~/fly-migration/raw/`. Then run `transform` there (a session attached to that folder, or the owner). The report (counts only) comes back here.
3. **Real dry run, with his yes:** load into the shop's own Shopify store while it is still closed to the public. Nothing is sent, and the store is not live yet. Then `verify`, and the owner spot-checks 10 customers and 10 orders in both admins.
4. **At the switch, with his yes:**
   - stop new orders on the old store;
   - export once more and load only what's new since the dry run (orders, customers and credit changes after the dry-run export date; credit is set to the final balance);
   - `verify` again.
5. **After the switch:** the owner gives the shop the history file. The raw export is deleted from his computer once the shop confirms (his step).

## 7. What a customer sees on day one

- Their account is there. They sign in with their email and a one-time code; no new password is needed.
- Their company, addresses and credit are there. Their last 24 months of orders are under "Orders".
- They re-enter a card once (decided 8 Dec). The switch announcement says so.

## 8. Open questions (for the shop, through the owner)

1. **O12 (owner): companies only for net-terms customers**, as recommended in §3. All the others stay plain customers with their company name and tax status.
2. **Payment terms** for purchase-order customers: net 15, 30 or something else? Recommendation: one term for all of them, chosen by the shop.
3. **Resale certificates:** where are they kept today? Which wholesale customers are tax-exempt in California?
4. **Accounts with no orders in 24 months:** move them all (decided) and tag them `inactive-24m`, so the shop can leave them out of emails.

## 9. Facts to confirm on the test store

These are each proven by the rehearsal, not assumed.
- **Companies, a tax-exempt location and payment terms** on the test store.
- **That `processedAt`** keeps a date from before the store was created, and that the old order number is kept as the order name.
- **That no email is sent** for imported customers, orders, fulfilments or credit.

## 10. Shopify facts this design rests on

Read 8 Dec 2026 from Shopify's own docs, at Admin API 2026-10:
- **B2B on Basic:** companies, locations, net terms and PO numbers are on Basic since 2 Apr 2026. Catalogs per company are Plus only, and Basic has at most 3 B2B catalogs. B2B needs new customer accounts. [changelog](https://changelog.shopify.com/posts/key-b2b-features-now-available-on-non-plus-plans), [plan features](https://help.shopify.com/en/manual/b2b/getting-started/plan-features), [considerations](https://help.shopify.com/en/manual/b2b/getting-started/considerations)
- **No CSV import for companies:** they go in by API. [creating companies](https://help.shopify.com/en/manual/b2b/companies-and-customers/creating-companies)
- **Store credit:**
  - on all plans, set by `storeCreditAccountCredit`, with `notify` off by default;
  - $15,000 per account;
  - customer credit applies only in normal checkout, and the customer must be signed in;
  - not on development stores.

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
  - legacy accounts have been deprecated since 26 Feb 2026.

  [customer accounts](https://help.shopify.com/en/manual/customers/customer-accounts), [import customers](https://help.shopify.com/en/manual/customers/import-export-customers)
- **API limit:** 100 points a second on Basic. [rate limits](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits)
