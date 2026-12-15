// Turns the old store's database dump into clean files for the Shopify load (design §3).
// Runs on the owner's computer. It prints and writes counts and totals only to report.txt;
// names, emails, addresses and order lines go only to the clean files beside it.
//
// Usage: node scripts/migrate/transform.mjs <dump.sql> <out-dir> [--as-of "YYYY-MM-DD HH:MM:SS"]
//   [--prefix mage_] [--po-methods purchaseorder]
//   [--wholesale-groups "wholesale"] [--credit-map credit-map.json]
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseDumpFile } from './sql.mjs';
import { lineOptions } from './php.mjs';

// The old store adds each custom option's code to a line's SKU (401-1003-<option codes>); Shopify gets the product code
// (401-1003), as the old admin shows it (spot check, 12 Dec). A SKU in another form is kept as it is.
export const shortSku = (sku) => /^(\d{3}-\d{4}[A-Z]?)-/.exec(sku ?? '')?.[1] ?? sku;
import { pathToFileURL } from 'node:url';

export const CREDIT_CAP_CENTS = 1_500_000; // Shopify: $15,000 per store-credit account
const IN_PROGRESS = new Set(['new', 'pending', 'processing', 'holded', 'payment_review', 'pending_payment']);
const CUSTOMER_ATTRS = new Set(['firstname', 'lastname', 'default_billing', 'default_shipping']);
const ADDRESS_ATTRS = new Set(['firstname', 'lastname', 'company', 'street', 'city', 'country_id', 'region', 'region_id', 'postcode', 'telephone']);
// The only columns kept as the dump is read. Everything else (card details in the payment table, IP addresses,
// dates of birth on orders and the rest) is dropped before it is held in memory.
const EAV = ['entity_id', 'attribute_id', 'value', 'entity_type_id'];
export const COLUMNS = {
  customer_entity: ['entity_id', 'email', 'group_id', 'created_at'],
  customer_address_entity: ['entity_id', 'parent_id'],
  eav_attribute: ['attribute_id', 'entity_type_id', 'attribute_code'],
  eav_entity_type: ['entity_type_id', 'entity_type_code'],
  customer_group: ['customer_group_id', 'customer_group_code', 'tax_class_id'],
  tax_class: ['class_id', 'class_name'],
  directory_country_region: ['region_id', 'code', 'country_id', 'default_name'],
  newsletter_subscriber: ['customer_id', 'subscriber_email', 'subscriber_status'],
  sales_flat_order: ['entity_id', 'increment_id', 'state', 'status', 'customer_id', 'customer_is_guest', 'customer_email', 'customer_firstname', 'customer_lastname', 'created_at',
    'base_currency_code', 'order_currency_code', 'base_shipping_amount', 'base_tax_amount', 'base_discount_amount', 'base_grand_total', 'base_hidden_tax_amount', 'shipping_description', 'coupon_code'],
  sales_flat_order_item: ['item_id', 'order_id', 'parent_item_id', 'product_type', 'sku', 'name', 'qty_ordered', 'base_price', 'base_original_price', 'base_price_incl_tax', 'base_row_total',
    'base_tax_amount', 'base_hidden_tax_amount', 'product_options'],
  sales_flat_order_address: ['parent_id', 'address_type', 'firstname', 'lastname', 'company', 'street', 'city', 'region', 'region_id', 'postcode', 'country_id', 'telephone'],
  sales_flat_order_payment: ['parent_id', 'method'],
  sales_flat_order_status_history: ['parent_id', 'comment'],
  sales_flat_shipment_track: ['order_id', 'track_number', 'title', 'carrier_code', 'created_at'],
  sales_flat_shipment: ['order_id', 'created_at'],
  sales_flat_creditmemo: ['entity_id', 'order_id', 'created_at', 'base_grand_total', 'state'],
  sales_flat_creditmemo_item: ['parent_id', 'order_item_id', 'qty'],
};
for (const t of ['customer_entity', 'customer_address_entity']) for (const sfx of ['varchar', 'int', 'text', 'datetime', 'decimal']) COLUMNS[`${t}_${sfx}`] = EAV;

// keep(table, column) for the reader: named columns of known tables, plus the credit map's own columns.
export function keepColumns(creditMap = DEFAULT_CREDIT_MAP) {
  const cols = Object.fromEntries(Object.entries(COLUMNS).map(([t, c]) => [t, new Set(c)]));
  cols.sales_flat_order = new Set([...cols.sales_flat_order, ...Object.values(creditMap.order).filter(Boolean)]);
  cols[creditMap.history.table] = new Set(Object.values({ ...creditMap.history, table: undefined }).filter(Boolean));
  // Every base_* amount on an order is kept too: the report names which one explains an order whose total doesn't add up.
  return (t, c) => !cols[t] || cols[t].has(c) || (t === 'sales_flat_order' && /^base_/.test(c));
}

// The live store's credit extension (checked read-only, 8 Dec; design §2.1): each customer's balance is the customer
// attribute `credit_value`, and `credit_transaction` is its ledger, one row per change with the balance after it.
export const DEFAULT_CREDIT_MAP = {
  balance: { attribute: 'credit_value' },
  history: { table: 'credit_transaction', id: 'transaction_id', customer: 'customer_id', delta: 'amount_credit', end: 'end_balance' },
  // Columns on sales_flat_order: what credit, gift cards and reward points paid (positive). null when the store has none.
  // fee: an extra charge on the order (the live store's fee extension); a dump without the column reads as no fee.
  order: { credit: 'base_customercredit_discount', gift: null, points: 'rewardpoints_base_discount', fee: 'base_extra_fee_rule_amount' },
};

