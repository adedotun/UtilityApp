import ToolWorkspace, { panelClass } from '../../shared/ToolWorkspace'
import { getTool } from '../registry'
import type { MergeInput } from './process'
const tool = getTool('merge-pdf')!

const isPdf = (name: string, type: string) => type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')
/** Pages a file contributes to the merge: its PDF page count, or 1 for an image. */
const pagesOf = (f: { pageCount?: number }) => f.pageCount ?? 1

export default function MergePdfTool() {
  return (
    <ToolWorkspace
      tool={tool}
      reorderable
      actionLabel={(files) => `Merge ${files.length} files`}
      canRun={(files) => files.length >= 2 && files.every((f) => !f.error && f.buffer)}
      onProcess={async (files, _s, onProgress) => {
        const { mergeFiles } = await import('./process')
        const { imageKind, toPngBytes } = await import('../images-to-pdf/process')
        const inputs: MergeInput[] = []
        for (const f of files) {
          if (isPdf(f.file.name, f.file.type)) {
            inputs.push({ kind: 'pdf', data: f.buffer! })
          } else {
            // Images are converted to PDF pages as part of the merge: PNG and
            // JPEG embed directly, everything else goes through canvas to PNG
            // first — the same preparation Images to PDF does.
            const kind = imageKind(f.file.name, f.file.type)
            inputs.push({ kind: 'image', image: kind ? { data: new Uint8Array(f.buffer!), kind } : { data: await toPngBytes(f.file), kind: 'png' as const } })
          }
        }
        const total = files.reduce((a, f) => a + pagesOf(f), 0)
        onProgress(0.4)
        const data = await mergeFiles(inputs)
        onProgress(1)
        return [{ name: 'merged.pdf', blob: new Blob([data as BlobPart], { type: 'application/pdf' }), summary: `${files.length} files merged into ${total} pages` }]
      }}
    >
      {({ files }) => (
        <div className={panelClass}>
          <p className="body-3">Files merge in the order listed in step 1. Use the arrows there to change the order. Images become pages of their own size.</p>
          <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
            {files.length} files · {files.reduce((a, f) => a + pagesOf(f), 0)} pages in total · {(files.reduce((a, f) => a + f.file.size, 0) / 1024).toFixed(1)} KB
          </p>
        </div>
      )}
    </ToolWorkspace>
  )
}
