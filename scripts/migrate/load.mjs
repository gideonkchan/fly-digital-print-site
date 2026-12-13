// Loads the clean files into one Shopify store (design §4). Safe to run again: a map of old id -> Shopify id
// is kept in <state>/ids.jsonl, and Shopify is searched before anything is created.
// It prints counts only. Error details (which can hold customer values) go to <state>/errors.jsonl, beside the data.
import { readFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { hash, companyExternalId, SHIP_KEY } from './keys.mjs';
import { errorCodes, money } from './shopify.mjs';
import { pathToFileURL } from 'node:url';

export const TEST_STORE = 'midas-print-test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readJsonl = (path) => (existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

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
  customerByEmail: `query($q: String!) { customers(first: 2, query: $q) { nodes { id tags } } }`,
  customerCreate: `mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`,
  customerUpdate: `mutation($input: CustomerInput!) { customerUpdate(input: $input) { customer { id } userErrors { field message } } }`,
  customerAddresses: `query($id: ID!, $after: String) { customer(id: $id) { addressesV2(first: 250, after: $after) { nodes { firstName lastName address1 address2 city zip countryCodeV2 } pageInfo { hasNextPage endCursor } } } }`,
  addressCreate: `mutation($customerId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) { customerAddressCreate(customerId: $customerId, address: $address, setAsDefault: $setAsDefault) { address { id } userErrors { field message } } }`,
  companyCreate: `mutation($input: CompanyCreateInput!) { companyCreate(input: $input) { company { id contactRoles(first: 5) { nodes { id name } } locations(first: 1) { nodes { id } } } userErrors { field message code } } }`,
  assignContact: `mutation($companyId: ID!, $customerId: ID!) { companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) { companyContact { id } userErrors { field message code } } }`,
  mainContact: `mutation($companyId: ID!, $companyContactId: ID!) { companyAssignMainContact(companyId: $companyId, companyContactId: $companyContactId) { company { id } userErrors { field message code } } }`,
  assignRole: `mutation($companyContactId: ID!, $companyContactRoleId: ID!, $companyLocationId: ID!) { companyContactAssignRole(companyContactId: $companyContactId, companyContactRoleId: $companyContactRoleId, companyLocationId: $companyLocationId) { companyContactRoleAssignment { id } userErrors { field message code } } }`,
  locationTax: `mutation($id: ID!, $exempt: Boolean) { companyLocationTaxSettingsUpdate(companyLocationId: $id, taxExempt: $exempt) { companyLocation { id } userErrors { field message code } } }`,
  terms: `{ paymentTermsTemplates { id paymentTermsType dueInDays } }`,
  creditBalance: `query($id: ID!) { node(id: $id) { ... on Customer { storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } } } } ... on CompanyLocation { storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } } } } } }`,
  credit: `mutation($id: ID!, $input: StoreCreditAccountCreditInput!) { storeCreditAccountCredit(id: $id, creditInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
  debit: `mutation($id: ID!, $input: StoreCreditAccountDebitInput!) { storeCreditAccountDebit(id: $id, debitInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
  orderByName: `query($q: String!) { orders(first: 10, query: $q) { nodes { id name } } }`,
  orderById: `query($id: ID!) { order(id: $id) { cancelledAt lineItems(first: 250) { nodes { id quantity } } transactions { id kind status gateway amountSet { shopMoney { amount } } parentTransaction { id } } refunds { note refundLineItems(first: 250) { nodes { lineItem { id } quantity } } } } }`,
  consent: `mutation($input: CustomerEmailMarketingConsentUpdateInput!) { customerEmailMarketingConsentUpdate(input: $input) { customer { id } userErrors { field message } } }`,
  companyByExternalId: `query($q: String!) { companies(first: 5, query: $q) { nodes { id externalId locations(first: 1) { nodes { id } } contactRoles(first: 5) { nodes { id name } } } } }`,
  location: `{ locations(first: 1) { nodes { id } } }`,
  orderAttributes: `query($id: ID!) { order(id: $id) { customAttributes { key value } } }`,
  orderUpdate: `mutation($input: OrderInput!) { orderUpdate(input: $input) { order { id } userErrors { field message } } }`,
  orderCreate: `mutation($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) { orderCreate(order: $order, options: $options) { order { id lineItems(first: 250) { nodes { id } } transactions { id gateway amountSet { shopMoney { amount } } } } userErrors { field message code } } }`,
  orderCancel: `mutation($orderId: ID!) { orderCancel(orderId: $orderId, reason: OTHER, restock: false, notifyCustomer: false, staffNote: "Cancelled in the old store") { job { id } orderCancelUserErrors { field message code } } }`,
  refundCreate: `mutation($input: RefundInput!, $key: String!) { refundCreate(input: $input) @idempotent(key: $key) { refund { id } userErrors { field message } } }`,
};

const addressInput = (a) => a && ({ firstName: a.firstName, lastName: a.lastName, company: a.company, address1: a.address1, address2: a.address2, city: a.city, provinceCode: a.provinceCode, zip: a.zip, countryCode: a.countryCode, phone: a.phone });
const companyAddress = (a) => a && ({ firstName: a.firstName, lastName: a.lastName, address1: a.address1, address2: a.address2, city: a.city, zoneCode: a.provinceCode, zip: a.zip, countryCode: a.countryCode, phone: a.phone });
export { companyExternalId };
// The recipient's name is part of an address: the same street for another person is a second address (spot check, 12 Dec).
// The zip is compared without spaces or dashes: Shopify writes some postcodes in its own format (dry run, 12 Dec).
const addrKey = (a) => [a.firstName ?? '', a.lastName ?? '', a.address1, a.address2 ?? '', a.city, String(a.zip ?? '').replace(/[\s-]/g, ''), a.countryCode].map((x) => String(x ?? '').trim().toLowerCase()).join('|');

// Every address the customer has in Shopify, page by page: a customer can have more than one page of them (dry run, 12 Dec).
// Null when the customer is no longer in Shopify.
async function shopifyAddressKeys(api, id) {
  const keys = new Set();
  let after = null;
  for (;;) {
    const customer = (await api.gql(Q.customerAddresses, { id, after })).customer;
    if (!customer) return null;
    for (const a of customer.addressesV2.nodes) keys.add(addrKey({ ...a, countryCode: a.countryCodeV2 }));
    if (!customer.addressesV2.pageInfo?.hasNextPage) return keys;
    after = customer.addressesV2.pageInfo.endCursor;
  }
}

// True when every error Shopify gave is about the phone field alone, and none says the phone is taken:
// a phone held by another customer may mean a duplicate account, so that one stays a failure for the owner.
export const phoneRefused = (userErrors) => userErrors.length > 0 && userErrors.every((e) => [].concat(e.field ?? []).includes('phone') && !/taken/i.test(e.message ?? ''));

function customerInput(c) {
  const input = {
    // Tax-exempt status is left as it is (owner, 8 Dec): only ever sent to make a new customer exempt, never to clear it.
    email: c.email, firstName: c.firstName || null, lastName: c.lastName || null, phone: c.phone, tags: c.tags, ...(c.taxExempt ? { taxExempt: true } : {}),
    metafields: [
      { namespace: 'migration', key: 'old_ids', type: 'single_line_text_field', value: c.oldIds.join(',') || 'guest' },
      ...(c.createdAt ? [{ namespace: 'migration', key: 'created_at', type: 'date_time', value: c.createdAt }] : []),
    ],
  };
  if (c.marketingSubscribed) input.emailMarketingConsent = { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' };
  return input;
}

export async function load({ api, clean, state, steps = ['customers', 'subscribers', 'companies', 'credit', 'orders', 'shipdates'], dryRun = false, recreatePending = false, termsDays = null, ordersPerMinute = 0, skipCredit = false, includeInProgress = false, recheckAddresses = false, searchWaits = 6, wait = sleep, log = console.log }) {
  const R = {};
  const count = (k, n = 1) => { R[k] = (R[k] ?? 0) + n; };
  const customers = readJsonl(join(clean, 'customers.jsonl'));
  const subscribers = readJsonl(join(clean, 'subscribers.jsonl'));
  const companies = readJsonl(join(clean, 'companies.jsonl'));
  const credit = readJsonl(join(clean, 'credit.jsonl'));
  const orders = readJsonl(join(clean, 'orders-24m.jsonl'));
  const shipdates = readJsonl(join(clean, 'shipdates.jsonl'));
  const fail = (kind, old, what, detail) => { count(`${kind}: failed (${what})`); state.error(kind, old, detail); };
  const custId = (key) => state.get(`customer:${key}`)?.gid;
  // Shopify's search index lags behind writes: a record made moments ago may not be found yet.
  async function search(query, vars, pick, waits) {
    for (let i = 0; ; i++) {
      const nodes = pick(await api.gql(query, vars));
      if (nodes.length || i >= waits) return nodes;
      await wait(10000);
    }
  }

  // Emails subscribed through the newsletter (subscribers.jsonl) count as subscribed in every step, even when an older
  // customers.jsonl does not mark them, so no run unsubscribes them or forgets that they are subscribed (review, 12 Dec).
  const customerKeys = new Set(customers.map((c) => c.key));
  const newsletterSubscribed = new Set(subscribers.filter((x) => x.subscribed !== false).map((x) => x.key));
  if (steps.includes('customers')) {
    for (const c0 of customers) {
      const k = `customer:${c0.key}`;
      // The hash is of the file's own record, so adding subscribers.jsonl alone does not mark loaded customers as changed.
      const h = hash([customerInput(c0), c0.addresses]);
      const c = newsletterSubscribed.has(c0.key) && !c0.marketingSubscribed ? { ...c0, marketingSubscribed: true } : c0;
      // A guest's consent comes only from newsletter rows with no customer id, which the subscribers step follows; so the
      // customers step never unsubscribes a guest and keeps the state it found (review, 12 Dec).
      const guestConsent = c0.source === 'guest';
      const known = state.get(k);
      if (known?.preexisting) { count('customers: skipped (was already in Shopify; left as it was)'); continue; }
      const unchanged = known?.gid && known.hash === h;
      if (unchanged && !recheckAddresses) { count('customers: skipped (unchanged)'); continue; }
      if (dryRun) {
        count(unchanged ? 'customers: would recheck addresses' : known ? 'customers: would update' : 'customers: would create or match');
        if (unchanged) {
          // Reads Shopify's addresses, so the dry run shows how many a recheck would add before anything is written.
          const have = await shopifyAddressKeys(api, known.gid);
          // A dry run counts it and writes nothing, not even errors.jsonl (review of #59).
          if (!have) { count('customers: would fail (not found in Shopify)'); continue; }
          const add = c.addresses.filter((a) => !have.has(addrKey(a)) && have.add(addrKey(a))).length;
          if (add) { count('addresses: would create', add); count('customers: would get an address'); }
        }
        continue;
      }
      let gid = known?.gid;
      if (unchanged) {
        // --recheck-addresses: the customer is left as it is; only addresses missing from Shopify are added below.
        count('customers: addresses rechecked (customer unchanged)');
      } else if (!gid) {
        const found = (await api.gql(Q.customerByEmail, { q: `email:"${c.email}"` })).customers.nodes;
        if (found.length > 1) { fail('customers', c.oldIds, 'more than one account with this email in Shopify', null); continue; }
        if (found.length && !found[0].tags.includes('magento-import')) {
          // A customer who was in Shopify before the move is linked, never changed or re-tagged.
          state.set(k, { gid: found[0].id, preexisting: true });
          count('customers: matched existing (left as it was)');
          continue;
        }
        if (found.length) {
          // Made by an earlier run that stopped before saving it: ours, so it is finished below.
          gid = found[0].id;
          state.set(k, { gid, hash: null, sub: c.marketingSubscribed });
          count('customers: matched (made by an earlier run)');
        } else {
          let r = (await api.gql(Q.customerCreate, { input: customerInput(c) })).customerCreate;
          let noPhone = false;
          if (r.userErrors.length && c.phone && phoneRefused(r.userErrors)) {
            // Shopify refused only the phone (two such customers on 11 Dec): make the account without it; it stays on the addresses.
            noPhone = true;
            state.error('customers', c.oldIds, { phoneRefused: r.userErrors });
            r = (await api.gql(Q.customerCreate, { input: { ...customerInput(c), phone: null } })).customerCreate;
          }
          if (r.userErrors.length) { fail('customers', c.oldIds, errorCodes(r.userErrors), r.userErrors); continue; }
          gid = r.customer.id;
          state.set(k, { gid, hash: null, sub: c.marketingSubscribed });
          count(noPhone ? 'customers: created without the phone (Shopify refused it)' : 'customers: created');
        }
      } else {
        // An update never touches tax-exempt status: the shop's tax specialist may have set it in Shopify.
        const { emailMarketingConsent, taxExempt, ...input } = customerInput(c);
        let r = (await api.gql(Q.customerUpdate, { input: { ...input, id: gid, email: undefined } })).customerUpdate;
        if (r.userErrors.length && input.phone && phoneRefused(r.userErrors)) {
          const { phone, ...rest } = input;
          state.error('customers', c.oldIds, { phoneRefused: r.userErrors });
          r = (await api.gql(Q.customerUpdate, { input: { ...rest, id: gid, email: undefined } })).customerUpdate;
          if (!r.userErrors.length) count('customers: phone left as it was (Shopify refused the new one)');
        }
        if (r.userErrors.length) { fail('customers', c.oldIds, errorCodes(r.userErrors), r.userErrors); continue; }
        // Consent changes go through their own mutation, and only ever from subscribed to unsubscribed.
        if (known.sub && !c.marketingSubscribed && !guestConsent) {
          const u = (await api.gql(Q.consent, { input: { customerId: gid, emailMarketingConsent: { marketingState: 'UNSUBSCRIBED' } } })).customerEmailMarketingConsentUpdate;
          if (u.userErrors.length) { fail('customers', c.oldIds, `consent ${errorCodes(u.userErrors)}`, u.userErrors); continue; }
        }
        count('customers: updated');
      }
      // Addresses: add any not already there; nothing is ever deleted.
      const have = await shopifyAddressKeys(api, gid);
      if (!have) { fail('customers', c.oldIds, 'not found in Shopify', null); continue; }
      let first = have.size === 0;
      let addrFailed = false;
      for (const a of c.addresses) {
        if (have.has(addrKey(a))) continue;
        const r = (await api.gql(Q.addressCreate, { customerId: gid, address: addressInput(a), setAsDefault: first })).customerAddressCreate;
        first = false;
        // Shopify's own duplicate test is looser than addrKey (12 Dec: one address refused as already there): it is present.
        if (r.userErrors.length && r.userErrors.every((e) => /already exists/i.test(e.message ?? ''))) { count('addresses: already in Shopify (Shopify matched it)'); have.add(addrKey(a)); continue; }
        if (r.userErrors.length) { addrFailed = true; fail('addresses', c.oldIds, errorCodes(r.userErrors), r.userErrors); } else { count('addresses: created'); have.add(addrKey(a)); }
      }
      // A customer left unchanged (a recheck) keeps the subscribed state it had; only an update or a create sets it.
      state.set(k, { gid, hash: addrFailed ? null : h, sub: unchanged || (known && guestConsent) ? Boolean(known.sub) : Boolean(known?.sub && c.marketingSubscribed) || (!known && c.marketingSubscribed) });
    }
  }

  if (steps.includes('subscribers')) {
    // Newsletter-only subscribers (owner's yes, 11 Dec): an email-only customer marked as subscribed, single opt-in, so
    // Shopify sends no confirmation; a guest customer already loaded is marked as subscribed. Someone already marked
    // subscribed is never touched again, so a later unsubscribe in Shopify stands.
    const subscribe = async (gid) => (await api.gql(Q.consent, { input: { customerId: gid, emailMarketingConsent: { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' } } })).customerEmailMarketingConsentUpdate;
    for (const sub of subscribers) {
      const k = `customer:${sub.key}`;
      const known = state.get(k);
      if (known?.preexisting) { count('subscribers: left as it was (customer was already in Shopify)'); continue; }
      if (sub.subscribed === false) {
        // Unsubscribed on the old store: only someone this move marked as subscribed is unsubscribed.
        if (!known?.gid || !known.sub) continue;
        if (dryRun) { count('subscribers: would unsubscribe (unsubscribed on the old store)'); continue; }
        const u = (await api.gql(Q.consent, { input: { customerId: known.gid, emailMarketingConsent: { marketingState: 'UNSUBSCRIBED' } } })).customerEmailMarketingConsentUpdate;
        if (u.userErrors.length) { fail('subscribers', [sub.key], `consent ${errorCodes(u.userErrors)}`, u.userErrors); continue; }
        const { k: _k, ...keep } = known;
        state.set(k, { ...keep, sub: false });
        count('subscribers: unsubscribed (unsubscribed on the old store)');
        continue;
      }
      if (known?.gid && known.sub) { count('subscribers: skipped (already subscribed)'); continue; }
      if (dryRun) {
        if (known?.gid) { count('subscribers: would subscribe (customer already loaded)'); continue; }
        if (steps.includes('customers') && customerKeys.has(sub.key)) { count('subscribers: subscribed when the customers step makes the guest'); continue; }
        const found = (await api.gql(Q.customerByEmail, { q: `email:"${sub.email}"` })).customers.nodes;
        count(found.length && !found[0].tags.includes('magento-import') ? 'subscribers: would leave as it is (customer was already in Shopify)' : 'subscribers: would create or match');
        continue;
      }
      let gid = known?.gid;
      if (!gid) {
        const found = (await api.gql(Q.customerByEmail, { q: `email:"${sub.email}"` })).customers.nodes;
        if (found.length > 1) { fail('subscribers', [sub.key], 'more than one account with this email in Shopify', null); continue; }
        if (found.length && !found[0].tags.includes('magento-import')) {
          state.set(k, { gid: found[0].id, preexisting: true });
          count('subscribers: left as it was (customer was already in Shopify)');
          continue;
        }
        if (found.length) gid = found[0].id;
        else {
          const r = (await api.gql(Q.customerCreate, { input: {
            email: sub.email, tags: ['magento-import', 'newsletter-only'],
            emailMarketingConsent: { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' },
            metafields: [{ namespace: 'migration', key: 'old_ids', type: 'single_line_text_field', value: 'newsletter' }],
          } })).customerCreate;
          if (r.userErrors.length) { fail('subscribers', [sub.key], errorCodes(r.userErrors), r.userErrors); continue; }
          state.set(k, { gid: r.customer.id, sub: true, newsletterOnly: true });
          count('subscribers: created');
          continue;
        }
      }
      const u = await subscribe(gid);
      if (u.userErrors.length) { fail('subscribers', [sub.key], `consent ${errorCodes(u.userErrors)}`, u.userErrors); continue; }
      state.set(k, { ...(known ?? {}), gid, sub: true });
      count(known?.gid ? 'subscribers: subscribed (customer already loaded)' : 'subscribers: subscribed (found in Shopify from an earlier run)');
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
      let rec = state.get(k);
      if (rec?.done) { count('companies: skipped (exists)'); continue; }
      const cid = custId(co.customerKey);
      if (!cid) { count('companies: waiting for their customer'); continue; }
      if (!rec && state.get(`customer:${co.customerKey}`)?.preexisting) {
        // Making a company would change an account that was in Shopify before the move: left for the owner.
        count('companies: held (its customer was already in Shopify)'); if (!dryRun) state.error('companies', [co.customerKey], 'customer was already in Shopify', null); continue;
      }
      if (dryRun) { count(rec ? 'companies: would finish' : 'companies: would create'); continue; }
      const externalId = companyExternalId(co.customerKey);
      if (!rec) {
        const found = (await api.gql(Q.companyByExternalId, { q: `external_id:"${externalId}"` })).companies.nodes.find((x) => x.externalId === externalId);
        if (found) { rec = { gid: found.id, locationId: found.locations.nodes[0]?.id, roles: found.contactRoles.nodes }; count('companies: matched existing'); }
        else {
          const loc = { name: co.name, shippingAddress: companyAddress(co.location.shipping), billingSameAsShipping: !co.location.billing || addrKey(co.location.billing) === addrKey(co.location.shipping ?? {}) };
          if (!loc.billingSameAsShipping) loc.billingAddress = companyAddress(co.location.billing);
          if (termsId) loc.buyerExperienceConfiguration = { paymentTermsTemplateId: termsId };
          const r = (await api.gql(Q.companyCreate, { input: { company: { name: co.name, externalId, note: 'Moved from the old store' }, companyLocation: loc } })).companyCreate;
          if (r.userErrors.length) { fail('companies', [co.customerKey], errorCodes(r.userErrors), r.userErrors); continue; }
          rec = { gid: r.company.id, locationId: r.company.locations.nodes[0].id, roles: r.company.contactRoles.nodes };
          count('companies: created');
        }
        state.set(k, rec);
      }
      // Each set-up step is recorded once it succeeds, so a later run redoes only what is missing.
      const save = (patch) => { rec = { ...rec, ...patch }; state.set(k, rec); };
      const step = async (flag, run) => {
        if (rec[flag]) return true;
        const res = await run();
        if (res.userErrors.length) { fail('companies', [co.customerKey], `${flag} ${errorCodes(res.userErrors)}`, res.userErrors); return false; }
        save({ [flag]: res.value ?? true });
        return true;
      };
      const ok1 = await step('contactId', async () => { const a = (await api.gql(Q.assignContact, { companyId: rec.gid, customerId: cid })).companyAssignCustomerAsContact; return { userErrors: a.userErrors, value: a.companyContact?.id }; });
      if (!ok1) continue;
      const role = (rec.roles ?? []).find((x) => /order/i.test(x.name)) ?? rec.roles?.[0];
      const ok = [
        await step('main', async () => (await api.gql(Q.mainContact, { companyId: rec.gid, companyContactId: rec.contactId })).companyAssignMainContact),
        role ? await step('role', async () => (await api.gql(Q.assignRole, { companyContactId: rec.contactId, companyContactRoleId: role.id, companyLocationId: rec.locationId })).companyContactAssignRole) : true,
        // Only ever makes a location exempt, never clears it: an exemption set in Shopify is kept (owner, 8 Dec).
        co.taxExempt ? await step('tax', async () => (await api.gql(Q.locationTax, { id: rec.locationId, exempt: true })).companyLocationTaxSettingsUpdate) : true,
      ].every(Boolean);
      if (ok) save({ done: true });
    }
  }

  if (steps.includes('credit') && !skipCredit) {
    const target = new Map(credit.map((c) => [c.customerKey, c]));
    // Every customer we know of is brought to its target, which is zero when it no longer has credit.
    const keys = new Set([...target.keys(), ...customers.map((c) => c.key)]);
    for (const key of keys) {
      const want = target.get(key);
      const crec = state.get(`customer:${key}`);
      if (crec?.preexisting) {
        // A customer who was in Shopify before the move: credit is only ever added (what was added is recorded), never taken away.
        // A balance before an unconfirmed add was written first: settle it before anything else, whatever is now due.
        const balance = async () => { const n = (await api.gql(Q.creditBalance, { id: crec.gid })).node; const a = (n?.storeCreditAccounts?.nodes ?? []).find((x) => x.balance.currencyCode === 'USD'); return a ? Math.round(Number(a.balance.amount) * 100) : 0; };
        let rec2 = crec;
        if (rec2.creditPending && !dryRun) {
          const now = await balance();
          if (now === rec2.creditPending.before + rec2.creditPending.cents) rec2 = { ...rec2, creditAdded: (rec2.creditAdded ?? 0) + rec2.creditPending.cents, creditPending: null };
          else if (now === rec2.creditPending.before) rec2 = { ...rec2, creditPending: null };
          else { count('credit: held (balance changed while an add was unconfirmed; left for the owner)'); state.error('credit', want?.oldIds ?? [], 'unconfirmed add, balance moved', null); continue; }
          state.set(`customer:${key}`, rec2);
        }
        const due = want && want.target !== 'companyLocation' ? want.cents : 0;
        const add = due - (rec2.creditAdded ?? 0);
        if (want?.target === 'companyLocation') count('credit: pre-existing customer, credit goes to the company location');
        if (add < 0) { count('credit: pre-existing customer now due less than was added (left for the owner)'); if (!dryRun) state.error('credit', want?.oldIds ?? [], 'due less than added', null); }
        else if (add === 0) { if (due) count('credit: skipped (already right)'); }
        else if (dryRun) count('credit: would add');
        else {
          state.set(`customer:${key}`, { ...rec2, creditPending: { before: await balance(), cents: add } });
          const r = (await api.gql(Q.credit, { id: crec.gid, input: { creditAmount: { amount: (add / 100).toFixed(2), currencyCode: 'USD' }, notify: false } }, { retryServerErrors: false })).storeCreditAccountCredit;
          if (r.userErrors.length) { state.set(`customer:${key}`, rec2); fail('credit', want.oldIds, errorCodes(r.userErrors), r.userErrors); }
          else { state.set(`customer:${key}`, { ...rec2, creditAdded: due, creditPending: null }); count('credit: added'); }
        }
        if (!want || want.target !== 'companyLocation') continue;
      }
      // Credit sits on the company location for a B2B buyer, else on the customer; the other place is brought to zero.
      const places = [
        { id: crec?.preexisting ? null : custId(key), cents: want && want.target !== 'companyLocation' ? want.cents : 0 },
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
          ? (await api.gql(Q.credit, { id, input: { creditAmount: { amount: (diff / 100).toFixed(2), currencyCode: 'USD' }, notify: false } }, { retryServerErrors: false })).storeCreditAccountCredit
          : (await api.gql(Q.debit, { id: acct.id, input: { debitAmount: { amount: (-diff / 100).toFixed(2), currencyCode: 'USD' } } }, { retryServerErrors: false })).storeCreditAccountDebit;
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
      let rec = state.get(k);
      if (rec?.done) { count('orders: skipped (exists)'); continue; }
      const cid = custId(o.customerKey);
      if (!cid) { count('orders: waiting for their customer'); continue; }
      if (!rec?.gid && o.toCompany && !state.get(`company:${o.customerKey}`)?.done) {
        // Made without its company location, an order can't be linked later: it waits (or is held with its company).
        count(state.get(`customer:${o.customerKey}`)?.preexisting ? 'orders: held with their company' : 'orders: waiting for their company'); continue;
      }
      if (dryRun) { count(rec ? 'orders: would finish' : 'orders: would create or match'); continue; }
      if (!rec?.gid) {
        // Written before the create, so a run that stops half-way looks the order up (waiting out the search lag) before making it again.
        const found = await search(Q.orderByName, { q: `name:"${o.name}"` }, (d) => d.orders.nodes.filter((n) => n.name === o.name), rec?.pending ? searchWaits : 0);
        if (found.length > 1) { fail('orders', [o.oldId], 'more than one order with this name in Shopify', null); continue; }
        if (found.length) { rec = { gid: found[0].id }; state.set(k, rec); count('orders: matched existing'); }
        else if (rec?.pending && !recreatePending) {
          // It may have been made just before a run stopped and not be searchable yet: never risk a second copy.
          count('orders: held (a run stopped while making it; not found yet, run again later or use --recreate-pending)');
          continue;
        } else {
          state.set(k, { pending: true });
          if (!locationId) locationId = (await api.gql(Q.location)).locations.nodes[0]?.id;
          if (ordersPerMinute) { const gap = 60000 / ordersPerMinute - (Date.now() - last); if (gap > 0) await wait(gap); last = Date.now(); }
          const input = orderInput(o, { customerId: cid, companyLocationId: o.toCompany ? state.get(`company:${o.customerKey}`)?.locationId : null, locationId });
          const r = (await api.gql(Q.orderCreate, { order: input, options: { sendReceipt: false, sendFulfillmentReceipt: false, inventoryBehaviour: 'BYPASS' } }, { retryServerErrors: false })).orderCreate;
          if (r.userErrors.length) { state.set(k, {}); fail('orders', [o.oldId], errorCodes(r.userErrors), r.userErrors); continue; }
          rec = { gid: r.order.id };
          state.set(k, rec);
          count('orders: created');
        }
      }
      // Finish what the order still needs, read from Shopify itself: the cancel, then any refund not yet there.
      const order = (await api.gql(Q.orderById, { id: rec.gid })).order;
      let ok = true;
      // Accepted cancels run in the background; one accepted under an hour ago is waited for, not sent again.
      if (o.status === 'cancelled' && !order.cancelledAt && rec.cancelRequested && Date.now() - rec.cancelRequested < 3600000) { ok = false; count('orders: cancel still running (checked again next run)'); }
      else if (o.status === 'cancelled' && !order.cancelledAt) {
        const c = (await api.gql(Q.orderCancel, { orderId: rec.gid })).orderCancel;
        if (c.orderCancelUserErrors.length) { ok = false; fail('orders', [o.oldId], `cancel ${errorCodes(c.orderCancelUserErrors)}`, c.orderCancelUserErrors); }
        else {
          // The cancel runs in the background: the order is done only once Shopify shows it cancelled.
          // Recorded as soon as it is accepted, so a run that stops while waiting doesn't send it again.
          rec = { ...rec, cancelRequested: Date.now() };
          state.set(k, rec);
          let seen = false;
          for (let i = 0; i < 6 && !seen; i++) { if (i) await wait(5000); seen = Boolean((await api.gql(Q.orderById, { id: rec.gid })).order.cancelledAt); }
          if (seen) count('orders: cancelled'); else { ok = false; count('orders: cancel not finished yet (checked again next run)'); }
        }
      }
      if (o.status === 'cancelled') {
        // A cancelled order is made with no payment, so there is nothing in Shopify to refund.
        if (o.refunds.length) count('refunds: none on a cancelled order (never paid in Shopify)');
        if (ok) state.set(k, { gid: rec.gid, done: true });
        continue;
      }
      const left = remaining(order);
      const ours = order.refunds.filter((r) => r.note === REFUND_NOTE).length; // refunds made in Shopify by hand are not counted
      for (const [i, ref] of o.refunds.slice(ours).entries()) {
        const input2 = refundInput(o, ref, { id: rec.gid, ...left });
        if (!input2) { ok = false; fail('refunds', [o.oldId], 'more refunded than paid', null); break; }
        // The same key on every try and every run, so Shopify makes this refund at most once.
        const rr = (await api.gql(Q.refundCreate, { input: input2, key: `fly-migration-${hash([rec.gid, ours + i])}` })).refundCreate;
        if (rr.userErrors.length) { ok = false; fail('refunds', [o.oldId], errorCodes(rr.userErrors), rr.userErrors); break; }
        applyRefund(left, input2);
        count('refunds: created');
      }
      if (ok) state.set(k, { gid: rec.gid, done: true });
    }
  }

  // Ship-date notes (12 Dec, owner): the old store's ship date in each loaded order's Additional details. Orders made
  // after this change carry it from the start; this step adds it to orders loaded before. orderUpdate sends no email.
  if (steps.includes('shipdates')) {
    for (const sd of shipdates) {
      const k = `shipdate:${sd.oldId}`;
      // Done only for the same date: a rebuilt shipdates.jsonl with another date updates the order again.
      if (state.get(k)?.done && state.get(k).value === sd.shippedAt) { count('ship dates: skipped (already added)'); continue; }
      const rec = state.get(`order:${sd.oldId}`);
      if (!rec?.done || !rec.gid) { count('ship dates: order not loaded yet'); continue; }
      if (dryRun) { count('ship dates: would add (or find already there)'); continue; }
      const order = (await api.gql(Q.orderAttributes, { id: rec.gid })).order;
      if (!order) { fail('ship dates', [sd.oldId], 'order not found in Shopify', null); continue; }
      const attrs = order.customAttributes ?? [];
      if (attrs.some((a) => a.key === SHIP_KEY && a.value === sd.shippedAt)) { state.set(k, { done: true, value: sd.shippedAt }); count('ship dates: already there'); continue; }
      // orderUpdate replaces the whole list, so every other attribute is sent back as it was.
      const customAttributes = [...attrs.filter((a) => a.key !== SHIP_KEY).map(({ key, value }) => ({ key, value: value ?? '' })), { key: SHIP_KEY, value: sd.shippedAt }];
      const r = (await api.gql(Q.orderUpdate, { input: { id: rec.gid, customAttributes } })).orderUpdate;
      if (r.userErrors.length) { fail('ship dates', [sd.oldId], errorCodes(r.userErrors), r.userErrors); continue; }
      state.set(k, { done: true, value: sd.shippedAt });
      count('ship dates: added');
    }
  }
  return R;
}

export const FEE_TITLE = 'Extra fee (old store)';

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
    lineItems: [
      ...o.lines.map((l) => ({ title: l.title, sku: l.sku, quantity: l.quantity, priceSet: money(l.unitCents), requiresShipping: true, taxable: false, properties: l.properties.map((p) => ({ name: p.label, value: p.value })) })),
      // The old store's extra charge on the order, as its own line so the total matches.
      ...(o.feeCents > 0 ? [{ title: FEE_TITLE, quantity: 1, priceSet: money(o.feeCents), requiresShipping: false, taxable: false }] : []),
    ],
    shippingLines: o.shipping.cents || o.shipping.title ? [{ title: o.shipping.title, priceSet: money(o.shipping.cents) }] : [],
    taxLines: o.taxCents ? [{ title: 'Sales tax', rate: o.taxRate, priceSet: money(o.taxCents) }] : [],
    billingAddress: addressInput(o.billing), shippingAddress: addressInput(o.shippingAddress),
    tags: o.tags, note: o.note,
    ...(o.shippedAt ? { customAttributes: [{ key: SHIP_KEY, value: o.shippedAt }] } : {}),
    metafields: [{ namespace: 'migration', key: 'old_id', type: 'single_line_text_field', value: String(o.oldId) }],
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

export const REFUND_NOTE = 'Refunded in the old store';

// What each payment and each line still has left after the refunds already on the order.
export function remaining(order) {
  const cents = (t) => Math.round(Number(t.amountSet.shopMoney.amount) * 100);
  const ok = (t) => !t.status || t.status === 'SUCCESS';
  const refundedFrom = new Map();
  for (const t of order.transactions) if (t.kind === 'REFUND' && ok(t) && t.parentTransaction) refundedFrom.set(t.parentTransaction.id, (refundedFrom.get(t.parentTransaction.id) ?? 0) + cents(t));
  const refundedQty = new Map();
  for (const r of order.refunds ?? []) for (const n of r.refundLineItems?.nodes ?? []) refundedQty.set(n.lineItem.id, (refundedQty.get(n.lineItem.id) ?? 0) + n.quantity);
  return {
    payments: order.transactions.filter((t) => t.kind === 'SALE' && ok(t)).map((t) => ({ id: t.id, gateway: t.gateway, cents: cents(t) - (refundedFrom.get(t.id) ?? 0) })),
    lines: order.lineItems.nodes.map((n) => ({ id: n.id, qty: (n.quantity ?? 0) - (refundedQty.get(n.id) ?? 0) })),
  };
}

// Lowers what is left after a refund this run has just made.
export function applyRefund(left, input) {
  for (const t of input.transactions) { const p = left.payments.find((x) => x.id === t.parentId); p.cents -= Math.round(Number(t.amount) * 100); }
  for (const l of input.refundLineItems) { const x = left.lines.find((y) => y.id === l.lineItemId); x.qty -= l.quantity; }
}

// A refund on the imported order: lines by position, money from the card payment first, then credit, within what each has left.
export function refundInput(o, ref, { id, payments, lines }) {
  const byOld = new Map(o.lines.map((l, i) => [l.oldItemId, lines[i]]));
  let rest = ref.cents;
  const transactions = [];
  for (const p of payments) {
    if (rest <= 0) break;
    const take = Math.min(Math.max(p.cents, 0), rest);
    if (take > 0) transactions.push({ orderId: id, parentId: p.id, gateway: p.gateway, kind: 'REFUND', amount: (take / 100).toFixed(2) });
    rest -= take;
  }
  if (rest > 0) return null;
  return {
    orderId: id, notify: false, processedAt: ref.at, note: REFUND_NOTE,
    refundLineItems: ref.lines.map((l) => ({ x: byOld.get(l.oldItemId), q: l.quantity })).filter(({ x }) => x?.id && x.qty > 0).map(({ x, q }) => ({ lineItemId: x.id, quantity: Math.min(q, x.qty), restockType: 'NO_RESTOCK' })),
    transactions,
  };
}

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
}

// node scripts/migrate/load.mjs --store <name> --clean <dir> --state <dir> [--dry-run] [--steps customers,subscribers,companies,credit,orders,shipdates]
//   [--terms-days 30] [--include-in-progress] [--skip-credit] [--orders-per-minute 5] [--confirm-store <name>] [--verify]
//   [--recheck-addresses] (only with --steps customers: adds missing addresses to unchanged customers; try --dry-run first)
// Token: --token-file <file from authorize.mjs> (a store outside the app's organization), else SHOPIFY_ADMIN_TOKEN,
// else SHOPIFY_DEV_CLIENT_ID + SHOPIFY_DEV_CLIENT_SECRET (same organization only). A store other than the test store
// needs --confirm-store with its name typed again (and, by design §1, the owner's yes for that run).
// Compared as URLs so it also holds on Windows (backslashes, drive letter).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = arg('--store');
  const clean = arg('--clean');
  const stateDir = arg('--state');
  if (!store || !clean || !stateDir) { console.error('usage: load.mjs --store <name> --clean <dir> --state <dir> [options]'); process.exit(2); }
  const dryRun = process.argv.includes('--dry-run');
  if (store !== TEST_STORE && !dryRun && arg('--confirm-store') !== store) { console.error(`writing to ${store}: type its name again with --confirm-store`); process.exit(2); }
  const { client } = await import('./shopify.mjs');
  if (process.argv.includes('--recheck-addresses') && arg('--steps') !== 'customers') { console.error('--recheck-addresses runs only with --steps customers'); process.exit(2); }
  if (process.argv.includes('--token-file') && !arg('--token-file')) { console.error('--token-file needs a file name'); process.exit(2); }
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const token = await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const api = client({ store, token, log: console.log });
  const state = stateStore(stateDir);
  const opts = { api, clean, state, dryRun, recreatePending: process.argv.includes('--recreate-pending'), steps: (arg('--steps') ?? 'customers,subscribers,companies,credit,orders,shipdates').split(','), termsDays: arg('--terms-days') ? Number(arg('--terms-days')) : null,
    includeInProgress: process.argv.includes('--include-in-progress'), skipCredit: process.argv.includes('--skip-credit'), recheckAddresses: process.argv.includes('--recheck-addresses'), ordersPerMinute: Number(arg('--orders-per-minute', '0')) };
  if (!arg('--orders-per-minute')) {
    // Development and trial stores take at most 5 new orders a minute.
    const plan = (await api.gql('{ shop { plan { partnerDevelopment publicDisplayName } } }')).shop.plan;
    if (plan.partnerDevelopment || /trial/i.test(plan.publicDisplayName ?? '')) opts.ordersPerMinute = 5;
  }
  const r = await load(opts);
  for (const [k, v] of Object.entries(r).sort()) console.log(`${k}: ${v}`);
  if (process.argv.includes('--verify') && !dryRun) {
    const { verify } = await import('./verify.mjs');
    const v = await verify({ api, clean, state, includeInProgress: opts.includeInProgress, skipCredit: opts.skipCredit });
    for (const l of v.lines) console.log(l);
    process.exit(v.ok ? 0 : 1);
  }
}
