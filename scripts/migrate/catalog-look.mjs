// Makes the store's admin and storefront look like the site's catalog: one collection per category page (its title,
// description and picture), filled automatically by the category tag the product loader already put on each product,
// and each product's picture from the site. Run it after products.mjs, with the same --state folder (it reads the
// product ids from there). Safe to run again: a collection already made is left as it is, and a product that has any
// picture gets no other (a later run checks that Shopify loaded each picture). Sends no email. Prints counts only. Collections are published to the Online Store only, and the
// script stops before any write if the store's password is off; the products stay Drafts, so nothing shows to the public.
// A collection with the same handle made by someone else (not filled by the category tag) is left untouched.
//   npx.cmd vite build --ssr src/entry-server.tsx --outDir dist-products   (the item list, as for products.mjs)
//   node scripts/migrate/catalog-look.mjs --store <name> --state <dir> [--image-base <url>] [--dry-run] [--confirm-store <name>] [--token-file <file>]
// --image-base: where Shopify fetches the site's pictures from (it copies each one into the store). The default is
// this repository's public files at a fixed commit, so a later change to the site doesn't change what was loaded.
// The site has no description for a single product, so products get only their picture.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { errorCodes } from './shopify.mjs';
import { stateStore, TEST_STORE } from './load.mjs';

export const DEFAULT_IMAGE_BASE = 'https://raw.githubusercontent.com/gideonkchan/fly-digital-print-site/1e94ecedc6be92a689e60799409fdf2a1bde457a/public';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Only the site's own files are sent; anything else (an outside address, an empty path) gets no picture.
const imageUrl = (base, src) => (typeof src === 'string' && /^\/images\/[\w.-]+\.(jpe?g|png|webp)$/i.test(src) ? base + src : null);

/** What the site shows: each category page that lists products, and each product's picture (its own, else its section's). */
export function siteLook(site, handles, base = DEFAULT_IMAGE_BASE) {
  const categories = [];
  const photos = new Map(); // handle -> { url, alt }
  for (const page of site.pages.filter((p) => p.role === 'detail')) {
    let cover = null;
    let listed = false;
    for (const sec of page.sections.filter((s) => s.kind === 'menu')) {
      const secPhoto = sec.photo && imageUrl(base, sec.photo.src) ? { url: imageUrl(base, sec.photo.src), alt: sec.photo.alt ?? '' } : null;
      cover ??= secPhoto;
      for (const g of sec.groups ?? []) {
        for (const item of g.items) {
          const handle = handles.get(item);
          if (!handle) throw new Error(`no handle for ${item.title}`);
          listed = true;
          const own = item.photo && imageUrl(base, item.photo.src) ? { url: imageUrl(base, item.photo.src), alt: item.photo.alt ?? item.title } : null;
          if (!photos.has(handle) && (own || secPhoto)) photos.set(handle, own ?? secPhoto);
        }
      }
    }
    if (listed) categories.push({ handle: page.path, title: page.title, description: page.description ?? '', cover });
  }
  return { categories, photos };
}

export function collectionInput(c) {
  return {
    title: c.title,
    handle: c.handle,
    ...(c.description ? { descriptionHtml: `<p>${esc(c.description)}</p>` } : {}),
    ...(c.cover ? { image: { src: c.cover.url, altText: c.cover.alt } } : {}),
    // The product loader tags each product with every category page it is listed on (products.mjs, productInput).
    ruleSet: { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: c.title }] },
  };
}

const Q = {
  publications: `{ publications(first: 20) { nodes { id name } } }`,
  password: `{ onlineStore { passwordProtection { enabled } } }`,
  collectionByHandle: `query($h: String!) { collectionByIdentifier(identifier: {handle: $h}) { id ruleSet { appliedDisjunctively rules { column relation condition } } } }`,
  // collectionCreate(input:) with ruleSet still works in 2026-10 but is deprecated for collection: CollectionCreateInput
  // with sources; move before Shopify removes it.
  collectionCreate: `mutation($input: CollectionInput!) { collectionCreate(input: $input) { collection { id } userErrors { field message } } }`,
  publish: `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`,
  productMedia: `query($id: ID!) { product(id: $id) { id media(first: 10) { nodes { id status } } } }`,
  addMedia: `mutation($product: ProductUpdateInput!, $media: [CreateMediaInput!]) { productUpdate(product: $product, media: $media) { product { id } userErrors { field message } } }`,
};

