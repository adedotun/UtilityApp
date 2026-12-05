import { describe, expect, it } from 'vitest'
import { createCanvas } from '@napi-rs/canvas'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib'
import { atRiskFontPages, emptyContentPages, interleaveInputs, isXfaPdf, mergeFiles, mergePdfs, specialImageFilters, type MergeInput } from './process'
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
  it('copies only the listed pages of a pdf-pages input', async () => {
    const a = await makePdf(3)
    const b = await makePdf(1)
    const out = await mergeFiles([
      { kind: 'pdf-pages', data: buf(a), pages: [0, 2] },
      { kind: 'pdf', data: buf(b) },
    ])
    expect(await pageWidths(out)).toEqual([400, 440, 400])
  })
  it('puts a rendered page image on a page of the original size, not the pixel size', async () => {
    const a = await makePdf(1)
    const out = await mergeFiles([
      { kind: 'image', image: { data: makeImage(20, 10, 'image/png'), kind: 'png' }, pageSize: { width: 300, height: 400 } },
      { kind: 'pdf', data: buf(a) },
    ])
    expect(await pageWidths(out)).toEqual([300, 400])
  })
})

/** A PDF carrying an /XFA form definition — the shape bank and government form PDFs take. */
async function makeXfaPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([612, 792])
  const ctx = doc.context
  const template = ctx.flateStream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/1.0/"><xfa:template xmlns:xfa="http://www.xfa.org/schema/xfa-template/3.3/"/></xdp:xdp>')
  const xfa = PDFArray.withContext(ctx)
  xfa.push(PDFString.of('template'))
  xfa.push(ctx.register(template))
  const acro = PDFDict.withContext(ctx)
  acro.set(PDFName.of('XFA'), xfa)
  doc.catalog.set(PDFName.of('AcroForm'), acro)
  return doc.save()
}

/** A one-page PDF whose only image uses JPEG2000 compression, as scanned documents do. */
async function makeJpxPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const ctx = doc.context
  const img = ctx.flateStream(new Uint8Array([0, 1, 2, 3]))
  img.dict.set(PDFName.of('Type'), PDFName.of('XObject'))
  img.dict.set(PDFName.of('Subtype'), PDFName.of('Image'))
  img.dict.set(PDFName.of('Width'), PDFNumber.of(1))
  img.dict.set(PDFName.of('Height'), PDFNumber.of(1))
  img.dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'))
  img.dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8))
  img.dict.set(PDFName.of('Filter'), PDFName.of('JPXDecode'))
  const xobjects = PDFDict.withContext(ctx)
  xobjects.set(PDFName.of('Im1'), ctx.register(img))
  const resources = PDFDict.withContext(ctx)
  resources.set(PDFName.of('XObject'), xobjects)
  page.node.set(PDFName.of('Resources'), resources)
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream('q 400 0 0 300 0 0 cm /Im1 Do Q')))
  return doc.save()
}

describe('isXfaPdf', () => {
  it('detects a form-based XFA document', async () => {
    expect(await isXfaPdf(buf(await makeXfaPdf()))).toBe(true)
  })
  it('leaves ordinary PDFs alone', async () => {
    expect(await isXfaPdf(buf(await makePdf(1)))).toBe(false)
  })
})

describe('emptyContentPages', () => {
  it('flags only the pages that draw nothing', async () => {
    const doc = await PDFDocument.create()
    const drawn = await makePdf(1)
    const drawnDoc = await PDFDocument.load(drawn)
    const [copied] = await doc.copyPages(drawnDoc, [0])
    doc.addPage(copied)
    doc.addPage([400, 600])
    const bytes = await doc.save()
    expect(await emptyContentPages(buf(bytes))).toEqual([1])
  })
  it('finds nothing in a fully drawn document', async () => {
    expect(await emptyContentPages(buf(await makePdf(2)))).toEqual([])
  })
})

describe('specialImageFilters', () => {
  it('reports JPEG2000 image compression', async () => {
    expect(await specialImageFilters(buf(await makeJpxPdf()))).toEqual(['JPXDecode'])
  })
  it('reports nothing for ordinary PDFs', async () => {
    expect(await specialImageFilters(buf(await makePdf(1)))).toEqual([])
  })
})

