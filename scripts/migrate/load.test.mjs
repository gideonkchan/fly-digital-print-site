// node --test scripts/migrate/load.test.mjs (made-up data and a fake Shopify only; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './shopify.mjs';
import { fakeShopify } from './fake-shopify.mjs';
import { rehearse } from './rehearsal.mjs';
import { orderInput, refundInput, remaining, applyRefund } from './load.mjs';

const quiet = () => {};
const noWait = async () => {};

for (const dev of [false, true]) {
  test(`rehearsal on a fake ${dev ? 'development' : 'paid'} store: PASS, second run only skips, nothing emailed, all removed`, async () => {
    const fake = fakeShopify({ dev });
    const lines = [];
    const api = client({ store: 'midas-print-test', token: 't', fetchImpl: fake.fetchImpl, wait: noWait });
    const ok = await rehearse({ api, log: (l) => lines.push(l), wait: noWait });
    assert.equal(ok, true, lines.join('\n'));
    assert.deepEqual(fake.S.emails, []);
    assert.equal(fake.S.orders.size + fake.S.customers.size + fake.S.companies.size, 0);
    const first = JSON.parse(lines.find((l) => l.startsWith('first load: ')).slice(12));
    assert.equal(first['customers: created'], 38);
    assert.equal(first['companies: created'], 2);
    assert.equal(first['orders: created'], 54);
    assert.equal(first['refunds: created'], 2);
    if (!dev) assert.equal(first['credit: added'], 9);
    else assert.equal(first['credit: not run (store credit is not available here)'], 1);
    assert.ok(lines.some((l) => l.startsWith('PASS orders: net sales')));
    assert.doesNotMatch(lines.join('\n'), /@|Sample\d|José/);
  });
}

test('the rehearsal refuses any store but the test store', async () => {
  const fake = fakeShopify();
  await assert.rejects(rehearse({ api: client({ store: 'flydigitalprint', token: 't', fetchImpl: fake.fetchImpl }), log: quiet }), /test store only/);
  assert.equal(fake.S.calls, 0);
});

test('orderInput: payments add up to the total; credit is its own payment; finished orders are closed and fulfilled', () => {
  const o = { name: '#M1', email: 'a@example.com', processedAt: '2026-01-10T15:30:00Z', status: 'finished', lines: [{ oldItemId: '1', title: 'Banner', sku: 'S', quantity: 2, unitCents: 2250, properties: [] }], shipping: { title: 'UPS Ground', cents: 2500 }, taxCents: 413, taxRate: 0.0918, discountCents: 225, discountCode: 'X', creditPaidCents: 1000, giftCardCents: 0, otherPaidCents: 6188, refunds: [], tracking: [{ number: '1Z', company: 'UPS' }], billing: null, shippingAddress: null, tags: ['magento-import'] };
  const i = orderInput(o, { customerId: 'c', companyLocationId: null, locationId: 'l' });
  const paid = i.transactions.reduce((s, t) => s + Math.round(Number(t.amountSet.shopMoney.amount) * 100), 0);
  assert.equal(paid, 4500 + 2500 + 413 - 225);
  assert.deepEqual(i.transactions.map((t) => t.gateway), ['Card or purchase order (old store)', 'Store credit (old store)']);
  assert.equal(i.fulfillmentStatus, 'FULFILLED');
  assert.equal(i.fulfillment.notifyCustomer, false);
  assert.equal(i.closedAt, o.processedAt);
});

test('refundInput: card first, then credit, within what each payment and line has left', () => {
  const order = { lineItems: { nodes: [{ id: 'L1', quantity: 3 }] }, transactions: [
    { id: 'T1', kind: 'SALE', gateway: 'card', amountSet: { shopMoney: { amount: '10.00' } } },
    { id: 'T2', kind: 'SALE', gateway: 'credit', amountSet: { shopMoney: { amount: '5.00' } } },
    { id: 'T3', kind: 'REFUND', gateway: 'card', amountSet: { shopMoney: { amount: '5.00' } }, parentTransaction: { id: 'T1' } },
  ], refunds: [{ note: 'Refunded in the old store', refundLineItems: { nodes: [{ lineItem: { id: 'L1' }, quantity: 1 }] } }] };
  const o = { lines: [{ oldItemId: '9', quantity: 3 }] };
  const left = remaining(order);
  const r = refundInput(o, { at: '2026-02-01T00:00:00Z', cents: 800, lines: [{ oldItemId: '9', quantity: 5 }] }, { id: 'o', ...left });
  assert.deepEqual(r.transactions.map((t) => [t.parentId, t.amount]), [['T1', '5.00'], ['T2', '3.00']]);
  assert.deepEqual(r.refundLineItems, [{ lineItemId: 'L1', quantity: 2, restockType: 'NO_RESTOCK' }]);
  assert.equal(r.notify, false);
  applyRefund(left, r);
  assert.equal(refundInput(o, { at: 'x', cents: 300, lines: [] }, { id: 'o', ...left }), null, 'only $2 left');
});

