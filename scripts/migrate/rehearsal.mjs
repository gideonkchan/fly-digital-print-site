// The made-up-data rehearsal on the test store (design §5): sample dump -> transform -> load -> load again
// -> verify -> remove everything it made. Refuses any store but the test store.
//
// Runs where SHOPIFY_DEV_CLIENT_ID / SHOPIFY_DEV_CLIENT_SECRET are set (the store-check workflow, choice
// migrate-rehearsal), or with SHOPIFY_ADMIN_TOKEN for the test store.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSample, SAMPLE_AS_OF } from './sample-export.mjs';
import { writeDump } from './sql.mjs';
import { transformFile, writeOutputs, reportText } from './transform.mjs';
import { client } from './shopify.mjs';
import { load, stateStore, TEST_STORE } from './load.mjs';
import { verify } from './verify.mjs';

const CLEANUP = {
  orders: `query { orders(first: 100, query: "tag:magento-import") { nodes { id } } }`,
  orderDelete: `mutation($id: ID!) { orderDelete(orderId: $id) { deletedId userErrors { field message } } }`,
  customers: `query { customers(first: 100, query: "tag:magento-import") { nodes { id } } }`,
  customerDelete: `mutation($id: ID!) { customerDelete(input: { id: $id }) { deletedCustomerId userErrors { field message } } }`,
  companies: `query { companies(first: 100, query: "external_id:M-*") { nodes { id externalId } } }`,
  companyDelete: `mutation($id: ID!) { companyDelete(id: $id) { deletedCompanyId userErrors { field message } } }`,
  plan: `{ shop { plan { partnerDevelopment } } }`,
};

// Removes the rehearsal's records from the test store only (our own made-up data).
export async function cleanup(api) {
  if (api.store !== TEST_STORE) throw new Error('cleanup runs on the test store only');
  const removed = { orders: 0, companies: 0, customers: 0 };
  for (;;) {
    const ids = (await api.gql(CLEANUP.orders)).orders.nodes.map((n) => n.id);
    if (!ids.length) break;
    for (const id of ids) { await api.gql(CLEANUP.orderDelete, { id }); removed.orders++; }
  }
  for (const co of (await api.gql(CLEANUP.companies)).companies.nodes) {
    if (!String(co.externalId ?? '').startsWith('M-')) continue;
    await api.gql(CLEANUP.companyDelete, { id: co.id });
    removed.companies++;
  }
  for (;;) {
    const ids = (await api.gql(CLEANUP.customers)).customers.nodes.map((n) => n.id);
    if (!ids.length) break;
    let n = 0;
    for (const id of ids) { const r = (await api.gql(CLEANUP.customerDelete, { id })).customerDelete; if (!r.userErrors.length) { removed.customers++; n++; } }
    if (!n) break;
  }
  return removed;
}

export async function rehearse({ api, log = console.log, wait }) {
  if (api.store !== TEST_STORE) throw new Error('the rehearsal runs on the test store only');
  const dev = (await api.gql(CLEANUP.plan)).shop.plan.partnerDevelopment;
  const dir = mkdtempSync(join(tmpdir(), 'rehearsal-'));
  try {
    log(`leftovers removed first: ${JSON.stringify(await cleanup(api))}`);
    writeFileSync(join(dir, 'sample.sql'), writeDump(buildSample()));
    const result = transformFile(join(dir, 'sample.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] });
    writeOutputs(result, join(dir, 'clean'));
    log(reportText(result));
    const state = stateStore(join(dir, 'state'));
    const opts = { api, clean: join(dir, 'clean'), state, skipCredit: dev, includeInProgress: true, ordersPerMinute: dev ? 5 : 0, wait, log };
    const first = await load(opts);
    log(`first load: ${JSON.stringify(first)}`);
    const again = await load(opts);
    log(`second load: ${JSON.stringify(again)}`);
    const v = await verify({ api, clean: join(dir, 'clean'), state, includeInProgress: true, skipCredit: dev });
    for (const l of v.lines) log(l);
    const fails = Object.keys(first).filter((k) => k.includes('failed'));
    const notSkipped = Object.keys(again).filter((k) => !k.includes('skipped') && !k.includes('not run'));
    const pass = v.ok && !fails.length && !notSkipped.length;
    log(`${pass ? 'PASS' : 'FAIL'}: rehearsal${fails.length ? `; failures: ${fails.join(', ')}` : ''}${notSkipped.length ? `; second run changed: ${notSkipped.join(', ')}` : ''}`);
    return pass;
  } finally {
    try { log(`removed: ${JSON.stringify(await cleanup(api))}`); } catch (e) { log(`cleanup failed: ${e.message}`); }
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = process.env.SHOPIFY_STORE;
  if (store !== TEST_STORE) { console.error('SHOPIFY_STORE must be the test store'); process.exit(2); }
  let token = process.env.SHOPIFY_ADMIN_TOKEN;
  if (!token) {
    const { getToken } = await import('../store-check.mjs');
    ({ token } = await getToken({ store, clientId: process.env.SHOPIFY_DEV_CLIENT_ID, clientSecret: process.env.SHOPIFY_DEV_CLIENT_SECRET }));
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${token}`);
  }
  const ok = await rehearse({ api: client({ store, token, log: console.log }) }).catch((e) => { console.error(`FAIL: ${e.message}`); return false; });
  process.exit(ok ? 0 : 1);
}