// The tables design §2 names; every other table in the dump is skipped unread.
export const SOURCE_TABLES = new Set(['customer_entity', 'customer_entity_varchar', 'customer_entity_int', 'customer_entity_datetime', 'customer_entity_text', 'customer_entity_decimal',
  'eav_attribute', 'eav_entity_type', 'customer_group', 'tax_class', 'customer_address_entity', 'customer_address_entity_varchar', 'customer_address_entity_int', 'customer_address_entity_text',
  'customer_address_entity_decimal', 'customer_address_entity_datetime', 'directory_country_region', 'newsletter_subscriber', 'sales_flat_order', 'sales_flat_order_item', 'sales_flat_order_address',
  'sales_flat_order_payment', 'sales_flat_order_status_history', 'sales_flat_shipment_track', 'sales_flat_shipment', 'sales_flat_creditmemo', 'sales_flat_creditmemo_item']);
// A credit map from the defaults and an override, merged part by part, so naming one column keeps the others.
export const creditMapFrom = (override = {}) => ({
  balance: { ...DEFAULT_CREDIT_MAP.balance, ...(override.balance ?? {}) },
  history: { ...DEFAULT_CREDIT_MAP.history, ...(override.history ?? {}) },
  order: { ...DEFAULT_CREDIT_MAP.order, ...(override.order ?? {}) },
});

// The tables to read: design §2's, plus the credit extension's ledger named in the credit map.
export const sourceTables = (creditMap = DEFAULT_CREDIT_MAP) => new Set([...SOURCE_TABLES, creditMap.history.table]);

// Reads a dump file and runs the transform (what the command line does).
export function transformFile(path, opts = {}) {
  const creditMap = creditMapFrom(opts.creditMap);
  const tables = parseDumpFile(path, { prefix: opts.prefix ?? '', tables: sourceTables(creditMap), keep: keepColumns(creditMap) });
  return transform(tables, { ...opts, creditMap });
}

// Money to whole cents from the decimal text itself (no float), rounding half away from zero.
export function cents(v) {
  if (v === null || v === undefined || v === '') return 0;
  const m = /^\s*(-?)(\d*)(?:\.(\d*))?\s*$/.exec(typeof v === 'number' ? v.toFixed(6) : String(v));
  if (!m || !/\d/.test((m[2] ?? '') + (m[3] ?? ''))) throw new Error('not an amount');
  const frac = (m[3] ?? '').padEnd(3, '0');
  let c = Number(m[2] || '0') * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) c += 1;
  return m[1] && c ? -c : c;
}
const normEmail = (e) => (e ?? '').trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);

export function normPhone(raw) {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 10 && /^[2-9]/.test(d)) return '+1' + d;
  if (d.length === 11 && d[0] === '1' && /^[2-9]/.test(d[1])) return '+' + d;
  return null;
}

// An address keeps its number: international form when it is a valid US number, else as written.
const addrPhone = (raw) => normPhone(raw) ?? (String(raw ?? '').trim() || null);

