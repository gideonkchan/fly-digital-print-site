// Check q1 (his 5-step quote flow), admin side, for the print shop's store tests (midas #1852).
// The bar is the example on his current quote screen (PM relay 7121867207): a printed car-wrap
// film, 150 x 44 in, lamination + contour cut, qty 1, quoted US$642.00, tax 0. Staff types the
// line price (he prices each quote by hand), the discount % and free shipping; the draft must
// total exactly his figure and carry an invoice link. The invoice is NOT sent (that emails the
// buyer); sending it and paying at the invoice checkout stay in the manual run.
// The discount % field is exercised with draftOrderCalculate (nothing is saved) at a SAMPLE 10%.

export const QUOTE = {
  title: 'Printed car-wrap film (his quote screen example)',
  widthIn: 150,
  heightIn: 44,
  finishing: 'Lamination + contour cut',
  qty: 1,
  quotedCents: 64200,
  taxCents: 0,
};
export const SAMPLE_DISCOUNT_PCT = 10;
export const VALID_DAYS = 30;

const money = (cents) => (cents / 100).toFixed(2);
const toCents = (amount) => Math.round(Number(amount) * 100);

// His screen's "Valid until" is 30 days after the quote. Date only (YYYY-MM-DD, UTC).
export function validUntil(today, days = VALID_DAYS) {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days));
  return d.toISOString().slice(0, 10);
}

// discountPct = 0 is his example; a non-zero value adds a staff % discount on the whole quote.
export function quoteInput({ today = new Date(), discountPct = 0 } = {}) {
  const input = {
    note: 'Lab dev-store check q1, quote-flow. His quote screen example rebuilt; no customer. Deleted after the check.',
    tags: ['lab-check', 'quote-flow'],
    taxExempt: true,
    lineItems: [
      {
        title: QUOTE.title,
        quantity: QUOTE.qty,
        originalUnitPriceWithCurrency: { amount: money(QUOTE.quotedCents / QUOTE.qty), currencyCode: 'USD' },
        customAttributes: [
          { key: 'Width (in)', value: String(QUOTE.widthIn) },
          { key: 'Height (in)', value: String(QUOTE.heightIn) },
          { key: 'Finishing', value: QUOTE.finishing },
          { key: 'Artwork file', value: 'lab-check-sample-artwork.pdf' },
        ],
        requiresShipping: true,
        taxable: true,
      },
    ],
    shippingLine: { title: 'Free shipping', priceWithCurrency: { amount: '0.00', currencyCode: 'USD' } },
    metafields: [{ namespace: 'custom', key: 'valid_until', type: 'date', value: validUntil(today) }],
  };
  if (discountPct) input.appliedDiscount = { title: `Lab check SAMPLE ${discountPct}%`, value: discountPct, valueType: 'PERCENTAGE' };
  return input;
}

// Expected total after a staff % discount on the whole quote, half-up to the cent.
export function expectedCents(discountPct = 0) {
  return QUOTE.quotedCents - Math.round((QUOTE.quotedCents * discountPct) / 100);
}

// d: { total, subtotal, tax, shipping (amount strings), invoiceUrl?, status?, validUntil? }
export function judgeQuote(d, { discountPct = 0, saved = true } = {}) {
  const want = expectedCents(discountPct);
  const rows = [
    ['total', toCents(d.total), want],
    ['tax', toCents(d.tax), QUOTE.taxCents],
    ['shipping', toCents(d.shipping), 0],
  ];
  const label = discountPct ? `with SAMPLE ${discountPct}% discount (calculate only)` : 'his example';
  const lines = rows.map(([k, got, exp]) => `${got === exp ? 'ok  ' : 'FAIL'} ${label}: ${k} store ${money(got)}, expected ${money(exp)}`);
  const failures = rows.filter(([, got, exp]) => got !== exp).map(([k]) => `${label}: ${k} differs`);
  if (saved) {
    const link = typeof d.invoiceUrl === 'string' && d.invoiceUrl.startsWith('https://');
    lines.push(`${link ? 'ok  ' : 'FAIL'} invoice link present (not sent): ${link ? 'yes' : 'no'}`);
    if (!link) failures.push('no invoice link');
    lines.push(`valid-until metafield: ${d.validUntil ?? 'none'}; status: ${d.status ?? 'unknown'}`);
    if (!d.validUntil) failures.push('valid-until metafield not kept');
  }
  return { lines, failures };
}
