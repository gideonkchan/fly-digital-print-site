// node --test scripts/migrate/authorize.test.mjs (a fake Shopify and a local callback only; no network to Shopify)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildAuthorizeUrl, verifyHmac, checkCallback, exchangeCode, authorize, SCOPES } from './authorize.mjs';
import { readTokenFile, resolveToken } from './token.mjs';

const SECRET = 'made-up-secret';
const sign = (params) => {
  const msg = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return crypto.createHmac('sha256', SECRET).update(msg).digest('hex');
};
const signed = (params) => ({ ...params, hmac: sign(params) });

test('authorize link: store, client id, all 16 scopes, exact redirect, state', () => {
  const u = new URL(buildAuthorizeUrl({ store: 'shop-x', clientId: 'cid', redirectUri: 'http://localhost:3456/callback', state: 'st' }));
  assert.equal(u.origin + u.pathname, 'https://shop-x.myshopify.com/admin/oauth/authorize');
  assert.equal(u.searchParams.get('client_id'), 'cid');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:3456/callback');
  assert.equal(u.searchParams.get('state'), 'st');
  assert.equal(u.searchParams.get('scope').split(',').length, 16);
  assert.ok(SCOPES.includes('read_all_orders'));
});

test('hmac: right one passes; changed parameter, missing or wrong secret fail', () => {
  const q = signed({ code: 'c1', shop: 'shop-x.myshopify.com', state: 's', timestamp: '1' });
  assert.equal(verifyHmac(q, SECRET), true);
  assert.equal(verifyHmac({ ...q, code: 'c2' }, SECRET), false);
  assert.equal(verifyHmac(q, 'other'), false);
  const { hmac, ...noHmac } = q;
  assert.equal(verifyHmac(noHmac, SECRET), false);
  assert.equal(verifyHmac({ ...q, hmac: 'short' }, SECRET), false);
});

test('callback checks: state, store, signature, code, refusal', () => {
  const base = { code: 'c1', shop: 'shop-x.myshopify.com', state: 's1', timestamp: '1' };
  const ok = { store: 'shop-x', state: 's1', clientSecret: SECRET };
  assert.equal(checkCallback({ ...ok, query: signed(base) }), 'c1');
  assert.throws(() => checkCallback({ ...ok, state: 'other', query: signed(base) }), /state/);
  assert.throws(() => checkCallback({ ...ok, store: 'shop-y', query: signed(base) }), /another store/);
  assert.throws(() => checkCallback({ ...ok, query: { ...signed(base), code: 'tampered' } }), /signature/);
  assert.throws(() => checkCallback({ ...ok, query: signed({ ...base, code: '' }) }), /no code/);
  assert.throws(() => checkCallback({ ...ok, query: { error: 'access_denied', state: 's1' } }), /refused/);
});

test('code exchange: error shows only status and code; no token in the message', async () => {
  const bad = async () => ({ ok: false, status: 400, json: async () => ({ error: 'invalid_request', secret: 'SHOULD-NOT-SHOW' }) });
  await assert.rejects(exchangeCode({ store: 's', clientId: 'a', clientSecret: 'b', code: 'c', fetchImpl: bad }), (e) => /HTTP 400 \(invalid_request\)/.test(e.message) && !/SHOULD-NOT-SHOW/.test(e.message));
});

async function runAuthorize({ scope, expiresIn, port = 0 }) {
  const logs = [];
  const written = {};
  let sentBody;
  const fetchImpl = async (_url, init) => { sentBody = init.body.toString(); return { ok: true, status: 200, json: async () => ({ access_token: 'tok-123', scope, ...(expiresIn ? { expires_in: expiresIn } : {}) }) }; };
  const p = authorize({
    store: 'shop-x', clientId: 'cid', clientSecret: SECRET, out: '/tmp/none/token.json', port, timeoutMs: 5000, fetchImpl, state: 'st1',
    log: (l) => logs.push(l), mkdirSync: () => {}, writeFileSync: (f, d, o) => { written.file = f; written.data = JSON.parse(d); written.mode = o.mode; },
  });
  // wait for the link to be printed, then play Shopify's redirect to the local callback
  while (!logs.some((l) => l.startsWith('Waiting'))) await new Promise((r) => setTimeout(r, 10));
  const redirect = logs.find((l) => l.startsWith('Waiting')).match(/(http:\/\/localhost:\d+\/callback)/)[1];
  const q = new URLSearchParams(signed({ code: 'code-9', shop: 'shop-x.myshopify.com', state: 'st1', timestamp: '1' }));
  const res = await fetch(`${redirect}?${q}`);
  assert.equal(res.status, 200);
  const result = await p;
  return { result, logs, written, sentBody };
}

test('authorize: local callback, token saved 0600, token never logged, all scopes granted', async () => {
  const { result, logs, written, sentBody } = await runAuthorize({ scope: SCOPES.join(',') });
  assert.equal(result.ok, true);
  assert.equal(written.data.token, 'tok-123');
  assert.equal(written.data.store, 'shop-x');
  assert.equal(written.mode, 0o600);
  assert.ok(!logs.join('\n').includes('tok-123'));
  assert.ok(!logs.join('\n').includes(SECRET));
  assert.match(sentBody, /code=code-9/);
});

