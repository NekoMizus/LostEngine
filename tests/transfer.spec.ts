import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchStudio } from './desktop.ts'
import { readMap, remapSquare } from '../packages/formats/map.ts'
import { detect } from '../packages/revisions/detect.ts'

test('Transfer one square by symbol, resolve a missing floor, reject a stale review and reload the tree', async ({}, info) => {
  test.setTimeout(120000)
  const { app, root, map, before, close } = await launchStudio()
  try {
    const target = path.join(path.dirname(root), 'Destination')
    const input = process.env.LOSTENGINE_TEST_CONTENT_291
    fs.cpSync(input || root, target, { recursive: true, filter: (file) => !file.includes('/.git') })
    const dest = path.join(target, 'maps/m50_50.jm2')
    const original = fs.readFileSync(dest, 'utf8')
    const revision = detect(target)
    if (input) expect(revision).toBe(291)
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const file = async (name: string) => {
      await button('File').click()
      await button(name).click()
    }
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 20000 })
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async () => {
          const folder = paths.shift()
          return { filePaths: folder ? [folder] : [], canceled: !folder }
        }
      },
      [target, root, root],
    )
    await file('Open Content folder')
    await expect(page.locator('.top')).toContainText('Destination', { timeout: 20000 })
    await expect(page.locator('.busy')).toHaveCount(0)
    // Two otherwise equivalent Content projects use different numeric IDs.
    const loc = path.join(root, 'pack/loc.pack')
    const flo = path.join(root, 'pack/flo.pack')
    const names = fs
      .readFileSync(loc, 'utf8')
      .replace(/^0=mcannoncrate/m, '0=tree2')
      .replace(/^1278=tree2/m, '1278=mcannoncrate')
    const floors = fs.readFileSync(flo, 'utf8').replace('49=vmuddygrass', '49=foreign_grass')
    const text = remapSquare(readMap(before), (kind, id) =>
      kind !== 'loc' ? id : id === 1278 ? 0 : id === 0 ? 1278 : id,
    ).replace('0 25 32: 0 10 3', '0 25 32: 0 10 2')
    fs.writeFileSync(loc, names)
    fs.writeFileSync(flo, floors)
    fs.writeFileSync(map, text)
    const compare = async () => {
      await file('Transfer map square')
      await button('Choose source').click()
      await expect(dialog).toContainText('Read-only source · 289')
      await expect(dialog).toContainText('Destination · ' + revision)
      await expect(dialog.getByLabel('Source square')).toHaveValue('m50_50')
      await page.screenshot({ path: info.outputPath('transfer.png') })
      await button('Match symbols').click()
      await expect(dialog).toContainText('1 unresolved')
      await expect(button('Pack & review')).toBeDisabled()
      await expect(dialog).toContainText('foreign_grass')
      await dialog.getByLabel('Find replacement').fill('vmuddygrass')
      await dialog.getByRole('button', { name: /vmuddygrass/ }).click()
      await expect(dialog).toContainText('All resolved')
      await page.screenshot({ path: info.outputPath('symbols.png') })
      await button('Pack & review').click()
      await expect(dialog).toContainText('4 streams packed')
      await expect(dialog).toContainText('foreign_grass #49 → vmuddygrass #49')
      await expect(dialog).toContainText('+0 25 32: 1278 10 2')
      await page.screenshot({ path: info.outputPath('replacement.png') })
    }
    await compare()
    expect(fs.readFileSync(dest, 'utf8')).toBe(original)
    fs.appendFileSync(dest, '\n')
    await button('Replace m50_50').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    expect(fs.readFileSync(dest, 'utf8')).toBe(original + '\n')
    await button('Cancel').click()
    await compare()
    await button('Replace m50_50').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 20000 })
    await expect(page.locator('.toast.error')).toHaveCount(0)
    await expect(page.locator('.identity')).toContainText('1278')
    const square = await page.evaluate(async () => (await window.studio.region('m50_50')).m50_50)
    expect(square.locs.find((p) => p.x === 25 && p.z === 32 && p.id === 1278)).toMatchObject({
      shape: 10,
      angle: 2,
    })
    expect(fs.readFileSync(dest, 'utf8')).toBe(before.replace('0 25 32: 1278 10 3', '0 25 32: 1278 10 2'))
    expect(fs.readFileSync(map, 'utf8')).toBe(text)
    expect(fs.readFileSync(loc, 'utf8')).toBe(names)
    expect(fs.readFileSync(flo, 'utf8')).toBe(floors)
    expect((await page.evaluate(() => window.studio.saveHistory()))[0].paths).toEqual(['maps/m50_50.jm2'])
    await button('Pack map').click()
    await expect(dialog).toContainText('4 streams')
  } finally {
    await close()
  }
})