// A Magento time (UTC) as the day it was in the shop's time zone, e.g. "Mar 4, 2025".
// A zero or unreadable time gives null, so no order ever shows "Invalid Date".
export const shipDay = (t) => {
  const d = new Date(String(t).replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric' });
};
// A real Magento time: MySQL's zero date (0000-00-00 ...) would sort first and is no date.
const realTime = (t) => Boolean(t) && !String(t).startsWith('0000') && shipDay(t) !== null;

function minusMonths(asOf, months) {
  const d = new Date(asOf.replace(' ', 'T') + 'Z');
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}
const iso = (t) => (t ? t.replace(' ', 'T') + 'Z' : null);

function eavReader(tables, entityCode, allowed) {
  const typeId = (tables.eav_entity_type ?? []).find((t) => t.entity_type_code === entityCode)?.entity_type_id;
  if (typeId === undefined) throw new Error(`STOP: eav_entity_type has no "${entityCode}" (table missing or wrong --prefix). Nothing written.`);
  const codes = new Map();
  for (const a of tables.eav_attribute ?? []) if (String(a.entity_type_id) === String(typeId) && allowed.has(a.attribute_code)) codes.set(String(a.attribute_id), a.attribute_code);
  const out = new Map();
  const base = entityCode === 'customer' ? 'customer_entity' : 'customer_address_entity';
  for (const suffix of ['varchar', 'int', 'text', 'datetime', 'decimal']) {
    for (const r of tables[`${base}_${suffix}`] ?? []) {
      const code = codes.get(String(r.attribute_id));
      if (!code) continue; // not allow-listed: password hash, tokens, date of birth and the rest are never copied
      const e = String(r.entity_id);
      if (!out.has(e)) out.set(e, {});
      out.get(e)[code] = r.value;
    }
  }
  return out;
}

// One customer attribute's values (customer id -> value), read from customer_entity_decimal.
function customerDecimal(tables, code) {
  const typeId = (tables.eav_entity_type ?? []).find((t) => t.entity_type_code === 'customer')?.entity_type_id;
  const id = (tables.eav_attribute ?? []).find((a) => String(a.entity_type_id) === String(typeId) && a.attribute_code === code)?.attribute_id;
  const out = new Map();
  if (id === undefined) return out;
  for (const r of tables.customer_entity_decimal ?? []) if (String(r.attribute_id) === String(id)) out.set(String(r.entity_id), r.value);
  return out;
}

export function transform(tables, opts = {}) {
  // Counted back from the export, never from the clock: by default, the newest order in the dump.
  const asOf = opts.asOf ?? (tables.sales_flat_order ?? []).reduce((m, o) => (o.created_at > m ? o.created_at : m), '');
  if (!asOf) throw new Error('STOP: no export date (--as-of) and no orders to take it from.');
  const cutoff = minusMonths(asOf, 24);
  const poMethods = new Set(opts.poMethods ?? ['purchaseorder']);
  const exemptClasses = new Set((opts.exemptTaxClasses ?? []).map((s) => s.toLowerCase()));
  const wholesaleRe = new RegExp(opts.wholesaleGroups ?? 'wholesale', 'i');
  const creditMap = creditMapFrom(opts.creditMap);
  const R = {}; // report: counts and totals only
  const custAttrsFor = (code) => customerDecimal(tables, code);
  const count = (k, n = 1) => { R[k] = (R[k] ?? 0) + n; };
  const band = (c) => { const a = Math.abs(c); return a === 0 ? '0' : a === 1 ? '1 cent' : a < 100 ? '2-99 cents' : a <= 2000 ? '$1-$20' : 'over $20'; };
  // Counts only: why an order's parts don't add up to its total (the gap's size and sign, and any amount column equal to it).
  const USED = new Set(['base_shipping_amount', 'base_tax_amount', 'base_discount_amount', 'base_grand_total', ...(creditMap.order.fee ? [creditMap.order.fee] : [])]);
  const gapChecks = (o, gap, sub) => {
    count(`check: order gap (parts minus total) ${gap > 0 ? 'positive' : 'negative'}, ${band(gap)}`);
    const num = (v) => v !== null && v !== undefined && /^\s*-?\d*\.?\d+\s*$/.test(String(v));
    if (num(o.base_subtotal) && cents(o.base_subtotal) !== sub) count(`check: order lines differ from base_subtotal by ${band(cents(o.base_subtotal) - sub)}`);
    for (const [c, v] of Object.entries(o)) {
      if (!/^base_/.test(c) || /_rate$|qty/.test(c) || USED.has(c) || !num(v)) continue; // amounts only, not rates or quantities
      const x = cents(v);
      if (x && Math.abs(x) === Math.abs(gap)) count(`check: order gap equals ${x === gap ? '' : 'minus '}${c}`);
    }
  };

  // --- Groups and tax classes
  const taxClass = new Map((tables.tax_class ?? []).map((t) => [String(t.class_id), t.class_name]));
  const groups = new Map((tables.customer_group ?? []).map((g) => [String(g.customer_group_id), { code: g.customer_group_code, taxClass: taxClass.get(String(g.tax_class_id)) ?? '' }]));
  const regions = new Map((tables.directory_country_region ?? []).map((r) => [String(r.region_id), r.code]));
  const regionByName = new Map((tables.directory_country_region ?? []).filter((r) => r.default_name).map((r) => [`${r.country_id}|${String(r.default_name).toLowerCase()}`, r.code]));
  const province = (regionId, name, country) => regions.get(String(regionId)) ?? regionByName.get(`${country}|${String(name ?? '').toLowerCase()}`) ?? name ?? null;

  // --- Tax-inclusive prices stop the run (design §3)
  // An unreadable amount stops the run, naming the table and the old id, never the value.
  const amt = (v, table, id) => { try { return cents(v); } catch { throw new Error(`STOP: an amount in ${table} (old id ${id}) could not be read. Nothing written.`); } };
  const hidden = (tables.sales_flat_order ?? []).some((o) => amt(o.base_hidden_tax_amount, 'sales_flat_order', o.entity_id) !== 0) || (tables.sales_flat_order_item ?? []).some((i) => amt(i.base_hidden_tax_amount, 'sales_flat_order_item', i.item_id) !== 0);
  const L = (i, col) => amt(i[col], 'sales_flat_order_item', i.item_id);
  const inclLine = (tables.sales_flat_order_item ?? []).some((i) => L(i, 'base_tax_amount') !== 0 && L(i, 'base_original_price') === L(i, 'base_price_incl_tax') && L(i, 'base_price') !== L(i, 'base_price_incl_tax'));
  if (hidden || inclLine) throw new Error('STOP: the old store looks like it priced with tax included; the totals rule in design §3 does not hold. Nothing written.');

  // --- Addresses
  const addrAttrs = eavReader(tables, 'customer_address', ADDRESS_ATTRS);
  const addressOf = (id) => {
    const a = addrAttrs.get(String(id));
    if (!a) return null;
    const [address1, ...rest] = String(a.street ?? '').split('\n');
    return {
      firstName: a.firstname ?? '', lastName: a.lastname ?? '', company: a.company || null, address1: address1 || '', address2: rest.join(', ') || null,
      city: a.city ?? '', provinceCode: province(a.region_id, a.region, a.country_id), zip: a.postcode ?? '', countryCode: a.country_id ?? '', phone: addrPhone(a.telephone),
    };
  };
  const addressesByCustomer = new Map();
  for (const a of tables.customer_address_entity ?? []) {
    const k = String(a.parent_id);
    if (!addressesByCustomer.has(k)) addressesByCustomer.set(k, []);
    addressesByCustomer.get(k).push(String(a.entity_id));
  }

  // --- Orders, read once: last order date per account and purchase-order use in 24 months
  const orders = tables.sales_flat_order ?? [];
  const payMethod = new Map((tables.sales_flat_order_payment ?? []).map((p) => [String(p.parent_id), p.method]));
  const lastOrder = new Map();
  const poIn24 = new Set();
  for (const o of orders) {
    if (!o.customer_id) continue;
    const k = String(o.customer_id);
    if (!lastOrder.has(k) || lastOrder.get(k) < o.created_at) lastOrder.set(k, o.created_at);
    if (o.created_at >= cutoff && poMethods.has(payMethod.get(String(o.entity_id)))) poIn24.add(k);
  }
  for (const m of new Set(payMethod.values())) count(`payment method "${m}" (orders)`, [...payMethod.values()].filter((x) => x === m).length);

  // --- Store credit per account: the balance attribute, checked against its ledger (sum of changes and the latest balance)
  const creditByAccount = new Map();
  const ledger = new Map(); // customer id -> { sum, lastId, lastEnd }
  const H = creditMap.history;
  for (const h of tables[H.table] ?? []) {
    const k = String(h[H.customer]);
    const e = ledger.get(k) ?? { sum: 0, lastId: -Infinity, lastEnd: 0 };
    e.sum += amt(h[H.delta], H.table, k);
    if (Number(h[H.id]) > e.lastId) { e.lastId = Number(h[H.id]); e.lastEnd = amt(h[H.end], H.table, k); }
    ledger.set(k, e);
  }
  const creditAttr = custAttrsFor(creditMap.balance.attribute);
  if ([...ledger.values()].some((l) => l.lastEnd !== 0) && !creditAttr.size) throw new Error(`STOP: the credit ledger has rows but no customer has a "${creditMap.balance.attribute}" value (customer_entity_decimal missing from the export, or another attribute name). Nothing written.`);
  for (const k of new Set([...creditAttr.keys(), ...ledger.keys()])) {
    const amount = creditAttr.has(k) ? amt(creditAttr.get(k), 'customer_entity_decimal', k) : 0;
    if (creditAttr.has(k) && amount === 0 && Number(creditAttr.get(k)) !== 0) count('check: credit balances under half a cent (count as zero)');
    const l = ledger.get(k);
    let held = null;
    if (amount < 0) held = 'negative credit balance';
    else if (l && l.lastEnd === amount && l.sum !== amount) count(`credit: changes don't add up to the balance by ${band(l.sum - amount)} (rounding; the balance and the ledger's latest balance agree, loaded)`);
    else if (l && l.lastEnd !== amount) {
      held = 'credit balance differs from its transactions';
      count(`check: credit held: latest ledger balance ${l.lastEnd === amount ? 'equals' : `differs by ${band(l.lastEnd - amount)} from`} the balance; sum of changes ${l.sum === amount ? 'equals' : `differs by ${band(l.sum - amount)} from`} it`);
    }
    else if (!l && amount !== 0) held = 'credit balance has no transactions';
    if (amount === 0 && !held) { count('credit: zero balances skipped'); continue; }
    // Held: the larger of the two figures is what is at stake for the owner.
    creditByAccount.set(k, { cents: held && l && amount >= 0 ? Math.max(amount, l.lastEnd) : amount, held });
  }

  // --- Customers: one per email, merged by the rule in design §3
  const custAttrs = eavReader(tables, 'customer', CUSTOMER_ATTRS);
  const byEmail = new Map();
  const held = []; // { kind, reason, oldIds } only: never a name or email
  const heldEmails = new Set();
  let heldCreditCents = 0;
  let heldNegativeCents = 0;
  const addHeldCredit = (c) => { if (c < 0) heldNegativeCents += c; else heldCreditCents += c; };
  for (const c of tables.customer_entity ?? []) {
    const email = normEmail(c.email);
    count('customers: accounts read');
    if (!validEmail(email)) { held.push({ kind: 'customer', reason: 'invalid email', oldIds: [String(c.entity_id)] }); continue; }
    if (!byEmail.has(email)) byEmail.set(email, []);
    byEmail.get(email).push(c);
  }
  const customers = [];
  const customerByAccount = new Map();
  const usedPhones = new Set();
  const sortedEmails = [...byEmail.keys()].sort();
  for (const email of sortedEmails) {
    const accounts = byEmail.get(email);
    const facts = accounts.map((c) => {
      const g = groups.get(String(c.group_id)) ?? { code: '', taxClass: '' };
      return { c, wholesale: wholesaleRe.test(g.code), exempt: exemptClasses.has(g.taxClass.toLowerCase()), group: String(c.group_id), taxClass: g.taxClass };
    });
    if (accounts.length > 1) {
      count('customers: emails shared by more than one account');
      if (new Set(facts.map((f) => f.group)).size > 1 || new Set(facts.map((f) => f.taxClass)).size > 1) {
        held.push({ kind: 'customer', reason: 'duplicate email with a different group or tax class', oldIds: accounts.map((c) => String(c.entity_id)) });
        heldEmails.add(email);
        continue;
      }
    }
    facts.sort((a, b) => {
      const la = lastOrder.get(String(a.c.entity_id)) ?? '';
      const lb = lastOrder.get(String(b.c.entity_id)) ?? '';
      if (la !== lb) return la < lb ? 1 : -1;
      if (a.c.created_at !== b.c.created_at) return a.c.created_at < b.c.created_at ? 1 : -1;
      return Number(b.c.entity_id) - Number(a.c.entity_id);
    });
    const win = facts[0];
    const oldIds = facts.map((f) => String(f.c.entity_id));
    const attrs = custAttrs.get(oldIds[0]) ?? {};
    const addrIds = [];
    for (const key of ['default_billing', 'default_shipping']) if (attrs[key] && !addrIds.includes(String(attrs[key]))) addrIds.push(String(attrs[key]));
    for (const id of oldIds) for (const a of addressesByCustomer.get(id) ?? []) if (!addrIds.includes(a)) addrIds.push(a);
    const shipId = attrs.default_shipping ? String(attrs.default_shipping) : addrIds[0];
    const addresses = addrIds.map(addressOf).filter(Boolean);
    const defaultShipping = addressOf(shipId) ?? addresses[0] ?? null;
    const billing = addresses[0] ?? null;
    let phone = null;
    const rawPhone = normPhone(billing?.phone);
    if (!rawPhone) { if (addrIds.length) count('customers: phone invalid or missing (kept off the account)'); }
    else if (usedPhones.has(rawPhone)) count('customers: phone already on another customer (kept on the address only)');
    else { phone = rawPhone; usedPhones.add(rawPhone); }
    let creditCents = 0;
    let creditHeld = null;
    for (const id of oldIds) {
      const cr = creditByAccount.get(id);
      if (cr) { creditCents += cr.cents; creditHeld = creditHeld ?? cr.held; }
    }
    if (creditCents > CREDIT_CAP_CENTS) creditHeld = creditHeld ?? 'credit above the $15,000 Shopify limit';
    const lastAny = oldIds.map((id) => lastOrder.get(id) ?? '').sort().pop();
    const tags = ['magento-import', win.wholesale ? 'wholesale' : 'retail'];
    if (!lastAny || lastAny < cutoff) tags.push('inactive-24m');
    const subscribed = (tables.newsletter_subscriber ?? []).some((s) => String(s.subscriber_status) === '1' && (oldIds.includes(String(s.customer_id)) || normEmail(s.subscriber_email) === email));
    const record = {
      key: email, oldIds, email, firstName: attrs.firstname ?? '', lastName: attrs.lastname ?? '', phone, addresses, tags,
      taxExempt: win.exempt, marketingSubscribed: subscribed, createdAt: iso(facts.map((f) => f.c.created_at).sort()[0]),
      company: billing?.company ?? null, defaultShipping, isCompany: oldIds.some((id) => poIn24.has(id)), source: 'account',
    };
    customers.push(record);
    for (const id of oldIds) customerByAccount.set(id, record);
    if (accounts.length > 1) count('customers: accounts merged into one', accounts.length - 1);
    if (creditCents || creditHeld) {
      if (creditHeld) { held.push({ kind: 'credit', reason: creditHeld, oldIds }); addHeldCredit(creditCents); }
      else record.creditCents = creditCents;
    }
  }

  for (const [acct, cr] of creditByAccount) {
    if (customerByAccount.has(acct)) continue;
    count('credit: balances on customers held back or missing');
    addHeldCredit(cr.cents);
  }

  // --- Orders
  if (orders.length) {
    const cols = new Set(Object.keys(orders[0]));
    if (creditMap.order.credit == null) count('credit paid on orders: no column (set to none in the credit map)');
    else if (!cols.has(creditMap.order.credit)) throw new Error(`STOP: sales_flat_order has no "${creditMap.order.credit}" column for credit paid on an order; name the credit extension's column in --credit-map. Nothing written.`);
    if (creditMap.order.gift && !cols.has(creditMap.order.gift)) creditMap.order = { ...creditMap.order, gift: null };
    if (creditMap.order.points && !cols.has(creditMap.order.points)) creditMap.order = { ...creditMap.order, points: null };
  }
  const itemsByOrder = new Map();
  for (const i of tables.sales_flat_order_item ?? []) {
    const k = String(i.order_id);
    if (!itemsByOrder.has(k)) itemsByOrder.set(k, []);
    itemsByOrder.get(k).push(i);
  }
  const groupBy = (rows, key) => {
    const m = new Map();
    for (const r of rows ?? []) { const k = String(r[key]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  };
  const orderAddr = groupBy(tables.sales_flat_order_address, 'parent_id');
  const tracks = groupBy(tables.sales_flat_shipment_track, 'order_id');
  const shipments = groupBy(tables.sales_flat_shipment, 'order_id');
  const comments = groupBy(tables.sales_flat_order_status_history, 'parent_id');
  const memos = groupBy(tables.sales_flat_creditmemo, 'order_id');
  const memoItems = groupBy(tables.sales_flat_creditmemo_item, 'parent_id');
  const toAddr = (a) => (a ? { firstName: a.firstname ?? '', lastName: a.lastname ?? '', company: a.company || null, address1: String(a.street ?? '').split('\n')[0], address2: String(a.street ?? '').split('\n').slice(1).join(', ') || null, city: a.city ?? '', provinceCode: province(a.region_id, a.region, a.country_id), zip: a.postcode ?? '', countryCode: a.country_id ?? '', phone: addrPhone(a.telephone) } : null);

  const out24 = [];
  const historyOrders = [];
  const historyLines = [];
  const guestCustomers = new Map();
  const customerByKey = new Map(customers.map((c) => [c.key, c]));
  let sum24 = 0;
  for (const o of orders) {
    const id = String(o.entity_id);
    try { orderOne(o, id); } catch (e) {
      if (e.message === 'not an amount') throw new Error(`STOP: an amount on old order id ${id} (sales_flat_order, its lines or refunds) could not be read. Nothing written.`);
      throw e;
    }
  }
  function orderOne(o, id) {
    const items = itemsByOrder.get(id) ?? [];
    const children = groupBy(items.filter((i) => i.parent_item_id), 'parent_item_id');
    const lines = [];
    let badOptions = false;
    for (const i of items.filter((x) => !x.parent_item_id)) {
      let row = cents(i.base_row_total);
      const kids = children.get(String(i.item_id)) ?? [];
      if (row === 0 && kids.length) row = kids.reduce((s, k) => s + cents(k.base_row_total), 0); // a bundle priced from its parts
      const qty = Number(i.qty_ordered);
      const { options, bad } = lineOptions(i.product_options);
      badOptions ||= bad;
      const parts = kids.length && i.product_type === 'bundle' ? [{ label: 'Includes', value: kids.map((k) => `${Number(k.qty_ordered)} x ${k.name}`).join('; ') }] : [];
      const unit = cents(i.base_price);
      const even = Number.isInteger(qty) && qty > 0 && unit * qty === row;
      const sku = shortSku(i.sku);
      if (sku !== i.sku) count('order lines: SKU shortened to the product code');
      lines.push({ oldItemId: String(i.item_id), title: i.name, sku, quantity: even ? qty : 1, unitCents: even ? unit : row, rowCents: row, qtyOrdered: String(qty), properties: [...options, ...parts, ...(even ? [] : [{ label: 'Quantity ordered', value: String(qty) }])] });
    }
    const sub = lines.reduce((s, l) => s + l.rowCents, 0);
    let ship = cents(o.base_shipping_amount);
    let tax = cents(o.base_tax_amount);
    const fee = creditMap.order.fee ? cents(o[creditMap.order.fee]) : 0; // an extra charge, shown as its own line
    let disc = cents(o.base_discount_amount); // negative in the old store
    const credit = creditMap.order.credit != null ? cents(o[creditMap.order.credit]) : 0;
    const gift = creditMap.order.gift ? cents(o[creditMap.order.gift]) : 0;
    const points = creditMap.order.points ? cents(o[creditMap.order.points]) : 0; // reward points spent, as money (positive)
    const grand = cents(o.base_grand_total);
    const email = normEmail(o.customer_email);
    const topOf = new Map(items.map((i) => [String(i.item_id), i.parent_item_id ? String(i.parent_item_id) : String(i.item_id)]));
    const refunds = (memos.get(id) ?? []).filter((m) => m.state === undefined || m.state === null || String(m.state) === '2').map((m) => {
      const lineMap = new Map();
      for (const mi of memoItems.get(String(m.entity_id)) ?? []) {
        const top = topOf.get(String(mi.order_item_id));
        if (!top) { count('refunds: lines pointing at no order line (left out)'); continue; }
        if (top !== String(mi.order_item_id)) continue; // a child row: its parent's line carries the refund
        lineMap.set(top, (lineMap.get(top) ?? 0) + Number(mi.qty));
      }
      return { at: iso(m.created_at), cents: cents(m.base_grand_total), lines: [...lineMap].filter(([, q]) => q > 0).map(([oldItemId, quantity]) => ({ oldItemId, quantity })) };
    });
    const refunded = refunds.reduce((s, r) => s + r.cents, 0);
    const status = o.state === 'canceled' ? 'cancelled' : IN_PROGRESS.has(o.state) ? 'in-progress' : 'finished';
    const addrs = orderAddr.get(id) ?? [];
    const billing = toAddr(addrs.find((a) => a.address_type === 'billing'));
    const shipping = toAddr(addrs.find((a) => a.address_type === 'shipping'));
    const name = `#M${o.increment_id}`;
    const note = (comments.get(id) ?? []).map((c) => c.comment).filter(Boolean).join('\n') || null;
    const tracking = (tracks.get(id) ?? []).map((t) => ({ number: t.track_number, company: t.title || t.carrier_code }));
    // The old store's ship date (12 Dec, owner): Shopify can't take a past fulfilment date, so it goes on the order as a
    // note in Additional details. The first shipment, else the first tracking number, shown as the shop's Pacific day.
    const shipAt = [shipments.get(id), tracks.get(id)].map((rs) => (rs ?? []).map((r) => r.created_at).filter(realTime).sort()[0]).find(Boolean);
    historyOrders.push({ order: name, placed: o.created_at, status: o.status, email, first_name: o.customer_firstname ?? '', last_name: o.customer_lastname ?? '', company: billing?.company ?? '',
      subtotal: (sub / 100).toFixed(2), fee: (fee / 100).toFixed(2), shipping: (ship / 100).toFixed(2), tax: (tax / 100).toFixed(2), discount: (disc / 100).toFixed(2), credit_used: (credit / 100).toFixed(2), gift_card: (gift / 100).toFixed(2), points_used: (points / 100).toFixed(2),
      total: (grand / 100).toFixed(2), refunded: (refunded / 100).toFixed(2), currency: o.base_currency_code, shipping_method: o.shipping_description ?? '', payment_method: payMethod.get(id) ?? '', tracking: tracking.map((t) => t.number).join(' ') });
    for (const l of lines) historyLines.push({ order: name, sku: l.sku, name: l.title, options: l.properties.map((p) => `${p.label}: ${p.value}`).join('; '), quantity: l.qtyOrdered, row_total: (l.rowCents / 100).toFixed(2) });
    count('orders: read (history file)');
    if (o.created_at < cutoff) return;
    count('orders: in the last 24 months');
    if (o.base_currency_code !== 'USD' || (o.order_currency_code && o.order_currency_code !== 'USD')) { held.push({ kind: 'order', reason: 'not in US dollars', oldIds: [id] }); return; }
    if (fee < 0) { held.push({ kind: 'order', reason: 'negative extra fee', oldIds: [id] }); return; }
    if (credit < 0 || points < 0 || gift < 0) { held.push({ kind: 'order', reason: 'negative credit, points or gift card amount', oldIds: [id] }); return; }
    // Credit and points are each either taken off after the discount or already inside it: the first way that adds up is used.
    // Inside the discount, credit is taken back out of it (it is a payment); points stay in it (they are a discount).
    let discountCents = null;
    let rounding = null; // the first placement that is off by exactly one cent: the old store rounded the total once, the parts each
    const PLACES = [[false, false, 'after the discount'], [true, true, 'inside the discount'], [true, false, 'credit inside, points after'], [false, true, 'points inside, credit after']];
    const settle = (cIn, pIn, label) => {
      discountCents = -disc + (pIn ? 0 : points) - (cIn ? credit : 0);
      if (credit || points) count(`orders: credit or points ${label}`);
    };
    for (const [cIn, pIn, label] of PLACES) {
      if ((cIn && !credit) || (pIn && !points)) continue;
      const gap = sub + fee + ship + tax + disc - gift - (cIn ? 0 : credit) - (pIn ? 0 : points) - grand;
      if (gap === 0) { settle(cIn, pIn, label); break; }
      if (Math.abs(gap) === 1 && !rounding) rounding = { cIn, pIn, label, gap };
    }
    if (discountCents === null && rounding) {
      // The cent goes to shipping, else tax, else the discount, so the order's total is the old total to the cent.
      const fix = -rounding.gap;
      let where = null;
      if (ship > 0 && ship + fix >= 0) { ship += fix; where = 'shipping'; }
      else if (tax > 0 && tax + fix >= 0) { tax += fix; where = 'tax'; }
      else if (disc + fix <= 0) { disc += fix; where = 'discount'; }
      if (where) settle(rounding.cIn, rounding.pIn, rounding.label);
      rounding.where = where;
    }
    if (discountCents === null) { gapChecks(o, sub + fee + ship + tax + disc - gift - credit - points - grand, sub); held.push({ kind: 'order', reason: 'order total does not add up', oldIds: [id] }); return; }
    if (discountCents < 0) { held.push({ kind: 'order', reason: 'credit counted inside a discount that does not hold it', oldIds: [id] }); return; }
    if (discountCents > sub) { held.push({ kind: 'order', reason: 'discount larger than the items (Shopify cannot take it off items)', oldIds: [id] }); return; }
    if (badOptions) count('orders: lines whose options could not be read (kept without options)');
    let customerKey = null;
    const acct = o.customer_id ? customerByAccount.get(String(o.customer_id)) : null;
    if (acct) customerKey = acct.key;
    else if (o.customer_id && !acct) { held.push({ kind: 'order', reason: 'its customer is held back', oldIds: [id] }); return; }
    else if (heldEmails.has(email)) { held.push({ kind: 'order', reason: 'its customer is held back', oldIds: [id] }); return; }
    else if (validEmail(email)) {
      const existing = customerByKey.get(email);
      if (existing) customerKey = existing.key;
      else {
        if (!guestCustomers.has(email)) guestCustomers.set(email, { key: email, oldIds: [], email, firstName: o.customer_firstname ?? '', lastName: o.customer_lastname ?? '', phone: null, addresses: billing ? [billing] : [], tags: ['magento-import', 'guest-order'], taxExempt: false, marketingSubscribed: false, createdAt: iso(o.created_at), company: null, isCompany: false, source: 'guest' });
        customerKey = email;
      }
      count('orders: guest orders');
    } else { held.push({ kind: 'order', reason: 'guest order with an invalid email', oldIds: [id] }); return; }
    const customer = acct ?? null;
    if (rounding?.where) count(`orders: one cent of rounding put on ${rounding.where}`);
    const shippedAt = status === 'finished' && shipAt ? shipDay(shipAt) : null;
    if (status === 'finished') count(shippedAt ? 'ship dates: finished orders with an old ship date' : 'ship dates: finished orders with no ship date in the export');
    out24.push({
      oldId: id, name, email, customerKey, processedAt: iso(o.created_at), status, financial: refunded && refunded >= grand + credit + gift ? 'refunded' : refunded ? 'partially_refunded' : 'paid',
      lines: lines.map(({ rowCents, qtyOrdered, ...l }) => l), feeCents: fee, shipping: { title: o.shipping_description || 'Shipping', cents: ship }, taxCents: tax, taxRate: sub - discountCents > 0 ? Math.round((tax / (sub - discountCents)) * 1e6) / 1e6 : 0,
      discountCents, discountCode: o.coupon_code || (discountCents ? (points && discountCents === points ? 'OLD-STORE-POINTS' : 'OLD-STORE-DISCOUNT') : null), creditPaidCents: credit, giftCardCents: gift, otherPaidCents: grand,
      refunds, tracking, shippedAt, note, billing, shippingAddress: shipping ?? billing, toCompany: Boolean(customer?.isCompany), tags: ['magento-import', ...(status === 'in-progress' ? ['in-progress-at-switch'] : [])],
    });
    count(`orders: ${status}`);
    sum24 += grand;
  }
  const guests = [...guestCustomers.values()];
  // Newsletter rows with no customer id (owner's yes, 11 Dec): each subscribed email that is not an account becomes an
  // email-only customer marked as subscribed, or, if it placed a guest order, that guest customer is marked as subscribed.
  // An email whose rows say unsubscribed (status 3) and none subscribed is listed too, with subscribed: false, so load
  // unsubscribes it from what the data says, never from a row going missing (review, 12 Dec).
  // Null when the export has no newsletter table, so no subscribers file is written at all.
  let subscribers = null;
  if (tables.newsletter_subscriber) {
    subscribers = [];
    const byEmail = new Map();
    for (const n of tables.newsletter_subscriber) {
      const st = String(n.subscriber_status);
      if (st !== '1' && st !== '3') continue;
      const e = normEmail(n.subscriber_email);
      if (String(n.customer_id ?? '0') !== '0' && n.customer_id !== '') {
        if (st === '1' && !customerByAccount.has(String(n.customer_id))) count('subscribers: left out (customer id with no account loaded)');
        continue;
      }
      if (!validEmail(e)) { if (st === '1') count('subscribers: left out (invalid email)'); continue; }
      const rec = byEmail.get(e) ?? { sub: false, unsub: false, rows: 0 };
      rec.rows++;
      if (st === '1') rec.sub = true; else rec.unsub = true;
      byEmail.set(e, rec);
    }
    for (const [e, rec] of byEmail) {
      if (rec.rows > 1) count('subscribers: emails on more than one newsletter row');
      if (customerByKey.has(e)) { if (rec.sub) count('subscribers: already on an account'); continue; }
      if (heldEmails.has(e)) { if (rec.sub) count('subscribers: left out (customer held back)'); continue; }
      const guest = guestCustomers.get(e);
      if (guest && rec.sub) guest.marketingSubscribed = true;
      subscribers.push({ key: e, email: e, guest: Boolean(guest), subscribed: rec.sub });
    }
  }
  const companies = customers.filter((c) => c.isCompany).map((c) => ({ customerKey: c.key, name: c.company || `${c.firstName} ${c.lastName}`.trim(), location: { shipping: c.defaultShipping, billing: c.addresses[0] ?? null }, taxExempt: c.taxExempt }));
  const credit = customers.filter((c) => c.creditCents).map((c) => ({ customerKey: c.key, cents: c.creditCents, oldIds: c.oldIds, target: c.isCompany ? 'companyLocation' : 'customer' }));

  R['customers: to load (accounts)'] = customers.length;
  R['customers: to load (from guest orders)'] = guests.length;
  R['customers: wholesale'] = customers.filter((c) => c.tags.includes('wholesale')).length;
  R['customers: tax-exempt'] = customers.filter((c) => c.taxExempt).length;
  R['customers: inactive-24m'] = customers.filter((c) => c.tags.includes('inactive-24m')).length;
  R['customers: subscribed to emails'] = customers.filter((c) => c.marketingSubscribed).length;
  if (subscribers) {
    R['subscribers: newsletter only, to load'] = subscribers.filter((x) => x.subscribed).length;
    R['subscribers: of those, also a guest-order customer'] = subscribers.filter((x) => x.subscribed && x.guest).length;
    R['subscribers: unsubscribed on the old store (listed so Shopify matches)'] = subscribers.filter((x) => !x.subscribed).length;
  }
  for (const n of tables.newsletter_subscriber ?? []) count(`check: newsletter rows with status ${/^\d{1,2}$/.test(String(n.subscriber_status)) ? String(n.subscriber_status) : 'other'}${String(n.customer_id ?? '0') === '0' ? ', no customer id' : ''}`);
  R['companies: to load (purchase-order customers)'] = companies.length;
  R['credit: customers with a balance to load'] = credit.length;
  R['credit: total to load ($)'] = (credit.reduce((s, c) => s + c.cents, 0) / 100).toFixed(2);
  R['credit: total held back ($)'] = (heldCreditCents / 100).toFixed(2);
  R['credit: negative balances held back ($)'] = (heldNegativeCents / 100).toFixed(2);
  R['orders: to load'] = out24.length;
  R['orders: total to load ($, grand totals)'] = (sum24 / 100).toFixed(2);
  for (const h of held) count(`held back for the owner: ${h.kind}: ${h.reason}`);
  for (const [name, n] of countBy([...groups.values()].map((g) => g.taxClass))) R[`tax class seen: "${name}" (groups)`] = n;
  const shipdates = out24.filter((o) => o.shippedAt).map((o) => ({ oldId: o.oldId, name: o.name, shippedAt: o.shippedAt }));
  return { customers: [...customers, ...guests], subscribers, shipdates, companies, credit, orders: out24, history: { orders: historyOrders, lines: historyLines }, held, report: R, asOf, cutoff };
}

function countBy(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
}

export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // text a spreadsheet would run as a formula
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

export function reportText(result) {
  const lines = [`Old store export: as of ${result.asOf}; orders from ${result.cutoff} go into Shopify.`, ''];
  for (const [k, v] of Object.entries(result.report).sort(([a], [b]) => a.localeCompare(b))) lines.push(`${k}: ${v}`);
  return lines.join('\n') + '\n';
}

// --only <part>: the report lines each part prints.
const ONLY = { subscribers: ['subscribers:', 'check: newsletter'], shipdates: ['ship dates:'] };

export function writeOutputs(result, dir, { only = null } = {}) {
  mkdirSync(join(dir, 'history'), { recursive: true });
  const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
  const partReport = (prefixes) => reportText({ ...result, report: Object.fromEntries(Object.entries(result.report).filter(([k]) => prefixes.some((p) => k.startsWith(p)))) });
  if (only !== 'subscribers') writeFileSync(join(dir, 'shipdates.jsonl'), jsonl(result.shipdates ?? []));
  if (only === 'shipdates') { writeFileSync(join(dir, 'report-shipdates.txt'), partReport(ONLY.shipdates)); return; }
  // No newsletter table: an older subscribers file is removed, so load never acts on stale rows.
  if (result.subscribers) writeFileSync(join(dir, 'subscribers.jsonl'), jsonl(result.subscribers));
  else rmSync(join(dir, 'subscribers.jsonl'), { force: true });
  if (only === 'subscribers') { writeFileSync(join(dir, 'report-subscribers.txt'), partReport(ONLY.subscribers)); return; }
  writeFileSync(join(dir, 'customers.jsonl'), jsonl(result.customers));
  writeFileSync(join(dir, 'companies.jsonl'), jsonl(result.companies));
  writeFileSync(join(dir, 'credit.jsonl'), jsonl(result.credit));
  writeFileSync(join(dir, 'orders-24m.jsonl'), jsonl(result.orders));
  writeFileSync(join(dir, 'held.jsonl'), jsonl(result.held));
  writeFileSync(join(dir, 'history', 'orders.csv'), toCsv(result.history.orders));
  writeFileSync(join(dir, 'history', 'order-lines.csv'), toCsv(result.history.lines));
  writeFileSync(join(dir, 'report.txt'), reportText(result));
}

// A flag that takes a value but has none (last on the line, or followed by another flag) is a usage error, never ignored.
function arg(name, def) {
  const i = process.argv.indexOf(name);
  if (i < 1) return def;
  const v = process.argv[i + 1];
  if (v === undefined || v.startsWith('--')) { console.error(`${name} needs a value`); process.exit(2); }
  return v;
}

// A private file that is not valid JSON is reported by flag name only: Node's own message would print part of the file.
function readJsonFlag(flag) {
  try { return JSON.parse(readFileSync(arg(flag), 'utf8')); } catch { console.error(`${flag}: the file could not be read as JSON`); process.exit(2); }
}

// Compared as URLs so it also holds on Windows (backslashes, drive letter).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dump, dir] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
  if (!dump || !dir) { console.error('usage: transform.mjs <dump.sql> <out-dir> [options]'); process.exit(2); }
  if (!arg('--as-of')) { console.error('--as-of "YYYY-MM-DD HH:MM:SS" (the export time) is required'); process.exit(2); }
  const result = transformFile(dump, {
    prefix: arg('--prefix', ''),
    asOf: arg('--as-of'), poMethods: arg('--po-methods', 'purchaseorder').split(','),
    wholesaleGroups: arg('--wholesale-groups'), creditMap: arg('--credit-map') ? readJsonFlag('--credit-map') : undefined,
  });
  // --only subscribers or --only shipdates writes that file alone and leaves the other clean files as they are (12 Dec:
  // the store is already loaded from them).
  const onlyFlag = process.argv.some((a) => a === '--only' || a.startsWith('--only='));
  const only = onlyFlag ? arg('--only') : null;
  if (onlyFlag && !Object.hasOwn(ONLY, only ?? '')) { console.error('write it as: --only subscribers, or --only shipdates'); process.exit(2); }
  if (only === 'subscribers' && !result.subscribers) { console.error('STOP: the export has no newsletter_subscriber table'); process.exit(2); }
  writeOutputs(result, dir, { only });
  process.stdout.write(only ? reportText({ ...result, report: Object.fromEntries(Object.entries(result.report).filter(([k]) => ONLY[only].some((p) => k.startsWith(p)))) }) : reportText(result)); // counts and totals only
}
