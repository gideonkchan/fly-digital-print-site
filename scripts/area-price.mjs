// Area pricing for the print shop's store checks (midas #1852, check (i)).
// Pure functions, money in integer cents. The default rule is pricing-client.json: a fit to the
// client's own 8 quoted rows (24 Nov). pricing-sample.json is the earlier typed-in SAMPLE rule.
// Rule: each side rounds up to the next whole inch unless the product says sizeRounding "none";
// billed sq ft per line = max(sq ft x qty, minLineSqFt); unit = billed sq ft x (rate + option
// add-on) / qty, rounded half up to the cent, never below minUnitCents; the highest quantity
// break the quantity reaches takes its percent off the unit price (rounded half up);
// line = unit x qty.
// Run `node scripts/area-price.mjs` to print the table without touching any store.
import { readFileSync } from 'node:fs';

export function loadRule(path = new URL('./pricing-client.json', import.meta.url)) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const roundHalfUp = (x) => Math.floor(x + 0.5 + 1e-9);

export function areaPrice(row, rule) {
  const product = rule.products[row.sku];
  if (!product) throw new Error(`no rule for SKU ${row.sku}`);
  if (!(row.widthIn > 0 && row.heightIn > 0 && Number.isInteger(row.qty) && row.qty > 0)) {
    throw new Error(`bad size or quantity for ${row.sku}`);
  }
  const options = product.options ?? {};
  if (Object.keys(options).length && !(row.option in options)) {
    throw new Error(`${row.sku} needs an option: ${Object.keys(options).join(', ')}`);
  }
  const exact = product.sizeRounding === 'none';
  const w = exact ? row.widthIn : Math.ceil(row.widthIn);
  const h = exact ? row.heightIn : Math.ceil(row.heightIn);
  const sqIn = w * h;
  const billedSqFt = Math.max((sqIn * row.qty) / 144, product.minLineSqFt ?? 0);
  const rate = product.ratePerSqFtCents + (options[row.option] ?? 0);
  const base = Math.max(product.minUnitCents ?? 0, roundHalfUp((billedSqFt * rate) / row.qty));
  const brk = (rule.breaks ?? []).filter((b) => row.qty >= b.minQty).sort((a, b) => b.minQty - a.minQty)[0];
  const unitCents = brk ? roundHalfUp((base * (100 - brk.pctOff)) / 100) : base;
  return { billedWidthIn: w, billedHeightIn: h, sqFt: sqIn / 144, baseUnitCents: base, pctOff: brk?.pctOff ?? 0, unitCents, lineCents: unitCents * row.qty };
}

// How the rule's line compares with the client's own quoted price for that row, if any.
export function quoteNote(row, p) {
  if (row.quotedCents === undefined) return '';
  const same = row.quotedCents === p.lineCents;
  return `; his quote ${money(row.quotedCents)}: ${same ? 'same to the cent' : 'DIFFERS'}${row.pending ? ` (pending: ${row.pending})` : ''}`;
}

export const money = (cents) => (cents / 100).toFixed(2);

export function rowLabel(row, rule) {
  const opt = row.option ? ` ${row.option}` : '';
  return `${rule.products[row.sku].title}${opt} [${row.sku}] ${row.widthIn}x${row.heightIn} in x${row.qty}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rule = loadRule(process.argv[2] ? new URL(process.argv[2], `file://${process.cwd()}/`) : undefined);
  console.log(rule.status);
  for (const row of rule.rows) {
    const p = areaPrice(row, rule);
    console.log(`${rowLabel(row, rule)}: billed ${p.billedWidthIn}x${p.billedHeightIn} in, unit ${money(p.unitCents)}${p.pctOff ? ` (-${p.pctOff}%)` : ''}, line ${money(p.lineCents)}${quoteNote(row, p)}`);
  }
}
