// node --test scripts/migrate/load.test.mjs (made-up data and a fake Shopify only; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './shopify.mjs';
import { fakeShopify } from './fake-shopify.mjs';
import { rehearse } from './rehearsal.mjs';
import { orderInput, refundInput } from './load.mjs';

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
    assert.equal(first['orders: created'], 52);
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

test('refundInput: card first, then credit; more than paid is refused', () => {
  const order = { id: 'o', lineItems: { nodes: [{ id: 'L1' }] }, transactions: [{ id: 'T1', gateway: 'card', amountSet: { shopMoney: { amount: '10.00' } } }, { id: 'T2', gateway: 'credit', amountSet: { shopMoney: { amount: '5.00' } } }] };
  const o = { lines: [{ oldItemId: '9', quantity: 3 }] };
  const r = refundInput(o, { at: '2026-02-01T00:00:00Z', cents: 1200, lines: [{ oldItemId: '9', quantity: 5 }] }, order);
  assert.deepEqual(r.transactions.map((t) => [t.parentId, t.amount]), [['T1', '10.00'], ['T2', '2.00']]);
  assert.deepEqual(r.refundLineItems, [{ lineItemId: 'L1', quantity: 3, restockType: 'NO_RESTOCK' }]);
  assert.equal(r.notify, false);
  assert.equal(refundInput(o, { at: 'x', cents: 1600, lines: [] }, order), null);
});
