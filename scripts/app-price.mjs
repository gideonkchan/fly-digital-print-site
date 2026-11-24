// Check (i) through the area-pricing app (Apippa, owner task T823) for the print shop's store
// tests (midas #1852). Ready to run the run "Apippa installed" appears on #3647.
// For each row it reads two prices on the dev store's own storefront (password-protected, never
// public) and compares them to the cent with the fitted rule (pricing-client.json):
//   1. the product page: the price the app shows after Width, Height, Quantity (and Thickness)
//      are typed in;
//   2. the cart line: /cart.js after "Add to cart" (the app's Cart Transform has run).
// Three things decide the result (PM 7130169588): the formula reads the Quantity field (row 8:
// 25 pieces of 2.83 sq ft must not each pay the 6 sq ft minimum), the cart price equals the
// product-page price, and two-decimal rounding goes half up (sample row S: exactly 8.125).
// Each row is PASS, FAIL or NOT PROVEN; a NOT PROVEN counts as a fail for the decision.
// Sample data only: nothing is bought, no checkout is started, no customer is made, and the cart
// is cleared after each row. The two test products stay drafts outside the run.
import { areaPrice, loadRule, money } from './area-price.mjs';

// The two test products and the app's fields, exactly as the T823 click list names them.
export const PRODUCTS = {
  '101-1001': { title: 'Lab check banner 13oz', formula: 'max(Width (in) * Height (in) / 144 * Quantity, 6) * 1.25 / Quantity' },
  '601-1022': { title: 'Lab check coroplast', formula: 'max(Width (in) * Height (in) / 144 * Quantity, 6) * (126.39 / 32 + if(Thickness == 6, 2, 0)) / Quantity' },
};
export const FIELDS = { width: 'Width (in)', height: 'Height (in)', qty: 'Quantity', thickness: 'Thickness' };

// Row S is a SAMPLE (not one of his quotes): 24 x 39 in = 6.5 sq ft x $1.25 = $8.125 exactly,
// the only way to tell half up (8.13) from truncation or half-even (8.12). None of his 8 rows
// lands on an exact half cent; rows 5, 6 and 8 tell nearest from truncation (23.698, 11.1599).
export const SAMPLE_ROW = { id: 'S', sku: '101-1001', widthIn: 24, heightIn: 39, qty: 1, sample: true };

export function rows(rule) {
  return [...rule.rows.map((r, i) => ({ id: String(i + 1), ...r })), SAMPLE_ROW];
}

// The app's formula, unrounded, as pasted in T823 (per unit, since Quantity is "Use as Quantity").
// Thickness is the dropdown's numeric value (4 or 6).
export function formulaUnit(row) {
  const sqFt = Math.max(((row.widthIn * row.heightIn) / 144) * row.qty, 6);
  const rate = row.sku === '101-1001' ? 1.25 : 126.39 / 32 + (row.option === '6mm' ? 2 : 0);
  return (sqFt * rate) / row.qty;
}

const EPS = 1e-9;
export const ROUNDINGS = {
  'half up': (x) => Math.floor(x * 100 + 0.5 + EPS),
  truncate: (x) => Math.floor(x * 100 + EPS),
  'half even': (x) => {
    const c = x * 100;
    const f = Math.floor(c + EPS);
    if (Math.abs(c - f - 0.5) < 1e-7) return f % 2 === 0 ? f : f + 1;
    return Math.floor(c + 0.5 + EPS);
  },
};

// Expected unit and line in cents for one row: the rule's figure. The banner formula has the
// 6 sq ft minimum the rule doesn't; no row here is under 6 sq ft, so both give the same.
export function expected(row, rule) {
  const p = areaPrice(row, rule);
  const unrounded = formulaUnit(row);
  return { unitCents: p.unitCents, lineCents: p.lineCents, unrounded, byRounding: Object.fromEntries(Object.entries(ROUNDINGS).map(([k, f]) => [k, f(unrounded)])) };
}

// Which rounding(s) a seen unit price fits.
export function roundingOf(row, seenUnitCents) {
  const u = formulaUnit(row);
  return Object.entries(ROUNDINGS).filter(([, f]) => f(u) === seenUnitCents).map(([k]) => k);
}

// "$1,234.56" / "1234.56 USD" -> 123456; null when there is no price.
export function parsePrice(text) {
  const m = String(text ?? '').replace(/,/g, '').match(/(\d+)\.(\d{2})(?!\d)/);
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}

// One row's verdict. seen = { pageCents (unit or line, the app may show either), cartUnitCents,
// cartLineCents, cartQty } with null for anything that couldn't be read.
export function judgeRow(row, rule, seen) {
  const e = expected(row, rule);
  const out = { id: row.id, verdict: 'PASS', notes: [] };
  const bad = (v, note) => {
    if (out.verdict === 'PASS' || v === 'FAIL') out.verdict = v;
    out.notes.push(note);
  };
  if (seen.pageCents == null) bad('NOT PROVEN', 'product page: no price read');
  else if (seen.pageCents !== e.unitCents && seen.pageCents !== e.lineCents) bad('FAIL', `product page ${money(seen.pageCents)} (expected ${money(e.unitCents)} each or ${money(e.lineCents)})`);
  if (seen.cartLineCents == null || seen.cartQty === 0) bad('NOT PROVEN', 'cart: no line read');
  else {
    if (seen.cartQty !== row.qty) bad('FAIL', `cart quantity ${seen.cartQty} (expected ${row.qty}): the Quantity field is not the cart quantity`);
    if (seen.cartLineCents !== e.lineCents) bad('FAIL', `cart line ${money(seen.cartLineCents)} (expected ${money(e.lineCents)})`);
    if (seen.pageCents != null && seen.pageCents !== seen.cartUnitCents && seen.pageCents !== seen.cartLineCents) bad('FAIL', 'cart price differs from the product page');
  }
  if (seen.cartUnitCents != null) {
    const r = roundingOf(row, seen.cartUnitCents);
    out.rounding = r.length ? r.join(' / ') : 'none of half up, truncate, half even';
  }
  if (row.pending) {
    out.notes.push(`pending with the client (${row.pending}); judged against the rule, not his figure`);
  }
  return { ...out, expectedUnit: money(e.unitCents), expectedLine: money(e.lineCents), unrounded: e.unrounded.toFixed(6) };
}

