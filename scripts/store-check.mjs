// Dev-store checks for the print shop's store tests (midas #1852, T801 = C).
// Usage: node scripts/store-check.mjs <check>
// Needs SHOPIFY_DEV_CLIENT_ID, SHOPIFY_DEV_CLIENT_SECRET (GitHub Actions secrets) and
// SHOPIFY_STORE (the test store's subdomain). Gets a 24-hour Admin API token with the
// client credentials grant, masks it in the Actions log, and never prints it, the
// credentials, or any customer data. Test store only: it refuses any other store.

import { areaPrice, loadRule, money, quoteNote, rowLabel } from './area-price.mjs';
import { compareDuplicate, sourceDraft, VALID_UNTIL } from './reorder-dup.mjs';
import { judgeQuote, quoteInput, SAMPLE_DISCOUNT_PCT } from './quote-flow.mjs';
import { BASIC_CAVEAT, NOT_IN_RUN, PRODUCTS, adminVariantCents, appFor, expectedTable, judgeAll, skusFor, storefrontRun, testProductInput } from './app-price.mjs';
import { SAMPLE, cleanupSample, companyInput, draftForLocation, judgeTax, locationInput } from './company-tax.mjs';

const API_VERSION = '2026-10';
const ALLOWED_STORES = ['midas-print-test'];
const EXPECTED_SCOPES = [
  'write_products',
  'write_publications',
  'write_customers',
  'write_draft_orders',
  'read_orders',
  'write_markets',
  'write_themes',
];

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

export async function getToken({ store, clientId, clientSecret, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://${store}.myshopify.com/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    // The error body can echo request details, so only its status and error code are shown.
    let code = '';
    try {
      code = (await res.json()).error ?? '';
    } catch {
      code = '';
    }
    throw new Error(`token request refused: HTTP ${res.status}${code ? ` (${code})` : ''}`);
  }
  const body = await res.json();
  if (!body.access_token) throw new Error('token response had no access_token');
  return { token: body.access_token, scopes: String(body.scope ?? '').split(',').filter(Boolean) };
}

