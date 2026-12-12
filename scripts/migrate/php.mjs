// Decodes PHP serialize() text, as the old store keeps order-line options (`product_options`).
// Supports: N; b:; i:; d:; s:<bytes>:"..."; a:<n>:{...}. Objects (O:) are refused.
// String lengths in PHP are bytes, so the text is read as UTF-8 bytes.

export function unserialize(text) {
  if (text === null || text === undefined || text === '') return null;
  const buf = Buffer.from(text, 'utf8');
  let i = 0;
  const readUntil = (ch) => {
    const j = buf.indexOf(ch, i);
    if (j < 0) throw new Error('php: truncated');
    const s = buf.toString('utf8', i, j);
    i = j + 1;
    return s;
  };
  const expect = (ch) => {
    if (String.fromCharCode(buf[i]) !== ch) throw new Error(`php: expected ${ch} at ${i}`);
    i++;
  };
  function value() {
    const t = String.fromCharCode(buf[i]);
    i += 2; // type and ':' (or ';' for N)
    switch (t) {
      case 'N': return null;
      case 'b': return readUntil(';') === '1';
      case 'i': return Number(readUntil(';'));
      case 'd': return Number(readUntil(';'));
      case 's': {
        const len = Number(readUntil(':'));
        expect('"');
        const s = buf.toString('utf8', i, i + len);
        i += len;
        expect('"');
        expect(';');
        return s;
      }
      case 'a': {
        const n = Number(readUntil(':'));
        expect('{');
        const entries = [];
        for (let k = 0; k < n; k++) entries.push([value(), value()]);
        expect('}');
        const isList = entries.every(([key], idx) => key === idx);
        return isList ? entries.map(([, v]) => v) : Object.fromEntries(entries);
      }
      default: throw new Error(`php: unsupported type ${t}`);
    }
  }
  if (buf[0] === 'N'.charCodeAt(0) && buf[1] === ';'.charCodeAt(0)) return null;
  return value();
}

// Writes PHP serialize() text (for made-up sample data only).
export function serialize(v) {
  if (v === null || v === undefined) return 'N;';
  if (typeof v === 'boolean') return `b:${v ? 1 : 0};`;
  if (typeof v === 'number') return Number.isInteger(v) ? `i:${v};` : `d:${v};`;
  if (typeof v === 'string') return `s:${Buffer.byteLength(v, 'utf8')}:"${v}";`;
  const entries = Array.isArray(v) ? v.map((x, k) => [k, x]) : Object.entries(v);
  return `a:${entries.length}:{` + entries.map(([k, x]) => serialize(k) + serialize(x)).join('') + '}';
}

// The options a customer chose on one order line, as [{ label, value }].
// The old store keeps option text HTML-escaped (a 3/16" sheet is stored as 3/16&quot;): show it as typed.
const NAMED = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function lineOptions(productOptions) {
  let po;
  try { po = unserialize(productOptions); } catch { return { options: [], bad: true }; }
  if (!po || typeof po !== 'object') return { options: [], bad: false };
  const out = [];
  for (const key of ['attributes_info', 'options', 'additional_options']) {
    const list = po[key];
    if (!Array.isArray(list)) continue;
    for (const o of list) {
      if (!o || typeof o !== 'object') continue;
      let value = o.print_value ?? o.value;
      if (value === undefined || value === null || value === '' || !o.label) continue;
      value = String(value);
      // A file option's value is HTML with a private download link: keep only the visible file name, never a link.
      if (o.option_type === 'file' || /<[a-z!/]/i.test(value)) value = value.replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
      value = decodeEntities(value);
      if (value) out.push({ label: decodeEntities(String(o.label)), value });
    }
  }
  return { options: out, bad: false };
}
