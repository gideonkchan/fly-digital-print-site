// Reads the printed size of an artwork file in the browser, from the file's own header (no upload, no library):
// PNG, JPEG and TIFF by pixels and the saved resolution (72 dpi, with a note, when none is saved), PDF by the first
// page's TrimBox or MediaBox. AI and EPS are not read: the check says staff will look at them.
// Written with plain types only so the Node test (scripts/artwork-size.test.mjs) can load this file as it is.

export type Measured =
  | { kind: 'size'; widthIn: number; heightIn: number; format: string; dpi?: number; assumedDpi?: boolean }
  | { kind: 'manual'; format: string; reason: 'format' | 'unreadable' };

export type Verdict = 'match' | 'mismatch';

/** Each side may be up to 1/8 in under the ordered side, or up to 3/8 in over it (1/8 in bleed on each side plus 1/8 in slack). */
export const UNDER_IN = 0.125;
export const OVER_IN = 0.375;

const FORMAT_BY_EXT: Record<string, string> = { png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG', tif: 'TIFF', tiff: 'TIFF', pdf: 'PDF', ai: 'AI', eps: 'EPS', psd: 'PSD' };

export const formatOf = (name: string, head: Uint8Array): string => {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'PNG';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'JPEG';
  if (head.length >= 4 && ((head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0) || (head[0] === 0x4d && head[1] === 0x4d && head[2] === 0 && head[3] === 0x2a))) return 'TIFF';
  // Photoshop: 8BPS then version 1 (version 2 is the large-document PSB, which is not accepted).
  if (head.length >= 6 && head[0] === 0x38 && head[1] === 0x42 && head[2] === 0x50 && head[3] === 0x53 && head[4] === 0 && head[5] === 1) return 'PSD';
  if (head.length >= 5 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return ext === 'ai' ? 'AI' : 'PDF';
  return FORMAT_BY_EXT[ext] ?? 'other';
};

const manual = (format: string, reason: 'format' | 'unreadable' = 'unreadable'): Measured => ({ kind: 'manual', format, reason });
const sizeFromPixels = (format: string, w: number, h: number, dpiX?: number, dpiY?: number): Measured => {
  if (!(w > 0 && h > 0) || w > 1e6 || h > 1e6) return manual(format);
  const ok = (d?: number) => (d !== undefined && Number.isFinite(d) && d >= 1 && d <= 10000 ? d : undefined);
  const x = ok(dpiX);
  const y = ok(dpiY) ?? x;
  const assumed = x === undefined;
  const dx = x ?? 72;
  const dy = y ?? dx;
  return { kind: 'size', widthIn: w / dx, heightIn: h / (assumed ? dx : dy), format, dpi: Math.round(dx), assumedDpi: assumed };
};

/**
 * A Photoshop file: the size in pixels is in the 26-byte header, and the resolution in the image resources' block 1005
 * (ResolutionInfo: horizontal and vertical resolution as 16.16 fixed point, each with a unit, 1 = per inch, 2 = per cm).
 */
export const readPsd = (b: Uint8Array): Measured => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 30 || v.getUint32(0) !== 0x38425053 || v.getUint16(4) !== 1) return manual('PSD');
  const h = v.getUint32(14);
  const w = v.getUint32(18);
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  const modeLen = v.getUint32(26);
  let p = 30 + modeLen;
  if (p + 4 <= b.length) {
    const end = Math.min(b.length, p + 4 + v.getUint32(p));
    p += 4;
    while (p + 12 <= end) {
      if (v.getUint32(p) !== 0x3842494d) break;
      const id = v.getUint16(p + 4);
      const nameLen = b[p + 6];
      // The name (length byte included) is padded to an even length, counted from the name's own start.
      const q = p + 6 + ((nameLen + 2) & ~1);
      if (q + 4 > end) break;
      const size = v.getUint32(q);
      const data = q + 4;
      if (id === 0x03ed && size >= 16 && data + 16 <= end) {
        const res = (at: number, unit: number) => { const d = v.getUint32(at) / 65536; return unit === 2 ? d * 2.54 : unit === 1 ? d : undefined; };
        dpiX = res(data, v.getUint16(data + 4));
        dpiY = res(data + 8, v.getUint16(data + 12));
        break;
      }
      p = data + size + (size % 2);
    }
  }
  return sizeFromPixels('PSD', w, h, dpiX, dpiY);
};

