import { thresholds } from '../packages/formats/progression.ts'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { baseHeight } from '../packages/core/height.ts'
import { test, expect, type Page } from '@playwright/test'
import { diff, Jimp } from 'jimp'
import fs from 'node:fs'
import path from 'node:path'
import { launchStudio, playMuted, openMutedClient, isMuted } from './desktop.ts'
import { MapBuild } from '../packages/packer/build.ts'
import { readMap, origin, key, modify } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'
import { editableMesh } from '../packages/formats/mesh.ts'
import { readSet } from '../packages/formats/animation.ts'
import { pulse, pyramid, silentMidi } from './art-fixtures.ts'
import { DiskCache } from '../packages/cache/disk.ts'
import { jagFiles } from '../packages/cache/container.ts'
import { gunzipSync } from 'node:zlib'
test('Compass turns the viewport north from the starting perspective', async ({}, info) => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const needle = page.locator('.compass > div')
    await expect(needle).toHaveCSS('transform', /matrix\(0\./)
    await page.getByTitle('Face north').click()
    await expect(needle).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
    await page.screenshot({ path: info.outputPath('north.png') })
  } finally {
    await close()
  }
})

test('Graphics recovery redraws the world and previews without discarding an edit', async () => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const input = page.getByLabel('Area, square or X, Z')
    for (const [area, square] of [
      ['Wilderness', 'm49_58'],
      ['Lumbridge', 'm50_50'],
    ]) {
      await input.fill(area)
      await input.press('Enter')
      await expect(page.locator('.status')).toContainText(square)
    }
    await page.getByLabel('Block movement').click()
    await expect(page.locator('button.save')).toBeEnabled()
    const view = page.getByLabel('3D world')
    const snapshot = async () => Jimp.read(await view.screenshot())
    const before = await snapshot()
    const tree = page.getByTitle('tree2 • 1278').locator('canvas')

    // Exercise the browser's real WebGL recovery without restarting the GPU process.
    await view.evaluate(async (canvas: HTMLCanvasElement) => {
      const loss = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
      await new Promise<void>((resolve) => {
        canvas.addEventListener('webglcontextlost', () => setTimeout(() => loss.restoreContext(), 0), {
          once: true,
        })
        canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true })
        loss.loseContext()
      })
    })
    await expect.poll(async () => diff(before, await snapshot()).percent).toBeLessThan(0.01)
    const restored = await tree.evaluate((c: HTMLCanvasElement) => {
      c.getContext('2d')!.reset()
      c.dispatchEvent(new Event('contextrestored'))
      const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      return pixels.filter((v, i) => i % 4 === 3 && v > 127).length
    })
    // A tree without its textured canopy has only a thin trunk.
    expect(restored).toBeGreaterThan(1500)
    await expect(page.locator('button.save')).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Lumbridge → rotate → undo/redo → save → pack', async ({}, info) => {
  const { app, close, map, root, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => {
      console.log(e)
      errors.push(e.message)
    })
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') console.log(m.text().slice(0, 220))
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    if (!fs.existsSync('dist/engine289.mjs')) {
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Play muted' })).toBeDisabled()
      await page.getByText('Build', { exact: true }).click()
      await expect(page.getByText('Compile project · 289')).toBeDisabled()
      await page.getByText('Build', { exact: true }).click()
    }
    await page.waitForTimeout(1000)
    await page.screenshot({ path: info.outputPath('world.png') })
    const view = page.getByLabel('3D world')
    const options = page.locator('.toolOptions')
    const tree = { x: 492, y: 250 }
    await page
      .locator('.inspector .listRow')
      .filter({ hasText: '1257' })
      .click({ modifiers: ['Shift'] })
    await expect(options).toContainText('2 selected')
    await page.keyboard.press('Control+c')
    await page.keyboard.press('Control+v')
    await page.keyboard.press('r')
    await expect(options).toContainText('Paste 2')
    await view.click({ position: { x: 410, y: 250 } })
    await page.keyboard.press('Escape')
    await expect(options).toContainText('2 selected')
    await page.keyboard.press('Control+z')
    await page.locator('.inspector .listRow').filter({ hasText: '1278' }).click()
    await page.keyboard.press('i')
    await view.click({ position: tree })
    await expect(options).toContainText('270°')
    await page.keyboard.press('r')
    await expect(options).toContainText('0°')
    await options.getByText('3×3').click()
    await view.hover({ position: { x: 380, y: 265 } })
    await page.screenshot({ path: info.outputPath('brush.png') })
    const rect = (await view.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(rect.x + 485, rect.y + 265, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.press('Control+s')
    expect(await page.locator('.add').count()).toBeGreaterThan(9)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('i')
    await view.click({ position: tree, modifiers: ['Alt'] })
    await expect(view).toHaveClass('Paint')
    await options.getByText('5×5').click()
    await view.click({ position: { x: 520, y: 165 } })
    await expect(page.locator('button.save')).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.getByLabel('Asset category').selectOption('loc')
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.getByText('Move', { exact: true }).click()
    await view.click({ position: { x: 400, y: 280 } })
    await expect(page.getByLabel('X', { exact: true })).not.toHaveValue('3225')
    await page.keyboard.press('Control+z')
    await page.locator('.asset').filter({ hasText: 'Barrel' }).click()
    await view.click({ position: { x: 420, y: 220 } })
    await expect(page.locator('.identity')).toContainText('362')
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Escape')
    await page.getByTitle('Rotate right').click()
    await expect(page.locator('.stepper')).toContainText('0°')
    await page.keyboard.press('Control+z')
    await expect(page.locator('.stepper')).toContainText('270°')
    await page.keyboard.press('Control+Shift+z')
    await page.getByText('Review & save', { exact: true }).click()
    await expect(page.locator('.add')).toContainText('0 25 32: 1278')
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    expect(fs.readFileSync(map, 'utf8')).toBe(before.replace('0 25 32: 1278 10 3', '0 25 32: 1278'))
    await page.getByText('Pack map', { exact: true }).click()
    await expect(page.locator('.modal')).toContainText('4 streams')
    const output = await page.locator('.modal .filepath').innerText()
    expect(fs.existsSync(path.join(output, 'l50_50'))).toBe(true)
    await page.keyboard.press('Escape')
    const category = page.getByLabel('Asset category')
    await category.selectOption('npc')
    await page.getByPlaceholder('Search npcs').fill('hans')
    await page.locator('.asset').first().click()
    await page.getByLabel('Animation sequence').selectOption('human_walk_f')
    await page.getByTitle('Play animation').click()
    await expect(page.locator('.animation small')).not.toHaveText('1/8')
    await page.getByTitle('Pause animation').click()
    await category.selectOption('spell')
    await page.getByPlaceholder('Search spells').fill('wind_strike')
    await page.locator('.asset').first().click()
    await page.getByText('Edit definition').click()
    const damage = page.getByLabel('maxhit', { exact: true })
    await damage.fill('3')
    await page.getByText('Review changes').click()
    await expect(page.locator('.add')).toContainText('data=maxhit,3')
    await page.getByText('Cancel', { exact: true }).click()
    await expect(damage).toHaveValue('3')
    await page.getByText('Review changes').click()
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(
      fs.readFileSync(
        path.join(root, 'scripts/skill_combat/configs/magic/magic_combat_spells.dbrow'),
        'utf8',
      ),
    ).toContain('data=maxhit,3\n')
    await category.selectOption('loc')
    await page.locator('.asset').first().click()
    await page.getByText('Edit definition').click()
    await page.getByText('Duplicate', { exact: true }).click()
    await page.getByLabel('New symbol').fill('lostengine_tree')
    await page.getByText('Review changes').click()
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(fs.readFileSync(path.join(root, 'pack/loc.pack'), 'utf8')).toContain('5116=lostengine_tree')
    if (fs.existsSync('dist/engine289.mjs')) {
      await page.getByText('Build', { exact: true }).click()
      await page.getByText('Compile project · 289').click()
      await expect(page.locator('.modal')).toContainText('Verified 2136', { timeout: 30000 })
      await page.keyboard.press('Escape')
    }
    await page.getByPlaceholder('Area, square or X, Z').fill('3200, 3208')
    await page.keyboard.press('Enter')
    await expect(page.locator('.inspector')).toContainText('1938')
    await page.locator('.inspector .listRow').filter({ hasText: '1911' }).click()
    await expect(page.locator('.identity')).toContainText('1911')
    await page.getByTitle('Rotate left').click()
    await page.getByText('Review & save', { exact: true }).click()
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    expect(fs.readFileSync(map, 'utf8')).toContain('0 0 8: 1257 22 2\n0 0 8: 1911 3\n0 0 8: 1938 4 2')
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: info.outputPath('compact.png') })
    if (fs.existsSync('dist/engine289.mjs')) {
      const client = await playMuted(app, page)
      await client.waitForTimeout(4000)
      await client.screenshot({ path: info.outputPath('play.png') })
      const canvas = client.locator('canvas#canvas')
      await canvas.click({ position: { x: 462, y: 291 } })
      await client.waitForTimeout(250)
      await client.keyboard.type('preview', { delay: 30 })
      await client.keyboard.press('Tab')
      await client.keyboard.type('local', { delay: 30 })
      await canvas.click({ position: { x: 302, y: 321 } })
      await client.waitForTimeout(5000)
      // The minimap (upper right corner) becomes visible after local login.
      await expect
        .poll(() =>
          canvas.evaluate((el: HTMLCanvasElement) => {
            const rgba = el.getContext('2d')!.getImageData(575, 60, 100, 60).data
            let opaque = 0
            for (let i = 0; i < rgba.length; i += 4) if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 50) opaque++
            return opaque
          }),
        )
        .toBeGreaterThan(3000)
      await client.screenshot({ path: info.outputPath('ingame.png') })
      await client.close()
      await page.getByText('File', { exact: true }).click()
      await page.getByText('Browse cache', { exact: true }).click()
      await page.getByText('Latest build').click()
      await page.getByText('0 JAG').click()
      await page.locator('.cacheGrid > div:nth-child(2) button').nth(1).click()
      await expect(page.locator('.cacheGrid')).toContainText('Files · 18')
    }
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Layer tools, right-click actions and saved terrain collision', async ({}, info) => {
  const { app, close, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    const view = page.getByLabel('3D world')
    const layers = page.locator('.layerList')
    const button = (name: string) => layers.getByRole('button', { name, exact: true })
    const menu = page.getByRole('menu', { name: 'Map actions' })
    const item = (name: string) => menu.getByRole('menuitem', { name, exact: true })
    const rightClick = () => view.click({ button: 'right' })
    const escape = () => page.keyboard.press('Escape')
    const undo = () => page.keyboard.press('Control+z')
    const save = page.locator('button.save')
    const options = page.locator('.toolOptions')
    const plane = page.getByLabel('Active plane')
    await page.getByTitle('Overhead view').click()
    await page
      .locator('.inspector .listRow')
      .filter({ hasText: '1257' })
      .click({ modifiers: ['Shift'] })
    await rightClick()
    await expect(menu).toContainText('3225, 3232')
    await expect(menu).toContainText('1257')
    await expect(menu).toContainText('1278')
    await page.screenshot({ path: info.outputPath('context.png') })
    await page.keyboard.press('Delete')
    await escape()
    await expect(save).toBeDisabled()
    await expect(options).toContainText('2 selected')
    await rightClick()
    await menu.getByText(/ID 1278/).click()
    await item('Rotate right').click()
    await save.click()
    await expect(page.locator('.add')).toHaveCount(1)
    await expect(page.locator('.add')).toContainText('0 25 32: 1278')
    await escape()
    await undo()
    await button('Scenery visibility').click()
    await rightClick()
    await expect(menu).toBeVisible()
    await expect(menu).not.toContainText('1278')
    await escape()
    for (const [layer, kind] of [
      ['Scenery', 'loc'],
      ['Terrain', 'flo'],
      ['Ground items', 'obj'],
      ['NPC spawns', 'npc'],
    ]) {
      await button(layer).click()
      await expect(button(layer)).toHaveAttribute('aria-pressed', 'true')
      await expect(button(layer + ' visibility')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByLabel('Asset category')).toHaveValue(kind)
    }
    await page.getByPlaceholder('Search npcs').fill('hans')
    await page.locator('.asset').first().click()
    await view.click()
    await rightClick()
    await expect(menu.getByRole('menuitem').first()).toContainText('Hans')
    await page.keyboard.press('ArrowRight')
    await item('Remove spawn').click()
    await expect(save).toBeDisabled()
    // Stack an upper-plane barrel above the tree and leave both levels visible.
    await plane.selectOption('1')
    await button('Scenery').click()
    await page.locator('.asset').filter({ hasText: 'Barrel' }).click()
    await view.click()
    await rightClick()
    await expect(menu).toContainText('Barrel')
    await escape()
    await plane.selectOption('0')
    await button('Upper levels visibility').click()
    await rightClick()
    await expect(menu).toContainText('1278')
    await expect(menu).not.toContainText('Barrel')
    await escape()
    await undo()
    await expect(save).toBeDisabled()
    await plane.selectOption('1')
    await button('Collision').click()
    await view.click()
    await rightClick()
    await expect(menu).toContainText('Plane 1')
    await expect(menu).not.toContainText('1278')
    await expect(menu.getByRole('menuitem').first()).toContainText('Terrain blocked')
    await escape()
    await expect(view).toHaveClass('Collision')
    await save.click()
    await expect(page.locator('.add')).toContainText('1 25 32: f1')
    await escape()
    await undo()
    await plane.selectOption('0')
    await options.getByText('3×3').click()
    const box = (await view.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 95, y, { steps: 5 })
    await page.mouse.up()
    await page.screenshot({ path: info.outputPath('collision.png') })
    await save.click()
    expect(await page.locator('.add').count()).toBeGreaterThan(9)
    await escape()
    await undo()
    await expect(save).toBeDisabled()
    await options.getByText('1×1').click()
    await view.click()
    await expect(page.getByLabel('Block movement')).toBeChecked()
    await options.getByText('Clear').click()
    await view.click()
    await expect(save).toBeDisabled()
    await rightClick()
    await menu.getByRole('menuitem', { name: /Collision/ }).click()
    await item('Block movement').click()
    await save.click()
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const changed = fs.readFileSync(map, 'utf8')
    expect(changed).toBe(before.replace('0 25 32: h30 u50', '0 25 32: h30 f1 u50'))
    await page.getByText('File', { exact: true }).click()
    await page.getByText('Reload project').click()
    await expect(page.locator('.busy')).toHaveCount(0)
    await expect(page.getByLabel('Block movement')).toBeChecked()
    await page.getByLabel('Block movement').uncheck()
    await expect(save).toBeEnabled()
    await undo()
    await expect(save).toBeDisabled()
    await page.getByText('Pack map', { exact: true }).click()
    const output = await page.locator('.modal .filepath').innerText()
    expect(fs.readFileSync(path.join(output, 'm50_50')).equals(packMap(readMap(changed)).m)).toBe(true)
    await escape()
    await button('Collision').click()
    await page.setViewportSize({ width: 1000, height: 680 })
    await view.click({ position: { x: 395, y: 285 }, button: 'right' })
    await expect(menu).toBeVisible()
    const bounds = (await view.boundingBox())!,
      popup = (await menu.boundingBox())!
    expect(popup.x + popup.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    expect(popup.y + popup.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    await page.screenshot({ path: info.outputPath('layers-compact.png') })
    await page.mouse.click(bounds.x + 50, bounds.y + 150)
    await expect(menu).toHaveCount(0)
    await button('Collision visibility').click()
    await expect(view).toHaveClass('Select')
    await page.mouse.move(bounds.x + 200, bounds.y + 165)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(bounds.x + 280, bounds.y + 165, { steps: 4 })
    await page.mouse.move(bounds.x + 200, bounds.y + 165)
    await page.mouse.up({ button: 'right' })
    await expect(menu).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Codexia preview, ferry and fishing setup, sculpting and linked save', async ({}, info) => {
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    const file = 'maps/m48_46.jm2'
    const original = read(file)
    const port = read('maps/m47_50.jm2')
    const edit = async (action: string) => {
      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      await page.getByRole('button', { name: action, exact: true }).click()
    }
    const go = async (query: string) => {
      const input = page.getByLabel('Area, square or X, Z')
      await input.fill(query)
      await input.press('Enter')
    }
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    await edit('Generate Island')
    await expect(page.locator('.island button.primary')).toBeDisabled()
    await page.keyboard.press('Escape')
    await go('m47_50')
    await expect(page.locator('.status')).toContainText('m47_50')
    await page.getByLabel('Block movement').click()
    await go('m48_46')
    await expect(page.locator('.status')).toContainText('m48_46')
    await edit('Generate Island')
    await expect(page.locator('.islandWarning')).toContainText('Port Sarim')
    await expect(page.locator('.island button.primary')).toBeDisabled()
    await page.getByLabel('Port Sarim ferry').uncheck()
    await expect(page.locator('.island button.primary')).toBeEnabled()
    await page.keyboard.press('Escape')
    await page.locator('button.save').click()
    await page.getByText('Discard changes').click()
    await page.setViewportSize({ width: 1000, height: 680 })
    await edit('Generate Island')
    const modal = page.getByRole('dialog')
    await modal.getByLabel('Shape').selectOption('Organic')
    await expect(modal.getByLabel('Six fishing spots')).toBeDisabled()
    await modal.getByText('Randomize').click()
    await modal.getByText('Reset').click()
    await page.screenshot({ path: info.outputPath('codexia-generator.png') })
    await modal.getByText('Cancel').click()
    const save = page.locator('button.save')
    await expect(save).toBeDisabled()
    await page.setViewportSize({ width: 1440, height: 900 })
    await edit('Generate Island')
    await modal.getByText('Apply', { exact: true }).click()
    await expect(save).toBeEnabled()
    await page.waitForTimeout(450)
    await page.screenshot({ path: info.outputPath('codexia.png') })
    await page.getByLabel('Jump to m47_50').click()
    await expect(page.locator('.mapName')).not.toContainText('Codexia')
    await page.keyboard.press('Control+z')
    await expect(save).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(save).toBeEnabled()
    await save.click()
    await expect(modal.locator('.diff > div > code').filter({ hasText: 'fishing.npc' })).toHaveCount(1)
    await expect(modal.locator('.diff > div > code').filter({ hasText: 'm47_50.jm2' })).toHaveCount(1)
    await expect(modal).toContainText('island_saltfish')
    await expect(modal).toContainText('island_freshfish')
    await expect(modal).toContainText('island_ferryman')
    await expect(modal).toContainText('=Codexia,3104,2976,1')
    if (await page.locator('button.play').isEnabled()) {
      const ids = read('pack/npc.pack')
      const tmp = await app.evaluate(({ app }) => app.getPath('temp'))
      const folder = path.join(
        tmp,
        fs.readdirSync(tmp).find((n) => n.startsWith('lostengine-play-'))!,
      )
      const popup = app.waitForEvent('window', { timeout: 55000 }).catch(() => undefined)
      await modal.getByText('Play draft').click()
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 55000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
      const win = (await popup)!
      expect(await isMuted(app, win)).toBe(true)
      const copy = path.join(folder, fs.readdirSync(folder)[0], 'content')
      const staged = (file: string) => fs.readFileSync(path.join(copy, file), 'utf8')
      expect(staged('pack/npc.pack')).toContain('=island_ferryman')
      expect(staged('maps/labels.txt')).toContain('=Codexia,3104,2976,1')
      const island = readMap(staged(file))
      expect(island.npcs.size).toBe(7)
      expect(readMap(staged('maps/m47_50.jm2')).npcs.get(19 * 64 + 10)).toEqual(island.npcs.get(32 * 64 + 6))
      await win.close()
      await expect.poll(() => fs.readdirSync(folder)).toHaveLength(0)
      expect(read('pack/npc.pack')).toBe(ids)
    }
    expect(read(file)).toBe(original)
    expect(read('maps/m47_50.jm2')).toBe(port)
    await modal.getByRole('button', { name: 'Save all changes' }).click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 15000 })
    await expect(page.locator('.mapName')).toContainText('Codexia')
    const saved = readMap(read(file))
    expect(saved.npcs.size).toBe(7)
    expect(saved.locs).toContainEqual(expect.objectContaining({ x: 34, z: 5, id: 2515 }))
    expect(readMap(read('maps/m47_50.jm2')).npcs.get(19 * 64 + 10)).toEqual(saved.npcs.get(32 * 64 + 6))
    await go('Codexia')
    await edit('Sculpt terrain')
    await page.getByLabel('Sculpt mode').selectOption('Raise')
    await page.getByRole('button', { name: '9×9' }).click()
    await page.getByLabel('3D world').click()
    await expect(save).toBeEnabled()
    await page.screenshot({ path: info.outputPath('sculpt.png') })
    await page.keyboard.press('Control+z')
    await expect(save).toBeDisabled()
    await page.getByText('Pack map', { exact: true }).click()
    await expect(modal).toContainText('4 streams')
    await page.keyboard.press('Escape')
    if (fs.existsSync('dist/engine289.mjs')) {
      await page.getByText('Build', { exact: true }).click()
      await page.getByText('Compile project · 289').click()
      await expect(modal.or(page.locator('.toast.error'))).toBeVisible({ timeout: 40000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
      await expect(modal).toContainText('Verified 2136')
    }
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Zoom and travel across map boundaries preserve a draft and cover the viewport', async ({}, info) => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const view = page.getByLabel('3D world')
    await page.getByTitle('Rotate right').click()
    await expect(page.locator('button.save')).toBeEnabled()
    for (let i = 0; i < 6; i++) await page.getByTitle('Zoom out').click()
    async function covered() {
      const img = await Jimp.read(await view.screenshot())
      const { width, height } = img.bitmap
      let empty = 0
      for (let x = 10; x < width - 10; x += 6)
        for (let y = 10; y < height - 10; y += 6) if (img.getPixelColor(x, y) === 0x202932ff) empty++
      return empty / ((width * height) / 36)
    }
    await expect.poll(covered, { timeout: 20000 }).toBeLessThan(0.015)
    await view.screenshot({ path: info.outputPath('perspective.png') })
    await page.getByTitle('Face north').click()
    await page.getByTitle('Overhead view').click()
    await expect.poll(covered, { timeout: 20000 }).toBeLessThan(0.015)
    const start = await Jimp.read(await view.screenshot({ path: info.outputPath('zoom.png') }))
    await page.keyboard.down('Shift')
    for (let i = 0; i < 32; i++) await page.keyboard.press('d')
    await page.keyboard.up('Shift')
    await expect.poll(covered, { timeout: 20000 }).toBeLessThan(0.015)
    const end = await Jimp.read(await view.screenshot({ path: info.outputPath('travel.png') }))
    expect(diff(start, end).percent).toBeGreaterThan(0.1)
    await expect(page.locator('.status')).toContainText('m50_50')
    await expect(page.locator('.review')).toHaveCount(0)
    await expect(page.locator('button.save')).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
  } finally {
    await close()
  }
})

