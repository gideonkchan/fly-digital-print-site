// Reads Shopify back and checks it against the clean files (design §4). Prints PASS or FAIL per line, counts only.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const readJsonl = (path) => (existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const c100 = (amount) => Math.round(Number(amount) * 100);
const month = (iso) => String(iso).slice(0, 7);

const Q = {
  byEmail: `query($q: String!) { customers(first: 2, query: $q) { nodes { id } } }`,
  balance: `query($id: ID!) { node(id: $id) { ... on Customer { storeCreditAccounts(first: 5) { nodes { balance { amount currencyCode } } } } ... on CompanyLocation { storeCreditAccounts(first: 5) { nodes { balance { amount currencyCode } } } } } }`,
  orders: `query($after: String) { orders(first: 250, after: $after, query: "tag:magento-import") { nodes { name processedAt totalPriceSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } } } pageInfo { hasNextPage endCursor } } }`,
};

export async function verify({ api, clean, state, includeInProgress = false, skipCredit = false }) {
  const lines = [];
  const check = (name, ok, detail = '') => lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  const customers = readJsonl(join(clean, 'customers.jsonl'));
  const companies = readJsonl(join(clean, 'companies.jsonl'));
  const credit = readJsonl(join(clean, 'credit.jsonl'));
  const orders = readJsonl(join(clean, 'orders-24m.jsonl')).filter((o) => includeInProgress || o.status !== 'in-progress');

  let missing = 0;
  let dupes = 0;
  for (const c of customers) {
    const n = (await api.gql(Q.byEmail, { q: `email:"${c.email}"` })).customers.nodes.length;
    if (n === 0) missing++;
    if (n > 1) dupes++;
  }
  check('customers: every one is in Shopify', missing === 0, `${customers.length - missing}/${customers.length}`);
  check('customers: no one has two accounts', dupes === 0, `${dupes} with more than one`);
  const coMissing = companies.filter((co) => !state.get(`company:${co.customerKey}`)).length;
  check('companies: every one is in Shopify', coMissing === 0, `${companies.length - coMissing}/${companies.length}`);

  if (!skipCredit) {
    let wrong = 0;
    let total = 0;
    for (const cr of credit) {
      const id = cr.target === 'companyLocation' ? state.get(`company:${cr.customerKey}`)?.locationId : state.get(`customer:${cr.customerKey}`)?.gid;
      const accts = id ? (await api.gql(Q.balance, { id })).node?.storeCreditAccounts?.nodes ?? [] : [];
      const have = c100(accts.find((a) => a.balance.currencyCode === 'USD')?.balance.amount ?? 0);
      total += have;
      if (have !== cr.cents) wrong++;
    }
    const want = credit.reduce((s, c) => s + c.cents, 0);
    check('credit: each balance to the cent', wrong === 0, `${credit.length - wrong}/${credit.length}`);
    check('credit: total to the cent', total === want, `${(total / 100).toFixed(2)} of ${(want / 100).toFixed(2)}`);
  } else lines.push('SKIP credit (store credit is not available here)');

  const got = new Map();
  let after = null;
  let n = 0;
  for (;;) {
    const page = (await api.gql(Q.orders, { after })).orders;
    for (const o of page.nodes) {
      n++;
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
  return { ok: lines.every((l) => !l.startsWith('FAIL')), lines };
}
