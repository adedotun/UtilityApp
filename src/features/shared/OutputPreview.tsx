import { useEffect, useState } from 'react'
import { DownloadSimple, X } from '@phosphor-icons/react'
import { previewKindFor } from './preview'
import PdfCanvas from './PdfCanvas'

interface Props {
  /** Only the name and bytes are needed — single and batch outputs both fit. */
  output: { name: string; blob: Blob }
  /** Downloads under the name the results list would use (a renamed single output keeps its new name). */
  onDownload: () => void
  onClose: () => void
}

/**
 * A look at a finished file before it is downloaded: PDF outputs render
 * page by page through the app's own renderer (the same one the file list
 * and editors use, so what shows here is what the file holds), image
 * outputs show the picture itself. Other formats get no preview button at
 * all — a preview is never faked for a format we do not render.
 */
export default function OutputPreview({ output, onDownload, onClose }: Props) {
  const kind = previewKindFor({ name: output.name, type: output.blob.type })
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null)
  const [page, setPage] = useState(1)

  useEffect(() => {
    if (kind !== 'pdf') return
    let alive = true
    void output.blob.arrayBuffer().then((b) => {
      if (alive) setBuffer(b)
    })
    return () => {
      alive = false
    }
  }, [kind, output])

  // The image URL is created once for this output (the dialog is mounted
  // per preview) and revoked when the dialog closes.
  const [imageUrl] = useState<string | null>(() => (kind === 'image' ? URL.createObjectURL(output.blob) : null))
  useEffect(() => {
    if (!imageUrl) return
    return () => URL.revokeObjectURL(imageUrl)
  }, [imageUrl])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={`Preview of ${output.name}`} className="relative flex max-h-[90vh] w-full max-w-[760px] flex-col gap-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-sm dark:bg-[var(--color-dark-raised)]">
        <div className="flex items-center justify-between gap-3">
          <p className="body-3 min-w-0 flex-1 truncate">{output.name}</p>
          <button type="button" onClick={onClose} aria-label="Close preview" className="rounded-lg p-2 outline-none transition-all duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
            <X size={18} aria-hidden />
          </button>
        </div>

        {kind === 'pdf' ? (
          buffer ? (
            <PdfCanvas buffer={buffer} page={page} onPageChange={setPage} width={680} />
          ) : (
            <p className="body-6 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">Loading preview…</p>
          )
        ) : kind === 'image' && imageUrl ? (
          <img src={imageUrl} alt={output.name} className="mx-auto max-h-[70vh] w-auto rounded-lg" />
        ) : null}

        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={onDownload} className="button-md inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-3 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
            <DownloadSimple size={18} aria-hidden /> Download
          </button>
          <button type="button" onClick={onClose} className="button-md rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">Close</button>
        </div>
      </div>
    </div>
  )
}