test('Review two squares together, recover from a stale file and reload both edits', async ({}, info) => {
  const { app, close, root, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    const input = page.getByLabel('Area, square or X, Z')
    const status = page.locator('.status')
    const block = page.getByLabel('Block movement')
    const drafts = page.getByRole('group', { name: 'Unsaved squares' })
    const jump = (name: string) => drafts.getByRole('button', { name: 'Jump to ' + name })
    const go = async (name: string) => {
      await input.fill(name)
      await input.press('Enter')
      await expect(status).toContainText(name)
    }
    const other = path.join(root, 'maps/m51_50.jm2')
    const original = fs.readFileSync(other, 'utf8')
    await expect(status).toContainText('m50_50', { timeout: 15000 })
    await input.fill('3225, 3232')
    await input.press('Enter')
    await block.check()
    await go('m51_50')
    await block.check()
    await go('m49_58')
    await expect(drafts.getByRole('button')).toHaveCount(2)
    await jump('m50_50').click()
    await expect(block).toBeChecked()
    await page.keyboard.press('Control+z')
    await expect(status).toContainText('m51_50')
    await expect(block).not.toBeChecked()
    await expect(jump('m51_50')).toHaveCount(0)
    await jump('m50_50').click()
    await page.keyboard.press('Control+Shift+z')
    await expect(status).toContainText('m51_50')
    await expect(block).toBeChecked()
    await page.screenshot({ path: info.outputPath('drafts.png') })
    await page.locator('button.save').click()
    await expect(page.locator('.diff > div > code')).toHaveText(['maps/m50_50.jm2', 'maps/m51_50.jm2'])
    await page.screenshot({ path: info.outputPath('batch.png') })
    fs.writeFileSync(other, original + '\n')
    const save = page.getByRole('button', { name: 'Save all changes' })
    await save.click()
    await expect(page.locator('.toast.error')).toContainText('m51_50.jm2 changed outside')
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    expect(fs.readFileSync(other, 'utf8')).toBe(original + '\n')
    await expect(drafts.getByRole('button')).toHaveCount(2)
    fs.writeFileSync(other, original)
    await save.click()
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+z')
    await expect(jump('m51_50')).toBeVisible()
    await page.locator('button.save').click()
    await page.getByText('Discard changes').click()
    await expect(block).toBeChecked()
    await page.getByText('File', { exact: true }).click()
    await page.getByText('Reload project').click()
    await expect(page.locator('.busy')).toHaveCount(0)
    await expect(block).toBeChecked()
    await input.fill('3225, 3232')
    await input.press('Enter')
    await expect(status).toContainText('m50_50')
    await expect(block).toBeChecked()
  } finally {
    await close()
  }
})

test('One 3×3 stroke across four squares saves and packs exactly fourteen tiles', async ({}, info) => {
  const { app, close, root } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    const input = page.getByLabel('Area, square or X, Z')
    await input.fill('3263, 3263')
    await input.press('Enter')
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('3263')
    await page.getByTitle('Overhead view').click()
    await page.getByTitle('Edit Collision').click()
    await page.getByText('3×3', { exact: true }).click()
    const view = page.getByLabel('3D world')
    const box = (await view.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const step = Math.min(box.width / 26, box.height / 20)
    await page.mouse.move(x, y)
    await expect(page.locator('.cursor')).toHaveText('3263, 3263')
    await page.mouse.down()
    await page.mouse.move(x + step, y - step)
    await page.screenshot({ path: info.outputPath('junction.png') })
    await page.mouse.up()
    const names = ['m50_50', 'm50_51', 'm51_50', 'm51_51']
    const jumps = page.getByRole('group', { name: 'Unsaved squares' }).getByRole('button')
    await expect(jumps).toHaveCount(4)
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(jumps).toHaveCount(4)
    const read = (name: string) => readMap(fs.readFileSync(path.join(root, 'maps', name + '.jm2'), 'utf8'))
    const expected = names.map(read)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.add')).toHaveCount(14)
    await page.getByText('Save all changes', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const result = new MapBuild(root).run(names, info.outputDir)
    for (const [i, name] of names.entries()) {
      const square = expected[i],
        o = origin(name)
      for (let x = 3262; x <= 3265; x++)
        for (let z = 3262; z <= 3265; z++) {
          if (Math.abs(x - z) > 2 || x < o.x || x >= o.x + 64 || z < o.z || z >= o.z + 64) continue
          const t = square.land.get(key({ x: x - o.x, z: z - o.z, level: 0 }))!
          t.flags |= 1
        }
      expect(read(name).land).toEqual(square.land)
      expect(fs.readFileSync(path.join(result.output!, name)).equals(packMap(square).m)).toBe(true)
    }
  } finally {
    await close()
  }
})

test('A scenery group crosses the junction and a missing neighbor rejects the entire brush', async ({}, info) => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    const input = page.getByLabel('Area, square or X, Z')
    const go = async (x: number, z: number) => {
      await input.fill(x + ', ' + z)
      await input.press('Enter')
      await expect(page.getByLabel('X', { exact: true })).toHaveValue(String(x))
      await page.getByTitle('Overhead view').click()
      await page.locator('.asset').filter({ hasText: 'Barrel' }).click()
      await page.getByText('3×3', { exact: true }).click()
    }
    const view = page.getByLabel('3D world')
    await go(3519, 3232)
    await view.hover()
    await expect(page.locator('.cursor')).toHaveText('3519, 3232')
    await page.screenshot({ path: info.outputPath('missing.png') })
    await view.click()
    await expect(page.getByRole('status')).toContainText('m55_50')
    await expect(page.locator('button.save')).toBeDisabled()
    await go(3263, 3263)
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const x = box.x + box.width / 2 + step,
      y = box.y + box.height / 2
    await page.mouse.click(x, y)
    await page.keyboard.press('Escape')
    const options = page.locator('.toolOptions')
    await expect(options).toContainText('9 selected')
    const jumps = page.getByRole('group', { name: 'Unsaved squares' }).getByRole('button')
    await expect(jumps).toHaveCount(4)
    await page.keyboard.press('m')
    await page.keyboard.press('r')
    await page.mouse.move(x, y - step)
    await expect(page.locator('.cursor')).toHaveText('3264, 3264')
    await page.screenshot({ path: info.outputPath('move.png') })
    await page.mouse.click(x, y - step)
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('3264')
    await expect(options).toContainText('9 selected')
    await expect(jumps).toHaveCount(2)
    await page.keyboard.press('Control+z')
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('3263')
    await expect(jumps).toHaveCount(4)
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
  } finally {
    await close()
  }
})

test('Create square previews borders, cancels cleanly and focuses a packable ocean', async ({}, info) => {
  const { app, close, root } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1000, height: 680 })
    const status = page.locator('.status')
    await expect(status).toContainText('m50_50', { timeout: 15000 })
    const target = path.join(root, 'maps/m36_47.jm2')
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    const pack = read('pack/map.pack'),
      labels = read('maps/labels.txt')
    const start = page.getByRole('button', { name: 'Create square', exact: true }).first()
    const dialog = page.getByRole('dialog')
    const review = dialog.getByRole('button', { name: 'Review changes' })
    const open = async () => {
      await start.click()
      await dialog.getByLabel('Square X').fill('36')
      await dialog.getByLabel('Square Z').fill('48')
      await expect(review).toBeDisabled()
      await dialog.getByLabel('Square Z').fill('47')
      await expect(dialog).toContainText('World X 2304–2367')
      await expect(dialog.getByRole('table')).toContainText('m37_47')
      await dialog.getByLabel('Blocked ocean').check()
      await dialog.getByLabel('Label (optional)').fill('West Bay')
      await review.click()
      await expect(dialog.locator('.diff > div > code')).toHaveText([
        'maps/m36_47.jm2',
        'pack/map.pack',
        'maps/labels.txt',
      ])
      await expect(dialog).toContainText('=West Bay,2336,3040,1')
    }
    await page.keyboard.press('r')
    await start.click()
    await expect(dialog).toHaveAccessibleName('Review changes')
    await dialog.getByText('Discard changes').click()
    await open()
    await dialog.getByText('Back').click()
    await expect(dialog.getByLabel('Blocked ocean')).toBeChecked()
    await page.screenshot({ path: info.outputPath('square.png') })
    await review.click()
    await expect(dialog.locator('details')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(fs.existsSync(target)).toBe(false)
    expect(read('pack/map.pack')).toBe(pack)
    expect(read('maps/labels.txt')).toBe(labels)
    await open()
    await page.screenshot({ path: info.outputPath('create-review.png') })
    await dialog.getByRole('button', { name: 'Create square' }).click()
    await expect(status).toContainText('m36_47', { timeout: 15000 })
    await expect(status).toContainText('X 2336 Z 3040 Plane 0')
    await expect(page.getByLabel('Block movement')).toBeChecked()
    await page.getByLabel('Area, square or X, Z').fill('West Bay')
    await expect(page.locator('.places')).toContainText('West Bay')
    await page.screenshot({ path: info.outputPath('created.png') })
    expect(new MapBuild(root).run(['m36_47']).streams).toBe(4)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Generate Island', exact: true }).click()
    await expect(dialog.getByText('Apply', { exact: true })).toBeEnabled()
    await page.keyboard.press('Escape')

    await start.click()
    await dialog.getByLabel('Square X').fill('32')
    await dialog.getByLabel('Square Z').fill('48')
    await expect(dialog.getByLabel('Flat grass')).toBeChecked()
    await review.click()
    const create = dialog.getByRole('button', { name: 'Create square' })
    await expect(create).toBeVisible()
    const latest = read('pack/map.pack') + '\n'
    fs.writeFileSync(path.join(root, 'pack/map.pack'), latest)
    await create.click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    expect(fs.existsSync(path.join(root, 'maps/m32_48.jm2'))).toBe(false)
    expect(read('pack/map.pack')).toBe(latest)
    await review.click()
    await create.click()
    await expect(status).toContainText('m32_48', { timeout: 15000 })
    await expect(page.getByLabel('Block movement')).not.toBeChecked()
    expect(new MapBuild(root).run(['m32_48', 'm36_47']).streams).toBe(8)
  } finally {
    await close()
  }
})

test('Area selects a room, rotates copies, moves and rejects a crossing', async ({}, info) => {
  const { app, close, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => {
      console.log(e)
      errors.push(e.message)
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.identity')).toContainText('1278')
    await page.getByTitle('Overhead view').click()
    const area = page.getByRole('button', { name: 'Area', exact: true })
    await area.click()
    const options = page.getByRole('group', { name: 'Area options' })
    await expect(options.getByLabel('Floors')).toBeChecked()
    await expect(options.getByLabel('Scenery')).toBeChecked()
    await expect(options.getByLabel('Terrain blocking')).not.toBeChecked()
    const view = page.getByLabel('3D world')
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await expect
      .poll(async () => {
        await page.mouse.move(x + step, y)
        return page.locator('.cursor').textContent()
      })
      .toBe('3226, 3232')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 2 * step, y - 4 * step, { steps: 5 })
    await page.mouse.up()
    await expect(options).toContainText('3×5 · 15 tiles · 4 scenery')
    await page.screenshot({ path: info.outputPath('area.png') })
    await page.keyboard.press('Control+c')
    await page.keyboard.press('Control+v')
    await page.keyboard.press(']')
    await expect(options).toContainText('5×3')
    await page.mouse.move(x + 4 * step, y)
    await expect(options).toContainText('Placements will stack')
    await page.screenshot({ path: info.outputPath('paste.png') })
    await page.mouse.click(x + 4 * step, y)
    await page.mouse.click(x + 4 * step, y)
    await page.keyboard.press('Escape')
    await expect(view).toHaveClass('Select')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await page.keyboard.press('Control+s')
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs).toHaveLength(readMap(before).locs.length + 4)
    expect(saved.locs.at(-2)).toMatchObject({ id: 1247, x: 30, z: 31, angle: 3 })
    expect(saved.land.get(key({ level: 0, x: 30, z: 31 }))).toMatchObject({
      o: 10,
      shape: 2,
      rotation: 2,
      u: 48,
    })
    const input = page.getByLabel('Area, square or X, Z')
    await input.fill('3263, 3232')
    await input.press('Enter')
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('3263')
    await page.getByTitle('Overhead view').click()
    await area.click()
    await options.getByLabel('Terrain blocking').check()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 2 * step, y)
    await page.mouse.up()
    await page.keyboard.press('m')
    await page.mouse.move(x + step, y)
    await expect(options).toContainText('outside')
    await page.screenshot({ path: info.outputPath('boundary.png') })
    await page.mouse.click(x + step, y)
    await expect(page.getByRole('status')).toContainText('outside')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.mouse.click(x - step, y)
    await expect(page.locator('button.save')).toBeEnabled()
    await expect(options.getByText('Copy', { exact: true })).toBeDisabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('narrow.png') })
    expect(await page.locator('.toolbar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Prefabs survive restart and stamp independent, rotated rooms', async ({}, info) => {
  const { app, restart, close, map, root, before } = await launchStudio()
  try {
    let page = await app.firstWindow()
    async function overhead() {
      await page.setViewportSize({ width: 1440, height: 900 })
      await expect(page.locator('.identity')).toContainText('1278')
      await page.getByTitle('Overhead view').click()
      const box = (await page.getByLabel('3D world').boundingBox())!
      const step = Math.min(box.width / 26, box.height / 20)
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2
      await expect
        .poll(async () => {
          await page.mouse.move(x + step, y)
          return page.locator('.cursor').textContent()
        })
        .toBe('3226, 3232')
      return { x, y, step }
    }
    const start = await overhead()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const cottage = () => page.getByRole('article', { name: 'Cottage', exact: true })
    await button('Area').click()
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 2 * start.step, start.y - 4 * start.step, { steps: 5 })
    await page.mouse.up()
    await button('Save prefab').click()
    await page.getByLabel('Prefab name').fill('Cottage')
    await button('Save').click()
    await expect(cottage()).toContainText('3×5 · Floors · Scenery')
    await expect(page.locator('button.save')).toBeDisabled()
    await button('Duplicate prefab').click()
    await expect(page.getByLabel('Prefab name')).toHaveValue('Cottage copy')
    await page.getByLabel('Prefab name').fill(' cottage ')
    await button('Duplicate').click()
    await expect(page.getByRole('alert')).toContainText('already exists')
    await page.getByLabel('Prefab name').fill('Annex')
    await button('Duplicate').click()
    await page.getByRole('article', { name: 'Annex' }).getByTitle('Rename prefab').click()
    await page.getByLabel('Prefab name').fill('Lodge')
    await button('Rename').click()
    await expect(page.getByRole('article', { name: 'Lodge' })).toBeVisible()
    await page.getByLabel('Search prefabs').fill('COTT')
    await expect(page.getByRole('article')).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('library.png') })
    expect(fs.readFileSync(map, 'utf8')).toBe(before)

    page = await restart()
    const { x, y, step } = await overhead()
    await button('Prefabs').click()
    await cottage().getByText('Place').click()
    await page.keyboard.press(']')
    await page.mouse.move(x + 4 * step, y)
    await expect(page.getByRole('group', { name: 'Area options' })).toContainText('5×3')
    await page.screenshot({ path: info.outputPath('stamp.png') })
    await page.mouse.click(x + 4 * step, y)
    await page.keyboard.press('[')
    await page.keyboard.press('[')
    await page.mouse.click(x - 4 * step, y + 3 * step)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await page.keyboard.press('Control+Shift+z')
    await cottage().getByTitle('Delete prefab').click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await cottage().getByTitle('Delete prefab').click()
    await button('Delete').click()
    await expect(cottage()).toHaveCount(0)
    await page.keyboard.press('Control+s')
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs).toHaveLength(readMap(before).locs.length + 8)
    expect(saved.locs.at(-6)).toMatchObject({ id: 1247, x: 30, z: 31, angle: 3 })
    expect(saved.locs.at(-2)).toMatchObject({ id: 1247, x: 20, z: 30, angle: 1 })
    const pack = path.join(root, 'pack', 'flo.pack')
    fs.writeFileSync(pack, fs.readFileSync(pack, 'utf8').replace(/=road$/m, '=renamed_road'))
    await page.reload()
    await expect(page.locator('.identity')).toContainText('1278')
    const source = await page.evaluate(async () => (await window.studio.region('m50_50')).m50_50.source)
    expect(source).toBe(saved.source)
    await page.setViewportSize({ width: 1000, height: 680 })
    await button('Prefabs').click()
    const lodge = page.getByRole('article', { name: 'Lodge' })
    await expect(cottage()).toHaveCount(0)
    await expect(lodge).toContainText('flo road')
    await expect(lodge.getByText('Place')).toBeDisabled()
    await page.screenshot({ path: info.outputPath('missing.png') })
  } finally {
    await close()
  }
})

