import { createCanvas } from '@napi-rs/canvas'
import { createRequire } from 'node:module'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib'

// fontkit is CommonJS; pdf-lib needs it registered to embed a real font for the at-risk fixture.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fontkit = createRequire(import.meta.url)('fontkit')
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Programmatic fixtures for the e2e suite — no binary files are committed.
 * global-setup.ts calls generateFixtures() before the run; specs import the
 * paths and the known facts (page counts, page widths, strings) from here.
 *
 * Page widths are all distinct so a downloaded PDF can be verified with
 * pdf-lib alone: page count + the width sequence proves which source pages
 * ended up where, in which order.
 */
export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '.fixtures')

export const ALPHA = join(FIXTURE_DIR, 'alpha.pdf')
export const BETA = join(FIXTURE_DIR, 'beta.pdf')
export const FORM = join(FIXTURE_DIR, 'form.pdf')
export const SCAN = join(FIXTURE_DIR, 'scan.pdf')
export const PHOTO = join(FIXTURE_DIR, 'photo.jpg')
export const XFA = join(FIXTURE_DIR, 'xfa.pdf')
export const APPEARANCE = join(FIXTURE_DIR, 'appearance.pdf')
export const ATRISK = join(FIXTURE_DIR, 'atrisk.pdf')
export const JPX = join(FIXTURE_DIR, 'jpx.pdf')

/** jpx.pdf — one image-only page whose image is JPEG2000-encoded (see below). */
export const JPX_WIDTH = 200

/** appearance.pdf — one page whose only content is a filled form field (see below). */
export const APPEARANCE_WIDTH = 500
export const APPEARANCE_TEXT = 'APPEARANCE ONLY'
/** atrisk.pdf — one text page in a real embedded font renamed to the placeholder subset tag. */
export const ATRISK_WIDTH = 560
export const ATRISK_FONT_NAME = 'CalligrapherRegular'

/** photo.jpg — a plain JPEG of this width, for the mixed merge test. */
export const PHOTO_WIDTH = 432

/** alpha.pdf — 3 text pages. */
export const ALPHA_WIDTHS = [500, 520, 540]
export const ALPHA_LINES = ['Alpha page one', 'Alpha page two', 'Alpha page three']
/** beta.pdf — 2 text pages. */
export const BETA_WIDTHS = [600, 620]
export const BETA_LINES = ['Beta page one', 'Beta page two']
/** form.pdf — one text field with this name. */
export const FORM_FIELD = 'fullName'
/** scan.pdf — one image-only page; OCR should read this word from it. */
export const SCAN_WORD = 'ZEBRA'

async function textPdf(widths: number[], lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  widths.forEach((width, i) => {
    const page = doc.addPage([width, 600])
    page.drawText(lines[i], { x: 40, y: 520, size: 24, font })
    page.drawText('Fixture document for end-to-end tests.', { x: 40, y: 480, size: 12, font })
  })
  return doc.save()
}

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([612, 792])
  page.drawText('Full name:', { x: 60, y: 700, size: 14, font })
  const form = doc.getForm()
  const field = form.createTextField(FORM_FIELD)
  field.addToPage(page, {
    x: 60,
    y: 660,
    width: 320,
    height: 26,
    textColor: rgb(0, 0, 0),
    backgroundColor: rgb(1, 1, 1),
    borderColor: rgb(0.4, 0.4, 0.4),
    borderWidth: 1,
  })
  return doc.save()
}

/**
 * One image-only page whose pixels spell the scan words — the same recipe as
 * the OCR unit tests (text rendered to a PNG with @napi-rs/canvas, embedded
 * full-page with pdf-lib), so the file has no text layer at all.
 */
async function scanPdf(): Promise<Uint8Array> {
  const canvas = createCanvas(1800, 600)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 1800, 600)
  ctx.fillStyle = '#000000'
  ctx.font = '120px sans-serif'
  ctx.fillText('ZEBRA CROSSING', 90, 240)
  ctx.font = '72px sans-serif'
  ctx.fillText('handle with care', 90, 420)
  const png = new Uint8Array(canvas.toBuffer('image/png'))

  const doc = await PDFDocument.create()
  const image = await doc.embedPng(png)
  const page = doc.addPage([612, 204])
  page.drawImage(image, { x: 0, y: 0, width: 612, height: 204 })
  return doc.save()
}

