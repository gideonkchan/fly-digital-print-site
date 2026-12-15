// node --test scripts/migrate/transform.test.mjs (made-up data only; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDump, writeDump } from './sql.mjs';
import { serialize, unserialize, lineOptions } from './php.mjs';
import { buildSample, SAMPLE_AS_OF } from './sample-export.mjs';
import { transform, writeOutputs, reportText, normPhone, toCsv, keepColumns } from './transform.mjs';

const KEEP = keepColumns();
const run = (mutate, extra = {}) => {
  const T = buildSample();
  mutate?.(T);
  const tables = parseDump(writeDump(T), { keep: KEEP });
  return transform(tables, { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'], ...extra });
};

// Sets a sample customer's credit, as the live store keeps it: the credit_value attribute and the ledger rows' changes.
const setCredit = (T, id, balance, deltas) => {
  T.customer_entity_decimal.find((r) => r.entity_id === id && r.attribute_id === 157).value = balance;
  let run = 0;
  T.credit_transaction.filter((h) => h.customer_id === id).forEach((h, i) => { h.begin_balance = run.toFixed(4); run += Number(deltas[i]); h.amount_credit = deltas[i]; h.end_balance = run.toFixed(4); });
};

test('sql: values with quotes, escapes, NULL and hex round-trip', () => {
  const rows = [{ a: "O'Brien \\ \"x\"\nline2", b: null, c: 'José' }];
  const back = parseDump(writeDump({ t: rows }));
  assert.deepEqual(back.t, rows);
  const t2 = parseDump("INSERT INTO `mage_t` (`a`,`b`) VALUES (0x6869, 'it''s'),(2,NULL);", { prefix: 'mage_' });
  assert.deepEqual(t2.t, [{ a: 'hi', b: "it's" }, { a: '2', b: null }]);
});

test('php: unserialize reads byte lengths, lists and maps; options come out as label/value', () => {
  const v = { options: [{ label: 'Größe', value: '36x72', print_value: '36 x 72' }], n: 1, ok: true, x: null };
  assert.deepEqual(unserialize(serialize(v)), v);
  assert.deepEqual(lineOptions(serialize(v)).options, [{ label: 'Größe', value: '36 x 72' }]);
  assert.equal(lineOptions('a:1:{broken').bad, true);
});

test('phone: US numbers to +1, anything else refused', () => {
  assert.equal(normPhone('(626) 555-1007'), '+16265551007');
  assert.equal(normPhone('1-626-555-1007'), '+16265551007');
  assert.equal(normPhone('555-12'), null);
});

test('customers: merge, hold-back and tag rules (design §3)', () => {
  const r = run();
  const by = Object.fromEntries(r.customers.map((c) => [c.key, c]));
  assert.equal(r.report['customers: accounts read'], 40);
  assert.equal(r.report['customers: to load (accounts)'], 36);
  assert.equal(r.report['customers: to load (from guest orders)'], 2);
  assert.ok(r.held.some((h) => h.reason === 'invalid email'));
  assert.ok(r.held.some((h) => h.reason.startsWith('duplicate email') && h.oldIds.includes('6') && h.oldIds.includes('40')));
  assert.deepEqual(by['sample5@example.com'].oldIds.sort(), ['39', '5']);
  assert.equal(r.report['customers: wholesale'], 28);
  assert.equal(r.report['customers: tax-exempt'], 1);
  assert.equal(by['sample30@example.com'].taxExempt, true);
  assert.equal(by['sample7@example.com'].phone, '+16265551007');
  assert.equal(by['sample8@example.com'].phone, null, 'shared phone stays on the address only');
  assert.equal(by['sample8@example.com'].addresses[0].phone, '+16265551007');
  assert.equal(by['sample10@example.com'].phone, null);
  assert.ok(by['sample25@example.com'].tags.includes('inactive-24m'));
  assert.ok(!by['sample1@example.com'].tags.includes('inactive-24m'));
  assert.equal(by['sample3@example.com'].lastName, "O'Sample");
  assert.equal(by['sample4@example.com'].firstName, 'José');
  assert.equal(by['sample4@example.com'].marketingSubscribed, true);
  assert.equal(by['sample2@example.com'].marketingSubscribed, false, 'unsubscribed stays off');
  assert.deepEqual(by['sample1@example.com'].addresses[0].address2, 'Unit B');
  assert.equal(by['sample1@example.com'].addresses[0].provinceCode, 'CA');
});

test('companies only for purchase-order customers in 24 months (O12)', () => {
  const r = run();
  assert.deepEqual(r.companies.map((c) => c.customerKey).sort(), ['sample1@example.com', 'sample2@example.com']);
  assert.equal(r.companies[0].name, 'Sample Sign Co 1');
});

test('store credit: checked against history, duplicates summed, cap and zero rules', () => {
  const r = run();
  const by = Object.fromEntries(r.credit.map((c) => [c.customerKey, c]));
  assert.equal(by['sample5@example.com'].cents, 5050 + 39050);
  assert.equal(by['sample11@example.com'], undefined);
  assert.ok(r.held.some((h) => h.kind === 'credit' && h.reason === 'credit balance differs from its transactions'));
  assert.equal(by['sample13@example.com'], undefined, 'zero balance skipped');
  assert.equal(by['sample1@example.com'].target, 'companyLocation');
  assert.equal(by['sample3@example.com'].target, 'customer');
  assert.equal(r.report['credit: total to load ($)'], '915.00');
  const capped = run((T) => setCredit(T, 12, '15000.0100', ['15025.0100', '-25.0000']));
  assert.ok(capped.held.some((h) => h.reason.includes('$15,000')));
});

test('orders: 24-month window, totals rule, currency, guests, refunds, bundles', () => {
  const r = run();
  assert.equal(r.report['orders: read (history file)'], 62);
  assert.equal(r.history.orders.length, 62);
  assert.equal(r.report['orders: in the last 24 months'], 59);
  assert.equal(r.orders.length, 54);
  assert.ok(r.held.some((h) => h.reason === 'not in US dollars'));
  assert.ok(r.held.some((h) => h.reason === 'order total does not add up'));
  assert.equal(r.held.filter((h) => h.reason === 'its customer is held back').length, 3);
  assert.equal(r.report['orders: guest orders'], 2);
  assert.equal(r.report['orders: in-progress'], 2);
  assert.equal(r.report['orders: cancelled'], 1);
  const multi = r.orders.find((o) => o.lines.length === 2);
  assert.deepEqual(multi.lines.map((l) => [l.sku, l.quantity, l.unitCents]), [['CORO-4MM', 2, 1580], ['KIT-1', 1, 7500]]);
  assert.match(multi.lines[1].properties.find((p) => p.label === 'Includes').value, /Kit banner/);
  const closed = r.orders.find((o) => o.financial === 'refunded');
  assert.equal(closed.refunds[0].cents, 7000);
  assert.match(closed.refunds[0].at, /^2026-07-20T/);
  assert.equal(r.orders.filter((o) => o.financial === 'partially_refunded').length, 1);
  assert.ok(r.orders.some((o) => o.creditPaidCents === 1000));
  assert.ok(r.orders.some((o) => o.lines[0].properties.some((p) => p.label === 'Pole pockets')));
  assert.ok(r.orders.every((o) => o.name.startsWith('#M1000')));
  assert.ok(r.orders.filter((o) => o.toCompany).length > 0);
  assert.ok(r.orders.find((o) => o.status === 'in-progress').tags.includes('in-progress-at-switch'));
  assert.deepEqual(r.orders[0].shipping, { title: 'UPS Ground', cents: 2500 }, 'the shipping charge is not overwritten by the address');
  assert.equal(r.orders[0].shippingAddress.provinceCode, 'CA', 'a state written out in full becomes its code');
});

test('tax-inclusive prices stop the run before anything is written', () => {
  assert.throws(() => run((T) => { T.sales_flat_order[0].base_hidden_tax_amount = '0.5000'; }), /STOP/);
});

test('rule 1: report has counts only, and no sensitive field reaches any file', () => {
  const r = run();
  const text = reportText(r);
  assert.doesNotMatch(text, /@|example\.com|Sample\d|Siobhan|José|Street|\+1626/);
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  try {
    writeOutputs(r, dir);
    const all = ['customers.jsonl', 'companies.jsonl', 'credit.jsonl', 'orders-24m.jsonl', 'held.jsonl', 'history/orders.csv', 'history/order-lines.csv', 'report.txt'].map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
    assert.doesNotMatch(all, /SAMPLEHASH|SAMPLETOKEN|1980-01-01|cc_last4|0000,2030/);
    assert.doesNotMatch(readFileSync(join(dir, 'held.jsonl'), 'utf8'), /@/);
    assert.equal(readFileSync(join(dir, 'history/orders.csv'), 'utf8').trim().split('\r\n').length, 63);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('csv: quotes and commas are escaped', () => {
  assert.equal(toCsv([{ a: 'x,"y"', b: 1 }]), '﻿a,b\r\n"x,""y""",1\r\n');
});

// --- Review fixes (PR #42)
import { writeFileSync } from 'node:fs';
import { parseDumpFile } from './sql.mjs';
import { cents, transformFile } from './transform.mjs';

test('sql: a file is read in chunks; comments with quotes or semicolons, _binary values and huge INSERTs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dump-'));
  try {
    const big = Array.from({ length: 160000 }, (_, k) => `(${k},'v${k}')`).join(',');
    const text = "-- it's a comment; with a quote\n/* block; 'x */\n/*!40101 SET NAMES utf8 */;\n" +
      "CREATE TABLE `mage_a` (\n  `id` int(10) NOT NULL,\n  `v` varchar(9) DEFAULT NULL\n) ENGINE=InnoDB;\n" +
      "INSERT INTO `mage_a` VALUES (1,_binary 'x,y'),(2,'a;b');\n# hash comment\nINSERT INTO `mage_big` (`id`,`v`) VALUES " + big + ";\nINSERT INTO `mage_skip` (`id`) VALUES (1);\n";
    writeFileSync(join(dir, 'd.sql'), text);
    const t = parseDumpFile(join(dir, 'd.sql'), { prefix: 'mage_', tables: new Set(['a', 'big']) });
    assert.deepEqual(t.a, [{ id: '1', v: 'x,y' }, { id: '2', v: 'a;b' }]);
    assert.equal(t.big.length, 160000);
    assert.equal(t.skip, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cents: from the decimal text, half away from zero', () => {
  assert.equal(cents('1.0050'), 101);
  assert.equal(cents('-2.5050'), -251);
  assert.equal(cents('22.5000'), 2250);
  assert.equal(cents('0.0049'), 0);
  assert.equal(cents(null), 0);
});

test('a guest order by a held-back customer\'s email is held too', () => {
  const r = run((T) => { T.sales_flat_order.find((o) => o.customer_is_guest === 1).customer_email = 'sample6@example.com'; });
  assert.equal(r.customers.filter((c) => c.key === 'sample6@example.com').length, 0);
  assert.equal(r.held.filter((h) => h.reason === 'its customer is held back').length, 4);
});

test('refunds: cancelled credit memos are left out, child lines map to their parent', () => {
  const r = run((T) => {
    const closed = T.sales_flat_order.find((o) => o.state === 'closed');
    T.sales_flat_creditmemo.push({ entity_id: 99, order_id: closed.entity_id, created_at: closed.created_at, base_grand_total: '5.0000', base_adjustment: '0.0000', state: 3 });
    const multi = T.sales_flat_order_item.find((i) => i.sku === 'KIT-1-BANNER');
    T.sales_flat_creditmemo.push({ entity_id: 98, order_id: multi.order_id, created_at: '2026-11-01 00:00:00', base_grand_total: '40.0000', base_adjustment: '0.0000', state: 2 });
    T.sales_flat_creditmemo_item.push({ entity_id: 98, parent_id: 98, order_item_id: multi.parent_item_id, qty: '1.0000', base_row_total: '40.0000' }, { entity_id: 97, parent_id: 98, order_item_id: multi.item_id, qty: '1.0000', base_row_total: '40.0000' });
  });
  const closed = r.orders.find((o) => o.financial === 'refunded');
  assert.equal(closed.refunds.length, 1);
  const multi = r.orders.find((o) => o.lines.length === 2);
  assert.deepEqual(multi.refunds[0].lines, [{ oldItemId: multi.lines[1].oldItemId, quantity: 1 }]);
});

test('credit: a negative balance is held, held credit is totalled', () => {
  const r = run((T) => {
    setCredit(T, 12, '-5.0000', ['5.0000', '-10.0000']);
  });
  assert.ok(r.held.some((h) => h.reason === 'negative credit balance'));
  assert.equal(r.report['credit: total held back ($)'], '180.50'); // 11's ledger 120.00 (larger than its 110.50 balance) + 6's 60.50 (its customer is held)
  assert.equal(r.report['credit: negative balances held back ($)'], '-5.00');
});

test('file options keep only the file name, never the download link', () => {
  const po = serialize({ options: [{ label: 'Artwork', option_type: 'file', value: 'x', print_value: '<a href="https://shop.example.com/sales/download/downloadCustomOption/id/9/key/SECRETKEY/" target="_blank">banner.pdf</a> 1200 x 800 px.' }] });
  const { options } = lineOptions(po);
  assert.deepEqual(options, [{ label: 'Artwork', value: 'banner.pdf 1200 x 800 px.' }]);
});

test('csv: customer text that a spreadsheet would run is made plain; numbers are not', () => {
  assert.equal(toCsv([{ a: '=HYPERLINK("x")', b: '-2.25', c: '@x' }]), '\ufeffa,b,c\r\n"\'=HYPERLINK(""x"")",-2.25,\'@x\r\n');
});

test('stops: missing eav_entity_type or credit column; export date from the dump', () => {
  assert.throws(() => run((T) => { T.eav_entity_type = []; }), /STOP: eav_entity_type/);
  assert.throws(() => run((T) => { for (const o of T.sales_flat_order) delete o.base_customercredit_discount; }), /STOP: sales_flat_order has no/);
  const T = buildSample();
  const r = transform(parseDump(writeDump(T), { keep: KEEP }), { exemptTaxClasses: ['Resale Exempt'] });
  assert.equal(r.asOf, T.sales_flat_order.map((o) => o.created_at).sort().pop());
});

test('an address keeps a number Shopify would refuse on the account', () => {
  const r = run();
  const c10 = r.customers.find((c) => c.key === 'sample10@example.com');
  assert.equal(c10.phone, null);
  assert.equal(c10.addresses[0].phone, '555-12');
});

test('the file path (as the command line runs it) reads the credit tables too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));
  try {
    writeFileSync(join(dir, 'd.sql'), writeDump(buildSample()));
    const r = transformFile(join(dir, 'd.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] });
    assert.equal(r.report['credit: total to load ($)'], '915.00');
    assert.deepEqual(r.report, run().report);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

import { splitStatements } from './sql.mjs';

test('sql: the same statements whatever the chunk boundaries (every cut position)', () => {
  const text = "--\n-- Dumping data for table `a`\n--\n\nINSERT INTO `a` (`id`,`v`) VALUES (1,'x;y'),(2,'it\\'s -- no');\n/*!40000 ALTER TABLE `a` ENABLE KEYS */;\n# c\nSET x=1; -- it's a trailing comment\nINSERT INTO `a` (`id`,`v`) VALUES (3,'z');\n";
  const whole = [...splitStatements([text])];
  assert.equal(whole.length, 3);
  for (let i = 0; i <= text.length; i++) for (let j = i; j <= text.length; j += 7) {
    assert.deepEqual([...splitStatements([text.slice(0, i), text.slice(i, j), text.slice(j)])], whole, `cut at ${i},${j}`);
  }
  assert.deepEqual(parseDump(text).a.map((r) => r.v), ['x;y', "it's -- no", 'z']);
});

test('sql: a row statement it cannot read stops the run', () => {
  assert.throws(() => parseDump("INSERT a VALUES (1);"), /could not be read/);
});

test('cents: text with no digit is refused; an unreadable amount names the order, never the value', () => {
  assert.throws(() => cents('-'), /not an amount/);
  assert.throws(() => cents('.'), /not an amount/);
  assert.throws(() => run((T) => { T.sales_flat_order[0].base_grand_total = 'abc'; }), /STOP: an amount on old order id 1 /);
});

test('credit map: no credit column on orders when set to none', () => {
  const T = buildSample();
  for (const o of T.sales_flat_order) delete o.base_customercredit_discount;
  const r = transform(parseDump(writeDump(T), { keep: KEEP }), { asOf: SAMPLE_AS_OF, creditMap: { order: { credit: null } } });
  assert.equal(r.report['credit paid on orders: no column (set to none in the credit map)'], 1);
});

test('a guest order with no email is labelled as such', () => {
  const r = run((T) => { T.sales_flat_order.find((o) => o.customer_is_guest === 1).customer_email = ''; });
  assert.equal(r.held.filter((h) => h.reason === 'guest order with an invalid email').length, 1);
});

test('fix check 2: comments anywhere, block comments keep words apart, unreadable credit names its table', () => {
  assert.deepEqual(parseDump("INSERT/*c*/INTO `a` (`v`) VALUES ('x'); # it's\nINSERT INTO `a` (`v`) VALUES ('y');").a.map((r) => r.v), ['x', 'y']);
  assert.throws(() => run((T) => { T.credit_transaction[0].amount_credit = 'x'; }), /STOP: an amount in credit_transaction \(old id 1\)/);
  assert.throws(() => run((T) => { T.customer_entity_decimal[0].value = 'x'; }), /STOP: an amount in customer_entity_decimal \(old id 1\)/);
  assert.throws(() => run((T) => { T.sales_flat_order_item[0].base_price = '?'; }), /STOP: an amount (in|on old order)/);
  const T = buildSample();
  for (const o of T.sales_flat_order) delete o.rewardpoints_base_discount;
  assert.doesNotThrow(() => transform(parseDump(writeDump(T), { keep: KEEP }), { asOf: SAMPLE_AS_OF }), 'a store without points columns still reads');
});

test('live credit shape: balance attribute checked against the ledger sum and its latest balance', () => {
  const ok = run();
  assert.equal(ok.credit.find((c) => c.customerKey === 'sample3@example.com').cents, 3050);
  // The ledger adds up but its latest row disagrees with the attribute: held.
  const r = run((T) => { T.customer_entity_decimal.find((x) => x.entity_id === 3 && x.attribute_id === 157).value = '31.5000'; });
  assert.ok(r.held.some((h) => h.kind === 'credit' && h.reason === 'credit balance differs from its transactions'));
  // A balance with no ledger at all: held.
  const r2 = run((T) => { T.credit_transaction = T.credit_transaction.filter((h) => h.customer_id !== 4); });
  assert.ok(r2.held.some((h) => h.reason === 'credit balance has no transactions'));
  // The latest row is the highest id, not the last in the file.
  const r3 = run((T) => { T.credit_transaction.reverse(); });
  assert.equal(r3.credit.find((c) => c.customerKey === 'sample3@example.com').cents, 3050);
});

test('reward points and credit on orders: taken off after the discount, or already inside it', () => {
  const r = run();
  const pts = r.orders.find((o) => o.discountCode === 'OLD-STORE-POINTS');
  assert.ok(pts, 'the sample order paid partly with points');
  assert.equal(pts.discountCents, 200);
  assert.equal(r.report['orders: credit or points after the discount'], 2);
  // A store that folds credit and points into the discount amount: the credit is moved back out as a payment.
  const inside = run((T) => {
    const o = T.sales_flat_order.find((x) => Number(x.base_customercredit_discount) > 0);
    o.base_discount_amount = (Number(o.base_discount_amount) - Number(o.base_customercredit_discount)).toFixed(4);
  });
  assert.equal(inside.report['orders: credit or points credit inside, points after'], 1);
  const o = inside.orders.find((x) => x.creditPaidCents > 0);
  assert.equal(o.discountCents, 0);
  assert.equal(o.creditPaidCents, 1000);
});

test('review fixes: missing balance table stops; partial credit-map overrides keep the other columns', () => {
  assert.throws(() => run((T) => { T.customer_entity_decimal = []; }), /STOP: the credit ledger has rows but no customer has a "credit_value"/);
  const dir = mkdtempSync(join(tmpdir(), 'tf-'));
  try {
    writeFileSync(join(dir, 'd.sql'), writeDump(buildSample()));
    const base = transformFile(join(dir, 'd.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'] });
    for (const creditMap of [{ order: { points: 'rewardpoints_base_discount' } }, { order: { credit: 'base_customercredit_discount' } }, { history: { table: 'credit_transaction' } }]) {
      const r = transformFile(join(dir, 'd.sql'), { asOf: SAMPLE_AS_OF, exemptTaxClasses: ['Resale Exempt'], creditMap });
      assert.equal(r.held.length, base.held.length, JSON.stringify(creditMap));
      assert.equal(r.report['credit: total to load ($)'], base.report['credit: total to load ($)']);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('review fixes: mixed credit/points placement, negative amounts, discount above items', () => {
  const pointsInside = run((T) => {
    const o = T.sales_flat_order.find((x) => Number(x.rewardpoints_base_discount) > 0);
    o.base_customercredit_discount = '1.0000';
    o.base_grand_total = (Number(o.base_grand_total) - 1).toFixed(4);
    o.base_discount_amount = (Number(o.base_discount_amount) - Number(o.rewardpoints_base_discount)).toFixed(4);
  });
  assert.equal(pointsInside.report['orders: credit or points points inside, credit after'], 1);
  const o = pointsInside.orders.find((x) => x.creditPaidCents === 100);
  assert.equal(o.discountCents, 200);
  const neg = run((T) => { T.sales_flat_order.find((x) => Number(x.base_customercredit_discount) > 0).base_customercredit_discount = '-10.0000'; });
  assert.ok(neg.held.some((h) => h.reason === 'negative credit, points or gift card amount'));
  const big = run((T) => {
    const x = T.sales_flat_order.find((y) => Number(y.rewardpoints_base_discount) > 0);
    const extra = Number(x.base_subtotal) + 1;
    x.rewardpoints_base_discount = (Number(x.rewardpoints_base_discount) + extra).toFixed(4);
    x.base_grand_total = (Number(x.base_grand_total) - extra).toFixed(4);
  });
  assert.ok(big.held.some((h) => h.reason.startsWith('discount larger than the items')));
});

test('review fixes: held credit shows the larger figure; nobody is made tax-exempt by the move', () => {
  const r = run();
  const h = run((T) => { T.customer_entity_decimal.find((x) => x.entity_id === 3 && x.attribute_id === 157).value = '0.0000'; });
  assert.ok(Number(h.report['credit: total held back ($)']) >= Number(r.report['credit: total held back ($)']) + 30.5);
  const plain = run(undefined, { exemptTaxClasses: [] });
  assert.equal(plain.customers.filter((c) => c.taxExempt).length, 0, 'tax status is left to the shop (owner, 8 Dec)');
});

test('fix check: credit counted inside a discount that does not hold it is held; negative balances stay negative in the report', () => {
  const r = run((T) => { const o = T.sales_flat_order.find((x) => Number(x.base_customercredit_discount) > 0); o.base_grand_total = (Number(o.base_grand_total) + Number(o.base_customercredit_discount)).toFixed(4); });
  assert.ok(r.held.some((h) => h.reason === 'credit counted inside a discount that does not hold it'));
  assert.equal(r.orders.filter((o) => o.discountCents < 0).length, 0);
  const n = run((T) => { T.customer_entity_decimal.find((x) => x.entity_id === 3 && x.attribute_id === 157).value = '-5.0000'; });
  assert.equal(n.report['credit: negative balances held back ($)'], '-5.00');
  // A ledger whose every balance is now zero, with no attribute rows, does not stop the run.
  assert.doesNotThrow(() => run((T) => { T.customer_entity_decimal = T.customer_entity_decimal.filter((x) => x.attribute_id !== 157); for (const h of T.credit_transaction) { h.amount_credit = '0.0000'; h.end_balance = '0.0000'; } }));
});

test('report checks explain held totals and credit by counts and column names only', () => {
  // An order whose total includes a fee the parts leave out: the gap equals that fee column.
  const r = run((T) => {
    for (const o of T.sales_flat_order) o.base_rush_fee = '0.0000';
    const o = T.sales_flat_order[0];
    o.base_rush_fee = '7.5000';
    o.base_grand_total = (Number(o.base_grand_total) + 7.5).toFixed(4);
  });
  const text = reportText(r);
  assert.match(text, /check: order gap equals minus base_rush_fee: 1/);
  assert.match(text, /check: order gap \(parts minus total\) negative, \$1-\$20/);
  assert.match(text, /check: newsletter rows with status 1/);
  assert.ok(KEEP('sales_flat_order', 'base_rush_fee') && !KEEP('sales_flat_order', 'customer_note'));
  assert.doesNotMatch(text, /@|example\.com|Sample/);
});

test('a total one cent off by rounding: the cent goes to shipping, else tax, else the discount; more is held', () => {
  const first = (r) => r.orders.find((o) => o.oldId === '1');
  const held = (r) => r.held.some((h) => h.kind === 'order' && h.oldIds.includes('1') && h.reason === 'order total does not add up');
  // 22.50 + 25.00 + 4.13 - 2.25 = 49.38; the old total says 49.39.
  const a = run((T) => { T.sales_flat_order[0].base_grand_total = '49.3900'; });
  assert.equal(first(a).shipping.cents, 2501);
  assert.equal(first(a).taxCents, 413);
  assert.equal(a.report['orders: one cent of rounding put on shipping'], 2); // this one and the sample's own
  // No shipping: tax takes it.
  const b = run((T) => { Object.assign(T.sales_flat_order[0], { base_shipping_amount: '0.0000', base_grand_total: '24.3700' }); });
  assert.equal(first(b).taxCents, 412);
  // No shipping or tax: the discount takes it, while it stays a discount.
  const c = run((T) => { Object.assign(T.sales_flat_order[0], { base_shipping_amount: '0.0000', base_tax_amount: '0.0000', base_grand_total: '20.2400' }); });
  assert.equal(first(c).discountCents, 226);
  const d = run((T) => { Object.assign(T.sales_flat_order[0], { base_shipping_amount: '0.0000', base_tax_amount: '0.0000', base_discount_amount: '0.0000', base_grand_total: '22.5100' }); });
  assert.ok(held(d), 'a cent more than the parts, with nothing to put it on, is held');
  // Two cents off is not rounding.
  assert.ok(held(run((T) => { T.sales_flat_order[0].base_grand_total = '49.4000'; })));
  // The history file keeps the old figures.
  assert.equal(a.history.orders.find((h) => h.order === '#M100000001').shipping, '25.00');
});

test('the extra fee is part of the total, comes over as its own line, and is in the history file', async () => {
  const { orderInput, FEE_TITLE } = await import('./load.mjs');
  const r = run((T) => { Object.assign(T.sales_flat_order[0], { base_extra_fee_rule_amount: '7.5000', base_grand_total: '56.8800' }); });
  const o = r.orders.find((x) => x.oldId === '1');
  assert.equal(o.feeCents, 750);
  const fee = orderInput(o, { customerId: 'gid://shopify/Customer/1', companyLocationId: null, locationId: null }).lineItems.find((l) => l.title === FEE_TITLE);
  assert.deepEqual([fee.quantity, fee.priceSet.shopMoney.amount, fee.requiresShipping], [1, '7.50', false]);
  assert.equal(r.history.orders.find((h) => h.order === '#M100000001').fee, '7.50');
  // Without the fee column the order is held, as before.
  assert.ok(run((T) => { T.sales_flat_order[0].base_grand_total = '56.8800'; }).held.some((h) => h.oldIds.includes('1')));
  // A negative fee is held.
  assert.ok(run((T) => { Object.assign(T.sales_flat_order[0], { base_extra_fee_rule_amount: '-7.5000', base_grand_total: '41.8800' }); }).held.some((h) => h.oldIds.includes('1')));
});

test('credit: changes that do not add up by rounding load when the balance and the latest ledger balance agree', () => {
  const r = run((T) => { const h = T.credit_transaction.find((x) => x.customer_id === 3); h.amount_credit = (Number(h.amount_credit) + 0.01).toFixed(4); });
  assert.equal(r.credit.find((c) => c.customerKey === 'sample3@example.com').cents, 3050);
  assert.ok(!r.held.some((h) => h.kind === 'credit' && h.oldIds.includes('3')));
  assert.ok(r.held.some((h) => h.kind === 'credit' && h.oldIds.includes('11')), 'a latest balance that disagrees is still held');
  assert.ok(Object.keys(r.report).some((k) => k.startsWith("credit: changes don't add up to the balance by 1 cent")));
});

test('a line SKU loses the old store\'s option codes; option text is shown as typed, not HTML-escaped', async () => {
  const { shortSku } = await import('./transform.mjs');
  const { decodeEntities } = await import('./php.mjs');
  assert.equal(shortSku('401-1003-caldera_customsizeproduct_width-caldera_customsizeproduct_height-401-1003-902-1002'), '401-1003');
  assert.equal(shortSku('701-1027B-901-1005B'), '701-1027B');
  assert.equal(shortSku('301-1001'), '301-1001');
  assert.equal(shortSku('CORO-4MM-24x18'), 'CORO-4MM-24x18');
  assert.equal(shortSku(null), null);
  assert.equal(decodeEntities('3/16&quot; &amp; 1&#47;8&#34; &#x27;x&#x27; &bogus;'), '3/16" & 1/8" \'x\' &bogus;');
  assert.deepEqual(lineOptions(serialize({ options: [{ label: 'Media &amp; size', value: '3/16&quot;', print_value: '3/16&quot;' }] })).options, [{ label: 'Media & size', value: '3/16"' }]);
});

test('newsletter rows with no customer id: an email-only subscriber, or the guest customer marked as subscribed', () => {
  let guestEmail = null;
  let accountEmail = null;
  const r = run((T) => {
    guestEmail = T.sales_flat_order.find((o) => !o.customer_id && o.customer_email).customer_email;
    accountEmail = T.newsletter_subscriber.find((n) => String(n.subscriber_status) === '1').subscriber_email;
    const accountId = T.newsletter_subscriber.find((n) => String(n.subscriber_status) === '1').customer_id;
    T.newsletter_subscriber.push(
      { subscriber_id: 901, customer_id: 0, subscriber_email: ' Only.Reader@Example.com ', subscriber_status: 1 },
      { subscriber_id: 902, customer_id: 0, subscriber_email: 'only.reader@example.com', subscriber_status: 1 },
      { subscriber_id: 903, customer_id: 0, subscriber_email: guestEmail.toUpperCase(), subscriber_status: 1 },
      { subscriber_id: 904, customer_id: 0, subscriber_email: accountEmail, subscriber_status: 1 },
      { subscriber_id: 905, customer_id: 0, subscriber_email: 'gone@example.com', subscriber_status: 3 },
      { subscriber_id: 906, customer_id: 0, subscriber_email: 'not-an-email', subscriber_status: 1 },
      { subscriber_id: 907, customer_id: accountId, subscriber_email: 'old.address@example.com', subscriber_status: 1 },
      { subscriber_id: 908, customer_id: 99999, subscriber_email: 'deleted.account@example.com', subscriber_status: 1 },
    );
  });
  assert.deepEqual(r.subscribers.map((x) => [x.email, x.guest, x.subscribed]).sort(), [[guestEmail, true, true], ['only.reader@example.com', false, true], ['gone@example.com', false, false]].sort());
  assert.equal(r.customers.find((c) => c.key === guestEmail).marketingSubscribed, true);
  assert.equal(r.report['subscribers: newsletter only, to load'], 2);
  assert.equal(r.report['subscribers: of those, also a guest-order customer'], 1);
  assert.equal(r.report['subscribers: already on an account'], 1);
  assert.equal(r.report['subscribers: emails on more than one newsletter row'], 1);
  assert.equal(r.report['subscribers: unsubscribed on the old store (listed so Shopify matches)'], 1);
  assert.equal(r.report['subscribers: left out (invalid email)'], 1);
  const before = run();
  assert.equal(r.report['subscribers: left out (customer id with no account loaded)'], (before.report['subscribers: left out (customer id with no account loaded)'] ?? 0) + 1);
  assert.deepEqual(before.subscribers, []);
  assert.equal(run((T) => { delete T.newsletter_subscriber; }).subscribers, null);
  assert.ok(before.customers.filter((c) => c.source === 'guest').every((c) => !c.marketingSubscribed));
});

test('ship dates: the first shipment, else the first tracking number, as the shop\'s Pacific day; finished orders only', () => {
  let first, done2, done3;
  const r = run((T) => {
    const done = T.sales_flat_order.filter((o) => o.state === 'complete');
    [first, , done2, done3] = done;
    // A shipment row wins over the tracking time; an evening shipment in Pacific time is still that day.
    T.sales_flat_shipment = [{ order_id: first.entity_id, created_at: '2025-03-05 06:30:00' }, { order_id: first.entity_id, created_at: '2025-03-09 18:00:00' }];
    T.sales_flat_shipment_track.find((t) => t.order_id === first.entity_id).created_at = '2025-03-01 12:00:00';
    // A finished order with no shipment and no tracking time has no ship date.
    T.sales_flat_shipment_track.find((t) => t.order_id === done[1].entity_id).created_at = null;
    // MySQL's zero date is no date: the tracking time is used, never "Invalid Date".
    T.sales_flat_shipment.push({ order_id: done[2].entity_id, created_at: '0000-00-00 00:00:00' });
    T.sales_flat_shipment_track.find((t) => t.order_id === done[2].entity_id).created_at = '2025-07-01 20:00:00';
    T.sales_flat_shipment.push({ order_id: done[3].entity_id, created_at: '0000-00-00 00:00:00' });
    T.sales_flat_shipment_track.find((t) => t.order_id === done[3].entity_id).created_at = '0000-00-00 00:00:00';
  });
  assert.equal(r.orders.find((x) => x.oldId === String(done2.entity_id)).shippedAt, 'Jul 1, 2025');
  assert.equal(r.orders.find((x) => x.oldId === String(done3.entity_id)).shippedAt, null);
  assert.ok(r.shipdates.every((x) => !/Invalid/.test(x.shippedAt)));
  const o = r.orders.find((x) => x.oldId === String(first.entity_id));
  assert.equal(o.shippedAt, 'Mar 4, 2025');
  assert.ok(r.orders.filter((x) => x.status !== 'finished').every((x) => x.shippedAt === null));
  assert.deepEqual(r.shipdates.find((x) => x.oldId === o.oldId), { oldId: o.oldId, name: o.name, shippedAt: 'Mar 4, 2025' });
  assert.equal(r.shipdates.length, r.orders.filter((x) => x.shippedAt).length);
  assert.equal(r.report['ship dates: finished orders with no ship date in the export'] >= 1, true);
  assert.equal(r.report['ship dates: finished orders with an old ship date'], r.shipdates.length);
  const dir = mkdtempSync(join(tmpdir(), 'ship-'));
  try {
    writeOutputs(r, dir, { only: 'shipdates' });
    assert.equal(readFileSync(join(dir, 'shipdates.jsonl'), 'utf8').trim().split('\n').length, r.shipdates.length);
    assert.match(readFileSync(join(dir, 'report-shipdates.txt'), 'utf8'), /ship dates: finished orders with an old ship date/);
    assert.equal(existsSync(join(dir, 'customers.jsonl')), false);
    assert.equal(existsSync(join(dir, 'subscribers.jsonl')), false);
    // --only subscribers leaves shipdates.jsonl as it was.
    writeFileSync(join(dir, 'shipdates.jsonl'), 'kept\n');
    writeOutputs({ ...r, subscribers: [] }, dir, { only: 'subscribers' });
    assert.equal(readFileSync(join(dir, 'shipdates.jsonl'), 'utf8'), 'kept\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--credit-map that is missing, not valid JSON, not an object or has no value stops without printing the file', async () => {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync, mkdtempSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'cm-'));
  const bad = join(dir, 'map.json');
  writeFileSync(bad, '{"order": SECRETTEXT');
  const script = new URL('./transform.mjs', import.meta.url).pathname;
  const base = [script, join(dir, 'x.sql'), join(dir, 'out'), '--as-of', '2026-01-01 00:00:00'];
  const r = spawnSync(process.execPath, [...base, '--credit-map', bad], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--credit-map: the file could not be read as JSON/);
  assert.doesNotMatch(r.stderr + r.stdout, /SECRETTEXT/);
  const r3 = spawnSync(process.execPath, [...base, '--credit-map', join(dir, 'nope.json')], { encoding: 'utf8' });
  assert.equal(r3.status, 2);
  assert.match(r3.stderr, /--credit-map: no file at that path/);
  writeFileSync(join(dir, 'null.json'), 'null');
  const r4 = spawnSync(process.execPath, [...base, '--credit-map', join(dir, 'null.json')], { encoding: 'utf8' });
  assert.equal(r4.status, 2);
  assert.match(r4.stderr, /^--credit-map: the file is not a JSON object\n?$/m);
  const r2 = spawnSync(process.execPath, [...base, '--credit-map'], { encoding: 'utf8' });
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /--credit-map needs a value/);
});
