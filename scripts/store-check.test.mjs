// node --test scripts/store-check.test.mjs (no network: fetch is mocked)
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { getToken, missingScopes } from './store-check.mjs';

test('missingScopes: write implies read', () => {
  assert.deepEqual(missingScopes(['write_orders'], ['read_orders']), []);
  assert.deepEqual(missingScopes(['write_products'], ['write_products', 'write_markets']), ['write_markets']);
});

test('getToken posts the client credentials grant and returns token + scopes', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return { ok: true, json: async () => ({ access_token: 'tok', scope: 'write_products,read_orders', expires_in: 86399 }) };
  };
  const r = await getToken({ store: 'midas-print-test', clientId: 'id', clientSecret: 'sec', fetchImpl });
  assert.equal(seen.url, 'https://midas-print-test.myshopify.com/admin/oauth/access_token');
  assert.equal(seen.init.body.get('grant_type'), 'client_credentials');
  assert.deepEqual(r, { token: 'tok', scopes: ['write_products', 'read_orders'] });
});

test('getToken error shows status and code only, never the request', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ error: 'shop_not_permitted', echo: 'sec' }) });
  await assert.rejects(getToken({ store: 's', clientId: 'id', clientSecret: 'sec', fetchImpl }), (e) => {
    assert.equal(e.message, 'token request refused: HTTP 400 (shop_not_permitted)');
    return true;
  });
});

function run(args, env) {
  try {
    execFileSync('node', ['scripts/store-check.mjs', ...args], { env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' });
    return { code: 0, err: '' };
  } catch (e) {
    return { code: e.status, err: String(e.stderr) };
  }
}

test('refuses unknown checks, other stores and missing secrets before any request', () => {
  assert.match(run(['nope'], {}).err, /unknown check/);
  assert.match(run(['connect'], { SHOPIFY_STORE: 'a-real-store' }).err, /not the test store/);
  assert.match(run(['connect'], { SHOPIFY_STORE: 'midas-print-test' }).err, /secrets are not set/);
});

test('areaPrice: rounds sides up to the inch, applies the minimum, option and break', async () => {
  const { areaPrice, loadRule } = await import('./area-price.mjs');
  const rule = loadRule();
  const cents = rule.rows.map((r) => [areaPrice(r, rule).unitCents, areaPrice(r, rule).lineCents]);
  assert.deepEqual(cents, [
    [822, 822], [2466, 2466], [4384, 4384], [740, 7400],
    [500, 500], [561, 561], [4384, 4384], [425, 10625],
  ]);
  assert.throws(() => areaPrice({ sku: '601-1022', widthIn: 18, heightIn: 24, qty: 1 }, rule), /needs an option/);
  assert.throws(() => areaPrice({ sku: '999', widthIn: 1, heightIn: 1, qty: 1 }, rule), /no rule/);
  assert.throws(() => areaPrice({ sku: '101-1001', widthIn: 0, heightIn: 1, qty: 1 }, rule), /bad size/);
});

test('draftInput and compareDraft: exact match passes, a one-cent drift fails', async () => {
  const { draftInput, compareDraft } = await import('./store-check.mjs');
  const { loadRule } = await import('./area-price.mjs');
  const rule = loadRule();
  const input = draftInput(rule);
  assert.equal(input.lineItems.length, 8);
  assert.equal(input.lineItems[3].originalUnitPriceWithCurrency.amount, '7.40');
  assert.ok(!('customer' in input) && !('email' in input));
  const fake = (bump = 0) => ({
    lineItems: { nodes: input.lineItems.map((l, i) => {
      const unit = Number(l.originalUnitPriceWithCurrency.amount) + (i === 0 ? bump : 0);
      return { sku: l.sku, quantity: l.quantity, originalUnitPriceSet: { shopMoney: { amount: unit.toFixed(2) } }, originalTotalSet: { shopMoney: { amount: (unit * l.quantity).toFixed(2) } } };
    }) },
    subtotalPriceSet: { shopMoney: { amount: '311.42', currencyCode: 'USD' } },
  });
  const log = console.log; console.log = () => {};
  try {
    assert.deepEqual(compareDraft(fake(), rule), []);
    assert.deepEqual(compareDraft(fake(0.01), rule), ['row 1 differs']);
  } finally { console.log = log; }
});

test('company-tax: inputs carry sample data only and the exempt flag per location', async () => {
  const { SAMPLE, companyInput, locationInput, draftForLocation } = await import('./company-tax.mjs');
  const c = companyInput();
  assert.match(c.companyContact.email, /@example\.com$/);
  assert.equal(c.companyLocation.taxSettings, undefined);
  assert.equal(SAMPLE.locations[0].exempt, true);
  assert.equal(locationInput(SAMPLE.locations[1]).name, SAMPLE.locations[1].name);
  const d = draftForLocation({ companyId: 'c', locationId: 'l', contactId: 'k' });
  assert.deepEqual(d.purchasingEntity.purchasingCompany, { companyId: 'c', companyLocationId: 'l', companyContactId: 'k' });
  assert.equal(d.lineItems[0].taxable, true);
  assert.equal(d.shippingAddress.provinceCode, 'CA');
  assert.equal('zoneCode' in d.shippingAddress, false);
});

test('company-tax: judgeTax passes, fails and flags not-proven', async () => {
  const { judgeTax } = await import('./company-tax.mjs');
  const ok = judgeTax([{ name: 'a', exempt: true, taxExemptRead: true, taxCents: 0 }, { name: 'b', exempt: false, taxExemptRead: false, taxCents: 950 }]);
  assert.deepEqual([ok.failures, ok.notProven], [[], false]);
  const bad = judgeTax([{ name: 'a', exempt: true, taxExemptRead: true, taxCents: 950 }, { name: 'b', exempt: false, taxExemptRead: false, taxCents: 950 }]);
  assert.equal(bad.failures.length, 1);
  const off = judgeTax([{ name: 'a', exempt: true, taxExemptRead: true, taxCents: 0 }, { name: 'b', exempt: false, taxExemptRead: false, taxCents: 0 }]);
  assert.deepEqual([off.failures, off.notProven], [[], true]);
});

test('reorder-dup: source draft is sample data and compare flags a lost artwork property', async () => {
  const { sourceDraft, compareDuplicate, ARTWORK } = await import('./reorder-dup.mjs');
  const s = sourceDraft();
  assert.equal(s.customerId, undefined);
  assert.deepEqual(s.lineItems[0].customAttributes[0], ARTWORK);
  const src = { attrs: [ARTWORK], discount: true, shipping: true, validUntil: '2026-12-31' };
  assert.deepEqual(compareDuplicate(src, { ...src }).failures, []);
  const lost = compareDuplicate(src, { attrs: [], discount: false, shipping: false, validUntil: null });
  assert.deepEqual(lost.failures, ['duplicate lost the artwork property']);
  assert.match(lost.lines[2], /order discount: source true, duplicate false/);
});
