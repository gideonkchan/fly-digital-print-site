// node --test scripts/migrate/credit-proof.test.mjs (a fake Shopify only; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './shopify.mjs';
import { fakeShopify } from './fake-shopify.mjs';
import { creditProof, proofEmails, PROOF_TAG } from './credit-proof.mjs';

const noWait = async () => {};
const setup = (opts) => {
  const fake = fakeShopify(opts);
  return { fake, api: client({ store: 'shop', token: 't', fetchImpl: fake.fetchImpl, wait: noWait }) };
};

test('proof emails: plus-addresses on the given mailbox, or made-up example.com ones', () => {
  assert.deepEqual(proofEmails('owner@shop.test'), ['owner+fly-credit-proof-1@shop.test', 'owner+fly-credit-proof-2@shop.test', 'owner+fly-credit-proof-3@shop.test']);
  assert.deepEqual(proofEmails(), ['credit-proof-1@example.com', 'credit-proof-2@example.com', 'credit-proof-3@example.com']);
  assert.throws(() => proofEmails('not-an-email'));
});

test('paid store: credit added and taken away for 3 customers, nothing emailed, all removed, output has no email', async () => {
  const { fake, api } = setup();
  const out = [];
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: (l) => out.push(l), wait: noWait });
  assert.equal(r.ok, true, out.join('\n'));
  assert.equal(r.lines.filter((l) => l.startsWith('PASS')).length, 8);
  assert.deepEqual(fake.S.emails, []);
  assert.equal(fake.S.customers.size, 0);
  assert.ok(!out.join('\n').includes('@'));
});

test('development store: credit refused, FAIL, and the proof customers are still removed', async () => {
  const { fake, api } = setup({ dev: true });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {}, wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 0);
  assert.ok(r.lines.some((l) => l.startsWith('PASS proof customers removed')));
});

test('a proof email already used by a customer not tagged credit-proof: stops and changes nothing', async () => {
  const { fake, api } = setup();
  const [email] = proofEmails();
  await api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input: { email, tags: ['someone'] } });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {}, wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 1);
  assert.ok(![...fake.S.customers.values()].some((c) => c.tags?.includes(PROOF_TAG)));
});

test('a tagged leftover from an earlier run is reused, then removed', async () => {
  const { fake, api } = setup();
  const [email] = proofEmails();
  await api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input: { email, tags: [PROOF_TAG] } });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {}, wait: noWait });
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.equal(fake.S.customers.size, 0);
});

const create = (api, input) => api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input });

test('the run stops after Shopify made a customer but before the answer: the clean-up still finds and removes it', async () => {
  const { fake, api } = setup({ crashAfter: 'customerCreate(' });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 0, r.lines.join('\n'));
});

test('a delete that fails once does not stop the clean-up: a second pass removes everything', async () => {
  const { fake, api } = setup({ crashOnce: 'customerDelete(' });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(fake.S.customers.size, 0, r.lines.join('\n'));
  assert.ok(r.lines.some((l) => l.startsWith('PASS proof customers removed')));
});

test('a broad search that also returns real customers on the same domain: they are ignored and never touched', async () => {
  const { fake, api } = setup();
  await create(api, { email: 'owner@shop.test', tags: ['real'] });
  await create(api, { email: 'patron@shop.test' });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.equal(fake.S.customers.size, 2);
  assert.ok([...fake.S.customers.values()].every((c) => c.credit === 0));
});

test('search lags far behind new customers: the ids this run made are still deleted, no false PASS', async () => {
  const { fake, api } = setup({ searchLag: 10 });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(fake.S.customers.size, 0, r.lines.join('\n'));
  assert.equal(r.ok, true, r.lines.join('\n'));
});

test('a create whose answer was lost while search lags: FAIL until it is found, never a PASS', async () => {
  const { fake, api } = setup({ crashAfter: 'customerCreate(', searchLag: 50 });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 1);
  assert.ok(r.lines.some((l) => l.startsWith('FAIL proof customers removed') && l.includes('1 lost creates not found yet')));
});

test('a lost create the search shows after a short lag is found and removed', async () => {
  const { fake, api } = setup({ crashAfter: 'customerCreate(', searchLag: 2 });
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: () => {}, wait: noWait });
  assert.equal(fake.S.customers.size, 0, r.lines.join('\n'));
  assert.ok(r.lines.some((l) => l.startsWith('PASS proof customers removed')));
});

test('a leftover from an earlier run never stands in for a lost create', async () => {
  const { fake, api } = setup({ crashAfter: 'customerCreate(', searchLag: 50 });
  const emails = proofEmails('owner@shop.test');
  // The earlier run's leftover on address 3, already visible to search.
  const id = 'gid://shopify/Customer/leftover';
  fake.S.customers.set(id, { id, email: emails[2], tags: [PROOF_TAG], addresses: [], credit: 0 });
  const r = await creditProof({ api, emails, log: () => {}, wait: noWait });
  assert.ok(!fake.S.customers.has(id), 'leftover removed');
  assert.ok(r.lines.some((l) => l.startsWith('FAIL proof customers removed') && l.includes('1 lost creates not found yet')), r.lines.join('\n'));
});
