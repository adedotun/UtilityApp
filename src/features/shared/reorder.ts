/**
 * Pure helpers for drag-to-reorder, shared by the file list's pointer
 * handling and the workspace's move-to-index.
 */

/**
 * The index a dragged row should land at, from the pointer's Y position
 * and every row's vertical span (all in the same coordinate space, rows in
 * current list order). The dragged row's own span is skipped: the target
 * counts the other rows whose midpoint sits above the pointer, which is
 * exactly the dragged row's index once it is lifted out and reinserted.
 * A pointer above every midpoint yields 0; below every midpoint, the
 * last index.
 */
export function dragTargetIndex(
  spans: { top: number; height: number }[],
  pointerY: number,
  draggedIndex: number,
): number {
  let target = 0
  spans.forEach((span, i) => {
    if (i === draggedIndex) return
    if (pointerY > span.top + span.height / 2) target++
  })
  return target
}

/** A copy of the list with the item at `from` reinserted at `to` (an index in the list after removal). Out-of-range targets clamp to the ends. */
export function moveToIndex<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list]
  const clamped = Math.max(0, Math.min(list.length - 1, to))
  if (clamped === from) return [...list]
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(clamped, 0, item)
  return copy
}
