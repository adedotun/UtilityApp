import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { JPX } from './fixtures'
import { addFiles, downloadVia, runJob } from './helpers'

/**
 * Regression tests for blank conversions of scanned PDFs. jpx.pdf stores
 * its only page as a JPEG2000 (JPXDecode) image — one of the two encodings
 * real-world scans use. PDF.js decodes it with its WebAssembly OpenJPEG
 * module, loaded from the bundled /wasm directory (wired in
 * src/lib/pdfjs.ts, served by the pdfjsAssetsPlugin in vite.config.ts).
 * When that wiring was missing, the file was perfectly valid but every
 * render came out blank — PDF to images returned white pages.
 */

async function darkPixelCount(page: import('@playwright/test').Page, pngBase64: string): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return -1
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      if (data[i + 3] > 0 && luminance < 160) count++
    }
    return count
  }, pngBase64)
}

test('a JPEG2000 scan renders its content in the file-list thumbnail', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [JPX])

  const thumb = page.locator('li', { hasText: 'jpx.pdf' }).locator('img')
  await expect(thumb).toBeVisible()
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)

  const b64 = await thumb.evaluate((el: HTMLImageElement) => el.src.split(',')[1] ?? '')
  expect(await darkPixelCount(page, b64)).toBeGreaterThan(500)
})

test('rendering a JPEG2000 scan fetches the bundled OpenJPEG decoder', async ({ page }) => {
  const wasmResponses: { url: string; status: number }[] = []
  page.on('response', (res) => {
    if (res.url().includes('/wasm/')) wasmResponses.push({ url: res.url(), status: res.status() })
  })

  await page.goto('/tools/merge-pdf')
  await addFiles(page, [JPX])

  const thumb = page.locator('li', { hasText: 'jpx.pdf' }).locator('img')
  await expect(thumb).toBeVisible()
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await expect.poll(() => wasmResponses.some((r) => r.url.includes('openjpeg'))).toBe(true)
  expect(wasmResponses.every((r) => r.status === 200)).toBe(true)
})

test('PDF to images converts a JPEG2000 scan into a non-blank image', async ({ page }) => {
  await page.goto('/tools/pdf-to-images')
  await addFiles(page, [JPX])
  await runJob(page, 'Convert to images')

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  const { path } = await downloadVia(page, () => downloadButton.click())
  const zip = await JSZip.loadAsync(readFileSync(path))
  const png = zip.file('page-1.png')
  expect(png).not.toBeNull()
  const b64 = await png!.async('base64')
  expect(await darkPixelCount(page, b64)).toBeGreaterThan(500)
})