export const readPng = (b: Uint8Array): Measured => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 33 || v.getUint32(12) !== 0x49484452) return manual('PNG');
  const w = v.getUint32(16);
  const h = v.getUint32(20);
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  let p = 8;
  while (p + 12 <= b.length) {
    const len = v.getUint32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    if (type === 'pHYs' && len >= 9 && p + 8 + 9 <= b.length) {
      if (b[p + 8 + 8] === 1) { dpiX = (v.getUint32(p + 8) * 0.0254); dpiY = (v.getUint32(p + 12) * 0.0254); }
      break;
    }
    if (type === 'IDAT' || type === 'IEND') break;
    p += 12 + len;
  }
  return sizeFromPixels('PNG', w, h, dpiX, dpiY);
};

/** A TIFF-style header (also inside a JPEG's Exif block): the first directory's resolution tags, and the image size when asked. */
const readTiffDir = (b: Uint8Array, base: number): { w?: number; h?: number; xr?: number; yr?: number; unit: number } | null => {
  if (base + 8 > b.length) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const le = b[base] === 0x49;
  if (!(le || b[base] === 0x4d)) return null;
  if (v.getUint16(base + 2, le) !== 42) return null;
  const dir = base + v.getUint32(base + 4, le);
  if (dir + 2 > b.length) return null;
  const n = v.getUint16(dir, le);
  const out: { w?: number; h?: number; xr?: number; yr?: number; unit: number } = { unit: 2 };
  const rational = (off: number) => {
    const at = base + off;
    if (at + 8 > b.length) return undefined;
    const den = v.getUint32(at + 4, le);
    return den ? v.getUint32(at, le) / den : undefined;
  };
  for (let i = 0; i < n; i++) {
    const e = dir + 2 + i * 12;
    if (e + 12 > b.length) break;
    const tag = v.getUint16(e, le);
    const type = v.getUint16(e + 2, le);
    const value = type === 3 ? v.getUint16(e + 8, le) : v.getUint32(e + 8, le);
    if (tag === 256) out.w = value;
    else if (tag === 257) out.h = value;
    else if (tag === 282) out.xr = rational(v.getUint32(e + 8, le));
    else if (tag === 283) out.yr = rational(v.getUint32(e + 8, le));
    else if (tag === 296) out.unit = value;
  }
  return out;
};

export const readTiff = (b: Uint8Array): Measured => {
  const d = readTiffDir(b, 0);
  if (!d || !d.w || !d.h) return manual('TIFF');
  const k = d.unit === 3 ? 2.54 : d.unit === 2 ? 1 : 0;
  return sizeFromPixels('TIFF', d.w, d.h, k && d.xr ? d.xr * (d.unit === 3 ? 2.54 : 1) : undefined, k && d.yr ? d.yr * (d.unit === 3 ? 2.54 : 1) : undefined);
};

export const readJpeg = (b: Uint8Array): Measured => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 2;
  let w = 0;
  let h = 0;
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  let exif: { xr?: number; yr?: number; unit: number } | null = null;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
    const len = v.getUint16(p + 2);
    if (m === 0xe0 && len >= 16 && b[p + 4] === 0x4a && b[p + 5] === 0x46 && b[p + 6] === 0x49 && b[p + 7] === 0x46) {
      const unit = b[p + 11];
      const x = v.getUint16(p + 12);
      const y = v.getUint16(p + 14);
      if ((unit === 1 || unit === 2) && x > 1) { dpiX = unit === 1 ? x : x * 2.54; dpiY = unit === 1 ? y : y * 2.54; }
    } else if (m === 0xe1 && len >= 14 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const d = readTiffDir(b, p + 10);
      if (d) exif = { xr: d.xr, yr: d.yr, unit: d.unit };
    } else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      h = v.getUint16(p + 5);
      w = v.getUint16(p + 7);
      break;
    }
    p += 2 + len;
  }
  if (dpiX === undefined && exif?.xr && exif.unit !== 1) {
    const k = exif.unit === 3 ? 2.54 : 1;
    dpiX = exif.xr * k;
    dpiY = (exif.yr ?? exif.xr) * k;
  }
  return sizeFromPixels('JPEG', w, h, dpiX, dpiY);
};

