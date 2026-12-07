import type { ReactNode } from 'react'
import { ArrowLeft, DownloadSimple, Eye, FileZip } from '@phosphor-icons/react'
import { Link } from 'react-router-dom'
import type { ToolDef } from '../tools/registry'
import { CATEGORY_LABELS } from '../tools/registry'
import { baseName, downloadBlob, formatSize } from '../../lib/files'
import ContinueWith from './ContinueWith'
import Dropzone from './Dropzone'
import FileList from './FileList'
import OutputPreview from './OutputPreview'
import { takeHandoff } from './handoff'
import { previewKindFor } from './preview'
import { toast } from '../../lib/toast'
import { zipBatchResults } from './batch'
import { useWorkspace, type ProcessOutput, type WorkspaceFile } from './useWorkspace'
import { useEffect, useState } from 'react'
import { usePrefs } from '../../app/prefs'

export interface WorkspaceApi {
  files: WorkspaceFile[]
  run: (fn: (files: WorkspaceFile[], signal: AbortSignal, onProgress: (n: number) => void) => Promise<ProcessOutput[]>) => Promise<void>
  status: string
}

interface Props {
  tool: ToolDef
  /** Label for the primary action, naming the outcome, e.g. "Merge 3 PDFs". */
  actionLabel: (files: WorkspaceFile[]) => string
  canRun: (files: WorkspaceFile[]) => boolean
  onProcess: (files: WorkspaceFile[], signal: AbortSignal, onProgress: (n: number) => void) => Promise<ProcessOutput[]>
  /**
   * Batch mode: process one file with the tool's current options. When the
   * tool supplies this and more than one file is added, Step 3 runs it over
   * every file instead of onProcess, with per-file results and a ZIP of all
   * outputs. With exactly one file, onProcess runs exactly as before.
   */
  batchProcess?: (file: WorkspaceFile, signal: AbortSignal, onProgress: (n: number) => void) => Promise<ProcessOutput>
  reorderable?: boolean
  children?: (api: WorkspaceApi) => ReactNode
  notice?: string
}

