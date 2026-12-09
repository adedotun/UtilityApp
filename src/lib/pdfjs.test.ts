import { describe, expect, it } from 'vitest'
import { pdfDocParams, pdfjsLib } from './pdfjs'

// PDF.js uses Uint8Array.prototype.toHex, which this Node runtime does not
// provide (current browsers do). Polyfill it for the test environment only.
const u8proto = Uint8Array.prototype as unknown as { toHex?: () => string }
if (typeof u8proto.toHex !== 'function') {
  Object.defineProperty(Uint8Array.prototype, 'toHex', {
    value: function (this: Uint8Array) {
      return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('')
    },
  })
}

/**
 * Under Vitest the bundled worker URL is a root-relative /node_modules path;
 * resolve it as a file URL against the cwd, the same fix the tool processes
 * use. In the browser the URL Vite emits is used untouched.
 */
function resolveWorkerForNode(): void {
  const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process
  if (!proc?.versions?.node || !proc.cwd) return
  const src = pdfjsLib.GlobalWorkerOptions.workerSrc as unknown as string
  if (typeof src === 'string' && src.startsWith('/node_modules/')) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `file://${proc.cwd()}${src}`
  }
}

/**
 * A minimal one-page PDF whose text is set in a Type0 (CID) font with the
 * predefined CMap UniJIS-UCS2-H. The font is not embedded and there is no
 * ToUnicode map, so the character codes <0041 0042> can only be decoded into
 * "AB" if PDF.js can load the external CMap file that pdfDocParams points
 * at. Without the bundled CMaps this document's text is unreadable — the
 * same failure that made affected pages render blank in the app.
 */
function buildCidPdf(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEE+FakeCJK /Encoding /UniJIS-UCS2-H /DescendantFonts [6 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEE+FakeCJK /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /ABCDEE+FakeCJK /Flags 4 /FontBBox [0 0 1000 1000] /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
  ]
  const stream = 'BT /F1 24 Tf 40 100 Td <00410042> Tj ET'
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xrefAt = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

describe('pdfDocParams font data', () => {
  it('decodes text set in a CID font whose encoding is an external CMap', async () => {
    resolveWorkerForNode()
    const doc = await pdfjsLib.getDocument(pdfDocParams(buildCidPdf())).promise
    const page = await doc.getPage(1)
    const content = await page.getTextContent()
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join('')
    expect(text).toBe('AB')
  })
})

describe('pdfDocParams image decoders', () => {
  it('points PDF.js at the bundled wasm directory', () => {
    // JBIG2 and JPEG2000 images — the encodings scanned documents use —
    // decode through WebAssembly modules loaded from this URL. Without it
    // they fail silently and scanned pages render blank.
    const params = pdfDocParams(new Uint8Array([1, 2, 3]))
    expect(params.wasmUrl.endsWith('/wasm/')).toBe(true)
  })
})
