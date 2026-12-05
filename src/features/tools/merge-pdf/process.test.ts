import { describe, expect, it } from 'vitest'
import { createCanvas } from '@napi-rs/canvas'
import { mergeFiles, mergePdfs } from './process'
import { buf, makePdf, pageWidths } from '../test-fixtures'

/** A real encoded image of an exact size, so the merged page size proves the conversion happened. */
function makeImage(width: number, height: number, format: 'image/png' | 'image/jpeg'): Uint8Array {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#bb5d2a'
  ctx.fillRect(0, 0, width, height)
  return new Uint8Array(format === 'image/png' ? canvas.toBuffer('image/png') : canvas.toBuffer('image/jpeg'))
}

describe('mergePdfs', () => {
  it('combines pages in file order', async () => {
    const a = await makePdf(2); const b = await makePdf(1)
    const out = await mergePdfs([buf(a), buf(b)])
    expect(await pageWidths(out)).toEqual([400, 420, 400])
  })
  it('rejects a single file', async () => {
    const a = await makePdf(1)
    await expect(mergePdfs([buf(a)])).rejects.toThrow('at least two')
  })
})

describe('mergeFiles', () => {
  it('converts a JPEG into a page and merges it after the PDF pages', async () => {
    const a = await makePdf(2)
    const jpg = makeImage(8, 6, 'image/jpeg')
    const out = await mergeFiles([
      { kind: 'pdf', data: buf(a) },
      { kind: 'image', image: { data: jpg, kind: 'jpg' } },
    ])
    expect(await pageWidths(out)).toEqual([400, 420, 8])
  })
  it('places an image before the PDF when it is listed first', async () => {
    const a = await makePdf(1)
    const png = makeImage(7, 5, 'image/png')
    const out = await mergeFiles([
      { kind: 'image', image: { data: png, kind: 'png' } },
      { kind: 'pdf', data: buf(a) },
    ])
    expect(await pageWidths(out)).toEqual([7, 400])
  })
  it('merges two images with no PDF at all', async () => {
    const out = await mergeFiles([
      { kind: 'image', image: { data: makeImage(7, 5, 'image/png'), kind: 'png' } },
      { kind: 'image', image: { data: makeImage(8, 6, 'image/jpeg'), kind: 'jpg' } },
    ])
    expect(await pageWidths(out)).toEqual([7, 8])
  })
  it('rejects a single file', async () => {
    await expect(mergeFiles([{ kind: 'image', image: { data: makeImage(7, 5, 'image/png'), kind: 'png' } }])).rejects.toThrow('at least two')
  })
})
