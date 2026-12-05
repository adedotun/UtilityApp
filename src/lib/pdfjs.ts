import * as pdfjsLib from 'pdfjs-dist'
// Locally bundled worker — never a CDN. Vite emits it as a separate asset.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - vite url import
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl as string
export { pdfjsLib }
export type PdfDocProxy = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>

/**
 * PDF.js can only draw or decode text for fonts it can reach. A PDF that
 * embeds its fonts is fine, but a PDF that merely references a font by name —
 * the standard Helvetica/Times/Courier family, or a CID-encoded font — needs
 * PDF.js's own data files: the standard-font substitutes and the CMap tables.
 * Both ship with the app (vite.config.ts serves them in dev and copies them
 * into dist), and every getDocument call must point at them through
 * pdfDocParams, or pages using non-embedded fonts render blank.
 */
function fontDataParams(): { cMapUrl: string; cMapPacked: boolean; standardFontDataUrl: string } {
  const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process
  if (proc?.versions?.node && proc.cwd) {
    // Under Vitest/Node the locations are plain filesystem paths into the package.
    const base = `${proc.cwd()}/node_modules/pdfjs-dist`
    return { cMapUrl: `${base}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}/standard_fonts/` }
  }
  return { cMapUrl: '/cmaps/', cMapPacked: true, standardFontDataUrl: '/standard_fonts/' }
}

/** getDocument parameters with the bundled font data wired in. Use for every PDF.js load. */
export function pdfDocParams(data: ArrayBuffer | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.slice(0))
  // useSystemFonts is off so rendering never depends on which fonts a
  // visitor happens to have installed: the bundled substitutes are used
  // everywhere, so the same PDF renders the same way on every machine —
  // and a missing font-data bundle fails loudly instead of being masked
  // by a local font fallback on some machines only.
  return { data: bytes, useSystemFonts: false, ...fontDataParams() }
}

export async function loadPdfJs(data: ArrayBuffer): Promise<PdfDocProxy> {
  return pdfjsLib.getDocument(pdfDocParams(data)).promise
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
