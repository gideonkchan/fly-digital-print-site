import { openSync, readSync, closeSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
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
      const intro = /^_[a-z0-9]+\s*(?=')/i.exec(src.slice(i, i + 24)); // mysqldump 8: _binary '...'
      if (intro) i += intro[0].length;
      if (src[i] === "'") {
        // Copies runs of plain text in one piece: adding a letter at a time made each value a chain of one-letter
        // strings, many times the dump's size in memory (12 Dec: out of memory at 5.4 GB on the 386 MB export).
        const parts = [];
        i++;
        let start = i;
        for (;;) {
          const c = src[i];
          if (c === undefined) throw new Error('dump: unterminated string');
          if (c === '\\') { parts.push(src.slice(start, i)); const d = src[i + 1]; parts.push(d in ESC ? ESC[d] : d); i += 2; start = i; continue; }
          if (c === "'") {
            if (src[i + 1] === "'") { parts.push(src.slice(start, i + 1)); i += 2; start = i; continue; }
            parts.push(src.slice(start, i)); i++; break;
          }
          i++;
        }
        vals.push(flat(parts.join('')));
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
// A copy that does not keep the whole statement it was cut from alive.
const flat = (s) => (s.length > 12 ? Buffer.from(s, 'utf8').toString('utf8') : s);

// Splits dump text into statements on ';' outside quotes and comments. Works chunk by chunk,
// so a dump of any size is read without holding it in memory as one string. Each character is
// handled with the next two in view, whichever chunk they are in.
export function* splitStatements(chunks) {
  // The statement being read, kept as letters in an array and joined in blocks: adding a letter at a time to a
  // string made a chain of one-letter strings, many times the dump's size in memory (12 Dec).
  let cur = [];
  let parts = [];
  const add = (c) => { cur.push(c); if (cur.length >= 65536) { parts.push(cur.join('')); cur = []; } };
  const take = () => { parts.push(cur.join('')); const st = parts.join(''); cur = []; parts = []; return st; };
  let q = null; // inside ' " or `
  let esc = false;
  let comment = null; // 'line' or 'block'
  let lineStart = true;
  let prevStar = false;
  let skip = 0;
  const out = [];
  function step(c, n1, n2) {
    if (skip) { skip--; return; }
    if (comment === 'line') { if (c === '\n') { comment = null; lineStart = true; } return; }
    if (comment === 'block') { if (c === '/' && prevStar) comment = null; prevStar = c === '*'; return; }
    if (q) {
      add(c);
      if (esc) esc = false;
      else if (c === '\\' && q !== '`') esc = true;
      else if (c === q) q = null;
      return;
    }
    // MySQL comments: '#' anywhere, '-- ' (two dashes then a space or line end) anywhere, '/* ... */'.
    if (c === '#' || (c === '-' && n1 === '-' && (lineStart || n2 === undefined || /\s/.test(n2)))) { comment = 'line'; return; }
    if (c === '/' && n1 === '*') { comment = 'block'; prevStar = false; skip = 1; add(' '); return; }
    lineStart = c === '\n' || (lineStart && (c === ' ' || c === '\t' || c === '\r'));
    if (c === "'" || c === '"' || c === '`') { q = c; add(c); return; }
    if (c === ';') { const st = take().trim(); if (st) out.push(st + ';'); return; }
    add(c);
  }
  let a;
  let b;
  let started = 0;
  for (const chunk of chunks) {
    for (let k = 0; k < chunk.length; k++) {
      const c = chunk[k];
      if (started === 0) { a = c; started = 1; continue; }
      if (started === 1) { b = c; started = 2; continue; }
      step(a, b, c);
      a = b;
      b = c;
    }
    while (out.length) yield out.shift();
  }
  if (started >= 1) step(a, started === 2 ? b : undefined, undefined);
  if (started === 2) step(b, undefined, undefined);
  while (out.length) yield out.shift();
  const last = take().trim();
  if (last) yield last + ';';
}

// Reads statements into { tableName: [ {col: value|null, ...}, ... ] }, with any table prefix removed.
// `tables` (a Set of unprefixed names) skips every other table's rows unparsed.
// `keep(table, col)` may return false to drop a column as it is read (sensitive data never reaches the result).
export function parseStatements(statements, { prefix = '', keep = () => true, tables: wanted = null } = {}) {
  const tables = {};
  const createCols = {};
  const createRe = /^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`?([\w$]+)`?\s*\(([\s\S]*)\)/i;
  const insRe = /^INSERT\s+(?:IGNORE\s+)?INTO\s+`?([\w$]+)`?\s*(\(([^)]*)\))?\s*VALUES\s*/i;
  for (const st of statements) {
    const cm = createRe.exec(st);
    if (cm) { createCols[cm[1]] = [...cm[2].matchAll(/^\s*`([^`]+)`\s+\w/gm)].map((x) => x[1]); continue; }
    const m = insRe.exec(st);
    if (!m) {
      if (/^\s*(INSERT|REPLACE)\b/i.test(st)) throw new Error('dump: a row statement could not be read (format not supported); nothing written');
      continue;
    }
    const full = m[1];
    const name = prefix && full.startsWith(prefix) ? full.slice(prefix.length) : full;
    if (wanted && !wanted.has(name)) continue;
    const cols = m[3] ? m[3].split(',').map((c) => ident(c.trim())) : createCols[full];
    if (!cols) throw new Error(`dump: no column list for ${full}`);
    const rows = [];
    parseValues(st, m[0].length, cols, rows);
    const kept = cols.filter((c) => keep(name, c));
    const list = (tables[name] ||= []);
    for (const r of rows) list.push(kept.length === cols.length ? r : Object.fromEntries(kept.map((c) => [c, r[c]])));
  }
  return tables;
}

export function parseDump(src, opts = {}) {
  return parseStatements(splitStatements([src]), opts);
}

// Reads a dump file of any size, a chunk at a time.
export function parseDumpFile(path, opts = {}) {
  const fd = openSync(path, 'r');
  const size = 1 << 20;
  const bytes = Buffer.alloc(size);
  const decoder = new StringDecoder('utf8');
  function* chunks() {
    try {
      for (;;) {
        const n = readSync(fd, bytes, 0, size, null);
        if (!n) break;
        yield decoder.write(bytes.subarray(0, n));
      }
      const tail = decoder.end();
      if (tail) yield tail;
    } finally { closeSync(fd); }
  }
  return parseStatements(splitStatements(chunks()), opts);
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