/** A plain JPEG photo of a distinctive width, for tools that accept images alongside PDFs. */
function photoJpg(): Uint8Array {
  const canvas = createCanvas(PHOTO_WIDTH, 288)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#bb5d2a'
  ctx.fillRect(0, 0, PHOTO_WIDTH, 288)
  return new Uint8Array(canvas.toBuffer('image/jpeg'))
}

/**
 * A form-based (XFA) PDF, the shape bank and government forms take: the
 * catalog carries an /XFA form definition and the page itself is empty —
 * there is no page content for a merger to copy.
 */
async function xfaPdf(): Promise<Uint8Array> {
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

/**
 * A page that draws nothing in its content stream: its only visible content
 * is a filled form field, which lives in the field's annotation appearance.
 * Copying the page as-is loses the value; the merge must substitute a
 * rendering of the page for the content to survive.
 */
async function appearancePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([APPEARANCE_WIDTH, 600])
  const form = doc.getForm()
  const field = form.createTextField('note')
  field.addToPage(page, { x: 40, y: 480, width: 380, height: 40, textColor: rgb(0, 0, 0), backgroundColor: rgb(1, 1, 1), borderWidth: 0 })
  field.setText(APPEARANCE_TEXT)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  form.updateFieldAppearances(font)
  return doc.save()
}

export async function generateFixtures(): Promise<void> {
  mkdirSync(FIXTURE_DIR, { recursive: true })
  writeFileSync(ALPHA, await textPdf(ALPHA_WIDTHS, ALPHA_LINES))
  writeFileSync(BETA, await textPdf(BETA_WIDTHS, BETA_LINES))
  writeFileSync(FORM, await formPdf())
  writeFileSync(SCAN, await scanPdf())
  writeFileSync(PHOTO, photoJpg())
  writeFileSync(XFA, await xfaPdf())
  writeFileSync(APPEARANCE, await appearancePdf())
  writeFileSync(ATRISK, await atriskPdf())
  writeFileSync(JPX, await jpxPdf())
}

/**
 * A text page set in a real embedded font (Liberation Sans from the PDF.js
 * package) whose subset tag has been renamed to the placeholder form —
 * "AAAAAA+CalligrapherRegular" — that Adobe Reader refuses to extract.
 * The font program itself is genuine, so the app's renderer draws the page
 * normally and the merge can substitute the picture.
 */
async function atriskPdf(): Promise<Uint8Array> {
  const { readFileSync } = await import('node:fs')
  const ttfPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'pdfjs-dist', 'standard_fonts', 'LiberationSans-Regular.ttf')
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  // Full embedding, not a subset: pdf-lib's subsetter needs fontkit 1.x's
  // stream API, and the rename below supplies the subset tag regardless.
  const font = await doc.embedFont(new Uint8Array(readFileSync(ttfPath)))
  const page = doc.addPage([ATRISK_WIDTH, 600])
  page.drawText('Set in an at-risk font', { x: 40, y: 520, size: 24, font })
  // Rename after saving: renaming a still-pending subset embed disturbs
  // pdf-lib's save-time font completion, so the saved file is reloaded and
  // its font dict renamed in place — the font program itself is untouched.
  const saved = await doc.save()
  const reloaded = await PDFDocument.load(saved)
  const resources = reloaded.getPage(0).node.Resources()
  const fonts = reloaded.context.lookup(resources?.get(PDFName.of('Font')))
  if (fonts instanceof PDFDict) {
    for (const [, ref] of fonts.entries()) {
      const dict = reloaded.context.lookup(ref)
      if (!(dict instanceof PDFDict)) continue
      dict.set(PDFName.of('BaseFont'), PDFName.of(`AAAAAA+${ATRISK_FONT_NAME}`))
      const descriptor = reloaded.context.lookup(dict.get(PDFName.of('FontDescriptor')))
      if (descriptor instanceof PDFDict) descriptor.set(PDFName.of('FontName'), PDFName.of(`AAAAAA+${ATRISK_FONT_NAME}`))
    }
  }
  return reloaded.save()
}

/**
 * A lossless JPEG2000 file (200×100, black bars on white), made once with
 * Pillow and kept here as base64 — the suite generates everything else
 * from code, but no JPEG2000 encoder is available to it at run time.
 */
