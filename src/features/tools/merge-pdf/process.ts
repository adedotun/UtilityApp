import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib'
import type { ImageInput } from '../images-to-pdf/process'

export type MergeInput =
  | { kind: 'pdf'; data: ArrayBuffer }
  | { kind: 'pdf-pages'; data: ArrayBuffer; pages: number[] }
  | { kind: 'image'; image: ImageInput; pageSize?: { width: number; height: number } }

/**
 * Merges PDFs and images into one PDF, in list order. Each PDF contributes
 * its pages (all of them, or the listed subset for 'pdf-pages'); each image
 * becomes one page — of its own size, or of `pageSize` when the image is a
 * rendered PDF page that must keep its original dimensions.
 */
export async function mergeFiles(inputs: MergeInput[]): Promise<Uint8Array> {
  if (inputs.length < 2) throw new Error('Add at least two files to merge.')
  const out = await PDFDocument.create()
  for (const input of inputs) {
    if (input.kind === 'image') {
      const embedded = input.image.kind === 'png' ? await out.embedPng(input.image.data) : await out.embedJpg(input.image.data)
      const width = input.pageSize?.width ?? embedded.width
      const height = input.pageSize?.height ?? embedded.height
      const page = out.addPage([width, height])
      page.drawImage(embedded, { x: 0, y: 0, width, height })
    } else {
      const src = await PDFDocument.load(new Uint8Array(input.data.slice(0)), { ignoreEncryption: true })
      const indices = input.kind === 'pdf' ? src.getPageIndices() : input.pages
      const pages = await out.copyPages(src, indices)
      pages.forEach((p) => out.addPage(p))
    }
  }
  return out.save()
}

export async function mergePdfs(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  return mergeFiles(buffers.map((data) => ({ kind: 'pdf' as const, data })))
}

async function loadForAnalysis(data: ArrayBuffer): Promise<PDFDocument> {
  return PDFDocument.load(new Uint8Array(data.slice(0)), { ignoreEncryption: true })
}

/**
 * True for a form-based (XFA) PDF — the kind many banks and governments
 * issue. Its pages are not stored as page content at all: the document
 * carries a form definition (the /XFA entry) that only form-aware readers
 * assemble into pages. Copying its pages, as merging does, yields blank
 * pages in every reader, so the merge detects and reports these instead
 * of silently producing blanks.
 */
export async function isXfaPdf(data: ArrayBuffer): Promise<boolean> {
  try {
    const doc = await loadForAnalysis(data)
    const acroRef = doc.catalog.get(PDFName.of('AcroForm'))
    if (!acroRef) return false
    const acro = doc.context.lookup(acroRef)
    if (!(acro instanceof PDFDict)) return false
    return acro.get(PDFName.of('XFA')) !== undefined
  } catch {
    return false
  }
}

/**
 * 0-based indices of pages whose content stream draws nothing. A page like
 * that can still show content — filled form values and stamps live in
 * annotation appearances, outside the content stream — so the merge
 * render-checks these pages and substitutes the picture when it shows
 * something. A page that is simply blank stays blank, which is correct.
 */
export async function emptyContentPages(data: ArrayBuffer): Promise<number[]> {
  const doc = await loadForAnalysis(data)
  const empty: number[] = []
  doc.getPages().forEach((page, i) => {
    const contents = page.node.get(PDFName.of('Contents'))
    if (!contents) {
      empty.push(i)
      return
    }
    const resolved = doc.context.lookup(contents)
    const streams = resolved instanceof PDFArray
      ? resolved.asArray().map((r) => doc.context.lookup(r)).filter((s): s is PDFStream => s instanceof PDFStream)
      : resolved instanceof PDFStream
        ? [resolved]
        : []
    const bytes = streams.reduce((a, s) => a + s.getContents().length, 0)
    if (bytes < 4) empty.push(i)
  })
  return empty
}

/**
 * Names of the image encodings found in a PDF that this app's preview
 * cannot always decode — the JBIG2 and JPEG2000 compression scanned
 * documents favour. Merging copies those pages untouched, so they show
 * in the finished file even when the preview here is blank; the merge
 * reports them so a blank preview is not mistaken for a lost page.
 */