export async function loadLook({ api, look, state, dryRun = false }) {
  const c = {};
  const count = (k) => { c[k] = (c[k] ?? 0) + 1; };
  let onlineStore = null;
  if (!dryRun) {
    if (!(await api.gql(Q.password)).onlineStore.passwordProtection.enabled) throw new Error('the store password is off: turn it on before this run');
    onlineStore = (await api.gql(Q.publications)).publications.nodes.find((n) => n.name === 'Online Store')?.id ?? null;
    if (!onlineStore) throw new Error('the store has no Online Store sales channel');
  }
  const publish = async (key, id) => {
    const pub = (await api.gql(Q.publish, { id, input: [{ publicationId: onlineStore }] })).publishablePublish;
    if (pub.userErrors?.length) { state.error('publish', key, errorCodes(pub.userErrors)); count('collections: publish failed (run again)'); return false; }
    state.set(key, { id, published: true });
    return true;
  };
  // Shopify matches tags without regard to case, and may give the condition back trimmed or re-cased.
  const norm = (x) => String(x ?? '').trim().toLowerCase();
  const ours = (found, col) => found.ruleSet && !found.ruleSet.appliedDisjunctively && found.ruleSet.rules?.length === 1
    && norm(found.ruleSet.rules[0].column) === 'tag' && norm(found.ruleSet.rules[0].relation) === 'equals' && norm(found.ruleSet.rules[0].condition) === norm(col.title);
  for (const col of look.categories) {
    const k = `collection:${col.handle}`;
    const saved = state.get(k);
    if (saved?.published) { count('collections: already made'); continue; }
    if (dryRun) { count(saved ? 'collections: would publish (made by an earlier run)' : 'collections: would make'); continue; }
    if (saved) { if (await publish(k, saved.id)) count('collections: published (made by an earlier run)'); continue; }
    const found = (await api.gql(Q.collectionByHandle, { h: col.handle })).collectionByIdentifier;
    if (found && !ours(found, col)) { count('collections: handle taken by another collection (left as is)'); continue; }
    if (found) { if (await publish(k, found.id)) count('collections: already in the store'); continue; }
    const r = (await api.gql(Q.collectionCreate, { input: collectionInput(col) }, { retryServerErrors: false })).collectionCreate;
    if (r.userErrors?.length || !r.collection) { count('collections: failed'); state.error('collection', col.handle, errorCodes(r.userErrors)); continue; }
    state.set(k, { id: r.collection.id, published: false });
    if (await publish(k, r.collection.id)) count('collections: made');
  }
  for (const [handle, photo] of look.photos) {
    const product = state.get(`product:${handle}`);
    if (!product?.id) { count('pictures: product not made yet (run products.mjs first)'); continue; }
    const k = `picture:${handle}`;
    const saved = state.get(k);
    if (saved?.ready) { count('pictures: already added'); continue; }
    if (dryRun) { count(saved ? 'pictures: would check (added by an earlier run)' : 'pictures: would add'); continue; }
    // Shopify fetches a picture after the call, so a run reads the product's pictures first: one added before (by this
    // script, or by a run that stopped before saving) is checked, never added again.
    const has = (await api.gql(Q.productMedia, { id: product.id })).product;
    if (!has) { count('pictures: product not in the store'); continue; }
    const nodes = has.media.nodes;
    if (nodes.some((m) => m.status === 'READY')) { state.set(k, { ready: true }); count(saved ? 'pictures: already added' : 'pictures: already there'); continue; }
    if (nodes.length && nodes.every((m) => m.status === 'FAILED')) { count('pictures: Shopify could not load it (send back the output)'); continue; }
    if (nodes.length) { state.set(k, { ready: false }); count('pictures: still loading (run again in a minute)'); continue; }
    const r = (await api.gql(Q.addMedia, { product: { id: product.id }, media: [{ originalSource: photo.url, mediaContentType: 'IMAGE', alt: photo.alt }] }, { retryServerErrors: false })).productUpdate;
    if (r.userErrors?.length || !r.product) { count('pictures: failed'); state.error('picture', handle, errorCodes(r.userErrors)); continue; }
    state.set(k, { ready: false });
    count('pictures: added');
  }
  return c;
}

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
  if (!store || !stateDir) { console.error('usage: catalog-look.mjs --store <name> --state <dir> [options]'); process.exit(2); }
  const dryRun = process.argv.includes('--dry-run');
  if (store !== TEST_STORE && !dryRun && arg('--confirm-store') !== store) { console.error(`writing to ${store}: type its name again with --confirm-store`); process.exit(2); }
  const base = arg('--image-base', DEFAULT_IMAGE_BASE);
  if (!/^https:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(base) || base.endsWith('/')) { console.error('--image-base must be an https address with no / at the end'); process.exit(2); }
  const server = await import(pathToFileURL(join(process.cwd(), 'dist-products', 'entry-server.js')).href);
  const look = siteLook(server.site, server.shopHandles(), base);
  const { client } = await import('./shopify.mjs');
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const token = dryRun && !arg('--token-file') && !process.env.SHOPIFY_ADMIN_TOKEN ? '' : await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const api = client({ store, token, log: console.log });
  const r = await loadLook({ api, look, state: stateStore(stateDir), dryRun });
  console.log(`categories in the site: ${look.categories.length}`);
  console.log(`products with a picture on the site: ${look.photos.size}`);
  for (const [k, v] of Object.entries(r).sort()) console.log(`${k}: ${v}`);
}
