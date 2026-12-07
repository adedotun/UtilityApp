# Drag to reorder the file list

Added Dec 6, 2026 at Adedotun's request — drag reordering alongside the
existing arrow buttons, which stay exactly as they were.

## What shipped

- Every reorderable file list (Merge PDF, Merge Word, Images to PDF) now
  has a drag handle (six-dot grip) at the left of each row. Pressing and
  dragging it moves the row with the pointer — mouse or touch — with an
  accent line marking where the row will land. Releasing drops it there.
- The arrows are untouched and remain the keyboard route; the handle is a
  pointer affordance only.
- Implementation: pointer events with capture on the handle
  (`src/features/shared/FileList.tsx`); the dragged row follows the
  pointer via transform while the other rows stay put. The index math is
  pure and shared — `dragTargetIndex` (counts the other rows whose
  midpoint the pointer has crossed) and `moveToIndex` in
  `src/features/shared/reorder.ts`; the workspace gained `moveFileTo`
  next to the arrows' `moveFile`.

## Tests

- Unit 370/370 — 8 new cases in `reorder.test.ts` covering the midpoint
  math (stay, up, down, top, end) and moveToIndex (front, end, steps,
  clamping).
- E2E 19/19 — new `e2e/reorder.e2e.ts`: drag form.pdf from last to first
  with real mouse events, assert the list order, move it back down with
  the arrow, then merge and prove the output page widths follow the final
  order (500/520/540, 612, 600/620).
- Lint 0/0, build + prerender pass; the list was screenshot-checked
  (handle, thumbnails, arrows with correct disabled ends).
