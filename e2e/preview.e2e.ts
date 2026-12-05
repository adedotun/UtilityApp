import { expect, test } from '@playwright/test'
import { ALPHA, BETA } from './fixtures'
import { addFiles, runJob } from './helpers'

/** The smallest valid PNG (1×1), fed to the file input as an in-memory file. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
)

test('an added PDF shows a rendered first-page thumbnail in the file list', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA])

  const thumb = page.locator('li', { hasText: 'alpha.pdf' }).locator('img')
  await expect(thumb).toBeVisible()
  // The thumbnail is a real rendered page, not a placeholder: it decoded.
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
})

test('an added image shows a thumbnail of the photo itself in the file list', async ({ page }) => {
  await page.goto('/tools/convert-image')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  })

  const thumb = page.locator('li', { hasText: 'dot.png' }).locator('img')
  await expect(thumb).toBeVisible()
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)
})

/**
 * A finished file can be previewed next to its Download button: the dialog
 * renders the merged PDF page by page through the app's own renderer, so
 * what shows is what the file holds.
 */
test('a merged file can be previewed before downloading', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, BETA])
  await runJob(page, 'Merge 2 files')

  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('merged.pdf')).toBeVisible()
  await expect(dialog.getByText('Page 1 of 5')).toBeVisible()

  // The first page really rendered — its text left dark pixels on the canvas.
  await expect
    .poll(async () =>
      dialog.locator('canvas').evaluate((c) => {
        const canvas = c as HTMLCanvasElement
        const ctx = canvas.getContext('2d')
        if (!ctx || canvas.width === 0) return 0
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        let marked = 0
        for (let i = 0; i < data.length; i += 16) {
          if (data[i + 3] > 16 && (data[i] + data[i + 1] + data[i + 2]) / 3 < 210) marked++
        }
        return marked
      }),
    )
    .toBeGreaterThan(50)

  await dialog.getByRole('button', { name: 'Next page' }).click()
  await expect(dialog.getByText('Page 2 of 5')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // The results, Download included, are untouched by the preview.
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeVisible()
})