/** A one-page PDF whose page resources carry a font with the given BaseFont name and (optionally) an embedded font file. */
async function makeFontPdf(baseFont: string, embedded: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 600])
  const ctx = doc.context
  const descriptor = PDFDict.withContext(ctx)
  descriptor.set(PDFName.of('Type'), PDFName.of('FontDescriptor'))
  descriptor.set(PDFName.of('FontName'), PDFName.of(baseFont))
  if (embedded) descriptor.set(PDFName.of('FontFile2'), ctx.register(ctx.flateStream(new Uint8Array([1, 2, 3]))))
  const font = PDFDict.withContext(ctx)
  font.set(PDFName.of('Type'), PDFName.of('Font'))
  font.set(PDFName.of('Subtype'), PDFName.of('TrueType'))
  font.set(PDFName.of('BaseFont'), PDFName.of(baseFont))
  font.set(PDFName.of('FontDescriptor'), ctx.register(descriptor))
  const fonts = PDFDict.withContext(ctx)
  fonts.set(PDFName.of('F1'), ctx.register(font))
  const resources = PDFDict.withContext(ctx)
  resources.set(PDFName.of('Font'), fonts)
  page.node.set(PDFName.of('Resources'), resources)
  return doc.save()
}

/** A composite (Type0) font: the descriptor and font file sit on the descendant CIDFont, as real generators build them. */
async function makeType0FontPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 600])
  const ctx = doc.context
  const descriptor = PDFDict.withContext(ctx)
  descriptor.set(PDFName.of('FontName'), PDFName.of('AAAAAA+CalligrapherRegular'))
  descriptor.set(PDFName.of('FontFile2'), ctx.register(ctx.flateStream(new Uint8Array([1]))))
  const descendant = PDFDict.withContext(ctx)
  descendant.set(PDFName.of('Type'), PDFName.of('Font'))
  descendant.set(PDFName.of('Subtype'), PDFName.of('CIDFontType2'))
  descendant.set(PDFName.of('BaseFont'), PDFName.of('AAAAAA+CalligrapherRegular'))
  descendant.set(PDFName.of('FontDescriptor'), ctx.register(descriptor))
  const descendants = PDFArray.withContext(ctx)
  descendants.push(ctx.register(descendant))
  const font = PDFDict.withContext(ctx)
  font.set(PDFName.of('Type'), PDFName.of('Font'))
  font.set(PDFName.of('Subtype'), PDFName.of('Type0'))
  font.set(PDFName.of('BaseFont'), PDFName.of('AAAAAA+CalligrapherRegular'))
  font.set(PDFName.of('DescendantFonts'), descendants)
  const fonts = PDFDict.withContext(ctx)
  fonts.set(PDFName.of('F1'), ctx.register(font))
  const resources = PDFDict.withContext(ctx)
  resources.set(PDFName.of('Font'), fonts)
  page.node.set(PDFName.of('Resources'), resources)
  return doc.save()
}

describe('atRiskFontPages', () => {
  it('flags a page using an embedded font with a placeholder subset tag', async () => {
    const risky = await atRiskFontPages(buf(await makeFontPdf('AAAAAA+CalligrapherRegular', true)))
    expect([...risky.entries()]).toEqual([[0, 'CalligrapherRegular']])
  })
  it('flags a composite Type0 font through its descendant', async () => {
    const risky = await atRiskFontPages(buf(await makeType0FontPdf()))
    expect([...risky.entries()]).toEqual([[0, 'CalligrapherRegular']])
  })
  it('leaves a properly subset font alone', async () => {
    expect((await atRiskFontPages(buf(await makeFontPdf('BCDEEE+Calibri', true)))).size).toBe(0)
  })
  it('leaves a non-embedded font alone, placeholder tag or not', async () => {
    expect((await atRiskFontPages(buf(await makeFontPdf('AAAAAA+CalligrapherRegular', false)))).size).toBe(0)
  })
})

describe('interleaveInputs', () => {
  const image = (w: number): MergeInput => ({ kind: 'image', image: { data: new Uint8Array([1]), kind: 'png' }, pageSize: { width: w, height: 100 } })
  it('keeps page order, grouping untouched pages into runs', () => {
    const data = new ArrayBuffer(0)
    const out = interleaveInputs(data, 5, new Map([[1, image(10)], [3, image(30)]]))
    expect(out.map((i) => i.kind)).toEqual(['pdf-pages', 'image', 'pdf-pages', 'image', 'pdf-pages'])
    expect((out[0] as { pages: number[] }).pages).toEqual([0])
    expect((out[2] as { pages: number[] }).pages).toEqual([2])
    expect((out[4] as { pages: number[] }).pages).toEqual([4])
  })
  it('returns one pdf-pages input when nothing is replaced', () => {
    const out = interleaveInputs(new ArrayBuffer(0), 3, new Map())
    expect(out).toEqual([{ kind: 'pdf-pages', data: expect.any(ArrayBuffer), pages: [0, 1, 2] }])
  })
})