test('Sculpt previews a four-square summit, undoes one stroke and packs the reloaded heights', async ({}, info) => {
  const { app, close, root, restart } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const names = ['m50_50', 'm50_51', 'm51_50', 'm51_51']
    const read = (name: string) => readMap(fs.readFileSync(path.join(root, 'maps', name + '.jm2'), 'utf8'))
    const expected = names.map(read)
    await page.setViewportSize({ width: 1440, height: 900 })
    const input = page.getByLabel('Area, square or X, Z')
    await input.fill('3263, 3263')
    await input.press('Enter')
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('3263')
    await page.getByTitle('Overhead view').click()
    for (let i = 0; i < 4; i++) await page.getByTitle('Zoom out').click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Sculpt terrain', exact: true }).click()
    await page.getByLabel('Sculpt mode').selectOption('Raise')
    await expect(page.getByLabel('Sculpt shape')).toHaveValue('Square')
    const falloff = page.getByLabel('Linear falloff')
    await expect(falloff).not.toBeChecked()
    await page.getByRole('button', { name: '15×15' }).click()
    await page.getByLabel('Sculpt shape').selectOption('Circle')
    await falloff.check()
    await page.setViewportSize({ width: 1000, height: 680 })
    const options = page.locator('.toolOptions')
    await expect(options).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('compact.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
    const view = page.getByLabel('3D world')
    await view.hover()
    await expect(page.locator('.cursor')).toHaveText('3263, 3263')
    await page.screenshot({ path: info.outputPath('circle.png') })
    const box = (await view.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.down()
    await page.mouse.move(x + 80, y - 80)
    await page.mouse.move(x, y)
    await page.mouse.up()
    await expect(page.getByLabel('Height', { exact: true })).toHaveValue(
      String(baseHeight(3263, 3263) * 16 + 4),
    )
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.getByRole('button', { name: '31×31' }).click()
    await page.getByLabel('Sculpt shape').selectOption('Square')
    await falloff.uncheck()
    await view.hover()
    await page.screenshot({ path: info.outputPath('square.png') })
    await view.click()
    const jumps = page.getByRole('group', { name: 'Unsaved squares' }).getByRole('button')
    await expect(jumps).toHaveCount(4)
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(jumps).toHaveCount(4)
    await page.keyboard.press('Escape')
    await page.getByTitle('Reset perspective').click()
    await page.screenshot({ path: info.outputPath('seam.png') })
    for (let i = 0; i < 3; i++) await page.getByTitle('Zoom out').click()
    await page.screenshot({ path: info.outputPath('landscape.png') })
    await page.keyboard.press('Control+s')
    await page.getByText('Save all changes', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const reopened = await restart()
    await expect(reopened.locator('.mapName')).toContainText('m50_50')
    const result = new MapBuild(root).run(names, info.outputDir)
    for (const [i, name] of names.entries()) {
      const square = expected[i],
        offset = origin(name)
      for (let x = 3248; x <= 3279; x++)
        for (let z = 3248; z <= 3279; z++) {
          if (x < offset.x || x >= offset.x + 64 || z < offset.z || z >= offset.z + 64) continue
          const tile = square.land.get(key({ level: 0, x: x - offset.x, z: z - offset.z }))!
          tile.h = (tile.h === 1 ? 0 : tile.h || baseHeight(x, z) * 16) + 4
        }
      expect(read(name).land).toEqual(square.land)
      expect(fs.readFileSync(path.join(result.output!, name)).equals(packMap(square).m)).toBe(true)
    }
  } finally {
    await close()
  }
})

test('Room previews, cancels, builds and packs a timber cottage', async ({}, info) => {
  const { app, close, restart, map, root, before } = await launchStudio((file) => {
    const flat = Array.from({ length: 4096 }, (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 u2').join(
      '\n',
    )
    fs.writeFileSync(file, '==== MAP ====\n' + flat + '\n==== LOC ====\n==== NPC ====\n==== OBJ ====\n')
  })
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.mapName')).toContainText('m50_50')
    await page.getByTitle('Overhead view').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const apply = button('Apply')
    const view = page.getByLabel('3D world')
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    async function draw() {
      await page.mouse.move(x - 2 * step, y + 3 * step)
      await page.mouse.down()
      await page.mouse.move(x + 2 * step, y - 3 * step, { steps: 6 })
      await page.mouse.up()
      await expect(page.locator('.roomOptions')).toContainText('5×7')
    }
    await button('Room').click()
    await expect(page.getByLabel('Wall set')).toHaveValue('timberwall')
    await page.getByLabel('Wall set').fill('timber')
    await button('timberwall').click()
    await page.getByLabel('Doorway').fill('bamboo_')
    await button('bamboo_doorway').click()
    await expect(page.getByLabel('Doorway')).toHaveValue('bamboo_doorway')
    await button('289 Timber Cottage').click()
    await draw()
    await expect(apply).toBeDisabled()
    await page.mouse.click(x - 2 * step, y + 3 * step)
    await expect(page.getByRole('alert')).toContainText('corners')
    await page.mouse.click(x - 2 * step, y)
    await expect(apply).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(view).toHaveClass('Select')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.getByText('Edit', { exact: true }).click()
    await button('Build room').click()
    await draw()
    await page.mouse.click(x + 2 * step, y)
    await page.mouse.click(x, y + 3 * step)
    await expect(page.locator('.roomOptions')).toContainText('19 wall pieces · 35 roof pieces')
    await page.getByLabel('Hide preview roof').check()
    await page.screenshot({ path: info.outputPath('opening.png') })
    await page.getByLabel('Hide preview roof').uncheck()
    await page.getByTitle('Reset perspective').click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: info.outputPath('preview.png') })
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('compact.png') })
    expect(await page.locator('.toolbar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await apply.click()
    await expect(view).toHaveClass('Select')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(page.locator('button.save')).toBeEnabled()
    await page.waitForTimeout(400)
    await page.screenshot({ path: info.outputPath('built.png') })
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await page.keyboard.press('Control+s')
    await button('Save file').click()
    await expect(page.locator('.review')).toHaveCount(0)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs).toHaveLength(54)
    expect(saved.locs.some((p) => !p.level && p.x === 25 && p.z === 29)).toBe(false)
    expect(saved.land.get(key({ level: 0, x: 25, z: 29 }))).toMatchObject({ o: 5, flags: 4 })
    const reopened = await restart()
    await expect(reopened.locator('.mapName')).toContainText('m50_50')
    const result = new MapBuild(root).run(['m50_50'], info.outputDir)
    for (const kind of ['l', 'm'] as const)
      expect(fs.readFileSync(path.join(result.output!, kind + '50_50')).equals(packMap(saved)[kind])).toBe(
        true,
      )
  } finally {
    await close()
  }
})

test('Dungeon preview, conflicts, reseeding and a single saved map edit', async ({}, info) => {
  const { app, close, restart, map, root, before } = await launchStudio((file) => {
    const tiles = Array.from({ length: 4096 }, (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 u48').join(
      '\n',
    )
    fs.writeFileSync(
      file,
      '==== MAP ====\n' + tiles + '\n==== LOC ====\n0 15 32: 1278\n==== NPC ====\n==== OBJ ====\n',
    )
  })
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.mapName')).toContainText('m50_50')
    await page.getByTitle('Overhead view').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByText('Edit', { exact: true }).click()
    await button('Generate Dungeon').click()
    const view = page.getByLabel('3D world')
    await expect(view).toHaveClass('Area')
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    async function draw(offset: number) {
      await page.mouse.move(x + offset * step, y + 6 * step)
      await page.mouse.down()
      await page.mouse.move(x + 8 * step, y - 6 * step, { steps: 8 })
      await page.mouse.up()
      await button('Generate Dungeon').click()
    }
    await draw(-10)
    const apply = button('Apply')
    await expect(apply).toBeDisabled()
    await expect(page.getByRole('alert')).toContainText('Scenery')
    await page.keyboard.press('Escape')
    await draw(-8)
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('17×13')
    await expect(apply).toBeEnabled()
    const preview = dialog.getByRole('img')
    expect((await preview.boundingBox())!.height).toBeGreaterThan(300)
    const first = await preview.innerHTML()
    await dialog.getByLabel('Room count').fill('100')
    await expect(apply).toBeDisabled()
    await button('Reset').click()
    await button('Randomize').click()
    await dialog.getByLabel('Seed', { exact: true }).fill('732')
    expect(await preview.innerHTML()).not.toBe(first)
    await button('Reset').click()
    expect(await preview.innerHTML()).toBe(first)
    await page.screenshot({ path: info.outputPath('dungeon.png') })
    await button('Cancel').click()
    await expect(page.locator('button.save')).toBeDisabled()
    await button('Generate Dungeon').click()
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('compact.png') })
    await apply.click()
    await expect(view).toHaveClass('Select')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(page.locator('button.save')).toBeEnabled()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByTitle('Reset perspective').click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: info.outputPath('built.png') })
    expect(fs.readFileSync(map, 'utf8')).toEqual(before)
    await page.keyboard.press('Control+s')
    await button('Save file').click()
    await expect(dialog).toHaveCount(0)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs.some((l) => l.id === 1911)).toBe(true)
    expect([...saved.land.values()].filter((t) => t.o === 11 || t.flags === 1)).toHaveLength(17 * 13)
    const reopened = await restart()
    await expect(reopened.locator('.mapName')).toContainText('m50_50')
    const result = new MapBuild(root).run(['m50_50'], info.outputDir)
    for (const kind of ['l', 'm'] as const)
      expect(fs.readFileSync(path.join(result.output!, kind + '50_50')).equals(packMap(saved)[kind])).toBe(
        true,
      )
  } finally {
    await close()
  }
})

test('Biome preview protects a path, fishing bank and clearing through save and restart', async ({}, info) => {
  const { app, close, restart, map, root, before } = await launchStudio((file) => {
    const tiles = Array.from({ length: 4096 }, (_, i) => {
      const x = i >> 6,
        z = i & 63
      const layer = x === 20 ? 'o10 ' : x === 29 && z === 31 ? 'o6 f1 ' : ''
      return '0 ' + x + ' ' + z + ': h30 ' + layer + 'u48'
    }).join('\n')
    fs.writeFileSync(
      file,
      '==== MAP ====\n' + tiles + '\n==== LOC ====\n==== NPC ====\n0 29 31: 327\n==== OBJ ====\n',
    )
  })
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.mapName')).toContainText('m50_50')
    await page.getByTitle('Overhead view').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByText('Edit', { exact: true }).click()
    await button('Generate Biome').click()
    const view = page.getByLabel('3D world')
    await expect(view).toHaveClass('Area')
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x - 8 * step, y + 6 * step)
    await page.mouse.down()
    await page.mouse.move(x + 8 * step, y - 6 * step, { steps: 8 })
    await page.mouse.up()
    await button('Generate Biome').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('17×13')
    await expect(dialog).toContainText('Fishing bank 4')
    await expect(dialog).toContainText('Overlay 13')
    const preview = dialog.getByRole('img')
    const first = await preview.innerHTML()
    await button('Randomize').click()
    await dialog.getByLabel('Seed', { exact: true }).fill('732')
    expect(await preview.innerHTML()).not.toBe(first)
    await button('Reset to Forest').click()
    expect(await preview.innerHTML()).toBe(first)
    await dialog.getByLabel('grassland weight').fill('0')
    await expect(button('Apply')).toBeDisabled()
    await button('Cancel').click()
    await expect(page.locator('button.save')).toBeDisabled()
    await button('Generate Biome').click()
    await dialog.getByLabel('Add underlay').fill('sandygrass')
    await button('sandygrass').click()
    await dialog.getByLabel('sandygrass weight').fill('20')
    await dialog.getByLabel('Scenery density (%)').fill('30')
    const rect = (await preview.boundingBox())!
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width * (0.5 + 2 / 17), rect.y + rect.height / 2)
    await page.mouse.up()
    await expect(dialog).toContainText('Clearing 3')
    await page.screenshot({ path: info.outputPath('biome.png') })
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('compact.png') })
    await button('Apply').click()
    await expect(view).toHaveClass('Select')
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(page.locator('button.save')).toBeEnabled()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByTitle('Reset perspective').click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: info.outputPath('forest.png') })
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await page.keyboard.press('Control+s')
    await button('Save file').click()
    await expect(dialog).toHaveCount(0)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs.length).toBeGreaterThan(0)
    expect([...saved.land.values()].some((t) => t.u !== 48)).toBe(true)
    const original = readMap(before)
    for (const [i, t] of saved.land) {
      const x = i >> 6,
        z = i & 63
      if (x === 20 || (z === 32 && x >= 25 && x <= 27) || Math.abs(x - 29) + Math.abs(z - 31) <= 1) {
        expect(t).toEqual(original.land.get(i))
        expect(saved.locs.some((p) => p.x === x && p.z === z)).toBe(false)
      }
    }
    const reopened = await restart()
    await expect(reopened.locator('.mapName')).toContainText('m50_50')
    const result = new MapBuild(root).run(['m50_50'], info.outputDir)
    for (const kind of ['l', 'm'] as const)
      expect(fs.readFileSync(path.join(result.output!, kind + '50_50')).equals(packMap(saved)[kind])).toBe(
        true,
      )
  } finally {
    await close()
  }
})

test('Inspect directional collision, preview a wall fix and pack the saved crossing', async ({}, info) => {
  const { app, close, map, before, restart } = await launchStudio((file) => {
    fs.writeFileSync(
      file,
      fs
        .readFileSync(file, 'utf8')
        .replace('0 25 32: 1278 10 3\n', '')
        .replace('0 26 32: u50', '0 26 32: f1 u50')
        .replace('==== LOC ====', '==== LOC ====\n0 26 32: 1602 0'),
    )
  })
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.mapName')).toContainText('m50_50')
    await page.getByTitle('Overhead view').click()
    const view = page.getByLabel('3D world')
    const panel = page.locator('.edges')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const inspect = async () => {
      await page.getByTitle('Edit Collision').click()
      await button('Inspect edges').click()
      const box = (await view.boundingBox())!
      const step = Math.min(box.width / 26, box.height / 20)
      await page.mouse.click(box.x + box.width / 2 + step * 0.38, box.y + box.height / 2)
      await expect(panel).toContainText('3225, 3232 → 3226, 3232')
    }
    await inspect()
    const out = panel.locator('.edgeLine').first()
    await expect(out).toContainText('BlockedBlocked')
    await expect(panel).toContainText('timberwall')
    await panel.getByText(/Jump to row/).click()
    await expect(page.locator('.identity')).toContainText('1602')
    await page.getByPlaceholder('Area, square or X, Z').fill('3225, 3232')
    await page.keyboard.press('Enter')
    await inspect()
    await button('Clear terrain').click()
    await expect(page.locator('button.save')).toBeDisabled()
    await button('Apply').click()
    await expect(out).toContainText('BlockedBlocked')
    await page.getByLabel('Collision display').selectOption('projectiles')
    await page.screenshot({ path: info.outputPath('edge.png') })
    await panel.getByTitle('Rotate wall right').click()
    await expect(panel.locator('.edgeLine').last()).toContainText('AfterOpenOpen')
    await page.keyboard.press('Escape')
    await expect(panel).toContainText('Shape 0 · 0°')
    await panel.getByTitle('Rotate wall right').click()
    await button('Apply').click()
    await expect(out).toContainText('OpenOpen')
    await page.keyboard.press('Control+z')
    await panel.getByText('Remove', { exact: true }).click()
    await button('Apply').click()
    await expect(out).toContainText('OpenOpen')
    await page.keyboard.press('Control+z')
    await page.getByLabel(/Replace wall row/).selectOption('1582')
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('edge-compact.png') })
    await button('Apply').click()
    await expect(panel).toContainText('Nonblocking wall')
    await expect(out).toContainText('OpenOpen')
    await page.locator('button.save').click()
    await button('Save file').click()
    await expect(page.locator('.review')).toHaveCount(0)
    const saved = fs.readFileSync(map, 'utf8')
    expect(saved).toBe(
      before.replace('0 26 32: f1 u50', '0 26 32: u50').replace('0 26 32: 1602 0', '0 26 32: 1582 0'),
    )
    expect(errors).toEqual([])
    const again = await restart()
    await again.getByText('Pack map', { exact: true }).click()
    const output = await again.locator('.modal .filepath').innerText()
    const packed = packMap(readMap(saved))
    for (const type of ['m', 'l'] as const)
      expect(fs.readFileSync(path.join(output, type + '50_50')).equals(packed[type])).toBe(true)
  } finally {
    await close()
  }
})

