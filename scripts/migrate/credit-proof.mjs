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
  // Shopify's email search splits an address into words, so it can match others: callers keep exact matches only.
  customerByEmail: `query($q: String!) { customers(first: 100, query: $q) { pageInfo { hasNextPage } nodes { id tags defaultEmailAddress { emailAddress } } } }`,
  exists: `query($id: ID!) { node(id: $id) { id } }`,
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

// Exact matches only (the address stays in memory, never printed). A search that has more pages than it read
// can't prove an address is unused, so it throws.
async function find(api, email) {
  const r = (await api.gql(Q.customerByEmail, { q: `email:"${email}"` })).customers;
  if (r.pageInfo?.hasNextPage) throw new Error('customer search has more than 100 matches; can not check by address');
  return r.nodes.filter((c) => c.defaultEmailAddress?.emailAddress?.toLowerCase() === email.toLowerCase());
}
const ours = (c) => c.tags?.includes(PROOF_TAG);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Deletes the proof customers: first every id this run made or reused (known for sure), then any tagged exact match
// the search shows (a create whose answer was lost). Up to 3 passes, waiting between them because Shopify's search
// lags behind new records. Known ids are checked by id, not by search. A lost create the search still can't see is
// never reported as removed.
async function removeProof(api, emails, made, { lostEmails = [], preIds = [], wait = sleep } = {}) {
  const ids = new Set([...made, ...preIds]);
  const known = new Set(ids);
  const found = new Set();
  let removed = 0;
  let deleteFailed = 0;
  let lookupFailed = 0;
  const gone = async (id) => { try { return !(await api.gql(Q.exists, { id })).node; } catch { lookupFailed++; return false; } };
  for (let pass = 0; pass < 3; pass++) {
    if (pass) await wait(pass === 1 ? 10000 : 30000);
    for (const email of emails) {
      try {
        for (const c of (await find(api, email)).filter(ours)) {
          ids.add(c.id);
          // A lost create counts as found only by a new tagged customer on its own address.
          if (lostEmails.includes(email) && !known.has(c.id)) found.add(email);
        }
      } catch { lookupFailed++; }
    }
    let left = 0;
    for (const id of ids) {
      if (await gone(id)) continue;
      try {
        const r = (await api.gql(Q.customerDelete, { id })).customerDelete;
        if (r.userErrors.length) { deleteFailed++; left++; } else removed++;
      } catch { deleteFailed++; left++; }
    }
    if (!left && found.size >= lostEmails.length) break;
  }
  let left = 0;
  for (const id of ids) if (!(await gone(id))) left++;
  const unfound = lostEmails.filter((e) => !found.has(e)).length;
  return { removed, deleteFailed, lookupFailed, left, unfound };
}

