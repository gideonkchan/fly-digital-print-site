// Check (i) through the area-pricing app (FormulaPrice, else SizeCalc; owner task T866; was Apippa, T823) for the print shop's store
// tests (midas #1852). Runs in the run that "FormulaPrice installed" or "SizeCalc installed" appears (CHECK app-price, input app).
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

// Each test product's own (variant) price: its rate per square foot. Every cart line pays for at
// least 6 sq ft, so no row's unit price or line total is that low (the cheapest unit is a 6 sq ft
// banner at 7.50; row 8's pieces are 2.83 sq ft each but share one line's minimum). A cart that
// charges the variant price, meaning the app changed nothing, never matches a row by chance.
const VARIANT_PRICE = { '101-1001': '1.25', '601-1022': '3.95' };

// What the check makes when the test store lacks a test product: a hidden draft (never on the
// Online Store outside a run), one variant with the product's SKU, untracked stock so the cart
// accepts it, at its rate per square foot. The price app's rule is still set by hand in its admin.
export function testProductInput(sku) {
  const p = PRODUCTS[sku];
  if (!p) throw new Error(`app-price: unknown test product "${sku}"`);
  return {
    product: {
      title: p.title,
      status: 'DRAFT',
      vendor: 'Lab check',
      tags: ['lab-check', 'app-price'],
      descriptionHtml: '<p>Test product for the store price check. Not for sale.</p>',
    },
    variant: { price: VARIANT_PRICE[sku], inventoryPolicy: 'CONTINUE', inventoryItem: { sku, tracked: false } },
  };
}

// Which price app is on the dev store (T866: FormulaPrice free, else Measura free; Apippa was
// T823). Both new apps were read from their public pages only (25 Nov): neither publishes its
// widget's markup (FormulaPrice's demo store is password-protected), so each profile names the
// app's own class/id words first and falls back to the field's label, then its name,
// placeholder or aria-label. Fields: the owner labels them as FIELDS in the click list; Measura's
// fixed width/height fields are found by the /width|height/ fallback.
//   FormulaPrice (add-ons.org): rules stored as product metafields, a Cart Transform Function
//   prices the line at checkout from line item properties (its privacy page, 18 Nov).
//   Measura (eDevRun): "pricing runs on the storefront from product metafield configuration",
//   sizes saved as line item properties (its FAQ); its listed access has no cart transform, so
//   the cart may charge the variant price: the run checks for exactly that.
//   SizeCalc: Price by Size (apps.shopify.com/measure-price; T866 fallback per PM 7177643848):
//   cart transform plus cart and checkout validation, a minimum-charge setting; free plan covers
//   1 product, so it always runs banner only. Its widget markup is not public either.
// onlyBanner: the free plan covers one product, so the run is banner only whatever the input says.
// adminReads: what to read in the app's admin in the same run (PM 7175167264, 7177643848).
const PLAN_READ = 'plan page / help: "Basic: supported / not supported / not stated"';
export const APPS = {
  formulaprice: { name: 'FormulaPrice', price: ['formula', 'pbf', 'price-by-formula', 'add-ons'], adminReads: [PLAN_READ] },
  sizecalc: { name: 'SizeCalc', price: ['sizecalc', 'size-calc', 'measure-price', 'price-by-size'], onlyBanner: true, adminReads: [PLAN_READ, 'minimum-charge setting: per cart line or per piece'] },
  measura: { name: 'Measura', price: ['measura', 'edevrun'], adminReads: [PLAN_READ] },
  apippa: { name: 'Apippa', price: ['apippa', 'cpc'], adminReads: [PLAN_READ] },
};
const FALLBACK = { width: /width/i, height: /height|length/i, qty: /quantity|qty/i, thickness: /thickness/i };

export function appFor(name) {
  const key = String(name || 'formulaprice').toLowerCase().replace(/[^a-z]/g, '');
  if (!APPS[key]) throw new Error(`app-price: unknown app "${name}" (one of ${Object.keys(APPS).join(', ')})`);
  return { key, ...APPS[key] };
}

// CSS for the app's price block: any element whose class or id holds one of the app's words.
export function priceSelector(app) {
  return app.price.flatMap((w) => [`[class*="${w}" i]`, `[id*="${w}" i]`]).join(', ');
}

// Shopify's Cart Transform docs (read 25 Nov): "Only development stores or stores on a Shopify
// Plus plan can use apps with lineUpdate operations." The test store is a development store, so a
// PASS here does not by itself prove the client's Basic store. Every report carries this line.
export const BASIC_CAVEAT = 'Dev store only: Shopify lets apps with cart-transform update operations run only on development or Plus stores, so this PASS does not prove the Basic plan; ask the app in writing which operation it uses.';

