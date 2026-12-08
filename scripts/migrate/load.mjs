// Loads the clean files into one Shopify store (design §4). Safe to run again: a map of old id -> Shopify id
// is kept in <state>/ids.jsonl, and Shopify is searched before anything is created.
// It prints counts only. Error details (which can hold customer values) go to <state>/errors.jsonl, beside the data.
import { readFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { errorCodes, money } from './shopify.mjs';

export const TEST_STORE = 'midas-print-test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readJsonl = (path) => (existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

export function stateStore(dir) {
  mkdirSync(dir, { recursive: true });
  const idsPath = join(dir, 'ids.jsonl');
  const ids = new Map(readJsonl(idsPath).map((r) => [r.k, r]));
  return {
    get: (k) => ids.get(k),
    set(k, rec) { const r = { k, ...rec }; ids.set(k, r); appendFileSync(idsPath, JSON.stringify(r) + '\n'); },
    error(kind, old, detail) { appendFileSync(join(dir, 'errors.jsonl'), JSON.stringify({ at: new Date().toISOString(), kind, old, detail }) + '\n'); },
  };
}

const Q = {
  customerByEmail: `query($q: String!) { customers(first: 2, query: $q) { nodes { id } } }`,
  customerCreate: `mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`,
  customerUpdate: `mutation($input: CustomerInput!) { customerUpdate(input: $input) { customer { id } userErrors { field message } } }`,
  customerAddresses: `query($id: ID!) { customer(id: $id) { addressesV2(first: 50) { nodes { address1 address2 city zip countryCodeV2 } } } }`,
  addressCreate: `mutation($customerId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) { customerAddressCreate(customerId: $customerId, address: $address, setAsDefault: $setAsDefault) { address { id } userErrors { field message } } }`,
  companyCreate: `mutation($input: CompanyCreateInput!) { companyCreate(input: $input) { company { id contactRoles(first: 5) { nodes { id name } } locations(first: 1) { nodes { id } } } userErrors { field message code } } }`,
  assignContact: `mutation($companyId: ID!, $customerId: ID!) { companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) { companyContact { id } userErrors { field message code } } }`,
  mainContact: `mutation($companyId: ID!, $companyContactId: ID!) { companyAssignMainContact(companyId: $companyId, companyContactId: $companyContactId) { company { id } userErrors { field message code } } }`,
  assignRole: `mutation($companyContactId: ID!, $companyContactRoleId: ID!, $companyLocationId: ID!) { companyContactAssignRole(companyContactId: $companyContactId, companyContactRoleId: $companyContactRoleId, companyLocationId: $companyLocationId) { roleAssignment { id } userErrors { field message code } } }`,
  locationTax: `mutation($id: ID!, $exempt: Boolean) { companyLocationTaxSettingsUpdate(companyLocationId: $id, taxExempt: $exempt) { companyLocation { id } userErrors { field message code } } }`,
  terms: `{ paymentTermsTemplates { id paymentTermsType dueInDays } }`,
  creditBalance: `query($id: ID!) { node(id: $id) { ... on Customer { storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } } } } ... on CompanyLocation { storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } } } } } }`,
  credit: `mutation($id: ID!, $input: StoreCreditAccountCreditInput!) { storeCreditAccountCredit(id: $id, creditInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
  debit: `mutation($id: ID!, $input: StoreCreditAccountDebitInput!) { storeCreditAccountDebit(id: $id, debitInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
  orderByName: `query($q: String!) { orders(first: 2, query: $q) { nodes { id } } }`,
  location: `{ locations(first: 1) { nodes { id } } }`,
  orderCreate: `mutation($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) { orderCreate(order: $order, options: $options) { order { id lineItems(first: 250) { nodes { id } } transactions { id gateway amountSet { shopMoney { amount } } } } userErrors { field message code } } }`,
  orderCancel: `mutation($orderId: ID!) { orderCancel(orderId: $orderId, reason: OTHER, restock: false, notifyCustomer: false, staffNote: "Cancelled in the old store") { jobId orderCancelUserErrors { field message code } } }`,
  refundCreate: `mutation($input: RefundInput!) { refundCreate(input: $input) { refund { id } userErrors { field message } } }`,
};

const addressInput = (a) => a && ({ firstName: a.firstName, lastName: a.lastName, company: a.company, address1: a.address1, address2: a.address2, city: a.city, provinceCode: a.provinceCode, zip: a.zip, countryCode: a.countryCode, phone: a.phone });
const companyAddress = (a) => a && ({ firstName: a.firstName, lastName: a.lastName, address1: a.address1, address2: a.address2, city: a.city, zoneCode: a.provinceCode, zip: a.zip, countryCode: a.countryCode, phone: a.phone });
const addrKey = (a) => [a.address1, a.address2 ?? '', a.city, a.zip, a.countryCode].map((x) => String(x ?? '').trim().toLowerCase()).join('|');

function customerInput(c) {
  const input = {
    email: c.email, firstName: c.firstName || null, lastName: c.lastName || null, phone: c.phone, tags: c.tags, taxExempt: c.taxExempt,
    metafields: [
      { namespace: 'migration', key: 'old_ids', type: 'single_line_text_field', value: c.oldIds.join(',') || 'guest' },
      ...(c.createdAt ? [{ namespace: 'migration', key: 'created_at', type: 'date_time', value: c.createdAt }] : []),
    ],
  };
  if (c.marketingSubscribed) input.emailMarketingConsent = { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN', consentUpdatedAt: c.createdAt ?? undefined };
  return input;
}

export async function load({ api, clean, state, steps = ['customers', 'companies', 'credit', 'orders'], dryRun = false, termsDays = null, ordersPerMinute = 0, skipCredit = false, includeInProgress = false, wait = sleep, log = console.log }) {
  const R = {};
  const count = (k, n = 1) => { R[k] = (R[k] ?? 0) + n; };
  const customers = readJsonl(join(clean, 'customers.jsonl'));
  const companies = readJsonl(join(clean, 'companies.jsonl'));
  const credit = readJsonl(join(clean, 'credit.jsonl'));
  const orders = readJsonl(join(clean, 'orders-24m.jsonl'));
  const fail = (kind, old, what, detail) => { count(`${kind}: failed (${what})`); state.error(kind, old, detail); };
  const custId = (key) => state.get(`customer:${key}`)?.gid;

  if (steps.includes('customers')) {
    for (const c of customers) {
      const k = `customer:${c.key}`;
      const h = hash([customerInput(c), c.addresses]);
      const known = state.get(k);
      if (known?.hash === h) { count('customers: skipped (unchanged)'); continue; }
      if (dryRun) { count(known ? 'customers: would update' : 'customers: would create or match'); continue; }
      let gid = known?.gid;
      if (!gid) {
        const found = (await api.gql(Q.customerByEmail, { q: `email:"${c.email}"` })).customers.nodes;
        if (found.length > 1) { fail('customers', c.oldIds, 'more than one account with this email in Shopify', null); continue; }
        gid = found[0]?.id;
      }
      if (gid) {
        const r = (await api.gql(Q.customerUpdate, { input: { id: gid, ...customerInput(c), email: undefined } })).customerUpdate;
        if (r.userErrors.length) { fail('customers', c.oldIds, errorCodes(r.userErrors), r.userErrors); continue; }
        count(known ? 'customers: updated' : 'customers: matched existing');
      } else {
        const r = (await api.gql(Q.customerCreate, { input: customerInput(c) })).customerCreate;
        if (r.userErrors.length) { fail('customers', c.oldIds, errorCodes(r.userErrors), r.userErrors); continue; }
        gid = r.customer.id;
        count('customers: created');
      }
      // Addresses: add any not already there; nothing is ever deleted.
      const have = new Set((await api.gql(Q.customerAddresses, { id: gid })).customer.addressesV2.nodes.map((a) => addrKey({ ...a, countryCode: a.countryCodeV2 })));
      let first = true;
      let addrFailed = false;
      for (const a of c.addresses) {
        if (have.has(addrKey(a))) { first = false; continue; }
        const r = (await api.gql(Q.addressCreate, { customerId: gid, address: addressInput(a), setAsDefault: first })).customerAddressCreate;
        first = false;
        if (r.userErrors.length) { addrFailed = true; fail('addresses', c.oldIds, errorCodes(r.userErrors), r.userErrors); } else { count('addresses: created'); have.add(addrKey(a)); }
      }
      state.set(k, { gid, hash: addrFailed ? null : h });
    }
  }

  if (steps.includes('companies')) {
    let termsId = null;
    if (termsDays && !dryRun) {
      termsId = (await api.gql(Q.terms)).paymentTermsTemplates.find((t) => t.paymentTermsType === 'NET' && t.dueInDays === termsDays)?.id ?? null;
      if (!termsId) throw new Error(`no NET ${termsDays} payment terms template on this store`);
    }
    for (const co of companies) {
      const k = `company:${co.customerKey}`;
      if (state.get(k)) { count('companies: skipped (exists)'); continue; }
      const cid = custId(co.customerKey);
      if (!cid) { count('companies: waiting for their customer'); continue; }
      if (dryRun) { count('companies: would create'); continue; }
      const loc = { name: co.name, shippingAddress: companyAddress(co.location.shipping), billingSameAsShipping: !co.location.billing || addrKey(co.location.billing) === addrKey(co.location.shipping ?? {}) };
      if (!loc.billingSameAsShipping) loc.billingAddress = companyAddress(co.location.billing);
      if (termsId) loc.buyerExperienceConfiguration = { paymentTermsTemplateId: termsId };
      const r = (await api.gql(Q.companyCreate, { input: { company: { name: co.name, externalId: `M-${co.customerKey}`.slice(0, 64), note: 'Moved from the old store' }, companyLocation: loc } })).companyCreate;
      if (r.userErrors.length) { fail('companies', [co.customerKey], errorCodes(r.userErrors), r.userErrors); continue; }
      const company = r.company;
      const locationId = company.locations.nodes[0].id;
      state.set(k, { gid: company.id, locationId });
      count('companies: created');
      const steps2 = [];
      const a = (await api.gql(Q.assignContact, { companyId: company.id, customerId: cid })).companyAssignCustomerAsContact;
      if (a.userErrors.length) { fail('companies', [], `contact ${errorCodes(a.userErrors)}`, a.userErrors); continue; }
      const contactId = a.companyContact.id;
      steps2.push((await api.gql(Q.mainContact, { companyId: company.id, companyContactId: contactId })).companyAssignMainContact);
      const role = company.contactRoles.nodes.find((x) => /order/i.test(x.name)) ?? company.contactRoles.nodes[0];
      if (role) steps2.push((await api.gql(Q.assignRole, { companyContactId: contactId, companyContactRoleId: role.id, companyLocationId: locationId })).companyContactAssignRole);
      steps2.push((await api.gql(Q.locationTax, { id: locationId, exempt: Boolean(co.taxExempt) })).companyLocationTaxSettingsUpdate);
      for (const s of steps2) if (s.userErrors.length) fail('companies', [], errorCodes(s.userErrors), s.userErrors);
    }
  }

  if (steps.includes('credit') && !skipCredit) {
    const target = new Map(credit.map((c) => [c.customerKey, c]));
    // Every customer we know of is brought to its target, which is zero when it no longer has credit.
    const keys = new Set([...target.keys(), ...customers.map((c) => c.key)]);
    for (const key of keys) {
      const want = target.get(key);
      // Credit sits on the company location for a B2B buyer, else on the customer; the other place is brought to zero.
      const places = [
        { id: custId(key), cents: want && want.target !== 'companyLocation' ? want.cents : 0 },
        { id: state.get(`company:${key}`)?.locationId, cents: want && want.target === 'companyLocation' ? want.cents : 0 },
      ];
      if (want && !places[want.target === 'companyLocation' ? 1 : 0].id) { count('credit: waiting for its customer or company'); continue; }
      for (const { id, cents: wantCents } of places) {
        if (!id) continue;
        const node = (await api.gql(Q.creditBalance, { id })).node;
        const acct = (node?.storeCreditAccounts?.nodes ?? []).find((x) => x.balance.currencyCode === 'USD');
        const have = acct ? Math.round(Number(acct.balance.amount) * 100) : 0;
        const diff = wantCents - have;
        if (diff === 0) { if (wantCents) count('credit: skipped (already right)'); continue; }
        if (dryRun) { count(diff > 0 ? 'credit: would add' : 'credit: would take away'); continue; }
        const r = diff > 0
          ? (await api.gql(Q.credit, { id, input: { creditAmount: { amount: (diff / 100).toFixed(2), currencyCode: 'USD' }, notify: false } })).storeCreditAccountCredit
          : (await api.gql(Q.debit, { id: acct.id, input: { debitAmount: { amount: (-diff / 100).toFixed(2), currencyCode: 'USD' } } })).storeCreditAccountDebit;
        if (r.userErrors.length) { fail('credit', want?.oldIds ?? [], errorCodes(r.userErrors), r.userErrors); continue; }
        count(diff > 0 ? 'credit: added' : 'credit: taken away');
      }
    }
  } else if (steps.includes('credit')) count('credit: not run (store credit is not available here)');

  if (steps.includes('orders')) {
    let locationId = null;
    let last = 0;
    for (const o of orders) {
      const k = `order:${o.oldId}`;
      if (o.status === 'in-progress' && !includeInProgress) { count('orders: in progress, left for the switch'); continue; }
      if (state.get(k)) { count('orders: skipped (exists)'); continue; }
      const cid = custId(o.customerKey);
      if (!cid) { count('orders: waiting for their customer'); continue; }
      if (dryRun) { count('orders: would create or match'); continue; }
      const found = (await api.gql(Q.orderByName, { q: `name:"${o.name}"` })).orders.nodes;
      if (found.length) { state.set(k, { gid: found[0].id }); count('orders: matched existing'); continue; }
      if (!locationId) locationId = (await api.gql(Q.location)).locations.nodes[0]?.id;
      if (ordersPerMinute) { const gap = 60000 / ordersPerMinute - (Date.now() - last); if (gap > 0) await wait(gap); last = Date.now(); }
      const input = orderInput(o, { customerId: cid, companyLocationId: o.toCompany ? state.get(`company:${o.customerKey}`)?.locationId : null, locationId });
      const r = (await api.gql(Q.orderCreate, { order: input, options: { sendReceipt: false, sendFulfillmentReceipt: false, inventoryBehaviour: 'BYPASS' } })).orderCreate;
      if (r.userErrors.length) { fail('orders', [o.oldId], errorCodes(r.userErrors), r.userErrors); continue; }
      const order = r.order;
      state.set(k, { gid: order.id });
      count('orders: created');
      if (o.status === 'cancelled') {
        const c = (await api.gql(Q.orderCancel, { orderId: order.id })).orderCancel;
        if (c.orderCancelUserErrors.length) fail('orders', [o.oldId], `cancel ${errorCodes(c.orderCancelUserErrors)}`, c.orderCancelUserErrors); else count('orders: cancelled');
      }
      for (const ref of o.refunds) {
        const input2 = refundInput(o, ref, order);
        if (!input2) { fail('refunds', [o.oldId], 'more refunded than paid', null); continue; }
        const rr = (await api.gql(Q.refundCreate, { input: input2 })).refundCreate;
        if (rr.userErrors.length) fail('refunds', [o.oldId], errorCodes(rr.userErrors), rr.userErrors); else count('refunds: created');
      }
    }
  }
  return R;
}

export function orderInput(o, { customerId, companyLocationId, locationId }) {
  const paid = o.status !== 'cancelled';
  const sale = (gateway, cents) => ({ kind: 'SALE', status: 'SUCCESS', gateway, amountSet: money(cents), processedAt: o.processedAt });
  const transactions = [];
  if (paid && o.otherPaidCents > 0) transactions.push(sale('Card or purchase order (old store)', o.otherPaidCents));
  if (paid && o.creditPaidCents > 0) transactions.push(sale('Store credit (old store)', o.creditPaidCents));
  if (paid && o.giftCardCents > 0) transactions.push(sale('Gift card (old store)', o.giftCardCents));
  const input = {
    name: o.name, email: o.email, processedAt: o.processedAt, currency: 'USD', presentmentCurrency: 'USD',
    customer: { toAssociate: { id: customerId } },
    lineItems: o.lines.map((l) => ({ title: l.title, sku: l.sku, quantity: l.quantity, priceSet: money(l.unitCents), requiresShipping: true, taxable: false, properties: l.properties.map((p) => ({ name: p.label, value: p.value })) })),
    shippingLines: o.shipping.cents || o.shipping.title ? [{ title: o.shipping.title, priceSet: money(o.shipping.cents) }] : [],
    taxLines: o.taxCents ? [{ title: 'Sales tax', rate: o.taxRate, priceSet: money(o.taxCents) }] : [],
    billingAddress: addressInput(o.billing), shippingAddress: addressInput(o.shippingAddress),
    tags: o.tags, note: o.note,
    financialStatus: !paid ? 'VOIDED' : o.status === 'in-progress' && !transactions.length ? 'PENDING' : 'PAID',
    transactions,
  };
  if (o.discountCents > 0) input.discountCode = { itemFixedDiscountCode: { code: o.discountCode || 'OLD-STORE-DISCOUNT', amountSet: money(o.discountCents) } };
  if (companyLocationId) input.companyLocationId = companyLocationId;
  if (o.status === 'finished') {
    input.fulfillmentStatus = 'FULFILLED';
    input.closedAt = o.processedAt;
    if (o.tracking.length && locationId) input.fulfillment = { locationId, notifyCustomer: false, trackingCompany: o.tracking[0].company, trackingNumber: o.tracking.map((t) => t.number).join(', ') };
  }
  return input;
}

// A refund on the imported order: lines by position, money taken from the card payment first, then credit.
export function refundInput(o, ref, order) {
  const lineIds = order.lineItems.nodes.map((n) => n.id);
  const byOld = new Map(o.lines.map((l, i) => [l.oldItemId, { id: lineIds[i], qty: l.quantity }]));
  let left = ref.cents;
  const transactions = [];
  for (const t of order.transactions) {
    if (left <= 0) break;
    const avail = Math.round(Number(t.amountSet.shopMoney.amount) * 100);
    const take = Math.min(avail, left);
    if (take > 0) transactions.push({ orderId: order.id, parentId: t.id, gateway: t.gateway, kind: 'REFUND', amount: (take / 100).toFixed(2) });
    left -= take;
  }
  if (left > 0) return null;
  return {
    orderId: order.id, notify: false, processedAt: ref.at, note: 'Refunded in the old store',
    refundLineItems: ref.lines.map((l) => ({ x: byOld.get(l.oldItemId), q: l.quantity })).filter(({ x }) => x?.id).map(({ x, q }) => ({ lineItemId: x.id, quantity: Math.min(q, x.qty), restockType: 'NO_RESTOCK' })),
    transactions,
  };
}

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
}

// node scripts/migrate/load.mjs --store <name> --clean <dir> --state <dir> [--dry-run] [--steps customers,companies,credit,orders]
//   [--terms-days 30] [--include-in-progress] [--skip-credit] [--orders-per-minute 5] [--confirm-store <name>] [--verify]
// Token: SHOPIFY_ADMIN_TOKEN, or SHOPIFY_DEV_CLIENT_ID + SHOPIFY_DEV_CLIENT_SECRET. A store other than the test store
// needs --confirm-store with its name typed again (and, by design §1, the owner's yes for that run).
if (import.meta.url === `file://${process.argv[1]}`) {
  const store = arg('--store');
  const clean = arg('--clean');
  const stateDir = arg('--state');
  if (!store || !clean || !stateDir) { console.error('usage: load.mjs --store <name> --clean <dir> --state <dir> [options]'); process.exit(2); }
  const dryRun = process.argv.includes('--dry-run');
  if (store !== TEST_STORE && !dryRun && arg('--confirm-store') !== store) { console.error(`writing to ${store}: type its name again with --confirm-store`); process.exit(2); }
  const { client } = await import('./shopify.mjs');
  let token = process.env.SHOPIFY_ADMIN_TOKEN;
  if (!token) {
    const { getToken } = await import('../store-check.mjs');
    ({ token } = await getToken({ store, clientId: process.env.SHOPIFY_DEV_CLIENT_ID, clientSecret: process.env.SHOPIFY_DEV_CLIENT_SECRET }));
  }
  const api = client({ store, token, log: console.log });
  const state = stateStore(stateDir);
  const opts = { api, clean, state, dryRun, steps: (arg('--steps') ?? 'customers,companies,credit,orders').split(','), termsDays: arg('--terms-days') ? Number(arg('--terms-days')) : null,
    includeInProgress: process.argv.includes('--include-in-progress'), skipCredit: process.argv.includes('--skip-credit'), ordersPerMinute: Number(arg('--orders-per-minute', '0')) };
  const r = await load(opts);
  for (const [k, v] of Object.entries(r).sort()) console.log(`${k}: ${v}`);
  if (process.argv.includes('--verify') && !dryRun) {
    const { verify } = await import('./verify.mjs');
    const v = await verify({ api, clean, state, includeInProgress: opts.includeInProgress, skipCredit: opts.skipCredit });
    for (const l of v.lines) console.log(l);
    process.exit(v.ok ? 0 : 1);
  }
}
