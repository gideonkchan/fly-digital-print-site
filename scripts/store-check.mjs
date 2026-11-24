// Dev-store checks for the print shop's store tests (midas #1852, T801 = C).
// Usage: node scripts/store-check.mjs <check>
// Needs SHOPIFY_DEV_CLIENT_ID, SHOPIFY_DEV_CLIENT_SECRET (GitHub Actions secrets) and
// SHOPIFY_STORE (the test store's subdomain). Gets a 24-hour Admin API token with the
// client credentials grant, masks it in the Actions log, and never prints it, the
// credentials, or any customer data. Test store only: it refuses any other store.

import { areaPrice, loadRule, money, rowLabel } from './area-price.mjs';

const API_VERSION = '2026-10';
const ALLOWED_STORES = ['midas-print-test'];
const EXPECTED_SCOPES = [
  'write_products',
  'write_publications',
  'write_customers',
  'write_draft_orders',
  'read_orders',
  'write_markets',
  'write_themes',
];

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

export async function getToken({ store, clientId, clientSecret, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://${store}.myshopify.com/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    // The error body can echo request details, so only its status and error code are shown.
    let code = '';
    try {
      code = (await res.json()).error ?? '';
    } catch {
      code = '';
    }
    throw new Error(`token request refused: HTTP ${res.status}${code ? ` (${code})` : ''}`);
  }
  const body = await res.json();
  if (!body.access_token) throw new Error('token response had no access_token');
  return { token: body.access_token, scopes: String(body.scope ?? '').split(',').filter(Boolean) };
}

export async function admin({ store, token, query, variables = {}, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://${store}.myshopify.com/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Admin API: HTTP ${res.status}`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(`Admin API: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.data;
}

// Scopes write_x imply read_x, so a granted write scope satisfies an expected read scope.
export function missingScopes(granted, expected = EXPECTED_SCOPES) {
  const has = new Set(granted);
  return expected.filter((s) => !has.has(s) && !(s.startsWith('read_') && has.has(`write_${s.slice(5)}`)));
}

const DRAFT_CREATE = `mutation($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id lineItems(first: 50) { nodes { sku quantity originalUnitPriceSet { shopMoney { amount } } originalTotalSet { shopMoney { amount } } } } subtotalPriceSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;
const DRAFT_DELETE = `mutation($input: DraftOrderDeleteInput!) { draftOrderDelete(input: $input) { deletedId userErrors { field message } } }`;

const toCents = (amount) => Math.round(Number(amount) * 100);

// One draft-order line per row: a custom line at the rule's unit price, with the size and
// option kept as line attributes (what his quote screen shows). No customer, no address.
export function draftInput(rule) {
  return {
    note: 'Lab dev-store check (i), area-draft. SAMPLE prices, unconfirmed against the client. Deleted after the check.',
    tags: ['lab-check', 'area-draft'],
    lineItems: rule.rows.map((row) => {
      const p = areaPrice(row, rule);
      const attrs = [
        { key: 'Width (in)', value: String(row.widthIn) },
        { key: 'Height (in)', value: String(row.heightIn) },
        { key: 'Billed size (in)', value: `${p.billedWidthIn} x ${p.billedHeightIn}` },
      ];
      if (row.option) attrs.push({ key: 'Option', value: row.option });
      return {
        title: rule.products[row.sku].title,
        sku: row.sku,
        quantity: row.qty,
        originalUnitPriceWithCurrency: { amount: money(p.unitCents), currencyCode: rule.currency },
        customAttributes: attrs,
        requiresShipping: true,
        taxable: true,
      };
    }),
  };
}

// Compares what the store computed with the rule, to the cent. Returns the failure lines.
export function compareDraft(draft, rule) {
  const failures = [];
  const lines = draft.lineItems.nodes;
  if (lines.length !== rule.rows.length) failures.push(`expected ${rule.rows.length} lines, store has ${lines.length}`);
  let expectedSubtotal = 0;
  rule.rows.forEach((row, i) => {
    const p = areaPrice(row, rule);
    expectedSubtotal += p.lineCents;
    const line = lines[i];
    if (!line) return;
    const unit = toCents(line.originalUnitPriceSet.shopMoney.amount);
    const total = toCents(line.originalTotalSet.shopMoney.amount);
    const ok = line.sku === row.sku && line.quantity === row.qty && unit === p.unitCents && total === p.lineCents;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${rowLabel(row, rule)}: rule ${money(p.unitCents)} / ${money(p.lineCents)}, store ${money(unit)} / ${money(total)}`);
    if (!ok) failures.push(`row ${i + 1} differs`);
  });
  const subtotal = toCents(draft.subtotalPriceSet.shopMoney.amount);
  console.log(`Subtotal: rule ${money(expectedSubtotal)}, store ${money(subtotal)} ${draft.subtotalPriceSet.shopMoney.currencyCode}`);
  if (subtotal !== expectedSubtotal) failures.push('subtotal differs');
  return failures;
}

