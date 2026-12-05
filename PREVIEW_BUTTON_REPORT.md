# Preview button on results

Added Dec 5, 2026 at Adedotun's request ("add a preview button to merged
files alongside the download button") — implemented in the shared results
area, so every tool's PDF or image result gets it, not just Merge PDF.

## What shipped

- `src/features/shared/OutputPreview.tsx` — a dialog that shows the
  finished file before download: PDF outputs render page by page through
  the app's own PDF.js renderer (page navigation included, so what shows
  is what the file holds — including pages the merge guards imaged),
  image outputs show the picture itself. The dialog carries its own
  Download (using the name the results list would use, so a renamed
  single output keeps its new name) and closes on its button, the
  backdrop, or Escape.
- `src/features/shared/ToolWorkspace.tsx` — a Preview button beside every
  Download in Step 3: the single-result row, each row of a multi-result
  list, and each batch item. It appears only when the app renders the
  result's format (`previewKindFor`: PDF or image); ZIP, Word, text and
  other outputs get no button — a preview is never faked.

## Tests

- E2E 18/18, including a new case in `e2e/preview.e2e.ts`: merge two
  files, open the preview, assert the dialog names the file, shows
  "Page 1 of 5", that the first page's canvas holds real rendered pixels,
  page forward to page 2, Escape closes, Download still present.
- Unit 362/362, lint 0/0, build + prerender pass. The dialog was also
  screenshot-checked against the design system (existing tokens, button
  styles and type classes only).