export async function admin({ store, token, query, variables = {}, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://${store}.myshopify.com/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Admin API: HTTP ${res.status}`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(`Admin API: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.data;
}

// Scopes write_x imply read_x, so a granted write scope satisfies an expected read scope.
export function missingScopes(granted, expected = EXPECTED_SCOPES) {
  const has = new Set(granted);
  return expected.filter((s) => !has.has(s) && !(s.startsWith('read_') && has.has(`write_${s.slice(5)}`)));
}

const DRAFT_CREATE = `mutation($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id lineItems(first: 50) { nodes { sku quantity originalUnitPriceSet { shopMoney { amount } } originalTotalSet { shopMoney { amount } } } } subtotalPriceSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;
const DRAFT_DELETE = `mutation($input: DraftOrderDeleteInput!) { draftOrderDelete(input: $input) { deletedId userErrors { field message } } }`;

const DRAFT_FIELDS = `id lineItems(first: 5) { nodes { customAttributes { key value } } } appliedDiscount { title } shippingLine { title } metafield(namespace: "custom", key: "valid_until") { value }`;
const DUP_CREATE = `mutation($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { ${DRAFT_FIELDS} } userErrors { field message } } }`;
const DUP = `mutation($id: ID!) { draftOrderDuplicate(id: $id) { draftOrder { ${DRAFT_FIELDS} } userErrors { field message } } }`;
const readDraft = (d) => ({
  attrs: d.lineItems.nodes[0]?.customAttributes ?? [],
  discount: Boolean(d.appliedDiscount),
  shipping: Boolean(d.shippingLine),
  validUntil: d.metafield?.value ?? null,
});

const COMPANY_CREATE = `mutation($input: CompanyCreateInput!) {
  companyCreate(input: $input) {
    company { id contacts(first: 1) { nodes { id customer { id } } } contactRoles(first: 5) { nodes { id name } } locations(first: 5) { nodes { id name taxSettings { taxExempt } } } }
    userErrors { field message }
  }
}`;
const LOCATION_CREATE = `mutation($companyId: ID!, $input: CompanyLocationInput!) {
  companyLocationCreate(companyId: $companyId, input: $input) { companyLocation { id name taxSettings { taxExempt } } userErrors { field message } }
}`;
const TAX_UPDATE = `mutation($id: ID!, $exempt: Boolean) {
  companyLocationTaxSettingsUpdate(companyLocationId: $id, taxExempt: $exempt) { companyLocation { id taxSettings { taxExempt } } userErrors { field message } }
}`;
const ASSIGN_ROLE = `mutation($contactId: ID!, $roleId: ID!, $locationId: ID!) {
  companyContactAssignRole(companyContactId: $contactId, companyContactRoleId: $roleId, companyLocationId: $locationId) { userErrors { field message } }
}`;
const DRAFT_TAX = `mutation($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id totalTaxSet { shopMoney { amount } } } userErrors { field message } } }`;
const COMPANY_DELETE = `mutation($id: ID!) { companyDelete(id: $id) { deletedCompanyId userErrors { field message } } }`;
const CUSTOMER_DELETE = `mutation($input: CustomerDeleteInput!) { customerDelete(input: $input) { deletedCustomerId userErrors { field message } } }`;

const MONEY = (f) => `${f} { shopMoney { amount } }`;
const QUOTE_TOTALS = `${MONEY('totalPriceSet')} ${MONEY('subtotalPriceSet')} ${MONEY('totalTaxSet')} ${MONEY('totalShippingPriceSet')}`;
const QUOTE_CREATE = `mutation($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id status invoiceUrl ${QUOTE_TOTALS} metafield(namespace: "custom", key: "valid_until") { value } } userErrors { field message } } }`;
const QUOTE_CALC = `mutation($input: DraftOrderInput!) { draftOrderCalculate(input: $input) { calculatedDraftOrder { ${QUOTE_TOTALS} } userErrors { field message } } }`;
const readTotals = (d) => ({
  total: d.totalPriceSet.shopMoney.amount,
  subtotal: d.subtotalPriceSet.shopMoney.amount,
  tax: d.totalTaxSet.shopMoney.amount,
  shipping: d.totalShippingPriceSet.shopMoney.amount,
});

const APP_PRODUCT_FIELDS = 'id title handle status onlineStore: publishedOnPublication(publicationId: $pub) variants(first: 20) { nodes { legacyResourceId price } }';
const APP_PRODUCTS = `query($q: String!, $pub: ID!) { products(first: 5, query: $q) { nodes { ${APP_PRODUCT_FIELDS} } } }`;
const APP_PRODUCT = `query($id: ID!, $pub: ID!) { product(id: $id) { ${APP_PRODUCT_FIELDS} } }`;
const PRODUCT_CREATE = `mutation($product: ProductCreateInput!) { productCreate(product: $product) { product { id variants(first: 1) { nodes { id } } } userErrors { field message } } }`;
const VARIANTS_UPDATE = `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } } }`;
const PUBLICATIONS = `{ publications(first: 20) { nodes { id name } } }`;
const PRODUCT_STATUS = `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id status } userErrors { message } } }`;
const PUBLISH = (verb) => `mutation($id: ID!, $pub: ID!) { ${verb}(id: $id, input: [{ publicationId: $pub }]) { userErrors { message } } }`;

const toCents = (amount) => Math.round(Number(amount) * 100);

// One draft-order line per row: a custom line at the rule's unit price, with the size and
// option kept as line attributes (what his quote screen shows). No customer, no address.
export function draftInput(rule) {
  return {
    note: 'Lab dev-store check (i), area-draft. Rule fitted to the client\'s 8 quoted rows (not his confirmed formula). Deleted after the check.',
    tags: ['lab-check', 'area-draft'],
    lineItems: rule.rows.map((row) => {
      const p = areaPrice(row, rule);
      const attrs = [
        { key: 'Width (in)', value: String(row.widthIn) },
        { key: 'Height (in)', value: String(row.heightIn) },
        { key: 'Billed size (in)', value: `${p.billedWidthIn} x ${p.billedHeightIn}` },
      ];
      if (row.option) attrs.push({ key: 'Option', value: row.option });
      return {
        title: rule.products[row.sku].title,
        sku: row.sku,
        quantity: row.qty,
        originalUnitPriceWithCurrency: { amount: money(p.unitCents), currencyCode: rule.currency },
        customAttributes: attrs,
        requiresShipping: true,
        taxable: true,
      };
    }),
  };
}

// Compares what the store computed with the rule, to the cent. Returns the failure lines.
export function compareDraft(draft, rule) {
  const failures = [];
  const lines = draft.lineItems.nodes;
  if (lines.length !== rule.rows.length) failures.push(`expected ${rule.rows.length} lines, store has ${lines.length}`);
  let expectedSubtotal = 0;
  rule.rows.forEach((row, i) => {
    const p = areaPrice(row, rule);
    expectedSubtotal += p.lineCents;
    const line = lines[i];
    if (!line) return;
    const unit = toCents(line.originalUnitPriceSet.shopMoney.amount);
    const total = toCents(line.originalTotalSet.shopMoney.amount);
    const ok = line.sku === row.sku && line.quantity === row.qty && unit === p.unitCents && total === p.lineCents;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${rowLabel(row, rule)}: rule ${money(p.unitCents)} / ${money(p.lineCents)}, store ${money(unit)} / ${money(total)}${quoteNote(row, p)}`);
    if (!ok) failures.push(`row ${i + 1} differs`);
  });
  const subtotal = toCents(draft.subtotalPriceSet.shopMoney.amount);
  console.log(`Subtotal: rule ${money(expectedSubtotal)}, store ${money(subtotal)} ${draft.subtotalPriceSet.shopMoney.currencyCode}`);
  if (subtotal !== expectedSubtotal) failures.push('subtotal differs');
  return failures;
}

