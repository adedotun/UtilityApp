import { expect, test } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import { ALPHA, ALPHA_WIDTHS, APPEARANCE, APPEARANCE_WIDTH, ATRISK, ATRISK_FONT_NAME, ATRISK_WIDTH, BETA, BETA_WIDTHS, XFA } from './fixtures'
import { addFiles, downloadVia, pdfPageWidths, runJob } from './helpers'

/** True when the merged page at `index` is a picture (an embedded image), not copied page content. */
async function pageIsImage(path: string, index: number): Promise<boolean> {
  const doc = await PDFDocument.load(readFileSync(path))
  const resources = doc.getPage(index).node.Resources()
  const xobjects = doc.context.lookup(resources?.get(PDFName.of('XObject')))
  if (!(xobjects instanceof PDFDict)) return false
  for (const [, ref] of xobjects.entries()) {
    const obj = doc.context.lookup(ref)
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined
    if (dict?.get(PDFName.of('Subtype'))?.toString() === '/Image') return true
  }
  return false
}

test('merge skips a form-based XFA PDF with an explanation instead of merging blank pages', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, XFA, BETA])

  await runJob(page, 'Merge 3 files')

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  await expect(downloadButton).toBeVisible()
  await expect(page.getByText(/skipped "xfa\.pdf" \(form-based XFA PDF/)).toBeVisible()

  const { path } = await downloadVia(page, () => downloadButton.click())
  // Only the two ordinary PDFs contribute pages — no blank XFA page is carried along.
  expect(await pdfPageWidths(path)).toEqual([...ALPHA_WIDTHS, ...BETA_WIDTHS])
})

test('merge refuses when a form-based XFA PDF leaves nothing mergeable, and says why', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, XFA])

  await runJob(page, 'Merge 2 files')

  // The refusal is the job's alert (the same text also sits in the file list).
  await expect(page.getByRole('alert')).toContainText(/is a form-based \(XFA\) PDF/)
  await expect(page.getByRole('alert')).toContainText(/print it to PDF/)
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toHaveCount(0)
})

test('merge substitutes a rendering for a page whose content lives in a form field appearance', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [APPEARANCE, BETA])

  await runJob(page, 'Merge 2 files')

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  await expect(downloadButton).toBeVisible()
  await expect(page.getByText(/added as images so their content shows/)).toBeVisible()

  const { path } = await downloadVia(page, () => downloadButton.click())
  expect(await pdfPageWidths(path)).toEqual([APPEARANCE_WIDTH, ...BETA_WIDTHS])
  // The appearance page became a picture of itself; beta's pages were copied as-is.
  expect(await pageIsImage(path, 0)).toBe(true)
  expect(await pageIsImage(path, 1)).toBe(false)
})

test('merge substitutes a rendering for a page in an embedded font some readers cannot extract', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ATRISK, BETA])

  await runJob(page, 'Merge 2 files')

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  await expect(downloadButton).toBeVisible()
  await expect(page.getByText(new RegExp(`embedded font "${ATRISK_FONT_NAME}"`))).toBeVisible()

  const { path } = await downloadVia(page, () => downloadButton.click())
  expect(await pdfPageWidths(path)).toEqual([ATRISK_WIDTH, ...BETA_WIDTHS])
  expect(await pageIsImage(path, 0)).toBe(true)
})
