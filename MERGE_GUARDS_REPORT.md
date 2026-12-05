# Merge guards — form-based, appearance-only, at-risk-font and scanned pages

Shipped Dec 5, 2026 in response to a real bank document that showed as a
blank page and an Adobe Reader error on a merged file: "Cannot extract the
embedded font 'AAAAAA+CalligrapherRegular'. Some characters may not display
or print correctly."

## What was wrong

Merging copies pages as-is, which is lossless for ordinary PDFs — but four
kinds of pages cannot be trusted to a straight copy:

1. **Form-based (XFA) PDFs** — many bank and government forms. Their pages
   are not stored as page content; only form-aware readers assemble them.
   Copying yields blank pages in every reader.
2. **Pages that draw nothing in their content stream** — filled form values
   and stamps live in annotation appearances. A straight copy can drop them.
3. **Pages set in an embedded font some readers cannot extract** — the
   Adobe error above. The tell-tale sign is the subset tag: proper
   subsetters use six random letters; the offending generators use a
   placeholder tag of six identical letters ("AAAAAA+…"). The flaw is in the
   source file and a copy inherits it.
4. **Scanned pages in JBIG2/JPEG2000** — the preview here may show blank,
   but the copy is faithful and the pages show in the finished file. These
   need a note, not a repair.

## The fix (Merge PDF only)

- XFA inputs are detected (catalog /AcroForm → /XFA) and **skipped with an
  explanation** in the result summary — open in Acrobat Reader or Firefox,
  print to PDF, merge that copy. If skipping leaves nothing mergeable, the
  job refuses with the same guidance instead of emitting blanks.
- Pages in categories 2 and 3 are **render-checked with PDF.js**; where the
  rendering shows the content, the rendered picture is merged in place of
  the copied page (same page size, original order, via interleaved
  pdf-pages/image inputs). The summary says how many pages were added as
  images, and names the at-risk font when that was the reason.
- Category 4 files merge untouched; the summary notes their scanned pages
  were merged as-is and show in the finished file even if the preview is
  blank.

Detection lives in `src/features/tools/merge-pdf/process.ts`
(`isXfaPdf`, `emptyContentPages`, `specialImageFilters`, `atRiskFontPages`,
`interleaveInputs`); rendering in `src/lib/pdfjs.ts` (`renderPageImage`,
with a sampled-pixel blank check). At-risk detection handles composite
Type0 fonts, whose descriptor sits on the descendant CIDFont.

## Limits, stated plainly

- The at-risk-font heuristic keys on the placeholder subset tag plus an
  embedded font file. A broken font with a proper random tag would not be
  caught; a healthy font with a placeholder tag would be imaged
  unnecessarily (the summary discloses it either way).
- Imaged pages are pictures: they display and print correctly everywhere,
  but their text is not selectable or searchable.
- XFA cannot be repaired in the browser — PDF.js renders XFA only as a
  form layer, not to canvas — so detection plus guidance is the fix.

## Tests

- Unit: 362/362 (merge spec covers XFA detection, empty-content pages,
  JPX filter reporting, at-risk fonts in simple and Type0 shapes,
  interleaving, pdf-pages subsets, pageSize images).
- E2E: 17/17, including four new guards in `e2e/merge-guards.e2e.ts` with
  three new generated fixtures (`xfa.pdf`, `appearance.pdf`, `atrisk.pdf` —
  a real Liberation Sans embedding renamed to AAAAAA+CalligrapherRegular;
  fontkit added as a devDependency for fixture generation only).
- Lint 0/0, build + prerender pass.
