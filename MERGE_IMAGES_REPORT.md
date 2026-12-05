# Merge PDF now accepts images

Date: December 4, 2026 · Status: built and tested locally; deployment verified separately

## The change

Merge PDF used to accept PDFs only. It now accepts images alongside PDFs:
each image is converted to a PDF page as part of the merge, in list order,
so a JPEG added between two PDFs lands between their pages in the output.

- `src/features/tools/registry.ts`: merge-pdf now accepts
  `['application/pdf', 'image/*']`, and its outcome line reads "Combine PDFs
  and images into one PDF, in the order you choose." (This also updates the
  page's meta description and prerendered summary.)
- `src/features/tools/merge-pdf/process.ts`: a new `mergeFiles` takes typed
  inputs — a PDF contributes all its pages (unchanged `copyPages` path); an
  image is embedded and becomes one page of its own size, the same
  fit-to-image page Images to PDF makes. `mergePdfs` remains as a thin
  PDF-only wrapper.
- `src/features/tools/merge-pdf/Tool.tsx`: prepares the inputs the same way
  Images to PDF does — PNG and JPEG embed directly from the file bytes;
  any other image format (WebP, GIF, BMP, AVIF…) is converted to PNG via
  canvas first. The action button now reads "Merge N files", the summary
  counts each image as one page, and the panel explains that images become
  pages of their own size.

## Limits, stated plainly

- Image pages are sized in points equal to the image's pixel dimensions
  (a 4000×3000 photo becomes a 4000×3000 pt page) — identical to Images to
  PDF's "fit" mode. No resizing or compression is applied.
- HEIC photos convert only where the browser can decode HEIC natively
  (Safari can; Chrome cannot) — the same limit Images to PDF already has.
  The Convert Image tool remains the route for HEIC in other browsers.

## Tests

- Unit (`merge-pdf/process.test.ts`): PDF+JPEG merges to the PDF's pages
  plus an 8-wide image page; image-first ordering; two images with no PDF;
  single-file rejection. Images are generated at exact sizes with
  @napi-rs/canvas so page widths prove the conversion.
- E2E (`e2e/merge-images.e2e.ts`): a new `photo.jpg` fixture (432 wide)
  merged after the 3-page alpha.pdf produces a download whose page widths
  are [500, 520, 540, 432]. The existing merge and privacy specs were
  updated for the new button label ("Merge 2 files").
