// Reads Shopify back and checks it against the clean files (design §4). Prints PASS or FAIL per line, counts only.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { companyExternalId, SHIP_KEY } from './keys.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readJsonl = (path) => (existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const c100 = (amount) => Math.round(Number(amount) * 100);
const month = (iso) => String(iso).slice(0, 7);

const Q = {
  byEmail: `query($q: String!) { customers(first: 2, query: $q) { nodes { id } } }`,
  subscriber: `query($q: String!) { customers(first: 2, query: $q) { nodes { id emailMarketingConsent { marketingState } } } }`,
  company: `query($q: String!) { companies(first: 5, query: $q) { nodes { externalId } } }`,
  balance: `query($id: ID!) { node(id: $id) { ... on Customer { storeCreditAccounts(first: 5) { nodes { balance { amount currencyCode } } } } ... on CompanyLocation { storeCreditAccounts(first: 5) { nodes { balance { amount currencyCode } } } } } }`,
  orders: `query($after: String) { orders(first: 250, after: $after, query: "tag:magento-import") { nodes { name processedAt customAttributes { key value } totalPriceSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } } } pageInfo { hasNextPage endCursor } } }`,
};

export async function verify({ api, clean, state, includeInProgress = false, skipCredit = false, wait = sleep, retries = 6 }) {
  // Shopify's search index lags behind writes: a missing record is looked for again, every 10 s, for about a minute.
  async function settle(items, isMissing) {
    let todo = items;
    for (let i = 0; ; i++) {
      const missing = [];
      for (const x of todo) if (await isMissing(x)) missing.push(x);
      if (!missing.length || i >= retries) return missing;
      todo = missing;
      await wait(10000);
    }
  }
  const lines = [];
  const check = (name, ok, detail = '') => lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  const customers = readJsonl(join(clean, 'customers.jsonl'));
  const companies = readJsonl(join(clean, 'companies.jsonl'));
  const subscribers = readJsonl(join(clean, 'subscribers.jsonl'));
  const credit = readJsonl(join(clean, 'credit.jsonl'));
  const orders = readJsonl(join(clean, 'orders-24m.jsonl')).filter((o) => includeInProgress || o.status !== 'in-progress');
  const shipdates = readJsonl(join(clean, 'shipdates.jsonl'));

  let dupes = 0;
  const seen = new Set();
  const missing = (await settle(customers, async (c) => {
    const n = (await api.gql(Q.byEmail, { q: `email:"${c.email}"` })).customers.nodes.length;
    if (n > 1 && !seen.has(c.key)) { dupes++; seen.add(c.key); }
    return n === 0;
  })).length;
  check('customers: every one is in Shopify', missing === 0, `${customers.length - missing}/${customers.length}`);
  check('customers: no one has two accounts', dupes === 0, `${dupes} with more than one`);
  // Newsletter-only subscribers: in Shopify and marked as subscribed, except anyone who was in Shopify before the move.
  // Checked before the store goes live: someone who unsubscribes in Shopify afterwards will show here as not subscribed.
  const subs = subscribers.filter((x) => x.subscribed !== false && !state.get(`customer:${x.key}`)?.preexisting);
  const consentOf = new Map();
  const subMissing = (await settle(subs, async (x) => {
    const nodes = (await api.gql(Q.subscriber, { q: `email:"${x.email}"` })).customers.nodes;
    consentOf.set(x.key, nodes.length === 1 ? nodes[0].emailMarketingConsent?.marketingState : nodes.length ? 'more than one account' : null);
    return nodes.length === 0;
  })).length;
  const notSubscribed = subs.filter((x) => consentOf.get(x.key) && consentOf.get(x.key) !== 'SUBSCRIBED').length;
  check('subscribers: every one is in Shopify', subMissing === 0, `${subs.length - subMissing}/${subs.length}`);
  check('subscribers: every one is marked as subscribed, with one account', notSubscribed === 0, `${notSubscribed} not subscribed or with more than one account`);
  // A company whose customer was in Shopify before the move is held for the owner (load.mjs): named, not counted as missing.
  const isHeld = (key) => Boolean(state.get(`customer:${key}`)?.preexisting) && !state.get(`company:${key}`)?.gid;
  const held = companies.filter((co) => isHeld(co.customerKey));
  const coMissing = (await settle(companies.filter((co) => !isHeld(co.customerKey)), async (co) => {
    const id = companyExternalId(co.customerKey);
    return !(await api.gql(Q.company, { q: `external_id:"${id}"` })).companies.nodes.some((x) => x.externalId === id);
  })).length;
  check('companies: every one is in Shopify', coMissing === 0, `${companies.length - held.length - coMissing}/${companies.length - held.length}`);
  check('companies: none held for the owner', held.length === 0, `${held.length} held (customer was already in Shopify)`);

  if (!skipCredit) {
    let wrong = 0;
    let total = 0;
    let heldCredit = 0;
    for (const cr of credit) {
      const crec = state.get(`customer:${cr.customerKey}`);
      if (cr.target === 'companyLocation' && isHeld(cr.customerKey)) { heldCredit++; continue; }
      if (crec?.preexisting && cr.target !== 'companyLocation') {
        // Their balance includes what they had before; what the move added is what is checked.
        const added = crec.creditPending ? null : (crec.creditAdded ?? 0);
        total += added ?? 0;
        if (added !== cr.cents) wrong++;
        continue;
      }
      const id = cr.target === 'companyLocation' ? state.get(`company:${cr.customerKey}`)?.locationId : state.get(`customer:${cr.customerKey}`)?.gid;
      const accts = id ? (await api.gql(Q.balance, { id })).node?.storeCreditAccounts?.nodes ?? [] : [];
      const have = c100(accts.find((a) => a.balance.currencyCode === 'USD')?.balance.amount ?? 0);
      total += have;
      if (have !== cr.cents) wrong++;
    }
    const want = credit.filter((c) => !(c.target === 'companyLocation' && isHeld(c.customerKey))).reduce((s, c) => s + c.cents, 0);
    if (heldCredit) check('credit: none held with a company', false, `${heldCredit} held`);
    check('credit: each balance to the cent', wrong === 0, `${credit.length - heldCredit - wrong}/${credit.length - heldCredit}`);
    check('credit: total to the cent', total === want, `${(total / 100).toFixed(2)} of ${(want / 100).toFixed(2)}`);
  } else lines.push('SKIP credit (store credit is not available here)');

  const got = new Map();
  const shipNote = new Map();
  let after = null;
  let n = 0;
  for (let i = 0; i < retries; i++) {
    let c = 0;
    let a = null;
    for (;;) { const p = (await api.gql(Q.orders, { after: a })).orders; c += p.nodes.length; if (!p.pageInfo.hasNextPage) break; a = p.pageInfo.endCursor; }
    if (c >= orders.length) break;
    await wait(10000);
  }
  for (;;) {
    const page = (await api.gql(Q.orders, { after })).orders;
    for (const o of page.nodes) {
      n++;
      shipNote.set(o.name, (o.customAttributes ?? []).find((a) => a.key === SHIP_KEY)?.value);
      const m = month(o.processedAt);
      const g = got.get(m) ?? { total: 0, net: 0 };
      g.total += c100(o.totalPriceSet.shopMoney.amount);
      g.net += c100(o.totalPriceSet.shopMoney.amount) - c100(o.totalRefundedSet.shopMoney.amount);
      got.set(m, g);
    }
    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
  }
  const want = new Map();
  for (const o of orders) {
    const m = month(o.processedAt);
    const w = want.get(m) ?? { total: 0, net: 0 };
    const total = o.otherPaidCents + o.creditPaidCents + o.giftCardCents;
    w.total += total;
    w.net += total - o.refunds.reduce((s, r) => s + r.cents, 0);
    want.set(m, w);
  }
  check('orders: count', n === orders.length, `${n} of ${orders.length}`);
  const months = [...new Set([...got.keys(), ...want.keys()])].sort();
  const badTotal = months.filter((m) => (got.get(m)?.total ?? 0) !== (want.get(m)?.total ?? 0));
  const badNet = months.filter((m) => (got.get(m)?.net ?? 0) !== (want.get(m)?.net ?? 0));
  check('orders: totals by month to the cent', !badTotal.length, badTotal.length ? `differs in ${badTotal.join(', ')}` : `${months.length} months`);
  check('orders: net sales (after refunds) by month to the cent', !badNet.length, badNet.length ? `differs in ${badNet.join(', ')}` : `${months.length} months`);
  // Ship-date notes: every order in shipdates.jsonl that is in Shopify carries its old ship date (12 Dec).
  if (shipdates.length) {
    const inShop = shipdates.filter((sd) => shipNote.has(sd.name));
    const bad = inShop.filter((sd) => shipNote.get(sd.name) !== sd.shippedAt).length;
    check('orders: old ship date in Additional details', !bad, `${inShop.length - bad} of ${inShop.length}`);
  }
  return { ok: lines.every((l) => !l.startsWith('FAIL')), lines };
}

