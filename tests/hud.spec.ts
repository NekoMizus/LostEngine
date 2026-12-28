import { expect, test, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { isMuted, launchStudio, login, playMuted } from './desktop.ts'
import { capabilities } from '../packages/packer/runtime.ts'
import { hudFile } from '../packages/formats/hud.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('A HUD draft can be kept or discarded after an external layout error without rewriting the file', async () => {
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 25000 })
    const file = path.join(root, hudFile)
    const dialog = page.getByRole('dialog')
    const click = (name: string) => button(page, name).click()
    await click('UI')
    await click('HUD Designer')
    await dialog.getByLabel('Orb name', { exact: true }).fill('New name')
    await click('Keep draft')
    fs.writeFileSync(file, '{')
    for (const choice of ['Keep draft', 'Discard design']) {
      await click('UI')
      await click('HUD Designer · Draft')
      await expect(dialog.getByRole('alert')).toContainText('hud.json')
      await click(choice)
      expect(fs.readFileSync(file, 'utf8')).toBe('{')
    }
    fs.writeFileSync(file, '{"version":1,"orbs":[]}')
    await click('UI')
    await click('HUD Designer')
    await expect(dialog).toContainText('No orbs')
    await click('Discard design')
  } finally {
    await close()
  }
})

async function idle(page: Page) {
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 80000 })
  if (await page.locator('.toast.error').count()) throw Error(await page.locator('.toast.error').innerText())
}

// Start after the tutorial so the normal controls and prayer tabs are available.
function loginFixture(folder: string) {
  const file = path.join(folder, 'scripts/login_logout/login.rs2')
  fs.writeFileSync(
    file,
    fs
      .readFileSync(file, 'utf8')
      .replace('[login,_]', '[login,_]\n%tutorial = ^tutorial_complete;\np_teleport(0_50_50_22_21);')
      .replace('last_login_info;', 'mes("Ready.");'),
  )
  fs.appendFileSync(file, '\n[proc,hud_fill_ward]\n%sa_energy = 1;\n%troll_freed_eadgar = ^true;\nreturn;\n')
}

