// The scripts as the owner runs them: as their own processes, with the fake store in place of Shopify.
// Made-up data only (sample-export.mjs). Guards the 12 Dec stop: `load.mjs --verify` never reached the check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSample, SAMPLE_AS_OF } from './sample-export.mjs';
import { writeDump } from './sql.mjs';
import { transformFile, writeOutputs } from './transform.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function setup(fakeOpts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));
  writeFileSync(join(dir, 'sample.sql'), writeDump(buildSample()));
  writeOutputs(transformFile(join(dir, 'sample.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] }), join(dir, 'clean'));
  // One fake store for every process of the test: kept in a file the stub reads and writes back.
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, `
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fakeShopify } from ${JSON.stringify(pathToFileURL(join(here, 'fake-shopify.mjs')).href)};
const fake = fakeShopify(${JSON.stringify(fakeOpts)});
const file = ${JSON.stringify(join(dir, 'store.json'))};
if (existsSync(file)) restore(fake.S, JSON.parse(readFileSync(file, 'utf8')));
globalThis.fetch = async (url, init) => { const r = await fake.fetchImpl(url, init); writeFileSync(file, JSON.stringify(dump(fake.S))); return r; };
function dump(S) { return Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v instanceof Map ? { map: [...v] } : v])); }
function restore(S, d) { for (const [k, v] of Object.entries(d)) { if (v && Array.isArray(v.map)) { S[k].clear(); for (const [a, b] of v.map) S[k].set(a, b); } else S[k] = v; } }
`);
  const run = (script, args) => spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, join(here, script), '--store', 'midas-print-test', '--clean', join(dir, 'clean'), '--state', join(dir, 'state'), ...args],
    { encoding: 'utf8', env: { ...process.env, SHOPIFY_ADMIN_TOKEN: 't' }, timeout: 60000 });
  return { dir, run, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('load.mjs --verify runs the check to the end and exits by its result', () => {
  const t = setup();
  try {
    const r = t.run('load.mjs', ['--include-in-progress', '--orders-per-minute', '0', '--verify']);
    assert.doesNotMatch(r.stderr, /unsettled top-level await/, r.stderr);
    assert.match(r.stdout, /^PASS orders: count/m, r.stdout + r.stderr);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { t.done(); }
});

test('verify.mjs runs on its own after a load and exits 0 when all pass', () => {
  const t = setup();
  try {
    const l = t.run('load.mjs', ['--include-in-progress', '--orders-per-minute', '0']);
    assert.equal(l.status, 0, l.stdout + l.stderr);
    const v = t.run('verify.mjs', ['--include-in-progress']);
    assert.doesNotMatch(v.stderr, /unsettled top-level await/, v.stderr);
    assert.match(v.stdout, /^PASS customers: every one is in Shopify/m, v.stdout + v.stderr);
    assert.match(v.stdout, /^PASS orders: count/m, v.stdout + v.stderr);
    assert.equal(v.status, 0, v.stdout + v.stderr);
  } finally { t.done(); }
});

test('a phone another customer already holds is not dropped: it stays a failure', async () => {
  const { phoneRefused } = await import('./load.mjs');
  assert.equal(phoneRefused([{ field: ['phone'], message: 'Phone is invalid' }]), true);
  assert.equal(phoneRefused([{ field: ['phone'], message: 'Phone has already been taken' }]), false);
  assert.equal(phoneRefused([{ field: ['phone'], message: 'Phone is invalid' }, { field: ['email'], message: 'Email is invalid' }]), false);
  assert.equal(phoneRefused([]), false);
});

test('load.mjs refuses --recheck-addresses unless only the customers step runs', () => {
  const t = setup();
  try {
    const r = t.run('load.mjs', ['--recheck-addresses']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /only with --steps customers/);
  } finally { t.done(); }
});

test('verify.mjs stops with usage when the state folder has no ids.jsonl', () => {
  const t = setup();
  try {
    const v = t.run('verify.mjs', []);
    assert.equal(v.status, 2);
    assert.match(v.stderr, /no ids\.jsonl/);
  } finally { t.done(); }
});

test('a customer whose phone Shopify refuses is made without it, and their credit still loads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'phone-'));
  try {
    writeFileSync(join(dir, 'sample.sql'), writeDump(buildSample()));
    writeOutputs(transformFile(join(dir, 'sample.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] }), join(dir, 'clean'));
    const read = (f) => readFileSync(join(dir, 'clean', f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const credited = new Set(read('credit.jsonl').map((c) => c.customerKey));
    const who = read('customers.jsonl').find((c) => c.phone && credited.has(c.key));
    assert.ok(who, 'the sample has a customer with a phone and store credit');
    const t = setup({ refusePhones: [who.phone] });
    try {
      const r = t.run('load.mjs', ['--include-in-progress', '--orders-per-minute', '0', '--verify']);
      assert.match(r.stdout, /^customers: created without the phone \(Shopify refused it\): 1$/m, r.stdout);
      assert.doesNotMatch(r.stdout, /^customers: failed/m, r.stdout);
      assert.doesNotMatch(r.stdout, /^credit: waiting/m, r.stdout);
      assert.match(r.stdout, /^PASS credit: total to the cent/m, r.stdout);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      // The owner can find who lost the phone: the refusal is in errors.jsonl with the old ids.
      const errs = readFileSync(join(t.dir, 'state', 'errors.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.ok(errs.some((e) => e.kind === 'customers' && e.detail?.phoneRefused && e.old.join() === who.oldIds.join()), JSON.stringify(errs));
    } finally { t.done(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('load.mjs with no --steps runs the subscribers step; transform --only subscribers writes that file alone', () => {
  const t = setup();
  try {
    const T = buildSample();
    T.newsletter_subscriber.push({ subscriber_id: 901, customer_id: 0, subscriber_email: 'only.reader@example.com', subscriber_status: 1 });
    writeFileSync(join(t.dir, 'after.sql'), writeDump(T));
    const customersBefore = readFileSync(join(t.dir, 'clean', 'customers.jsonl'), 'utf8');
    const tr = (args) => spawnSync(process.execPath, [join(here, 'transform.mjs'), join(t.dir, 'after.sql'), join(t.dir, 'clean'), '--as-of', SAMPLE_AS_OF, ...args], { encoding: 'utf8', timeout: 60000 });
    for (const bad of [['--only'], ['--only=subscribers'], ['--only', 'orders']]) assert.equal(tr(bad).status, 2, `${bad.join(' ')} must stop`);
    assert.equal(readFileSync(join(t.dir, 'clean', 'customers.jsonl'), 'utf8'), customersBefore);
    const ok = tr(['--only', 'subscribers']);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /^subscribers: newsletter only, to load: 1$/m, ok.stdout);
    assert.doesNotMatch(ok.stdout, /^orders:/m);
    assert.equal(readFileSync(join(t.dir, 'clean', 'customers.jsonl'), 'utf8'), customersBefore);
    assert.match(readFileSync(join(t.dir, 'clean', 'report-subscribers.txt'), 'utf8'), /newsletter only, to load: 1/);
    const l = t.run('load.mjs', ['--include-in-progress', '--orders-per-minute', '0', '--verify']);
    assert.match(l.stdout, /^subscribers: created: 1$/m, l.stdout + l.stderr);
    assert.match(l.stdout, /^PASS subscribers: every one is in Shopify \(1\/1\)$/m, l.stdout + l.stderr);
    assert.equal(l.status, 0, l.stdout + l.stderr);
  } finally { t.done(); }
});

test('a large dump is read in memory close to its size, not many times it (12 Dec: out of memory on the real export)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mem-'));
  try {
    // One 30 MB INSERT of made-up rows with long text, read with a 160 MB heap. Building strings a letter at a time
    // needed several hundred MB for this.
    const row = (i) => `(${i}, 'Made-up comment ${i} ${'x'.repeat(200)} it''s \\'quoted\\'', 'complete')`;
    const rows = Array.from({ length: 120000 }, (_, i) => row(i));
    writeFileSync(join(dir, 'big.sql'), 'INSERT INTO `sales_flat_order_status_history` (`entity_id`, `comment`, `status`) VALUES\n' + rows.join(',\n') + ';\n');
    const code = `import { parseDumpFile } from ${JSON.stringify(pathToFileURL(join(here, 'sql.mjs')).href)};
const t = parseDumpFile(${JSON.stringify(join(dir, 'big.sql'))});
const r = t.sales_flat_order_status_history;
if (r.length !== 120000 || !r[5].comment.endsWith("it's 'quoted'")) process.exit(3);`;
    const res = spawnSync(process.execPath, ['--max-old-space-size=160', '--input-type=module', '-e', code], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr.slice(0, 300));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