const BOX = /\/(TrimBox|MediaBox)\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/g;

/** `text` is the file read as Latin-1: the page's boxes sit in plain text unless the file packs its objects (then staff check). */
export const readPdfText = (text: string): Measured => {
  const pages = [...text.matchAll(/\/Type\s*\/Page(?![s\w])/g)];
  const at = pages.length ? pages[0].index ?? 0 : 0;
  // The first page object's own boxes (searched in the object around its /Type), else the first MediaBox in the file.
  const from = pages.length ? Math.max(0, text.lastIndexOf('obj', at)) : 0;
  const end = pages.length ? text.indexOf('endobj', at) : text.length;
  const own = text.slice(from, end > 0 ? end : text.length);
  const boxes = (s: string) => [...s.matchAll(BOX)].map((m) => ({ name: m[1], v: [m[2], m[3], m[4], m[5]].map(Number) }));
  let found = boxes(own);
  if (!found.length) found = boxes(text);
  const pick = found.find((x) => x.name === 'TrimBox') ?? found.find((x) => x.name === 'MediaBox');
  if (!pick) return manual('PDF');
  const [x0, y0, x1, y1] = pick.v;
  // /UserUnit (PDF 1.6) makes one unit more than 1/72 in; large-format files use it.
  const unit = Number(/\/UserUnit\s+([\d.]+)/.exec(own)?.[1]);
  const k = unit > 0 && unit <= 1000 ? unit : 1;
  const w = (Math.abs(x1 - x0) * k) / 72;
  const h = (Math.abs(y1 - y0) * k) / 72;
  if (!(w > 0 && h > 0)) return manual('PDF');
  return { kind: 'size', widthIn: w, heightIn: h, format: 'PDF' };
};

/** Reads the file's size from its header. `file` is a browser File (or anything with name and arrayBuffer / slice). */
export const measureArtwork = async (file: { name: string; size: number; slice: (a: number, b: number) => { arrayBuffer: () => Promise<ArrayBuffer> } }): Promise<Measured> => {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const format = formatOf(file.name, head);
    if (format === 'AI' || format === 'EPS' || format === 'other') return manual(format, 'format');
    if (format === 'PDF') {
      const first = new Uint8Array(await file.slice(0, 4 * 1024 * 1024).arrayBuffer());
      const text = new TextDecoder('latin1').decode(first);
      const r = readPdfText(text);
      if (r.kind === 'size' || file.size <= first.length) return r;
      const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 1024 * 1024), file.size).arrayBuffer());
      return readPdfText(new TextDecoder('latin1').decode(tail));
    }
    // A JPEG's size and resolution are in the first blocks; a TIFF's directory can be at the end, so a TIFF is read whole.
    const n = format === 'TIFF' ? file.size : Math.min(file.size, 2 * 1024 * 1024);
    const bytes = new Uint8Array(await file.slice(0, n).arrayBuffer());
    if (format === 'PNG') return readPng(bytes);
    if (format === 'JPEG') return readJpeg(bytes);
    if (format === 'TIFF') return readTiff(bytes);
    if (format === 'PSD') return readPsd(bytes);
    return manual(format);
  } catch {
    return manual(FORMAT_BY_EXT[file.name.toLowerCase().split('.').pop() ?? ''] ?? 'other');
  }
};

/** The ordered size against the measured size; either way round (a landscape file for a portrait order) counts. */
export const compareSize = (ordered: { w: number; h: number }, m: { widthIn: number; heightIn: number }): Verdict => {
  const fit = (o: number, got: number) => got - o >= -UNDER_IN - 1e-9 && got - o <= OVER_IN + 1e-9;
  return (fit(ordered.w, m.widthIn) && fit(ordered.h, m.heightIn)) || (fit(ordered.w, m.heightIn) && fit(ordered.h, m.widthIn)) ? 'match' : 'mismatch';
};

export const inches = (n: number) => `${(Math.round(n * 100) / 100).toString()}`;
