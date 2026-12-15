// node --test scripts/migrate/catalog-look.test.mjs (made-up data and a small fake Shopify; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { client } from './shopify.mjs';
import { stateStore } from './load.mjs';
import { siteLook, collectionInput, loadLook } from './catalog-look.mjs';

const a = { title: 'Matte Banner', text: 'Item 101-1001' };
const b = { title: 'Mesh Banner', text: 'Item 101-1002', photo: { src: '/images/mesh.jpg', alt: 'Mesh banner on a fence' } };
const a2 = { title: 'Matte Banner', text: 'Item 101-1001' };
const c = { title: 'Odd One', text: 'Item 9' };
const site = { pages: [
  { path: 'banners', role: 'detail', title: 'Banners', description: 'Banners <big> & small', sections: [
    { kind: 'menu', photo: { src: '/images/banner.jpg', alt: 'A banner' }, groups: [{ title: 'Vinyl', items: [a, b] }] },
  ] },
  { path: 'other', role: 'detail', title: 'Paper & Other', sections: [
    { kind: 'menu', photo: { src: 'https://elsewhere.example/x.jpg', alt: 'outside' }, groups: [{ title: 'More', items: [a2, c] }] },
  ] },
  { path: 'policy', role: 'detail', title: 'Policy', sections: [{ kind: 'text' }] },
  { path: '', role: 'home', title: 'Home', sections: [] },
] };
const handles = new Map([[a, 'matte-banner'], [a2, 'matte-banner'], [b, 'mesh-banner'], [c, 'odd-one']]);
const BASE = 'https://files.example/site';

test('siteLook: one collection per category page that lists products, a picture per product from the site only', () => {
  const look = siteLook(site, handles, BASE);
  assert.deepEqual(look.categories.map((x) => [x.handle, x.title]), [['banners', 'Banners'], ['other', 'Paper & Other']]);
  assert.deepEqual(look.categories[0].cover, { url: `${BASE}/images/banner.jpg`, alt: 'A banner' });
  assert.equal(look.categories[1].cover, null, 'an outside address is never sent');
  assert.deepEqual(look.photos.get('mesh-banner'), { url: `${BASE}/images/mesh.jpg`, alt: 'Mesh banner on a fence' }, 'its own picture first');
  assert.deepEqual(look.photos.get('matte-banner'), { url: `${BASE}/images/banner.jpg`, alt: 'A banner' }, 'else its section picture');
  assert.equal(look.photos.has('odd-one'), false);
});

test('siteLook refuses an item with no handle', () => {
  assert.throws(() => siteLook(site, new Map([[a, 'x']]), BASE), /no handle/);
});

test('collectionInput: filled by the category tag, description escaped', () => {
  const look = siteLook(site, handles, BASE);
  const i = collectionInput(look.categories[0]);
  assert.equal(i.handle, 'banners');
  assert.equal(i.descriptionHtml, '<p>Banners &lt;big&gt; &amp; small</p>');
  assert.deepEqual(i.image, { src: `${BASE}/images/banner.jpg`, altText: 'A banner' });
  assert.deepEqual(i.ruleSet, { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'Banners' }] });
  const j = collectionInput(look.categories[1]);
  assert.equal('image' in j, false);
  assert.equal('descriptionHtml' in j, false);
  assert.equal(j.ruleSet.rules[0].condition, 'Paper & Other');
});