test('Preview a walking route, inspect a block and reopen a narrow gate without saving', async ({}, info) => {
  const { app, map, before, close } = await launchStudio((file) => {
    const flat = Array.from(
      { length: 4096 },
      (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 u2' + (i >> 6 === 27 ? ' f1' : ''),
    ).join('\n')
    fs.writeFileSync(file, '==== MAP ====\n' + flat + '\n==== LOC ====\n==== NPC ====\n==== OBJ ====\n')
  })
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.mapName')).toContainText('m50_50')
    await page.getByTitle('Overhead view').click()
    await page.getByTitle('Edit Collision').click()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Route').click()
    const panel = page.locator('.routePanel')
    await panel.getByLabel('Search limit').selectOption('32')
    const view = page.getByLabel('3D world')
    const box = (await view.boundingBox())!
    const step = Math.min(box.width / 26, box.height / 20)
    const click = (dx: number) => page.mouse.click(box.x + box.width / 2 + dx * step, box.y + box.height / 2)
    await click(-3)
    await click(5)
    await expect(panel).toContainText('Unreachable within search area')
    await click(2)
    await expect(panel).toContainText('Terrain · 3227, 3232')
    await expect(page.locator('button.save')).toBeDisabled()
    await page.screenshot({ path: info.outputPath('route-block.png') })
    await panel.getByText('Inspect edges', { exact: true }).click()
    await button('Clear terrain').click()
    await button('Apply').click()
    await expect(page.locator('.collisionLegend')).toContainText('8 steps')
    await button('Route').click()
    await expect(panel).toContainText('Reachable · 8 steps')
    await page.keyboard.press('Control+z')
    await expect(panel).toContainText('Unreachable within search area')
    await page.keyboard.press('Control+y')
    await expect(panel).toContainText('Reachable · 8 steps')
    await button('Reverse').click()
    await expect(panel.locator('.routePoint').first()).toContainText('3230, 3232')
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('route-compact.png') })
    await panel.getByLabel('Actor size').selectOption('2')
    await expect(panel).toContainText('Unreachable within search area')
    await button('Show obstacles').click()
    await expect(panel).toContainText('Terrain · 3227, 3233')
    await button('Inspect edge at 3227, 3233').click()
    await expect(page.locator('.edges')).toContainText('3228, 3233 → 3227, 3233')
    await button('Route').click()
    await page.keyboard.press('Escape')
    await expect(view).toHaveClass('Select')
    await expect(button('Route')).toHaveCount(0)
    await page.getByTitle('Edit Collision').click()
    await button('Route').click()
    await expect(panel).toContainText('Click a start tile')
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
  } finally {
    await close()
  }
})

test('Edit one stacked spawn and save a ground item quantity', async ({}, info) => {
  const { app, close, map, before, restart } = await launchStudio()
  try {
    let page = await app.firstWindow()
    const go = async (coords: string) => {
      const input = page.getByLabel('Area, square or X, Z')
      await input.fill(coords)
      await input.press('Enter')
    }
    const editor = page.getByRole('group', { name: 'Spawn properties' })
    const apply = editor.getByRole('button', { name: 'Apply' })
    const save = page.locator('button.save')
    await go('3238, 3252')
    const fish = page.locator('.inspector .listRow').filter({ hasText: 'Fishing spot' })
    await expect(fish).toHaveCount(2)
    await fish.nth(1).click()
    await expect(save).toBeDisabled()
    await expect(editor.getByLabel('Spawn asset')).toHaveValue('329')
    await editor.getByLabel('X', { exact: true }).fill('3239')
    await expect(editor.getByRole('alert')).toContainText('water')
    await expect(apply).toBeDisabled()
    await editor.getByLabel('X', { exact: true }).fill('3238')
    await editor.getByLabel('Z', { exact: true }).fill('3253')
    await expect(save).toBeDisabled()
    await page.screenshot({ path: info.outputPath('spawn-move.png') })
    await apply.click()
    await expect(save).toBeEnabled()
    await page.keyboard.press('Control+z')
    await expect(fish).toHaveCount(2)
    await expect(save).toBeDisabled()
    await fish.nth(1).click()
    await editor.getByLabel('Z', { exact: true }).fill('3253')
    await apply.click()
    await go('3205, 3227')
    const items = page.locator('.inspector .listRow').filter({ hasText: '×1' })
    await items.click()
    const quantity = editor.getByLabel('Quantity')
    await editor.getByLabel('Find item by name, symbol or ID').fill('558')
    await editor.getByLabel('Spawn asset').selectOption('558')
    await editor.getByLabel('Plane').selectOption('1')
    await quantity.fill('256')
    await expect(apply).toBeDisabled()
    await expect(editor.getByRole('alert')).toContainText('255')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await items.click()
    await expect(quantity).toHaveValue('1')
    await expect(editor.getByLabel('Spawn asset')).toHaveValue('882')
    await expect(editor.getByLabel('Plane')).toHaveValue('0')
    await editor.getByRole('button', { name: 'Remove spawn' }).click()
    await expect(items).toHaveCount(0)
    await page.keyboard.press('Control+z')
    await items.click()
    await quantity.fill('255')
    await page.screenshot({ path: info.outputPath('spawn-stack.png') })
    await apply.click()
    await save.click()
    await page.getByText('Save file', { exact: true }).click()
    await expect(page.locator('.review')).toHaveCount(0)
    const saved = fs.readFileSync(map, 'utf8')
    expect(saved).toBe(
      before
        .replace(/(0 38 52: 329\r?\n)0 38 52: 329/, '$10 38 53: 329')
        .replace('0 5 27: 882 1', '0 5 27: 882 255'),
    )
    page = await restart()
    await go('3205, 3227')
    await expect(page.locator('.inspector')).toContainText('×255')
    await page.getByText('Pack map', { exact: true }).click()
    const output = await page.locator('.modal .filepath').innerText()
    expect(fs.readFileSync(path.join(output, 'o50_50')).equals(packMap(readMap(saved)).o)).toBe(true)
  } finally {
    await close()
  }
})

test('Create RuneScript, recover a mixed review, compile and reopen by symbol', async ({}, info) => {
  const { app, close, root, map, before, restart } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    const folder = 'scripts/general/scripts'
    const file = (stem: string) => path.join(root, folder, stem + '.rs2')
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true }).click()
    const newScript = async (name: string) => {
      await page.getByLabel('Asset category').selectOption('files')
      await page.getByRole('button', { name: 'New script' }).click()
      await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue(folder)
      await dialog.getByLabel('Filename').fill(name)
    }
    const source = dialog.getByLabel('Source', { exact: true })
    await newScript('unused')
    await dialog.getByLabel('Filter folders').fill('general/scripts/misc')
    await dialog.getByLabel('Folder', { exact: true }).selectOption(folder + '/misc')
    await expect(dialog).toContainText(folder + '/misc/unused.rs2')
    await button('Cancel')
    await newScript('unused')
    await button('Start editing')
    await expect(source).toHaveValue('')
    expect(
      await app.evaluate(({ BrowserWindow, dialog }) => {
        const original = dialog.showMessageBoxSync
        let prompted = false
        try {
          dialog.showMessageBoxSync = () => {
            prompted = true
            return 0
          }
          BrowserWindow.getAllWindows()[0].close()
          return prompted
        } finally {
          dialog.showMessageBoxSync = original
        }
      }),
    ).toBe(true)
    await button('Review changes')
    await expect(dialog).toContainText('Empty file')
    await button('Discard changes')
    expect(fs.existsSync(file('unused'))).toBe(false)
    await newScript('empty_draft')
    await button('Start editing')
    await button('Review changes')
    await button('Save file')
    await expect(page.locator('.busy')).toHaveCount(0)
    await page.getByPlaceholder('Search source files').fill('empty_draft')
    await page.getByTitle(folder + '/empty_draft.rs2').click()
    await expect(source).toBeFocused()
    await source.fill('// blank\n')
    await button('Review changes')
    await button('Save file')
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(fs.readFileSync(file('empty_draft'), 'utf8')).toBe('// blank\n')
    await page.getByTitle('Rotate left').click()
    await newScript('discard_batch')
    await button('Start editing')
    await button('Review changes')
    await button('Discard all changes')
    expect(fs.existsSync(file('discard_batch'))).toBe(false)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await expect(page.getByRole('group', { name: 'Unsaved squares' })).toHaveCount(0)
    await page.getByLabel('Block movement').check()
    await newScript('practice_file.rs2')
    await dialog.getByLabel('Template').selectOption('procedure')
    await expect(dialog.getByLabel('Procedure name')).toHaveValue('practice_file')
    const symbol = 'lostengine_practice_proc'
    await dialog.getByLabel('Procedure name').fill(symbol)
    await page.screenshot({ path: info.outputPath('new-script.png') })
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.screenshot({ path: info.outputPath('compact-script.png') })
    await button('Start editing')
    const text = '[proc,' + symbol + ']\nreturn;\n'
    await expect(source).toHaveValue(text)
    await source.fill('// draft\n' + text)
    await page.screenshot({ path: info.outputPath('source.png') })
    await button('Review changes')
    await expect(dialog).toContainText('maps/m50_50.jm2')
    await expect(dialog).toContainText('New file · ' + folder + '/practice_file.rs2')
    await expect(dialog).toContainText('+[proc,' + symbol + ']')
    await page.screenshot({ path: info.outputPath('review.png') })
    fs.writeFileSync(file('practice_file'), '// external\n', { flag: 'wx' })
    await button('Save all changes')
    await expect(page.getByRole('status')).toContainText('already exists')
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await button('Cancel')
    await expect(source).toHaveValue('// draft\n' + text)
    await button('Change destination')
    await dialog.getByLabel('Filename').fill('saved_file')
    await button('Use destination')
    await expect(source).toHaveValue('// draft\n' + text)
    await button('Review changes')
    await button('Save all changes')
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(fs.readFileSync(map, 'utf8')).not.toBe(before)
    expect(fs.readFileSync(file('practice_file'), 'utf8')).toBe('// external\n')
    expect(fs.readFileSync(file('saved_file'), 'utf8')).toBe('// draft\n' + text)
    if (fs.existsSync('dist/engine289.mjs')) {
      await page.getByText('Build', { exact: true }).click()
      await page.getByText('Compile project · 289').click()
      await expect(dialog).toContainText('Verified 2136', { timeout: 40000 })
      const output = await dialog.locator('.filepath').innerText()
      expect(fs.readFileSync(path.join(output, 'data/pack/server/script.dat')).includes(symbol)).toBe(true)
      await page.keyboard.press('Escape')
    }
    await page.getByPlaceholder('Search source files').fill(symbol)
    await page.getByTitle(folder + '/saved_file.rs2').click()
    await expect(source).toHaveValue('// draft\n' + text)
    await source.fill('// edited\n' + text)
    await button('Review changes')
    await button('Save file')
    await expect(page.locator('.busy')).toHaveCount(0)
    const reopened = await restart()
    await expect(reopened.locator('.identity')).toBeVisible({ timeout: 15000 })
    expect(await reopened.evaluate((name) => window.studio.find(name), symbol)).toEqual([
      { file: folder + '/saved_file.rs2', line: 2, preview: '[proc,' + symbol + ']' },
    ])
  } finally {
    await close()
  }
})

test('NPC copies stop at the 289 type limit and keep the original draft', async () => {
  const { app, close, root } = await launchStudio((map) => {
    fs.appendFileSync(path.resolve(map, '../../pack/npc.pack'), '\n2047=last_type\n')
  })
  try {
    const page = await app.firstWindow()
    await page.getByLabel('Asset category').selectOption('npc')
    await page.getByPlaceholder('Search npcs').fill('zeke')
    await page.getByTitle('zeke • 541').click()
    await page.getByText('Edit definition').click()
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Name', { exact: true })
    const review = dialog.getByRole('button', { name: 'Review changes' })
    await name.fill('Shared draft')
    await dialog.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('No NPC IDs remain')
    await expect(review).toBeDisabled()
    await dialog.getByRole('button', { name: 'Cancel copy' }).click()
    await expect(name).toHaveValue('Shared draft')
    await expect(review).toBeEnabled()
    expect(fs.readFileSync(path.join(root, 'pack/npc.pack'), 'utf8')).toMatch(/2047=last_type\n$/)
  } finally {
    await close()
  }
})

test('NPC editor previews and places an independent Zeke copy', async ({}, info) => {
  const { app, root, close, map, restart } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    const file = 'scripts/areas/area_alkharid/configs/alkharid.npc'
    const before = read(file)
    const pack = read('pack/npc.pack')
    const id =
      Math.max(
        ...pack
          .trim()
          .split('\n')
          .map((l) => Number(l.split('=')[0])),
      ) + 1
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    await page.getByLabel('Asset category').selectOption('npc')
    await page.getByPlaceholder('Search npcs').fill('zeke')
    await page.getByTitle('zeke • 541').click()
    await page.getByText('Edit definition').click()
    await expect(modal).toContainText('Editing shared NPC')
    await expect(modal.locator('input[aria-label^=model]')).toHaveCount(9)
    await expect(modal).toContainText('NPC · [opnpc1,zeke]')
    await expect(modal).toContainText('Category · [opnpc3,_shop_keeper]')
    await field('Name').fill('Shared')
    await field('Name').pressSequentially(' draft')
    await button('Duplicate').click()
    await field('Name').fill('Canceled draft')
    await button('Cancel copy').click()
    await expect(field('Name')).toHaveValue('Shared draft')
    await field('Name').fill('Zeke')
    await button('Duplicate').click()
    await field('New symbol').fill('hans')
    await expect(button('Review changes')).toBeDisabled()
    await expect(modal).toContainText('already exists')
    await field('New symbol').fill('practice_zeke')
    await expect(modal).toContainText('No matching script')
    await expect(modal).toContainText('Category · [opnpc3,_shop_keeper]')
    const canvas = modal.locator('canvas')
    const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
    await expect.poll(async () => (await image()).length).toBeGreaterThan(3000)
    const initial = await image()
    await field('model8').fill('missing_part')
    await expect(modal).toContainText('Missing model · missing_part')
    await expect.poll(image).not.toBe(initial)
    const incomplete = await image()
    await field('model8').fill('man_hat_arabian')
    await expect.poll(image).not.toBe(incomplete)
    await expect.poll(image).not.toBe(initial)
    const updated = await image()
    await button('Original').click()
    await expect.poll(image).toBe(initial)
    await button('Draft').click()
    await expect.poll(image).toBe(updated)
    await modal.screenshot({ path: info.outputPath('npc.png') })
    await field('recol1d').scrollIntoViewIfNeeded()
    await modal.screenshot({ path: info.outputPath('colors.png') })
    await field('op1').fill('Greet')
    await field('Idle').fill('missing_sequence')
    await expect(modal).toContainText('Missing sequence · missing_sequence')
    await expect(field('Animation sequence')).toHaveValue('human_walk_f')
    await page.setViewportSize({ width: 1000, height: 680 })
    await field('Idle').scrollIntoViewIfNeeded()
    await modal.screenshot({ path: info.outputPath('compact.png') })
    await button('Source').click()
    const body = await field('Source').inputValue()
    expect(body).toContain('readyanim=missing_sequence')
    expect(body).not.toContain('[tanner]')
    await field('Source').fill(body.replace('missing_sequence', 'human_ready'))
    await button('Fields').click()
    await field('hitpoints').pressSequentially('5001')
    await expect(field('hitpoints')).toHaveValue('5001')
    await expect(button('Review changes')).toBeDisabled()
    await button('Remove hitpoints').click()
    await button('Review changes').click()
    await expect(modal).toContainText(id + '=practice_zeke')
    await expect(modal).toContainText('op1=Greet')
    await button('Cancel').click()
    await expect(field('model8')).toHaveValue('man_hat_arabian')
    expect(read(file)).toBe(before)
    expect(read('pack/npc.pack')).toBe(pack)
    await button('Review changes').click()
    await button('Save file').click()
    await expect(page.locator('.identity')).toContainText('ID ' + id)
    expect(read('pack/npc.pack').trim()).toBe(pack.trim() + '\n' + id + '=practice_zeke')
    const after = read(file)
    expect(after.startsWith(before)).toBe(true)
    expect(after.slice(before.length).trim()).toBe(
      before
        .split('[tanner]')[0]
        .trim()
        .replace('[zeke]', '[practice_zeke]')
        .replace('man_hat_persianhelmet', 'man_hat_arabian')
        .replace('op1=Talk-to', 'op1=Greet'),
    )
    const spawns = () =>
      readMap(fs.readFileSync(map, 'utf8')).spawns.filter((s) => s.type === 'NPC' && s.id === id)
    expect(spawns()).toHaveLength(0)
    await page.getByLabel('3D world').click()
    await page.keyboard.press('Control+s')
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(spawns()).toHaveLength(1)
    expect(errors).toEqual([])
    const reopened = await restart()
    await expect(reopened.locator('.status')).toContainText('m50_50')
    await reopened.getByLabel('Asset category').selectOption('npc')
    await reopened.getByPlaceholder('Search npcs').fill('practice_zeke')
    await expect(reopened.getByTitle('practice_zeke • ' + id)).toBeVisible()
    expect(spawns()).toHaveLength(1)
    if (fs.existsSync('dist/engine289.mjs')) {
      await reopened.getByText('Build', { exact: true }).click()
      await reopened.getByText('Compile project · 289').click()
      await expect(reopened.locator('.modal')).toContainText('Verified 2136', { timeout: 45000 })
    }
  } finally {
    await close()
  }
})