export async function creditProof({ api, emails, log = console.log, wait = sleep }) {
  const lines = [];
  let ok = true;
  const line = (pass, text) => { if (!pass) ok = false; lines.push(`${pass ? 'PASS' : 'FAIL'} ${text}`); log(`${pass ? 'PASS' : 'FAIL'} ${text}`); };
  const plan = (await api.gql(Q.plan)).shop.plan;
  log(`store plan: ${plan.publicDisplayName ?? '?'}${plan.partnerDevelopment ? ' (development store: store credit is not available here)' : ''}`);

  // A record with one of these emails that isn't tagged credit-proof is someone else's: stop before touching anything.
  const preIds = [];
  for (const email of emails) {
    for (const c of await find(api, email)) {
      if (!ours(c)) { line(false, 'an existing customer already uses a proof email (not ours): nothing changed'); return { ok, lines }; }
      preIds.push(c.id);
    }
  }
  const made = [];
  const lostEmails = [];
  try {
    for (const [i, email] of emails.entries()) {
      // Left over from an earlier run (ours, tagged): reuse it.
      const found = await find(api, email);
      if (found.some((c) => !ours(c))) { line(false, `customer ${i + 1}: address now used by someone else; skipped`); continue; }
      let id = found[0]?.id;
      if (!id) {
        // Never retried on a 5xx: a customer made by a lost request is found and removed by the clean-up below.
        let r;
        try {
          r = (await api.gql(Q.customerCreate, { input: { email, firstName: 'Credit', lastName: `Proof ${i + 1}`, tags: [PROOF_TAG], note: 'Made-up customer for the store-credit proof; removed by the same script.' } }, { retryServerErrors: false })).customerCreate;
        } catch (e) { lostEmails.push(email); throw e; }
        if (r.userErrors.length || !r.customer) { line(false, `customer ${i + 1}: not created (${errorCodes(r.userErrors)})`); continue; }
        id = r.customer.id;
      }
      made.push(id);
      const before = await account(api, id);
      const c = (await api.gql(Q.credit, { id, input: { creditAmount: { amount: '1.00', currencyCode: 'USD' }, notify: false } }, { retryServerErrors: false })).storeCreditAccountCredit;
      if (c.userErrors.length) { line(false, `customer ${i + 1}: credit refused (${errorCodes(c.userErrors)})`); continue; }
      const mid = await account(api, id);
      line(mid.cents === before.cents + CENTS, `customer ${i + 1}: $1.00 credit added with notify off (balance ${(mid.cents / CENTS).toFixed(2)})`);
      if (!mid.id || mid.cents <= 0) { line(false, `customer ${i + 1}: no credit account or balance to take away`); continue; }
      const d = (await api.gql(Q.debit, { id: mid.id, input: { debitAmount: { amount: (mid.cents / CENTS).toFixed(2), currencyCode: 'USD' } } }, { retryServerErrors: false })).storeCreditAccountDebit;
      if (d.userErrors.length) { line(false, `customer ${i + 1}: debit refused (${errorCodes(d.userErrors)}); it still holds credit until removed`); continue; }
      const after = await account(api, id);
      line(after.cents === 0, `customer ${i + 1}: credit taken away again (balance ${(after.cents / CENTS).toFixed(2)})`);
    }
  } catch (e) {
    // The client's messages carry codes only, never a customer value.
    line(false, `stopped: ${e.message}`);
  } finally {
    const r = await removeProof(api, emails, made, { lostEmails, preIds, wait });
    line(r.left === 0 && r.unfound === 0 && r.lookupFailed === 0, `proof customers removed (${r.removed} deleted, ${r.deleteFailed} deletes failed, ${r.lookupFailed} look-ups failed, ${r.left} left, ${r.unfound} lost creates not found yet; search the admin for tag ${PROOF_TAG} and remove any, they may hold up to $1.00 credit)`);
  }
  line(ok, 'credit proof');
  return { ok, lines };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  const v = i > 0 ? process.argv[i + 1] : undefined;
  return v && !v.startsWith('--') ? v : undefined;
}

// node scripts/migrate/credit-proof.mjs --store <name> --confirm-store <name> --email-base you@yourdomain
// --email-base is required: the addresses must reach the owner, or the "nothing emailed" check proves nothing.
// Token: --token-file <file from authorize.mjs> (a store outside the app's organization), else SHOPIFY_ADMIN_TOKEN,
// else SHOPIFY_DEV_CLIENT_ID + SHOPIFY_DEV_CLIENT_SECRET (same organization only). Writes to the named store,
// so by design §1 it runs only with the owner's yes, and the store name must be typed twice.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = arg('--store');
  if (!store || arg('--confirm-store') !== store || !arg('--email-base')) { console.error('usage: credit-proof.mjs --store <name> --confirm-store <name> --email-base name@domain'); process.exit(2); }
  const emails = proofEmails(arg('--email-base'));
  const { client } = await import('./shopify.mjs');
  if (process.argv.includes('--token-file') && !arg('--token-file')) { console.error('--token-file needs a file name'); process.exit(2); }
  const { resolveToken } = await import('./token.mjs');
  const { getToken } = await import('../store-check.mjs');
  const token = await resolveToken({ store, tokenFile: arg('--token-file'), getToken });
  const { ok } = await creditProof({ api: client({ store, token, log: console.log }), emails });
  process.exit(ok ? 0 : 1);
}
