import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { launchStudio } from './desktop.ts'
import { legacyFixture, cacheSnapshot } from './legacy-fixture.ts'
import { DiskCache } from '../packages/cache/disk.ts'

test('Review and verify an offline legacy copy, refuse overwrite and keep browsing read only', async ({}, info) => {
  const { app, root, close } = await launchStudio(undefined, 'welcome')
  try {
    const sample = legacyFixture(path.dirname(root))
    const before = cacheSnapshot(sample.root)
    await app.evaluate(
      ({ dialog }, { source, file, output }) => {
        const open = [source, file, file, output]
        const save = ['', source, output, output]
        dialog.showOpenDialog = async () => ({ filePaths: [open.shift()!], canceled: false })
        dialog.showSaveDialog = async () => {
          const filePath = save.shift()!
          return { canceled: !filePath, filePath }
        }
      },
      { source: sample.root, file: sample.file, output: sample.output },
    )
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const modal = page.getByRole('dialog')
    const save = button('Export to new folder')
    await button('File').click()
    await button('Export cache copy').click()
    await expect(modal).toContainText('Offline 289 export')
    await button('Choose original').click()
    await page.getByLabel('Group ID').fill('2')
    await modal.getByRole('button', { name: /Group 2/ }).click()
    await expect(save).toBeDisabled()
    await button('Choose payload').click()
    await expect(modal).toContainText('Version 4660 preserved')
    await expect(modal).toContainText('4 sector chains checked')
    await expect(modal).toContainText(crc32(sample.large).toString(16).padStart(8, '0'))
    await page.screenshot({ path: info.outputPath('cache-review.png') })
    await save.click()
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(fs.existsSync(sample.output)).toBe(false)
    await save.click()
    await expect(page.locator('.toast.error')).toContainText('outside the original')
    fs.writeFileSync(sample.file, 'changed')
    await save.click()
    await expect(page.locator('.toast.error')).toContainText('payload changed')
    expect(fs.existsSync(sample.output)).toBe(false)
    fs.writeFileSync(sample.file, sample.large)
    await button('Choose payload').click()
    await save.click()
    await expect(modal).toContainText('3 other groups unchanged')
    await page.screenshot({ path: info.outputPath('cache-saved.png') })
    expect(cacheSnapshot(sample.root)).toEqual(before)
    const raw = new DiskCache(sample.output).raw(1, 2)
    expect(raw.readUInt16BE(raw.length - 2)).toBe(4660)
    await button('Done').click()
    await button('File').click()
    await button('Browse cache').click()
    await button('Open cache').click()
    await expect(modal).toContainText('Read only')
    await button('1 Models').click()
    await page.locator('.cacheGrid > div:nth-child(2) button').first().click()
    await expect(page.locator('.cacheDetails')).toContainText('1920 bytes')
    await expect(save).toHaveCount(0)
  } finally {
    await close()
  }
})
