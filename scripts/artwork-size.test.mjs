// node --test scripts/artwork-size.test.mjs (made-up files built here; no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readPng, readJpeg, readTiff, readPdfText, compareSize, measureArtwork, formatOf } from '../src/artworkSize.ts';

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = ({ w, h, ppm } = {}) => {
  const ihdr = [...u32(13), 0x49, 0x48, 0x44, 0x52, ...u32(w), ...u32(h), 8, 2, 0, 0, 0, 0, 0, 0, 0];
  const phys = ppm ? [...u32(9), 0x70, 0x48, 0x59, 0x73, ...u32(ppm), ...u32(ppm), 1, 0, 0, 0, 0] : [];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...ihdr, ...phys, ...u32(0), 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0]);
};
const jpeg = ({ w, h, dpi, unit = 1 } = {}) => {
  const jfif = dpi ? [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, unit, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0] : [];
  const sof = [0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0];
  return Uint8Array.from([0xff, 0xd8, ...jfif, ...sof, 0xff, 0xd9]);
};
const tiff = ({ w, h, dpi, unit = 2 } = {}) => {
  // little endian, one directory: width, height, x res, y res, unit; the two rationals follow the directory
  const entries = [[256, 4, w], [257, 4, h], [282, 5, 8 + 2 + 5 * 12 + 4], [283, 5, 8 + 2 + 5 * 12 + 12], [296, 3, unit]];
  const out = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 5, 0];
  for (const [tag, type, val] of entries) out.push(tag & 255, tag >> 8, type, 0, 1, 0, 0, 0, val & 255, (val >> 8) & 255, (val >> 16) & 255, (val >> 24) & 255);
  out.push(0, 0, 0, 0, dpi, 0, 0, 0, 1, 0, 0, 0, dpi, 0, 0, 0, 1, 0, 0, 0);
  return Uint8Array.from(out);
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);

test('PNG: pixels and pHYs; no pHYs assumes 72 dpi and says so', () => {
  const a = readPng(png({ w: 3600, h: 7200, ppm: Math.round(300 / 0.0254) }));
  assert.equal(a.kind, 'size'); near(a.widthIn, 12); near(a.heightIn, 24); assert.equal(a.assumedDpi, false);
  const b = readPng(png({ w: 720, h: 360 }));
  near(b.widthIn, 10); near(b.heightIn, 5); assert.equal(b.assumedDpi, true); assert.equal(b.dpi, 72);
});

test('JPEG: JFIF dpi, dots per cm, and none', () => {
  const a = readJpeg(jpeg({ w: 3000, h: 6000, dpi: 300 }));
  near(a.widthIn, 10); near(a.heightIn, 20); assert.equal(a.assumedDpi, false);
  const b = readJpeg(jpeg({ w: 1181, h: 1181, dpi: 118, unit: 2 }));
  near(b.widthIn, 1181 / (118 * 2.54), 1);
  const c = readJpeg(jpeg({ w: 720, h: 1440 }));
  assert.equal(c.assumedDpi, true); near(c.heightIn, 20);
});

test('TIFF: width, height and the x/y resolution', () => {
  const a = readTiff(tiff({ w: 6000, h: 3000, dpi: 150 }));
  near(a.widthIn, 40); near(a.heightIn, 20); assert.equal(a.format, 'TIFF');
  assert.equal(readTiff(Uint8Array.from([1, 2, 3])).kind, 'manual');
});

test('PDF: TrimBox beats MediaBox; the first page is used; packed or boxless files go to staff', () => {
  const pdf = '%PDF-1.4\n1 0 obj << /Type /Pages /MediaBox [0 0 100 100] >> endobj\n2 0 obj << /Type /Page /MediaBox [0 0 2592 1296] /TrimBox [18 18 2574 1278] >> endobj\n3 0 obj << /Type /Page /MediaBox [0 0 10 10] >> endobj';
  const a = readPdfText(pdf);
  assert.equal(a.kind, 'size'); near(a.widthIn, 35.5); near(a.heightIn, 17.5);
  const b = readPdfText('%PDF-1.5\n1 0 obj << /Type /Page /MediaBox [0 0 864 432] >> endobj');
  near(b.widthIn, 12); near(b.heightIn, 6);
  assert.equal(readPdfText('%PDF-1.5 stream xxxx').kind, 'manual');
});

test('compareSize: within 1/8 under or 3/8 over (bleed), either way round', () => {
  const o = { w: 24, h: 36 };
  assert.equal(compareSize(o, { widthIn: 24, heightIn: 36 }), 'match');
  assert.equal(compareSize(o, { widthIn: 23.9, heightIn: 36.1 }), 'match');
  assert.equal(compareSize(o, { widthIn: 24.25, heightIn: 36.25 }), 'match');
  assert.equal(compareSize(o, { widthIn: 24.5, heightIn: 36 }), 'mismatch');
  assert.equal(compareSize(o, { widthIn: 23.8, heightIn: 36 }), 'mismatch');
  assert.equal(compareSize(o, { widthIn: 36, heightIn: 24 }), 'match');
  assert.equal(compareSize(o, { widthIn: 12, heightIn: 18 }), 'mismatch');
});

