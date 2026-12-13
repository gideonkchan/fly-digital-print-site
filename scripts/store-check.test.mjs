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

const SAMPLE_RULE = new URL('./pricing-sample.json', import.meta.url);

test('areaPrice: rounds sides up to the inch, applies the minimum, option and break', async () => {
  const { areaPrice, loadRule } = await import('./area-price.mjs');
  const rule = loadRule(SAMPLE_RULE);
  const cents = rule.rows.map((r) => [areaPrice(r, rule).unitCents, areaPrice(r, rule).lineCents]);
  assert.deepEqual(cents, [
    [822, 822], [2466, 2466], [4384, 4384], [740, 7400],
    [500, 500], [561, 561], [4384, 4384], [425, 10625],
  ]);
  assert.throws(() => areaPrice({ sku: '601-1022', widthIn: 18, heightIn: 24, qty: 1 }, rule), /needs an option/);
  assert.throws(() => areaPrice({ sku: '999', widthIn: 1, heightIn: 1, qty: 1 }, rule), /no rule/);
  assert.throws(() => areaPrice({ sku: '101-1001', widthIn: 0, heightIn: 1, qty: 1 }, rule), /bad size/);
});

test('client rule: reproduces all 8 quoted rows to the cent; row 4 corrected by the client', async () => {
  const { areaPrice, loadRule } = await import('./area-price.mjs');
  const rule = loadRule();
  assert.equal(rule.rows.length, 8);
  const differs = rule.rows.map((r, i) => [i + 1, areaPrice(r, rule).lineCents, r.quotedCents]).filter(([, got, want]) => got !== want);
  assert.deepEqual(differs, []);
  assert.ok(!rule.rows[3].pending && rule.rows[3].corrected);
  assert.deepEqual(rule.rows.map((r, i) => r.pending ? i + 1 : 0).filter(Boolean), []);
  assert.ok(rule.rows[7].corrected);
  // Units the draft order carries (qty 25 row: 11.16 each)
  assert.deepEqual(rule.rows.map((r) => areaPrice(r, rule).unitCents), [750, 2250, 3927, 750, 2370, 3570, 12639, 1116]);
  // The minimum is per line, not per piece: one small 4mm piece bills 6 sq ft, 25 do not
  assert.equal(areaPrice({ sku: '601-1022', widthIn: 12, heightIn: 12, qty: 1, option: '4mm' }, rule).lineCents, 2370);
  assert.equal(areaPrice({ sku: '601-1022', widthIn: 12, heightIn: 12, qty: 25, option: '4mm' }, rule).lineCents, 9875);
});

