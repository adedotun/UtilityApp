import { PDFDocument } from 'pdf-lib'

export type CompressLevel = 'email' | 'balanced' | 'quality'
export const LEVEL_DPI: Record<CompressLevel, { dpi: number; jpegQuality: number }> = {
  email: { dpi: 100, jpegQuality: 0.6 },
  balanced: { dpi: 150, jpegQuality: 0.75 },
  quality: { dpi: 200, jpegQuality: 0.85 },
}

export interface CompressResult { data: Uint8Array; originalSize: number; outputSize: number; returnedOriginal: boolean; method: 'rasterized' | 'resaved' }

/**
 * Rasterized path: pages rendered to JPEG at the level DPI and rebuilt as a PDF.
 * The renderer is injected so this stays testable and the browser supplies PDF.js + canvas.
 */
export async function buildRasterizedPdf(pages: { jpeg: Uint8Array; widthPt: number; heightPt: number }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg)
    const page = doc.addPage([p.widthPt, p.heightPt])
    page.drawImage(img, { x: 0, y: 0, width: p.widthPt, height: p.heightPt })
  }
  return doc.save()
}

/**
 * Guarantees the output is never larger than the input: when a candidate is
 * bigger, the original bytes are returned and flagged.
 */
export function enforceNotLarger(original: Uint8Array, candidate: Uint8Array): { data: Uint8Array; returnedOriginal: boolean } {
  if (candidate.length >= original.length) return { data: original, returnedOriginal: true }
  return { data: candidate, returnedOriginal: false }
}

export async function resaveCompressed(buffer: ArrayBuffer): Promise<Uint8Array> {
  const doc = await PDFDocument.load(new Uint8Array(buffer.slice(0)), { ignoreEncryption: true })
  return doc.save({ useObjectStreams: true, addDefaultPage: false })
}

export async function compressPdf(buffer: ArrayBuffer, rasterizedCandidate?: Uint8Array): Promise<CompressResult> {
  const original = new Uint8Array(buffer.slice(0))
  let candidate: Uint8Array
  let method: CompressResult['method'] = 'resaved'
  if (rasterizedCandidate) { candidate = rasterizedCandidate; method = 'rasterized' }
  else candidate = await resaveCompressed(buffer)
  const { data, returnedOriginal } = enforceNotLarger(original, candidate)
  return { data, originalSize: original.length, outputSize: data.length, returnedOriginal, method: returnedOriginal ? 'resaved' : method }
}

export interface Attempt { dpi: number; jpegQuality: number }
export interface TriedAttempt extends Attempt { size: number }

/**
 * Target-size ladder, highest quality first. The floor is 100 dpi: below
 * that, ordinary documents stop being comfortably readable, so the search
 * never goes there — an unreachable target is reported, not forced.
 */
export const TARGET_LADDER: Attempt[] = [
  { dpi: 300, jpegQuality: 0.92 },
  { dpi: 300, jpegQuality: 0.84 },
  { dpi: 250, jpegQuality: 0.86 },
  { dpi: 250, jpegQuality: 0.78 },
  { dpi: 200, jpegQuality: 0.84 },
  { dpi: 200, jpegQuality: 0.75 },
  { dpi: 170, jpegQuality: 0.78 },
  { dpi: 150, jpegQuality: 0.75 },
  { dpi: 150, jpegQuality: 0.66 },
  { dpi: 120, jpegQuality: 0.7 },
  { dpi: 120, jpegQuality: 0.6 },
  { dpi: 100, jpegQuality: 0.64 },
  { dpi: 100, jpegQuality: 0.55 },
]
export const MAX_TARGET_ATTEMPTS = 4

/**
 * Picks the next settings to try. The first try is the top of the ladder;
 * after a measurement, sizes for untried rungs are predicted from it
 * (bytes scale with dpi squared and roughly linearly with JPEG quality)
 * and the highest-quality rung predicted to fit is tried next. When
 * nothing is predicted to fit, the search steps one rung down instead.
 * Returns null when a tried size already fits or the ladder is exhausted.
 */
export function chooseNextAttempt(tried: TriedAttempt[], targetBytes: number): Attempt | null {
  const untried = TARGET_LADDER.filter((a) => !tried.some((t) => t.dpi === a.dpi && t.jpegQuality === a.jpegQuality))
  if (untried.length === 0) return null
  if (tried.length === 0) return untried[0]
  const last = tried[tried.length - 1]
  if (last.size <= targetBytes) return null
  for (const a of untried) {
    const predicted = last.size * (a.dpi / last.dpi) ** 2 * (a.jpegQuality / last.jpegQuality)
    if (predicted <= targetBytes) return a
  }
  const lastIdx = TARGET_LADDER.findIndex((a) => a.dpi === last.dpi && a.jpegQuality === last.jpegQuality)
  return TARGET_LADDER[lastIdx + 1] ?? null
}

export interface TargetCompressResult extends CompressResult {
  targetMet: boolean
  dpi?: number
  jpegQuality?: number
  attempts: number
}

/**
 * Compresses toward a target size. A lossless re-save is tried first —
 * when it fits, quality is perfectly preserved and no rendering happens.
 * Otherwise pages are rendered at ladder settings (the renderer is
 * injected; the browser supplies PDF.js + canvas) until one fits, at most
 * MAX_TARGET_ATTEMPTS renders. When nothing fits, the smallest rendered
 * result is returned with targetMet false rather than forcing the size
 * below the quality floor.
 */
export async function compressToTargetSize(
  buffer: ArrayBuffer,
  targetBytes: number,
  render: (dpi: number, jpegQuality: number, onProgress: (n: number) => void) => Promise<Uint8Array>,
  onProgress: (n: number) => void = () => {},
): Promise<TargetCompressResult> {
  const original = new Uint8Array(buffer.slice(0))
  if (targetBytes >= original.length) {
    const r = await compressPdf(buffer)
    return { ...r, targetMet: true, attempts: 0 }
  }
  try {
    const resaved = await resaveCompressed(buffer)
    if (resaved.length <= targetBytes) {
      return { data: resaved, originalSize: original.length, outputSize: resaved.length, returnedOriginal: false, method: 'resaved', targetMet: true, attempts: 0 }
    }
  } catch {
    // A damaged file may not re-save; rendering below is the fallback.
  }
  const tried: TriedAttempt[] = []
  let best: (TriedAttempt & { data: Uint8Array }) | null = null
  while (tried.length < MAX_TARGET_ATTEMPTS) {
    const attempt = chooseNextAttempt(tried, targetBytes)
    if (!attempt) break
    const data = await render(attempt.dpi, attempt.jpegQuality, onProgress)
    const entry: TriedAttempt = { ...attempt, size: data.length }
    tried.push(entry)
    if (!best || data.length < best.size) best = { ...entry, data }
    if (data.length <= targetBytes) {
      return { data, originalSize: original.length, outputSize: data.length, returnedOriginal: false, method: 'rasterized', targetMet: true, dpi: attempt.dpi, jpegQuality: attempt.jpegQuality, attempts: tried.length }
    }
  }
  if (best) {
    const { data, returnedOriginal } = enforceNotLarger(original, best.data)
    return { data, originalSize: original.length, outputSize: data.length, returnedOriginal, method: returnedOriginal ? 'resaved' : 'rasterized', targetMet: false, dpi: best.dpi, jpegQuality: best.jpegQuality, attempts: tried.length }
  }
  const r = await compressPdf(buffer)
  return { ...r, targetMet: false, attempts: 0 }
}