test('Item editor copies, places and equips a two-handed sword', async ({}, info) => {
  test.setTimeout(180000)
  const { app, root, close, map } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    const file = 'scripts/skill_combat/configs/melee/2hswords.obj'
    const before = read(file),
      pack = read('pack/obj.pack')
    const id =
      Math.max(
        ...pack
          .trim()
          .split('\n')
          .map((l) => Number(l.split('=')[0])),
      ) + 1
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    const review = button('Review changes')
    await page.getByLabel('Asset category').selectOption('obj')
    await page.getByPlaceholder('Search items').fill('bronze_2h_sword')
    await page.getByTitle('bronze_2h_sword • 1307').click()
    await page.getByText('Edit definition').click()
    await expect(modal).toContainText('Editing shared item')
    await field('Name').fill('Shared draft')
    await button('Duplicate').click()
    await field('slashattack').fill('20')
    await field('New bonus').selectOption('prayerbonus')
    await field('prayerbonus').fill('3')
    await button('Add recolor').click()
    await field('recol2s').fill('45')
    await field('recol2d').fill('4')
    await field('2dzan').pressSequentially('123')
    await expect(field('2dzan')).toHaveValue('123')
    await button('Source').click()
    await expect(field('Source')).toHaveValue(/param=prayerbonus,3\nrecol2s=45\nrecol2d=4/)

    await button('Cancel copy').click()
    await expect(field('Name')).toHaveValue('Shared draft')
    await expect(field('slashattack')).toHaveValue('9')
    await field('Name').fill('Bronze 2h sword')
    await button('Duplicate').click()
    for (const name of ['bad-name', 'bronze_2h_sword', 'cert_dragon_platelegs', 'cert_practice']) {
      await field('New symbol').fill(name)
      await expect(review).toBeDisabled()
    }
    await field('New symbol').fill('practice_2h_sword')
    await expect(field('wearpos')).toHaveValue('righthand')
    await field('wearpos2').selectOption('righthand')
    await expect(review).toBeDisabled()
    await field('wearpos2').selectOption('lefthand')
    const image = () => modal.locator('.preview canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL())
    await expect.poll(async () => (await image()).length).toBeGreaterThan(6000)
    const initial = await image()
    await field('recol1d').fill('6476')
    await expect.poll(image).not.toBe(initial)
    await field('recol1d').fill('8354')
    await expect.poll(image).toBe(initial)
    await field('Preview model').selectOption('womanwear')
    await expect.poll(image).not.toBe(initial)
    await field('womanwear').fill('missing')
    await expect(review).toBeDisabled()
    await expect(modal).toContainText('Missing model')
    await field('womanwear').fill('human_weapons_dh-sword')
    await expect(field('womanwear offset')).toHaveValue('6')
    await modal.screenshot({ path: info.outputPath('worn.png') })
    await field('Preview model').selectOption('model')
    await expect.poll(image).toBe(initial)
    await field('slashattack').fill('12')
    await expect(modal.locator('.itemChanges')).toContainText('param slashattack 9 → 12')
    await modal.screenshot({ path: info.outputPath('item.png') })
    await page.setViewportSize({ width: 1000, height: 680 })
    await field('slashattack').scrollIntoViewIfNeeded()
    await modal.screenshot({ path: info.outputPath('compact.png') })
    await button('Source').click()
    const body = await field('Source').inputValue()
    expect(body).not.toContain('[iron_2h_sword]')
    await field('Source').fill(body.replace('weight=8lb', 'weight=8'))
    await expect(review).toBeDisabled()
    await field('Source').fill(body)
    await button('Fields').click()
    await review.click()
    await expect(modal).toContainText(id + '=practice_2h_sword')
    await button('Cancel').click()
    expect(read(file)).toBe(before)
    expect(read('pack/obj.pack')).toBe(pack)
    await review.click()
    await button('Save file').click()
    await expect(page.locator('.identity')).toContainText('ID ' + id)
    expect(read('pack/obj.pack').trim()).toBe(pack.trim() + '\n' + id + '=practice_2h_sword')
    expect(read(file).startsWith(before)).toBe(true)
    expect(read(file).slice(before.length).trim()).toBe(
      before
        .split('[iron_2h_sword]')[0]
        .trim()
        .replace('[bronze_2h_sword]', '[practice_2h_sword]')
        .replace('param=slashattack,9', 'param=slashattack,12'),
    )
    await page.getByLabel('3D world').click()
    await page.keyboard.press('Control+s')
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(
      readMap(fs.readFileSync(map, 'utf8')).spawns.filter((s) => s.type === 'OBJ' && s.id === id),
    ).toMatchObject([{ count: 1 }])
    await page.getByPlaceholder('Search items').fill('practice_2h_sword')
    await page.getByTitle('practice_2h_sword • ' + id).click()
    await page.getByText('Edit definition').click()
    await expect(field('slashattack')).toHaveValue('12')
    await button('Close').click()
    expect(errors).toEqual([])
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(modal).toContainText('Verified 2136', { timeout: 60000 })
    await page.keyboard.press('Escape')
    // Seed the disposable player's inventory and off-hand only. Use the real Wield action.
    const login = 'scripts/login_logout/login.rs2'
    fs.writeFileSync(
      path.join(root, login),
      read(login).replace(
        '[login,_]',
        `[login,_]
%tutorial = ^tutorial_complete;
inv_setslot(inv, 0, practice_2h_sword, 1);
inv_setslot(worn, ^wearpos_lhand, wooden_shield, 1);
buildappearance(worn);`,
      ),
    )
    const client = await playMuted(app, page)
    const canvas = client.locator('canvas#canvas')
    await client.waitForTimeout(4000)
    await canvas.click({ position: { x: 462, y: 291 } })
    await client.waitForTimeout(250)
    await client.keyboard.type('itemtester', { delay: 30 })
    await client.keyboard.press('Tab')
    await client.keyboard.type('local', { delay: 30 })
    await canvas.click({ position: { x: 302, y: 321 } })
    // The thin sword and the returning shield cover different areas of slot 0.
    const occupiedPixels = () =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const pixels = el.getContext('2d')!.getImageData(568, 212, 32, 32).data
        let dark = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] < 70 && pixels[i + 1] < 55 && pixels[i + 2] < 35) dark++
        return dark
      })
    await expect
      .poll(
        async () => {
          const n = await occupiedPixels()
          return n > 80 && n < 250
        },
        { timeout: 15000 },
      )
      .toBe(true)
    // The client builds its action menu from the pointer position on the preceding tick.
    const clickAction = async (x: number, y: number) => {
      const position = { x, y }
      await canvas.hover({ position })
      await client.waitForTimeout(300)
      await canvas.click({ position })
    }
    await client.waitForTimeout(2000)
    await client.screenshot({ path: info.outputPath('inventory.png') })
    await clickAction(578, 228)
    await expect.poll(occupiedPixels, { timeout: 10000 }).toBeGreaterThan(400)
    await client.screenshot({ path: info.outputPath('wield.png') })
    await clickAction(455, 95)
    await clickAction(684, 186)
    await client.waitForTimeout(1500)
    await client.screenshot({ path: info.outputPath('equipment.png') })
    await client.close()
  } finally {
    await close()
  }
})

test('Combat edits one shared warrior and plays the replacement attack in a local fight', async ({}, info) => {
  test.setTimeout(180000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const file = path.join(root, 'scripts/areas/area_alkharid/configs/alkharid.npc')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    async function open(symbol: string) {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('npc')
      await page.getByPlaceholder('Search npcs').fill(symbol)
      await page
        .locator('[title^="' + symbol + ' •"]')
        .first()
        .click()
      await page.getByText('Edit definition').click()
      await button('Combat').click()
    }
    await open('zeke')
    await expect(modal).toContainText('No op2 action')
    await expect(field('attack_anim')).toHaveAttribute('placeholder', 'Default human_unarmedpunch')
    await button('Duplicate').click()
    await field('attack_anim').pressSequentially('human_sword_stab')
    await expect(field('Animation sequence')).toHaveValue('human_sword_stab')
    await button('Cancel copy').click()
    await expect(button('Review changes')).toBeDisabled()
    await button('Close').click()
    await open('al_kharid_warrior')
    await expect(modal).toContainText('Resolves to 1')
    await expect(field('Animation sequence')).toHaveValue('human_sword_slash')
    await modal.screenshot({ path: info.outputPath('combat.png') })
    await field('slashdefence').fill('20')
    await field('attack_anim').fill('missing_sequence')
    await expect(button('Review changes')).toBeDisabled()
    await field('attack_anim').fill('human_sword_stab')
    await expect(field('Animation sequence')).toHaveValue('human_sword_stab')
    await modal.getByTitle('Play animation').click()
    await expect(field('Frame')).not.toHaveValue('0')
    await button('Original').click()
    await expect(field('Animation sequence')).toHaveValue('human_sword_slash')
    await button('Draft').click()
    await expect(modal.locator('.itemChanges')).toContainText('slashdefence 15 → 20')
    await page.setViewportSize({ width: 1000, height: 680 })
    await field('attack_anim').scrollIntoViewIfNeeded()
    await modal.screenshot({ path: info.outputPath('combat-compact.png') })
    await modal.locator('summary').click()
    await expect(modal).toContainText('Attack · Global · [ai_opplayer2,_]')
    await modal.getByText('Retaliation · NPC · [ai_queue1,al_kharid_warrior]').click()
    await expect(field('Handler source')).toHaveValue(/npc_default_retaliate/)
    await modal.screenshot({ path: info.outputPath('handler.png') })
    await button('Back to combat').click()
    await button('Source').click()
    const after = before
      .replace('param=attack_anim,human_sword_slash', 'param=attack_anim,human_sword_stab')
      .replace('param=slashdefence,15', 'param=slashdefence,20')
    await expect(field('Source')).toHaveValue(after)
    await field('Source').fill(after.replace('slashdefence,20', 'slashdefence,^bad'))
    await expect(button('Review changes')).toBeDisabled()
    await field('Source').fill(after)
    await button('Combat').click()
    await button('Review changes').click()
    await button('Cancel').click()
    expect(read()).toBe(before)
    await expect(field('attack_anim')).toHaveValue('human_sword_stab')
    await button('Review changes').click()
    fs.writeFileSync(file, before + '\n// concurrent edit\n')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    expect(read()).toBe(before + '\n// concurrent edit\n')
    fs.writeFileSync(file, before)
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(read()).toBe(after)
    await open('al_kharid_warrior')
    await expect(field('slashdefence')).toHaveValue('20')
    await button('Close').click()

    if (!fs.existsSync('dist/engine289.mjs')) return
    // Start a normal op2 interaction next to the player after login in this disposable copy.
    const login = path.join(root, 'scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('last_login_info;', 'mes("Combat test ready.");')
        .replace(
          '[login,_]',
          `[login,_]
%tutorial = ^tutorial_complete;
queue(test_warrior, 0, 5);`,
        ) +
        `
[queue,test_warrior]
npc_add(movecoord(coord, 0, 0, 1), al_kharid_warrior, 60);
p_opnpc(2);
`,
    )
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(modal).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const stage = await modal.locator('code.filepath').innerText()
    const world = fork(path.resolve('tests/combat-world.mjs'), [], { cwd: stage })
    try {
      const events: { npc: number; seq: number }[] = []
      world.on('message', (m) => {
        if (typeof m === 'object' && m && 'seq' in m) events.push(m as (typeof events)[number])
      })
      const [address] = await once(world, 'message', { signal: AbortSignal.timeout(45000) })
      const client = await openMutedClient(app, address, 'combat-test')
      const canvas = client.locator('canvas#canvas')
      await client.waitForTimeout(4000)
      await canvas.click({ position: { x: 462, y: 291 } })
      await client.waitForTimeout(250)
      await client.keyboard.type('fighttester', { delay: 30 })
      await client.keyboard.press('Tab')
      await client.keyboard.type('local', { delay: 30 })
      await canvas.click({ position: { x: 302, y: 321 } })
      const seqs = fs.readFileSync(path.join(root, 'pack/seq.pack'), 'utf8').split(/\r?\n/)
      const id = (name: string) => Number(seqs.find((row) => row.endsWith('=' + name))!.split('=')[0])
      const defend = id('human_sword_def'),
        attack = id('human_sword_stab')
      await expect
        .poll(
          () =>
            events.some(
              (e, i) =>
                e.seq === attack && events.slice(0, i).some((d) => d.npc === e.npc && d.seq === defend),
            ),
          { timeout: 20000 },
        )
        .toBe(true)
      await client.screenshot({ path: info.outputPath('fight.png') })
      await client.close()
    } finally {
      if (world.exitCode === null && !world.signalCode) {
        const exited = once(world, 'exit')
        world.kill('SIGKILL')
        await exited
      }
    }
  } finally {
    await close()
  }
})

test('Combat keeps individual overrides editable without a matching attack handler', async () => {
  const { app, close } = await launchStudio((map) => {
    const scripts = path.resolve(path.dirname(map), '../scripts')
    fs.writeFileSync(path.join(scripts, 'test.constant'), '^test_hp = 12\n')
    const combat = path.join(scripts, 'skill_combat/scripts/npc/npc_combat.rs2')
    fs.writeFileSync(
      combat,
      fs.readFileSync(combat, 'utf8').replace('[ai_opplayer2,_]', '[ai_opplayer2,al_kharid_warrior]'),
    )
    const file = path.join(scripts, 'areas/area_alkharid/configs/alkharid.npc')
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8').replace(
        '[zeke]',
        `[zeke]
param=attack_anim,human_sword_slash
param=damagetype,^unknown_style
param=attack_anim,human_sword_stab // keep`,
      ),
    )
  })
  try {
    const page = await app.firstWindow()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    await page.getByLabel('Asset category').selectOption('npc')
    await page.getByPlaceholder('Search npcs').fill('zeke')
    await page.locator('[title^="zeke •"]').first().click()
    await page.getByText('Edit definition').click()
    await button('Combat').click()
    await expect(modal).toContainText('No matching combat attack handler')
    await expect(modal).toContainText('Existing · Unresolved constant')
    await expect(field('Animation sequence')).toHaveValue('human_sword_stab')
    await field('attack_anim #2').fill('human_unarmedkick')
    await expect(field('Animation sequence')).toHaveValue('human_unarmedkick')
    await expect(button('Review changes')).toBeEnabled()
    await button('Remove attack_anim #2').click()
    await expect(field('Animation sequence')).toHaveValue('human_sword_slash')
    await field('hitpoints').fill('^test_hp')
    await expect(modal).toContainText('Resolves to 12')
    await button('Fields').click()
    await expect(modal).not.toContainText('hitpoints must be')
    await button('Source').click()
    await expect(field('Source')).toHaveValue(
      /param=attack_anim,human_sword_slash\nparam=damagetype,\^unknown_style\n\/\/ keep/,
    )
  } finally {
    await close()
  }
})

test('Drops isolates handlers, balances weights and compiles the saved script', async ({}, info) => {
  test.setTimeout(150000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    const folder = 'scripts/drop tables/scripts/'
    async function open(name: string) {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('files')
      await page.getByPlaceholder('Search source files').fill(name)
      await page.getByTitle(folder + name, { exact: true }).click()
      await button('Drops').click()
    }
    await open('bear.rs2')
    await expect(dialog).toContainText('No weighted roll')
    await expect(dialog).toContainText('raw_bear_meat × 1')
    await expect(button('Review changes')).toBeDisabled()
    await button('Close').click()
    await open('drop_table.rs2')
    await expect(dialog).toContainText('Expected random with a positive literal size')
    await expect(button('Apply changes')).toHaveCount(0)
    await button('Close').click()
    await open('barbarian.rs2')
    await expect(dialog).toContainText('36/128')
    await dialog.screenshot({ path: info.outputPath('drops.png') })
    await field('Drop handler').selectOption({ index: 1 })
    await expect(dialog).toContainText('Read-only')
    await expect(dialog).toContainText('~randomjewel')
    await dialog.locator('.dropNotes').filter({ hasText: '~randomjewel' }).getByRole('button').click()
    expect(
      await field('Source').evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart).trimStart(),
      ),
    ).toMatch(/^obj_add\(npc_coord, ~randomjewel/)
    await button('Close').click()
    const file = path.join(root, folder + 'barbarian.rs2')
    const before = fs.readFileSync(file, 'utf8').replace(
      /if \(\$random < 6\)[\s\S]*?(?=\[ai_queue3,gunthor)/,
      `if ($random < 6) { // first
    obj_add(npc_coord, bronze_axe, 1, ^lootdrop_duration);
} else if ($random < 10) {
    obj_add(npc_coord, plainstaff, 1, ^lootdrop_duration);
} else {
    obj_add(npc_coord, coins, 5, ^lootdrop_duration);
}

`,
    )
    fs.writeFileSync(file, before)
    await open('barbarian.rs2')
    await page.setViewportSize({ width: 1000, height: 680 })
    await field('Weight 1').fill('129')
    await expect(dialog.getByRole('alert')).toContainText('exceeds')
    await expect(button('Apply changes')).toBeDisabled()
    await button('Reset').click()
    await field('Weight 1').fill('4')
    await field('Weight 2').fill('6')
    await field('Item 3').fill('unknown_item')
    await expect(button('Apply changes')).toBeDisabled()
    await field('Item 3').fill('firerune')
    await field('Quantity 3').fill('7')
    await expect(dialog).toContainText('118/128')
    await expect(button('Source')).toBeDisabled()
    await dialog.screenshot({ path: info.outputPath('drops-compact.png') })
    await button('Apply changes').click()
    await button('Source').click()
    const after = before.replace('$random < 6', '$random < 4').replace('coins, 5,', 'firerune, 7,')
    await expect(field('Source')).toHaveValue(after)
    await button('Drops').click()
    await button('Review changes').click()
    await button('Cancel').click()
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
    await expect(field('Weight 1')).toHaveValue('4')
    await button('Review changes').click()
    await button('Save file').click()
    await expect(dialog).toHaveCount(0)
    expect(fs.readFileSync(file, 'utf8')).toBe(after)
    await open('barbarian.rs2')
    await expect(field('Weight 2')).toHaveValue('6')
    await expect(field('Item 3')).toHaveValue('firerune')
    await expect(field('Quantity 3')).toHaveValue('7')
    await button('Close').click()
    if (fs.existsSync('dist/engine289.mjs')) {
      await page.getByText('Build', { exact: true }).click()
      await page.getByText('Compile project · 289').click()
      await expect(dialog).toContainText('Verified 2136', { timeout: 60000 })
    }
  } finally {
    await close()
  }
})

