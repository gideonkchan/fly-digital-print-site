// One-time sign-in of the migration app on the shop's own store, for a store OUTSIDE the app's Shopify organization
// (client credentials work only inside one organization; design §4, "Whose store, and which app"). It runs the
// authorization code grant, needs the owner's PC only, and saves the token to a file on that PC. It never prints a token.
//
//   node scripts/migrate/authorize.mjs --store <name> --out <token file> [--port 3456] [--timeout-minutes 10]
// Write the token file OUTSIDE the checkout (for example %USERPROFILE%\fly-migration\state\<store>.token.json); *.token.json is also git-ignored.
// Env: SHOPIFY_DEV_CLIENT_ID, SHOPIFY_DEV_CLIENT_SECRET (the app's). Before it runs:
//   - the app is installed on the store through its custom-distribution install link (the store owner installs it);
//   - http://localhost:<port>/callback is in the app version's "Allowed redirection URL(s)";
//   - this PC's public IP is on the app's allowlist (outside-organization installs, Dev Dashboard).
// It opens nothing itself: it prints a link, the owner opens it signed in as the store's owner or a collaborator
// allowed to approve, and Shopify sends the browser back to localhost.
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCOPES = [
  'read_customers', 'write_customers', 'read_orders', 'write_orders', 'read_all_orders', 'read_companies',
  'write_companies', 'read_store_credit_accounts', 'read_store_credit_account_transactions',
  'write_store_credit_account_transactions', 'read_locations', 'read_payment_terms',
  'read_products', 'write_products', 'read_publications', 'write_publications',
];

