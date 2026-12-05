# Font rendering fix — PDFs with non-embedded fonts rendered blank pages

Date: December 4, 2026 · Status: built and tested locally; deployment verified separately

## The bug

Some PDFs rendered blank pages (text missing) in every feature that renders
pages through PDF.js: file-list thumbnails, PDF to Images, OCR, Redact, and
the text-extraction tools. PDFs with embedded fonts were unaffected.

## Root cause

PDF.js can only draw or decode text for fonts it can reach:

- A PDF that **embeds** its fonts carries everything PDF.js needs.
- A PDF that merely **references** a font by name needs PDF.js's own data
  files: the standard-font substitutes (`standard_fonts/`, for the
  Helvetica/Times/Courier family) and the CMap tables (`cmaps/`, which decode
  CID-encoded fonts — common in CJK documents and many generated reports).

FileTweaks shipped neither directory and never told PDF.js where to find
them: every `getDocument` call passed only the file data. For CID-encoded
fonts there is no fallback — the text cannot even be decoded, so pages came
out blank. (Proven in isolation: a minimal CID-font PDF decodes to "AB" with
`cMapUrl` set, and fails to decode at all without it.)

## The fix

- `vite.config.ts`: a new `pdfjsAssetsPlugin`, mirroring the existing OCR
  assets plugin, serves `/cmaps` and `/standard_fonts` from
  `node_modules/pdfjs-dist` in dev and copies both into `dist` at build time
  (169 CMap files, 1.7 MB; 16 font files, 816 KB). Workbox runtime caching
  (CacheFirst, cache `pdf-tweaks-pdfjs-fonts`) caches them on first use; they
  are excluded from the precache like the other large engines.
- `src/lib/pdfjs.ts`: a shared `pdfDocParams()` now builds the parameters
  for every PDF.js load — `cMapUrl`, `cMapPacked`, `standardFontDataUrl`,
  and `useSystemFonts: false` so rendering never depends on which fonts a
  visitor has installed: the bundled substitutes are used everywhere, so the
  same PDF renders the same way on every machine. Under Vitest/Node the URLs
  resolve to filesystem paths into the package instead.
- All 10 `getDocument` call sites (the shared loader, the thumbnail store,
  and 8 tool processes) now go through `pdfDocParams`.

## Tests — including what the first test could not prove

- **Unit** (`src/lib/pdfjs.test.ts`): a hand-built minimal PDF whose text is
  set in a CID font with the predefined CMap UniJIS-UCS2-H, not embedded and
  with no ToUnicode map. It must decode to "AB" through the app's own loader.
  Negative control: pointing `cMapUrl` at a missing directory makes this
  test fail with PDF.js's "Unable to load CMap data" warning — the exact
  production failure mode.
- **E2E** (`e2e/fonts.e2e.ts`): two tests against the production build.
  1. A PDF drawn with a non-embedded standard font (the existing alpha
     fixture, pdf-lib Helvetica) shows visible text in its file-list
     thumbnail (dark-pixel count — the older thumbnail test only asserted
     the image decoded, which a blank page also satisfies; that is how the
     bug shipped unnoticed).
  2. Rendering that page must fetch a font file from `/standard_fonts` and
     get a 200. This is the discriminating test for the standard-font half:
     a pixel count alone cannot be, because when the font files fail to
     load PDF.js quietly falls back to a generic browser font and the text
     still appears. Negative control: a bogus `standardFontDataUrl` fails
     this test while the pixel test still passes — recorded here so the
     distinction is not lost.

## Verification

- Build passes; `dist` contains `cmaps/` (169 files) and `standard_fonts/`
  (16 files); the prerender output is unchanged.
- Unit tests, lint, and the full e2e suite pass (counts in the deploy
  summary).
