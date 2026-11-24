// Check r1 (artwork kept on a reorder) and q2 (valid-until + duplicate), admin side, for the
// print shop's store tests (midas #1852). Sample data only: one draft order with a SAMPLE
// custom line carrying a made-up artwork reference, a sample discount, a sample shipping
// line and a valid-until metafield. Staff "Duplicate" (draftOrderDuplicate) is the staff
// reorder path; what it keeps is recorded, not assumed. Both drafts are deleted.

export const ARTWORK = { key: 'Artwork file', value: 'lab-check-sample-artwork.pdf' };
export const VALID_UNTIL = { namespace: 'custom', key: 'valid_until', type: 'date', value: '2026-12-31' };

export function sourceDraft() {
  return {
    note: 'Lab dev-store check r1/q2. SAMPLE prices. Deleted after the check.',
    tags: ['lab-check', 'reorder-dup'],
    lineItems: [
      {
        title: 'Lab check sample line (SAMPLE price)',
        quantity: 2,
        originalUnitPriceWithCurrency: { amount: '25.00', currencyCode: 'USD' },
        customAttributes: [ARTWORK, { key: 'Width (in)', value: '24' }, { key: 'Height (in)', value: '36' }],
        requiresShipping: true,
        taxable: true,
      },
    ],
    appliedDiscount: { title: 'Lab check sample discount', value: 10, valueType: 'PERCENTAGE' },
    shippingLine: { title: 'Lab check sample shipping', priceWithCurrency: { amount: '12.00', currencyCode: 'USD' } },
    metafields: [VALID_UNTIL],
  };
}

// d: { attrs: [{key,value}], discount: bool, shipping: bool, validUntil: string|null }
export function compareDuplicate(src, dup) {
  const has = (d) => d.attrs.some((a) => a.key === ARTWORK.key && a.value === ARTWORK.value);
  const rows = [
    ['artwork property on the line', has(src), has(dup)],
    ['all line properties', src.attrs.length, dup.attrs.length],
    ['order discount', src.discount, dup.discount],
    ['shipping line', src.shipping, dup.shipping],
    ['valid-until metafield', src.validUntil, dup.validUntil],
  ];
  const lines = rows.map(([k, a, b]) => `${k}: source ${a ?? 'none'}, duplicate ${b ?? 'none'}`);
  const failures = [];
  if (!has(src)) failures.push('source draft did not keep the artwork property');
  if (!has(dup)) failures.push('duplicate lost the artwork property');
  return { lines, failures };
}
