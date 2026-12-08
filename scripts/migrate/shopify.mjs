// Shopify Admin GraphQL client for the migration (API 2026-10): waits when Shopify asks it to,
// and never prints a request, a token or a customer value.
export const API_VERSION = '2026-10';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function client({ store, token, fetchImpl = fetch, wait = sleep, log = () => {} }) {
  // retryServerErrors: false for a write that must never run twice (an order): a 5xx then throws, and the caller's
  // own look-up decides on the next run whether it was made.
  async function gql(query, variables = {}, { retryServerErrors = true } = {}, attempt = 0) {
    const res = await fetchImpl(`https://${store}.myshopify.com/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status >= 500 && !retryServerErrors) throw new Error(`Admin API: HTTP ${res.status} (not retried)`);
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= 8) throw new Error(`Admin API: HTTP ${res.status} after ${attempt} retries`);
      const after = Number(res.headers?.get?.('retry-after')) || 2 ** attempt;
      log(`waiting ${after}s (HTTP ${res.status})`);
      await wait(Math.min(after, 120) * 1000);
      return gql(query, variables, { retryServerErrors }, attempt + 1);
    }
    if (!res.ok) throw new Error(`Admin API: HTTP ${res.status}`);
    const body = await res.json();
    const throttled = body.errors?.some((e) => e.extensions?.code === 'THROTTLED');
    if (throttled) {
      if (attempt >= 8) throw new Error('Admin API: still throttled after 8 retries');
      const st = body.extensions?.cost?.throttleStatus;
      const need = body.extensions?.cost?.requestedQueryCost ?? 100;
      const secs = st ? Math.max(1, Math.ceil((need - st.currentlyAvailable) / st.restoreRate)) : 2 ** attempt;
      log(`waiting ${secs}s (API cost limit)`);
      await wait(secs * 1000);
      return gql(query, variables, { retryServerErrors }, attempt + 1);
    }
    // Schema errors (a field or argument the API doesn't have) name only schema items, never a customer value, so their
    // message is printed; any other error prints its code only.
    const SCHEMA = new Set(['undefinedField', 'argumentNotAccepted', 'missingRequiredArguments', 'undefinedType', 'variableMismatch', 'selectionMismatch']);
    if (body.errors?.length) throw new Error(`Admin API: ${body.errors.map((e) => (SCHEMA.has(e.extensions?.code) ? `${e.extensions.code}: ${String(e.message).slice(0, 200)}` : e.extensions?.code ?? 'error')).join('; ')}`);
    return body.data;
  }
  return { gql, store };
}

// userErrors -> one short line of field paths and codes; messages can echo customer values, so they stay out.
export function errorCodes(userErrors = []) {
  return userErrors.map((e) => `${(e.field ?? []).join('.') || '-'}:${e.code ?? 'INVALID'}`).join(', ');
}

export const money = (cents) => ({ shopMoney: { amount: (cents / 100).toFixed(2), currencyCode: 'USD' } });
