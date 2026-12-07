import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowDown, ArrowUp, DotsSixVertical, X } from '@phosphor-icons/react'
import { formatSize } from '../../lib/files'
import FilePreview from './FilePreview'
import { dragTargetIndex } from './reorder'
import type { WorkspaceFile } from './useWorkspace'

interface Props {
  files: WorkspaceFile[]
  reorderable: boolean
  onRemove: (id: string) => void
  onMove: (id: string, dir: -1 | 1) => void
  /** Drag reorder: lands the file at an absolute index. Without it, no drag handle is shown. */
  onMoveTo?: (id: string, toIndex: number) => void
}

interface DragState {
  id: string
  index: number
  startY: number
  dy: number
  target: number
}

export default function FileList({ files, reorderable, onRemove, onMove, onMoveTo }: Props) {
  const listRef = useRef<HTMLUListElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const canDrag = reorderable && !!onMoveTo && files.length > 1

  if (files.length === 0) {
    return (
      <p className="body-6 rounded-xl bg-white p-4 text-[var(--color-ink-muted)] dark:bg-[var(--color-dark-raised)] dark:text-[var(--color-dark-muted)]">
        No files yet. Add a file above to begin.
      </p>
    )
  }

  const beginDrag = (e: ReactPointerEvent<HTMLButtonElement>, f: WorkspaceFile, index: number) => {
    if (e.button !== 0) return
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Capture only keeps moves flowing outside the handle; dragging still works without it.
    }
    setDrag({ id: f.id, index, startY: e.clientY, dy: 0, target: index })
  }

  const duringDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || !listRef.current) return
    const spans = [...listRef.current.querySelectorAll('li')].map((li) => {
      const r = li.getBoundingClientRect()
      return { top: r.top, height: r.height }
    })
    if (spans.length !== files.length) return
    setDrag({ ...drag, dy: e.clientY - drag.startY, target: dragTargetIndex(spans, e.clientY, drag.index) })
  }

  const endDrag = () => {
    if (drag && drag.target !== drag.index) onMoveTo?.(drag.id, drag.target)
    setDrag(null)
  }

  return (
    <ul ref={listRef} className={`flex flex-col divide-y divide-[var(--color-line)] rounded-2xl bg-white dark:divide-[var(--color-dark-line)] dark:bg-[var(--color-dark-raised)] ${drag ? 'select-none' : ''}`}>
      {files.map((f, i) => {
        const isDragged = drag?.id === f.id
        // The accent line marks where the dragged row will land: above the
        // target row when moving up, below it when moving down.
        const lineAbove = !!drag && !isDragged && drag.target < drag.index && i === drag.target
        const lineBelow = !!drag && !isDragged && drag.target > drag.index && i === drag.target
        return (
          <li
            key={f.id}
            className={`flex items-center gap-3 px-4 py-3 ${isDragged ? 'relative z-10 bg-white shadow-sm dark:bg-[var(--color-dark-raised)]' : ''}`}
            style={{
              transform: isDragged ? `translateY(${drag.dy}px)` : undefined,
              boxShadow: lineAbove
                ? 'inset 0 2px 0 0 var(--color-accent)'
                : lineBelow
                  ? 'inset 0 -2px 0 0 var(--color-accent)'
                  : undefined,
            }}
          >
            {canDrag ? (
              <button
                type="button"
                aria-label={`Drag ${f.file.name} to reorder`}
                onPointerDown={(e) => beginDrag(e, f, i)}
                onPointerMove={duringDrag}
                onPointerUp={endDrag}
                onPointerCancel={() => setDrag(null)}
                className="cursor-grab touch-none rounded-lg p-2 outline-none transition-colors duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:cursor-grabbing"
              >
                <DotsSixVertical size={16} aria-hidden />
              </button>
            ) : null}
            <FilePreview entry={f} />
            <div className="min-w-0 flex-1">
              <p className="title-3 truncate">{f.file.name}</p>
              <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
                {formatSize(f.file.size)}
                {f.pageCount !== undefined ? ` · ${f.pageCount} ${f.pageCount === 1 ? 'page' : 'pages'}` : ''}
                {f.note ? ` · ${f.note}` : ''}
              </p>
              {f.error ? <p role="alert" className="body-6 mt-1 text-[var(--color-danger)]">{f.error}</p> : null}
            </div>
            {reorderable ? (
              <div className="flex gap-1">
                <button type="button" disabled={i === 0} onClick={() => onMove(f.id, -1)} aria-label={`Move ${f.file.name} earlier`} className="rounded-lg p-2 outline-none transition-all duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] disabled:opacity-40">
                  <ArrowUp size={16} aria-hidden />
                </button>
                <button type="button" disabled={i === files.length - 1} onClick={() => onMove(f.id, 1)} aria-label={`Move ${f.file.name} later`} className="rounded-lg p-2 outline-none transition-all duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] disabled:opacity-40">
                  <ArrowDown size={16} aria-hidden />
                </button>
              </div>
            ) : null}
            <button type="button" onClick={() => onRemove(f.id)} aria-label={`Remove ${f.file.name}`} className="rounded-lg p-2 outline-none transition-all duration-300 hover:text-[var(--color-danger)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
              <X size={16} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
