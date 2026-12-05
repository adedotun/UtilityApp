import { expect, test } from '@playwright/test'
import { ALPHA, ALPHA_WIDTHS, PHOTO, PHOTO_WIDTH } from './fixtures'
import { addFiles, downloadVia, pdfPageWidths, runJob } from './helpers'

/**
 * Merge PDF accepts images alongside PDFs: each image is converted to a PDF
 * page of its own size, in list order. alpha.pdf has 3 pages of widths
 * 500/520/540 and photo.jpg is 432 wide, so the merged widths prove the
 * JPEG became the fourth page.
 */
test('merge combines a PDF and a JPEG into one PDF, image last', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, PHOTO])

  await runJob(page, 'Merge 2 files')

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  await expect(downloadButton).toBeVisible()
  await expect(page.getByText('2 files merged into 4 pages')).toBeVisible()

  const { path, name } = await downloadVia(page, () => downloadButton.click())
  expect(name).toBe('merged.pdf')
  expect(await pdfPageWidths(path)).toEqual([...ALPHA_WIDTHS, PHOTO_WIDTH])
})
