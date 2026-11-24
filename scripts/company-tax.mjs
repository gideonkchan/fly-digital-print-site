// Checks (iii) admin side and (iv) for the print shop's store tests (midas #1852, T801 = C).
// Sample data only: one made-up reseller company ("Lab check sample reseller") with a
// made-up contact on example.com and two California locations, one tax-exempt. Nothing
// here is a real customer, and everything it creates is deleted at the end.

export const SAMPLE = {
  company: 'Lab check sample reseller',
  contact: { firstName: 'Sample', lastName: 'Reseller', email: 'lab-check-sample-reseller@example.com' },
  // A made-up street on a real Los Angeles ZIP, so California tax applies if it is switched on.
  address: { address1: '1 Sample Street', city: 'Los Angeles', zoneCode: 'CA', zip: '90012', countryCode: 'US' },
  locations: [
    { name: 'Sample CA location, tax-exempt', exempt: true },
    { name: 'Sample CA location, taxed', exempt: false },
  ],
  line: { title: 'Lab check sample line (SAMPLE price)', amount: '100.00', quantity: 1 },
};

export function companyInput(sample = SAMPLE) {
  const first = sample.locations[0];
  return {
    company: { name: sample.company, note: 'Lab dev-store check (iii)/(iv). Sample data. Deleted after the check.' },
    companyContact: { ...sample.contact },
    companyLocation: {
      name: first.name,
      shippingAddress: { ...sample.address },
      billingSameAsShipping: true,
    },
  };
}

// The exempt flag is not part of CompanyLocationInput (API 2026-10); it is set afterwards
// with companyLocationTaxSettingsUpdate.
export function locationInput(loc, sample = SAMPLE) {
  return {
    name: loc.name,
    shippingAddress: { ...sample.address },
    billingSameAsShipping: true,
  };
}

export function mailingAddress({ zoneCode, ...rest }) {
  return { ...rest, provinceCode: zoneCode };
}

export function draftForLocation({ companyId, locationId, contactId }, sample = SAMPLE) {
  return {
    note: 'Lab dev-store check (iv). SAMPLE price. Deleted after the check.',
    tags: ['lab-check', 'company-tax'],
    purchasingEntity: { purchasingCompany: { companyId, companyLocationId: locationId, companyContactId: contactId } },
    // Draft orders take MailingAddressInput, which names the state provinceCode.
    shippingAddress: mailingAddress(sample.address),
    lineItems: [
      {
        title: sample.line.title,
        quantity: sample.line.quantity,
        originalUnitPriceWithCurrency: { amount: sample.line.amount, currencyCode: 'USD' },
        taxable: true,
        requiresShipping: true,
      },
    ],
  };
}

// results: [{ name, exempt, taxExemptRead, taxCents }]. Pass needs: the flag read back as
// set, the exempt location at 0 tax, and the taxed one above 0. A taxed location at 0 means
// California collection is off on the store, which is "not proven", not a pass.
export function judgeTax(results) {
  const lines = [];
  const failures = [];
  let notProven = false;
  for (const r of results) {
    lines.push(`${r.name}: exempt flag set ${r.exempt ? 'yes' : 'no'}, read back ${r.taxExemptRead ? 'yes' : 'no'}, draft tax ${(r.taxCents / 100).toFixed(2)} USD`);
    if (r.taxExemptRead !== r.exempt) failures.push(`${r.name}: exempt flag not kept`);
    if (r.exempt && r.taxCents !== 0) failures.push(`${r.name}: exempt location was charged tax`);
    if (!r.exempt && r.taxCents === 0) notProven = true;
  }
  return { lines, failures, notProven };
}

// Cleanup that always tries every step (Site Review low on #24/#25): a throw or error on
// the company delete must not skip the sample customer delete. Each step runs in its own
// try; returns what was left behind so the run can say so.
export async function cleanupSample({ deleteCompany, deleteCustomer, log = console.log }) {
  const left = [];
  const step = async (label, fn) => {
    if (!fn) return;
    try {
      const errors = await fn();
      if (errors && errors.length) { left.push(label); log(`${label} not deleted: ${errors.join('; ')}`); }
      else log(`${label} deleted.`);
    } catch (e) {
      left.push(label);
      log(`${label} not deleted: ${e && e.message ? e.message : String(e)}`);
    }
  };
  await step('Sample company', deleteCompany);
  await step('Sample customer', deleteCustomer);
  return left;
}