const JP2_B64 = `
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`

/**
 * One image-only page whose picture is stored with JPXDecode (JPEG2000) —
 * one of the two encodings real-world scans use (the other is JBIG2).
 * PDF.js decodes it with its WebAssembly OpenJPEG module; without the
 * bundled wasm directory the page renders blank, which is exactly the
 * failure this fixture exists to catch.
 */
async function jpxPdf(): Promise<Uint8Array> {
  const jp2 = new Uint8Array(Buffer.from(JP2_B64.replace(/\s/g, ''), 'base64'))
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const image = ctx.stream(jp2)
  image.dict.set(PDFName.of('Type'), PDFName.of('XObject'))
  image.dict.set(PDFName.of('Subtype'), PDFName.of('Image'))
  image.dict.set(PDFName.of('Width'), ctx.obj(JPX_WIDTH))
  image.dict.set(PDFName.of('Height'), ctx.obj(100))
  image.dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'))
  image.dict.set(PDFName.of('BitsPerComponent'), ctx.obj(8))
  image.dict.set(PDFName.of('Filter'), PDFName.of('JPXDecode'))
  const page = doc.addPage([JPX_WIDTH, 100])
  const contents = ctx.flateStream(`q ${JPX_WIDTH} 0 0 100 0 0 cm /Im1 Do Q`)
  page.node.set(PDFName.of('Contents'), ctx.register(contents))
  const xobjects = PDFDict.withContext(ctx)
  xobjects.set(PDFName.of('Im1'), ctx.register(image))
  const resources = PDFDict.withContext(ctx)
  resources.set(PDFName.of('XObject'), xobjects)
  page.node.set(PDFName.of('Resources'), resources)
  return doc.save()
}

/** Sanity-check the generated fixtures so a broken generator fails the run loudly, not mysteriously inside a spec. */
export async function verifyFixtures(): Promise<void> {
  const { readFileSync } = await import('node:fs')
  const alpha = await PDFDocument.load(readFileSync(ALPHA))
  if (alpha.getPageCount() !== 3) throw new Error('alpha.pdf should have 3 pages')
  const beta = await PDFDocument.load(readFileSync(BETA))
  if (beta.getPageCount() !== 2) throw new Error('beta.pdf should have 2 pages')
  const form = await PDFDocument.load(readFileSync(FORM))
  const names = form.getForm().getFields().map((f) => f.getName())
  if (!names.includes(FORM_FIELD)) throw new Error(`form.pdf should carry the ${FORM_FIELD} field, got: ${names.join(', ')}`)
  const scan = await PDFDocument.load(readFileSync(SCAN))
  if (scan.getPageCount() !== 1) throw new Error('scan.pdf should have 1 page')
  const xfa = await PDFDocument.load(readFileSync(XFA))
  if (xfa.getPageCount() !== 1 || !xfa.catalog.get(PDFName.of('AcroForm'))) throw new Error('xfa.pdf should carry an AcroForm catalog entry')
  const appearance = await PDFDocument.load(readFileSync(APPEARANCE))
  if (appearance.getForm().getTextField('note').getText() !== APPEARANCE_TEXT) throw new Error('appearance.pdf should carry its filled field')
  const atrisk = await PDFDocument.load(readFileSync(ATRISK))
  if (atrisk.getPageCount() !== 1) throw new Error('atrisk.pdf should have 1 page')
  const jpx = await PDFDocument.load(readFileSync(JPX))
  const jpxResources = jpx.getPage(0).node.Resources()
  const jpxXObjects = jpx.context.lookup(jpxResources?.get(PDFName.of('XObject')))
  const jpxImage = jpxXObjects instanceof PDFDict ? jpx.context.lookup(jpxXObjects.get(PDFName.of('Im1'))) : undefined
  // The image is a stream object; its dictionary rides on its .dict.
  const jpxDict = (jpxImage as { dict?: PDFDict } | undefined)?.dict
  const jpxFilter = jpxDict?.get(PDFName.of('Filter'))?.toString()
  if (jpx.getPageCount() !== 1 || jpxFilter !== '/JPXDecode') throw new Error(`jpx.pdf should carry one JPXDecode image, got filter ${jpxFilter}`)
}