test('Shop edits sparse stock and restocks after trading with Zeke', async ({}, info) => {
  test.setTimeout(180000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const file = path.join(root, 'scripts/areas/area_alkharid/configs/alkharid.inv')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    async function open(symbol = 'scimitarshop') {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('inv')
      await page.getByPlaceholder('Search inventories').fill(symbol)
      await page
        .locator('[title^="' + symbol + ' •"]')
        .first()
        .click()
      await page.getByText('Edit definition').click()
      await expect(button('Shop')).toBeVisible()
    }
    await page.setViewportSize({ width: 1200, height: 900 })
    await open('skill_guide_herblore_herbs')
    await button('Shop').click()
    await expect(button('Slot 1 · Empty')).toBeVisible()
    await expect(field('Item symbol')).toHaveValue('guam_leaf')
    await expect(field('Rate (ticks)')).toHaveValue('')
    await field('Destination slot').fill('3')
    await button('Swap').click()
    await expect(button('Slot 2 · rogues_purse')).toBeVisible()
    await field('Destination slot').fill('2')
    await button('Swap').click()
    await expect(button('Review changes')).toBeDisabled()
    await button('Close').click()
    await open()
    await expect(field('Item symbol')).toHaveValue('bronze_scimitar')
    await expect(modal).toContainText('Base cost · 32 gp')
    await expect(modal).toContainText('Buy for 32 gp · Sell for 17 gp')
    await field('Simulated stock').fill('1')
    await expect(modal).toContainText('Buy for 34 gp')
    await expect(button('Review changes')).toBeDisabled()
    await field('Count').fill('2')
    await field('Rate (ticks)').fill('5')
    await expect(modal).toContainText('within 3 s')
    await modal.screenshot({ path: info.outputPath('shop.png') })
    for (const name of ['Zeke · zeke', 'calc_shop_value', 'Bronze scimitar']) {
      await button(name).click()
      await expect(field('Handler source')).toHaveValue(/\[(zeke|proc,calc_shop_value|bronze_scimitar)\]/)
      await button('Back to shop').click()
    }
    await button('Slot 7 · Empty').click()
    await field('Item symbol').fill('black_scimitar')
    await field('Rate (ticks)').fill('10')
    await field('Destination slot').fill('41')
    await expect(button('Move')).toBeDisabled()
    await field('Capacity').fill('6')
    await expect(button('Review changes')).toBeDisabled()
    await field('Capacity').fill('40')
    await page.setViewportSize({ width: 1000, height: 680 })
    await modal.screenshot({ path: info.outputPath('shop-compact.png') })
    await field('Destination slot').fill('5')
    await button('Move').click()
    await button('Source').click()
    const after = before
      .replace('bronze_scimitar,5,100', 'bronze_scimitar,2,5')
      .replace('mithril_scimitar,1,4000', '$&\nstock5=black_scimitar,1,10')
    await expect(field('Source')).toHaveValue(after)
    await field('Source').fill(after.replace('stock5=black', 'stock41=black'))
    await expect(button('Review changes')).toBeDisabled()
    await field('Source').fill('// moved header\n' + after.replace('stock5=black', 'stock-1=black'))
    await expect(button('Review changes')).toBeDisabled()
    await field('Source').fill(after)
    await button('Shop').click()
    await button('Review changes').click()
    await button('Cancel').click()
    expect(read()).toBe(before)
    await button('Review changes').click()
    fs.writeFileSync(file, before + '// concurrent edit')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    fs.writeFileSync(file, before)
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(read()).toBe(after)
    await open()
    await expect(field('Rate (ticks)')).toHaveValue('5')
    await button('Slot 5 · black_scimitar').click()
    await button('Clear slot').click()
    await button('Source').click()
    await expect(field('Source')).toHaveValue(after.replace('stock5=black_scimitar,1,10\n', ''))
    page.once('dialog', (d) => d.accept())
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    const login = path.join(root, 'scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('last_login_info;', 'mes("Shop test ready.");')
        .replace(
          '[login,_]',
          `[login,_]
%tutorial = ^tutorial_complete;
inv_add(inv, coins, 1000);
queue(test_shop, 0, 5);`,
        ) +
        `
[queue,test_shop]
npc_add(movecoord(coord, 0, 0, 1), zeke, 100);
p_opnpc(3);
`,
    )
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(modal).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const stage = await modal.locator('code.filepath').innerText()
    const world = fork(path.resolve('tests/shop-world.mjs'), [], { cwd: stage })
    try {
      const events: { tick: number; count: number }[] = []
      world.on('message', (m) => {
        if (typeof m === 'object' && m && 'count' in m) events.push(m as (typeof events)[number])
      })
      const [address] = await once(world, 'message', { signal: AbortSignal.timeout(45000) })
      const client = await openMutedClient(app, address, 'shop-test')
      const canvas = client.locator('canvas#canvas')
      await client.waitForTimeout(4000)
      await canvas.click({ position: { x: 462, y: 291 } })
      await client.waitForTimeout(250)
      await client.keyboard.type('shoptester', { delay: 30 })
      await client.keyboard.press('Tab')
      await client.keyboard.type('local', { delay: 30 })
      await canvas.click({ position: { x: 302, y: 321 } })
      // The login queue opens Trade five ticks after login. Choose Buy 5 to exhaust both units.
      await client.waitForTimeout(9500)
      const position = { x: 96, y: 84 }
      await canvas.hover({ position })
      await client.waitForTimeout(350)
      await canvas.click({ button: 'right', position })
      await client.waitForTimeout(450)
      await client.screenshot({ path: info.outputPath('trade.png') })
      await canvas.click({ position: { x: 96, y: 141 } })
      await expect
        .poll(() => events.map((e) => e.count), { timeout: 13000 })
        .toEqual(expect.arrayContaining([0, 1, 2]))
      const sold = events.findIndex((e) => e.count === 0)
      await expect
        .poll(() => events.slice(sold, sold + 3).map((e) => e.count), { timeout: 9000 })
        .toEqual([0, 1, 2])
      const [empty, first, full] = events.slice(sold)
      expect(first.tick % 5).toBe(0)
      expect(first.tick - empty.tick).toBeLessThanOrEqual(5)
      expect(full.tick - first.tick).toBe(5)
      await client.close()
    } finally {
      if (world.exitCode === null && !world.signalCode) {
        const exited = once(world, 'exit')
        world.kill('SIGKILL')
        await exited
      }
    }
  } finally {
    await close()
  }
})

test('Gem recipes preserve neighbors and enforce the new Crafting level in a private world', async ({}, info) => {
  test.setTimeout(160000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const file = path.join(root, 'scripts/skill_crafting/configs/gem/gem.dbrow')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    async function open(symbol: string) {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('recipe')
      await page.getByPlaceholder('Search recipes').fill(symbol)
      await page.locator('.asset[title^="' + symbol + '"]').click()
      await page.getByText('Edit definition').click()
      await expect(button('Recipe')).toBeVisible()
    }
    await page.setViewportSize({ width: 1200, height: 900 })
    await page.getByLabel('Asset category').selectOption('dbrow')
    await page.getByPlaceholder('Search rows').fill('normal_tree_table')
    await page.locator('.asset[title^="normal_tree_table"]').click()
    await page.getByText('Edit definition').click()
    await expect(button('Fields')).toBeVisible()
    await expect(button('Recipe')).toHaveCount(0)
    await button('Close').click()
    await open('diamond_cutting')
    await expect(modal).toContainText('107.5 XP')
    await expect(field('Animation sequence')).toHaveValue('human_diamondcutting')
    await modal.getByTitle('Play animation').click()
    await expect(field('Frame')).not.toHaveValue('0')
    await modal.getByTitle('Pause animation').click()
    await field('Preview level').press('ArrowLeft')
    await expect(modal).toContainText('level of 43 to cut diamonds')
    await expect(button('Review changes')).toBeDisabled()
    await field('Output item').fill('missing')
    await expect(button('Review changes')).toBeDisabled()
    await field('Output item').fill('diamond')
    await field('Crafting level').fill('45')
    await field('Experience (tenths of XP)').fill('1125')
    await button('Fields').click()
    await field('uncut_gem').fill('uncut_ruby')
    await expect(button('Review changes')).toBeDisabled()
    await expect(modal).toContainText('ruby_cutting')
    await field('uncut_gem').fill('uncut_diamond')
    await button('Recipe').click()
    await expect(modal).toContainText('112.5 XP')
    await modal.screenshot({ path: info.outputPath('diamond.png') })
    const after = before.replace('level,43', 'level,45').replace('experience,1075', 'experience,1125')
    await button('Source').click()
    await expect(field('Source')).toHaveValue(after)
    await field('Source').fill(after.replace('cut_gem,diamond', 'cut_gem,missing'))
    await expect(button('Review changes')).toBeDisabled()
    await field('Source').fill(after)
    await button('Review changes').click()
    await button('Cancel').click()
    expect(read()).toBe(before)
    await button('Review changes').click()
    fs.writeFileSync(file, before + '// conflict')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    fs.writeFileSync(file, before)
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(read()).toBe(after)
    await open('diamond_cutting')
    await expect(field('Crafting level')).toHaveValue('45')
    await button('Close').click()
    await page.setViewportSize({ width: 1000, height: 680 })
    await open('red_topaz_cutting')
    await expect(modal).toContainText('122/256 · 25 XP')
    await expect(modal).toContainText('134/256 · 6.3 XP')
    await expect(modal).toContainText('smash the Red Topaz')
    await modal.screenshot({ path: info.outputPath('topaz.png') })
    await field('Product name').fill('')
    await field('Product name').pressSequentially('New Topaz')
    await expect(modal).toContainText('smash the New Topaz')
    await field('Success rates (low,high)').fill('100')
    await expect(button('Review changes')).toBeDisabled()
    await button('Remove Success rates (low,high)').click()
    await expect(modal).toContainText('256/256')
    page.once('dialog', (d) => d.accept())
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(modal).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await modal.locator('code.filepath').innerText()
    execFileSync(process.execPath, [path.resolve('tests/recipe-world.mjs')], {
      cwd,
      timeout: 45000,
      env: { ...process.env, NODE_XPRATE: '1' },
    })
  } finally {
    await close()
  }
})

test('Woodcutting progression matches a successful chop in a private world', async ({}, info) => {
  test.setTimeout(160000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const file = path.join(root, 'scripts/skill_woodcutting/configs/trees.dbrow')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    const normal = modal.getByRole('row').filter({ hasText: 'normal_tree_table' })
    async function open() {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('woodcutting')
      await page.getByPlaceholder('Search woodcutting').fill('lighttree2')
      await page.locator('.asset[title^="normal_tree_table"]').click()
      await page.getByText('Edit definition').click()
      await expect(button('Progression')).toBeVisible()
    }
    await page.setViewportSize({ width: 1200, height: 900 })
    await open()
    await expect(normal.getByRole('cell', { name: '4', exact: true })).toBeVisible()
    await expect(normal).toContainText('25 XP')
    await field('Successful chops/hour').fill('120')
    await expect(normal).toContainText('2m')
    await field('Starting XP').fill('82.9')
    await expect(normal).toContainText('30s')
    await field('Starting XP').fill('83')
    await expect(normal).toContainText('Target reached')
    await field('Starting XP').fill('0')
    await button('jungle_tree_table').click()
    await expect(field('Required level')).toBeDisabled()
    await button('Source for oak_tree_table').click()
    await expect(field('Source')).toHaveValue(before)
    await button('Progression').click()
    await expect(field('Required level')).toHaveValue('15')
    await button('normal_tree_table').click()
    await expect(button('Review changes')).toBeDisabled()
    await field('Required level').fill('2')
    await expect(normal).toContainText('Locked')
    await button('Reset edits').click()
    await field('Reward (tenths of XP)').fill('-1')
    await expect(button('Review changes')).toBeDisabled()
    await field('Reward (tenths of XP)').fill('0')
    await expect(normal).toContainText('No XP')
    await field('Reward (tenths of XP)').fill('325')
    await expect(normal).toContainText('32.5 XP')
    await expect(normal).toContainText('1m 30s')
    await expect(button('oak_tree_table')).toBeDisabled()
    await modal.screenshot({ path: info.outputPath('training.png') })
    const after = before.replace('productexp,250', 'productexp,325')
    await button('Source').click()
    await expect(field('Source')).toHaveValue(after)
    await expect(field('Source')).not.toBeEditable()
    await button('Progression').click()
    await button('Review changes').click()
    await expect(modal.locator('.add')).toHaveText('+data=productexp,325')
    await button('Cancel').click()
    expect(read()).toBe(before)
    await expect(normal).toContainText('1m 30s')
    await button('Review changes').click()
    fs.writeFileSync(file, before + '// conflict')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    fs.writeFileSync(file, before)
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(read()).toBe(after)
    await page.setViewportSize({ width: 1000, height: 680 })
    await open()
    await expect(field('Reward (tenths of XP)')).toHaveValue('325')
    await modal.screenshot({ path: info.outputPath('compact.png') })
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(modal).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await modal.locator('code.filepath').innerText()
    execFileSync(
      process.execPath,
      [path.resolve('tests/progression-world.mjs'), JSON.stringify(thresholds)],
      {
        cwd,
        timeout: 45000,
        env: { ...process.env, NODE_XPRATE: '1' },
      },
    )
  } finally {
    await close()
  }
})

test('Spell effects swap a projectile and cast the saved Wind Strike in a private world', async ({}, info) => {
  test.setTimeout(150000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1200, height: 900 })
    const file = path.join(root, 'scripts/skill_combat/configs/magic/magic_combat_spells.dbrow')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    const after = before.replace('windstrike_travel', 'waterstrike_travel')
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true })
    const field = (name: string) => modal.getByLabel(name, { exact: true })
    async function open(symbol: string) {
      await expect(page.locator('.busy')).toHaveCount(0)
      await page.getByLabel('Asset category').selectOption('spell')
      await page.getByPlaceholder('Search spells').fill(symbol)
      await page
        .locator('.asset[title^="' + symbol + '"]')
        .first()
        .click()
      await page.getByText('Edit definition').click()
      await expect(button('Fields')).toBeVisible()
    }
    await open('magic_spell_enchant_level1')
    await expect(button('Effects')).toHaveCount(0)
    await expect(field('convertobj')).toHaveCount(3)
    await button('Close').click()
    await open('magic_spell_wind_strike')
    await expect(field('maxhit')).toHaveValue('2')
    await button('Effects').click()
    await expect(field('Projectile')).toHaveValue('windstrike_travel')
    await expect(modal).toContainText('Impact 86 (1720 ms)')
    await button('strike_travel').click()
    await expect(field('Handler source')).toHaveValue(/\[strike_travel\]/)
    await button('Back to Effects').click()
    await button('synth #175').click()
    await expect(field('Handler source')).toHaveValue(/175=wind_strike_all/)
    await button('Back to Effects').click()
    await field('Cast sequence').fill('absent')
    await expect(modal).toContainText('Missing animation')
    await expect(button('Review changes')).toBeDisabled()
    await field('Cast sequence').fill('human_caststrike')
    await field('Launch delay').fill('65536')
    await expect(button('Review changes')).toBeDisabled()
    await field('Launch delay').fill('51')
    await field('Base flight').fill('-4')
    await expect(modal).toContainText('Impact 87')
    await field('Base flight').fill('-5')
    await expect(button('Review changes')).toBeDisabled()
    await field('Target X').fill('6')
    await field('Target X').press('Tab')
    await expect(modal).toContainText('Impact 106')
    await button('Restart spell').click()
    await button('Play spell').click()
    await expect(field('Spell cycle')).not.toHaveValue('0')
    await button('Pause spell').click()
    await button('Source').click()
    await field('Source').fill(before.replace('43,31,51', '43,51'))
    await button('Effects').click()
    await expect(modal).toContainText('Unsupported')
    await expect(field('Projectile')).toHaveCount(0)
    await button('Source').click()
    await field('Source').fill(before)
    await button('Effects').click()
    const preview = () => field('Spell preview').evaluate((el) => (el as HTMLCanvasElement).toDataURL())
    await expect(field('Spell cycle')).toHaveValue('68')
    const wind = await preview()
    await field('Projectile').fill('waterstrike_travel')
    await expect.poll(async () => (await preview()) !== wind).toBe(true)
    await modal.screenshot({ path: info.outputPath('spell.png') })
    await button('Review changes').click()
    await expect(modal.locator('.add')).toHaveCount(1)
    await expect(modal.locator('.add')).toContainText(
      'data=spotanim_proj,waterstrike_travel,43,31,51,16,-5,64,10',
    )
    await button('Cancel').click()
    expect(read()).toBe(before)
    await button('Source').click()
    await expect(field('Source')).toHaveValue(after)
    await button('Review changes').click()
    fs.writeFileSync(file, before + '// conflict')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    fs.writeFileSync(file, before)
    await button('Save file').click()
    await expect(modal).toHaveCount(0)
    expect(read()).toBe(after)
    await page.setViewportSize({ width: 1000, height: 680 })
    await open('magic_spell_wind_strike')
    await button('Effects').click()
    await expect(field('Projectile')).toHaveValue('waterstrike_travel')
    const unarmed = await preview()
    await field('Staff').check()
    await expect.poll(async () => (await preview()) !== unarmed).toBe(true)
    await field('Splash').check()
    await field('Spell cycle').fill('90')
    await expect(modal).toContainText('Impact · 90')
    await expect(modal).toContainText('failedspell_impact')
    await modal.screenshot({ path: info.outputPath('splash.png') })
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(modal).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await modal.locator('code.filepath').innerText()
    execFileSync(process.execPath, [path.resolve('tests/spell-world.mjs')], { cwd, timeout: 45000 })
  } finally {
    await close()
  }
})