test('measureArtwork reads a file-like object; AI and EPS and unknown files go to staff', async () => {
  const mk = (name, bytes) => ({ name, size: bytes.length, slice: (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer.slice(bytes.byteOffset ? 0 : 0) }) });
  const p = png({ w: 7200, h: 3600, ppm: Math.round(300 / 0.0254) });
  const m = await measureArtwork({ name: 'job.png', size: p.length, slice: (a, b) => ({ arrayBuffer: async () => p.slice(a, b).buffer }) });
  assert.equal(m.kind, 'size'); near(m.widthIn, 24);
  for (const name of ['x.ai', 'x.eps', 'x.cdr']) {
    const bytes = Uint8Array.from([0x25, 0x21, 0x50, 0x53, 0x2d]);
    const r = await measureArtwork({ name, size: bytes.length, slice: (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer }) });
    assert.equal(r.kind, 'manual'); assert.equal(r.reason, 'format');
  }
  assert.equal(formatOf('a.ai', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])), 'AI');
  void mk;
});

test('PDF: /UserUnit scales the box', () => {
  const a = readPdfText('%PDF-1.6\n2 0 obj << /Type /Page /MediaBox [0 0 172.8 259.2] /UserUnit 10 >> endobj');
  near(a.widthIn, 24); near(a.heightIn, 36);
});

const file = (name, bytes) => ({ name, size: bytes.length, slice: (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer }) });

// A Photoshop file: header, empty colour mode data, image resources with ResolutionInfo (block 1005).
const psd = ({ w, h, dpi, unit = 1, version = 1, mode = [], name = [] } = {}) => {
  const u16 = (n) => [(n >> 8) & 255, n & 255];
  const head = [0x38, 0x42, 0x50, 0x53, ...u16(version), 0, 0, 0, 0, 0, 0, ...u16(3), ...u32(h), ...u32(w), ...u16(8), ...u16(3)];
  const pad = (n) => ((n.length + 2) & ~1) - n.length - 1;
  const other = [0x38, 0x42, 0x49, 0x4d, ...u16(1036), name.length, ...name, ...Array(pad(name)).fill(0), ...u32(3), 1, 2, 3, 0];
  const resInfo = dpi ? [0x38, 0x42, 0x49, 0x4d, ...u16(1005), 0, 0, ...u32(16), ...u32(dpi * 65536), ...u16(unit), ...u16(1), ...u32(dpi * 65536), ...u16(unit), ...u16(1)] : [];
  const res = [...other, ...resInfo];
  return Uint8Array.from([...head, ...u32(mode.length), ...mode, ...u32(res.length), ...res, 0, 0]);
};

test('PSD: size and resolution from the header and ResolutionInfo', async () => {
  assert.equal(formatOf('art.psd', psd({ w: 7200, h: 3600, dpi: 150 })), 'PSD');
  const m = await measureArtwork(file('art.psd', psd({ w: 7200, h: 3600, dpi: 150 })));
  assert.deepEqual(m, { kind: 'size', widthIn: 48, heightIn: 24, format: 'PSD', dpi: 150, assumedDpi: false });
});

test('PSD: the stored resolution is per inch even when Photoshop shows cm', async () => {
  const m = await measureArtwork(file('art.psd', psd({ w: 7200, h: 3600, dpi: 300, unit: 2 })));
  assert.deepEqual(m, { kind: 'size', widthIn: 24, heightIn: 12, format: 'PSD', dpi: 300, assumedDpi: false });
});

test('PSD: no ResolutionInfo assumes 72 dpi; a PSB is not read', async () => {
  const m = await measureArtwork(file('art.psd', psd({ w: 720, h: 360 })));
  assert.equal(m.kind, 'size');
  assert.equal(m.assumedDpi, true);
  assert.equal(formatOf('big.psb', psd({ w: 10, h: 10, version: 2 })), 'other');
});

test('PSD: a named resource and an odd colour mode length still find the resolution', async () => {
  for (const opts of [{ name: [65] }, { name: [65, 66] }, { mode: [1, 2, 3] }, { mode: [1], name: [65, 66, 67] }]) {
    const m = await measureArtwork(file('art.psd', psd({ w: 7200, h: 3600, dpi: 150, ...opts })));
    assert.deepEqual(m, { kind: 'size', widthIn: 48, heightIn: 24, format: 'PSD', dpi: 150, assumedDpi: false }, JSON.stringify(opts));
  }
});
