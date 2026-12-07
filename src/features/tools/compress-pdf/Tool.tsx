import { useState } from 'react'
import ToolWorkspace, { fieldClass, panelClass } from '../../shared/ToolWorkspace'
import type { ProcessOutput, WorkspaceFile } from '../../shared/useWorkspace'
import { getTool } from '../registry'
const tool = getTool('compress-pdf')!

import { formatSize } from '../../../lib/files'

type Level = 'email' | 'balanced' | 'quality'

export default function CompressPdfTool() {
  const [mode, setMode] = useState<'preset' | 'target'>('preset')
  const [level, setLevel] = useState<Level>('balanced')
  const [targetAmount, setTargetAmount] = useState('4')
  const [targetUnit, setTargetUnit] = useState<'MB' | 'KB'>('MB')
  const parsedTarget = parseFloat(targetAmount)
  const targetBytes =
    Number.isFinite(parsedTarget) && parsedTarget > 0
      ? Math.floor(parsedTarget * (targetUnit === 'MB' ? 1024 * 1024 : 1024))
      : null

  /** Renders every page at one dpi/quality pair and rebuilds the PDF from the JPEGs. */
  const renderAt = async (
    buffer: ArrayBuffer,
    dpi: number,
    jpegQuality: number,
    signal: AbortSignal,
    onProgress: (n: number) => void,
  ): Promise<Uint8Array> => {
    const { buildRasterizedPdf } = await import('./process')
    const { loadPdfJs } = await import('../../../lib/pdfjs')
    const doc = await loadPdfJs(buffer)
    const pages = []
    const canvas = document.createElement('canvas')
    for (let p = 1; p <= doc.numPages; p++) {
      if (signal.aborted) throw new Error('Cancelled')
      const page = await doc.getPage(p)
      const pt = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: dpi / 72 })
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', jpegQuality))
      if (!blob) throw new Error('A page could not be rendered.')
      pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), widthPt: pt.width, heightPt: pt.height })
      onProgress(p / doc.numPages)
    }
    return buildRasterizedPdf(pages)
  }

  const processOne = async (file: WorkspaceFile, signal: AbortSignal, onProgress: (n: number) => void): Promise<ProcessOutput> => {
    const { compressPdf, compressToTargetSize, LEVEL_DPI } = await import('./process')
    const buffer = file.buffer!

    if (mode === 'target' && targetBytes !== null) {
      try {
        const result = await compressToTargetSize(
          buffer,
          targetBytes,
          (dpi, q, prog) => renderAt(buffer, dpi, q, signal, prog),
          onProgress,
        )
        const targetLabel = formatSize(targetBytes)
        let summary: string
        if (targetBytes >= result.originalSize) {
          summary = `Already within the ${targetLabel} target at ${formatSize(result.originalSize)}${result.outputSize < result.originalSize ? `, re-saved to ${formatSize(result.outputSize)} with no quality loss` : ''}`
        } else if (result.targetMet && result.method === 'resaved') {
          summary = `Compressed from ${formatSize(result.originalSize)} to ${formatSize(result.outputSize)}, meeting the ${targetLabel} target with no quality loss — the file was re-saved more efficiently and its text stays selectable`
        } else if (result.targetMet) {
          summary = `Compressed from ${formatSize(result.originalSize)} to ${formatSize(result.outputSize)}, meeting the ${targetLabel} target at ${result.dpi} dpi. Pages are images, so text is not selectable`
        } else if (result.returnedOriginal) {
          summary = `This file could not be made smaller, so the original was returned unchanged at ${formatSize(result.originalSize)}`
        } else {
          summary = `The ${targetLabel} target could not be reached without dropping below 100 dpi, the quality floor. The smallest result at that floor is ${formatSize(result.outputSize)}, from ${formatSize(result.originalSize)}. Pages are images, so text is not selectable`
        }
        return { name: 'compressed.pdf', blob: new Blob([result.data as BlobPart], { type: 'application/pdf' }), summary }
      } catch {
        // Rendering failed — fall through to the plain re-save below.
      }
    }

    let candidate: Uint8Array | undefined
    try {
      const { dpi, jpegQuality } = LEVEL_DPI[level]
      candidate = await renderAt(buffer, dpi, jpegQuality, signal, onProgress)
    } catch {
      candidate = undefined
    }
    const result = await compressPdf(buffer, candidate)
    const saved = Math.max(0, Math.round((1 - result.outputSize / result.originalSize) * 100))
    const summary = result.returnedOriginal
      ? `This file could not be made smaller at this level, so the original was returned unchanged at ${formatSize(result.originalSize)}`
      : `Compressed from ${formatSize(result.originalSize)} to ${formatSize(result.outputSize)}, saving ${saved} percent`
    return { name: 'compressed.pdf', blob: new Blob([result.data as BlobPart], { type: 'application/pdf' }), summary }
  }

  return (
    <ToolWorkspace
      tool={tool}
      actionLabel={(files) => (files.length > 1 ? `Compress ${files.length} PDFs` : 'Compress PDF')}
      canRun={(files) =>
        files.length >= 1 && files.every((f) => !f.error && !!f.buffer) && (mode === 'preset' || targetBytes !== null)
      }
      onProcess={async (files, signal, onProgress) => [await processOne(files[0], signal, onProgress)]}
      batchProcess={processOne}
    >
      {({ files }) => (
        <div className={panelClass}>
          <fieldset className="flex flex-col gap-3">
            <legend className="button-sm">How to compress</legend>
            {([
              ['preset', 'Preset level', 'Pick a ready-made balance of size and quality.'],
              ['target', 'Target size', 'Set the largest size to aim for; the highest quality that fits is used.'],
            ] as const).map(([value, name, desc]) => (
              <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl bg-[var(--color-surface-raised)] p-4 dark:bg-[var(--color-dark-panel)]">
                <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 accent-[var(--color-accent)]" />
                <span><span className="title-3 block">{name}</span><span className="body-6 block text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{desc}</span></span>
              </label>
            ))}
          </fieldset>

          {mode === 'preset' ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="button-sm">Compression level</legend>
              {([
                ['email', 'Smaller for email', 'Lowest size. Pages become images at 100 dpi, so text will not stay selectable.'],
                ['balanced', 'Balanced', 'Pages become images at 150 dpi. A good middle ground for sharing.'],
                ['quality', 'Keep quality', 'Pages become images at 200 dpi. Larger, but sharper.'],
              ] as const).map(([value, name, desc]) => (
                <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl bg-[var(--color-surface-raised)] p-4 dark:bg-[var(--color-dark-panel)]">
                  <input type="radio" name="level" value={value} checked={level === value} onChange={() => setLevel(value)} className="mt-1 accent-[var(--color-accent)]" />
                  <span><span className="title-3 block">{name}</span><span className="body-6 block text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">{desc}</span></span>
                </label>
              ))}
            </fieldset>
          ) : (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-2">
                <span className="button-sm">Largest size to aim for</span>
                <span className="flex gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    aria-label="Target size amount"
                    className={fieldClass}
                  />
                  <select
                    value={targetUnit}
                    onChange={(e) => setTargetUnit(e.target.value as 'MB' | 'KB')}
                    aria-label="Target size unit"
                    className="body-3 rounded-xl bg-[var(--color-surface-raised)] px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] dark:bg-[var(--color-dark-panel)]"
                  >
                    <option value="MB">MB</option>
                    <option value="KB">KB</option>
                  </select>
                </span>
              </label>
              {targetBytes === null ? (
                <p role="alert" className="body-6 text-[var(--color-danger)]">Enter a target size above zero to run.</p>
              ) : null}
              <p className="body-6 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
                A lossless re-save is tried first — when that fits, quality is fully preserved. Otherwise pages are
                rendered as images starting at 300 dpi, stepping down only as far as needed to fit, and never below
                100 dpi: if the target cannot be reached at that floor, you get the smallest result there and the
                summary says so. Whether a large cut keeps full quality depends on the file — oversized scans
                usually get there with no visible change, while a file that is already tightly compressed cannot
                lose most of its size for free.
              </p>
            </div>
          )}

          <p className="body-6 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
            {files.length > 1 ? `${files.length} files added, ${formatSize(files.reduce((sum, f) => sum + f.file.size, 0))} in total, compressed one by one. ` : files[0] ? `Current size: ${formatSize(files[0].file.size)}. ` : ''}
            {mode === 'preset'
              ? 'Compression re renders pages as images, which is what actually shrinks image heavy PDFs. If the result would be larger than your original, the original is returned instead and you will be told.'
              : 'If the result would be larger than your original, the original is returned instead and you will be told.'}
          </p>
        </div>
      )}
    </ToolWorkspace>
  )
}
