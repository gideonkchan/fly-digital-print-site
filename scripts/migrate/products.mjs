// Makes the site's products in a Shopify store, one per distinct product (the same product listed under several categories
// is one). Safe to run again: a product that already has its handle is left as it is. Sends no email. Prints counts only.
// Every product is made as a Draft (not for sale), published to the Online Store only, behind the store password.
//   npx vite build --ssr src/entry-server.tsx --outDir dist-products   (writes the item list and its handles; a build before each run)
//   node scripts/migrate/products.mjs --store <name> --state <dir> [--prices <file>] [--regular <file>] [--size-rates <file>] [--include-size-priced] [--dry-run] [--confirm-store <name>] [--token-file <file>]
// --prices: a JSON file { "<item number>": "12.50" } for fixed-price products; it comes from the old store's catalog and stays out of the repo.
// --regular: the same shape, each item's regular price; it becomes the compare-at price (shown struck through) when higher than the price.
// --size-rates: a JSON file whose keys are the item numbers priced by width x height; those (and the two in pricing-client.json) are left out (see below).
// A product with no price is made at 0.00 and tagged needs-price. A size-priced product (width x height) is left out unless
// --include-size-priced: its price comes from the pricing app, which is not installed until the PM decides the plan.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

export function productInput(p, price, regular = null) {
  return {
    title: p.title,
    handle: p.handle,
    status: 'DRAFT',
    vendor: VENDOR,
    productType: p.categories[0],
    tags: [...p.categories, ...(price == null ? ['needs-price'] : [])],
    productOptions: [{ name: 'Title', position: 1, values: [{ name: 'Default Title' }] }],
    variants: [{ optionValues: [{ optionName: 'Title', name: 'Default Title' }], price: price ?? '0.00', ...(regular && price != null && Number(regular) > Number(price) ? { compareAtPrice: String(regular) } : {}), ...(p.sku ? { sku: p.sku } : {}) }],
  };
}

const Q = {
  byHandle: `query($h: String!) { productByIdentifier(identifier: {handle: $h}) { id status } }`,
  set: `mutation($input: ProductSetInput!) { productSet(synchronous: true, input: $input) { product { id handle status } userErrors { field message code } } }`,
  publications: `{ publications(first: 20) { nodes { id name } } }`,
  publish: `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`,
};

export async function loadProducts({ api, products, prices = {}, regular = {}, sizeSkus = null, state, dryRun = false, includeSizePriced = false, rule = null }) {
  const c = {};
  const count = (k) => { c[k] = (c[k] ?? 0) + 1; };
  let onlineStore = null;
  if (!dryRun) {
    onlineStore = (await api.gql(Q.publications)).publications.nodes.find((n) => n.name === 'Online Store')?.id ?? null;
    if (!onlineStore) throw new Error('the store has no Online Store sales channel');
  }
  for (const p of products) {
    if (!includeSizePriced && isSizePriced(p, rule, sizeSkus)) { count('left out: priced by size (needs the pricing app)'); continue; }
    const price = p.sku && prices[p.sku] != null ? String(prices[p.sku]) : null;
    if (price == null) count('no price yet (made at 0.00, tagged needs-price)');
    if (dryRun) { count('would make'); continue; }
    const k = `product:${p.handle}`;
    const publish = async (id, status) => {
      const pub = (await api.gql(Q.publish, { id, input: [{ publicationId: onlineStore }] })).publishablePublish;
      if (pub.userErrors?.length) { state.error('publish', p.handle, errorCodes(pub.userErrors)); count('publish failed (run again)'); return false; }
      state.set(k, { id, status, published: true });
      return true;
    };
    const saved = state.get(k);
    if (saved?.published) { count('already made (from the saved list)'); continue; }
    // A product made by an earlier run that stopped before publishing is published now.
    if (saved) { if (await publish(saved.id, saved.status)) count('published (made by an earlier run)'); continue; }
    const found = (await api.gql(Q.byHandle, { h: p.handle })).productByIdentifier;
    if (found) { if (await publish(found.id, found.status)) count('already in the store'); continue; }
    const r = (await api.gql(Q.set, { input: productInput(p, price, p.sku ? regular[p.sku] : null) }, { retryServerErrors: false })).productSet;
    if (r.userErrors?.length || !r.product) { count('failed'); state.error('product', p.handle, errorCodes(r.userErrors)); continue; }
    state.set(k, { id: r.product.id, status: r.product.status, published: false });
    if (await publish(r.product.id, r.product.status)) count('made');
  }
  return c;
}

/** The handles now in the store, with their status: the list the site's `shop.live` is set from (active products only). */
export function createdList(products, state) {
  // Only a product that was also published to the Online Store counts: the site must not link to one a guest cannot reach.
  return products.map((p) => { const s = state.get(`product:${p.handle}`); return { handle: p.handle, status: s?.published ? s.status ?? null : null }; }).filter((r) => r.status);
}

// A private file is read with a short reason and never echoed: Node's own JSON message would print part of the file.
// A leading UTF-8 byte-order mark (Windows editors add one) is accepted; a UTF-16 file is named as such. The value must be an object (item -> value).
export function readJsonFile(path) {
  let buf;
  try { buf = readFileSync(path); } catch (e) { return { error: e?.code === 'ENOENT' ? 'no file at that path' : 'the file could not be opened' }; }
  // Windows PowerShell 5 (> and Out-File) saves UTF-16: a byte-order mark FF FE / FE FF, or zero bytes between letters.
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff) || buf.includes(0)) return { error: 'the file is saved as UTF-16; save it as UTF-8' };
  let value;
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return { error: 'the file is not UTF-8; save it as UTF-8' }; }
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { error: 'the file could not be read as JSON' }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'the file is not a JSON object (item -> value)' };
  return { value };
}
const readJsonFlag = (flag) => {
  const r = readJsonFile(arg(flag));
  if (r.error) { console.error(`${flag}: ${r.error}`); process.exit(2); }
  return r.value;
};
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
  const server = await import(pathToFileURL(join(process.cwd(), 'dist-products', 'entry-server.js')).href);
  const products = catalog(server.site, server.shopHandles());
  const { client } = await import('./shopify.mjs');
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const token = dryRun && !arg('--token-file') && !process.env.SHOPIFY_ADMIN_TOKEN ? '' : await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const api = client({ store, token, log: console.log });
  const state = stateStore(stateDir);
  const r = await loadProducts({ api, products, prices, regular, sizeSkus, state, dryRun, includeSizePriced: process.argv.includes('--include-size-priced'), rule });
  console.log(`products in the site: ${products.length}`);
  for (const [k, v] of Object.entries(r).sort()) console.log(`${k}: ${v}`);
  if (!dryRun) { mkdirSync(stateDir, { recursive: true }); writeFileSync(join(stateDir, 'created.json'), JSON.stringify(createdList(products, state), null, 1)); console.log('wrote created.json (handles and status)'); }
}