// Row S is a SAMPLE (not one of his quotes): 24 x 39 in = 6.5 sq ft x $1.25 = $8.125 exactly,
// the only way to tell half up (8.13) from truncation or half-even (8.12). None of his 8 rows
// lands on an exact half cent; rows 5, 6 and 8 tell nearest from truncation (23.698, 11.1599).
export const SAMPLE_ROW = { id: 'S', sku: '101-1001', widthIn: 24, heightIn: 39, qty: 1, sample: true };
// Two more banner SAMPLES, so a banner-only run (Inchworth's free plan: 1 product, T854) can
// still judge rounding and quantity; his banner rows 1-3 all land on whole or truncation-safe
// cents. Both are 6 sq ft or more, so a 6 sq ft minimum (if the app has one) never binds.
//   S2: 25 x 37 in = 6.423611 sq ft x $1.25 = 8.029514: nearest 8.03, truncation 8.02.
//   S3: row S x 3: unit 8.13 (half up), line = unit x qty = 24.39; rounding the line instead
//       gives 24.38, and ignoring the Quantity field gives 8.13.
export const SAMPLE_ROWS = [
  SAMPLE_ROW,
  { id: 'S2', sku: '101-1001', widthIn: 25, heightIn: 37, qty: 1, sample: true },
  { id: 'S3', sku: '101-1001', widthIn: 24, heightIn: 39, qty: 3, sample: true },
];

// skus: run only these products' rows (null = all). Inchworth's free plan covers the banner only.
export function rows(rule, skus = null) {
  const all = [...rule.rows.map((r, i) => ({ id: String(i + 1), ...r })), ...SAMPLE_ROWS];
  return skus ? all.filter((r) => skus.includes(r.sku)) : all;
}

