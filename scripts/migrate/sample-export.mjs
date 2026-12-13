// Writes a made-up old-store database dump in the same table shape as the real export (design §5).
// Every person is fake, every email is on example.com, and every case the transform must handle is here once.
// Usage: node scripts/migrate/sample-export.mjs <out.sql>
import { writeFileSync } from 'node:fs';
import { writeDump } from './sql.mjs';
import { serialize } from './php.mjs';
import { pathToFileURL } from 'node:url';

export const SAMPLE_AS_OF = '2026-12-01 00:00:00';

const money = (n) => n.toFixed(4);

// Months before the as-of date -> a timestamp on the 10th of that month.
function monthsAgo(m, day = 10) {
  const d = new Date(Date.UTC(2026, 11 - m, day, 15, 30, 0));
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

const ATTR = {
  customer: { firstname: 5, lastname: 7, password_hash: 12, rp_token: 13, dob: 11, default_billing: 14, default_shipping: 15, credit_value: 157 },
  address: { firstname: 20, lastname: 22, company: 24, street: 25, city: 26, country_id: 27, region: 28, region_id: 29, postcode: 30, telephone: 31 },
};

export function buildSample() {
  const T = {
    eav_entity_type: [
      { entity_type_id: 1, entity_type_code: 'customer' },
      { entity_type_id: 2, entity_type_code: 'customer_address' },
    ],
    eav_attribute: [],
    tax_class: [
      { class_id: 3, class_name: 'Retail Customer', class_type: 'CUSTOMER' },
      { class_id: 5, class_name: 'Wholesale', class_type: 'CUSTOMER' },
      { class_id: 6, class_name: 'Resale Exempt', class_type: 'CUSTOMER' },
    ],
    customer_group: [
      { customer_group_id: 1, customer_group_code: 'General', tax_class_id: 3 },
      { customer_group_id: 2, customer_group_code: 'Wholesale', tax_class_id: 5 },
      { customer_group_id: 4, customer_group_code: 'Wholesale Exempt', tax_class_id: 6 },
    ],
    customer_entity: [],
    customer_entity_varchar: [],
    customer_entity_int: [],
    customer_entity_datetime: [],
    customer_address_entity: [],
    customer_address_entity_varchar: [],
    customer_address_entity_text: [],
    customer_address_entity_int: [],
    directory_country_region: [{ region_id: 12, country_id: 'US', code: 'CA', default_name: 'California' }],
    newsletter_subscriber: [],
    customer_entity_decimal: [],
    credit_transaction: [],
    sales_flat_order: [],
    sales_flat_order_item: [],
    sales_flat_order_address: [],
    sales_flat_order_payment: [],
    sales_flat_order_status_history: [],
    sales_flat_shipment_track: [],
    sales_flat_creditmemo: [],
    sales_flat_creditmemo_item: [],
  };
  for (const [code, id] of Object.entries(ATTR.customer)) T.eav_attribute.push({ attribute_id: id, entity_type_id: 1, attribute_code: code });
  for (const [code, id] of Object.entries(ATTR.address)) T.eav_attribute.push({ attribute_id: id, entity_type_id: 2, attribute_code: code });

  const V = (table, entity, attr, value) => T[table].push({ value_id: T[table].length + 1, entity_type_id: table.startsWith('customer_address') ? 2 : 1, attribute_id: attr, entity_id: entity, value });

  // 40 accounts. 1-30 wholesale (30 in group 4 = exempt), 31-38 retail, 39-40 duplicate emails.
  const people = [];
  for (let id = 1; id <= 40; id++) {
    let first = `Sample${id}`;
    let last = 'Tester';
    if (id === 3) { first = 'Siobhan'; last = "O'Sample"; }
    if (id === 4) { first = 'José'; last = 'Núñez-Sample'; }
    let email = `sample${id}@example.com`;
    let group = id <= 29 ? 2 : id === 30 ? 4 : 1;
    if (id === 9) email = 'sample9-at-example.com'; // invalid: held back
    if (id === 39) { email = 'SAMPLE5@example.com '; group = 2; } // same as 5, same group: merged
    if (id === 40) { email = 'sample6@example.com'; group = 1; } // same as 6, other group: held back
    let phone = `(626) 555-${String(1000 + id).slice(-4)}`;
    if (id === 8) phone = '(626) 555-1007'; // shares 7's phone
    if (id === 10) phone = '555-12'; // invalid
    people.push({ id, first, last, email, group, phone });
    T.customer_entity.push({ entity_id: id, entity_type_id: 1, website_id: 1, email, group_id: group, created_at: monthsAgo(40 - Math.min(id, 39)), updated_at: monthsAgo(1), is_active: 1 });
    V('customer_entity_varchar', id, ATTR.customer.firstname, first);
    V('customer_entity_varchar', id, ATTR.customer.lastname, last);
    V('customer_entity_varchar', id, ATTR.customer.password_hash, `SAMPLEHASH${id}:salt`);
    V('customer_entity_varchar', id, ATTR.customer.rp_token, `SAMPLETOKEN${id}`);
    V('customer_entity_datetime', id, ATTR.customer.dob, '1980-01-01 00:00:00');
    const addrId = 100 + id;
    T.customer_address_entity.push({ entity_id: addrId, entity_type_id: 2, parent_id: id, created_at: monthsAgo(30), is_active: 1 });
    V('customer_address_entity_varchar', addrId, ATTR.address.firstname, first);
    V('customer_address_entity_varchar', addrId, ATTR.address.lastname, last);
    if (group !== 1) V('customer_address_entity_varchar', addrId, ATTR.address.company, `Sample Sign Co ${id}`);
    V('customer_address_entity_text', addrId, ATTR.address.street, `${id} Sample Street\nUnit B`);
    V('customer_address_entity_varchar', addrId, ATTR.address.city, 'El Monte');
    V('customer_address_entity_varchar', addrId, ATTR.address.country_id, 'US');
    V('customer_address_entity_varchar', addrId, ATTR.address.region, 'California');
    V('customer_address_entity_int', addrId, ATTR.address.region_id, 12);
    V('customer_address_entity_varchar', addrId, ATTR.address.postcode, '91731');
    V('customer_address_entity_varchar', addrId, ATTR.address.telephone, phone);
    V('customer_entity_int', id, ATTR.customer.default_billing, addrId);
    V('customer_entity_int', id, ATTR.customer.default_shipping, addrId);
    if (id % 4 === 0) T.newsletter_subscriber.push({ subscriber_id: id, customer_id: id, subscriber_email: email, subscriber_status: 1 });
    if (id === 2) T.newsletter_subscriber.push({ subscriber_id: 2, customer_id: 2, subscriber_email: email, subscriber_status: 3 }); // unsubscribed
  }

  // Store credit, as the live store keeps it: the balance in the customer attribute credit_value, and a ledger in
  // credit_transaction (one row per change, with the balance before and after). Customers 1-12 (and 39, the duplicate
  // of 5); 13 spent all of theirs; customer 11's ledger doesn't add up to its balance.
  let hist = 1;
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 39]) {
    const amount = id === 13 ? 0 : id * 10 + 0.5;
    V('customer_entity_decimal', id, ATTR.customer.credit_value, money(amount));
    const parts = id === 11 ? [100, 20] : [amount + 25, -25];
    let run = 0;
    for (const [n, delta] of parts.entries()) {
      T.credit_transaction.push({ transaction_id: hist++, customer_id: id, type_transaction_id: delta > 0 ? 5 : 6, detail_transaction: 'sample', order_increment_id: null,
        amount_credit: money(delta), begin_balance: money(run), end_balance: money(run + delta), transaction_time: monthsAgo(3 - n), status: 'Completed',
        spent_credit: money(delta < 0 ? -delta : 0), received_credit: money(delta > 0 ? delta : 0) });
      run += delta;
    }
  }

  // Orders.
  let orderId = 0;
  let itemId = 0;
  let addrId = 0;
  let memoId = 0;
  const orders = T.sales_flat_order;
  function addOrder(o) {
    orderId++;
    const p = o.guest ? null : people[o.customer - 1];
    const lines = o.lines;
    let subtotal = 0;
    let parentRow = 0;
    for (const l of lines) {
      if (!l.child) { subtotal += l.rowTotal; parentRow = l.rowTotal; } else if (parentRow === 0) subtotal += l.rowTotal; // a bundle priced from its parts
    }
    const ship = o.ship ?? 25;
    const tax = o.tax ?? 0;
    const discount = o.discount ?? 0; // negative, as the old store keeps it
    const credit = o.credit ?? 0;
    const points = o.points ?? 0; // reward points spent, as money
    const fee = o.fee ?? 0; // the old store's extra fee on the order
    const grand = o.grandOverride ?? Math.round((subtotal + fee + ship + tax + discount - credit - points + (o.roundCent ?? 0)) * 100) / 100;
    const inc = String(100000000 + orderId);
    orders.push({
      entity_id: orderId, increment_id: inc, state: o.state, status: o.status, customer_id: p ? p.id : null, customer_is_guest: o.guest ? 1 : 0,
      customer_email: o.guest ? `guest${orderId}@example.com` : p.email.trim().toLowerCase(),
      customer_firstname: o.guest ? 'Guest' : p.first, customer_lastname: o.guest ? `Sample${orderId}` : p.last, customer_group_id: o.guest ? 0 : p.group,
      created_at: o.at, updated_at: o.at, base_currency_code: o.currency ?? 'USD', order_currency_code: o.currency ?? 'USD',
      base_subtotal: money(subtotal), base_shipping_amount: money(ship), base_tax_amount: money(tax), base_discount_amount: money(discount),
      base_customercredit_discount: money(credit), rewardpoints_base_discount: money(points), base_hidden_tax_amount: money(0), base_extra_fee_rule_amount: money(fee), base_grand_total: money(grand),
      base_total_refunded: money(o.refund ?? 0), shipping_description: 'UPS Ground', coupon_code: discount ? 'SAMPLE10' : null,
    });
    for (const type of ['billing', 'shipping']) {
      addrId++;
      T.sales_flat_order_address.push({ entity_id: addrId, parent_id: orderId, address_type: type, firstname: o.guest ? 'Guest' : p.first, lastname: o.guest ? 'Sample' : p.last,
        company: null, street: '1 Sample Street', city: 'El Monte', region: 'California', postcode: '91731', country_id: 'US', telephone: '(626) 555-0000', email: null });
    }
    T.sales_flat_order_payment.push({ entity_id: orderId, parent_id: orderId, method: o.method ?? 'authorizenet', cc_last4: '0000', cc_exp_year: '2030' }); // card columns: must be dropped as the dump is read
    let parentItem = null;
    for (const l of lines) {
      itemId++;
      const opts = l.options ? serialize({ options: l.options.map(([label, value]) => ({ label, value, print_value: value })), info_buyRequest: { qty: l.qty } }) : null;
      T.sales_flat_order_item.push({ item_id: itemId, order_id: orderId, parent_item_id: l.child ? parentItem : null, product_type: l.type ?? 'simple', sku: l.sku, name: l.name,
        qty_ordered: money(l.qty), base_price: money(l.rowTotal / l.qty), base_original_price: money(l.rowTotal / l.qty), base_price_incl_tax: money(l.rowTotal / l.qty),
        base_row_total: money(l.rowTotal), base_tax_amount: money(0), base_discount_amount: money(0), base_hidden_tax_amount: money(0), product_options: opts });
      if (!l.child) parentItem = itemId;
      l.itemId = itemId;
    }
    if (o.state === 'complete' || o.state === 'closed') T.sales_flat_shipment_track.push({ entity_id: orderId, parent_id: orderId, order_id: orderId, track_number: `1ZSAMPLE${orderId}`, title: 'UPS', carrier_code: 'ups', created_at: o.at });
    T.sales_flat_order_status_history.push({ entity_id: orderId, parent_id: orderId, comment: o.comment ?? null, status: o.status, created_at: o.at, entity_name: 'order' });
    if (o.refund) {
      memoId++;
      T.sales_flat_creditmemo.push({ entity_id: memoId, order_id: orderId, created_at: o.refundAt ?? o.at, base_grand_total: money(o.refund), base_adjustment: money(0), state: 2 });
      const first = lines.find((l) => !l.child);
      T.sales_flat_creditmemo_item.push({ entity_id: memoId, parent_id: memoId, order_item_id: first.itemId, qty: money(o.refundQty ?? first.qty), base_row_total: money(o.refund) });
    }
    return orderId;
  }
  const banner = (qty, each, extra = []) => ({ sku: '101-1001', name: '13oz Banner', qty, rowTotal: qty * each, options: [['Width (in)', '36'], ['Height (in)', '72'], ...extra] });

  // 47 complete orders within 24 months, by wholesale customers 1-30 (not 9's invalid email: it has none).
  for (let k = 0; k < 47; k++) {
    const customer = [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 14, 15, 16, 17, 18][k % 15];
    addOrder({ customer, at: monthsAgo((k % 22) + 1), state: 'complete', status: 'complete', lines: [banner(1 + (k % 3), 22.5, k % 5 === 0 ? [['Pole pockets', 'Top and bottom']] : [])],
      method: customer === 1 || customer === 2 ? 'purchaseorder' : 'authorizenet', tax: k % 7 === 0 ? 4.13 : 0, discount: k % 9 === 0 ? -2.25 : 0, credit: k === 3 ? 10 : 0, points: k === 4 ? 2 : 0 });
  }
  // Multi-line order with a configurable product (parent + child row) and a bundle priced from its parts.
  addOrder({ customer: 14, at: monthsAgo(2), state: 'complete', status: 'complete', lines: [
    { sku: 'CORO-4MM', name: 'Coroplast sign', qty: 2, rowTotal: 31.6, type: 'configurable', options: [['Thickness', '4mm']] },
    { sku: 'CORO-4MM-24x18', name: 'Coroplast sign', qty: 2, rowTotal: 0, child: true },
    { sku: 'KIT-1', name: 'Event kit', qty: 1, rowTotal: 0, type: 'bundle' },
    { sku: 'KIT-1-BANNER', name: 'Kit banner', qty: 1, rowTotal: 40, child: true },
    { sku: 'KIT-1-STAND', name: 'Kit stand', qty: 1, rowTotal: 35, child: true },
  ] });
  // Cancelled, fully refunded (closed) and partly refunded.
  addOrder({ customer: 15, at: monthsAgo(4), state: 'canceled', status: 'canceled', lines: [banner(1, 22.5)] });
  addOrder({ customer: 16, at: monthsAgo(5), state: 'closed', status: 'closed', lines: [banner(2, 22.5)], refund: 70, refundAt: monthsAgo(5, 20) });
  addOrder({ customer: 17, at: monthsAgo(6), state: 'complete', status: 'complete', lines: [banner(3, 22.5)], refund: 22.5, refundQty: 1, refundAt: monthsAgo(5, 2) });
  // Guests: two orders by guest emails.
  addOrder({ guest: true, at: monthsAgo(3), state: 'complete', status: 'complete', lines: [banner(1, 22.5)] });
  addOrder({ guest: true, at: monthsAgo(8), state: 'complete', status: 'complete', lines: [banner(1, 22.5)] });
  // In progress: one pending, one processing.
  addOrder({ customer: 18, at: monthsAgo(1, 28), state: 'new', status: 'pending', lines: [banner(1, 22.5)] });
  addOrder({ customer: 2, at: monthsAgo(1, 28), state: 'processing', status: 'processing', lines: [banner(2, 22.5)], method: 'purchaseorder' });
  // Doesn't add up (held back), and one not in US dollars (held back).
  addOrder({ customer: 12, at: monthsAgo(7), state: 'complete', status: 'complete', lines: [banner(1, 22.5)], grandOverride: 99.99 });
  addOrder({ customer: 12, at: monthsAgo(7), state: 'complete', status: 'complete', lines: [banner(1, 22.5)], currency: 'EUR' });
  // An extra fee on the order, and a total the old store rounded one cent above its parts (shipping takes the cent).
  addOrder({ customer: 14, at: monthsAgo(3, 10), state: 'complete', status: 'complete', lines: [banner(1, 22.5)], fee: 7.5 });
  addOrder({ customer: 15, at: monthsAgo(4, 10), state: 'complete', status: 'complete', lines: [banner(1, 22.5)], roundCent: 0.01 });
  // Older than 24 months: history file only. Customer 19 used a purchase order only back then (not a company).
  addOrder({ customer: 19, at: monthsAgo(26), state: 'complete', status: 'complete', lines: [banner(1, 22.5)], method: 'purchaseorder' });
  addOrder({ customer: 20, at: monthsAgo(29), state: 'complete', status: 'complete', lines: [banner(4, 22.5)] });
  addOrder({ customer: 3, at: monthsAgo(28), state: 'complete', status: 'complete', lines: [banner(1, 22.5)] });
  return T;
}

// Compared as URLs so it also holds on Windows (backslashes, drive letter).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) { console.error('usage: sample-export.mjs <out.sql>'); process.exit(2); }
  writeFileSync(out, writeDump(buildSample()));
  console.log('sample dump written (made-up data only)');
}
