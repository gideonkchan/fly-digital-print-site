// Where a migration script gets its Admin API token (design §4, "Whose store, and which app").
// Order: --token-file (written by authorize.mjs) > SHOPIFY_ADMIN_TOKEN > client credentials (same-organization stores only).
// A token is never printed. A token file made for another store is refused.
import fs from 'node:fs';

export function readTokenFile(file, store, readFileSync = fs.readFileSync) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error('token file could not be read as JSON (run authorize.mjs again)');
  }
  if (!data || typeof data.token !== 'string' || !data.token) throw new Error('token file has no token (run authorize.mjs again)');
  if (data.store !== store) throw new Error(`token file is for another store (${data.store ?? 'unknown'}), not ${store}`);
  if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) throw new Error('token in the file has expired (run authorize.mjs again)');
  return data.token;
}

export async function resolveToken({ store, env = process.env, tokenFile, getToken, readFileSync }) {
  if (tokenFile) return readTokenFile(tokenFile, store, readFileSync);
  if (env.SHOPIFY_ADMIN_TOKEN) return env.SHOPIFY_ADMIN_TOKEN;
  const { token } = await getToken({ store, clientId: env.SHOPIFY_DEV_CLIENT_ID, clientSecret: env.SHOPIFY_DEV_CLIENT_SECRET });
  return token;
}
