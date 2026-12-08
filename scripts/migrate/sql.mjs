// Reads and writes the INSERT statements of a MySQL dump (phpMyAdmin or mysqldump).
// Only `INSERT INTO `table` (cols) VALUES (...),(...);` is read; everything else is ignored.
// A table dumped without a column list needs its CREATE TABLE in the same file.

const ESC = { 0: '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' };

function parseValues(src, i, cols, rows) {
  // src[i] is just after VALUES; parse (..),(..); and return the index after ';'
  const n = src.length;
  while (i < n) {
    while (i < n && /\s|,/.test(src[i])) i++;
    if (src[i] === ';') return i + 1;
    if (src[i] !== '(') throw new Error(`dump: expected ( at ${i}`);
    i++;
    const vals = [];
    for (;;) {
      while (src[i] === ' ' || src[i] === '\n' || src[i] === '\r' || src[i] === '\t') i++;
      if (src[i] === "'") {
        let s = '';
        i++;
        for (;;) {
          const c = src[i];
          if (c === undefined) throw new Error('dump: unterminated string');
          if (c === '\\') { const d = src[i + 1]; s += d in ESC ? ESC[d] : d; i += 2; continue; }
          if (c === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; continue; } i++; break; }
          s += c; i++;
        }
        vals.push(s);
      } else {
        let j = i;
        while (j < n && src[j] !== ',' && src[j] !== ')') j++;
        const raw = src.slice(i, j).trim();
        i = j;
        if (/^null$/i.test(raw)) vals.push(null);
        else if (/^0x[0-9a-f]*$/i.test(raw)) vals.push(Buffer.from(raw.slice(2), 'hex').toString('utf8'));
        else vals.push(raw); // numbers stay strings: money is never put through a float here
      }
      while (src[i] === ' ' || src[i] === '\n' || src[i] === '\r' || src[i] === '\t') i++;
      if (src[i] === ',') { i++; continue; }
      if (src[i] === ')') { i++; break; }
      throw new Error(`dump: bad value list at ${i}`);
    }
    if (vals.length !== cols.length) throw new Error(`dump: ${vals.length} values for ${cols.length} columns`);
    const row = {};
    cols.forEach((c, k) => { row[c] = vals[k]; });
    rows.push(row);
  }
  return i;
}

const ident = (s) => s.replace(/^`|`$/g, '');

// Returns { tableName: [ {col: value|null, ...}, ... ] }, with any table prefix removed when `prefix` is given.
// `keep(table, col)` may return false to drop a column as it is read (sensitive data never reaches the result).
export function parseDump(src, { prefix = '', keep = () => true } = {}) {
  const tables = {};
  const createCols = {};
  const createRe = /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`?([\w$]+)`?\s*\(([\s\S]*?)\)\s*(?:ENGINE|;)/gi;
  for (const m of src.matchAll(createRe)) {
    createCols[m[1]] = [...m[2].matchAll(/^\s*`([^`]+)`\s+\w/gm)].map((x) => x[1]);
  }
  const insRe = /INSERT\s+(?:IGNORE\s+)?INTO\s+`?([\w$]+)`?\s*(\(([^)]*)\))?\s*VALUES\s*/gi;
  let m;
  while ((m = insRe.exec(src))) {
    const full = m[1];
    const cols = m[3] ? m[3].split(',').map((c) => ident(c.trim())) : createCols[full];
    if (!cols) throw new Error(`dump: no column list for ${full}`);
    const name = prefix && full.startsWith(prefix) ? full.slice(prefix.length) : full;
    const rows = [];
    insRe.lastIndex = parseValues(src, insRe.lastIndex, cols, rows);
    const kept = cols.filter((c) => keep(name, c));
    (tables[name] ||= []).push(...rows.map((r) => (kept.length === cols.length ? r : Object.fromEntries(kept.map((c) => [c, r[c]])))));
  }
  return tables;
}

function sqlValue(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r') + "'";
}

// Writes { table: [rows] } as phpMyAdmin-style INSERT statements (used for made-up sample dumps only).
export function writeDump(tables) {
  let out = '-- Made-up sample data. No real customer.\nSET NAMES utf8;\n\n';
  for (const [name, rows] of Object.entries(tables)) {
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    out += `INSERT INTO \`${name}\` (${cols.map((c) => '`' + c + '`').join(', ')}) VALUES\n`;
    out += rows.map((r) => '(' + cols.map((c) => sqlValue(r[c])).join(', ') + ')').join(',\n') + ';\n\n';
  }
  return out;
}
