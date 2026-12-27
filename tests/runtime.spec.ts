import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchStudio, playMuted, login } from './desktop.ts'
import { capabilities } from '../packages/packer/runtime.ts'
import { detect } from '../packages/revisions/detect.ts'
import { verifyStore } from '../packages/packer/build.ts'

test('Runtime status reports 289 compile and Play independently, including standalone builds', async ({}, info) => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 20000 })
    const status = capabilities('dist', 289)
    await button('Build').click()
    await expect(button('Compile project · 289')).toBeEnabled({ enabled: status.canCompile })
    await button('Runtime status').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Compile · ' + (status.compileReason ?? 'Ready'))
    await expect(dialog).toContainText('Play · ' + (status.playReason ?? 'Ready'))
    if (process.env.LOSTENGINE_STANDALONE === '1') {
      await expect(dialog).toContainText('Standalone build')
      expect(status.canCompile || status.canPlay || fs.existsSync('dist/291/engine291.mjs')).toBe(false)
    }
    await page.screenshot({ path: info.outputPath('runtime.png') })
    await dialog.getByTitle('Close', { exact: true }).click()
    await expect(button('Play muted')).toBeEnabled({ enabled: status.canPlay })
    await button('Pack map').click()
    await expect(dialog).toContainText('4 streams')
    await dialog.locator('footer').getByRole('button', { name: 'Close' }).click()
    await page.getByLabel('Source revision').selectOption('245.2')
    await expect(page.locator('.status')).toContainText('Legacy 245.2', { timeout: 20000 })
    await expect(button('Play muted')).toBeDisabled()
    await button('Build').click()
    await expect(button('Compile project · 245.2')).toBeDisabled()
    await button('Runtime status').click()
    await expect(dialog).toContainText('Revision 245.2 supports map packing only.')
  } finally {
    await close()
  }
})

test('Switch 289 → 291 → 289, verify every stream, log in muted and inspect the live Cook', async ({}, info) => {
  test.setTimeout(240000)
  const input = process.env.LOSTENGINE_TEST_CONTENT_291
  test.skip(!input, 'Set LOSTENGINE_TEST_CONTENT_291 to a matching 542-square Content checkout')
  const { app, root, close } = await launchStudio()
  try {
    const other = path.join(path.dirname(root), 'Content291')
    fs.cpSync(input!, other, { recursive: true, filter: (file) => !file.includes('/.git') })
    expect(detect(other)).toBe(291)
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    async function open(folder: string, revision: number) {
      await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      }, folder)
      await button('File').click()
      await button('Open Content folder').click()
      await expect(page.locator('.status')).toContainText('Legacy ' + revision, { timeout: 30000 })
    }
    async function compile(revision: number, streams: number, source: string) {
      await button('Build').click()
      await button('Compile project · ' + revision).click()
      await expect(dialog).toContainText('Verified ' + streams + ' map streams', { timeout: 60000 })
      const stage = await dialog.locator('.filepath').innerText()
      expect(fs.readFileSync(path.join(stage, 'build.log'), 'utf8')).toMatch(/^Clean project build/)
      expect(verifyStore(source, path.join(stage, 'data/pack/server/maps'), revision).verified).toBe(streams)
      await dialog.locator('footer').getByRole('button', { name: 'Close' }).click()
      return stage
    }
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 20000 })
    const first = await compile(289, 2136, root)
    await open(other, 291)
    await compile(291, 2168, other)
    const client = await playMuted(app, page)
    try {
      await login(client, 'verify')
      await expect
        .poll(
          () =>
            page.evaluate(async () =>
              (await window.studio.playControl(1, { kind: 'players' })).entities?.map((p) => p.name),
            ),
          { timeout: 20000 },
        )
        .toContain('Verify')
      await expect(page.locator('.liveList')).toContainText('Cook', { timeout: 12000 })
      await page.getByLabel('Find player, NPC or index').fill('Cook')
      await page.locator('.liveList button').first().click()
      await expect(page.locator('.liveDetail')).toContainText('Spawn · 3209, 3215')
      await page.screenshot({ path: info.outputPath('runtime291.png') })
      await client.screenshot({ path: info.outputPath('client291.png') })
    } finally {
      await client.close()
    }
    await expect(page.locator('.playPanel')).toHaveCount(0)
    await open(root, 289)
    expect(await compile(289, 2136, root)).not.toBe(first)
  } finally {
    await close()
  }
})
