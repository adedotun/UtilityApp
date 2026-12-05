import ToolWorkspace, { panelClass } from '../../shared/ToolWorkspace'
import { getTool } from '../registry'
import type { MergeInput } from './process'
const tool = getTool('merge-pdf')!

const isPdf = (name: string, type: string) => type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')
/** Pages a file contributes to the merge: its PDF page count, or 1 for an image. */
const pagesOf = (f: { pageCount?: number }) => f.pageCount ?? 1

const XFA_GUIDANCE = 'Open it in Adobe Acrobat Reader or Firefox, print it to PDF, and merge that copy instead.'

export default function MergePdfTool() {
  return (
    <ToolWorkspace
      tool={tool}
      reorderable
      actionLabel={(files) => `Merge ${files.length} files`}
      canRun={(files) => files.length >= 2 && files.every((f) => !f.error && f.buffer)}
      onProcess={async (files, _s, onProgress) => {
        const { mergeFiles, isXfaPdf, emptyContentPages, specialImageFilters, atRiskFontPages, interleaveInputs } = await import('./process')
        const { imageKind, toPngBytes } = await import('../images-to-pdf/process')
        const inputs: MergeInput[] = []
        const excluded: string[] = []
        const notes: string[] = []
        let total = 0
        let flattened = 0
        for (const [fi, f] of files.entries()) {
          onProgress((fi / files.length) * 0.9)
          if (!isPdf(f.file.name, f.file.type)) {
            // Images are converted to PDF pages as part of the merge: PNG and
            // JPEG embed directly, everything else goes through canvas to PNG
            // first — the same preparation Images to PDF does.
            const kind = imageKind(f.file.name, f.file.type)
            inputs.push({ kind: 'image', image: kind ? { data: new Uint8Array(f.buffer!), kind } : { data: await toPngBytes(f.file), kind: 'png' as const } })
            total += 1
            continue
          }
          const buffer = f.buffer!
          // A form-based (XFA) PDF has no page content to copy — merging it
          // would produce blank pages — so it is left out and reported
          // instead of failing silently.
          if (await isXfaPdf(buffer)) {
            excluded.push(f.file.name)
            continue
          }
          if ((await specialImageFilters(buffer)).length > 0) {
            notes.push(`"${f.file.name}" has scanned pages that were merged as-is — they show in the finished file even if the preview here is blank`)
          }
          const pageCount = f.pageCount ?? 0
          const empty = pageCount > 0 ? await emptyContentPages(buffer) : []
          const fontRisk = pageCount > 0 ? await atRiskFontPages(buffer) : new Map<number, string>()
          // Two kinds of pages cannot be trusted to a straight copy:
          // - pages that draw nothing in their content stream, whose visible
          //   content (filled form values, stamps) lives in annotations;
          // - pages set in an embedded font some readers cannot extract —
          //   Adobe Reader's "Cannot extract the embedded font" warning —
          //   whose characters may not display there at all.
          // Both are render-checked; where the picture shows the content,
          // the picture is merged instead, so it displays in every reader.
          const suspects = [...new Set([...empty, ...fontRisk.keys()])]
          if (suspects.length === 0) {
            inputs.push({ kind: 'pdf', data: buffer })
            total += pageCount
            continue
          }
          const rendered = new Map<number, MergeInput>()
          try {
            const { loadPdfJs, renderPageImage } = await import('../../../lib/pdfjs')
            const doc = await loadPdfJs(buffer.slice(0))
            try {
              for (const p of suspects) {
                const img = await renderPageImage(doc, p + 1, 2)
                if (!img.blank) {
                  rendered.set(p, { kind: 'image', image: { data: img.png, kind: 'png' }, pageSize: { width: img.width, height: img.height } })
                }
              }
            } finally {
              void doc.loadingTask.destroy().catch(() => {})
            }
          } catch {
            // Rendering is unavailable for this file; its pages merge as-is.
          }
          if (rendered.size > 0) {
            inputs.push(...interleaveInputs(buffer, pageCount, rendered))
            flattened += rendered.size
          } else {
            inputs.push({ kind: 'pdf', data: buffer })
          }
          if (fontRisk.size > 0) {
            const fontName = [...fontRisk.values()][0]
            const repaired = [...fontRisk.keys()].some((p) => rendered.has(p))
            notes.push(repaired
              ? `"${f.file.name}" uses the embedded font "${fontName}", which some readers (including Adobe) can't extract — its pages were added as images so they display correctly`
              : `"${f.file.name}" uses the embedded font "${fontName}", which some readers (including Adobe) can't extract — it could not be repaired here and may not display in Adobe Reader`)
          }
          total += pageCount
        }
        if (excluded.length > 0 && inputs.length < 2) {
          throw new Error(`"${excluded.join('", "')}" is a form-based (XFA) PDF — its pages aren't stored as normal pages, so they can't be merged directly and would come out blank. ${XFA_GUIDANCE}`)
        }
        const data = await mergeFiles(inputs)
        onProgress(1)
        let summary = `${files.length - excluded.length} files merged into ${total} pages`
        if (flattened > 0) summary += ` · ${flattened} page${flattened === 1 ? '' : 's'} added as images so their content shows`
        if (excluded.length > 0) summary += ` · skipped "${excluded.join('", "')}" (form-based XFA PDF — ${XFA_GUIDANCE.charAt(0).toLowerCase()}${XFA_GUIDANCE.slice(1)})`
        for (const note of notes) summary += ` · ${note}`
        return [{ name: 'merged.pdf', blob: new Blob([data as BlobPart], { type: 'application/pdf' }), summary }]
      }}
    >
      {({ files }) => (
        <div className={panelClass}>
          <p className="body-3">Files merge in the order listed in step 1. Use the arrows there to change the order. Images become pages of their own size.</p>
          <p className="body-3">Form-based PDFs (XFA — some bank and government forms) have no pages that can be copied, so they are skipped with an explanation rather than merged as blank pages.</p>
          <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
            {files.length} files · {files.reduce((a, f) => a + pagesOf(f), 0)} pages in total · {(files.reduce((a, f) => a + f.file.size, 0) / 1024).toFixed(1)} KB
          </p>
        </div>
      )}
    </ToolWorkspace>
  )
}
