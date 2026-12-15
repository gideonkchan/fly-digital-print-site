// node --test scripts/migrate/catalog-look.test.mjs (made-up data and a small fake Shopify; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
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

function fake({ failCollection = null, failMedia = null, existingCollection = null, foreignCollection = null, withMedia = [], failedMedia = [], password = true, failPublish = 0 } = {}) {
  const S = { collections: new Map(), published: [], media: new Map([...withMedia.map((id) => [id, ['READY']]), ...failedMedia.map((id) => [id, ['FAILED']])]), creates: 0, mediaAdds: 0, failPublish };
  const ruleFor = (title) => ({ appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: title }] });
  if (existingCollection) S.collections.set(existingCollection, { id: 'gid://collection/old', ruleSet: ruleFor('Banners') });
  if (foreignCollection) S.collections.set(foreignCollection, { id: 'gid://collection/hand', ruleSet: null });
  const fetchImpl = async (_url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    let data;
    if (query.includes('onlineStore')) data = { onlineStore: { passwordProtection: { enabled: password } } };
    else if (query.includes('publications(')) data = { publications: { nodes: [{ id: 'gid://pub/1', name: 'Online Store' }] } };
    else if (query.includes('collectionByIdentifier')) data = { collectionByIdentifier: S.collections.get(v.h) ?? null };
    else if (query.includes('collectionCreate(')) {
      S.creates++;
      if (v.input.handle === failCollection) data = { collectionCreate: { collection: null, userErrors: [{ field: ['title'], message: 'secret value' }] } };
      else { const id = `gid://collection/${S.collections.size + 1}`; S.collections.set(v.input.handle, { id, ruleSet: v.input.ruleSet }); S.lastInput = v.input; data = { collectionCreate: { collection: { id }, userErrors: [] } }; }
    } else if (query.includes('publishablePublish(')) { if (S.failPublish > 0) { S.failPublish--; data = { publishablePublish: { userErrors: [{ field: ['id'], message: 'secret value' }] } }; } else { S.published.push(v.id); data = { publishablePublish: { userErrors: [] } }; } }
    else if (query.includes('product(id:')) data = { product: v.id === 'gid://product/gone' ? null : { id: v.id, media: { nodes: (S.media.get(v.id) ?? []).map((m) => ({ id: 'gid://media/1', status: m })) } } };
    else if (query.includes('productUpdate(')) {
      S.mediaAdds++;
      if (v.product.id === failMedia) data = { productUpdate: { product: null, userErrors: [{ field: ['media'], message: 'secret value' }] } };
      else { S.media.set(v.product.id, ['UPLOADED']); S.lastMedia = v.media[0]; data = { productUpdate: { product: { id: v.product.id }, userErrors: [] } }; }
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
  assert.deepEqual(f.S.lastMedia, { originalSource: `${BASE}/images/mesh.jpg`, mediaContentType: 'IMAGE', alt: 'Mesh banner on a fence' });
  const loading = await loadLook({ api: api(f), look, state });
  assert.deepEqual(loading, { 'collections: already made': 2, 'pictures: still loading (run again in a minute)': 2 }, 'Shopify has not fetched them yet');
  for (const id of f.S.media.keys()) f.S.media.set(id, ['READY']);
  const again = await loadLook({ api: api(f), look, state });
  assert.deepEqual(again, { 'collections: already made': 2, 'pictures: already added': 2 });
  const dry = await loadLook({ api: api(f), look, state, dryRun: true });
  assert.deepEqual(dry, { 'collections: already made': 2, 'pictures: already added': 2 }, 'a practice run after a real run reads the saved list');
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

test('loadLook: the error log keeps no error text', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'look-err-'));
  const state = stateStore(dir);
  state.set('product:mesh-banner', { id: 'gid://product/2', status: 'DRAFT', published: true });
  const f = fake({ failCollection: 'other', failMedia: 'gid://product/2', failPublish: 1 });
  const r = await loadLook({ api: api(f), look: siteLook(site, handles, BASE), state });
  assert.equal(r['collections: publish failed (run again)'], 1);
  assert.equal(readFileSync(join(dir, 'errors.jsonl'), 'utf8').includes('secret'), false);
});

test('loadLook: a collection made but not yet published is published on the next run, not made again', async () => {
  const f = fake({ failPublish: 1 });
  const look = siteLook(site, handles, BASE);
  const state = mkState();
  const r1 = await loadLook({ api: api(f), look, state });
  assert.deepEqual(r1, { 'collections: made': 1, 'collections: publish failed (run again)': 1, 'pictures: product not made yet (run products.mjs first)': 2 });
  const r2 = await loadLook({ api: api(f), look, state });
  assert.deepEqual(r2, { 'collections: already made': 1, 'collections: published (made by an earlier run)': 1, 'pictures: product not made yet (run products.mjs first)': 2 });
  assert.equal(f.S.creates, 2);
});

test('loadLook: stops before any write when the store password is off', async () => {
  const f = fake({ password: false });
  await assert.rejects(loadLook({ api: api(f), look: siteLook(site, handles, BASE), state: mkState() }), /password is off/);
  assert.equal(f.S.creates, 0);
});

test('loadLook: a hand-made collection on the same handle is left untouched; a picture Shopify could not load is reported, not added again', async () => {
  const f = fake({ foreignCollection: 'banners', failedMedia: ['gid://product/1'] });
  const r = await loadLook({ api: api(f), look: siteLook(site, handles, BASE), state: mkState({ 'matte-banner': 'gid://product/1' }) });
  assert.deepEqual(r, { 'collections: handle taken by another collection (left as is)': 1, 'collections: made': 1, 'pictures: Shopify could not load it (send back the output)': 1, 'pictures: product not made yet (run products.mjs first)': 1 });
  assert.equal(f.S.published.includes('gid://collection/hand'), false);
  assert.equal(f.S.mediaAdds, 0);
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

test('loadLook: a picture Shopify fails to fetch after the run is reported on the next run, never added again', async () => {
  const f = fake();
  const look = siteLook(site, handles, BASE);
  const state = mkState({ 'mesh-banner': 'gid://product/2', 'matte-banner': 'gid://product/1' });
  await loadLook({ api: api(f), look, state });
  f.S.media.set('gid://product/2', ['FAILED']);
  f.S.media.set('gid://product/1', ['FAILED', 'READY']);
  const r = await loadLook({ api: api(f), look, state });
  assert.deepEqual(r, { 'collections: already made': 2, 'pictures: Shopify could not load it (send back the output)': 1, 'pictures: already added': 1 });
  assert.equal(f.S.mediaAdds, 2);
  assert.deepEqual(state.get('picture:matte-banner'), { k: 'picture:matte-banner', ready: true });
});

test('loadLook: our own collection found after a crash is adopted even if Shopify re-cased the tag, and saved as published', async () => {
  const f = fake();
  f.S.collections.set('banners', { id: 'gid://collection/9', ruleSet: { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: ' banners ' }] } });
  const state = mkState();
  const r = await loadLook({ api: api(f), look: siteLook(site, handles, BASE), state });
  assert.equal(r['collections: already in the store'], 1);
  assert.equal(state.get('collection:banners').published, true);
  const dry = await loadLook({ api: api(f), look: siteLook(site, handles, BASE), state: (() => { const st = mkState(); st.set('collection:banners', { id: 'x', published: false }); return st; })(), dryRun: true });
  assert.equal(dry['collections: would publish (made by an earlier run)'], 1);
});
