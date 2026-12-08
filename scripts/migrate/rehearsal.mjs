// The made-up-data rehearsal on the test store (design §5): sample dump -> transform -> load -> load again
// -> verify -> remove everything it made. Refuses any store but the test store.
//
// Runs where SHOPIFY_DEV_CLIENT_ID / SHOPIFY_DEV_CLIENT_SECRET are set (the store-check workflow, choice
// migrate-rehearsal), or with SHOPIFY_ADMIN_TOKEN for the test store.
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSample, SAMPLE_AS_OF } from './sample-export.mjs';
import { writeDump } from './sql.mjs';
import { transformFile, writeOutputs, reportText } from './transform.mjs';
import { client } from './shopify.mjs';
import { load, stateStore, TEST_STORE } from './load.mjs';
import { verify } from './verify.mjs';
import { pathToFileURL } from 'node:url';

const CLEANUP = {
  orders: `query { orders(first: 100, query: "tag:magento-import") { nodes { id cancelledAt } } }`,
  orderDelete: `mutation($id: ID!) { orderDelete(orderId: $id) { deletedId userErrors { field message } } }`,
  orderCancel: `mutation($id: ID!) { orderCancel(orderId: $id, reason: OTHER, restock: false, notifyCustomer: false) { orderCancelUserErrors { field message } } }`,
  customers: `query { customers(first: 100, query: "tag:magento-import") { nodes { id } } }`,
  customerDelete: `mutation($id: ID!) { customerDelete(input: { id: $id }) { deletedCustomerId userErrors { field message } } }`,
  companies: `query($after: String) { companies(first: 100, after: $after) { nodes { id externalId } pageInfo { hasNextPage endCursor } } }`,
  companyDelete: `mutation($id: ID!) { companyDelete(id: $id) { deletedCompanyId userErrors { field message } } }`,
  plan: `{ shop { plan { partnerDevelopment } } }`,
};

// Removes the rehearsal's records from the test store only (our own made-up data). Counts only what was removed,
// and throws if anything is left after three passes, so the rehearsal reports FAIL instead of hanging.
export async function cleanup(api, { passes = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (api.store !== TEST_STORE) throw new Error('cleanup runs on the test store only');
  const removed = { orders: 0, companies: 0, customers: 0 };
  const left = { orders: 0, companies: 0, customers: 0 };
  for (let p = 0; p < passes; p++) {
    const orders = (await api.gql(CLEANUP.orders)).orders.nodes;
    for (const o of orders) {
      let r = (await api.gql(CLEANUP.orderDelete, { id: o.id })).orderDelete;
      if (r.userErrors.length && !o.cancelledAt) { await api.gql(CLEANUP.orderCancel, { id: o.id }); r = (await api.gql(CLEANUP.orderDelete, { id: o.id })).orderDelete; }
      if (!r.userErrors.length) removed.orders++;
    }
    const ours = async () => {
      const list = [];
      let after = null;
      for (;;) {
        const page = (await api.gql(CLEANUP.companies, { after })).companies;
        list.push(...page.nodes.filter((co) => /^M-[0-9a-f]{16}$/.test(String(co.externalId ?? '')))); // only companies the migration made
        if (!page.pageInfo.hasNextPage) return list;
        after = page.pageInfo.endCursor;
      }
    };
    for (const co of await ours()) if (!(await api.gql(CLEANUP.companyDelete, { id: co.id })).companyDelete.userErrors.length) removed.companies++;
    for (const c of (await api.gql(CLEANUP.customers)).customers.nodes) {
      if (!(await api.gql(CLEANUP.customerDelete, { id: c.id })).customerDelete.userErrors.length) removed.customers++;
    }
    left.orders = (await api.gql(CLEANUP.orders)).orders.nodes.length;
    left.customers = (await api.gql(CLEANUP.customers)).customers.nodes.length;
    left.companies = (await ours()).length;
    if (!left.orders && !left.customers && !left.companies) return removed;
    if (p < passes - 1) await wait(10000); // a cancel finishes in the background before the order can be deleted
  }
  throw new Error(`cleanup left records behind after ${passes} passes: ${JSON.stringify(left)} (removed ${JSON.stringify(removed)})`);
}

// One line per error: kind, made-up record ids, and Shopify's field and message (each cut to 200 characters).
export function errorDetail({ kind, old, detail }) {
  const parts = Array.isArray(detail) ? detail.map((e) => `${(e.field ?? []).join('.') || '-'}: ${String(e.message ?? e.code ?? '').slice(0, 200)}`) : [String(detail ?? '').slice(0, 200)];
  return `${kind} ${JSON.stringify(old ?? [])} ${parts.join('; ')}`;
}

export async function rehearse({ api, log = console.log, wait, extra }) {
  if (api.store !== TEST_STORE) throw new Error('the rehearsal runs on the test store only');
  const dev = (await api.gql(CLEANUP.plan)).shop.plan.partnerDevelopment;
  const dir = mkdtempSync(join(tmpdir(), 'rehearsal-'));
  let cleanFailed = false;
  let pass = false;
  try {
    log(`leftovers removed first: ${JSON.stringify(await cleanup(api, { wait }))}`);
    writeFileSync(join(dir, 'sample.sql'), writeDump(buildSample()));
    const result = transformFile(join(dir, 'sample.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] });
    writeOutputs(result, join(dir, 'clean'));
    log(reportText(result));
    const state = stateStore(join(dir, 'state'));
    const opts = { api, clean: join(dir, 'clean'), state, skipCredit: dev, includeInProgress: true, ordersPerMinute: dev ? 5 : 0, wait, log, ...(extra ?? {}) };
    const first = await load(opts);
    log(`first load: ${JSON.stringify(first)}`);
    const again = await load(opts);
    log(`second load: ${JSON.stringify(again)}`);
    const v = await verify({ api, clean: join(dir, 'clean'), state, includeInProgress: true, skipCredit: dev, wait });
    for (const l of v.lines) log(l);
    const fails = Object.keys(first).filter((k) => k.includes('failed'));
    const notSkipped = Object.keys(again).filter((k) => !k.includes('skipped') && !k.includes('not run'));
    pass = v.ok && !fails.length && !notSkipped.length;
    // The data here is made up (the sample), so the error details the live loader keeps beside the data can be shown.
    const errFile = join(dir, 'state', 'errors.jsonl');
    if (existsSync(errFile)) for (const line of readFileSync(errFile, 'utf8').split('\n').filter(Boolean)) log(`error detail (made-up data): ${errorDetail(JSON.parse(line))}`);
    log(`${pass ? 'PASS' : 'FAIL'}: rehearsal${fails.length ? `; failures: ${fails.join(', ')}` : ''}${notSkipped.length ? `; second run changed: ${notSkipped.join(', ')}` : ''}`);
  } finally {
    try { log(`removed: ${JSON.stringify(await cleanup(api, { wait }))}`); } catch (e) { log(`FAIL: ${e.message}`); cleanFailed = true; }
    rmSync(dir, { recursive: true, force: true });
  }
  return pass && !cleanFailed;
}

// Compared as URLs so it also holds on Windows (backslashes, drive letter).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
