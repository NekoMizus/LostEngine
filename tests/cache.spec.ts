import { expect, test } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
import { crc32 } from 'node:zlib'
import { launchStudio } from './desktop.ts'
import { sampleCache } from './cache-fixture.ts'

test('Scan selected JS5 archives, inspect a partial record and cancel a long scan', async ({}, info) => {
  const { app, root, close } = await launchStudio()
  try {
    const folder = path.join(path.dirname(root), 'cache')
    sampleCache(folder, true)
    const snapshot = () => fs.readdirSync(folder).map((f) => crc32(fs.readFileSync(path.join(folder, f))))
    const original = snapshot()
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ filePaths: [dir], canceled: false })
    }, folder)
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 20000 })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('File').click()
    await button('Browse cache').click()
    await button('Open cache').click()
    await expect(page.locator('.cacheTools').first()).toContainText('Revision unverified')
    await button('Scan coverage').click()
    await page.getByLabel('16 Scenery').uncheck()
    await button('Scan selected').click()
    const grid = page.locator('.coverageGrid')
    await expect(grid).toContainText('3 of 5 records decoded')
    await expect(grid).toContainText('1 unsupported · 2 unreadable')
    await expect(grid).toContainText('Unsupported opcode 254 at byte 52')
    await expect(grid).toContainText('Group checksum mismatch')
    await page.screenshot({ path: info.outputPath('coverage.png') })
    await button('Group 0 · File 1').click()
    const details = page.locator('.cacheDetails')
    await expect(details).toContainText('Archive 19 · Group 0 · File 1')
    await expect(details).toContainText('Partial fields')
    await expect(details).toContainText('Byte 44')
    await expect(details).toContainText('Brass weights')
    await expect(details).not.toContainText('Ignored')
    await page.screenshot({ path: info.outputPath('failure.png') })
    await page.getByRole('button', { name: '3 Brass weights' }).click()
    await expect(details).toContainText('123')
    await button('Scan coverage').click()
    await page.getByLabel('16 Scenery').check()
    await button('Scan selected').click()
    await button('Cancel scan').click()
    await expect(grid).toContainText('Cancelled · partial results')
    await page.getByLabel('JS5 profile').selectOption('468')
    await expect(grid).not.toContainText('partial results')
    await expect(button('Scan selected')).toBeDisabled()
    expect(snapshot()).toEqual(original)
  } finally {
    await close()
  }
})
