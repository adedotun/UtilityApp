import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import {
  buildRasterizedPdf,
  chooseNextAttempt,
  compressPdf,
  compressToTargetSize,
  enforceNotLarger,
  MAX_TARGET_ATTEMPTS,
  TARGET_LADDER,
  type TriedAttempt,
} from './process'
import { buf, makePdf } from '../test-fixtures'

describe('enforceNotLarger', () => {
  it('returns the original when the candidate is bigger', () => {
    const original = new Uint8Array([1, 2, 3])
    const candidate = new Uint8Array([1, 2, 3, 4])
    const r = enforceNotLarger(original, candidate)
    expect(r.returnedOriginal).toBe(true)
    expect(r.data).toBe(original)
  })
  it('keeps a smaller candidate', () => {
    const r = enforceNotLarger(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))
    expect(r.returnedOriginal).toBe(false)
    expect(r.data.length).toBe(2)
  })
})
describe('compressPdf', () => {
  it('never returns something larger than the input', async () => {
    const src = await makePdf(2)
    const result = await compressPdf(buf(src))
    expect(result.outputSize).toBeLessThanOrEqual(result.originalSize)
    expect((await PDFDocument.load(result.data.slice())).getPageCount()).toBe(2)
  })
  it('accepts a rasterized candidate and applies the guarantee', async () => {
    const src = await makePdf(1)
    const raster = await buildRasterizedPdf([])
    const result = await compressPdf(buf(src), raster.length ? raster : new Uint8Array([9, 9, 9]))
    expect(result.outputSize).toBeLessThanOrEqual(result.originalSize)
  })
})

describe('chooseNextAttempt', () => {
  it('starts at the top of the ladder', () => {
    expect(chooseNextAttempt([], 100_000)).toEqual(TARGET_LADDER[0])
  })

  it('stops once a tried size fits', () => {
    const tried: TriedAttempt[] = [{ ...TARGET_LADDER[0], size: 90_000 }]
    expect(chooseNextAttempt(tried, 100_000)).toBeNull()
  })

  it('jumps to the highest rung predicted to fit a much smaller target', () => {
    // 1,000,000 bytes at 300 dpi / 0.92. Target 100,000 needs a predicted
    // ratio of 0.1: the first rung whose (dpi ratio)^2 * quality ratio
    // falls under 0.1 wins.
    const tried: TriedAttempt[] = [{ dpi: 300, jpegQuality: 0.92, size: 1_000_000 }]
    const next = chooseNextAttempt(tried, 100_000)
    expect(next).not.toBeNull()
    const predicted = 1_000_000 * (next!.dpi / 300) ** 2 * (next!.jpegQuality / 0.92)
    expect(predicted).toBeLessThanOrEqual(100_000)
    // And it is the highest such rung: the rung above it predicts over.
    const idx = TARGET_LADDER.findIndex((a) => a.dpi === next!.dpi && a.jpegQuality === next!.jpegQuality)
    const above = TARGET_LADDER[idx - 1]
    expect(1_000_000 * (above.dpi / 300) ** 2 * (above.jpegQuality / 0.92)).toBeGreaterThan(100_000)
  })

  it('steps one rung down when nothing is predicted to fit', () => {
    const tried: TriedAttempt[] = [{ ...TARGET_LADDER[0], size: 1_000_000 }]
    // An impossible target: even the floor predicts over, so step down one.
    expect(chooseNextAttempt(tried, 1)).toEqual(TARGET_LADDER[1])
  })

  it('returns null at the end of the ladder', () => {
    const tried: TriedAttempt[] = TARGET_LADDER.map((a) => ({ ...a, size: 999_999 }))
    expect(chooseNextAttempt(tried, 1)).toBeNull()
  })
})

describe('compressToTargetSize', () => {
  /** A renderer whose output size follows the same model the search predicts with. */
  const modelRender = (bytesAtTop: number) => async (dpi: number, q: number) =>
    new Uint8Array(Math.max(10, Math.round(bytesAtTop * (dpi / 300) ** 2 * (q / 0.92))))

  it('meets a reachable target and reports the settings used', async () => {
    // A 2 MB stand-in buffer: the lossless re-save cannot load it, so the
    // search runs on the fake renderer alone.
    const big = new Uint8Array(2_000_000)
    const target = 300_000
    const result = await compressToTargetSize(buf(big), target, modelRender(1_000_000))
    expect(result.targetMet).toBe(true)
    expect(result.outputSize).toBeLessThanOrEqual(target)
    expect(result.attempts).toBeGreaterThanOrEqual(1)
    expect(result.attempts).toBeLessThanOrEqual(MAX_TARGET_ATTEMPTS)
    expect(result.dpi).toBeDefined()
  })

  it('returns the smallest attempt, unmet, when the target is unreachable', async () => {
    const src = await makePdf(1)
    const result = await compressToTargetSize(buf(src), 10, modelRender(50_000))
    expect(result.targetMet).toBe(false)
    expect(result.attempts).toBeLessThanOrEqual(MAX_TARGET_ATTEMPTS)
    expect(result.outputSize).toBeLessThanOrEqual(result.originalSize)
  })

  it('reports already-within-target without rendering', async () => {
    const src = await makePdf(1)
    let renders = 0
    const result = await compressToTargetSize(buf(src), 10_000_000, async () => {
      renders++
      return new Uint8Array(5)
    })
    expect(result.targetMet).toBe(true)
    expect(result.attempts).toBe(0)
    expect(renders).toBe(0)
  })
})
