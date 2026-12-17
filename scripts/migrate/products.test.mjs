// node --test scripts/migrate/products.test.mjs (made-up data and a small fake Shopify; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { client } from './shopify.mjs';
import { stateStore } from './load.mjs';
import { catalog, productInput, loadProducts, createdList, isSizePriced, readJsonFile, checkSizes } from './products.mjs';

const mkItem = (title, text) => ({ title, ...(text ? { text } : {}) });
const a = mkItem('Matte Banner', 'Item 101-1001');
const b = mkItem('Custom Sign - Custom Size', 'Item 601-1022');
const a2 = mkItem('Matte Banner', 'Item 101-1001'); // the same product under a second category
const c = mkItem('Window Shades');
const site = { pages: [
  { path: 'banners', role: 'detail', title: 'Banners', sections: [{ kind: 'menu', groups: [{ title: 'Vinyl', items: [a, b] }] }] },
  { path: 'other', role: 'detail', title: 'Other', sections: [{ kind: 'menu', groups: [{ title: 'More', items: [a2, c] }] }] },
  { path: 'home', role: 'home', title: 'Home', sections: [] },
] };
const handles = new Map([[a, 'matte-banner'], [a2, 'matte-banner'], [b, 'custom-sign-custom-size'], [c, 'window-shades']]);
const rule = { products: { '601-1022': {} } };

