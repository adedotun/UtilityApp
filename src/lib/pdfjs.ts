import * as pdfjsLib from 'pdfjs-dist'
// Locally bundled worker — never a CDN. Vite emits it as a separate asset.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - vite url import
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl as string
export { pdfjsLib }
export type PdfDocProxy = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>

/**
 * PDF.js can only draw or decode content with data files it can reach:
 *
 * - Fonts. A PDF that embeds its fonts is fine, but one that merely
 *   references a font by name — the standard Helvetica/Times/Courier
 *   family, or a CID-encoded font — needs the standard-font substitutes
 *   and the CMap tables, or its pages render blank.
 * - Images. Scanned pages are usually stored as JBIG2 or JPEG2000 (JPX)
 *   images, which PDF.js decodes with WebAssembly modules. Without the
 *   wasm directory those images silently fail to decode and the page
 *   renders blank even though the file is fine — the classic shape of a
 *   bank or government scan.
 *
 * All three directories ship with the app (vite.config.ts serves them in
 * dev and copies them into dist), and every getDocument call must point
 * at them through pdfDocParams.
 */
function assetParams(): { cMapUrl: string; cMapPacked: boolean; standardFontDataUrl: string; wasmUrl: string } {
  const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process
  if (proc?.versions?.node && proc.cwd) {
    // Under Vitest/Node the locations are plain filesystem paths into the package.
    const base = `${proc.cwd()}/node_modules/pdfjs-dist`
    return { cMapUrl: `${base}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}/standard_fonts/`, wasmUrl: `${base}/wasm/` }
  }
  return { cMapUrl: '/cmaps/', cMapPacked: true, standardFontDataUrl: '/standard_fonts/', wasmUrl: '/wasm/' }
}

/** getDocument parameters with the bundled PDF.js data files wired in. Use for every PDF.js load. */
export function pdfDocParams(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.slice(0))
  // useSystemFonts is off so rendering never depends on which fonts a
  // visitor happens to have installed: the bundled substitutes are used
  // everywhere, so the same PDF renders the same way on every machine —
  // and a missing font-data bundle fails loudly instead of being masked
  // by a local font fallback on some machines only.
  return { data: bytes, useSystemFonts: false, ...assetParams() }
}

export async function loadPdfJs(data: ArrayBuffer): Promise<PdfDocProxy> {
  return pdfjsLib.getDocument(pdfDocParams(data)).promise
}

/**
 * Renders one page (1-based) to PNG bytes at the given scale, and reports
 * whether anything visible was drawn. `width`/`height` are the page size in
 * points (scale 1), so a caller can embed the picture on a same-size page.
 * `blank` is a sampled pixel check: a page with real content leaves dark
 * marks, while an empty page — or one whose content this renderer cannot
 * decode — stays uniformly light.
 */
export async function renderPageImage(doc: PdfDocProxy, pageNum: number, scale = 2): Promise<{ png: Uint8Array; width: number; height: number; blank: boolean }> {
  const page = await doc.getPage(pageNum)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let marked = 0
  let sampled = 0
  // Every fourth pixel is plenty to tell a drawn page from an empty one.
  for (let i = 0; i < data.length; i += 16) {
    sampled++
    if (data[i + 3] > 16 && (data[i] + data[i + 1] + data[i + 2]) / 3 < 210) marked++
  }
  const blank = sampled === 0 || marked / sampled < 0.0004
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  if (!blob) throw new Error('A page could not be rendered.')
  const base = page.getViewport({ scale: 1 })
  return { png: new Uint8Array(await blob.arrayBuffer()), width: base.width, height: base.height, blank }
}

/** Renders one page (1-based) into the canvas at the given CSS width. Returns the canvas scale used. */
export async function renderPage(doc: PdfDocProxy, pageNum: number, canvas: HTMLCanvasElement, targetWidth: number): Promise<number> {
  const page = await doc.getPage(pageNum)
  const base = page.getViewport({ scale: 1 })
  const scale = targetWidth / base.width
  const viewport = page.getViewport({ scale })
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  return scale
}
