import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { launchStudio } from './desktop.ts'
import { placeBosses } from './boss-fixture.ts'

test('designs a dedicated boss and fights two independent instances in a compiled 289 world', async ({}, info) => {
  test.setTimeout(175000)
  const { app, close, root, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    await page.setViewportSize({ width: 1320, height: 860 })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const dialog = page.getByRole('dialog')
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const click = (name: string) => button(name).click()
    const open = async (draft = false) => {
      await page.getByRole('button', { name: 'Gameplay', exact: true }).click()
      await page
        .getByRole('button', { name: 'Boss encounter' + (draft ? ' · Draft' : ''), exact: true })
        .click()
    }
    const idle = async () => {
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 75000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
    }
    const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8')
    const base = read('scripts/_unpack/225/all.npc')
    const drops = read('scripts/drop tables/scripts/guard.rs2')
    await open()
    await field('Boss name').fill('Night Warden')
    await field('Base NPC').fill('guard2')
    await expect(dialog).toContainText('Conflicting handler')
    await expect(button('Review files')).toBeDisabled()
    await field('Base NPC').fill('guard1')
    await field('Melee cooldown (ticks)').fill('5')
    await field('Projectile').selectOption('steel_arrow')
    await expect(field('Ranged animation')).toHaveValue('human_bow')
    await field('Respawn ticks').fill('8')
    const message = 'No more "mercy"!'
    await field('Transition message').fill(message)
    await click('Keep draft')
    await open(true)
    await expect(field('Boss name')).toHaveValue('Night Warden')
    await click('At 50 HP')
    const life = dialog.locator('.bossLife')
    await expect(life).toContainText('Phase 1 · Melee')
    await expect(life).toContainText('50 / 100 HP')
    await click('Below · 49 HP')
    await expect(life).toContainText(message)
    await expect(life).toContainText('Phase 2 · Ranged')
    await field('Frame').press('ArrowRight')
    await dialog.screenshot({ path: info.outputPath('boss-ranged.png') })
    await click('Heal')
    await expect(life).toContainText('100 / 100 HP')
    await expect(life).toContainText('Phase 2 · Ranged')
    await click('Below · 49 HP')
    await expect(life).not.toContainText(message)
    await click('Defeat')
    await expect(life).toContainText('Defeated')
    await expect(button('Heal')).toBeDisabled()
    await click('Respawn')
    await expect(life).toContainText('Phase 1 · Melee')
    await page.setViewportSize({ width: 1040, height: 690 })
    await dialog.screenshot({ path: info.outputPath('boss-melee.png') })
    await click('Review files')
    await idle()
    await expect(dialog).toContainText('4 files')
    await expect(dialog).toContainText('[ai_queue3,_guard]')
    await expect(dialog).toContainText('steel_arrow_travel')
    await expect(dialog.locator('.diff')).toContainText('[ai_opplayer2,boss_night_warden]')
    await dialog.screenshot({ path: info.outputPath('boss-review.png') })
    await click('Create boss encounter')
    await idle()
    await expect(dialog).toHaveCount(0)
    expect(read('scripts/_unpack/225/all.npc')).toBe(base)
    expect(read('scripts/drop tables/scripts/guard.rs2')).toBe(drops)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    expect(read('scripts/general/configs/boss_night_warden.varn')).toContain('type=int')
    expect(errors).toEqual([])
    if (!fs.existsSync('dist/engine289.mjs')) return
    placeBosses(root)
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await idle()
    await expect(dialog).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await dialog.locator('code.filepath').innerText()
    const run = execFileSync(process.execPath, [path.resolve('tests/boss-world.mjs')], {
      cwd,
      timeout: 45000,
      encoding: 'utf8',
    })
    expect(run).toContain('Two wardens passed combat, rewards and respawn.')
  } finally {
    await close()
  }
})