function fake({ failHandle = null, failPublish = 0 } = {}) {
  const S = { products: new Map(), published: [], calls: [], failPublish };
  const fetchImpl = async (_url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    S.calls.push(query);
    let data;
    if (query.includes('publications(')) data = { publications: { nodes: [{ id: 'gid://pub/1', name: 'Online Store' }, { id: 'gid://pub/2', name: 'Shop' }] } };
    else if (query.includes('productByIdentifier')) data = { productByIdentifier: S.products.get(v.h) ?? null };
    else if (query.includes('productSet(') && query.includes('identifier: {id: $id}')) {
      const p = [...S.products.values()].find((x) => x.id === v.id);
      S.updates = [...(S.updates ?? []), [v.id, v.input]];
      if (p) Object.assign(p.input, v.input);
      data = { productSet: { product: p ? { id: p.id, handle: p.handle, status: p.status } : null, userErrors: p ? [] : [{ field: ['id'], code: 'NOT_FOUND', message: 'secret' }] } };
    } else if (query.includes('productSet(')) {
      if (v.input.handle === failHandle) data = { productSet: { product: null, userErrors: [{ field: ['title'], code: 'INVALID', message: 'secret value' }] } };
      else { const p = { id: `gid://product/${S.products.size + 1}`, handle: v.input.handle, status: v.input.status, input: v.input }; S.products.set(v.input.handle, p); data = { productSet: { product: p, userErrors: [] } }; }
    } else if (query.includes('productVariantsBulkUpdate(')) {
      const p = [...S.products.values()].find((x) => x.id === v.id);
      S.priceCalls = [...(S.priceCalls ?? []), v.v];
      for (const nv of v.v) { const old = p.input.variants.find((x, i) => `${p.id}/v${i}` === nv.id); Object.assign(old, { price: nv.price, compareAtPrice: nv.compareAtPrice }); }
      data = { productVariantsBulkUpdate: { productVariants: [], userErrors: [] } };
    } else if (query.includes('tagsRemove(')) {
      const p = [...S.products.values()].find((x) => x.id === v.id);
      p.input.tags = p.input.tags.filter((x) => !v.tags.includes(x));
      data = { tagsRemove: { userErrors: [] } };
    } else if (query.includes('productUpdate(')) {
      const p = [...S.products.values()].find((x) => x.id === v.id);
      p.status = 'ACTIVE'; S.activated = [...(S.activated ?? []), p.handle];
      data = { productUpdate: { product: { id: p.id, status: 'ACTIVE' }, userErrors: [] } };
    } else if (query.includes('product(id:')) {
      const p = [...S.products.values()].find((x) => x.id === v.id);
      data = { product: p ? { status: p.status, variants: { nodes: p.input.variants.map((x, i) => ({ id: `${p.id}/v${i}`, price: x.price })) } } : null };
    } else if (query.includes('publishablePublish(')) { if (S.failPublish > 0) { S.failPublish--; data = { publishablePublish: { userErrors: [{ field: ['x'], message: 'secret' }] } }; } else { S.published.push([v.id, v.input]); data = { publishablePublish: { userErrors: [] } }; } }
    else throw new Error('unexpected query');
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  return { S, fetchImpl };
}
const setup = (f) => ({ api: client({ store: 'midas-print-test', token: 't', fetchImpl: f.fetchImpl }), state: stateStore(mkdtempSync(join(tmpdir(), 'prod-'))) });

test('catalog: one product per distinct item, all its categories, item number as SKU', () => {
  const list = catalog(site, handles);
  assert.equal(list.length, 3);
  const m = list.find((p) => p.handle === 'matte-banner');
  assert.deepEqual(m.categories, ['Banners', 'Other']);
  assert.equal(m.sku, '101-1001');
  assert.equal(list.find((p) => p.handle === 'window-shades').sku, null);
});

test('catalog refuses two different products on one handle', () => {
  const bad = new Map(handles); bad.set(c, 'matte-banner');
  assert.throws(() => catalog(site, bad), /two different products/);
});

test('productInput: a Draft with the price, the SKU and no email-sending fields', () => {
  const i = productInput(catalog(site, handles)[0], '12.50');
  assert.equal(i.status, 'DRAFT');
  assert.equal(i.variants[0].price, '12.50');
  assert.equal(i.variants[0].sku, '101-1001');
  assert.ok(!i.tags.includes('needs-price'));
  assert.ok(productInput(catalog(site, handles)[0], null).tags.includes('needs-price'));
});

test('size-priced products are left out by default; every other product is made as a Draft and published to the Online Store only', async () => {
  const f = fake(); const { api, state } = setup(f);
  const r = await loadProducts({ api, products: catalog(site, handles), prices: { '101-1001': '12.50' }, state, rule });
  assert.equal(r.made, 2);
  assert.equal(r['left out: priced by size (needs the pricing app)'], 1);
  assert.equal(r['no price yet (made at 0.00, tagged needs-price)'], 1);
  assert.ok([...f.S.products.values()].every((p) => p.status === 'DRAFT'));
  assert.deepEqual(f.S.published.map((x) => x[1]), [[{ publicationId: 'gid://pub/1' }], [{ publicationId: 'gid://pub/1' }]]);
  assert.equal(f.S.products.has('custom-sign-custom-size'), false);
});

test('a second run makes nothing and changes nothing; a lost saved list is rebuilt from the store', async () => {
  const f = fake(); const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, state, rule });
  const again = await loadProducts({ api, products, state, rule });
  assert.equal(again.made, undefined);
  assert.equal(again['already made (from the saved list)'], 2);
  const fresh = setup(f);
  const third = await loadProducts({ api: fresh.api, products, state: fresh.state, rule });
  assert.equal(third['already in the store'], 2);
  assert.equal(f.S.products.size, 2);
});

test('--include-size-priced makes them too; a dry run writes nothing', async () => {
  const f = fake(); const { api, state } = setup(f);
  const r = await loadProducts({ api, products: catalog(site, handles), state, rule, includeSizePriced: true });
  assert.equal(r.made, 3);
  const g = fake(); const s2 = setup(g);
  const d = await loadProducts({ api: s2.api, products: catalog(site, handles), state: s2.state, rule, dryRun: true });
  assert.equal(d['would make'], 2);
  assert.equal(g.S.calls.length, 0);
});

test('a refused product is counted, its error details stay out of the output, and the run goes on', async () => {
  const f = fake({ failHandle: 'matte-banner' }); const { api, state } = setup(f);
  const r = await loadProducts({ api, products: catalog(site, handles), state, rule });
  assert.equal(r.failed, 1);
  assert.equal(r.made, 1);
  assert.doesNotMatch(JSON.stringify(r), /secret/);
});

test('createdList gives the handles that exist, with their status', async () => {
  const f = fake(); const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, state, rule });
  assert.deepEqual(createdList(products, state).map((x) => [x.handle, x.status]), [['matte-banner', 'DRAFT'], ['window-shades', 'DRAFT']]);
});

