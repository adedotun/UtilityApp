import { statSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { SCAN } from './fixtures'
import { addFiles, downloadVia, runJob } from './helpers'

test('preset compression shrinks a scan and says by how much', async ({ page }) => {
  await page.goto('/tools/compress-pdf')
  await addFiles(page, [SCAN])
  await page.getByRole('radio', { name: /Smaller for email/ }).check()
  await runJob(page, 'Compress PDF')
  await expect(page.getByText(/Compressed from .+ to .+, saving \d+ percent/)).toBeVisible()
})

test('target size mode meets the target at the highest quality that fits', async ({ page }) => {
  await page.goto('/tools/compress-pdf')
  await addFiles(page, [SCAN])

  await page.getByRole('radio', { name: /Target size/ }).check()
  await page.getByLabel('Target size amount').fill('20')
  await page.getByLabel('Target size unit').selectOption('KB')

  await runJob(page, 'Compress PDF')
  await expect(page.getByText(/meeting the 20\.0 KB target at \d+ dpi/)).toBeVisible()

  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  const { path } = await downloadVia(page, () => downloadButton.click())
  expect(statSync(path).size).toBeLessThanOrEqual(20 * 1024)
})