test('authorize: a missing scope is reported and the run is not ok', async () => {
  const { result, logs } = await runAuthorize({ scope: SCOPES.filter((s) => s !== 'read_all_orders').join(',') });
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['read_all_orders']);
  assert.ok(logs.some((l) => l.startsWith('NOT GRANTED: read_all_orders')));
});

test('authorize: an expiring token records its end time', async () => {
  const { result, written } = await runAuthorize({ scope: SCOPES.join(','), expiresIn: 3600 });
  assert.equal(result.expiring, true);
  assert.ok(Date.parse(written.data.expires_at) > Date.now());
});

test('token: file beats env beats client credentials; wrong store and expired are refused', async () => {
  const file = (o) => () => JSON.stringify({ store: 'shop-x', token: 'from-file', ...o });
  const getToken = async () => ({ token: 'from-credentials' });
  assert.equal(await resolveToken({ store: 'shop-x', tokenFile: 'f', env: { SHOPIFY_ADMIN_TOKEN: 'from-env' }, getToken, readFileSync: file({}) }), 'from-file');
  assert.equal(await resolveToken({ store: 'shop-x', env: { SHOPIFY_ADMIN_TOKEN: 'from-env' }, getToken }), 'from-env');
  assert.equal(await resolveToken({ store: 'shop-x', env: {}, getToken }), 'from-credentials');
  assert.throws(() => readTokenFile('f', 'shop-y', file({})), /another store/);
  assert.throws(() => readTokenFile('f', 'shop-x', file({ expires_at: '2000-01-01T00:00:00Z' })), /expired/);
  assert.throws(() => readTokenFile('f', 'shop-x', () => 'not json'), /JSON/);
  assert.throws(() => readTokenFile('f', 'shop-x', () => JSON.stringify({ store: 'shop-x' })), /no token/);
});

test('authorize: a forged request is ignored and the real callback still works; a repeated parameter is refused', async () => {
  const logs = [];
  let sentBody;
  const fetchImpl = async (_u, init) => { sentBody = init.body.toString(); return { ok: true, status: 200, json: async () => ({ access_token: 'tok-9', scope: SCOPES.join(',') }) }; };
  const p = authorize({ store: 'shop-x', clientId: 'cid', clientSecret: SECRET, out: '/tmp/none/t.json', port: 0, timeoutMs: 5000, fetchImpl, state: 'st2',
    log: (l) => logs.push(l), mkdirSync: () => {}, writeFileSync: () => {} });
  while (!logs.some((l) => l.startsWith('Waiting'))) await new Promise((r) => setTimeout(r, 10));
  const redirect = logs.find((l) => l.startsWith('Waiting')).match(/(http:\/\/localhost:\d+\/callback)/)[1];
  assert.equal((await fetch(`${redirect}?x=1`)).status, 400);
  const dup = new URLSearchParams(signed({ code: 'c', shop: 'shop-x.myshopify.com', state: 'st2', timestamp: '1' }));
  dup.append('code', 'other');
  assert.equal((await fetch(`${redirect}?${dup}`)).status, 400);
  assert.equal(sentBody, undefined, 'no token request for a forged or repeated-parameter callback');
  const good = new URLSearchParams(signed({ code: 'code-7', shop: 'shop-x.myshopify.com', state: 'st2', timestamp: '1' }));
  assert.equal((await fetch(`${redirect}?${good}`)).status, 200);
  assert.equal((await p).ok, true);
  assert.ok(logs.some((l) => l.startsWith('Ignored a request')));
});

test('authorize: Shopify refusal ends the run; no callback before the timeout ends it too', async () => {
  const run = async (timeoutMs, act) => {
    const logs = [];
    const p = authorize({ store: 'shop-x', clientId: 'cid', clientSecret: SECRET, out: '/tmp/none/t.json', port: 0, timeoutMs, state: 'st3', log: (l) => logs.push(l), mkdirSync: () => {}, writeFileSync: () => {} });
    const settled = p.then(() => 'resolved', (e) => e.message);
    if (act) {
      while (!logs.some((l) => l.startsWith('Waiting'))) await new Promise((r) => setTimeout(r, 10));
      await act(logs.find((l) => l.startsWith('Waiting')).match(/(http:\/\/localhost:\d+\/callback)/)[1]);
    }
    return settled;
  };
  assert.match(await run(5000, (url) => fetch(`${url}?error=access_denied&state=st3`)), /Shopify refused the install: access_denied/);
  assert.match(await run(150), /timeout/);
});

test('missingScopes: a write scope that is granted covers its read scope', async () => {
  const { missingScopes } = await import('./authorize.mjs');
  assert.deepEqual(missingScopes(['read_orders', 'write_orders', 'read_all_orders'], ['write_orders']), ['read_all_orders']);
  assert.deepEqual(missingScopes(['read_orders', 'write_orders'], []), ['read_orders', 'write_orders']);
  assert.deepEqual(missingScopes(['write_orders'], ['read_orders']), ['write_orders']);
});
