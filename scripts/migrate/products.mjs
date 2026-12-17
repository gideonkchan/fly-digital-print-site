// Makes the site's products in a Shopify store, one per distinct product (the same product listed under several categories
// is one). Safe to run again: a product that already has its handle is left as it is (except its sizes, with --update-sizes). Sends no email. Prints counts only.
// Every product is made as a Draft (not for sale), published to the Online Store only, behind the store password.
//   npx.cmd vite build --ssr src/entry-server.tsx --outDir dist-products   (writes the item list and its handles; a build before each run)
//   node scripts/migrate/products.mjs --store <name> --state <dir> [--prices <file>] [--regular <file>] [--size-rates <file>] [--include-size-priced] [--sizes <file> [--update-sizes]] [--update-prices] [--activate] [--dry-run] [--confirm-store <name>] [--token-file <file>]
// --prices: a JSON file { "<item number>": "12.50" } for fixed-price products; it comes from the old store's catalog and stays out of the repo.
// --regular: the same shape, each item's regular price; it becomes the compare-at price (shown struck through) when higher than the price.
// --size-rates: a JSON file whose keys are the item numbers priced by width x height; those (and the two in pricing-client.json) are left out (see below).
// --sizes: a JSON file { "<item number>": [{ "size": "24\"", "add": "0.00" }, ...] } for items sold in fixed sizes: one variant per
//   size, priced the item's price plus the add-on. It is private like the price files. A product already made gets its sizes
//   only with --update-sizes, which replaces its options and variants (status and tags stay), once per set of sizes and prices.
// --update-prices: a product already made gets its price (and compare-at price) from --prices, and loses its needs-price
//   tag, once per price (written again, unchanged, when no record of it was saved). A store price above 0.00 that differs
//   from the file (changed in Shopify, or an older file) is left as is. Products with size choices are priced by --update-sizes instead.
// --activate (with --update-prices): every product whose price this run or an earlier one set is made Active (for sale,
//   still behind the store password). One with no price, or whose price is not set on the store yet, stays Draft. created.json then lists the Active handles for the site's shop.live.
// A product with no price is made at 0.00 and tagged needs-price. A size-priced product (width x height) is left out unless
// --include-size-priced: its price comes from the pricing app, which is not installed until the PM decides the plan.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJsonFile as readJsonFileShared, readJsonFlagFile } from './jsonfile.mjs';
import { errorCodes } from './shopify.mjs';
import { stateStore, TEST_STORE } from './load.mjs';

const VENDOR = 'Fly Digital Print';

// Item numbers of the products priced by size (pricing-client.json), and any item named "Custom Size".
export const isSizePriced = (p, rule, sizeSkus = null) => Boolean((p.sku && (sizeSkus?.has(p.sku) || rule?.products?.[p.sku])) || (!sizeSkus && /custom size/i.test(p.title)));

/** The distinct products from the site's category pages. `site` is site.json, `handles` the Map the site builds (item -> handle). */
export function catalog(site, handles) {
  const byHandle = new Map();
  for (const page of site.pages.filter((p) => p.role === 'detail')) {
    for (const sec of page.sections.filter((s) => s.kind === 'menu')) {
      for (const g of sec.groups ?? []) {
        for (const item of g.items) {
          const handle = handles.get(item);
          if (!handle) throw new Error(`no handle for ${item.title}`);
          const p = byHandle.get(handle) ?? { handle, title: item.title, sku: (item.text ?? '').replace(/^Item\s*/i, '').trim() || null, categories: new Set(), groups: new Set() };
          if (p.title !== item.title) throw new Error(`handle ${handle} is used by two different products`);
          p.categories.add(page.title);
          p.groups.add(g.title);
          byHandle.set(handle, p);
        }
      }
    }
  }
  return [...byHandle.values()].map((p) => ({ ...p, categories: [...p.categories], groups: [...p.groups] }));
}

