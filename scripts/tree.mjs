// Parses scripts/product-tree.md (a copy of the case doc's product tree, #1852) into { slug: { items, partial } }.
// Names are his own list names. His list cuts long names with "..."; clean() shortens them to their last whole part
// and drops price and sale words ("$6 &up", "(on sale"), since V1 shows no prices (gate (c) 3).
import { readFileSync } from 'node:fs';
const CONNECT = /^(with|w\/|-|\+|x|&|\/|,|or|and)$/i;
const balanced = (s) => (s.match(/\(/g) || []).length <= (s.match(/\)/g) || []).length;
export const clean = (raw) => {
  let s = raw.replace(/\s*\$\d+\s*&\s*up/i, '').replace(/\s*\((on sales?|SPECIAL)[^)]*\)?/i, '');
  const cut = /\.\.\.\s*$/.test(s);
  if (cut) {
    const midWord = !/\s\.\.\.\s*$/.test(s);
    let t = s.replace(/\s*\.\.\.\s*$/, '').split(/\s+/);
    if (midWord) t.pop();
    for (;;) {
      const last = t[t.length - 1] ?? '';
      if (CONNECT.test(last) || last.endsWith('-') || last.endsWith(',')) { t.pop(); continue; }
      if (/\d/.test(last) && !/\)$/.test(last) && t.length > 2) { t.pop(); continue; }
      break;
    }
    s = t.join(' ');
    if (!balanced(s)) s = s.slice(0, s.lastIndexOf('(')).trim();
    s = s.replace(/[\s\-+,/]+$/, '');
  }
  return s.trim();
};
export const readTree = (file) => {
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^- \*\*([a-z0-9-]+)\*\* \(([^)]*)\)(.*?):\s*(.*)$/);
    if (!m) continue;
    const partial = /page 1 only| of \d+ read/.test(m[3]);
    const items = [];
    for (const part of m[4].split(/;\s*/)) {
      const im = part.match(/^(.*)\s\[([^\]]+)\]$/);
      if (!im) continue;
      const title = clean(im[1]);
      if (!items.some((i) => i.title === title)) items.push({ title, code: im[2] });
    }
    out[m[1]] = { items, partial };
  }
  return out;
};
if (process.argv[2] === 'print') {
  const t = readTree(new URL('./product-tree.md', import.meta.url));
  for (const [k, v] of Object.entries(t)) console.log(k, v.partial ? '(partial)' : '', '\n  ' + v.items.map((i) => i.title).join('\n  '));
}