// --- Resume and real-API behaviour (review of PR #43)
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSample, SAMPLE_AS_OF } from './sample-export.mjs';
import { writeDump } from './sql.mjs';
import { transformFile, writeOutputs } from './transform.mjs';
import { load, stateStore } from './load.mjs';
import { verify } from './verify.mjs';

function setup(opts) {
  const dir = mkdtempSync(join(tmpdir(), 'load-'));
  writeFileSync(join(dir, 'sample.sql'), writeDump(buildSample()));
  writeOutputs(transformFile(join(dir, 'sample.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] }), join(dir, 'clean'));
  // Made-up data only: one company made exempt, so the location tax step (which only ever makes a location exempt) runs.
  const cp = join(dir, 'clean', 'companies.jsonl');
  const cos = readFileSync(cp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  cos[0].taxExempt = true;
  writeFileSync(cp, cos.map((c) => JSON.stringify(c)).join('\n') + '\n');
  const fake = fakeShopify(opts);
  const api = client({ store: 'midas-print-test', token: 't', fetchImpl: fake.fetchImpl, wait: noWait });
  const run = () => load({ api, clean: join(dir, 'clean'), state: stateStore(join(dir, 'state')), includeInProgress: true, wait: noWait, log: quiet });
  const check = () => verify({ api, clean: join(dir, 'clean'), state: stateStore(join(dir, 'state')), includeInProgress: true, wait: noWait });
  return { dir, fake, api, run, check, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('search lag: the rehearsal still passes, with no duplicates', async () => {
  const fake = fakeShopify({ searchLag: 2 });
  const lines = [];
  const ok = await rehearse({ api: client({ store: 'midas-print-test', token: 't', fetchImpl: fake.fetchImpl, wait: noWait }), log: (l) => lines.push(l), wait: noWait });
  assert.equal(ok, true, lines.join('\n'));
});

for (const [kind, at] of [...['refundCreate(', 'orderCancel(', 'companyLocationTaxSettingsUpdate(', 'companyAssignCustomerAsContact(', 'customerAddressCreate(', 'storeCreditAccountCredit(', 'order(id: $id)'].map((a) => ['crashOnce', a]), ['crashAfter', 'refundCreate('], ['crashAfter', 'storeCreditAccountCredit('], ['crashAfter', 'orderCancel(']]) {
  test(`a run that stops ${kind === 'crashAfter' ? 'just after' : 'at'} ${at} is finished by the next run, with nothing made twice`, async () => {
    const t = setup({ [kind]: at });
    try {
      await assert.rejects(t.run(), /stopped here/);
      await t.run();
      const third = await t.run();
      assert.ok(Object.keys(third).every((k) => k.includes('skipped')), JSON.stringify(third));
      const v = await t.check();
      assert.equal(v.ok, true, v.lines.join('\n'));
      assert.equal(t.fake.S.orders.size, 54);
      const exemptCos = readFileSync(join(t.dir, 'clean', 'companies.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c.taxExempt).length;
      assert.ok(exemptCos > 0, 'the sample has an exempt company');
      assert.equal([...t.fake.S.locations.values()].filter((l) => l.taxExempt === true).length, exemptCos, 'exempt locations are made exempt');
      assert.equal([...t.fake.S.locations.values()].filter((l) => l.taxExempt === false).length, 0, 'no location is ever set to not exempt');
    } finally { t.done(); }
  });
}

test('an order created just before a stop (map says pending, search lags) is found, not made twice', async () => {
  const t = setup({ searchLag: 3 });
  try {
    await t.run();
    const ids = join(t.dir, 'state', 'ids.jsonl');
    const lines = readFileSync(ids, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const k = lines.find((r) => r.k.startsWith('order:') && r.done).k;
    writeFileSync(ids, lines.map((r) => JSON.stringify(r.k === k ? { k, pending: true } : r)).join('\n') + '\n');
    const again = await t.run();
    assert.equal(again['orders: matched existing'], 1);
    assert.equal(t.fake.S.orders.size, 54);
  } finally { t.done(); }
});

test('consent: never sent on update; a customer who unsubscribed in the old store is unsubscribed', async () => {
  const t = setup();
  try {
    await t.run();
    const p = join(t.dir, 'clean', 'customers.jsonl');
    const cs = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const c = cs.find((x) => x.marketingSubscribed);
    c.marketingSubscribed = false;
    writeFileSync(p, cs.map((x) => JSON.stringify(x)).join('\n') + '\n');
    const again = await t.run();
    assert.equal(again['customers: updated'], 1, JSON.stringify(again));
    const sc = [...t.fake.S.customers.values()].find((x) => x.email === c.email);
    assert.equal(sc.emailMarketingConsent.marketingState, 'UNSUBSCRIBED');
  } finally { t.done(); }
});

test('two refunds on one order: the second takes only what the first left', async () => {
  const t = setup();
  try {
    const p = join(t.dir, 'clean', 'orders-24m.jsonl');
    const os = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const o = os.find((x) => x.financial === 'partially_refunded');
    o.refunds.push({ at: '2026-08-01T00:00:00Z', cents: 2250, lines: [{ oldItemId: o.lines[0].oldItemId, quantity: 1 }] });
    o.financial = 'partially_refunded';
    writeFileSync(p, os.map((x) => JSON.stringify(x)).join('\n') + '\n');
    const r = await t.run();
    assert.equal(r['refunds: created'], 3, JSON.stringify(r));
    assert.equal((await t.check()).ok, true);
  } finally { t.done(); }
});

test('a customer already in Shopify keeps its tags and credit; old-store credit is only added', async () => {
  const t = setup();
  try {
    const c = readFileSync(join(t.dir, 'clean', 'credit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((x) => x.target === 'customer');
    assert.ok(c, 'the sample has customer credit');
    t.fake.S.customers.set('gid://shopify/Customer/900', { id: 'gid://shopify/Customer/900', email: c.customerKey, tags: ['vip'], addresses: [], credit: 500 });
    await t.run();
    await t.run();
    const pre = t.fake.S.customers.get('gid://shopify/Customer/900');
    assert.deepEqual(pre.tags, ['vip']);
    assert.equal(pre.credit, 500 + c.cents);
    const v = await t.check();
    assert.equal(v.ok, true, 'verify checks what the move added, not the whole balance: ' + v.lines.join('\n'));
  } finally { t.done(); }
});

test('old-store credit for a customer already in Shopify is added once, even when a run stops just after the add', async () => {
  const t = setup({ crashAfter: 'storeCreditAccountCredit(' });
  try {
    const c = readFileSync(join(t.dir, 'clean', 'credit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((x) => x.target === 'customer');
    t.fake.S.customers.set('gid://shopify/Customer/900', { id: 'gid://shopify/Customer/900', email: c.customerKey, tags: [], addresses: [], credit: 500 });
    await assert.rejects(t.run(), /stopped here/);
    await t.run();
    await t.run();
    assert.equal(t.fake.S.customers.get('gid://shopify/Customer/900').credit, 500 + c.cents);
  } finally { t.done(); }
});

test('a company whose customer was already in Shopify is held, and the account is left as it was', async () => {
  const t = setup();
  try {
    const co = readFileSync(join(t.dir, 'clean', 'companies.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))[0];
    t.fake.S.customers.set('gid://shopify/Customer/901', { id: 'gid://shopify/Customer/901', email: co.customerKey, tags: ['vip'], addresses: [] });
    const r = await t.run();
    assert.ok(r['companies: held (its customer was already in Shopify)'] >= 1, JSON.stringify(r));
    assert.equal([...t.fake.S.companies.values()].some((x) => (x.contacts ?? []).includes('gid://shopify/Customer/901')), false);
    const theirs = readFileSync(join(t.dir, 'clean', 'orders-24m.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((o) => o.customerKey === co.customerKey && o.toCompany);
    assert.equal(r['orders: held with their company'] ?? 0, theirs.length, 'its company orders wait with it');
    const v = await t.check();
    assert.equal(v.ok, false);
    assert.ok(v.lines.some((l) => /held \(customer was already in Shopify\)/.test(l)), v.lines.join('\n'));
  } finally { t.done(); }
});

test('a cancel still running is waited for, not sent again', async () => {
  const t = setup({ cancelLag: 8 });
  try {
    await t.run();
    const first = t.fake.S.cancelCalls;
    await t.run();
    assert.equal(t.fake.S.cancelCalls, first, 'no second cancel while the first runs');
    const third = await t.run();
    assert.ok(Object.keys(third).every((k) => k.includes('skipped')), JSON.stringify(third));
    assert.equal((await t.check()).ok, true);
  } finally { t.done(); }
});

test('a dry run writes no error lines', async () => {
  const t = setup();
  try {
    const co = readFileSync(join(t.dir, 'clean', 'companies.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))[0];
    t.fake.S.customers.set('gid://shopify/Customer/901', { id: 'gid://shopify/Customer/901', email: co.customerKey, tags: [], addresses: [] });
    await t.run();
    const errs = join(t.dir, 'state', 'errors.jsonl');
    const before = readFileSync(errs, 'utf8');
    await load({ api: t.api, clean: join(t.dir, 'clean'), state: stateStore(join(t.dir, 'state')), includeInProgress: true, dryRun: true, wait: async () => {}, log: () => {} });
    assert.equal(readFileSync(errs, 'utf8'), before);
  } finally { t.done(); }
});

test('an update never sends tax-exempt status, so an exemption set in Shopify is kept', async () => {
  const t = setup();
  try {
    await t.run();
    const p = join(t.dir, 'clean', 'customers.jsonl');
    const cs = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    for (const c of cs) { c.lastName = `${c.lastName}x`; c.taxExempt = true; }
    writeFileSync(p, cs.map((c) => JSON.stringify(c)).join('\n') + '\n');
    const r = await t.run();
    assert.ok(r['customers: updated'] > 0, JSON.stringify(r));
    assert.equal(t.fake.S.taxExemptOnUpdate ?? 0, 0);
  } finally { t.done(); }
});

test('rehearsal error lines show field and message, cut to 200 characters', async () => {
  const { errorDetail } = await import('./rehearsal.mjs');
  assert.equal(errorDetail({ kind: 'orders', old: ['7'], detail: [{ field: ['order', 'lineItems'], message: 'is invalid', code: 'INVALID' }, { field: null, code: 'INVALID' }] }), 'orders ["7"] order.lineItems: is invalid; -: INVALID');
  assert.equal(errorDetail({ kind: 'credit', old: null, detail: 'x'.repeat(300) }).length, 'credit [] '.length + 200);
});

test('the scripts run when started from a folder whose path needs URL escaping (as on Windows)', async () => {
  const { execFileSync } = await import('node:child_process');
  const { cpSync } = await import('node:fs');
  const here = new URL('.', import.meta.url).pathname;
  const dir = mkdtempSync(join(tmpdir(), 'with space '));
  try {
    cpSync(here, dir, { recursive: true });
    let code = 0;
    try { execFileSync(process.execPath, [join(dir, 'transform.mjs')], { stdio: 'pipe' }); } catch (e) { code = e.status; }
    assert.equal(code, 2, 'transform must reach its usage check, not exit silently');
    execFileSync(process.execPath, [join(dir, 'sample-export.mjs'), join(dir, 'out.sql')], { stdio: 'pipe' });
    assert.ok(readFileSync(join(dir, 'out.sql'), 'utf8').includes('INSERT INTO'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the same street for another recipient is a second address; --recheck-addresses adds one missing from Shopify without updating the customer', async () => {
  const t = setup();
  try {
    const p = join(t.dir, 'clean', 'customers.jsonl');
    const cs = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const c = cs.find((x) => x.addresses.length === 1);
    c.addresses.push({ ...c.addresses[0], firstName: 'Other', lastName: 'Person' });
    writeFileSync(p, cs.map((x) => JSON.stringify(x)).join('\n') + '\n');
    await t.run();
    const sc = [...t.fake.S.customers.values()].find((x) => x.email === c.email);
    assert.equal(sc.addresses.length, 2);
    // As if an earlier run had skipped the second one: a plain re-run leaves it, a recheck adds it.
    sc.addresses.pop();
    const plain = await t.run();
    assert.equal(sc.addresses.length, 1, JSON.stringify(plain));
    const run = (o) => load({ api: t.api, clean: join(t.dir, 'clean'), state: stateStore(join(t.dir, 'state')), includeInProgress: true, wait: noWait, log: quiet, ...o });
    const dry = await run({ recheckAddresses: true, dryRun: true });
    assert.equal(dry['customers: would recheck addresses'], cs.length - (dry['customers: skipped (was already in Shopify; left as it was)'] ?? 0), JSON.stringify(dry));
    assert.equal(dry['addresses: would create'], 1, JSON.stringify(dry));
    assert.equal(sc.addresses.length, 1);
    const again = await run({ recheckAddresses: true });
    assert.equal(sc.addresses.length, 2);
    assert.equal(again['addresses: created'], 1, JSON.stringify(again));
    assert.equal(again['customers: updated'], undefined, JSON.stringify(again));
    assert.equal((await run({ recheckAddresses: true }))['addresses: created'], undefined);
    // Only the name's letter case or spacing differs: the same address, not added again.
    const cs2 = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const c2 = cs2.find((x) => x.email === c.email);
    c2.addresses.push({ ...c2.addresses[1], firstName: ' OTHER ', lastName: 'person' });
    writeFileSync(p, cs2.map((x) => JSON.stringify(x)).join('\n') + '\n');
    await t.run();
    assert.equal(sc.addresses.length, 2);
  } finally { t.done(); }
});

test('a recheck reads every page of a customer\'s Shopify addresses and ignores the zip format Shopify writes back', async () => {
  const t = setup();
  try {
    const p = join(t.dir, 'clean', 'customers.jsonl');
    const cs = readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const c = cs.find((x) => x.addresses.length === 1);
    for (let i = 0; i < 6; i++) c.addresses.push({ ...c.addresses[0], address1: `${i + 2} Made-up Lane`, zip: 'A1A1A1' });
    writeFileSync(p, cs.map((x) => JSON.stringify(x)).join('\n') + '\n');
    await t.run();
    const sc = [...t.fake.S.customers.values()].find((x) => x.email === c.email);
    assert.equal(sc.addresses.length, 7);
    // Shopify hands addresses back two to a page and with its own spacing in the zip.
    t.fake.S.addressPageSize = 2;
    t.fake.S.zipFormat = (z) => (z === 'A1A1A1' ? 'A1A 1A1' : z);
    const run = (o) => load({ api: t.api, clean: join(t.dir, 'clean'), state: stateStore(join(t.dir, 'state')), includeInProgress: true, wait: noWait, log: quiet, ...o });
    const dry = await run({ recheckAddresses: true, dryRun: true });
    assert.equal(dry['addresses: would create'], undefined, JSON.stringify(dry));
    sc.addresses.pop();
    const dry2 = await run({ recheckAddresses: true, dryRun: true });
    assert.equal(dry2['addresses: would create'], 1, JSON.stringify(dry2));
    const real = await run({ recheckAddresses: true });
    assert.equal(real['addresses: created'], 1, JSON.stringify(real));
    assert.equal(sc.addresses.length, 7);
    // Shopify refuses an address it calls a duplicate of one it has: counted as present, the customer's hash is kept, and
    // the next recheck tries it again only because addrKey still differs (12 Dec).
    sc.addresses.pop();
    t.fake.S.addressExists = () => true;
    const dup = await run({ recheckAddresses: true });
    assert.equal(dup['addresses: already in Shopify (Shopify matched it)'], 1, JSON.stringify(dup));
    assert.equal(dup['addresses: failed (INVALID)'], undefined, JSON.stringify(dup));
    assert.notEqual(stateStore(join(t.dir, 'state')).get(`customer:${c.key}`).hash, null);
    // A customer deleted from Shopify: the dry run counts it and writes no error line.
    t.fake.S.customers.delete(sc.id);
    const errs = join(t.dir, 'state', 'errors.jsonl');
    const before = existsSync(errs) ? readFileSync(errs, 'utf8') : '';
    const gone = await run({ steps: ['customers'], recheckAddresses: true, dryRun: true });
    assert.equal(gone['customers: would fail (not found in Shopify)'], 1, JSON.stringify(gone));
    assert.equal(existsSync(errs) ? readFileSync(errs, 'utf8') : '', before);
    const goneReal = await run({ steps: ['customers'], recheckAddresses: true });
    assert.equal(goneReal['customers: failed (not found in Shopify)'], 1, JSON.stringify(goneReal));
  } finally { t.done(); }
});

test('newsletter-only subscribers: added to a store already loaded, then kept subscribed when the switch reloads with guests marked', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'subs-'));
  try {
    const T = buildSample();
    writeFileSync(join(dir, 'before.sql'), writeDump(T));
    const guestEmail = T.sales_flat_order.find((o) => !o.customer_id && o.customer_email).customer_email;
    T.newsletter_subscriber.push(
      { subscriber_id: 901, customer_id: 0, subscriber_email: 'only.reader@example.com', subscriber_status: 1 },
      { subscriber_id: 902, customer_id: 0, subscriber_email: guestEmail, subscriber_status: 1 },
    );
    writeFileSync(join(dir, 'after.sql'), writeDump(T));
    const opts = { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] };
    const clean = join(dir, 'clean');
    writeOutputs(transformFile(join(dir, 'before.sql'), opts), clean);
    const fake = fakeShopify();
    const api = client({ store: 'midas-print-test', token: 't', fetchImpl: fake.fetchImpl, wait: noWait });
    const run = (o = {}) => load({ api, clean, state: stateStore(join(dir, 'state')), includeInProgress: true, wait: noWait, log: quiet, ...o });
    const check = () => verify({ api, clean, state: stateStore(join(dir, 'state')), includeInProgress: true, wait: noWait });
    await run();
    const byEmail = (e) => [...fake.S.customers.values()].find((c) => c.email === e);
    assert.equal(byEmail(guestEmail).emailMarketingConsent, undefined);
    // As on 12 Dec: only subscribers.jsonl is written; the other clean files stay as the store was loaded from them.
    const customersBefore = readFileSync(join(clean, 'customers.jsonl'), 'utf8');
    writeOutputs(transformFile(join(dir, 'after.sql'), opts), clean, { only: 'subscribers' });
    assert.equal(readFileSync(join(clean, 'customers.jsonl'), 'utf8'), customersBefore);
    const dry = await run({ steps: ['subscribers'], dryRun: true });
    assert.equal(dry['subscribers: would create or match'], 1, JSON.stringify(dry));
    assert.equal(dry['subscribers: would subscribe (customer already loaded)'], 1, JSON.stringify(dry));
    assert.equal(byEmail('only.reader@example.com'), undefined);
    const real = await run({ steps: ['subscribers'] });
    assert.equal(real['subscribers: created'], 1, JSON.stringify(real));
    assert.equal(real['subscribers: subscribed (customer already loaded)'], 1, JSON.stringify(real));
    const reader = byEmail('only.reader@example.com');
    assert.deepEqual(reader.emailMarketingConsent, { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' });
    assert.deepEqual(reader.tags, ['magento-import', 'newsletter-only']);
    assert.equal(reader.firstName, undefined);
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'SUBSCRIBED');
    assert.equal((await run({ steps: ['subscribers'] }))['subscribers: skipped (already subscribed)'], 2);
    // A plain re-run with the old customers file leaves the guest subscribed, even when the guest's record must be
    // updated (an earlier address failure leaves no hash), and a recheck keeps it marked as subscribed (review, 12 Dec).
    const st = stateStore(join(dir, 'state'));
    const { k: _k, ...g } = st.get(`customer:${guestEmail}`);
    st.set(`customer:${guestEmail}`, { ...g, hash: null });
    const upd = await run();
    assert.equal(upd['customers: updated'], 1, JSON.stringify(upd));
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'SUBSCRIBED');
    await run({ steps: ['customers'], recheckAddresses: true });
    assert.equal(stateStore(join(dir, 'state')).get(`customer:${guestEmail}`).sub, true);
    // Unsubscribed in Shopify since: the next run does not subscribe them again.
    byEmail(guestEmail).emailMarketingConsent = { marketingState: 'UNSUBSCRIBED' };
    assert.equal((await run())['subscribers: skipped (already subscribed)'], 2);
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'UNSUBSCRIBED');
    byEmail(guestEmail).emailMarketingConsent = { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' };
    // The switch: a full transform marks the guest as subscribed; the reload keeps both subscribed and adds no one twice.
    writeOutputs(transformFile(join(dir, 'after.sql'), opts), clean);
    const sw = await run();
    assert.equal(sw['subscribers: skipped (already subscribed)'], 2, JSON.stringify(sw));
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'SUBSCRIBED');
    assert.equal([...fake.S.customers.values()].filter((c) => c.email === 'only.reader@example.com').length, 1);
    const v = await check();
    assert.equal(v.ok, true, v.lines.join('\n'));
    assert.ok(v.lines.includes('PASS subscribers: every one is in Shopify (2/2)'), v.lines.join('\n'));
    assert.ok(v.lines.includes('PASS subscribers: every one is marked as subscribed, with one account (0 not subscribed or with more than one account)'), v.lines.join('\n'));
    // A newsletter row going missing changes nothing; a row that says unsubscribed (status 3) is followed, for the
    // newsletter-only customer and for the guest alike (review, 12 Dec).
    // That holds for the guest too: after a full transform its record changes (no longer marked as subscribed), but the
    // customers step leaves a guest's consent to the subscribers step (review, 12 Dec).
    writeFileSync(join(dir, 'gone.sql'), writeDump({ ...T, newsletter_subscriber: T.newsletter_subscriber.filter((n) => n.subscriber_id < 901) }));
    writeOutputs(transformFile(join(dir, 'gone.sql'), opts), clean);
    const gone = await run();
    assert.equal(gone['customers: updated'], 1, JSON.stringify(gone));
    assert.equal(reader.emailMarketingConsent.marketingState, 'SUBSCRIBED');
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'SUBSCRIBED');
    assert.equal(stateStore(join(dir, 'state')).get(`customer:${guestEmail}`).sub, true);
    writeFileSync(join(dir, 'other.sql'), writeDump({ ...T, newsletter_subscriber: T.newsletter_subscriber.map((n) => (n.subscriber_id === 902 ? { ...n, subscriber_status: 4 } : n)) }));
    writeOutputs(transformFile(join(dir, 'other.sql'), opts), clean);
    await run();
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'SUBSCRIBED');
    writeFileSync(join(dir, 'unsub.sql'), writeDump({ ...T, newsletter_subscriber: T.newsletter_subscriber.map((n) => (n.subscriber_id >= 901 ? { ...n, subscriber_status: 3 } : n)) }));
    writeOutputs(transformFile(join(dir, 'unsub.sql'), opts), clean);
    const unDry = await run({ steps: ['subscribers'], dryRun: true });
    assert.equal(unDry['subscribers: would unsubscribe (unsubscribed on the old store)'], 2, JSON.stringify(unDry));
    const un = await run();
    // The customers step leaves the guest's consent alone; the subscribers step unsubscribes both.
    assert.equal(un['subscribers: unsubscribed (unsubscribed on the old store)'], 2, JSON.stringify(un));
    assert.equal(reader.emailMarketingConsent.marketingState, 'UNSUBSCRIBED');
    assert.equal(byEmail(guestEmail).emailMarketingConsent.marketingState, 'UNSUBSCRIBED');
    assert.equal((await run())['subscribers: unsubscribed (unsubscribed on the old store)'], undefined);
    assert.deepEqual(fake.S.emails, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('subscribers: a customer already in Shopify before the move is left as it is; no subscribers file unsubscribes no one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'subs2-'));
  try {
    const clean = join(dir, 'clean');
    mkdirSync(clean, { recursive: true });
    for (const f of ['customers', 'companies', 'credit', 'orders-24m']) writeFileSync(join(clean, `${f}.jsonl`), '');
    writeFileSync(join(clean, 'subscribers.jsonl'), JSON.stringify({ key: 'own@example.com', email: 'own@example.com', guest: false }) + '\n');
    const fake = fakeShopify();
    const api = client({ store: 'midas-print-test', token: 't', fetchImpl: fake.fetchImpl, wait: noWait });
    await api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input: { email: 'own@example.com', tags: ['vip'] } });
    const run = (o = {}) => load({ api, clean, state: stateStore(join(dir, 'state')), wait: noWait, log: quiet, ...o });
    assert.equal((await run())['subscribers: left as it was (customer was already in Shopify)'], 1);
    assert.equal([...fake.S.customers.values()][0].emailMarketingConsent, undefined);
    // An empty subscribers file (or none) unsubscribes no one.
    writeFileSync(join(clean, 'subscribers.jsonl'), '');
    const st = stateStore(join(dir, 'state'));
    st.set('customer:kept@example.com', { gid: 'gid://shopify/Customer/x', sub: true, newsletterOnly: true });
    const r = await run();
    assert.equal(Object.keys(r).some((x) => /unsubscribed/.test(x)), false, JSON.stringify(r));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ship dates: added to orders loaded before, other details kept, then skipped; new orders carry it; no email', async () => {
  const t = setup();
  try {
    const clean = join(t.dir, 'clean');
    const op = join(clean, 'orders-24m.jsonl');
    const full = readFileSync(op, 'utf8');
    const shipFile = readFileSync(join(clean, 'shipdates.jsonl'), 'utf8');
    const want = shipFile.trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(want.length >= 2);
    // As on 12 Dec: the store was loaded from files with no ship dates.
    writeFileSync(op, full.trim().split('\n').map((l) => JSON.stringify({ ...JSON.parse(l), shippedAt: null })).join('\n') + '\n');
    rmSync(join(clean, 'shipdates.jsonl'));
    await t.run();
    const byName = (n) => [...t.fake.S.orders.values()].find((o) => o.name === n);
    assert.deepEqual(byName(want[0].name).customAttributes, []);
    // An attribute whose value Shopify gives as null goes back as empty text (AttributeInput.value is String!).
    byName(want[0].name).customAttributes = [{ key: 'Gift message', value: 'made-up' }, { key: 'Empty', value: null }];
    // Then only shipdates.jsonl is written, and the step runs on its own.
    writeFileSync(join(clean, 'shipdates.jsonl'), shipFile);
    const run = (o) => load({ api: t.api, clean, state: stateStore(join(t.dir, 'state')), includeInProgress: true, wait: noWait, log: quiet, ...o });
    const dry = await run({ steps: ['shipdates'], dryRun: true });
    assert.equal(dry['ship dates: would add (or find already there)'], want.length, JSON.stringify(dry));
    assert.equal(t.fake.S.orderUpdates ?? 0, 0);
    const real = await run({ steps: ['shipdates'] });
    assert.equal(real['ship dates: added'], want.length, JSON.stringify(real));
    assert.deepEqual(byName(want[0].name).customAttributes, [{ key: 'Gift message', value: 'made-up' }, { key: 'Empty', value: '' }, { key: 'Shipped on the old store', value: want[0].shippedAt }]);
    assert.equal((await run({ steps: ['shipdates'] }))['ship dates: skipped (already added)'], want.length);
    // A rebuilt file with another date for one order updates that order again; the rest are skipped.
    writeFileSync(join(clean, 'shipdates.jsonl'), [{ ...want[0], shippedAt: 'Jan 2, 2020' }, ...want.slice(1)].map((x) => JSON.stringify(x)).join('\n') + '\n');
    const again = await run({ steps: ['shipdates'] });
    assert.equal(again['ship dates: added'], 1, JSON.stringify(again));
    assert.equal(byName(want[0].name).customAttributes.at(-1).value, 'Jan 2, 2020');
    writeFileSync(join(clean, 'shipdates.jsonl'), shipFile);
    assert.equal((await run({ steps: ['shipdates'] }))['ship dates: added'], 1);
    const v = await t.check();
    assert.equal(v.ok, true, v.lines.join('\n'));
    assert.ok(v.lines.includes(`PASS orders: old ship date in Additional details (${want.length} of ${want.length})`), v.lines.join('\n'));
    // A note changed in Shopify since is a FAIL in the check.
    byName(want[1].name).customAttributes = [];
    assert.equal((await t.check()).ok, false);
    assert.deepEqual(t.fake.S.emails, []);
  } finally { t.done(); }
});

test('ship dates: an order made after the change carries its ship date; the step finds it already there', async () => {
  const t = setup();
  try {
    await t.run();
    const want = readFileSync(join(t.dir, 'clean', 'shipdates.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const o = [...t.fake.S.orders.values()].find((x) => x.name === want[0].name);
    assert.deepEqual(o.customAttributes, [{ key: 'Shipped on the old store', value: want[0].shippedAt }]);
    assert.equal(t.fake.S.orderUpdates ?? 0, 0);
    const v = await t.check();
    assert.equal(v.ok, true, v.lines.join('\n'));
  } finally { t.done(); }
});