test('isSizePriced: the rule list and "Custom Size" names', () => {
  assert.ok(isSizePriced({ sku: '601-1022', title: 'x' }, rule));
  assert.ok(isSizePriced({ sku: null, title: 'Pennant Banner Custom Size' }, rule));
  assert.ok(!isSizePriced({ sku: '101-1001', title: 'Matte Banner' }, rule));
});

test('a product whose publish failed is published on the next run, and not made twice', async () => {
  const f = fake({ failPublish: 1 }); const { api, state } = setup(f);
  const products = catalog(site, handles);
  const first = await loadProducts({ api, products, state, rule });
  assert.equal(first['publish failed (run again)'], 1);
  assert.equal(f.S.products.size, 2);
  assert.equal(f.S.published.length, 1);
  const second = await loadProducts({ api, products, state, rule });
  assert.equal(second['published (made by an earlier run)'], 1);
  assert.equal(f.S.products.size, 2);
  assert.equal(f.S.published.length, 2);
  assert.doesNotMatch(JSON.stringify([first, second]), /secret/);
  const third = await loadProducts({ api, products, state, rule });
  assert.equal(third.made, undefined);
  assert.equal(f.S.published.length, 2);
});

test('compare-at price only when the regular price is higher; size-rates file decides what is size-priced', async () => {
  const [m] = catalog(site, handles);
  assert.equal(productInput(m, '10.00', '15.00').variants[0].compareAtPrice, '15.00');
  assert.equal(productInput(m, '10.00', '10.00').variants[0].compareAtPrice, undefined);
  assert.equal(productInput(m, null, '15.00').variants[0].compareAtPrice, undefined);
  assert.ok(isSizePriced({ sku: '101-1001', title: 'Matte Banner' }, rule, new Set(['101-1001'])));
  assert.ok(!isSizePriced({ sku: null, title: 'Pennant Custom Size' }, rule, new Set(['101-1001'])));
  const f = fake(); const { api, state } = setup(f);
  const r = await loadProducts({ api, products: catalog(site, handles), prices: { '101-1001': '10.00' }, regular: { '101-1001': '15.00' }, sizeSkus: new Set(['601-1022']), state, rule });
  assert.equal(r.made, 2);
  assert.equal(f.S.products.get('matte-banner').input.variants[0].compareAtPrice, '15.00');
});

test('a price file that is not valid JSON is refused by flag name, without printing any of its text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bad-'));
  const bad = join(dir, 'prices.json');
  writeFileSync(bad, '{"701-1001": "79,00" SECRETTEXT');
  for (const flag of ['--prices', '--regular', '--size-rates']) {
    const r = spawnSync(process.execPath, [new URL('./products.mjs', import.meta.url).pathname, '--store', 'midas-print-test', '--state', join(dir, 's'), '--dry-run', flag, bad], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`${flag}: the file could not be read as JSON`));
    assert.doesNotMatch(r.stderr + r.stdout, /SECRETTEXT|701-1001|79,00/);
  }
});

test('a value flag with no value (last, or followed by another flag) is a usage error, not ignored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'prod-'));
  const script = new URL('./products.mjs', import.meta.url).pathname;
  for (const tail of [['--prices'], ['--prices', '--dry-run'], ['--regular'], ['--size-rates']]) {
    const r = spawnSync(process.execPath, [script, '--store', 'midas-print-test', '--state', join(dir, 's'), '--dry-run', ...tail], { encoding: 'utf8' });
    assert.equal(r.status, 2, tail.join(' '));
    assert.match(r.stderr, new RegExp(`${tail[0]} needs a value`));
  }
});

test('createdList leaves out a product that was made but not published', async () => {
  const f = fake({ failPublish: 1 }); const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, state, rule });
  assert.deepEqual(createdList(products, state).map((x) => x.handle), ['window-shades']);
});