function fake({ failCollection = null, failMedia = null, existingCollection = null, withMedia = [] } = {}) {
  const S = { collections: new Map(), published: [], media: new Map(withMedia.map((id) => [id, ['m']])), creates: 0, mediaAdds: 0 };
  if (existingCollection) S.collections.set(existingCollection, 'gid://collection/old');
  const fetchImpl = async (_url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    let data;
    if (query.includes('publications(')) data = { publications: { nodes: [{ id: 'gid://pub/1', name: 'Online Store' }] } };
    else if (query.includes('collectionByIdentifier')) data = { collectionByIdentifier: S.collections.has(v.h) ? { id: S.collections.get(v.h) } : null };
    else if (query.includes('collectionCreate(')) {
      S.creates++;
      if (v.input.handle === failCollection) data = { collectionCreate: { collection: null, userErrors: [{ field: ['title'], message: 'secret value' }] } };
      else { const id = `gid://collection/${S.collections.size + 1}`; S.collections.set(v.input.handle, id); S.lastInput = v.input; data = { collectionCreate: { collection: { id }, userErrors: [] } }; }
    } else if (query.includes('publishablePublish(')) { S.published.push(v.id); data = { publishablePublish: { userErrors: [] } }; }
    else if (query.includes('product(id:')) data = { product: v.id === 'gid://product/gone' ? null : { id: v.id, media: { nodes: (S.media.get(v.id) ?? []).map((m) => ({ id: m })) } } };
    else if (query.includes('productUpdate(')) {
      S.mediaAdds++;
      if (v.product.id === failMedia) data = { productUpdate: { product: null, userErrors: [{ field: ['media'], message: 'secret value' }] } };
      else { S.media.set(v.product.id, [v.media[0].originalSource]); data = { productUpdate: { product: { id: v.product.id }, userErrors: [] } }; }
    } else throw new Error('unexpected query');
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  return { S, fetchImpl };
}
const mkState = (products = {}) => {
  const state = stateStore(mkdtempSync(join(tmpdir(), 'look-')));
  for (const [h, id] of Object.entries(products)) state.set(`product:${h}`, { id, status: 'DRAFT', published: true });
  return state;
};
const api = (f) => client({ store: 'midas-print-test', token: 't', fetchImpl: f.fetchImpl });

test('loadLook dry run: counts only, no calls', async () => {
  const f = fake();
  const look = siteLook(site, handles, BASE);
  const r = await loadLook({ api: api(f), look, state: mkState({ 'matte-banner': 'gid://product/1' }), dryRun: true });
  assert.deepEqual(r, { 'collections: would make': 2, 'pictures: would add': 1, 'pictures: product not made yet (run products.mjs first)': 1 });
  assert.equal(f.S.creates + f.S.mediaAdds, 0);
});

test('loadLook: makes and publishes the collections, adds pictures once, and a second run changes nothing', async () => {
  const f = fake();
  const look = siteLook(site, handles, BASE);
  const state = mkState({ 'matte-banner': 'gid://product/1', 'mesh-banner': 'gid://product/2' });
  const r = await loadLook({ api: api(f), look, state });
  assert.deepEqual(r, { 'collections: made': 2, 'pictures: added': 2 });
  assert.equal(f.S.published.length, 2);
  assert.equal(f.S.media.get('gid://product/2')[0], `${BASE}/images/mesh.jpg`);
  const again = await loadLook({ api: api(f), look, state });
  assert.deepEqual(again, { 'collections: already made': 2, 'pictures: already added': 2 });
  assert.equal(f.S.creates, 2);
  assert.equal(f.S.mediaAdds, 2);
});

test('loadLook: a collection already in the store is published, not made again; a product with a picture keeps it', async () => {
  const f = fake({ existingCollection: 'banners', withMedia: ['gid://product/1'] });
  const look = siteLook(site, handles, BASE);
  const r = await loadLook({ api: api(f), look, state: mkState({ 'matte-banner': 'gid://product/1', 'mesh-banner': 'gid://product/gone' }) });
  assert.deepEqual(r, { 'collections: already in the store': 1, 'collections: made': 1, 'pictures: already there': 1, 'pictures: product not in the store': 1 });
  assert.equal(f.S.creates, 1);
  assert.equal(f.S.mediaAdds, 0);
});

test('loadLook: failures are counted and run again later, with no error text printed', async () => {
  const f = fake({ failCollection: 'other', failMedia: 'gid://product/2' });
  const look = siteLook(site, handles, BASE);
  const state = mkState({ 'matte-banner': 'gid://product/1', 'mesh-banner': 'gid://product/2' });
  const r = await loadLook({ api: api(f), look, state });
  assert.deepEqual(r, { 'collections: made': 1, 'collections: failed': 1, 'pictures: added': 1, 'pictures: failed': 1 });
  assert.equal(JSON.stringify(r).includes('secret'), false);
  assert.equal(state.get('collection:other'), undefined);
  assert.equal(state.get('picture:mesh-banner'), undefined);
});

const cli = (...args) => spawnSync(process.execPath, ['scripts/migrate/catalog-look.mjs', ...args], { encoding: 'utf8' });

test('CLI: a real store needs its name typed again; a bad --image-base and a flag with no value are usage errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'look-cli-'));
  let r = cli('--store', 'jk8019-7e', '--state', dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--confirm-store/);
  r = cli('--store', 'midas-print-test', '--state', dir, '--image-base', 'http://plain.example', '--dry-run');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--image-base/);
  r = cli('--store', 'midas-print-test', '--state', dir, '--dry-run', '--image-base');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /needs a value/);
});
