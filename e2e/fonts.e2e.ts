import { expect, test } from '@playwright/test'
import { ALPHA } from './fixtures'
import { addFiles } from './helpers'

/**
 * Regression test for the blank-pages bug. alpha.pdf is drawn with pdf-lib's
 * Helvetica — a standard font the file only references by name; it is NOT
 * embedded. PDF.js can render such text only from its bundled standard-font
 * data (/standard_fonts, wired up in src/lib/pdfjs.ts and served by the
 * pdfjsAssetsPlugin in vite.config.ts). Without that data the page still
 * renders, but the text is missing and the thumbnail is a blank white page.
 *
 * The older thumbnail test in preview.e2e.ts only asserts the image decodes
 * (naturalWidth > 0), which a blank page also satisfies — that is how the bug
 * shipped unnoticed. This spec counts dark pixels in the rendered thumbnail:
 * real text produces them, a blank page produces none.
 */
test('a PDF with a non-embedded standard font renders visible text in its thumbnail', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA])

  const thumb = page.locator('li', { hasText: 'alpha.pdf' }).locator('img')
  await expect(thumb).toBeVisible()
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)

  const darkPixels = await thumb.evaluate(async (el: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = el.naturalWidth
    canvas.height = el.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return -1
    ctx.drawImage(el, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      if (data[i + 3] > 0 && luminance < 160) count++
    }
    return count
  })
  expect(darkPixels).toBeGreaterThan(50)
})

/**
 * The pixel count above cannot prove the bundled font data did the work:
 * if the standard-font files fail to load, PDF.js quietly falls back to a
 * generic browser font and the text still appears. What does prove the
 * wiring is the fetch itself — rendering a non-embedded Helvetica page must
 * request a font file from /standard_fonts and get a 200. If the loader
 * stops passing standardFontDataUrl there is no request at all; if the
 * files are missing from the build, the request 404s. (The CMap half of
 * the wiring is guarded by src/lib/pdfjs.test.ts: without a CMap, CID-font
 * text cannot even be decoded, so no fallback can mask it.)
 */
test('rendering a non-embedded standard font fetches the bundled font data', async ({ page }) => {
  const fontResponses: { url: string; status: number }[] = []
  page.on('response', (res) => {
    if (res.url().includes('/standard_fonts/')) fontResponses.push({ url: res.url(), status: res.status() })
  })

  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA])

  const thumb = page.locator('li', { hasText: 'alpha.pdf' }).locator('img')
  await expect(thumb).toBeVisible()
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await expect.poll(() => fontResponses.length).toBeGreaterThan(0)
  expect(fontResponses.every((r) => r.status === 200)).toBe(true)
})