// The check on its own, without loading anything (it only reads Shopify):
// node scripts/migrate/verify.mjs --store <name> --clean <dir> --state <dir> [--token-file <file>] [--include-in-progress] [--skip-credit]
// Prints PASS or FAIL per line, counts only; exits 0 when every line passes, 1 when one fails.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const store = arg('--store');
  const clean = arg('--clean');
  const stateDir = arg('--state');
  if (!store || !clean || !stateDir) { console.error('usage: verify.mjs --store <name> --clean <dir> --state <dir> [--token-file <file>]'); process.exit(2); }
  if (process.argv.includes('--token-file') && !arg('--token-file')) { console.error('--token-file needs a file name'); process.exit(2); }
  if (!existsSync(join(stateDir, 'ids.jsonl'))) { console.error(`no ids.jsonl in ${stateDir}: run load.mjs first`); process.exit(2); }
  const { client } = await import('./shopify.mjs');
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const { stateStore } = await import('./load.mjs');
  const token = await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const api = client({ store, token, log: console.log });
  const v = await verify({ api, clean, state: stateStore(stateDir), includeInProgress: process.argv.includes('--include-in-progress'), skipCredit: process.argv.includes('--skip-credit') });
  for (const l of v.lines) console.log(l);
  process.exit(v.ok ? 0 : 1);
}