const cents = (x) => Math.round(Number(x) * 100);
/** A price that may go on sale: digits with up to 2 decimals, above zero. Anything else counts as no price. */
export const salePrice = (x) => (x != null && /^\d+(\.\d{1,2})?$/.test(String(x)) && Number(x) > 0 ? String(x) : null);
const money = (c) => (c / 100).toFixed(2);
const SIZE_SHAPE = 'each entry must be a list of { "size": name, "add": amount like 0 or 3.50 }, with no size twice';

/** A --sizes file: item number -> [{ size, add }]. Returns null when it is right, or the one reason (never the file's text). */
export function checkSizes(sizes) {
  for (const list of Object.values(sizes)) {
    if (!Array.isArray(list) || !list.length) return SIZE_SHAPE;
    const names = new Set();
    for (const e of list) {
      const name = typeof e?.size === 'string' ? e.size.trim().toLowerCase() : '';
      const ok = name && !names.has(name) && (typeof e.add === 'string' || typeof e.add === 'number') && /^\d+(\.\d{1,2})?$/.test(String(e.add));
      if (!ok) return SIZE_SHAPE;
      names.add(name);
    }
  }
  return null;
}

// The options and variants: one "Default Title" variant, or with `sizes` one variant per size, priced base + add-on.
// Every variant keeps the item number as its SKU (the old store's order lines map to the item number).
function optionsAndVariants(p, price, regular, sizes) {
  const base = cents(price ?? '0.00');
  const compare = regular && price != null && Number(regular) > Number(price) ? cents(regular) : null;
  const variant = (optionName, name, add) => ({ optionValues: [{ optionName, name }], price: money(base + add), ...(compare != null ? { compareAtPrice: money(compare + add) } : {}), ...(p.sku ? { sku: p.sku } : {}) });
  if (!sizes) return { productOptions: [{ name: 'Title', position: 1, values: [{ name: 'Default Title' }] }], variants: [{ optionValues: [{ optionName: 'Title', name: 'Default Title' }], price: price ?? '0.00', ...(compare != null ? { compareAtPrice: String(regular) } : {}), ...(p.sku ? { sku: p.sku } : {}) }] };
  return { productOptions: [{ name: 'Size', position: 1, values: sizes.map((e) => ({ name: e.size })) }], variants: sizes.map((e) => variant('Size', e.size, cents(e.add))) };
}

export function productInput(p, price, regular = null, sizes = null) {
  return {
    title: p.title,
    handle: p.handle,
    status: 'DRAFT',
    vendor: VENDOR,
    productType: p.categories[0],
    tags: [...p.categories, ...(price == null ? ['needs-price'] : [])],
    ...optionsAndVariants(p, price, regular, sizes),
  };
}

const Q = {
  byHandle: `query($h: String!) { productByIdentifier(identifier: {handle: $h}) { id status } }`,
  update: `mutation($id: ID!, $input: ProductSetInput!) { productSet(synchronous: true, identifier: {id: $id}, input: $input) { product { id } userErrors { field message code } } }`,
  set: `mutation($input: ProductSetInput!) { productSet(synchronous: true, input: $input) { product { id handle status } userErrors { field message code } } }`,
  publications: `{ publications(first: 20) { nodes { id name } } }`,
  variants: `query($id: ID!) { product(id: $id) { status variants(first: 3) { nodes { id price } } } }`,
  prices: `mutation($id: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $id, variants: $v) { productVariants { id price } userErrors { field message code } } }`,
  untag: `mutation($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { userErrors { field message } } }`,
  status: `mutation($id: ID!) { productUpdate(product: {id: $id, status: ACTIVE}) { product { id status } userErrors { field message } } }`,
  publish: `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`,
};