// APP_PRICE_PRODUCTS: 'banner' runs 101-1001 only; anything else (or unset) runs both.
// An app whose free plan covers 1 product (SizeCalc) forces 'banner'.
export function skusFor(scope, app = null) {
  return scope === 'banner' || app?.onlyBanner ? ['101-1001'] : null;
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
  const out = { id: row.id, sku: row.sku, verdict: 'PASS', notes: [] };
  const bad = (v, note) => {
    if (out.verdict === 'PASS' || v === 'FAIL') out.verdict = v;
    out.notes.push(note);
  };
  // With no quantity box (qtyVia 'cart') the check set the cart quantity itself and read the page
  // at quantity 1: the app's quantity handling isn't shown, and where the row's minimum depends on
  // its quantity (row 8) the page price at 1 can't be judged against the row.
  const viaCart = seen.qtyVia === 'cart' && row.qty !== 1;
  const atOne = (r) => ROUNDINGS['half up'](formulaUnit(r));
  const pageAtOneDiffers = viaCart && atOne({ ...row, qty: 1 }) !== atOne(row);
  if (seen.pageCents == null) bad('NOT PROVEN', 'product page: no price read');
  else if (pageAtOneDiffers) bad('NOT PROVEN', `product page read at quantity 1 (no quantity box), and this row's minimum depends on its quantity`);
  else if (seen.pageCents !== e.unitCents && seen.pageCents !== e.lineCents) bad('FAIL', `product page ${money(seen.pageCents)} (expected ${money(e.unitCents)} each or ${money(e.lineCents)})`);
  if (seen.cartLineCents == null || seen.cartQty === 0) bad('NOT PROVEN', 'cart: no line read');
  else if (seen.cartVariantLineCents != null && seen.cartLineCents === seen.cartVariantLineCents && seen.cartLineCents !== e.lineCents) {
    bad('FAIL', `cart charges the variant price ${money(seen.cartLineCents)}: the app shows a price but the cart doesn't use it`);
  }
  else {
    if (viaCart) bad('NOT PROVEN', 'quantity set in the cart by the check (no quantity box), so the app\'s quantity handling is not shown');
    else if (seen.cartQty !== row.qty) bad('FAIL', `cart quantity ${seen.cartQty} (expected ${row.qty}): the Quantity field is not the cart quantity`);
    if (seen.cartLineCents !== e.lineCents) bad('FAIL', `cart line ${money(seen.cartLineCents)} (expected ${money(e.lineCents)})`);
    if (!pageAtOneDiffers && seen.pageCents != null && seen.pageCents !== seen.cartUnitCents && seen.pageCents !== seen.cartLineCents) bad('FAIL', 'cart price differs from the product page');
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
// The list is [rounding of rows..., rounding of S]; S last.
export function roundingNeed(list) {
  const rS = list[list.length - 1];
  if (list.some((r) => r && !r.includes('half up'))) return 'FAIL';
  if (list.some((r) => !r) || rS !== 'half up') return 'NOT PROVEN';
  return 'PASS';
}

export const NOT_IN_RUN = 'NOT IN THIS RUN';

// The needs and the overall result, from the row verdicts. A need whose rows were all left out
// of the run (banner-only) reads NOT IN THIS RUN: it is reported, never counted as proven, and
// the overall says which product it covers.
export function judgeAll(results) {
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  const present = (ids) => ids.filter((i) => by[i]);
  const need = (ids) => {
    const p = present(ids);
    if (!p.length) return NOT_IN_RUN;
    if (p.length < ids.length) return 'NOT PROVEN';
    return p.every((i) => by[i].verdict === 'PASS') ? 'PASS' : p.some((i) => by[i].verdict === 'FAIL') ? 'FAIL' : 'NOT PROVEN';
  };
  const coroplast = present(['5', '6', '8']);
  const roundIds = [...coroplast, 'S2', 'S3', 'S'];
  const needs = {
    'per-line minimum reads Quantity (row 8, coroplast; row 4 can\'t tell)': need(['8']),
    'cart quantity = Quantity field, line = unit x qty (row 4, sample S3)': need(['4', 'S3']),
    'cart = product page, to the cent (all rows run)': need(results.map((r) => r.id)),
    [`rounding half up (rows ${[...coroplast, 'S2', 'S3'].join(', ')} and sample S)`]: present(['S']).length ? roundingNeed(roundIds.map((i) => by[i]?.rounding)) : NOT_IN_RUN,
  };
  const judged = Object.values(needs).filter((v) => v !== NOT_IN_RUN);
  const overall = judged.length && judged.every((v) => v === 'PASS') ? 'PASS' : judged.includes('FAIL') ? 'FAIL' : 'NOT PROVEN';
  const products = [...new Set(results.map((r) => PRODUCTS[r.sku]?.title).filter(Boolean))];
  return { needs, overall, products, partial: Object.values(needs).includes(NOT_IN_RUN) };
}

// The table to post before the run (and the manual checklist if the browser run can't log in).
export function expectedTable(rule, skus = null) {
  const lines = ['| Row | Product | Size (in) | Qty | Option | Formula (unrounded, each) | Expected each | Expected line | His quote |', '|---|---|---|---|---|---|---|---|---|'];
  for (const row of rows(rule, skus)) {
    const e = expected(row, rule);
    const his = row.sample ? 'SAMPLE (not his)' : `${money(row.quotedCents)}${row.pending ? ' (pending)' : ''}`;
    lines.push(`| ${row.id} | ${PRODUCTS[row.sku].title} | ${row.widthIn} x ${row.heightIn} | ${row.qty} | ${row.option ?? '-'} | ${e.unrounded.toFixed(6)} | ${money(e.unitCents)} | ${money(e.lineCents)} | ${his} |`);
  }
  return lines.join('\n');
}

// Variant id (as the cart's variant_id, a number) -> its Admin price in cents, from products
// whose variants carry { legacyResourceId, price } (price is a decimal string, e.g. "1.25").
export function adminVariantCents(products) {
  const out = {};
  for (const p of products) for (const v of p.variants?.nodes ?? []) {
    // Number(null) and Number('') are 0: an unknown price must stay unknown, not read as $0.00
    // (Site Review nit on #33).
    if (v.price == null || String(v.price).trim() === '') continue;
    const cents = Math.round(Number(v.price) * 100);
    if (Number.isFinite(cents)) out[String(v.legacyResourceId)] = cents;
  }
  return out;
}

// The variant price x qty for the cart lines, from the Admin prices when every line's variant is
// known; else null, so the "charges the variant price" note is never built on a transformed price.
export function variantLineCents(items, variantCents) {
  if (!variantCents) return null;
  let n = 0;
  for (const it of items) {
    const c = variantCents[String(it.variant_id)];
    if (c == null) return null;
    n += c * it.quantity;
  }
  return n;
}

// The /cart/change.js body that sets the cart's only line to qty (Shopify's AJAX cart API; line
// is 1-based).
export function cartQtyChange(qty) {
  if (!Number.isInteger(qty) || qty < 1) throw new Error(`app-price: bad quantity ${qty}`);
  return { line: 1, quantity: qty };
}

// Where a page is, for the log: the path on the store, or "another site (<host>)". Never the query.
export function pathOf(url, base) {
  try {
    const u = new URL(url);
    return u.origin === new URL(base).origin ? u.pathname : `another site (${u.host})`;
  } catch {
    return 'unknown';
  }
}

// Whether a URL is the store's password page (its path exactly, not a query or a handle).
export function onPassword(url) {
  try {
    return new URL(url).pathname === '/password';
  } catch {
    return false;
  }
}

// /cart.js as JSON, or an error that says what came back instead (status, final path, content type).
export async function readCart(request, base) {
  const res = await request.get(`${base}/cart.js`);
  const type = res.headers()['content-type'] ?? '';
  if (!res.ok() || !type.includes('json')) throw new Error(`cart.js answered ${res.status()} ${type || 'no type'} at ${pathOf(res.url(), base)}, not the cart`);
  return res.json();
}

// The cart calls go through fetch inside the loaded page, as the theme's own cart drawer does,
// not through Playwright's separate request client: the storefront answered those with 429 (Too
// Many Requests) on 7 Dec. responseFrom gives the in-page answer the shape readCart reads.
export function responseFrom({ status, url, type, text }) {
  return {
    status: () => status,
    ok: () => status >= 200 && status < 300,
    url: () => url,
    headers: () => (type ? { 'content-type': type } : {}),
    json: async () => JSON.parse(text),
  };
}

export function inPageRequest(page) {
  const call = (method) => async (url, opts = {}) => responseFrom(await page.evaluate(async ([u, m, data]) => {
    const r = await fetch(u, { method: m, headers: data ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' }, body: data ? JSON.stringify(data) : undefined, credentials: 'same-origin' });
    return { status: r.status, url: r.url, type: r.headers.get('content-type') || '', text: await r.text() };
  }, [url, method, opts.data ?? null]).catch((err) => {
    throw new Error(`cart call ${method} ${pathOf(url, url)} failed from the page at ${pathOf(page.url(), url)}: ${String(err.message).split('\n')[0]}`);
  }));
  return { get: call('GET'), post: call('POST') };
}

// How long to wait after a 429, from its Retry-After header (seconds): at most 60 s, 10 s when
// the header is missing or not a number.
// The most the whole run waits on 429s, so the job (10 minutes, Playwright install included)
// always ends with a verdict per row; past it, a throttled row is NOT PROVEN.
export const THROTTLE_BUDGET_MS = 180000;

export function retryAfterMs(value) {
  const n = Number(value);
  if (value == null || value === '' || !Number.isFinite(n) || n < 0) return 10000;
  return Math.min(n, 60) * 1000;
}

// ---- Storefront run (Playwright). Needs SHOPIFY_DEV_STOREFRONT_PASSWORD (the dev store's
// password page) and the product handles, which the Admin step finds by title.
export async function storefrontRun({ store, password, handles, rule, chromium, shotsDir, skus = null, app = appFor('formulaprice'), variantCents = null, base = `https://${store}.myshopify.com` }) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const results = [];
  let throttleLeft = THROTTLE_BUDGET_MS;
  try {
    // The dev store's password page; signed in again whenever a page lands back on it, so one
    // row that loses the storefront session can't spoil the rows after it.
    const signIn = async () => {
      if (!onPassword(page.url())) await page.goto(`${base}/password`);
      const pw = page.locator('input[type="password"]');
      if (await pw.count()) {
        await pw.first().fill(password);
        await Promise.all([page.waitForLoadState('load'), pw.first().press('Enter')]);
      }
    };
    await signIn();
    for (const row of rows(rule, skus)) {
      const seen = { pageCents: null, cartUnitCents: null, cartLineCents: null, cartQty: null, cartVariantLineCents: null, qtyVia: 'page' };
      try {
        const shop = inPageRequest(page);
        // A product page load that the store throttles (429) waits as the store asks, once.
        const openProduct = async () => {
          const url = `${base}/products/${handles[row.sku]}`;
          let res = await page.goto(url);
          if (res?.status() === 429) {
            const wait = retryAfterMs(res.headers()['retry-after']);
            if (wait > throttleLeft) throw new Error(`product page answered 429 and the run's ${THROTTLE_BUDGET_MS / 1000} s wait budget is spent`);
            throttleLeft -= wait;
            console.log(`row ${row.id}: product page answered 429; waiting ${wait / 1000} s as the store asks`);
            await page.waitForTimeout(wait);
            res = await page.goto(url);
          }
          if (res && !res.ok()) console.log(`row ${row.id}: product page answered ${res.status()}`);
        };
        await openProduct();
        if (onPassword(page.url())) {
          console.log(`row ${row.id}: storefront asked for the password again; signing in`);
          await signIn();
          await openProduct();
          // 2: a rejected password says so, instead of showing up later as "no width field".
          if (onPassword(page.url())) throw new Error('storefront password not accepted');
        }
        // An empty cart before each row; a clear that fails ends the row NOT PROVEN, so an old line
        // can never add to this row's total.
        const cleared = await shop.post(`${base}/cart/clear.js`);
        if (!cleared.ok()) throw new Error(`cart clear answered ${cleared.status()}`);
        // The labelled field if there is one, else the first input/select whose name,
        // placeholder or aria-label fits (Measura's own width/height fields).
        const field = async (key) => {
          const byLabel = page.getByLabel(FIELDS[key], { exact: false });
          if (await byLabel.count()) return byLabel.first();
          const re = FALLBACK[key];
          const loose = page.locator('input, select');
          const n = await loose.count();
          for (let i = 0; i < n; i++) {
            const el = loose.nth(i);
            const words = [await el.getAttribute('name'), await el.getAttribute('placeholder'), await el.getAttribute('aria-label'), await el.getAttribute('id')].join(' ');
            if (re.test(words) && (await el.isVisible())) return el;
          }
          throw new Error(`no ${key} field on the product page`);
        };
        await (await field('width')).fill(String(row.widthIn));
        await (await field('height')).fill(String(row.heightIn));
        // Some themes have no quantity box on the product page (the test store's theme has none):
        // then the line is added as 1 and its cart quantity set after, as a customer would in the
        // cart. The page price is then read at quantity 1, which equals the per-unit price when
        // the row's 6 sq ft minimum doesn't depend on the quantity (every banner row).
        const qtyBox = await field('qty').catch((err) => {
          if (/^no qty field/.test(err.message)) return null;
          throw err;
        });
        if (qtyBox) await qtyBox.fill(String(row.qty));
        else seen.qtyVia = 'cart';
        if (row.option) await (await field('thickness')).selectOption({ label: row.option });
        await page.keyboard.press('Tab');
        await page.waitForTimeout(1500);
        // The app's price block: the first element whose class or id names the app and holds a price.
        const appPrice = page.locator(priceSelector(app)).filter({ hasText: /\d+\.\d{2}/ });
        if (await appPrice.count()) seen.pageCents = parsePrice(await appPrice.last().innerText());
        if (shotsDir) await page.screenshot({ path: `${shotsDir}/app-row-${row.id}.png`, fullPage: false });
        await page.locator('form[action*="/cart/add"] [type="submit"]').first().click();
        await page.waitForTimeout(2000);
        await page.waitForLoadState('load').catch(() => {});
        console.log(`row ${row.id}: after "Add to cart" the page is ${pathOf(page.url(), base)}`);
        if (shotsDir) await page.screenshot({ path: `${shotsDir}/app-row-${row.id}-after.png`, fullPage: false });
        if (seen.qtyVia === 'cart' && row.qty !== 1) {
          const ch = await shop.post(`${base}/cart/change.js`, { data: cartQtyChange(row.qty) });
          if (!ch.ok()) throw new Error(`cart quantity change refused (${ch.status()})`);
          await page.waitForTimeout(2000);
        }
        const cart = await readCart(shop, base);
        const items = cart.items ?? [];
        // An empty cart means "Add to cart" didn't add (button or app blocked it): no line was
        // read, so NOT PROVEN, not a FAIL of the price (Site Review low 2 on #29).
        if (!items.length) throw new Error('cart empty after "Add to cart"');
        seen.cartQty = items.reduce((n, it) => n + it.quantity, 0);
        seen.cartLineCents = items.reduce((n, it) => n + it.final_line_price, 0);
        seen.cartUnitCents = items.length === 1 ? items[0].final_price : null;
        // The variant's own Admin price x qty: if the cart line equals it, the app didn't price the
        // line. Not the cart's original_price: with a cart transform it may be the app's price.
        seen.cartVariantLineCents = variantLineCents(items, variantCents);
        const props = Object.keys(items[0].properties ?? {}).filter((k) => !k.startsWith('_'));
        console.log(`row ${row.id}: quantity set on the ${seen.qtyVia === 'cart' ? 'cart (no quantity box on the page)' : 'product page'}; cart line properties: ${props.length ? props.join(', ') : 'none'}`);
      } catch (err) {
        console.log(`row ${row.id}: ${String(err.message).split('\n')[0]}`);
      }
      results.push(judgeRow(row, rule, seen));
    }
  } finally {
    if (page.url().startsWith(base)) await inPageRequest(page).post(`${base}/cart/clear.js`).catch(() => {});
    await browser.close();
  }
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(expectedTable(loadRule()));
}