test('a private file is read with a clear reason: missing, not JSON, or not an object; a leading BOM is accepted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pf-'));
  const w = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  assert.deepEqual(readJsonFile(w('bom.json', '\uFEFF{"601-1005":"21.45"}')), { value: { '601-1005': '21.45' } });
  assert.deepEqual(readJsonFile(join(dir, 'nope.json')), { error: 'no file at that path' });
  assert.deepEqual(readJsonFile(w('bad.json', '{"x": SECRETTEXT')), { error: 'the file could not be read as JSON' });
  assert.deepEqual(readJsonFile(dir), { error: 'the file could not be opened' });
  writeFileSync(join(dir, 'ansi.json'), Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xe9, 0x22, 0x7d]));
  assert.deepEqual(readJsonFile(join(dir, 'ansi.json')), { error: 'the file is not UTF-8; save it as UTF-8' });
  writeFileSync(join(dir, 'u16.json'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"x":"1"}', 'utf16le')]));
  assert.deepEqual(readJsonFile(join(dir, 'u16.json')), { error: 'the file is saved as UTF-16; save it as UTF-8' });
  writeFileSync(join(dir, 'u16n.json'), Buffer.from('{"x":"1"}', 'utf16le'));
  assert.deepEqual(readJsonFile(join(dir, 'u16n.json')), { error: 'the file is saved as UTF-16; save it as UTF-8' });
  for (const t of ['null', '[]', '5', '"x"']) assert.deepEqual(readJsonFile(w('n.json', t)), { error: 'the file is not a JSON object (item -> value)' }, t);
  const script = new URL('./products.mjs', import.meta.url).pathname;
  const run = (flag, file) => spawnSync(process.execPath, [script, '--store', 'midas-print-test', '--state', join(dir, 's'), '--dry-run', flag, file], { encoding: 'utf8' });
  const missing = run('--prices', join(dir, 'nope.json'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--prices: no file at that path/);
  const nul = run('--size-rates', w('null.json', 'null'));
  assert.equal(nul.status, 2);
  assert.match(nul.stderr, /--size-rates: the file is not a JSON object/);
});

