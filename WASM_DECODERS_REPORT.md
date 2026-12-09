# Blank scan conversions — wasm decoder fix (Dec 9, 2026)

Report from Adedotun: he converted a PDF to images and it came back blank.

## Root cause

The same family as the Dec 4 blank-pages font bug, one directory over.
PDF.js decodes JBIG2 and JPEG2000 (JPX) images — the two encodings
scanned documents almost always use — with WebAssembly modules that live
in the pdfjs-dist `wasm/` directory. The app bundled and served the
sibling data directories (`cmaps/`, `standard_fonts/`, wired in the
Dec 4 fix) but never this one:

- `src/lib/pdfjs.ts` set `cMapUrl` and `standardFontDataUrl` in
  `pdfDocParams()` but no `wasmUrl`.
- `vite.config.ts`'s asset plugin served and copied only those two
  directories; `dist` contained no `wasm/` at all.

So for any scan-encoded PDF the image decode failed silently and every
render of the page — thumbnails, previews, PDF to images, the compress
and merge render paths — came out blank while the file itself was fine.

## Fix

- `pdfDocParams()` now also returns `wasmUrl` (`/wasm/` in the browser,
  the package path under Node), and its comment records both failure
  families so the next directory PDF.js grows gets wired the same day.
- The asset plugin serves `/wasm` in dev and copies `wasm/` into dist.
- Workbox: `**/wasm/**` excluded from the precache; the PDF.js data
  runtime route now covers `/wasm/` too (the decoders' script fallbacks
  live there), and the wasm cache allowance rose from 4 to 10 entries.

## Verification

- New e2e spec `wasm-decoders.e2e.ts` with a new fixture, `jpx.pdf`: a
  real JPEG2000 image (lossless, made with Pillow, embedded as a raw
  JPXDecode stream via pdf-lib) drawn full-page. Three tests:
  the file-list thumbnail shows the image's dark content; rendering it
  fetches `/wasm/openjpeg.wasm` with a 200; and PDF to images — the
  reported flow — converts it into a ZIP whose page-1.png has real dark
  pixels. All three fail against the old wiring by construction (no
  /wasm existed to fetch) and pass now.
- Unit: 389/389 (67 files), including a new assertion that
  `pdfDocParams()` points at the wasm directory.
- Lint 0/0 on 250 files; build + prerender pass; full e2e 25/25.

Note: JBIG2 is covered by the same wiring (its decoder, `jbig2.wasm`,
ships in the same directory); the fixture exercises JPEG2000 because no
JBIG2 encoder is available to the test suite.