const CHECKS = {
  // Proves the app is installed, the secrets work and the scopes are right. Reads shop
  // settings only (plan, currency), no products, customers or orders.
  async connect({ store, token, scopes }) {
    const data = await admin({
      store,
      token,
      query: `{ shop { plan { partnerDevelopment shopifyPlus publicDisplayName } currencyCode } }`,
    });
    const plan = data.shop.plan;
    console.log(`Store: ${store} (development store: ${plan.partnerDevelopment ? 'yes' : 'no'}; plan: ${plan.publicDisplayName}; Plus: ${plan.shopifyPlus ? 'yes' : 'no'})`);
    console.log(`Currency: ${data.shop.currencyCode}`);
    console.log(`Scopes granted: ${scopes.join(', ') || '(none listed)'}`);
    const missing = missingScopes(scopes);
    if (!plan.partnerDevelopment) fail('this is not a development store; stopping');
    if (missing.length) fail(`missing scopes: ${missing.join(', ')}`);
    console.log('PASS: connect');
  },

  // Check (i), the part that works on Basic with no app: the client's 8 quoted rows priced by
  // the fitted rule (pricing-client.json) as custom lines on one draft order (the start of his quote flow), read back
  // and compared to the cent, then the draft is deleted. Needs write_draft_orders only.
  async 'area-draft'({ store, token }) {
    const rule = loadRule();
    console.log(rule.status);
    const created = await admin({ store, token, query: DRAFT_CREATE, variables: { input: draftInput(rule) } });
    const { draftOrder, userErrors } = created.draftOrderCreate;
    if (userErrors.length) fail(`draftOrderCreate: ${userErrors.map((e) => e.message).join('; ')}`);
    let failures;
    try {
      failures = compareDraft(draftOrder, rule);
    } finally {
      const del = await admin({ store, token, query: DRAFT_DELETE, variables: { input: { id: draftOrder.id } } });
      const errs = del.draftOrderDelete.userErrors;
      console.log(errs.length ? `Draft not deleted: ${errs.map((e) => e.message).join('; ')}` : 'Draft deleted.');
    }
    if (failures.length) fail(`area-draft: ${failures.join('; ')}`);
    const quoted = rule.rows.filter((r) => r.quotedCents !== undefined);
    const same = quoted.filter((r) => r.quotedCents === areaPrice(r, rule).lineCents).length;
    console.log(`His quotes: ${same} of ${quoted.length} rows same to the cent; pending: ${rule.rows.filter((r) => r.pending).length}`);
    console.log('PASS: area-draft (store = rule to the cent; rule fitted to his rows, not his confirmed formula)');
  },

  // Checks (iii) admin side + (iv) draft path: a sample reseller company with two California
  // locations, one tax-exempt; one draft order per location with the same taxable line; the
  // exempt one must carry 0 tax and the other California tax. Deletes everything it made.
  // The storefront half of (iii) (prices hidden, account request, approval) is a manual run.
  async 'company-tax'({ store, token }) {
    const q = (query, variables) => admin({ store, token, query, variables });
    const errs = (e) => e.map((x) => `${x.field ? `${[].concat(x.field).join('.')}: ` : ''}${x.message}`).join('; ');
    const made = await q(COMPANY_CREATE, { input: companyInput() });
    if (made.companyCreate.userErrors.length) fail(`companyCreate: ${errs(made.companyCreate.userErrors)}`);
    const company = made.companyCreate.company;
    console.log(`(iii) company created: yes (${company.locations.nodes.length} location, ${company.contacts.nodes.length} contact)`);
    const contact = company.contacts.nodes[0];
    let failures = [];
    let notProven = false;
    try {
      const second = SAMPLE.locations[1];
      const loc = await q(LOCATION_CREATE, { companyId: company.id, input: locationInput(second) });
      if (loc.companyLocationCreate.userErrors.length) throw new Error(`companyLocationCreate: ${errs(loc.companyLocationCreate.userErrors)}`);
      const locations = [company.locations.nodes[0], loc.companyLocationCreate.companyLocation];
      const role = company.contactRoles.nodes[0];
      const results = [];
      for (const [i, l] of locations.entries()) {
        const t = await q(TAX_UPDATE, { id: l.id, exempt: SAMPLE.locations[i].exempt });
        if (t.companyLocationTaxSettingsUpdate.userErrors.length) throw new Error(`companyLocationTaxSettingsUpdate (${l.name}): ${errs(t.companyLocationTaxSettingsUpdate.userErrors)}`);
        l.taxSettings = t.companyLocationTaxSettingsUpdate.companyLocation.taxSettings;
        if (role) {
          const a = await q(ASSIGN_ROLE, { contactId: contact.id, roleId: role.id, locationId: l.id });
          const e = a.companyContactAssignRole.userErrors;
          if (e.length) console.log(`role on ${l.name}: ${errs(e)}`);
        }
        const d = await q(DRAFT_TAX, { input: draftForLocation({ companyId: company.id, locationId: l.id, contactId: contact.id }) });
        if (d.draftOrderCreate.userErrors.length) throw new Error(`draftOrderCreate (${l.name}): ${errs(d.draftOrderCreate.userErrors)}`);
        const draft = d.draftOrderCreate.draftOrder;
        results.push({ name: l.name, exempt: SAMPLE.locations[i].exempt, taxExemptRead: Boolean(l.taxSettings?.taxExempt), taxCents: Math.round(Number(draft.totalTaxSet.shopMoney.amount) * 100) });
        const del = await q(DRAFT_DELETE, { input: { id: draft.id } });
        if (del.draftOrderDelete.userErrors.length) console.log(`Draft not deleted: ${errs(del.draftOrderDelete.userErrors)}`);
      }
      const j = judgeTax(results);
      j.lines.forEach((l) => console.log(l));
      failures = j.failures;
      notProven = j.notProven;
    } finally {
      const msgs = (e) => e.map((x) => x.message);
      await cleanupSample({
        deleteCompany: async () => msgs((await q(COMPANY_DELETE, { id: company.id })).companyDelete.userErrors),
        deleteCustomer: contact?.customer?.id
          ? async () => msgs((await q(CUSTOMER_DELETE, { input: { id: contact.customer.id } })).customerDelete.userErrors)
          : null,
      });
    }
    if (failures.length) fail(`company-tax: ${failures.join('; ')}`);
    if (notProven) fail('company-tax: the taxed location also shows 0 tax, so California collection is off on the store; (iv) not proven (store setting, manual step)');
    console.log('PASS: company-tax (draft path; checkout and invoice paths are the manual run)');
  },

  // Checks r1 + q2, admin side: staff duplicate of a quote draft. Records what is kept
  // (artwork property, discount, shipping, valid-until metafield); fails only if the
  // artwork property is lost. Customer "Buy again" and the Flow reminder are manual runs.
  async 'reorder-dup'({ store, token }) {
    const q = (query, variables) => admin({ store, token, query, variables });
    const errs = (e) => e.map((x) => x.message).join('; ');
    const c = await q(DUP_CREATE, { input: sourceDraft() });
    if (c.draftOrderCreate.userErrors.length) fail(`draftOrderCreate: ${errs(c.draftOrderCreate.userErrors)}`);
    const src = c.draftOrderCreate.draftOrder;
    let dup;
    let result;
    try {
      const d = await q(DUP, { id: src.id });
      if (d.draftOrderDuplicate.userErrors.length) throw new Error(`draftOrderDuplicate: ${errs(d.draftOrderDuplicate.userErrors)}`);
      dup = d.draftOrderDuplicate.draftOrder;
      result = compareDuplicate(readDraft(src), readDraft(dup));
      result.lines.forEach((l) => console.log(l));
      console.log(`valid-until set as ${VALID_UNTIL.namespace}.${VALID_UNTIL.key} (${VALID_UNTIL.type})`);
    } finally {
      for (const x of [src, dup].filter(Boolean)) {
        const del = await q(DRAFT_DELETE, { input: { id: x.id } });
        console.log(del.draftOrderDelete.userErrors.length ? `Draft not deleted: ${errs(del.draftOrderDelete.userErrors)}` : 'Draft deleted.');
      }
    }
    if (result.failures.length) fail(`reorder-dup: ${result.failures.join('; ')}`);
    console.log('PASS: reorder-dup (staff duplicate keeps the artwork property; other rows are recorded)');
  },

  // Check q1, admin side: his quote screen example (car-wrap film 150 x 44 in, lamination +
  // contour cut, qty 1, US$642.00, tax 0) rebuilt as a draft order with free shipping and a
  // 30-day valid-until; must total his figure to the cent and carry an invoice link (not sent).
  // The discount % is exercised with draftOrderCalculate (saves nothing). Deletes the draft.
  async 'quote-flow'({ store, token }) {
    const q = (query, variables) => admin({ store, token, query, variables });
    const errs = (e) => e.map((x) => x.message).join('; ');
    const failures = [];
    const c = await q(QUOTE_CREATE, { input: quoteInput() });
    if (c.draftOrderCreate.userErrors.length) fail(`draftOrderCreate: ${errs(c.draftOrderCreate.userErrors)}`);
    const draft = c.draftOrderCreate.draftOrder;
    try {
      const a = judgeQuote({ ...readTotals(draft), invoiceUrl: draft.invoiceUrl, status: draft.status, validUntil: draft.metafield?.value });
      a.lines.forEach((l) => console.log(l));
      failures.push(...a.failures);
      const k = await q(QUOTE_CALC, { input: quoteInput({ discountPct: SAMPLE_DISCOUNT_PCT }) });
      if (k.draftOrderCalculate.userErrors.length) throw new Error(`draftOrderCalculate: ${errs(k.draftOrderCalculate.userErrors)}`);
      const b = judgeQuote(readTotals(k.draftOrderCalculate.calculatedDraftOrder), { discountPct: SAMPLE_DISCOUNT_PCT, saved: false });
      b.lines.forEach((l) => console.log(l));
      failures.push(...b.failures);
    } finally {
      const del = await q(DRAFT_DELETE, { input: { id: draft.id } });
      console.log(del.draftOrderDelete.userErrors.length ? `Draft not deleted: ${errs(del.draftOrderDelete.userErrors)}` : 'Draft deleted.');
    }
    if (failures.length) fail(`quote-flow: ${failures.join('; ')}`);
    console.log('PASS: quote-flow (draft = his US$642.00 to the cent; sending the invoice and paying at its checkout are the manual run)');
  },
};