// Half up passes only if every rounding row fits it and row S (the exact half cent) fits only it.
export function roundingNeed([r5, r6, r8, rS]) {
  const all = [r5, r6, r8, rS];
  if (all.some((r) => r && !r.includes('half up'))) return 'FAIL';
  if (all.some((r) => !r) || rS !== 'half up') return 'NOT PROVEN';
  return 'PASS';
}

// The three needs and the overall result, from the row verdicts.
export function judgeAll(results) {
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  const need = (ids) => (ids.every((i) => by[i]?.verdict === 'PASS') ? 'PASS' : ids.some((i) => by[i]?.verdict === 'FAIL') ? 'FAIL' : 'NOT PROVEN');
  const needs = {
    'formula reads Quantity (row 8; row 4 can\'t tell, 6 sq ft each)': need(['8']),
    'cart = product page, to the cent (all rows)': need(results.map((r) => r.id)),
    'rounding half up (rows 5, 6, 8 and sample S)': roundingNeed(['5', '6', '8', 'S'].map((i) => by[i]?.rounding)),
  };
  const overall = Object.values(needs).every((v) => v === 'PASS') ? 'PASS' : Object.values(needs).includes('FAIL') ? 'FAIL' : 'NOT PROVEN';
  return { needs, overall };
}

// The table to post before the run (and the manual checklist if the browser run can't log in).
export function expectedTable(rule) {
  const lines = ['| Row | Product | Size (in) | Qty | Option | Formula (unrounded, each) | Expected each | Expected line | His quote |', '|---|---|---|---|---|---|---|---|---|'];
  for (const row of rows(rule)) {
    const e = expected(row, rule);
    const his = row.sample ? 'SAMPLE (not his)' : `${money(row.quotedCents)}${row.pending ? ' (pending)' : ''}`;
    lines.push(`| ${row.id} | ${PRODUCTS[row.sku].title} | ${row.widthIn} x ${row.heightIn} | ${row.qty} | ${row.option ?? '-'} | ${e.unrounded.toFixed(6)} | ${money(e.unitCents)} | ${money(e.lineCents)} | ${his} |`);
  }
  return lines.join('\n');
}

// ---- Storefront run (Playwright). Needs SHOPIFY_DEV_STOREFRONT_PASSWORD (the dev store's
// password page) and the product handles, which the Admin step finds by title.
export async function storefrontRun({ store, password, handles, rule, chromium, shotsDir, base = `https://${store}.myshopify.com` }) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const results = [];
  try {
    await page.goto(`${base}/password`);
    const pw = page.locator('input[type="password"]');
    if (await pw.count()) {
      await pw.first().fill(password);
      await Promise.all([page.waitForLoadState('load'), pw.first().press('Enter')]);
    }
    for (const row of rows(rule)) {
      const seen = { pageCents: null, cartUnitCents: null, cartLineCents: null, cartQty: null };
      try {
        await page.request.post(`${base}/cart/clear.js`);
        await page.goto(`${base}/products/${handles[row.sku]}`);
        const field = (name) => page.getByLabel(name, { exact: false }).first();
        await field(FIELDS.width).fill(String(row.widthIn));
        await field(FIELDS.height).fill(String(row.heightIn));
        await field(FIELDS.qty).fill(String(row.qty));
        if (row.option) await field(FIELDS.thickness).selectOption({ label: row.option });
        await page.keyboard.press('Tab');
        await page.waitForTimeout(1500);
        // The app's price block: the first element whose class or id names the app and holds a price.
        const appPrice = page.locator('[class*="apippa" i], [id*="apippa" i], [class*="cpc" i], [id*="cpc" i]').filter({ hasText: /\d+\.\d{2}/ });
        if (await appPrice.count()) seen.pageCents = parsePrice(await appPrice.last().innerText());
        if (shotsDir) await page.screenshot({ path: `${shotsDir}/app-row-${row.id}.png`, fullPage: false });
        await page.locator('form[action*="/cart/add"] [type="submit"]').first().click();
        await page.waitForTimeout(2000);
        const cart = await (await page.request.get(`${base}/cart.js`)).json();
        const items = cart.items ?? [];
        // An empty cart means "Add to cart" didn't add (button or app blocked it): no line was
        // read, so NOT PROVEN, not a FAIL of the price (Site Review low 2 on #29).
        if (!items.length) throw new Error('cart empty after "Add to cart"');
        seen.cartQty = items.reduce((n, it) => n + it.quantity, 0);
        seen.cartLineCents = items.reduce((n, it) => n + it.final_line_price, 0);
        seen.cartUnitCents = items.length === 1 ? items[0].final_price : null;
      } catch (err) {
        console.log(`row ${row.id}: ${String(err.message).split('\n')[0]}`);
      }
      results.push(judgeRow(row, rule, seen));
    }
  } finally {
    await page.request.post(`${base}/cart/clear.js`).catch(() => {});
    await browser.close();
  }
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(expectedTable(loadRule()));
}