test('sizes: one variant per size, priced base + add-on in cents, same SKU; the file is checked without printing it', async () => {
  const sizes = { '101-1001': [{ size: '24"', add: '0.00' }, { size: '36"', add: '3.10' }] };
  const i = productInput(catalog(site, handles)[0], '12.20', '15.00', sizes['101-1001']);
  assert.deepEqual(i.productOptions, [{ name: 'Size', position: 1, values: [{ name: '24"' }, { name: '36"' }] }]);
  assert.deepEqual(i.variants.map((v) => [v.optionValues[0].name, v.price, v.compareAtPrice, v.sku]), [['24"', '12.20', '15.00', '101-1001'], ['36"', '15.30', '18.10', '101-1001']]);
  assert.equal(checkSizes({ x: [{ size: 'a', add: 3 }, { size: 'b', add: '3.5' }] }), null);
  assert.equal(productInput(catalog(site, handles)[0], '12.5').variants[0].price, '12.5', 'a product without sizes keeps its price as given');
  assert.equal(checkSizes(sizes), null);
  for (const bad of [{ x: 'no' }, { x: [] }, { x: [{ size: '', add: '1' }] }, { x: [{ size: 'a', add: '-1' }] }, { x: [{ size: 'a', add: 'x' }] }, { x: [{ size: 'a', add: '1' }, { size: 'a', add: '2' }] }, { x: [{ size: 'a' }] }, { x: [{ size: 'a', add: '1.005' }] }, { x: [{ size: 'a', add: '0x10' }] }, { x: [{ size: 'a', add: '1' }, { size: 'A ', add: '2' }] }]) {
    assert.equal(checkSizes(bad), 'each entry must be a list of { "size": name, "add": amount like 0 or 3.50 }, with no size twice', JSON.stringify(bad));
  }
  const dir = mkdtempSync(join(tmpdir(), 'sz-'));
  writeFileSync(join(dir, 's.json'), JSON.stringify({ x: [{ size: 'SECRET', add: 'SECRET' }] }));
  const r = spawnSync(process.execPath, ['scripts/migrate/products.mjs', '--store', 'midas-print-test', '--state', dir, '--sizes', join(dir, 's.json'), '--dry-run'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^--sizes: each entry must be a list/);
  assert.doesNotMatch(r.stderr + r.stdout, /SECRET/);
});

test('sizes on a product already made: changed only with --update-sizes, options and variants only, once', async () => {
  const f = fake(); const { api, state } = setup(f);
  const products = catalog(site, handles);
  const prices = { '101-1001': '12.20' };
  const sizes = { '101-1001': [{ size: '24"', add: '0.00' }, { size: '36"', add: '3.10' }] };
  await loadProducts({ api, products, prices, state, rule });
  const plain = await loadProducts({ api, products, prices, sizes, state, rule });
  assert.equal(f.S.updates, undefined);
  assert.equal(plain['size choices not set (made before; run with --update-sizes)'], 1);
  const up = await loadProducts({ api, products, prices, sizes, state, rule, updateSizes: true });
  assert.equal(up['size choices set'], 1);
  assert.equal(f.S.updates.length, 1);
  assert.deepEqual(Object.keys(f.S.updates[0][1]).sort(), ['productOptions', 'variants']);
  assert.equal(f.S.updates[0][1].variants[1].price, '15.30');
  const again = await loadProducts({ api, products, prices, sizes, state, rule, updateSizes: true });
  assert.equal(again['size choices already set'], 1);
  assert.equal(f.S.updates.length, 1);
  const changed = await loadProducts({ api, products, prices: { '101-1001': '13.00' }, sizes, state, rule, updateSizes: true });
  assert.equal(changed['size choices set'], 1);
  assert.equal(f.S.updates.length, 2);
  const dry = await loadProducts({ api, products, prices, sizes, state, rule, dryRun: true });
  assert.equal(dry['with size choices'], 1);
});

test('sizes on a new product: made with its size choices in one call', async () => {
  const f = fake(); const { api, state } = setup(f);
  const r = await loadProducts({ api, products: catalog(site, handles), prices: { '101-1001': '12.20' }, sizes: { '101-1001': [{ size: 'S', add: '0' }, { size: 'L', add: '1' }] }, state, rule });
  assert.equal(r['with size choices'], 1);
  assert.equal(f.S.products.get('matte-banner').input.variants.length, 2);
  assert.equal(f.S.updates, undefined);
});

test('sizes: an item with no price gets none; a product published by a later run gets its sizes; --update-sizes needs --sizes', async () => {
  const f = fake(); const { api, state } = setup(f);
  const products = catalog(site, handles);
  const sizes = { '101-1001': [{ size: 'S', add: '0' }, { size: 'L', add: '1' }] };
  const r = await loadProducts({ api, products, sizes, state, rule });
  assert.equal(r['size choices left out (no price for the item)'], 1);
  assert.equal(r['with size choices'], undefined);
  assert.equal(f.S.products.get('matte-banner').input.variants.length, 1);
  const g = fake({ failPublish: 1 }); const s2 = setup(g);
  const first = await loadProducts({ api: s2.api, products, prices: { '101-1001': '5.00' }, state: s2.state, rule });
  assert.equal(first['publish failed (run again)'], 1);
  const second = await loadProducts({ api: s2.api, products, prices: { '101-1001': '5.00' }, sizes, state: s2.state, rule, updateSizes: true });
  assert.equal(second['published (made by an earlier run)'], 1);
  assert.equal(second['size choices set'], 1);
  const dir = mkdtempSync(join(tmpdir(), 'us-'));
  const u = spawnSync(process.execPath, ['scripts/migrate/products.mjs', '--store', 'midas-print-test', '--state', dir, '--update-sizes', '--dry-run'], { encoding: 'utf8' });
  assert.equal(u.status, 2);
  assert.match(u.stderr, /--update-sizes needs --sizes/);
});

test('--update-prices: a product made at 0.00 gets its price and loses only needs-price; --activate needs the price on the store', async () => {
  const f = fake();
  const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, state, rule });
  const banner = f.S.products.get('matte-banner');
  banner.input.tags.push('owner-tag');
  assert.ok(banner.input.tags.includes('needs-price'));
  // --activate alone never sells a 0.00 product: the store's price is not the file's yet.
  const early = await loadProducts({ api, products, prices: { '101-1001': '12.50' }, state, rule, activate: true });
  assert.equal(early['left Draft (price not on the store yet)'], 1);
  assert.equal(f.S.activated, undefined);
  // A zero price is no price: it is never set and never goes on sale.
  const zero = await loadProducts({ api, products, prices: { '101-1001': '0.00' }, state, rule, updatePrices: true, activate: true });
  assert.equal(zero['price set'], undefined);
  assert.equal(f.S.activated, undefined);
  // With --update-prices the variant's price is set in place, then the product goes Active; window-shades has no price.
  const up = await loadProducts({ api, products, prices: { '101-1001': '12.50' }, regular: { '101-1001': '15.00' }, state, rule, updatePrices: true, activate: true });
  assert.equal(up['price set'], 1);
  assert.equal(up['set Active'], 1);
  assert.deepEqual(f.S.priceCalls, [[{ id: `${banner.id}/v0`, price: '12.50', compareAtPrice: '15.00' }]]);
  assert.deepEqual(banner.input.tags, ['Banners', 'Other', 'owner-tag']);
  assert.deepEqual(f.S.activated, ['matte-banner']);
  assert.deepEqual(createdList(products, state).map((r) => [r.handle, r.status]).sort(), [['matte-banner', 'ACTIVE'], ['window-shades', 'DRAFT']]);
  // Running again changes nothing.
  const again = await loadProducts({ api, products, prices: { '101-1001': '12.50' }, regular: { '101-1001': '15.00' }, state, rule, updatePrices: true, activate: true });
  assert.equal(f.S.priceCalls.length, 1);
  assert.equal(f.S.activated.length, 1);
  assert.equal(again['already Active'], 1);
  assert.equal(again['price already set'], 1);
});