async function exercise(client: Page, info: TestInfo) {
  const errors: string[] = []
  client.on('pageerror', (e) => errors.push(e.message))
  await login(client, 'hudtester')
  const orb = (name: string) => client.locator('#lost-hud [data-orb="' + name + '"]')
  await expect(orb('hp')).toHaveAttribute('data-value', '10', { timeout: 20000 })
  await expect(orb('run')).toHaveAttribute('aria-disabled', 'false')
  await client.screenshot({ path: info.outputPath('client.png') })
  // Keep the screenshot in memory and check that it includes pixels outside the native game drawing.
  expect(
    await client.evaluate(async () => {
      const link = document.querySelector<HTMLAnchorElement>('#screenshot')!
      link.addEventListener('click', (e) => e.preventDefault(), { once: true })
      link.click()
      const png = new Image()
      png.src = link.href
      await png.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 765
      canvas.height = 503
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(png, 0, 0)
      const game = document.querySelector<HTMLCanvasElement>('#canvas')!.getContext('2d')!
      const before = game.getImageData(548, 38, 28, 28).data
      return ctx.getImageData(548, 38, 28, 28).data.some((v, i) => v !== before[i])
    }),
  ).toBe(true)
  await orb('prayer').click({ button: 'right' })
  await client.keyboard.press('ArrowDown')
  await expect(button(client, 'Greet')).toBeFocused()
  await client.keyboard.press('Escape')
  await expect(button(client, 'Greet')).not.toBeVisible()
  await orb('prayer').click({ button: 'right' })
  const runBox = (await orb('run').boundingBox())!
  await client.mouse.click(runBox.x + runBox.width * 0.65, runBox.y + runBox.height / 2)
  await expect(button(client, 'Greet')).not.toBeVisible()
  const before = await orb('run').getAttribute('data-active')
  await orb('run').click()
  await expect(orb('run')).toHaveAttribute('data-active', String(before !== 'true'))
  await orb('prayer').click({ button: 'right' })
  await button(client, 'Set up quick prayers').click()
  await expect(button(client, 'Rock Skin')).toBeDisabled()
  await button(client, 'Thick Skin').click()
  await client.screenshot({ path: info.outputPath('prayers.png') })
  await button(client, 'Save quick prayers').click()
  await orb('prayer').click()
  await expect(orb('prayer')).toHaveAttribute('data-active', 'true')
  await orb('prayer').click()
  await expect(orb('prayer')).toHaveAttribute('data-active', 'false')
  await client.locator('#size').selectOption('auto')
  await client.locator('#fullscreen').click()
  await expect.poll(() => client.evaluate(() => document.fullscreenElement?.id)).toBe('game')
  await orb('prayer').click({ button: 'right' })
  await expect(button(client, 'Set left-click action')).toBeVisible()
  await client.screenshot({ path: info.outputPath('fullscreen.png') })
  await client.keyboard.press('Escape')
  await client.evaluate(async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
  })
  await expect.poll(() => client.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await orb('prayer').click({ button: 'right' })
  await button(client, 'Set left-click action').click()
  await button(client, 'Greet').click()
  await expect(orb('prayer')).toHaveAccessibleName(/Greet/)
  await orb('prayer').click()
  await expect(orb('prayer')).toHaveAttribute('data-active', 'false')
  await expect(client.locator('#lost-hud button.orb')).toHaveCount(5)
  const ward = client.locator('#lost-hud [data-orb^=orb_]')
  await expect(ward).toHaveAccessibleName(/Ward.*Toggle quick prayers/)
  await ward.click({ button: 'right' })
  await button(client, 'Set up quick prayers').click()
  await expect(button(client, 'Thick Skin')).toHaveAttribute('aria-pressed', 'false')
  await button(client, 'Cancel').click()
  await expect(ward).toHaveAttribute('data-value', '0')
  await ward.click({ button: 'right' })
  await button(client, 'Fill ward').click()
  await expect(ward).toHaveAttribute('data-value', '1')
  await expect(ward).toHaveAccessibleName(/Ward · 1 \/ 1 · Toggle quick prayers/)
  expect(
    await client.evaluate(
      () =>
        !!document
          .elementFromPoint(
            ...(() => {
              const box = document.querySelector('#canvas')!.getBoundingClientRect()
              return [box.x + (box.width * 648) / 765, box.y + (box.height * 84) / 503] as [number, number]
            })(),
          )
          ?.matches('#canvas'),
    ),
  ).toBe(true)
  expect(errors).toEqual([])
}

