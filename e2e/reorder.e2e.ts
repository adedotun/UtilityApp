import { expect, test } from '@playwright/test'
import { ALPHA, ALPHA_WIDTHS, BETA, BETA_WIDTHS, FORM } from './fixtures'
import { addFiles, downloadVia, pdfPageWidths, runJob } from './helpers'

/**
 * Files can be reordered by dragging the handle (the arrow buttons stay).
 * The fixtures have distinct page widths (alpha 500/520/540, form 612,
 * beta 600/620), so the merged page widths prove the final order.
 */
test('dragging a file by its handle reorders the merge', async ({ page }) => {
  await page.goto('/tools/merge-pdf')
  await addFiles(page, [ALPHA, BETA, FORM])

  const list = page.locator('section[aria-label="Step 1, add files"] li')
  await expect(list).toHaveCount(3)
  await expect(list.nth(0)).toContainText('alpha.pdf')
  await expect(list.nth(2)).toContainText('form.pdf')

  const handle = page.getByRole('button', { name: 'Drag form.pdf to reorder' })
  const handleBox = await handle.boundingBox()
  const firstRowBox = await list.nth(0).boundingBox()
  if (!handleBox || !firstRowBox) throw new Error('missing boxes for the drag')

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleBox.x + handleBox.width / 2, firstRowBox.y + 4, { steps: 12 })
  await page.mouse.up()

  await expect(list.nth(0)).toContainText('form.pdf')
  await expect(list.nth(1)).toContainText('alpha.pdf')
  await expect(list.nth(2)).toContainText('beta.pdf')

  // The arrows still work alongside dragging: move the form back down one.
  await page.getByRole('button', { name: 'Move form.pdf later' }).click()
  await expect(list.nth(0)).toContainText('alpha.pdf')
  await expect(list.nth(1)).toContainText('form.pdf')

  // And the merge follows the final order: alpha, form, beta.
  await runJob(page, 'Merge 3 files')
  const downloadButton = page.getByRole('button', { name: 'Download', exact: true })
  await expect(downloadButton).toBeVisible()
  const { path } = await downloadVia(page, () => downloadButton.click())
  expect(await pdfPageWidths(path)).toEqual([...ALPHA_WIDTHS, 612, ...BETA_WIDTHS])
})
