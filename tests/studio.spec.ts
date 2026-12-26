import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const content = path.resolve(process.env.LOSTENGINE_CONTENT || '.ai/LostCity/Content')
test('Lumbridge → rotate → undo/redo → save → pack', async ({}, info) => {
  test.skip(!fs.existsSync(content), 'Requires local revision 289 Content')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lostengine-'))
  const root = path.join(tmp, 'LostCity/Content')
  fs.cpSync(content, root, { recursive: true, filter: (p) => !p.includes('/.git') })
  const map = path.join(root, 'maps', 'm50_50.jm2')
  const before = fs.readFileSync(map, 'utf8')
  const app = await electron.launch({
    args: ['--user-data-dir=' + tmp + '/user', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '.'],
    env: {
      ...process.env,
      LOSTENGINE_CONTENT: root,
      XDG_CONFIG_HOME: tmp + '/config',
      XDG_CACHE_HOME: tmp + '/cache',
    },
  })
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
      const popup = app.waitForEvent('window', { timeout: 55000 }).catch(() => undefined)
      await page.getByTitle('Playtest').click()
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 50000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
      const client = await popup
      if (!client) throw Error('No playtest window')
      await expect(client.locator('canvas#canvas')).toBeVisible()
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
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
