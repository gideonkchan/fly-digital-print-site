// Store-credit proof for the real dry run (design §6 step 3): on the shop's own store, before any real balance is
// written, make 3 made-up customers, add $1.00 credit to each with notify off, take it away again, and delete them.
// It proves the credit and debit calls work on that store and, when --email-base is the owner's own mailbox,
// lets him see that nothing was emailed. It prints counts and PASS/FAIL only, never an email address.
import { pathToFileURL } from 'node:url';
import { errorCodes } from './shopify.mjs';

export const PROOF_TAG = 'credit-proof';
const CENTS = 100;

const Q = {
  plan: '{ shop { plan { partnerDevelopment publicDisplayName } } }',
  customerByEmail: `query($q: String!) { customers(first: 2, query: $q) { nodes { id tags } } }`,
  customerCreate: `mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`,
  customerDelete: `mutation($id: ID!) { customerDelete(input: { id: $id }) { deletedCustomerId userErrors { field message } } }`,
  creditBalance: `query($id: ID!) { node(id: $id) { ... on Customer { storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } } } } } }`,
  credit: `mutation($id: ID!, $input: StoreCreditAccountCreditInput!) { storeCreditAccountCredit(id: $id, creditInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
  debit: `mutation($id: ID!, $input: StoreCreditAccountDebitInput!) { storeCreditAccountDebit(id: $id, debitInput: $input) { storeCreditAccountTransaction { amount { amount } } userErrors { field message code } } }`,
};

// "name@domain" -> name+fly-credit-proof-1@domain; none -> credit-proof-1@example.com (made up, nobody receives it).
export function proofEmails(base, n = 3) {
  const m = base ? /^([^@\s+]+)@([^@\s]+\.[^@\s]+)$/.exec(base) : null;
  if (base && !m) throw new Error('--email-base must look like name@domain');
  return Array.from({ length: n }, (_, i) => (m ? `${m[1]}+fly-credit-proof-${i + 1}@${m[2]}` : `credit-proof-${i + 1}@example.com`));
}

async function account(api, id) {
  const n = (await api.gql(Q.creditBalance, { id })).node;
  const a = (n?.storeCreditAccounts?.nodes ?? []).find((x) => x.balance.currencyCode === 'USD');
  return { id: a?.id ?? null, cents: a ? Math.round(Number(a.balance.amount) * CENTS) : 0 };
}

const find = async (api, email) => (await api.gql(Q.customerByEmail, { q: `email:"${email}"` })).customers.nodes;

export async function creditProof({ api, emails, log = console.log }) {
  const lines = [];
  let ok = true;
  const line = (pass, text) => { if (!pass) ok = false; lines.push(`${pass ? 'PASS' : 'FAIL'} ${text}`); log(`${pass ? 'PASS' : 'FAIL'} ${text}`); };
  const plan = (await api.gql(Q.plan)).shop.plan;
  log(`store plan: ${plan.publicDisplayName ?? '?'}${plan.partnerDevelopment ? ' (development store: store credit is not available here)' : ''}`);

  // A record with one of these emails that isn't tagged credit-proof is someone else's: stop before touching anything.
  for (const email of emails) {
    for (const c of await find(api, email)) {
      if (!c.tags?.includes(PROOF_TAG)) { line(false, 'an existing customer already uses a proof email (not ours): nothing changed'); return { ok, lines }; }
    }
  }
  const made = [];
  try {
    for (const [i, email] of emails.entries()) {
      // Left over from an earlier run (ours, tagged): reuse it.
      const old = (await find(api, email))[0];
      let id = old?.id;
      if (!id) {
        const r = (await api.gql(Q.customerCreate, { input: { email, firstName: 'Credit', lastName: `Proof ${i + 1}`, tags: [PROOF_TAG], note: 'Made-up customer for the store-credit proof; removed by the same script.' } })).customerCreate;
        if (r.userErrors.length || !r.customer) { line(false, `customer ${i + 1}: not created (${errorCodes(r.userErrors)})`); continue; }
        id = r.customer.id;
      }
      made.push(id);
      const before = await account(api, id);
      const c = (await api.gql(Q.credit, { id, input: { creditAmount: { amount: '1.00', currencyCode: 'USD' }, notify: false } }, { retryServerErrors: false })).storeCreditAccountCredit;
      if (c.userErrors.length) { line(false, `customer ${i + 1}: credit refused (${errorCodes(c.userErrors)})`); continue; }
      const mid = await account(api, id);
      line(mid.cents === before.cents + CENTS, `customer ${i + 1}: $1.00 credit added with notify off (balance ${(mid.cents / CENTS).toFixed(2)})`);
      if (!mid.id || mid.cents <= 0) continue;
      const d = (await api.gql(Q.debit, { id: mid.id, input: { debitAmount: { amount: (mid.cents / CENTS).toFixed(2), currencyCode: 'USD' } } }, { retryServerErrors: false })).storeCreditAccountDebit;
      if (d.userErrors.length) { line(false, `customer ${i + 1}: debit refused (${errorCodes(d.userErrors)})`); continue; }
      const after = await account(api, id);
      line(after.cents === 0, `customer ${i + 1}: credit taken away again (balance ${(after.cents / CENTS).toFixed(2)})`);
    }
  } catch (e) {
    // The client's messages carry codes only, never a customer value.
    line(false, `stopped: ${e.message}`);
  } finally {
    let removed = 0;
    for (const id of made) {
      const r = (await api.gql(Q.customerDelete, { id })).customerDelete;
      if (!r.userErrors.length) removed++;
    }
    let left = 0;
    for (const email of emails) left += (await find(api, email)).filter((c) => c.tags?.includes(PROOF_TAG)).length;
    line(left === 0, `proof customers removed (${removed} deleted, ${left} left; any left are tagged ${PROOF_TAG})`);
  }
  line(ok, 'credit proof');
  return { ok, lines };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

// node scripts/migrate/credit-proof.mjs --store <name> --confirm-store <name> [--email-base you@yourdomain]
// Token: SHOPIFY_ADMIN_TOKEN, or SHOPIFY_DEV_CLIENT_ID + SHOPIFY_DEV_CLIENT_SECRET. Writes to the named store,
// so by design §1 it runs only with the owner's yes, and the store name must be typed twice.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = arg('--store');
  if (!store || arg('--confirm-store') !== store) { console.error('usage: credit-proof.mjs --store <name> --confirm-store <name> [--email-base name@domain]'); process.exit(2); }
  const emails = proofEmails(arg('--email-base'));
  const { client } = await import('./shopify.mjs');
  let token = process.env.SHOPIFY_ADMIN_TOKEN;
  if (!token) {
    const { getToken } = await import('../store-check.mjs');
    ({ token } = await getToken({ store, clientId: process.env.SHOPIFY_DEV_CLIENT_ID, clientSecret: process.env.SHOPIFY_DEV_CLIENT_SECRET }));
  }
  const { ok } = await creditProof({ api: client({ store, token, log: console.log }), emails });
  process.exit(ok ? 0 : 1);
}