test('Dialogue previews both branches, reopens stable links and plays the saved conversation', async ({}, info) => {
  test.setTimeout(180000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    const file = 'scripts/general/scripts/seth_test.rs2'
    await page.getByLabel('Asset category').selectOption('files')
    await page.getByRole('button', { name: 'New script' }).click()
    await field('Filename').fill('seth_test')
    await dialog.getByLabel('Template').selectOption('dialogue')
    await dialog.getByLabel('Talk-to NPC').fill('gem_trader')
    await expect(dialog).toContainText('Duplicate handler')
    await dialog.getByLabel('Talk-to NPC').fill('seth')
    await button('Start editing').click()
    const greeting = 'Will you say "hello"?'
    await field('Speech 1').fill(greeting)
    await field('Destination 1').selectOption('')
    await expect(button('Apply changes')).toBeDisabled()
    await field('Destination 1').selectOption('seth_accept')
    await dialog.screenshot({ path: info.outputPath('dialogue.png') })
    await button('Preview').click()
    for (const [option, reply] of [
      ['Yes, please.', 'Thank you for helping!'],
      ['No, thanks.', 'Maybe another time.'],
    ]) {
      await expect(dialog.locator('.conversation')).toContainText(greeting)
      await button('Continue').click()
      await button(option).click()
      await expect(dialog.locator('ol')).toContainText(option)
      await button('Continue').click()
      await expect(dialog.locator('.conversation')).toContainText(reply)
      await button('Continue').click()
      await expect(dialog).toContainText('End of conversation')
      await button('Restart').click()
    }
    await button('Edit dialogue').click()
    await button('Apply changes').click()
    await button('Review changes').click()
    await expect(dialog).toContainText(greeting.replaceAll('"', '\\"'))
    await button('Save file').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 15000 })
    await page.getByPlaceholder('Search source files').fill('seth_test')
    await page.getByTitle(file, { exact: true }).click()
    await button('Dialogue').click()
    await expect(field('Destination 1')).toHaveValue('seth_accept')
    await expect(field('Destination 2')).toHaveValue('seth_decline')
    await expect(field('Speech 1')).toHaveValue(greeting)
    await page.setViewportSize({ width: 1000, height: 680 })
    await dialog.screenshot({ path: info.outputPath('compact.png') })
    await button('Add label').click()
    await button('Add speech').click()
    await field('Speech 1').fill('Ask later.')
    await expect(dialog.getByRole('alert')).toContainText('Unreachable label seth_reply')
    await dialog.getByText('Start · seth').click()
    await dialog.getByLabel('Then').selectOption('3')
    await field('Choice 3').fill('Later')
    await field('Destination 3').selectOption('seth_reply')
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await button('Reset').click()
    await expect(field('Choice 3')).toHaveCount(0)
    await field('Choice 1').fill('Test change')
    await button('Apply changes').click()
    await button('Review changes').click()
    await expect(dialog.locator('.add')).toHaveCount(1)
    fs.appendFileSync(path.join(root, file), '// external\n')
    await button('Save file').click()
    await expect(page.locator('.toast.error')).toBeVisible()
    await button('Cancel').click()
    await expect(field('Choice 1')).toHaveValue('Test change')
    await button('Review changes').click()
    await button('Discard changes').click()
    const trader = 'scripts/areas/area_alkharid/scripts/gem_trader.rs2'
    await page.getByPlaceholder('Search source files').fill('gem_trader.rs2')
    await page.getByTitle(trader, { exact: true }).click()
    await button('Dialogue').click()
    await expect(dialog.locator('.dialogueInspector pre')).toContainText('%crestquest')
    await button('Preview').click()
    await button('Continue').click()
    await button('Inspect locked script').click()
    await button('Line 3').click()
    await expect(field('Source')).toHaveValue(fs.readFileSync(path.join(root, trader), 'utf8'))
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    const login = path.join(root, 'scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('last_login_info;', 'mes("Dialogue test ready.");')
        .replace('[login,_]', '[login,_]\n%tutorial = ^tutorial_complete;\nqueue(test_dialogue, 0, 5);') +
        '\n[queue,test_dialogue]\nnpc_add(movecoord(coord, 0, 0, 1), seth, 100);\np_opnpc(1);\n',
    )
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(dialog).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const stage = await dialog.locator('code.filepath').innerText()
    const world = fork(path.resolve('tests/dialogue-world.mjs'), [], { cwd: stage })
    try {
      const messages: string[] = []
      world.on('message', (m) => {
        if (typeof m === 'object' && m && 'text' in m) messages.push(String(m.text))
      })
      const [address] = await once(world, 'message', { signal: AbortSignal.timeout(45000) })
      for (const accept of [true, false]) {
        messages.length = 0
        const user = accept ? 'sethyes' : 'sethno'
        const client = await openMutedClient(app, address, user)
        const canvas = client.locator('canvas#canvas')
        await client.waitForTimeout(4000)
        await canvas.click({ position: { x: 462, y: 291 } })
        await client.waitForTimeout(250)
        await client.keyboard.type(user, { delay: 30 })
        await client.keyboard.press('Tab')
        await client.keyboard.type('local', { delay: 30 })
        await canvas.click({ position: { x: 302, y: 321 } })
        async function clickAfter(text: string, y: number) {
          await expect.poll(() => messages.slice(-16), { timeout: 14000, message: text }).toContain(text)
          await client.waitForTimeout(650)
          await canvas.hover({ position: { x: 241, y } })
          await client.waitForTimeout(350)
          await canvas.screenshot({ path: info.outputPath(user + text.length + y + '.png') })
          messages.length = 0
          await canvas.click({ position: { x: 241, y } })
        }
        await clickAfter(greeting, 446)
        await clickAfter('Select an Option', accept ? 397 : 429)
        await clickAfter(accept ? 'Yes, please.' : 'No, thanks.', 446)
        await clickAfter(accept ? 'Thank you for helping!' : 'Maybe another time.', 446)
        await client.close()
      }
    } finally {
      if (world.exitCode === null && !world.signalCode) {
        const exited = once(world, 'exit')
        world.kill('SIGKILL')
        await exited
      }
    }
  } finally {
    await close()
  }
})

test('Quest designer reviews all registrations and delivers exactly once across logout', async ({}, info) => {
  test.setTimeout(210000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    await page.getByLabel('Asset category').selectOption('files')
    await page.getByRole('button', { name: 'New quest' }).click()
    await field('Quest title').fill('Fresh Baking')
    await field('Symbol').fill('fresh_baking')
    await field('Talk-to NPC').fill('cook')
    await expect(dialog).toContainText('already owns')
    await field('Talk-to NPC').fill('seth')
    await field('Requirement 1').fill('egg')
    await field('Requirement 1 quantity').fill('2')
    await button('+ Add item').click()
    await field('Requirement 2').fill('pot_flour')
    await button('Dialogue').click()
    await field('Acceptance').fill('Bring the eggs and flour.')
    await field('Successful delivery').fill('Enjoy the reward.')
    await button('Journal').click()
    await field('Journal description').fill('Bring eggs and flour to Seth.')
    await button('No, thanks.').click()
    await button('Talk again').click()
    await button('Yes, I will help.').click()
    await button('Talk again').click()
    await expect(dialog).toContainText('still need')
    await field('Test inventory').selectOption('full')
    await button('Talk again').click()
    await expect(dialog).toContainText('make room')
    await field('Test inventory').selectOption('ready')
    await button('Talk again').click()
    await button('Talk again').click()
    await expect(dialog).toContainText('Rewards claimed · 1')
    await button('Restart').click()
    await button('Delivery').click()
    await dialog.screenshot({ path: info.outputPath('quest.png') })
    await page.setViewportSize({ width: 1000, height: 680 })
    await button('Dialogue').click()
    await dialog.screenshot({ path: info.outputPath('dialogue.png') })
    await button('Review changes').click()
    await expect(dialog).toContainText('7 files')
    await expect(dialog).toContainText('scope=perm')
    await dialog.screenshot({ path: info.outputPath('review.png') })
    await button('Back to quest').click()
    await button('Journal').click()
    await dialog.getByRole('combobox', { name: 'Quest list' }).selectOption('dialogue')
    await button('Review changes').click()
    await expect(dialog).toContainText('3 files')
    await expect(dialog).not.toContainText('questlist:')
    await button('Back to quest').click()
    await dialog.getByRole('combobox', { name: 'Quest list' }).selectOption('journal')
    await button('Dialogue').click()
    await button('Review changes').click()
    const file = 'scripts/general/scripts/quest_fresh_baking.rs2'
    const pack = path.join(root, 'pack/varp.pack')
    const original = fs.readFileSync(pack, 'utf8')
    fs.writeFileSync(path.join(root, file), '// another editor')
    await button('Create quest').click()
    await expect(page.locator('.toast.error')).toContainText('already exists')
    expect(fs.readFileSync(pack, 'utf8')).toBe(original)
    expect(fs.readFileSync(path.join(root, file), 'utf8')).toBe('// another editor')
    fs.unlinkSync(path.join(root, file))
    await expect(field('Acceptance')).toHaveValue('Bring the eggs and flour.')
    await button('Review changes').click()
    await button('Create quest').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 15000 })
    await page.getByPlaceholder('Search source files').fill('quest_fresh_baking')
    await page.getByTitle(file, { exact: true }).click()
    await expect(field('Source')).toHaveValue(fs.readFileSync(path.join(root, file), 'utf8'))
    await button('Close').click()
    if (!fs.existsSync('dist/engine289.mjs')) return
    const login = path.join(root, 'scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('last_login_info;', 'mes("Ready.");')
        .replace('[login,_]', '[login,_]\n%tutorial = ^tutorial_complete;\nqueue(test_delivery, 0, 5);') +
        '\n[queue,test_delivery]\nnpc_add(movecoord(coord, 0, 0, 1), seth, 300);\np_opnpc(1);\n',
    )
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
    await expect(dialog).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const stage = await dialog.locator('code.filepath').innerText()
    const world = fork(path.resolve('tests/quest-world.mjs'), [], { cwd: stage })
    try {
      const [address] = await once(world, 'message', { signal: AbortSignal.timeout(45000) })
      const messages: string[] = []
      const colours: number[] = []
      let receive: ((state: unknown) => void) | undefined
      world.on('message', (m) => {
        if (typeof m !== 'object' || !m) return
        if ('text' in m) messages.push(String(m.text))
        if ('colour' in m) colours.push(Number(m.colour))
        if ('state' in m) receive?.(m.state)
      })
      function run(command: string) {
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('No state after ' + command)), 5000)
          receive = (state) => {
            clearTimeout(timeout)
            receive = undefined
            resolve(state)
          }
          world.send(command)
        })
      }
      async function enter() {
        const client = await openMutedClient(app, address, 'baker')
        const canvas = client.locator('canvas#canvas')
        await client.waitForTimeout(4000)
        await canvas.click({ position: { x: 462, y: 291 } })
        await client.waitForTimeout(250)
        await client.keyboard.type('baker', { delay: 30 })
        await client.keyboard.press('Tab')
        await client.keyboard.type('local', { delay: 30 })
        await canvas.click({ position: { x: 302, y: 321 } })
        return client
      }
      const client = await enter()
      await expect
        .poll(() => messages.slice(-20), { timeout: 15000 })
        .toContain('Will you help me with a delivery?')
      await run('continue')
      expect(messages).toContain('Select an Option')
      expect(await run('decline')).toEqual([0, 0, 0, 0])
      expect(messages).toContain('Maybe another time.')
      await run('continue')
      expect(await run('talk')).toEqual([0, 0, 0, 0])
      await run('continue')
      expect(await run('accept')).toEqual([1, 0, 0, 0])
      expect(messages).toContain('Bring the eggs and flour.')
      await run('continue')
      expect(await run('logout')).toEqual([1, 0, 0, 0])
      await expect.poll(() => run('state'), { timeout: 15000 }).toBe('offline')
      await client.close()
      messages.length = 0
      const resumed = await enter()
      await expect
        .poll(() => messages.slice(-20), { timeout: 15000 })
        .toContain('You still need a few things.')
      // 15-bit red at first login, yellow on acceptance and on login after saving.
      expect(colours).toEqual([0x7c00, 0x7fe0, 0x7fe0])
      expect(await run('journal')).toEqual([1, 0, 0, 0])
      expect(messages.join(' ')).toContain('2 x Egg')
      expect(await run('full')).toEqual([1, 2, 1, 0])
      expect(messages).toContain('Please make room for your reward first.')
      expect(await run('deliver')).toEqual([2, 0, 0, 100])
      expect(colours.at(-1)).toBe(0x03e0)
      expect(messages).toContain('Enjoy the reward.')
      expect(await run('talk')).toEqual([2, 0, 0, 100])
      expect(messages).toContain('Thanks again for helping me.')
      await run('journal')
      expect(messages.join(' ')).toContain('QUEST COMPLETE!')
      await resumed.close()
    } finally {
      if (world.exitCode === null && !world.signalCode) {
        const exited = once(world, 'exit')
        world.kill('SIGKILL')
        await exited
      }
    }
  } finally {
    await close()
  }
})

test('Gameplay tools review linked maps and run four designs in a private 289 world', async ({}, info) => {
  test.setTimeout(210000)
  const { app, close, map, root } = await launchStudio((file) => {
    const before = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(
      file,
      modify(
        before,
        [
          [18, 44],
          [16, 43],
        ].map(([x, z]) => ({
          kind: 'spawn',
          type: 'NPC',
          at: { x, z, level: 0 },
          id: 494,
          count: 1,
        })),
      ),
    )
  })
  try {
    const page = await app.firstWindow()
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    const click = async (name: string) => button(name).click()
    const openDesign = async (kind: string, name?: string) => {
      await page.getByRole('button', { name: 'Gameplay', exact: true }).click()
      await page.getByRole('button', { name: kind + (name ? '' : ' · Draft'), exact: true }).click()
      if (name) await field(kind + ' name').fill(name)
    }
    const tile = async (x: number, z: number, go = false) => {
      await field('World X').fill(String(x))
      await field('World Z').fill(String(z))
      await click(go ? 'Go' : 'Set tile')
    }
    const idle = async () => {
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
    }
    const review = async () => {
      await click('Review files')
      await idle()
      await expect(dialog.locator('.diff')).toBeVisible()
    }
    const save = async (kind: string) => {
      await click('Create ' + kind)
      await idle()
      await expect(dialog).toHaveCount(0)
    }
    const original = fs.readFileSync(map, 'utf8')
    await openDesign('Travel route', 'Swift')
    await field('Coins each way').fill('12')
    await field('Members only').check()
    await tile(3221, 3218, true)
    await click('View from above')
    await field('Gameplay map').click()
    await expect(button('Pick A · Travel NPC')).toContainText('3221, 3218')
    await tile(3222, 3218)
    await tile(3233, 3218)
    await tile(3232, 3218)
    await dialog.screenshot({ path: info.outputPath('travel.png') })
    await review()
    await expect(dialog).toContainText('pack/npc.pack')
    await expect(dialog).toContainText('inv_del(inv, coins, 12)')
    fs.appendFileSync(map, '\n')
    await click('Create travel route')
    await expect(page.locator('.toast.error')).toContainText('changed outside')
    expect(fs.existsSync(path.join(root, 'scripts/general/scripts/travel_swift.rs2'))).toBe(false)
    fs.writeFileSync(map, original)
    await expect(field('Coins each way')).toHaveValue('12')
    await review()
    await save('travel route')
    await openDesign('Custom skill', 'Surveying')
    await tile(3222, 3218)
    await click('Review files')
    await expect(page.locator('.toast.error')).toContainText('arrival tile')
    await expect(page.locator('.toast.error')).toContainText('travel_swift.rs2')
    await expect(button('Pick Landmark')).toContainText('3222, 3218')
    await click('Discard design')
    await openDesign('Travel route', 'West')
    for (const x of [3213, 3214, 3226, 3227]) await tile(x, 3237)
    await review()
    await save('travel route')

    await openDesign('NPC patrol', 'Bank')
    const spawn = dialog.getByRole('combobox', { name: /Stationary spawns/ })
    await expect(spawn.getByRole('option', { name: /cook · .*Conflicting handler/ })).toBeDisabled()
    await spawn.selectOption({
      label:
        'banker1 · 3218, 3244 · #' +
        readMap(fs.readFileSync(map, 'utf8')).spawns.find((s) => s.id === 494 && s.x === 18 && s.z === 44)!
          .line,
    })
    await tile(3220, 3244)
    await field('Wait 2').fill('2')
    await tile(3221, 3246)
    await click('Remove stop 3')
    await tile(3220, 3246)
    await field('At the last stop').selectOption('reverse')
    await field('At the last stop').selectOption('loop')
    await dialog.screenshot({ path: info.outputPath('patrol.png') })
    await review()
    await expect(dialog).toContainText('[ai_timer,patrol_bank]')
    await save('npc patrol')

    const before = fs.readFileSync(map, 'utf8')
    await openDesign('Cutscene', 'Castle')
    await tile(3220, 3225)
    await tile(3220, 3221)
    await tile(3222, 3227)
    await field('Duration (ticks)').fill('2')
    await field('Dialogue').fill('Hello!')
    await click('Add shot')
    await tile(3226, 3222)
    await tile(3223, 3229)
    await field('Delay (ticks)').last().fill('1')
    await field('Duration (ticks)').last().fill('3')
    await field('Dialogue').last().fill('Bye!')
    await click('Play preview')
    await expect(dialog.locator('.sceneLine')).toContainText('Hello!')
    await click('Pause preview')
    await click('Shot 2')
    await expect(dialog.locator('.sceneLine')).toContainText('Bye!')
    await dialog.screenshot({ path: info.outputPath('scene.png') })
    await click('Reset preview')
    await expect(dialog.locator('.sceneLine')).toHaveCount(0)
    await page.keyboard.press('Escape')
    expect(fs.readFileSync(map, 'utf8')).toEqual(before)
    await openDesign('Cutscene')
    await expect(field('Dialogue').last()).toHaveValue('Bye!')
    await review()
    await save('cutscene')

    await page.setViewportSize({ width: 1000, height: 680 })
    await openDesign('Checkpoint run', 'Sprint')
    expect((await dialog.boundingBox())!.width).toBeLessThan(1000)
    await field('Limit (ticks)').fill('20')
    await field('Completion message').fill('Well done!')
    for (const x of [3218, 3222, 3220, 3224, 3225]) await tile(x, 3228)
    await click('Move checkpoint 2 up')
    await expect(button('Pick Check 1')).toContainText('3220, 3228')
    await dialog.screenshot({ path: info.outputPath('course.png') })
    await review()
    await expect(dialog).toContainText('scope=temp')
    await dialog.screenshot({ path: info.outputPath('review.png') })
    await save('checkpoint run')
    // Install the island last to check the original berth and ID allocations
    // are still available alongside both independent crossings.
    await page.setViewportSize({ width: 1450, height: 900 })
    const search = page.getByLabel('Area, square or X, Z')
    await search.fill('m48_46')
    await search.press('Enter')
    await expect(page.locator('.status')).toContainText('m48_46')
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Generate Island', exact: true }).click()
    await click('Apply')
    await page.getByRole('button', { name: 'Review & save', exact: true }).click()
    await expect(dialog).toContainText('island_ferryman')
    await click('Save all changes')
    await idle()
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await idle()
    await expect(dialog).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await dialog.locator('code.filepath').innerText()
    execFileSync(process.execPath, [path.resolve('tests/gameplay-world.mjs')], { cwd, timeout: 45000 })
  } finally {
    await close()
  }
})

async function artSession() {
  const studio = await launchStudio()
  const { app, root } = studio
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const file = (name: string) => path.join(root, name)
  const read = (name: string) => fs.readFileSync(file(name), 'utf8')
  const modal = page.getByRole('dialog')
  const click = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  const field = (name: string) => modal.getByLabel(name, { exact: true })
  const action = (name: string) => page.getByRole('button', { name, exact: true }).click()
  async function open(name: string) {
    await action('Art')
    await page.locator('.dropdown').getByRole('button', { name, exact: true }).click()
  }
  async function pick(name: string, data: Uint8Array | string) {
    const input = path.join(path.dirname(root), name)
    fs.writeFileSync(input, data)
    await app.evaluate(({ dialog }, input) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [input] })
    }, input)
  }
  async function idle() {
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
    if (await page.locator('.toast.error').count())
      throw Error(await page.locator('.toast.error').innerText())
  }
  async function save(label = 'Save asset') {
    await click('Review changes')
    await idle()
    await click(label)
    await idle()
  }
  async function find(list: string, name: string, match?: RegExp) {
    await field('Search ' + list).fill(name)
    const buttons = modal.locator('.artListRows button')
    await (match ? buttons.filter({ hasText: match }) : buttons).first().click()
  }
  return { ...studio, page, file, read, modal, click, field, action, open, pick, idle, save, find, errors }
}