export function buildAuthorizeUrl({ store, clientId, scopes = SCOPES, redirectUri, state }) {
  const u = new URL(`https://${store}.myshopify.com/admin/oauth/authorize`);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('scope', scopes.join(','));
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

// Shopify signs the callback: sha256 HMAC (hex) of the other parameters, sorted, as key=value joined by &.
export function verifyHmac(query, secret) {
  const { hmac, ...rest } = Object.fromEntries(query instanceof URLSearchParams ? query : Object.entries(query));
  if (typeof hmac !== 'string') return false;
  const message = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join('&');
  const want = crypto.createHmac('sha256', secret).update(message).digest('hex');
  const a = Buffer.from(want);
  const b = Buffer.from(hmac);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Returns the code, or throws with a reason that holds no code, token or secret.
export function checkCallback({ query, state, store, clientSecret }) {
  if (query instanceof URLSearchParams) {
    const keys = [...query.keys()];
    if (new Set(keys).size !== keys.length) throw new Error('callback repeats a parameter');
  }
  const q = Object.fromEntries(query instanceof URLSearchParams ? query : Object.entries(query));
  if (q.error) throw new Error(`Shopify refused the install: ${String(q.error).slice(0, 60)}`);
  if (q.state !== state) throw new Error('callback state does not match (not from this run)');
  if (q.shop !== `${store}.myshopify.com`) throw new Error('callback is for another store');
  if (!verifyHmac(q, clientSecret)) throw new Error('callback signature is wrong');
  if (!q.code) throw new Error('callback had no code');
  return q.code;
}

export async function exchangeCode({ store, clientId, clientSecret, code, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://${store}.myshopify.com/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code }),
  });
  if (!res.ok) {
    let err = '';
    try { err = (await res.json()).error ?? ''; } catch { err = ''; }
    throw new Error(`token request refused: HTTP ${res.status}${err ? ` (${err})` : ''}`);
  }
  const body = await res.json();
  if (!body.access_token) throw new Error('token response had no access_token');
  return body;
}

// Waits for Shopify's one valid callback on localhost. A request that is not Shopify's reply (a stray browser call, a
// forged one) is answered 400 and ignored; Shopify's own refusal (?error=) ends the run. Listens on 127.0.0.1 and,
// where it exists, ::1, because "localhost" can resolve to either on Windows.
function waitForCallback({ port, timeoutMs, onListening, validate, log = () => {} }) {
  return new Promise((resolve, reject) => {
    const servers = [];
    const finish = (fn, value) => { clearTimeout(timer); servers.forEach((sv) => { sv.close(); sv.closeAllConnections?.(); }); fn(value); };
    const handler = (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/callback') { res.writeHead(404).end('Not found'); return; }
      if (url.searchParams.has('error')) {
        res.writeHead(400, { 'content-type': 'text/plain' }).end('Shopify refused the install. Go back to the PowerShell window.');
        finish(reject, new Error(`Shopify refused the install: ${String(url.searchParams.get('error')).slice(0, 60)}`));
        return;
      }
      try {
        const value = validate(url.searchParams);
        res.writeHead(200, { 'content-type': 'text/plain' }).end('Received. You can close this tab and go back to the PowerShell window.');
        finish(resolve, value);
      } catch (e) {
        res.writeHead(400, { 'content-type': 'text/plain' }).end('Not accepted.');
        log(`Ignored a request that was not Shopify's reply (${e.message}). Still waiting.`);
      }
    };
    const timer = setTimeout(() => finish(reject, new Error('no callback before the timeout')), timeoutMs);
    const v4 = http.createServer(handler);
    servers.push(v4);
    v4.on('error', (e) => finish(reject, new Error(`could not listen on port ${port}: ${e.code ?? 'error'}`)));
    v4.listen(port, '127.0.0.1', () => {
      const actual = v4.address().port;
      const v6 = http.createServer(handler);
      v6.on('error', () => {}); // no IPv6 loopback here, or the port is taken there: IPv4 alone is enough
      servers.push(v6); // close() on one that never started listening is safe
      v6.listen(actual, '::1');
      onListening(actual);
    });
  });
}

export async function authorize({ store, clientId, clientSecret, out, port = 3456, timeoutMs = 10 * 60 * 1000, scopes = SCOPES,
  fetchImpl = fetch, log = console.log, writeFileSync = fs.writeFileSync, mkdirSync = fs.mkdirSync, state = crypto.randomBytes(16).toString('hex') }) {
  if (!store || !clientId || !clientSecret || !out) throw new Error('store, client id, client secret and out are required');
  let redirectUri;
  const code = await waitForCallback({
    port, timeoutMs, log,
    validate: (q) => checkCallback({ query: q, state, store, clientSecret }),
    onListening: (p) => {
      redirectUri = `http://localhost:${p}/callback`;
      log(`Open this link in the browser, signed in to Shopify as the store's owner (or a collaborator allowed to approve):`);
      log(buildAuthorizeUrl({ store, clientId, scopes, redirectUri, state }));
      log(`Waiting for Shopify to send the browser back to ${redirectUri} ...`);
    },
  });
  const body = await exchangeCode({ store, clientId, clientSecret, code, fetchImpl });
  const granted = String(body.scope ?? '').split(',').filter(Boolean);
  const missing = missingScopes(scopes, granted);
  const record = {
    store, token: body.access_token, scope: granted.join(','), saved_at: new Date().toISOString(),
    ...(body.expires_in ? { expires_at: new Date(Date.now() + Number(body.expires_in) * 1000).toISOString() } : {}),
    ...(body.refresh_token ? { refresh_token: body.refresh_token } : {}),
  };
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(record), { mode: 0o600 });
  log(`Saved a token for ${store} (${granted.length} scopes) to the file you named.`);
  log(record.expires_at ? `It expires at ${record.expires_at}.` : 'It has no expiry date.');
  if (missing.length) log(`NOT GRANTED: ${missing.join(', ')}`);
  return { ok: missing.length === 0, granted, missing, expiring: Boolean(record.expires_at) };
}

// Shopify reports only the write scope when it grants a write_X scope (write_X includes read_X), so a read_X
// that is not listed is still granted when write_X is.
export function missingScopes(wanted, granted) {
  return wanted.filter((s) => !granted.includes(s) && !(s.startsWith('read_') && granted.includes(`write_${s.slice(5)}`)));
}

function arg(name) {
  const i = process.argv.indexOf(name);
  const v = i > 0 ? process.argv[i + 1] : undefined;
  return v && !v.startsWith('--') ? v : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = arg('--store');
  const out = arg('--out');
  if (!store || !out) { console.error('usage: authorize.mjs --store <name> --out <token file> [--port 3456] [--timeout-minutes 10]'); process.exit(2); }
  try {
    const { ok } = await authorize({
      store, out, clientId: process.env.SHOPIFY_DEV_CLIENT_ID, clientSecret: process.env.SHOPIFY_DEV_CLIENT_SECRET,
      port: Number(arg('--port') ?? 3456), timeoutMs: Number(arg('--timeout-minutes') ?? 10) * 60 * 1000,
    });
    process.exitCode = ok ? 0 : 1; // no process.exit here: on Windows it can hit a libuv assertion while the listeners close
  } catch (e) {
    console.error(`FAIL: ${e.message}`);
    process.exit(1);
  }
}
