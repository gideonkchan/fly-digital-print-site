# Patrick's V1 images (source set, case brief section 8)

164 distinct re-encoded images: the same files `scripts/cases/fly-digital-print/upload.ts` put on staging on 16 Nov (midasappai/midas, #1852).

How they were made (22 Nov, 02:3xZ): `scripts/cases/fly-digital-print/images.ts` on `build/phase-0-1a` fetched each kept URL from his public site (never his server's files) and re-encoded it with sharp: a fresh JPG or PNG, metadata stripped, never his original bytes. Every one of the 227 section 8 rows matched the 12-character sha256 recorded in section 8, so each file here is byte for byte the file that went to staging. Rows that are the same picture under two names are stored once.

`manifest.json`: one entry per section 8 row (227): `section8File`, `storedAs` (the file in this folder), the full `sha256`, size, where it's used, what gate (c) should see, and the public URL it came from. Check a file with `sha256sum images-source/<file>`.

Gate (c) (the human-eyes check) has not been ticked for these here: Patrick Build picks, checks the hashes and places them.
