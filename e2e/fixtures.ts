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
}