for (const revision of [289, 291])
  test('HUD designer previews, saves and plays working orbs · ' + revision, async ({}, info) => {
    const second = process.env.LOSTENGINE_TEST_CONTENT_291
    test.skip(revision === 291 && !second, 'Set LOSTENGINE_TEST_CONTENT_291 to test the 291 HUD.')
    test.setTimeout(210000)
    const { app, root, close } = await launchStudio((map) => loginFixture(path.resolve(map, '../..')))
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    let client: Page | undefined
    try {
      await page.setViewportSize({ width: 1360, height: 868 })
      page.setDefaultTimeout(12000)
      await expect(page.locator('.identity')).toContainText('1278', { timeout: 25000 })
      let folder = root
      if (revision === 291) {
        folder = path.join(path.dirname(root), 'Content291')
        fs.cpSync(second!, folder, { recursive: true, filter: (p) => !p.includes('/.git') })
        loginFixture(folder)
        await app.evaluate(({ dialog }, folder) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
        }, folder)
        await button(page, 'File').click()
        await button(page, 'Open Content folder').click()
        await expect(page.locator('.status')).toContainText('Legacy 291', { timeout: 25000 })
      }
      const pathToHud = path.join(folder, hudFile)
      const dialog = page.getByRole('dialog')
      const field = (name: string) => dialog.getByLabel(name, { exact: true })
      const click = (name: string) => button(page, name).click()
      const open = async (draft = false) => {
        await click('UI')
        await click(draft ? 'HUD Designer · Draft' : 'HUD Designer')
        await expect(dialog).toHaveAccessibleName('HUD Designer')
        await expect(field('Orb name')).toHaveValue('Hitpoints')
        await expect(button(page, 'Review files')).toBeEnabled()
      }
      await open()
      await page.screenshot({ path: info.outputPath('designer.png') })
      const hp = button(page, 'Move Hitpoints')
      const rect = (await hp.boundingBox())!
      await page.mouse.move(rect.x + rect.width * 0.7, rect.y + rect.height / 2)
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width * 0.7 + 22, rect.y + rect.height / 2 + 3, { steps: 4 })
      await page.mouse.up()
      await expect(field('Center X')).not.toHaveValue('46')
      await click('Undo HUD edit')
      await expect(field('Center X')).toHaveValue('46')
      await click('Redo HUD edit')
      await click('Snap to arc')
      const start = (await hp.boundingBox())!
      await page.mouse.move(start.x + start.width * 0.7, start.y + start.height / 2)
      await page.mouse.down()
      await page.mouse.move(start.x + start.width * 0.7 + 80, start.y + start.height / 2 - 10, { steps: 4 })
      await page.mouse.up()
      const x = Number(await field('Center X').inputValue()),
        y = Number(await field('Center Y').inputValue())
      expect(Math.abs(Math.hypot(x - 132, y - 84) - 92)).toBeLessThan(1)
      await click('Snap to arc')
      for (const [label, value] of [
        ['Center X', '124'],
        ['Center Y', '103'],
        ['Diameter', '33'],
      ]) {
        const box = field(label)
        await box.fill('')
        await box.pressSequentially(value)
        await box.press('Enter')
        await expect(box).toHaveValue(value)
      }
      await click('Reset layout')
      await click('Add orb')
      await field('Orb name').fill('Custom status')
      await field('Metric').selectOption('varp')
      await field('Metric symbol').selectOption('multiway')
      await expect(field('Maximum value')).toHaveValue('1')
      await field('Metric symbol').selectOption('sa_energy')
      await field('Maximum value').fill('1000')
      await click('Style')
      await field('Icon sheet').selectOption('prayeron')
      await click('Frame 2')
      await page.setViewportSize({ width: 1000, height: 680 })
      await dialog.screenshot({ path: info.outputPath('style.png') })
      await click('Duplicate orb')
      await click('Move orb up')
      await click('Delete orb')
      await click('Delete orb')
      await dialog.locator('.hudLayers button').filter({ hasText: 'Prayer' }).click()
      await click('Actions')
      await field('New action').selectOption('script')
      await field('Procedure name').fill('greeting')
      await click('Add action')
      await field('Action label 2').fill('Greet')
      await field('Players can change left-click').check()
      await field('Left-click action').selectOption('0')
      await click('Try clicks')
      const prayer = dialog.locator('[data-orb=prayer]')
      await expect(prayer).toHaveAccessibleName(/Right-click for options/)
      await prayer.click({ button: 'right' })
      await click('Set left-click action')
      await click('Greet')
      await expect(prayer).toHaveAccessibleName(/Greet/)
      await prayer.click()
      await expect(dialog).toContainText('Would call [proc,hud_greeting]')
      await prayer.click({ button: 'right' })
      await click('Set left-click action')
      await click('Restore designer default')
      await expect(prayer).toHaveAccessibleName(/Right-click for options/)
      await field('Left-click action').selectOption('1')
      await dialog.locator('[data-orb=prayer]').click({ button: 'right' })
      await dialog.screenshot({ path: info.outputPath('actions.png') })
      await page.keyboard.press('Escape')
      await expect(dialog).toBeVisible()
      await expect(button(page, 'Greet')).not.toBeVisible()
      await dialog.locator('[data-orb=prayer]').click({ button: 'right' })
      await click('Greet')
      await expect(dialog).toContainText('Would call [proc,hud_greeting]')
      await dialog.locator('[data-orb=prayer]').click({ button: 'right' })
      await click('Set up quick prayers')
      await click('Thick Skin')
      await click('Rock Skin')
      await expect(button(page, 'Thick Skin')).toHaveAttribute('aria-pressed', 'false')
      await click('Save quick prayers')
      await dialog.locator('[data-orb=prayer]').click()
      await expect(dialog.locator('[data-orb=prayer]')).toHaveAttribute('data-active', 'true')
      await click('Arrange')
      await click('Duplicate orb')
      await field('Orb name').fill('Ward')
      await click('Display')
      await field('Metric').selectOption('varbit')
      await field('Metric symbol').selectOption('troll_freed_eadgar')
      await expect(field('Maximum value')).toHaveValue('1')
      await field('Maximum').selectOption('varp')
      await field('Maximum symbol').selectOption('sa_energy')
      await click('Actions')
      await field('New action').selectOption('script')
      await field('HUD procedure').selectOption('hud_fill_ward')
      await click('Add action')
      await field('Action label 3').fill('Fill ward')
      await click('Keep draft')
      await open(true)
      await click('Review files')
      await idle(page)
      await expect(dialog).toContainText('scope=perm')
      await expect(dialog).toContainText('hud_greeting.rs2')
      await dialog.screenshot({ path: info.outputPath('review.png') })
      const caps = capabilities('dist', revision)
      if (caps.canPlay && revision === 289) {
        const popup = app.waitForEvent('window', { timeout: 80000 }).catch(() => undefined)
        await click('Play HUD draft')
        await idle(page)
        client = await popup
        if (!client) throw Error('No draft client.')
        expect(await isMuted(app, client)).toBe(true)
        await exercise(client, info)
        await client.close()
        expect(fs.existsSync(pathToHud)).toBe(false)
      }
      await click(revision === 289 ? 'Save & edit procedure' : 'Save HUD')
      await idle(page)
      if (revision === 289) {
        await expect(dialog.getByLabel('Source', { exact: true })).toHaveValue(/\[proc,hud_greeting\]/)
        await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
      }
      expect(JSON.parse(fs.readFileSync(pathToHud, 'utf8')).orbs).toHaveLength(5)
      await open()
      await dialog.locator('.hudLayers button').filter({ hasText: 'Ward' }).click()
      await expect(field('Metric symbol')).toHaveValue('troll_freed_eadgar')
      await expect(field('Maximum symbol')).toHaveValue('sa_energy')
      await dialog
        .locator('.hudLayers button')
        .filter({ hasText: /^Prayer/ })
        .click()
      await click('Actions')
      await expect(field('Action label 2')).toHaveValue('Greet')
      await click('Discard design')
      if (caps.canPlay) {
        if (revision === 291) {
          client = await playMuted(app, page)
          await exercise(client, info)
          await client.close()
        }
        await click('Build')
        await click('Compile project · ' + revision)
        await idle(page)
        const cwd = await dialog.locator('code.filepath').innerText()
        const log = execFileSync(process.execPath, [path.resolve('tests/hud-world.mjs'), String(revision)], {
          cwd,
          timeout: 45000,
          encoding: 'utf8',
        })
        expect(log).toContain('player preferences passed')
      }
      expect(errors).toEqual([])
    } catch (e) {
      console.log(errors)
      await page.screenshot({ path: info.outputPath('failed.png') }).catch(() => {})
      await client?.screenshot({ path: info.outputPath('failed-client.png') }).catch(() => {})
      throw e
    } finally {
      await close()
    }
  })