async function logInForArt(client: Page) {
  const canvas = client.locator('canvas#canvas')
  await client.waitForTimeout(4000)
  await canvas.click({ position: { x: 462, y: 291 } })
  await client.waitForTimeout(250)
  await client.keyboard.type('arttester', { delay: 30 })
  await client.keyboard.press('Tab')
  await client.keyboard.type('local', { delay: 30 })
  await canvas.click({ position: { x: 302, y: 321 } })
  return canvas
}

test('Art tools register a model, edit a mesh copy and animate an independent NPC in a 289 build', async ({}, info) => {
  test.setTimeout(200000)
  const {
    close,
    app,
    page,
    map,
    file,
    read,
    modal,
    click,
    field,
    action,
    open,
    pick,
    idle,
    save,
    find,
    errors,
  } = await artSession()
  try {
    await page.setViewportSize({ width: 1320, height: 860 })
    await open('Import model')
    await pick('practice_peak.obj', pyramid)
    await click('Choose OBJ')
    await expect(modal).toContainText('5 vertices · 6 faces')
    await modal.screenshot({ path: info.outputPath('pyramid.png') })
    await click('Review changes')
    await expect(modal).toContainText('models/practice_peak.ob2')
    await click('Cancel')
    expect(fs.existsSync(file('models/practice_peak.ob2'))).toBe(false)
    await save()
    const source = fs.readFileSync(file('models/practice_peak.ob2'))
    await action('Edit mesh')
    await field('Selected vertex').selectOption('4')
    await click('Move vertex · 8 units')
    await expect(modal).toContainText('Y 136')
    await click('Face')
    await field('Face HSL').fill('1042')
    await click('Recolor face')
    await field('Selected face').selectOption('1')
    await field('Face HSL').fill('17')
    await click('Recolor face')
    await click('Undo')
    await expect(field('Face HSL')).toHaveValue(String(editableMesh(source).faces[1].colour))
    await field('New asset symbol').fill('practice_spire')
    await modal.screenshot({ path: info.outputPath('mesh.png') })
    await save()
    const mesh = editableMesh(fs.readFileSync(file('models/practice_spire.ob2')))
    expect(mesh.vertices[4][1]).toBe(136)
    expect(mesh.faces[0].colour).toBe(1042)
    expect(mesh.faces[1].colour).toBe(editableMesh(source).faces[1].colour)
    expect(fs.readFileSync(file('models/practice_peak.ob2'))).toEqual(source)
    await action('Use in scenery copy')
    await find('scenery', 'crate', /· crate$/)
    await field('New symbol').fill('practice_scenery')
    await click('Source')
    await expect(field('Source')).toHaveValue(/model=practice_spire/)
    await save('Save file')
    const id = Number(read('pack/loc.pack').match(/^(\d+)=practice_scenery$/m)![1])
    await expect(page.locator('.identity')).toContainText('ID ' + id)
    await page.getByLabel('3D world').click()
    await page.keyboard.press('Control+s')
    await click('Save file')
    await idle()
    expect(readMap(fs.readFileSync(map, 'utf8')).locs.some((d) => d.id === id)).toBe(true)
    await open('Animation timeline')
    await expect(field('Preview actor')).toHaveValue('npc:chicken')
    await field('Highlight labels').selectOption('1')
    await expect(modal).toContainText('Edits affect the entire transform group')
    await click('Duplicate frame')
    await field('Frame delay').fill('0')
    await field('Frame delay').press('Enter')
    await field('Y').fill('-8')
    await field('Y').press('Enter')
    await expect(modal).toContainText('Delay 1 · 40 ms')
    await click('Move frame later')
    await click('Move frame earlier')
    await field('New asset symbol').fill('practice_peck')
    await modal.screenshot({ path: info.outputPath('timeline.png') })
    await save()
    const { frames } = readSet(fs.readFileSync(file('models/practice_peck.anim')))
    expect(frames).toHaveLength(3)
    expect(frames[1].delay).toBe(0)
    expect(frames[1].values[1][1]).toBe(-8)
    await action('Use in NPC copy')
    await find('NPCs', 'chicken', /· chicken$/)
    await expect(field('Idle')).toHaveValue('practice_peck')
    await field('New symbol').fill('practice_chicken')
    await save('Save file')
    const npcs = read('scripts/_unpack/225/all.npc')
    expect(npcs.split('[chicken]')[1].split('[')[0]).toContain('readyanim=chicken_ready')
    expect(npcs.split('[practice_chicken]')[1]).toContain('readyanim=practice_peck')
    await open('Sounds')
    await pick('practice_chirp.synth', pulse())
    await click('Import sound')
    await field('NPC symbol').fill('practice_chicken')
    await field('Sound parameter').selectOption('attack_sound')
    await field('Preview volume').fill('12')
    await page.evaluate(() => {
      const create = AudioContext.prototype.createBufferSource
      AudioContext.prototype.createBufferSource = function () {
        const source = create.call(this)
        Reflect.set(window, 'testAudition', source)
        return source
      }
    })
    await click('Audition')
    await expect(modal.getByRole('button', { name: 'Stop', exact: true })).toBeDisabled()
    expect(
      await page.evaluate(() => {
        const source = Reflect.get(window, 'testAudition') as AudioBufferSourceNode
        return source.buffer!.getChannelData(0).some((v) => Math.abs(v) > 0.1)
      }),
    ).toBe(true)
    await modal.screenshot({ path: info.outputPath('sound.png') })
    await save()
    await expect(modal).toContainText('synth/practice_chirp.synth')
    expect(read('scripts/_unpack/225/all.npc').split('[practice_chicken]')[1]).toContain(
      'param=attack_sound,practice_chirp',
    )
    const sound = read('pack/synth.pack').match(/^(\d+)=practice_chirp$/m)![1]
    expect(read('pack/synth.order').trimEnd().split('\n').at(-1)).toBe(sound)
    await click('Music')
    const bytes = silentMidi()
    for (const category of ['song', 'jingle']) {
      const symbol = 'practice_' + category
      await pick(symbol + '.mid', bytes)
      await click('Import MIDI')
      await field('Category').selectOption(category)
      await click('Review changes')
      await click('Cancel')
      const target = category + 's/' + symbol + '.mid'
      expect(fs.existsSync(file(target))).toBe(false)
      await save()
      await expect(modal.locator('.artMediaDetail')).toContainText(target)
      await expect(modal.locator('.artMediaDetail')).toContainText('0.50 s')
      expect(new Uint8Array(fs.readFileSync(file(target)))).toEqual(bytes)
    }
    await modal.screenshot({ path: info.outputPath('music.png') })
    await click('Audition')
    await click('Close')
    await expect
      .poll(() =>
        page.evaluate(() => (Reflect.get(window, 'testAudition') as AudioBufferSourceNode).context.state),
      )
      .toBe('closed')
    expect(errors).toEqual([])
    if (fs.existsSync('dist/engine289.mjs')) {
      await action('Build')
      await page.getByText('Compile project · 289').click()
      await idle()
      await expect(modal).toContainText('Verified 2136')
      const cache = new DiskCache(path.join(await modal.locator('code.filepath').innerText(), 'data/pack'))
      const sounds = jagFiles(cache.raw(0, 8))[0].data
      expect(sounds.readUInt16BE(sounds.length - pulse().length - 4)).toBe(+sound)
      expect(sounds.subarray(-pulse().length - 2, -2).equals(pulse())).toBe(true)
      for (const [archive, pack, asset] of [
        [1, 'model', 'models/practice_spire.ob2'],
        [2, 'animset', 'models/practice_peck.anim'],
        [3, 'midi', 'songs/practice_song.mid'],
        [3, 'midi', 'jingles/practice_jingle.mid'],
      ] as const) {
        const symbol = path.parse(asset).name
        const row = read('pack/' + pack + '.pack')
          .split(/\r?\n/)
          .find((r) => r.endsWith('=' + symbol))!
        const data = gunzipSync(cache.raw(archive, Number(row.split('=')[0])).subarray(0, -2))
        expect(data.equals(fs.readFileSync(file(asset)))).toBe(true)
      }
      await modal.getByText('Close', { exact: true }).click()
    }
    if (await page.locator('button.play').isDisabled()) return
    const login = 'scripts/login_logout/login.rs2'
    fs.writeFileSync(
      file(login),
      read(login)
        .replace('last_login_info;', 'mes("Art test ready.");')
        .replace('[login,_]', '[login,_]\n%tutorial = ^tutorial_complete;\nqueue(test_art_synth, 0, 6);') +
        '\n[queue,test_art_synth]\nnpc_add(movecoord(coord, 0, 0, 1), practice_chicken, 100);\nsound_synth(npc_param(attack_sound), 1, 0);\n',
    )
    const client = await playMuted(app, page)
    await client.evaluate(() => {
      // Observe the actual Web Audio buffer just before the muted output.
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        const buffer = this.buffer
        if (buffer?.length === 3969 && buffer.sampleRate === 22050) {
          const signal = buffer.getChannelData(0)
          const rises = signal.reduce((n, v, i) => n + Number(v > 0 && signal[i - 1] <= 0), 0)
          if (rises === 78 && signal.some((v) => v > 0.3)) Reflect.set(window, 'chirped', true)
        }
        return start.call(this, ...args)
      }
    })
    await logInForArt(client)
    await expect
      .poll(() => client.evaluate(() => Reflect.get(window, 'chirped')), { timeout: 21000 })
      .toBe(true)
  } finally {
    await close()
  }
})

test('Art tools preserve texture and sprite IDs, frame a sword and lay out the in-game shop', async ({}, info) => {
  test.setTimeout(180000)
  const { close, app, page, file, read, modal, click, field, action, open, pick, idle, save, find, errors } =
    await artSession()
  try {
    await page.setViewportSize({ width: 1260, height: 860 })
    const textures = read('pack/texture.pack'),
      order = read('pack/interface.order')
    await open('Paint texture')
    await expect(modal).toContainText('textures/planks.png')
    await click('Transparent')
    await field('Pixel editor').click({ position: { x: 1, y: 1 } })
    await click('Undo')
    await expect(modal.getByRole('button', { name: 'Review changes' })).toBeDisabled()
    await field('Pixel editor').click({ position: { x: 1, y: 1 } })
    await modal.screenshot({ path: info.outputPath('texture.png') })
    await save()
    expect(read('pack/texture.pack')).toBe(textures)
    expect((await Jimp.read(file('textures/planks.png'))).getPixelColor(0, 0)).toBe(0xff00ffff)
    await action('Paint texture')
    const pixels = field('Edited pixels')
    await expect(pixels).toBeVisible()
    expect(
      await pixels.evaluate((c: HTMLCanvasElement) => {
        const ctx = c.getContext('2d')!
        ctx.reset()
        c.dispatchEvent(new Event('contextrestored'))
        return [ctx.getImageData(0, 0, 1, 1).data[3], ctx.getImageData(10, 10, 1, 1).data[3]]
      }),
    ).toEqual([0, 255])
    await expect
      .poll(() =>
        field('3D texture preview').evaluate((c: HTMLCanvasElement) => {
          const ctx = c.getContext('2d')!
          ctx.reset()
          c.dispatchEvent(new Event('contextrestored'))
          return c.toDataURL().length
        }),
      )
      .toBeGreaterThan(3000)
    await click('Sprites')
    await find('sprites', 'magicon', /magicon\.png$/)
    await field('Sprite frame').selectOption('2')
    await expect(modal).toContainText('activegraphic=magicon,2')
    const sheet = 'sprites/magicon.png'
    const before = await Jimp.read(file(sheet))
    const image = new Jimp({ width: 20, height: 20, color: 0x553344ff })
    image.setPixelColor(0, 0, 0)
    await pick('symbol.png', await image.getBuffer('image/png'))
    await click('Replace frame with PNG')
    await idle()
    await click('Review changes')
    await expect(modal).toContainText('Other frames are unchanged')
    await modal.screenshot({ path: info.outputPath('sheet.png') })
    await click('Cancel')
    expect((await Jimp.read(file(sheet))).bitmap.data.equals(before.bitmap.data)).toBe(true)
    await save()
    await expect(field('Sprite frame')).toHaveValue('2')
    const after = await Jimp.read(file(sheet))
    image.setPixelColor(0xff00ffff, 0, 0)
    before.blit({ src: image, x: 40 % before.width, y: 20 * Math.floor(40 / before.width) })
    expect(after.bitmap.data.equals(before.bitmap.data)).toBe(true)
    await modal
      .locator('.artReferences button')
      .filter({ hasText: 'magic.if' })
      .filter({ hasText: 'activegraphic=magicon,2' })
      .first()
      .click()
    await expect(field('Preview active graphic')).toBeChecked()
    await expect(modal.locator('.interfaceFields')).toContainText('water_strike')
    const spritePixel = () =>
      field('Interface canvas').evaluate((el: HTMLCanvasElement) =>
        Array.from(el.getContext('2d')!.getImageData(59, 20, 1, 1).data),
      )
    await expect.poll(spritePixel).toEqual([0x55, 0x33, 0x44, 255])
    await modal.screenshot({ path: info.outputPath('active.png') })
    await field('Preview active graphic').uncheck()
    await expect.poll(spritePixel).not.toEqual([0x55, 0x33, 0x44, 255])
    await click('Close')
    await open('Inventory icons')
    const item = 'scripts/skill_combat/configs/melee/2hswords.obj',
      items = read(item)
    await find('items', 'bronze_2h_sword')
    await click('Edit icon values')
    const icon = field('After at 32 pixels')
    const bitmap = () => icon.evaluate((c: HTMLCanvasElement) => c.toDataURL())
    const initial = await bitmap()
    const bounds = (await field('After enlarged').boundingBox())!
    await page.mouse.move(bounds.x + 35, bounds.y + 35)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 55, bounds.y + 45, { steps: 3 })
    await page.mouse.up()
    await expect.poll(bitmap).not.toBe(initial)
    await click('Zoom in')
    await click('Reset icon framing')
    await expect.poll(bitmap).toBe(initial)
    await expect(modal.getByRole('button', { name: 'Review changes' })).toBeDisabled()
    await field('2dyan').fill('1420')
    await field('2dyan').press('Enter')
    await expect.poll(bitmap).not.toBe(initial)
    await click('Swap light and dark backgrounds')
    await modal.screenshot({ path: info.outputPath('inventory.png') })
    const adjusted = await bitmap()
    await save('Save file')
    expect(read(item)).toBe(items.replace('2dyan=1396', '2dyan=1420'))
    await open('Inventory icons')
    await find('items', 'bronze_2h_sword')
    await expect.poll(bitmap).toBe(adjusted)
    const expected = await icon.evaluate((c: HTMLCanvasElement) =>
      Array.from(c.getContext('2d')!.getImageData(0, 0, 32, 32).data),
    )
    await click('Close')
    const shop = 'scripts/shop/interfaces/shop_template.if',
      original = read(shop)
    const layout = async () => {
      await open('Interface layout')
      await find('interfaces', 'shop_template.if')
      await expect(modal.locator('.interfaceFields')).toContainText('com_0')
    }
    await layout()
    await field('Snap').selectOption('4')
    await field('Interface canvas').press('ArrowRight')
    await expect(field('X')).toHaveValue('16')
    await click('Undo layout')
    await expect(field('X')).toHaveValue('12')
    await field('Interface canvas').press('ArrowRight')
    await modal.screenshot({ path: info.outputPath('shop.png') })
    await click('Source')
    const moved = original.replace('x=12', 'x=16')
    await expect(field('Source')).toHaveValue(moved)
    await click('Layout')
    await save('Save file')
    expect(read(shop)).toBe(moved)
    expect(read('pack/interface.order')).toBe(order)
    await layout()
    await expect(field('X')).toHaveValue('16')
    await modal.getByTitle('com_1', { exact: true }).click()
    await expect(field('X')).toHaveValue('12')
    await field('Y').fill('92')
    await field('Y').press('Enter')
    page.once('dialog', (d) => d.accept())
    await click('Close')
    expect(read(shop)).toBe(moved)
    expect(errors).toEqual([])
    if (await page.locator('button.play').isDisabled()) return
    const login = 'scripts/login_logout/login.rs2'
    fs.writeFileSync(
      file(login),
      read(login)
        .replace('last_login_info;', 'mes("Art test ready.");')
        .replace(
          '[login,_]',
          '[login,_]\n%tutorial = ^tutorial_complete;\ninv_setslot(inv, 0, bronze_2h_sword, 1);\nqueue(test_art_shop, 0, 10);',
        ) + '\n[queue,test_art_shop]\nnpc_add(movecoord(coord, 0, 0, 1), zeke, 100);\np_opnpc(3);\n',
    )
    const client = await playMuted(app, page)
    const canvas = await logInForArt(client)
    // Match opaque icon pixels against slot zero. Client brightness varies slightly per launch.
    await expect
      .poll(
        () =>
          canvas.evaluate((el: HTMLCanvasElement, sample) => {
            const pixels = el.getContext('2d')!.getImageData(569, 213, 32, 32).data
            let n = 0,
              matches = 0
            for (let i = 0; i < pixels.length; i += 4)
              if (sample[i + 3]) {
                n++
                if ([0, 1, 2].every((k) => Math.abs(pixels[i + k] - sample[i + k]) < 12)) matches++
              }
            return matches / n
          }, expected),
        { timeout: 18000 },
      )
      .toBeGreaterThan(0.93)
      .catch(async (e) => {
        await canvas.screenshot({ path: info.outputPath('client-failure.png') })
        throw e
      })
    await canvas.screenshot({ path: info.outputPath('client-inventory.png') })
    // The shop replaces the scene with a large section of brown trade backing.
    await expect
      .poll(
        () =>
          canvas.evaluate((el: HTMLCanvasElement) => {
            const data = el.getContext('2d')!.getImageData(100, 190, 280, 80).data
            let n = 0
            for (let i = 0; i < data.length; i += 4)
              if (data[i] > 55 && data[i] < 90 && data[i] > data[i + 1] && data[i + 1] > data[i + 2]) n++
            return n / (data.length / 4)
          }),
        { timeout: 18000 },
      )
      .toBeGreaterThan(0.9)
    await canvas.screenshot({ path: info.outputPath('client-shop.png') })
  } finally {
    await close()
  }
})
