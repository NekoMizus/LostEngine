import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { launchStudio } from './desktop.ts'
import { readMap } from '../packages/formats/map.ts'

test('creates and trains a persistent custom skill from a single landmark review in 289', async ({}, info) => {
  test.setTimeout(175000)
  const { app, close, root, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    await page.setViewportSize({ width: 1320, height: 860 })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const dialog = page.getByRole('dialog')
    const button = (name: string) => dialog.getByRole('button', { name, exact: true })
    const field = (name: string) => dialog.getByLabel(name, { exact: true })
    const click = (name: string) => button(name).click()
    const open = async (draft = false) => {
      await page.getByRole('button', { name: 'Gameplay', exact: true }).click()
      await page
        .getByRole('button', { name: 'Custom skill' + (draft ? ' · Draft' : ''), exact: true })
        .click()
    }
    const idle = async () => {
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 75000 })
      if (await page.locator('.toast.error').count())
        throw Error(await page.locator('.toast.error').innerText())
    }
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    const original = read('scripts/minigames/game_agilityarena/configs/agilityarena.loc')
    await open()
    await expect(dialog).toContainText('native Skills tab stays unchanged')
    await expect(field('Custom skill name')).toHaveValue('Surveying')
    await expect(button('Review files')).toBeDisabled()
    await field('World X').fill('3221')
    await field('World Z').fill('3218')
    await click('Set tile')
    await field('Skill symbol').fill('../bad')
    await expect(button('Review files')).toBeDisabled()
    await field('Skill symbol').fill('surveying')
    await field('Level 4 XP').fill('20')
    await expect(button('Review files')).toBeDisabled()
    await field('Level 4 XP').fill('35')
    await click('Add level')
    await expect(field('Level 6 XP')).toHaveValue('65')
    await click('Remove last level')
    await field('Second action').fill('Progress')
    await expect(button('Review files')).toBeDisabled()
    await field('Second action').fill('Triangulate')
    await click('Keep draft')
    await open(true)
    await expect(button('Pick Landmark')).toContainText('3221, 3218')
    const preview = dialog.locator('.skillPreview')
    await expect(button('Triangulate +30')).toBeDisabled()
    await click('Survey +10')
    await expect(preview).toContainText('Level 2')
    await click('Survey +10')
    await expect(preview).toContainText('Level 3')
    await expect(button('Triangulate +30')).toBeEnabled()
    await dialog.screenshot({ path: info.outputPath('survey.png') })
    await click('Triangulate +30')
    await expect(preview).toContainText('Level 5')
    await expect(preview).toContainText('Maximum level reached')
    await expect(button('Survey +0')).toBeDisabled()
    await page.setViewportSize({ width: 1030, height: 680 })
    await field('Level 5 XP').scrollIntoViewIfNeeded()
    await dialog.screenshot({ path: info.outputPath('survey-levels.png') })
    await field('Preview level').selectOption('4')
    await expect(button('Triangulate +15')).toBeEnabled()
    await click('Reset preview')
    await expect(preview).toContainText('Level 1')
    await click('Review files')
    await idle()
    await expect(dialog).toContainText('6 files')
    await expect(dialog).toContainText('pack/varp.pack')
    await expect(dialog).toContainText('pack/loc.pack')
    await expect(dialog).toContainText('scope=perm')
    await expect(dialog.locator('.diff')).toContainText('[proc,skill_surveying_progress]')
    await dialog.screenshot({ path: info.outputPath('survey-review.png') })
    await click('Back to design')
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await click('Review files')
    await idle()
    await click('Create custom skill')
    await idle()
    await expect(dialog).toHaveCount(0)
    expect(read('scripts/minigames/game_agilityarena/configs/agilityarena.loc')).toBe(original)
    expect(readMap(fs.readFileSync(map, 'utf8')).locs.length).toBe(readMap(before).locs.length + 1)
    expect(read('scripts/general/configs/skill_surveying.varp')).toContain('[skill_surveying_xp]')
    expect(errors).toEqual([])
    if (!fs.existsSync('dist/engine289.mjs')) return
    await page.getByText('Build', { exact: true }).click()
    await page.getByText('Compile project · 289').click()
    await idle()
    await expect(dialog).toContainText('Verified 2136')
    if (await page.locator('button.play').isDisabled()) return
    const cwd = await dialog.locator('code.filepath').innerText()
    const run = execFileSync(process.execPath, [path.resolve('tests/skill-world.mjs')], {
      cwd,
      timeout: 45000,
      encoding: 'utf8',
    })
    expect(run).toContain('Surveying passed training, interruption, progress and login.')
  } finally {
    await close()
  }
})