test('--activate needs --update-prices and --prices on the command line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'prod-cli-'));
  const a1 = spawnSync(process.execPath, ['scripts/migrate/products.mjs', '--store', 'midas-print-test', '--state', dir, '--activate', '--dry-run'], { encoding: 'utf8' });
  assert.equal(a1.status, 2);
  assert.match(a1.stderr, /need --prices/);
  const p = join(dir, 'p.json'); writeFileSync(p, '{"101-1001":"1.00"}');
  const a2 = spawnSync(process.execPath, ['scripts/migrate/products.mjs', '--store', 'midas-print-test', '--state', dir, '--prices', p, '--activate', '--dry-run'], { encoding: 'utf8' });
  assert.equal(a2.status, 2);
  assert.match(a2.stderr, /--activate needs --update-prices/);
});

test('--activate leaves archived products and size-priced products as they are', async () => {
  const f = fake();
  const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, prices: { '101-1001': '12.50', '601-1022': '9.00' }, state, rule, includeSizePriced: true });
  f.S.products.get('matte-banner').status = 'ARCHIVED';
  const r = await loadProducts({ api, products, prices: { '101-1001': '12.50', '601-1022': '9.00' }, state, rule, includeSizePriced: true, updatePrices: true, activate: true });
  assert.equal(f.S.activated, undefined);
  assert.equal(r['left archived (only Drafts are switched on)'], 1);
});

test('--update-prices never writes over a price changed in Shopify; such a product is not switched on or listed', async () => {
  const f = fake();
  const { api, state } = setup(f);
  const products = catalog(site, handles);
  await loadProducts({ api, products, prices: { '101-1001': '12.50' }, state, rule });
  const banner = f.S.products.get('matte-banner');
  banner.input.variants[0].price = '14.00';
  const d = await loadProducts({ api, products, prices: { '101-1001': '12.50' }, state, rule, updatePrices: true, activate: true });
  assert.equal(d['price changed in Shopify (left as is)'], 1);
  assert.equal(f.S.priceCalls, undefined);
  assert.equal(f.S.activated, undefined);
  assert.equal(banner.input.variants[0].price, '14.00');
  banner.status = 'ACTIVE';
  const a = await loadProducts({ api, products, prices: { '101-1001': '12.50' }, state, rule, updatePrices: true, activate: true });
  assert.equal(a['Active with another price (left out of the site list)'], 1);
  assert.equal(f.S.priceCalls, undefined);
  assert.deepEqual(createdList(products, state).filter((r) => r.status === 'ACTIVE'), []);
});

test('a dry run with --activate counts what the real run would switch on: priced, not priced by size', async () => {
  const f = fake();
  const { api, state } = setup(f);
  const products = catalog(site, handles);
  const r = await loadProducts({ api, products, prices: { '101-1001': '12.50', '601-1022': '9.00' }, state, rule, includeSizePriced: true, updatePrices: true, activate: true, dryRun: true });
  assert.equal(r['could be Active (has a price above 0)'], 1);
});
