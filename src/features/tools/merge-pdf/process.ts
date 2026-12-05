import { PDFDocument } from 'pdf-lib'
import type { ImageInput } from '../images-to-pdf/process'

export type MergeInput =
  | { kind: 'pdf'; data: ArrayBuffer }
  | { kind: 'image'; image: ImageInput }

/**
 * Merges PDFs and images into one PDF, in list order. Each PDF contributes
 * all of its pages; each image is converted on the way in and becomes one
 * page of its own size — the same fit-to-image page Images to PDF makes.
 */
export async function mergeFiles(inputs: MergeInput[]): Promise<Uint8Array> {
  if (inputs.length < 2) throw new Error('Add at least two files to merge.')
  const out = await PDFDocument.create()
  for (const input of inputs) {
    if (input.kind === 'pdf') {
      const src = await PDFDocument.load(new Uint8Array(input.data.slice(0)), { ignoreEncryption: true })
      const pages = await out.copyPages(src, src.getPageIndices())
      pages.forEach((p) => out.addPage(p))
    } else {
      const embedded = input.image.kind === 'png' ? await out.embedPng(input.image.data) : await out.embedJpg(input.image.data)
      const page = out.addPage([embedded.width, embedded.height])
      page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height })
    }
  }
  return out.save()
}

export async function mergePdfs(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  return mergeFiles(buffers.map((data) => ({ kind: 'pdf' as const, data })))
}