export async function loadProducts({ api, products, prices = {}, regular = {}, sizeSkus = null, sizes = {}, updateSizes = false, updatePrices = false, activate = false, state, dryRun = false, includeSizePriced = false, rule = null }) {
  const c = {};
  const count = (k) => { c[k] = (c[k] ?? 0) + 1; };
  let onlineStore = null;
  if (!dryRun) {
    onlineStore = (await api.gql(Q.publications)).publications.nodes.find((n) => n.name === 'Online Store')?.id ?? null;
    if (!onlineStore) throw new Error('the store has no Online Store sales channel');
  }
  for (const p of products) {
    if (!includeSizePriced && isSizePriced(p, rule, sizeSkus)) { count('left out: priced by size (needs the pricing app)'); continue; }
    const price = p.sku ? salePrice(prices[p.sku]) : null;
    if (price == null) count('no price yet (made at 0.00, tagged needs-price)');
    // Sizes are priced from the item's own price, so an item with no price gets none (its sizes would read as the add-on alone).
    let sz = p.sku ? sizes[p.sku] ?? null : null;
    if (sz && price == null) { count('size choices left out (no price for the item)'); sz = null; }
    if (sz) count('with size choices');
    if (dryRun) { count('would make'); if (updatePrices && price != null && !sz && !isSizePriced(p, rule, sizeSkus)) count('would get its price (if made before at 0.00)'); if (activate && price != null && !isSizePriced(p, rule, sizeSkus)) count('could be Active (has a price above 0)'); continue; }
    const k = `product:${p.handle}`;
    const publish = async (id, status) => {
      const pub = (await api.gql(Q.publish, { id, input: [{ publicationId: onlineStore }] })).publishablePublish;
      if (pub.userErrors?.length) { state.error('publish', p.handle, errorCodes(pub.userErrors)); count('publish failed (run again)'); return false; }
      state.set(k, { id, status, published: true });
      return true;
    };
    // A product made before its sizes were known gets them only with --update-sizes: its options and variants are
    // replaced (nothing else; status and tags stay as they are), once for each set of sizes and prices.
    const sizeKey = sz ? JSON.stringify([price, p.sku ? regular[p.sku] ?? null : null, sz]) : null;
    const setSizes = async (id) => {
      if (!sz) return;
      if (state.get(`sizes:${p.handle}`)?.key === sizeKey) { count('size choices already set'); return; }
      if (!updateSizes) { count('size choices not set (made before; run with --update-sizes)'); return; }
      const u = (await api.gql(Q.update, { id, input: optionsAndVariants(p, price, p.sku ? regular[p.sku] : null, sz) }, { retryServerErrors: false })).productSet;
      if (u.userErrors?.length || !u.product) { count('size choices failed'); state.error('sizes', p.handle, errorCodes(u.userErrors)); return; }
      state.set(`sizes:${p.handle}`, { key: sizeKey });
      count('size choices set');
    };
    // A product made before its price was known gets it only with --update-prices: its one variant's price and
    // compare-at price (productVariantsBulkUpdate, so the variant and everything on it stays), and the needs-price tag
    // removed (other tags stay). A product with more than one variant is left for --update-sizes, and one whose
    // store price is above 0.00 and differs from the file was changed by hand and is left alone.
    const priceKey = JSON.stringify([price, p.sku ? salePrice(regular[p.sku]) : null]);
    const compareAt = () => { const r = p.sku ? salePrice(regular[p.sku]) : null; return r && Number(r) > Number(price) ? r : null; };
    const readVariants = async (id) => (await api.gql(Q.variants, { id })).product;
    const setPrice = async (id) => {
      if (!updatePrices || price == null || sz || isSizePriced(p, rule, sizeSkus)) return;
      const prod = await readVariants(id);
      const vs = prod?.variants?.nodes ?? [];
      if (vs.length !== 1) { count('price not set (not one variant)'); return; }
      // A price someone set in Shopify (anything but 0.00) is theirs: it is never written over from the file.
      if (cents(vs[0].price) > 0 && cents(vs[0].price) !== cents(price)) { count('price changed in Shopify (left as is)'); return; }
      if (cents(vs[0].price) === cents(price) && state.get(`price:${p.handle}`)?.key === priceKey) { count('price already set'); return; }
      const u = (await api.gql(Q.prices, { id, v: [{ id: vs[0].id, price, compareAtPrice: compareAt() }] }, { retryServerErrors: false })).productVariantsBulkUpdate;
      if (u.userErrors?.length) { count('price failed'); state.error('price', p.handle, errorCodes(u.userErrors)); return; }
      const t2 = (await api.gql(Q.untag, { id, tags: ['needs-price'] })).tagsRemove;
      // The price is on the store; a failed untag is counted, and the next run tries the tag again (the key is not saved).
      if (t2.userErrors?.length) { count('price set, needs-price tag not removed (run again)'); state.error('untag', p.handle, errorCodes(t2.userErrors)); return; }
      state.set(`price:${p.handle}`, { key: priceKey });
      count('price set');
    };
    // --activate: only when the store's own variants now carry prices above 0 and equal to this run's price (or, with
    // sizes, the sizes this run or an earlier one set), so nothing goes on sale at 0.00 or at a price not applied.
    const setActive = async (id) => {
      // A product priced by width x height is never switched on at a flat price: the pricing app prices it.
      if (!activate || price == null || isSizePriced(p, rule, sizeSkus)) return;
      const prod = await readVariants(id);
      const vs = prod?.variants?.nodes ?? [];
      const ok = vs.length > 0 && vs.every((v) => cents(v.price) > 0) && (sz ? state.get(`sizes:${p.handle}`)?.key === sizeKey : vs.length === 1 && cents(vs[0].price) === cents(price));
      // The saved status follows the store, so created.json never lists a product that is not on sale at the file's price.
      if (prod?.status === 'ACTIVE' && !ok) { state.set(k, { ...(state.get(k) ?? {}), id, status: 'ACTIVE_PRICE_DIFFERS', published: true }); count('Active with another price (left out of the site list)'); return; }
      if (prod?.status === 'ACTIVE') { state.set(k, { ...(state.get(k) ?? {}), id, status: 'ACTIVE', published: true }); count('already Active'); return; }
      if (prod?.status && state.get(k)?.status !== prod.status) state.set(k, { ...(state.get(k) ?? {}), id, status: prod.status, published: true });
      if (!ok) { count('left Draft (price not on the store yet)'); return; }
      // Only a Draft is switched on: a product the owner archived or unlisted stays as the owner left it.
      if (prod?.status !== 'DRAFT') { count(`left ${String(prod?.status ?? 'unknown').toLowerCase()} (only Drafts are switched on)`); return; }
      const u = (await api.gql(Q.status, { id }, { retryServerErrors: false })).productUpdate;
      if (u.userErrors?.length || u.product?.status !== 'ACTIVE') { count('activate failed'); state.error('activate', p.handle, errorCodes(u.userErrors ?? [])); return; }
      state.set(k, { ...(state.get(k) ?? {}), id, status: 'ACTIVE', published: true });
      count('set Active');
    };
    const after = async (id) => { await setSizes(id); await setPrice(id); await setActive(id); };
    const saved = state.get(k);
    if (saved?.published) { count('already made (from the saved list)'); await after(saved.id); continue; }
    // A product made by an earlier run that stopped before publishing is published now.
    if (saved) { if (await publish(saved.id, saved.status)) { count('published (made by an earlier run)'); await after(saved.id); } continue; }
    const found = (await api.gql(Q.byHandle, { h: p.handle })).productByIdentifier;
    if (found) { if (await publish(found.id, found.status)) { count('already in the store'); await after(found.id); } continue; }
    const r = (await api.gql(Q.set, { input: productInput(p, price, p.sku ? regular[p.sku] : null, sz) }, { retryServerErrors: false })).productSet;
    if (r.userErrors?.length || !r.product) { count('failed'); state.error('product', p.handle, errorCodes(r.userErrors)); continue; }
    state.set(k, { id: r.product.id, status: r.product.status, published: false });
    if (sz) state.set(`sizes:${p.handle}`, { key: sizeKey });
    if (price != null) state.set(`price:${p.handle}`, { key: priceKey });
    if (await publish(r.product.id, r.product.status)) { count('made'); await setActive(r.product.id); }
  }
  return c;
}