const CHECKS = {
  // Proves the app is installed, the secrets work and the scopes are right. Reads shop
  // settings only (plan, currency), no products, customers or orders.
  async connect({ store, token, scopes }) {
    const data = await admin({
      store,
      token,
      query: `{ shop { plan { partnerDevelopment shopifyPlus publicDisplayName } currencyCode } }`,
    });
    const plan = data.shop.plan;
    console.log(`Store: ${store} (development store: ${plan.partnerDevelopment ? 'yes' : 'no'}; plan: ${plan.publicDisplayName}; Plus: ${plan.shopifyPlus ? 'yes' : 'no'})`);
    console.log(`Currency: ${data.shop.currencyCode}`);
    console.log(`Scopes granted: ${scopes.join(', ') || '(none listed)'}`);
    const missing = missingScopes(scopes);
    if (!plan.partnerDevelopment) fail('this is not a development store; stopping');
    if (missing.length) fail(`missing scopes: ${missing.join(', ')}`);
    console.log('PASS: connect');
  },

  // Check (i), the part that works on Basic with no app: the 8 test rows priced by the
  // SAMPLE rule as custom lines on one draft order (the start of his quote flow), read back
  // and compared to the cent, then the draft is deleted. Needs write_draft_orders only.
  async 'area-draft'({ store, token }) {
    const rule = loadRule();
    console.log(rule.status);
    const created = await admin({ store, token, query: DRAFT_CREATE, variables: { input: draftInput(rule) } });
    const { draftOrder, userErrors } = created.draftOrderCreate;
    if (userErrors.length) fail(`draftOrderCreate: ${userErrors.map((e) => e.message).join('; ')}`);
    let failures;
    try {
      failures = compareDraft(draftOrder, rule);
    } finally {
      const del = await admin({ store, token, query: DRAFT_DELETE, variables: { input: { id: draftOrder.id } } });
      const errs = del.draftOrderDelete.userErrors;
      console.log(errs.length ? `Draft not deleted: ${errs.map((e) => e.message).join('; ')}` : 'Draft deleted.');
    }
    if (failures.length) fail(`area-draft: ${failures.join('; ')}`);
    console.log('PASS: area-draft (SAMPLE rule; unconfirmed against his prices)');
  },
};

async function main() {
  const name = process.argv[2];
  const check = CHECKS[name];
  if (!check) fail(`unknown check "${name}"; known: ${Object.keys(CHECKS).join(', ')}`);
  const store = process.env.SHOPIFY_STORE;
  if (!ALLOWED_STORES.includes(store)) fail('SHOPIFY_STORE is not the test store');
  const clientId = process.env.SHOPIFY_DEV_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_DEV_CLIENT_SECRET;
  if (!clientId || !clientSecret) fail('the two repository secrets are not set yet (T805)');
  const { token, scopes } = await getToken({ store, clientId, clientSecret });
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${token}`);
  await check({ store, token, scopes });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => fail(err.message));
}