// A test product the store lacks (the click list's product step was never done) is made here,
// as a hidden draft at its rate per square foot (testProductInput), and read back by id because
// the product search can lag behind a new product. It stays as a draft after the run, like the
// click list's products; the price app's rule on it is still set by hand in the app's admin.
const userErrors = (r) => (r.userErrors ?? []).map((e) => e.message).join('; ');
export async function findOrMakeTestProduct(q, sku, pub, log = console.log) {
  const { product, variant } = testProductInput(sku);
  const r = await q(APP_PRODUCTS, { q: `title:'${product.title}'`, pub });
  const hit = r.products.nodes.find((n) => n.title === product.title);
  if (hit) return hit;
  const c = (await q(PRODUCT_CREATE, { product })).productCreate;
  if (userErrors(c) || !c.product) throw new Error(`app-price: productCreate: ${userErrors(c) || 'no product returned'}`);
  const leftBehind = (why) => new Error(`app-price: "${product.title}" (${c.product.id}) was made but its price was not set, so fix or remove it by hand before the next run: ${why}`);
  let u;
  try {
    u = (await q(VARIANTS_UPDATE, { productId: c.product.id, variants: [{ id: c.product.variants.nodes[0].id, ...variant }] })).productVariantsBulkUpdate;
  } catch (e) {
    throw leftBehind(e.message);
  }
  if (userErrors(u)) throw leftBehind(userErrors(u));
  log(`Made the test product "${product.title}" as a hidden draft at US$${variant.price} (it was missing). Its price rule in the app is still set by hand.`);
  return { ...(await q(APP_PRODUCT, { id: c.product.id, pub })).product, made: true };
}

