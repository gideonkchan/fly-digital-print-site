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