/** The handles now in the store, with their status: the list the site's `shop.live` is set from (active products only). */
export function createdList(products, state) {
  // Only a product that was also published to the Online Store counts: the site must not link to one a guest cannot reach.
  return products.map((p) => { const s = state.get(`product:${p.handle}`); return { handle: p.handle, status: s?.published ? s.status ?? null : null }; }).filter((r) => r.status);
}

// Private files are read by jsonfile.mjs: a short reason, never the file's text.
export const readJsonFile = (path) => readJsonFileShared(path, ' (item -> value)');
const readJsonFlag = (flag) => readJsonFlagFile(flag, arg(flag), ' (item -> value)');
// A flag that takes a value but has none (last on the line, or followed by another flag) is a usage error, never ignored.
const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  if (i < 1) return def;
  const v = process.argv[i + 1];
  if (v === undefined || v.startsWith('--')) { console.error(`${name} needs a value`); process.exit(2); }
  return v;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = arg('--store');
  const stateDir = arg('--state');
  if (!store || !stateDir) { console.error('usage: products.mjs --store <name> --state <dir> [options]'); process.exit(2); }
  const dryRun = process.argv.includes('--dry-run');
  if (store !== TEST_STORE && !dryRun && arg('--confirm-store') !== store) { console.error(`writing to ${store}: type its name again with --confirm-store`); process.exit(2); }
  const rule = JSON.parse(readFileSync(new URL('../pricing-client.json', import.meta.url), 'utf8'));
  const prices = arg('--prices') ? readJsonFlag('--prices') : {};
  const regular = arg('--regular') ? readJsonFlag('--regular') : {};
  const sizeSkus = arg('--size-rates') ? new Set(Object.keys(readJsonFlag('--size-rates'))) : null;
  if ((process.argv.includes('--update-prices') || process.argv.includes('--activate')) && !arg('--prices')) { console.error('--update-prices and --activate need --prices <file>'); process.exit(2); }
  if (process.argv.includes('--activate') && !process.argv.includes('--update-prices')) { console.error('--activate needs --update-prices'); process.exit(2); }
  if (process.argv.includes('--update-sizes') && !arg('--sizes')) { console.error('--update-sizes needs --sizes <file>'); process.exit(2); }
  const sizes = arg('--sizes') ? readJsonFlagFile('--sizes', arg('--sizes'), ' (item -> sizes)') : {};
  const sizesError = checkSizes(sizes);
  if (sizesError) { console.error(`--sizes: ${sizesError}`); process.exit(2); }
  const server = await import(pathToFileURL(join(process.cwd(), 'dist-products', 'entry-server.js')).href);
  const products = catalog(server.site, server.shopHandles());
  const { client } = await import('./shopify.mjs');
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const token = dryRun && !arg('--token-file') && !process.env.SHOPIFY_ADMIN_TOKEN ? '' : await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const api = client({ store, token, log: console.log });
  const state = stateStore(stateDir);
  const r = await loadProducts({ api, products, prices, regular, sizeSkus, sizes, updateSizes: process.argv.includes('--update-sizes'), updatePrices: process.argv.includes('--update-prices'), activate: process.argv.includes('--activate'), state, dryRun, includeSizePriced: process.argv.includes('--include-size-priced'), rule });
  console.log(`products in the site: ${products.length}`);
  for (const [k, v] of Object.entries(r).sort()) console.log(`${k}: ${v}`);
  if (!dryRun) { mkdirSync(stateDir, { recursive: true }); writeFileSync(join(stateDir, 'created.json'), JSON.stringify(createdList(products, state), null, 1)); console.log('wrote created.json (handles and status)'); }
}