// Check (i) through the app (T823): the two test products are made active and put on the Online
// Store channel for the run (the dev store is password-protected, so nobody outside sees them),
// the storefront run reads the product page and the cart for each row, then both go back to how
// they were. Needs SHOPIFY_DEV_STOREFRONT_PASSWORD; without it, prints the manual checklist.
CHECKS['app-price'] = async ({ store, token }) => {
  const q = (query, variables) => admin({ store, token, query, variables });
  const rule = loadRule();
  const scope = process.env.APP_PRICE_PRODUCTS || 'both';
  const app = appFor(process.env.APP_PRICE_APP);
  const skus = skusFor(scope, app);
  console.log(rule.status);
  console.log(`App: ${app.name}. Products in this run: ${skus ? 'banner only (free plan: 1 product or 1 calculator)' : 'banner and coroplast'}`);
  console.log(expectedTable(rule, skus));
  // Printed before the browser run so a run that stops early still lists them (Site Review nit on #34).
  for (const r of app.adminReads ?? []) console.log(`Read in ${app.name}'s admin this run: ${r}`);
  const password = process.env.SHOPIFY_DEV_STOREFRONT_PASSWORD;
  if (!password) fail('app-price: no storefront password secret, so the browser run cannot open the store; use the table above as the manual checklist (NOT PROVEN until run)');
  const pubs = (await q(PUBLICATIONS)).publications.nodes;
  const online = pubs.find((p) => p.name === 'Online Store');
  if (!online) fail('app-price: no Online Store publication');
  const found = {};
  for (const sku of Object.keys(PRODUCTS).filter((k) => !skus || skus.includes(k))) {
    const hit = await findOrMakeTestProduct(q, sku, online.id);
    found[sku] = { ...hit, published: hit.onlineStore };
  }
  // A product made in this run has no price rule in the app yet, so its storefront run could only
  // fail: stop here and say what to do instead.
  const made = Object.values(found).filter((p) => p.made).map((p) => `"${p.title}"`);
  if (made.length) fail(`app-price: NOT PROVEN: made ${made.join(' and ')} in this run; set its price rule in ${app.name}'s admin, then run the check again`);
  const restore = [];
  let results;
  try {
    for (const p of Object.values(found)) {
      if (p.status !== 'ACTIVE') {
        const u = await q(PRODUCT_STATUS, { product: { id: p.id, status: 'ACTIVE' } });
        if (u.productUpdate.userErrors.length) throw new Error(`productUpdate: ${u.productUpdate.userErrors.map((e) => e.message).join('; ')}`);
        restore.push(() => q(PRODUCT_STATUS, { product: { id: p.id, status: p.status } }));
      }
      if (!p.published) {
        const pr = await q(PUBLISH('publishablePublish'), { id: p.id, pub: online.id });
        if (pr.publishablePublish.userErrors.length) throw new Error(`publishablePublish "${p.title}": ${pr.publishablePublish.userErrors.map((e) => e.message).join('; ')}`);
        restore.push(() => q(PUBLISH('publishableUnpublish'), { id: p.id, pub: online.id }));
      }
    }
    const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
    const chromium = pw.chromium ?? pw.default.chromium;
    // Each variant's own price from the Admin API (not the cart's original_price, which a cart
    // transform may already have changed; Site Review low on #32).
    const variantCents = adminVariantCents(Object.values(found));
    results = await storefrontRun({ store, password, rule, chromium, handles: Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.handle])), shotsDir: process.env.APP_SHOTS_DIR, skus, app, variantCents });
  } finally {
    for (const undo of restore.reverse()) await undo().catch((e) => console.log(`restore: ${e.message}`));
    console.log(restore.length ? 'Test products put back as they were.' : 'Test products unchanged.');
  }
  for (const r of results) console.log(`${r.verdict.padEnd(10)} row ${r.id}: expected ${r.expectedUnit} each / ${r.expectedLine}; rounding seen: ${r.rounding ?? '-'}${r.notes.length ? `; ${r.notes.join('; ')}` : ''}`);
  const { needs, overall, products, partial } = judgeAll(results);
  console.log(BASIC_CAVEAT);
  for (const [k, v] of Object.entries(needs)) console.log(`${v}: ${k}`);
  if (overall !== 'PASS') fail(`app-price: ${overall} (a NOT PROVEN counts as a fail)`);
  if (partial) console.log(`PASS for ${products.join(', ')} only: the needs marked ${NOT_IN_RUN} are not proven and need the other product.`);
  else console.log('PASS: app-price (product page and cart = rule to the cent, Quantity read, half up)');
};

async function main() {
  const name = process.argv[2];
  const check = CHECKS[name];
  if (!check) fail(`unknown check "${name}"; known: ${Object.keys(CHECKS).join(', ')}`);
  const store = process.env.SHOPIFY_STORE;
  if (!ALLOWED_STORES.includes(store)) fail('SHOPIFY_STORE is not the test store');
  const clientId = process.env.SHOPIFY_DEV_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_DEV_CLIENT_SECRET;
  if (!clientId || !clientSecret) fail('the two repository secrets are not set yet (T805)');
  const { token, scopes } = await getToken({ store, clientId, clientSecret });
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${token}`);
  await check({ store, token, scopes });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => fail(err.message));
}
