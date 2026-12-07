import { expect, test } from '@playwright/test'
import { ALPHA, BETA } from './fixtures'
import { addFiles, runJob } from './helpers'

test('a merged result can be carried straight into Compress PDF', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, BETA])
  await runJob(page, 'Merge 2 files')

  // The continue row offers tools that accept a PDF, with the rest behind
  // a show-all toggle.
  await expect(page.getByText('Continue with this file')).toBeVisible()
  await expect(page.getByRole('button', { name: /Show all \d+ tools/ })).toBeVisible()

  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click()
  await expect(page).toHaveURL(/\/tools\/compress-pdf$/)

  // The merged file is already in Step 1 — no download or re-upload.
  const row = page.getByRole('listitem').filter({ hasText: 'merged.pdf' })
  await expect(row).toBeVisible()
  await expect(row).toContainText('5 pages')
})