test('draftInput and compareDraft: exact match passes, a one-cent drift fails', async () => {
  const { draftInput, compareDraft } = await import('./store-check.mjs');
  const { loadRule } = await import('./area-price.mjs');
  const rule = loadRule(SAMPLE_RULE);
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

test('company-tax: cleanup still deletes the sample customer when the company delete throws', async () => {
  const { cleanupSample } = await import('./company-tax.mjs');
  const calls = [];
  const lines = [];
  const left = await cleanupSample({
    deleteCompany: async () => { calls.push('company'); throw new Error('HTTP 500'); },
    deleteCustomer: async () => { calls.push('customer'); return []; },
    log: (l) => lines.push(l),
  });
  assert.deepEqual(calls, ['company', 'customer']);
  assert.deepEqual(left, ['Sample company']);
  assert.match(lines[0], /Sample company not deleted: HTTP 500/);
  assert.equal(lines[1], 'Sample customer deleted.');
  const errs = await cleanupSample({ deleteCompany: async () => ['in use'], deleteCustomer: null, log: () => {} });
  assert.deepEqual(errs, ['Sample company']);
});

test('quote-flow: his example as a draft input, judged to the cent, discount % half-up', async () => {
  const { quoteInput, judgeQuote, expectedCents, validUntil } = await import('./quote-flow.mjs');
  const input = quoteInput({ today: new Date('2026-11-24T10:00:00Z') });
  assert.equal(input.taxExempt, true);
  assert.equal(input.lineItems[0].originalUnitPriceWithCurrency.amount, '642.00');
  assert.equal(input.shippingLine.priceWithCurrency.amount, '0.00');
  assert.equal(input.metafields[0].value, '2026-12-24');
  assert.equal(input.appliedDiscount, undefined);
  assert.equal(quoteInput({ discountPct: 10 }).appliedDiscount.value, 10);
  assert.equal(validUntil(new Date('2026-12-15T23:59:00Z')), '2027-01-14');
  assert.equal(expectedCents(10), 57780);
  assert.equal(expectedCents(7.5), 59385);
  const ok = { total: '642.00', subtotal: '642.00', tax: '0.00', shipping: '0.00', invoiceUrl: 'https://x.test/i', status: 'OPEN', validUntil: '2026-12-24' };
  assert.deepEqual(judgeQuote(ok).failures, []);
  assert.deepEqual(judgeQuote({ ...ok, total: '642.01' }).failures, ['his example: total differs']);
  assert.deepEqual(judgeQuote({ ...ok, invoiceUrl: null }).failures, ['no invoice link']);
  assert.deepEqual(judgeQuote({ ...ok, tax: '53.30', total: '695.30' }).failures, ['his example: total differs', 'his example: tax differs']);
  assert.deepEqual(judgeQuote({ total: '577.80', subtotal: '577.80', tax: '0.00', shipping: '0.00' }, { discountPct: 10, saved: false }).failures, []);
});

test('app-price: expected table is the rule to the cent, plus the half-cent SAMPLE row', async () => {
  const { loadRule } = await import('./area-price.mjs');
  const { rows, expected, expectedTable } = await import('./app-price.mjs');
  const rule = loadRule();
  const all = rows(rule);
  assert.equal(all.length, 11);
  const s = all.find((r) => r.id === 'S');
  const e = expected(s, rule);
  assert.equal(e.unrounded, 8.125);
  assert.deepEqual(e.byRounding, { 'half up': 813, truncate: 812, 'half even': 812 });
  assert.equal(e.unitCents, 813);
  const r8 = expected(all[7], rule);
  assert.equal(r8.lineCents, 27900);
  assert.equal(r8.byRounding.truncate, 1115);
  // Formula and rule agree on every row (the banner formula's 6 sq ft minimum never binds here).
  for (const row of all) assert.equal(expected(row, rule).byRounding['half up'], expected(row, rule).unitCents, `row ${row.id}`);
  assert.match(expectedTable(rule), /\| S \| Lab check banner 13oz \| 24 x 39 \| 1 \| - \| 8\.125000 \| 8\.13 \| 8\.13 \| SAMPLE/);
});

test('app-price: judgeRow and judgeAll give PASS, FAIL and NOT PROVEN', async () => {
  const { loadRule } = await import('./area-price.mjs');
  const { rows, expected, judgeRow, judgeAll, parsePrice } = await import('./app-price.mjs');
  const rule = loadRule();
  const all = rows(rule);
  const good = (row) => {
    const e = expected(row, rule);
    return { pageCents: e.unitCents, cartUnitCents: e.unitCents, cartLineCents: e.lineCents, cartQty: row.qty };
  };
  const pass = all.map((row) => judgeRow(row, rule, good(row)));
  assert.ok(pass.every((r) => r.verdict === 'PASS'));
  assert.equal(judgeAll(pass).overall, 'PASS');

  // Truncating app: row S shows 8.12, so rounding fails (and so does the cart line).
  const trunc = all.map((row) => {
    const e = expected(row, rule);
    const u = e.byRounding.truncate;
    return judgeRow(row, rule, { pageCents: u, cartUnitCents: u, cartLineCents: u * row.qty, cartQty: row.qty });
  });
  const t = judgeAll(trunc);
  assert.equal(t.needs['rounding half up (rows 5, 6, 8, S2, S3 and sample S)'], 'FAIL');
  assert.equal(t.overall, 'FAIL');

  // Quantity not read: 25 pieces each pay the 6 sq ft minimum.
  const r8 = all[7];
  const noQty = judgeRow(r8, rule, { pageCents: 2370, cartUnitCents: 2370, cartLineCents: 59250, cartQty: 25 });
  assert.equal(noQty.verdict, 'FAIL');

  // Nothing read (store not reachable): NOT PROVEN, which still blocks a pass.
  const none = all.map((row) => judgeRow(row, rule, { pageCents: null, cartUnitCents: null, cartLineCents: null, cartQty: null }));
  assert.ok(none.every((r) => r.verdict === 'NOT PROVEN'));
  assert.equal(judgeAll(none).overall, 'NOT PROVEN');

  // Empty cart after "Add to cart" (0 items, line 0): NOT PROVEN, not a price FAIL.
  const e2 = expected(all[0], rule);
  assert.equal(judgeRow(all[0], rule, { pageCents: e2.unitCents, cartUnitCents: null, cartLineCents: 0, cartQty: 0 }).verdict, 'NOT PROVEN');

  // Cart differs from the page by a cent.
  const e1 = expected(all[2], rule);
  assert.equal(judgeRow(all[2], rule, { pageCents: e1.unitCents, cartUnitCents: e1.unitCents + 1, cartLineCents: e1.lineCents + 1, cartQty: 1 }).verdict, 'FAIL');

  assert.equal(parsePrice('$1,234.56 USD'), 123456);
  assert.equal(parsePrice('Price: 8.13'), 813);
  assert.equal(parsePrice('no price'), null);
});

test('app-price: banner-only run (Inchworth free plan) judges what the banner can prove', async () => {
  const { loadRule } = await import('./area-price.mjs');
  const { rows, expected, judgeRow, judgeAll, skusFor, expectedTable, NOT_IN_RUN } = await import('./app-price.mjs');
  const rule = loadRule();
  const banner = rows(rule, skusFor('banner'));
  assert.deepEqual(banner.map((r) => r.id), ['1', '2', '3', '4', 'S', 'S2', 'S3']);
  assert.equal(rows(rule, skusFor('both')).length, 11);
  assert.doesNotMatch(expectedTable(rule, skusFor('banner')), /coroplast/);

  // The banner SAMPLES: S2 tells nearest from truncation, S3 tells unit x qty from a rounded line.
  const s2 = expected(banner.find((r) => r.id === 'S2'), rule);
  assert.deepEqual([s2.byRounding['half up'], s2.byRounding.truncate], [803, 802]);
  const s3 = expected(banner.find((r) => r.id === 'S3'), rule);
  assert.deepEqual([s3.unitCents, s3.lineCents], [813, 2439]);
  // None of the banner rows is under 6 sq ft, so a 6 sq ft minimum in the app never binds.
  for (const r of banner) assert.ok((r.widthIn * r.heightIn) / 144 >= 6, `row ${r.id}`);

  const good = (row) => {
    const e = expected(row, rule);
    return judgeRow(row, rule, { pageCents: e.unitCents, cartUnitCents: e.unitCents, cartLineCents: e.lineCents, cartQty: row.qty });
  };
  const pass = judgeAll(banner.map(good));
  assert.equal(pass.overall, 'PASS');
  assert.equal(pass.partial, true);
  assert.deepEqual(pass.products, ['Lab check banner 13oz']);
  assert.equal(pass.needs["per-line minimum reads Quantity (row 8, coroplast; row 4 can't tell)"], NOT_IN_RUN);
  assert.equal(pass.needs['rounding half up (rows S2, S3 and sample S)'], 'PASS');

  // Line rounded as a whole (24.38) instead of unit x qty (24.39): the quantity need fails.
  const s3row = banner.find((r) => r.id === 'S3');
  const wrongLine = banner.map((row) => (row === s3row ? judgeRow(row, rule, { pageCents: 813, cartUnitCents: 813, cartLineCents: 2438, cartQty: 3 }) : good(row)));
  assert.equal(judgeAll(wrongLine).needs['cart quantity = Quantity field, line = unit x qty (row 4, sample S3)'], 'FAIL');

  // A truncating app fails on S2 (8.02) even without the coroplast rows.
  const s2row = banner.find((r) => r.id === 'S2');
  const trunc = banner.map((row) => (row === s2row ? judgeRow(row, rule, { pageCents: 802, cartUnitCents: 802, cartLineCents: 802, cartQty: 1 }) : good(row)));
  assert.equal(judgeAll(trunc).overall, 'FAIL');

  // Nothing read: NOT PROVEN, never a pass by omission.
  const none = judgeAll(banner.map((row) => judgeRow(row, rule, { pageCents: null, cartUnitCents: null, cartLineCents: null, cartQty: null })));
  assert.equal(none.overall, 'NOT PROVEN');
});

test('app-price: app profiles (T866) and the variant-price check', async () => {
  const { loadRule } = await import('./area-price.mjs');
  const { rows, expected, judgeRow, appFor, priceSelector, BASIC_CAVEAT } = await import('./app-price.mjs');
  assert.equal(appFor(undefined).name, 'FormulaPrice');
  assert.equal(appFor('Measura').key, 'measura');
  assert.throws(() => appFor('inchworth'), /unknown app/);
  assert.match(priceSelector(appFor('measura')), /\[class\*="measura" i\]/);
  assert.match(BASIC_CAVEAT, /development or Plus/);
  // An app that only shows a price: the cart charges the variant price (row 1, $1.00 variant).
  const rule = loadRule();
  const row = rows(rule)[0];
  const e = expected(row, rule);
  const shown = judgeRow(row, rule, { pageCents: e.unitCents, cartUnitCents: 100, cartLineCents: 100 * row.qty, cartQty: row.qty, cartVariantLineCents: 100 * row.qty });
  assert.equal(shown.verdict, 'FAIL');
  assert.match(shown.notes.join(' '), /variant price/);
  // A priced line that happens to be a different number from the variant: no variant note.
  const ok = judgeRow(row, rule, { pageCents: e.unitCents, cartUnitCents: e.unitCents, cartLineCents: e.lineCents, cartQty: row.qty, cartVariantLineCents: 100 * row.qty });
  assert.equal(ok.verdict, 'PASS');
});

test('app-price: SizeCalc profile (T866 fallback, PM 7177643848)', async () => {
  const { appFor, priceSelector, skusFor } = await import('./app-price.mjs');
  const sc = appFor('SizeCalc');
  assert.equal(sc.key, 'sizecalc');
  assert.match(priceSelector(sc), /\[class\*="sizecalc" i\]/);
  // Free plan = 1 product: banner only even when the workflow input says both.
  assert.deepEqual(skusFor('both', sc), ['101-1001']);
  assert.equal(skusFor('both', appFor('formulaprice')), null);
  assert.deepEqual(skusFor('banner', appFor('formulaprice')), ['101-1001']);
  // The admin reads the run must report: Basic plan line, and the minimum charge per line or piece.
  assert.ok(sc.adminReads.some((r) => /Basic/.test(r)));
  assert.ok(sc.adminReads.some((r) => /minimum-charge/.test(r)));
});

test('variant price comes from the Admin API, not the cart (Site Review low on #32)', async () => {
  const { adminVariantCents, variantLineCents } = await import('./app-price.mjs');
  const cents = adminVariantCents([{ variants: { nodes: [{ legacyResourceId: '111', price: '1.25' }, { legacyResourceId: '222', price: '3.95' }] } }, { title: 'no variants' }]);
  assert.deepEqual(cents, { 111: 125, 222: 395 });
  // A null or empty Admin price stays unknown, never $0.00 (Site Review nit on #33).
  assert.deepEqual(adminVariantCents([{ variants: { nodes: [{ legacyResourceId: '333', price: null }, { legacyResourceId: '444', price: '' }] } }]), {});
  // A cart transform may set original_price to the app's price; it is ignored.
  assert.equal(variantLineCents([{ variant_id: 111, quantity: 3, original_price: 803 }], cents), 375);
  assert.equal(variantLineCents([{ variant_id: 111, quantity: 1 }, { variant_id: 222, quantity: 2 }], cents), 125 + 790);
  // Unknown variant or no Admin prices: null, so no "variant price" note is built.
  assert.equal(variantLineCents([{ variant_id: 999, quantity: 1 }], cents), null);
  assert.equal(variantLineCents([{ variant_id: 111, quantity: 1 }], null), null);
});

test('app-price: a missing test product is made as a hidden draft at a price no row can equal', async () => {
  const { testProductInput, PRODUCTS, rows } = await import('./app-price.mjs');
  const { loadRule } = await import('./area-price.mjs');
  const rule = loadRule();
  for (const sku of Object.keys(PRODUCTS)) {
    const input = testProductInput(sku);
    assert.equal(input.product.title, PRODUCTS[sku].title);
    assert.equal(input.product.status, 'DRAFT');
    assert.equal(input.variant.inventoryItem.sku, sku);
    assert.equal(input.variant.inventoryItem.tracked, false);
    assert.equal(input.variant.inventoryPolicy, 'CONTINUE');
    // A cart that charges the variant price (the app did nothing) must never match a row.
    const { formulaUnit } = await import('./app-price.mjs');
    for (const r of rows(rule, [sku])) {
      const variantCents = Math.round(Number(input.variant.price) * 100);
      const unitCents = Math.round(formulaUnit(r) * 100);
      assert.ok(variantCents < unitCents, `row ${r.id}: unit`);
      assert.notEqual(variantCents * r.qty, unitCents * r.qty, `row ${r.id}: line`);
    }
  }
  assert.throws(() => testProductInput('999'), /unknown test product/);
});

test('app-price: findOrMakeTestProduct reads first, makes only when missing, and stops on errors', async () => {
  const { findOrMakeTestProduct } = await import('./store-check.mjs');
  const fakeAdmin = (store, script) => async (query, variables) => {
    const name = /^\s*(mutation|query)?[^{]*\{\s*(\w+)/.exec(query)[2];
    store.calls.push({ name, variables });
    return script[name](variables);
  };
  const node = { id: 'gid://shopify/Product/1', title: 'Lab check banner 13oz', handle: 'lab-check-banner-13oz', status: 'DRAFT', onlineStore: false, variants: { nodes: [{ legacyResourceId: '11', price: '1.25' }] } };
  // Found: no write.
  const s1 = { calls: [] };
  const hit = await findOrMakeTestProduct(fakeAdmin(s1, { products: () => ({ products: { nodes: [node] } }) }), '101-1001', 'pub', () => {});
  assert.equal(hit.id, node.id);
  assert.deepEqual(s1.calls.map((c) => c.name), ['products']);
  // Missing: create, set the variant, read back by id.
  const s2 = { calls: [] };
  const logs = [];
  const made = await findOrMakeTestProduct(fakeAdmin(s2, {
    products: () => ({ products: { nodes: [{ ...node, title: 'Lab check banner 13oz copy' }] } }),
    productCreate: () => ({ productCreate: { product: { id: node.id, variants: { nodes: [{ id: 'gid://shopify/ProductVariant/11' }] } }, userErrors: [] } }),
    productVariantsBulkUpdate: () => ({ productVariantsBulkUpdate: { userErrors: [] } }),
    product: () => ({ product: node }),
  }), '101-1001', 'pub', (l) => logs.push(l));
  assert.equal(made.id, node.id);
  assert.equal(made.made, true);
  assert.equal(hit.made, undefined);
  assert.deepEqual(s2.calls.map((c) => c.name), ['products', 'productCreate', 'productVariantsBulkUpdate', 'product']);
  assert.equal(s2.calls[1].variables.product.status, 'DRAFT');
  assert.equal(s2.calls[2].variables.variants[0].id, 'gid://shopify/ProductVariant/11');
  assert.equal(s2.calls[2].variables.variants[0].price, '1.25');
  assert.match(logs.join('\n'), /hidden draft/);
  // A refused create stops the run with Shopify's message.
  const s3 = { calls: [] };
  await assert.rejects(findOrMakeTestProduct(fakeAdmin(s3, {
    products: () => ({ products: { nodes: [] } }),
    productCreate: () => ({ productCreate: { product: null, userErrors: [{ message: 'Title has already been taken' }] } }),
  }), '101-1001', 'pub', () => {}), /productCreate: Title has already been taken/);
  // A price update that throws (an Admin API error, not a userError) also names the product.
  const s5 = { calls: [] };
  await assert.rejects(findOrMakeTestProduct(fakeAdmin(s5, {
    products: () => ({ products: { nodes: [] } }),
    productCreate: () => ({ productCreate: { product: { id: node.id, variants: { nodes: [{ id: 'v' }] } }, userErrors: [] } }),
    productVariantsBulkUpdate: () => { throw new Error('Admin API: Access denied'); },
  }), '101-1001', 'pub', () => {}), /Lab check banner 13oz.*made but its price was not set.*Access denied/);
  // A refused price update names the product left behind, so nobody trusts its price.
  const s4 = { calls: [] };
  await assert.rejects(findOrMakeTestProduct(fakeAdmin(s4, {
    products: () => ({ products: { nodes: [] } }),
    productCreate: () => ({ productCreate: { product: { id: node.id, variants: { nodes: [{ id: 'v' }] } }, userErrors: [] } }),
    productVariantsBulkUpdate: () => ({ productVariantsBulkUpdate: { userErrors: [{ message: 'Price is invalid' }] } }),
  }), '101-1001', 'pub', () => {}), /Lab check banner 13oz.*made but its price was not set.*Price is invalid/);
});

test('app-price: with no quantity box, the cart line quantity is set through the cart', async () => {
  const { cartQtyChange } = await import('./app-price.mjs');
  assert.deepEqual(cartQtyChange(10), { line: 1, quantity: 10 });
  assert.deepEqual(cartQtyChange(3), { line: 1, quantity: 3 });
  for (const bad of [0, -1, 2.5, '3', null]) assert.throws(() => cartQtyChange(bad), /bad quantity/);
});

test('app-price: quantity set through the cart is never a PASS for quantity, nor a FAIL from the page at 1', async () => {
  const { judgeRow } = await import('./app-price.mjs');
  const { loadRule } = await import('./area-price.mjs');
  const rule = loadRule();
  // S3: 24 x 39 in, qty 3, banner: 8.13 each, 24.39 line. Correct cart, quantity set by the check.
  const s3 = { id: 'S3', sku: '101-1001', widthIn: 24, heightIn: 39, qty: 3, sample: true };
  const good = { pageCents: 813, cartUnitCents: 813, cartLineCents: 2439, cartQty: 3, cartVariantLineCents: 375 };
  assert.equal(judgeRow(s3, rule, { ...good, qtyVia: 'page' }).verdict, 'PASS');
  const viaCart = judgeRow(s3, rule, { ...good, qtyVia: 'cart' });
  assert.equal(viaCart.verdict, 'NOT PROVEN');
  assert.match(viaCart.notes.join(' '), /quantity set in the cart by the check/);
  // A wrong cart line is still a FAIL on the cart path.
  assert.equal(judgeRow(s3, rule, { ...good, cartLineCents: 2438, qtyVia: 'cart' }).verdict, 'FAIL');
  // Quantity 1 on the cart path is judged as usual.
  const s1 = { id: 'S', sku: '101-1001', widthIn: 24, heightIn: 39, qty: 1, sample: true };
  assert.equal(judgeRow(s1, rule, { pageCents: 813, cartUnitCents: 813, cartLineCents: 813, cartQty: 1, cartVariantLineCents: 125, qtyVia: 'cart' }).verdict, 'PASS');
  // A row whose minimum depends on its quantity: 12 x 12 in, qty 10 (1 sq ft each, 10 sq ft line).
  // At quantity 1 the page shows the 6 sq ft minimum (7.50), not 1.25 each: NOT PROVEN, never FAIL.
  const small = { id: 'X', sku: '101-1001', widthIn: 12, heightIn: 12, qty: 10, sample: true };
  const r = judgeRow(small, rule, { pageCents: 750, cartUnitCents: 125, cartLineCents: 1250, cartQty: 10, cartVariantLineCents: 1250, qtyVia: 'cart' });
  assert.equal(r.verdict, 'NOT PROVEN');
  assert.match(r.notes.join(' '), /minimum depends on its quantity/);
});

test('app-price: the log names where a page went, and a cart read that is not JSON says why', async () => {
  const { pathOf, readCart } = await import('./app-price.mjs');
  const base = 'https://midas-print-test.myshopify.com';
  assert.equal(pathOf(`${base}/cart?x=secret`, base), '/cart');
  assert.equal(pathOf(`${base}/password`, base), '/password');
  assert.equal(pathOf('https://checkout.example.com/c/abc?key=k', base), 'another site (checkout.example.com)');
  assert.equal(pathOf('not a url', base), 'unknown');
  const fake = (type, url, body, status = 200) => ({ get: async () => ({ headers: () => (type ? { 'content-type': type } : {}), status: () => status, ok: () => status >= 200 && status < 300, url: () => url, json: async () => body }) });
  assert.deepEqual(await readCart(fake('application/json; charset=utf-8', `${base}/cart.js`, { items: [] }), base), { items: [] });
  await assert.rejects(readCart(fake('text/html; charset=utf-8', `${base}/password`, null), base), /cart\.js answered 200 text\/html; charset=utf-8 at \/password, not the cart/);
  await assert.rejects(readCart(fake('', `${base}/cart.js`, null), base), /no type/);
  await assert.rejects(readCart(fake('application/json', `${base}/cart.js`, { status: 'bad' }, 422), base), /cart\.js answered 422 application\/json/);
  const { onPassword } = await import('./app-price.mjs');
  assert.equal(onPassword(`${base}/password`), true);
  assert.equal(onPassword(`${base}/products/x?return_to=/password`), false);
  assert.equal(onPassword(`${base}/products/password-banner`), false);
  assert.equal(onPassword('nope'), false);
});

test('app-price: cart calls from inside the page, and a 429 waits as the store asks', async () => {
  const { responseFrom, inPageRequest, retryAfterMs, readCart } = await import('./app-price.mjs');
  const base = 'https://midas-print-test.myshopify.com';
  const r = responseFrom({ status: 200, url: `${base}/cart.js`, type: 'application/json', text: '{"items":[]}' });
  assert.equal(r.ok(), true);
  assert.deepEqual(await r.json(), { items: [] });
  assert.equal(responseFrom({ status: 429, url: `${base}/cart.js`, type: 'text/html', text: '<!DOCTYPE html>' }).ok(), false);
  // inPageRequest hands the URL, method and body to the page and reads its answer back.
  const seen = [];
  const page = { evaluate: async (fn, args) => { seen.push(args); return { status: 200, url: args[0], type: 'application/json', text: '{"items":[{"quantity":3}]}' }; } };
  const shop = inPageRequest(page);
  assert.deepEqual(await readCart(shop, base), { items: [{ quantity: 3 }] });
  await shop.post(`${base}/cart/change.js`, { data: { line: 1, quantity: 3 } });
  assert.deepEqual(seen, [[`${base}/cart.js`, 'GET', null], [`${base}/cart/change.js`, 'POST', { line: 1, quantity: 3 }]]);
  // Retry-After: seconds, capped at 60; missing or bad means 10.
  assert.equal(retryAfterMs('5'), 5000);
  assert.equal(retryAfterMs('600'), 60000);
  assert.equal(retryAfterMs(undefined), 10000);
  assert.equal(retryAfterMs('soon'), 10000);
  assert.equal(retryAfterMs('-1'), 10000);
  // The whole run's 429 waiting fits the job: 3 minutes at most.
  const { THROTTLE_BUDGET_MS } = await import('./app-price.mjs');
  assert.equal(THROTTLE_BUDGET_MS, 180000);
  // A failed in-page call says where the page was.
  const broken = inPageRequest({ url: () => 'https://checkout.example.com/x', evaluate: async () => { throw new Error('Execution context was destroyed'); } });
  await assert.rejects(broken.get(`${base}/cart.js`), /cart call GET \/cart\.js failed from the page at another site \(checkout\.example\.com\): Execution context was destroyed/);
});
