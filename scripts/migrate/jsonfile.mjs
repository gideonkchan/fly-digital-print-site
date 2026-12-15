// Reads a private JSON file (prices, size rates, the credit map) and gives a short reason instead of the file's text:
// Node's own JSON message would print part of the file. Shared by products.mjs and transform.mjs.
import { readFileSync } from 'node:fs';

// A leading UTF-8 byte-order mark (Windows editors add one) is accepted; a UTF-16 file is named as such. The value
// must be a JSON object; `shape` is added to that message, e.g. ' (item -> value)'.
export function readJsonFile(path, shape = '') {
  let buf;
  try { buf = readFileSync(path); } catch (e) { return { error: e?.code === 'ENOENT' ? 'no file at that path' : 'the file could not be opened' }; }
  // Windows PowerShell 5 (> and Out-File) saves UTF-16: a byte-order mark FF FE / FE FF, or zero bytes between letters.
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff) || buf.includes(0)) return { error: 'the file is saved as UTF-16; save it as UTF-8' };
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return { error: 'the file is not UTF-8; save it as UTF-8' }; }
  let value;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { error: 'the file could not be read as JSON' }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: `the file is not a JSON object${shape}` };
  return { value };
}

// For a command line: the flag's file, or a one-line reason on stderr and exit code 2.
export function readJsonFlagFile(flag, path, shape = '') {
  const r = readJsonFile(path, shape);
  if (r.error) { console.error(`${flag}: ${r.error}`); process.exit(2); }
  return r.value;
}
