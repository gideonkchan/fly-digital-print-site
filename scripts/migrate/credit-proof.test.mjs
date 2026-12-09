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
  const r = await creditProof({ api, emails: proofEmails('owner@shop.test'), log: (l) => out.push(l) });
  assert.equal(r.ok, true, out.join('\n'));
  assert.equal(r.lines.filter((l) => l.startsWith('PASS')).length, 8);
  assert.deepEqual(fake.S.emails, []);
  assert.equal(fake.S.customers.size, 0);
  assert.ok(!out.join('\n').includes('@'));
});

test('development store: credit refused, FAIL, and the proof customers are still removed', async () => {
  const { fake, api } = setup({ dev: true });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {} });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 0);
  assert.ok(r.lines.some((l) => l.startsWith('PASS proof customers removed')));
});

test('a proof email already used by a customer not tagged credit-proof: stops and changes nothing', async () => {
  const { fake, api } = setup();
  const [email] = proofEmails();
  await api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input: { email, tags: ['someone'] } });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {} });
  assert.equal(r.ok, false);
  assert.equal(fake.S.customers.size, 1);
  assert.ok(![...fake.S.customers.values()].some((c) => c.tags?.includes(PROOF_TAG)));
});

test('a tagged leftover from an earlier run is reused, then removed', async () => {
  const { fake, api } = setup();
  const [email] = proofEmails();
  await api.gql('mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }', { input: { email, tags: [PROOF_TAG] } });
  const r = await creditProof({ api, emails: proofEmails(), log: () => {} });
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.equal(fake.S.customers.size, 0);
});