export default function ToolWorkspace({ tool, actionLabel, canRun, onProcess, batchProcess, reorderable = false, children, notice }: Props) {
  const ws = useWorkspace(tool.accept, tool.multiple)
  const recordRecent = usePrefs((s) => s.recordRecent)
  const [outputName, setOutputName] = useState('')
  const [zipping, setZipping] = useState(false)
  const [preview, setPreview] = useState<{ output: { name: string; blob: Blob }; onDownload: () => void } | null>(null)
  /** A result can be previewed when the app renders its format (PDF or image); anything else gets no button. */
  const canPreview = (o: { name: string; blob: Blob }) => previewKindFor({ name: o.name, type: o.blob.type }) !== 'none'

  const batchMode = !!batchProcess && ws.files.length > 1
  const batchSuccesses = (ws.batchItems ?? []).filter((i) => i.status === 'done' && i.output).map((i) => i.output!)
  const downloadZip = async () => {
    setZipping(true)
    try {
      const zip = await zipBatchResults(batchSuccesses)
      downloadBlob(zip, `${tool.slug}-batch.zip`)
    } finally {
      setZipping(false)
    }
  }

  useEffect(() => { recordRecent(tool.slug) }, [tool.slug, recordRecent])

  // Pick up a file carried over from another tool's result ("Continue with
  // this file"). The handoff is addressed by slug and cleared on pickup, so
  // this delivers at most once per navigation.
  const { addFiles } = ws
  useEffect(() => {
    const handoff = takeHandoff(tool.slug)
    if (handoff) {
      void addFiles([handoff.file])
      toast.info(`${handoff.file.name} was brought in from ${handoff.fromName}.`)
    }
  }, [tool.slug, addFiles])
  useEffect(() => {
    document.title = `${tool.name} — FileTweaks`
    const meta = document.querySelector('meta[name="description"]')
    if (meta) meta.setAttribute('content', `${tool.name}: ${tool.outcome} Free, in your browser, with no uploads.`)
  }, [tool])

  const single = ws.outputs.length === 1 ? ws.outputs[0] : null

  return (
    <>
      <Link to="/" className="button-sm inline-flex items-center gap-2 rounded-lg outline-none transition-colors duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
        <ArrowLeft size={16} aria-hidden /> All tools
      </Link>

      <section className="mt-6 max-w-[680px]">
        <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{CATEGORY_LABELS[tool.category]}</p>
        <h1 className="heading-3 mt-2">{tool.name}</h1>
        <p className="body-3 mt-3 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{tool.outcome}</p>
        {notice ? <p className="body-6 mt-4 rounded-xl bg-[var(--color-accent-soft)] p-4 dark:bg-[var(--color-dark-panel)]">{notice}</p> : null}
      </section>

      <section className="mt-10" aria-label="Step 1, add files">
        <h2 className="heading-5">Step 1 · Add files</h2>
        <div className="mt-4 flex flex-col gap-4">
          <Dropzone accept={tool.accept} multiple={tool.multiple} onFiles={(f) => void ws.addFiles(f)} label={`Add files for ${tool.name}`} />
          <FileList files={ws.files} reorderable={reorderable && ws.files.length > 1} onRemove={ws.removeFile} onMove={ws.moveFile} onMoveTo={ws.moveFileTo} />
        </div>
      </section>

      {children ? (
        <section className="mt-10" aria-label="Step 2, choose options">
          <h2 className="heading-5">Step 2 · Choose options</h2>
          <div className="mt-4">{children({ files: ws.files, run: ws.run, status: ws.status })}</div>
        </section>
      ) : null}

      <section className="mt-10" aria-label="Step 3, process and download">
        <h2 className="heading-5">Step 3 · Process and download</h2>
        <div className="mt-4 flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm dark:bg-[var(--color-dark-raised)]">
          {ws.status === 'working' ? (
            <>
              <div className="h-2 w-full overflow-hidden rounded-lg bg-[var(--color-line)] dark:bg-[var(--color-dark-line)]" role="progressbar" aria-valuenow={Math.round(ws.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-[var(--color-accent)] transition-all duration-300" style={{ width: `${Math.max(4, ws.progress * 100)}%` }} />
              </div>
              <p className="body-6 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">Working on your device. Large files can take a little while.</p>
              <button type="button" onClick={ws.cancel} className="button-md self-start rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 hover:text-[var(--color-danger)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">Cancel</button>
            </>
          ) : (
            <button
              type="button"
              disabled={!canRun(ws.files)}
              onClick={() => void (batchMode ? ws.runBatch(batchProcess!) : ws.run(onProcess))}
              className="button-md self-start rounded-xl bg-[var(--color-accent)] px-3 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {actionLabel(ws.files)}
            </button>
          )}

          {ws.jobError ? <p role="alert" className="body-6 text-[var(--color-danger)]">{ws.jobError}</p> : null}

          {ws.status === 'done' && ws.outputs.length > 0 ? (
            <div className="flex flex-col gap-3 border-t border-[var(--color-line)] pt-4 dark:border-[var(--color-dark-line)]">
              {single ? (
                <>
                  <label className="flex flex-col gap-2">
                    <span className="button-sm">File name</span>
                    <input
                      value={outputName || baseName(single.name)}
                      onChange={(e) => setOutputName(e.target.value)}
                      className="body-3 rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] dark:bg-[var(--color-dark-panel)]"
                    />
                  </label>
                  <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{single.summary} · {formatSize(single.blob.size)}</p>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={() => downloadBlob(single.blob, `${outputName || baseName(single.name)}${single.name.slice(single.name.lastIndexOf('.'))}`)} className="button-md inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-3 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
                      <DownloadSimple size={18} aria-hidden /> Download
                    </button>
                    {canPreview(single) ? (
                      <button type="button" onClick={() => setPreview({ output: single, onDownload: () => downloadBlob(single.blob, `${outputName || baseName(single.name)}${single.name.slice(single.name.lastIndexOf('.'))}`) })} className="button-md inline-flex items-center gap-2 rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">
                        <Eye size={18} aria-hidden /> Preview
                      </button>
                    ) : null}
                    <button type="button" onClick={ws.reset} className="button-md rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">Process another</button>
                  </div>
                  <ContinueWith
                    output={{ name: `${outputName || baseName(single.name)}${single.name.slice(single.name.lastIndexOf('.'))}`, blob: single.blob }}
                    currentSlug={tool.slug}
                    currentName={tool.name}
                  />
                </>
              ) : (
                <>
                  <ul className="flex flex-col gap-2">
                    {ws.outputs.map((o) => (
                      <li key={o.name} className="flex flex-wrap items-center justify-between gap-3">
                        <span className="body-6">{o.name} · {formatSize(o.blob.size)}</span>
                        <span className="flex gap-2">
                          {canPreview(o) ? (
                            <button type="button" onClick={() => setPreview({ output: o, onDownload: () => downloadBlob(o.blob, o.name) })} className="button-sm inline-flex items-center gap-2 rounded-lg bg-[var(--color-surface-raised)] px-2 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">
                              <Eye size={14} aria-hidden /> Preview
                            </button>
                          ) : null}
                          <button type="button" onClick={() => downloadBlob(o.blob, o.name)} className="button-sm inline-flex items-center gap-2 rounded-lg bg-[var(--color-accent)] px-2 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
                            <DownloadSimple size={14} aria-hidden /> Download
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{ws.outputs[0]?.summary}</p>
                  <button type="button" onClick={ws.reset} className="button-md self-start rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">Process another</button>
                </>
              )}
            </div>
          ) : null}

          {ws.batchItems ? (
            <div className="flex flex-col gap-3 border-t border-[var(--color-line)] pt-4 dark:border-[var(--color-dark-line)]">
              <p className="button-sm">Batch results · {batchSuccesses.length} of {ws.batchItems.length} files processed</p>
              <ul className="flex flex-col gap-2">
                {ws.batchItems.map((item, i) => (
                  <li key={`${item.sourceName}-${i}`} className="flex flex-wrap items-start justify-between gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="body-6 block">
                        {item.status === 'done' && item.output ? `${item.output.name} · ${formatSize(item.output.blob.size)}` : item.sourceName}
                      </span>
                      {item.status === 'done' && item.output?.note ? <span className="caption-2 block text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{item.output.note}</span> : null}
                      {item.status === 'working' ? <span className="caption-2 block text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">Working…</span> : null}
                      {item.status === 'waiting' ? <span className="caption-2 block text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">Waiting</span> : null}
                      {item.status === 'error' ? <span role="alert" className="caption-2 block text-[var(--color-danger)]">Could not be processed: {item.error}</span> : null}
                    </span>
                    {item.status === 'done' && item.output ? (
                      <span className="flex gap-2">
                        {canPreview(item.output) ? (
                          <button type="button" onClick={() => setPreview({ output: item.output!, onDownload: () => downloadBlob(item.output!.blob, item.output!.name) })} className="button-sm inline-flex items-center gap-2 rounded-lg bg-[var(--color-surface-raised)] px-2 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">
                            <Eye size={14} aria-hidden /> Preview
                          </button>
                        ) : null}
                        <button type="button" onClick={() => downloadBlob(item.output!.blob, item.output!.name)} className="button-sm inline-flex items-center gap-2 rounded-lg bg-[var(--color-accent)] px-2 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]">
                          <DownloadSimple size={14} aria-hidden /> Download
                        </button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {ws.status !== 'working' ? (
                <div className="flex flex-wrap gap-3">
                  {batchSuccesses.length >= 2 ? (
                    <button type="button" disabled={zipping} onClick={() => void downloadZip()} className="button-md inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-3 py-2 text-white outline-none transition-all duration-300 hover:bg-[var(--color-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40">
                      <FileZip size={18} aria-hidden /> {zipping ? 'Building ZIP…' : 'Download all as ZIP'}
                    </button>
                  ) : null}
                  <button type="button" onClick={ws.reset} className="button-md rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]">Process another</button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {preview ? <OutputPreview output={preview.output} onDownload={preview.onDownload} onClose={() => setPreview(null)} /> : null}
    </>
  )
}

export const fieldClass = 'body-3 w-full rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] dark:bg-[var(--color-dark-panel)]'
export const labelClass = 'flex flex-col gap-2'
export const panelClass = 'flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm dark:bg-[var(--color-dark-raised)]'