export async function specialImageFilters(data: ArrayBuffer): Promise<string[]> {
  const found = new Set<string>()
  try {
    const doc = await loadForAnalysis(data)
    for (const page of doc.getPages()) {
      const resources = page.node.Resources()
      const xobjects = resources ? doc.context.lookup(resources.get(PDFName.of('XObject'))) : undefined
      if (!(xobjects instanceof PDFDict)) continue
      for (const [, ref] of xobjects.entries()) {
        const obj = doc.context.lookup(ref)
        // An image XObject is a stream; its entries live on the stream's dict.
        const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined
        if (!dict) continue
        if (dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue
        const filter = dict.get(PDFName.of('Filter'))
        const names = filter instanceof PDFArray ? filter.asArray() : filter ? [filter] : []
        for (const name of names) {
          const text = name.toString().replace(/^\//, '')
          if (text === 'JPXDecode' || text === 'JBIG2Decode') found.add(text)
        }
      }
    }
  } catch {
    // The report is best-effort; a file that resists inspection still merges.
  }
  return [...found]
}

/**
 * Pages that use an embedded font some readers cannot extract, mapped to
 * the font's name. The tell-tale sign is the subset tag: proper subsetters
 * stamp embedded subsets with six random letters (e.g. "BCDEEE+Calibri"),
 * while the generators behind the known-bad files use a placeholder tag of
 * six identical letters — "AAAAAA+CalligrapherRegular" is the shape Adobe
 * Reader reports as "Cannot extract the embedded font … some characters
 * may not display or print correctly". The font flaw is in the source
 * file, and copying the page copies the flaw; the merge render-checks
 * these pages and substitutes the picture, which displays everywhere.
 */
export async function atRiskFontPages(data: ArrayBuffer): Promise<Map<number, string>> {
  const risky = new Map<number, string>()
  try {
    const doc = await loadForAnalysis(data)
    doc.getPages().forEach((page, i) => {
      const resources = page.node.Resources()
      const fonts = resources ? doc.context.lookup(resources.get(PDFName.of('Font'))) : undefined
      if (!(fonts instanceof PDFDict)) return
      for (const [, ref] of fonts.entries()) {
        const font = doc.context.lookup(ref)
        if (!(font instanceof PDFDict)) continue
        // Composite (Type0) fonts keep their descriptor on the descendant
        // CIDFont, so the font and its descendants are all candidates.
        const candidates = [font]
        const descendants = doc.context.lookup(font.get(PDFName.of('DescendantFonts')))
        if (descendants instanceof PDFArray) {
          for (const r of descendants.asArray()) {
            const d = doc.context.lookup(r)
            if (d instanceof PDFDict) candidates.push(d)
          }
        }
        let name: string | null = null
        let embedded = false
        for (const candidate of candidates) {
          const base = candidate.get(PDFName.of('BaseFont'))?.toString().replace(/^\//, '') ?? ''
          const match = /^([A-Z])\1{5}\+(.+)$/.exec(base)
          if (match && !name) name = match[2]
          // Only an embedded font can fail extraction; a merely referenced
          // one is substituted by the reader and is not at risk.
          const descriptor = doc.context.lookup(candidate.get(PDFName.of('FontDescriptor')))
          if (descriptor instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor.get(PDFName.of(k)) !== undefined)) embedded = true
        }
        if (name && embedded && !risky.has(i)) risky.set(i, name)
      }
    })
  } catch {
    // Best-effort like the other reports; the file still merges.
  }
  return risky
}

/**
 * Builds the input sequence for one PDF when some of its pages are replaced
 * by rendered pictures: runs of untouched pages stay 'pdf-pages' inputs
 * (copied losslessly), each replaced page becomes its image input, all in
 * original page order.
 */
export function interleaveInputs(data: ArrayBuffer, pageCount: number, rendered: Map<number, MergeInput>): MergeInput[] {
  const out: MergeInput[] = []
  let run: number[] = []
  const flush = () => {
    if (run.length > 0) {
      out.push({ kind: 'pdf-pages', data, pages: run })
      run = []
    }
  }
  for (let i = 0; i < pageCount; i++) {
    const replacement = rendered.get(i)
    if (replacement) {
      flush()
      out.push(replacement)
    } else {
      run.push(i)
    }
  }
  flush()
  return out
}
