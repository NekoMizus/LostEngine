import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { launchStudio } from './desktop.ts'
import { readMap } from '../packages/formats/map.ts'
import { idMap } from '../packages/packer/build.ts'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
async function menu(page: Page, entry: string) {
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 30000 })
  await button(page, 'File').click()
  await page.locator('.dropdown').getByRole('button', { name: entry, exact: true }).click()
}
async function pick(app: ElectronApplication, ...paths: string[]) {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => {
      const next = paths.shift()
      return { canceled: !next, filePaths: next ? [next] : [] }
    }
  }, paths)
}
async function ready(page: Page) {
  await expect(page.locator('.status')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 20000 })
}
async function terrain(page: Page) {
  const search = page.getByLabel('Area, square or X, Z')
  await search.fill('3225, 3232')
  await search.press('Enter')
}
test('New project keeps the old workspace on failure and opens a remembered 3×3 ocean landscape', async ({}, info) => {
  const { app, root, map, before, restart, close } = await launchStudio()
  try {
    const parent = path.dirname(root)
    const page = await app.firstWindow()
    await ready(page)
    await page.setViewportSize({ width: 1000, height: 680 })
    await terrain(page)
    await page.getByLabel('Block movement').click()
    await menu(page, 'New project')
    await expect(page.locator('.modal.review')).toBeVisible()
    await button(page, 'Discard changes').click()
    await pick(app, '', root, parent)
    await menu(page, 'New project')
    await button(page, 'Choose template').click()
    await expect(button(page, 'Create project')).toBeDisabled()
    await button(page, 'Choose template').click()
    await expect(page.locator('.projectSummary')).toContainText('534 maps')
    fs.mkdirSync(path.join(parent, 'Occupied'))
    await page.getByLabel('Project name').fill('Occupied')
    await button(page, 'Choose parent').click()
    await button(page, 'Create project').click()
    await expect(page.locator('.toast.error')).toContainText('already exists')
    await expect(page.locator('.status')).toContainText('m50_50')
    await page.getByLabel('Project name').fill('New coast')
    await button(page, 'Create project').click()
    await button(page, 'Cancel creation').click()
    await expect(page.locator('.busy')).toHaveCount(0)
    expect(fs.readdirSync(parent).sort()).toEqual(['Content', 'Occupied'])
    await page.getByLabel('Preset', { exact: true }).selectOption('empty')
    await page.getByLabel('Layout', { exact: true }).selectOption('3')
    await page.getByLabel('Surroundings').selectOption('ocean')
    await page.getByLabel('Center square X').fill('40')
    await page.getByLabel('Starting tile X').fill('2600')
    await expect(page.locator('.landPreview')).toContainText('9 squares')
    if (await button(page, 'Dismiss').count()) await button(page, 'Dismiss').click()
    await page.screenshot({ path: info.outputPath('new-project.png') })
    await button(page, 'Create project').click()
    await expect(page.locator('.modal.newProject')).toHaveCount(0, { timeout: 30000 })
    await ready(page)
    await expect(page.locator('.status')).toContainText('m40_50')
    await expect(page.locator('.status')).toContainText('X 2600')
    await expect(page.locator('button.play')).toBeDisabled()
    await button(page, 'Map only · Check Play').click()
    await expect(page.locator('.problemsList')).toContainText('Respawn')
    await expect(page.locator('.problemsList')).toContainText('New player login')
    await page.screenshot({ path: info.outputPath('migration.png') })
    await page.keyboard.press('Escape')
    await button(page, 'Build').click()
    await button(page, 'Pack all maps').click()
    await expect(page.getByRole('dialog')).toContainText('36 streams')
    await page.keyboard.press('Escape')
    if (fs.existsSync('dist/engine289.mjs')) {
      await button(page, 'Build').click()
      await button(page, 'Compile project · 289').click()
      await expect(page.getByRole('dialog')).toContainText('Verified 36 map streams', { timeout: 30000 })
      await page.keyboard.press('Escape')
      await expect(page.locator('button.play')).toBeDisabled()
    }
    await page.getByLabel('Block movement').check()
    await page.locator('button.save').click()
    await button(page, 'Save file').click()
    await expect(page.locator('button.save')).toBeDisabled()
    const again = await restart(true)
    await ready(again)
    await expect(again.locator('.status')).toContainText('X 2600')
    await expect(again.getByLabel('Block movement')).toBeChecked()
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    expect(fs.existsSync(path.join(parent, 'New coast/.git'))).toBe(false)
  } finally {
    await close()
  }
})

test('Tab stays in the active script and review dialogs and Cancel retains the draft', async ({}, info) => {
  const { app, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await ready(page)
    await page.getByLabel('Asset category').selectOption('files')
    const opener = button(page, 'New script')
    await opener.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Filename').fill('focus_test')
    await button(page, 'Start editing').click()
    const source = dialog.getByLabel('Source', { exact: true })
    const draft = '// keep this unsaved text'
    await source.fill(draft)
    await page.keyboard.press('Shift+Tab')
    await expect(button(page, 'Change destination')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(button(page, 'Review changes')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Change destination')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Enter')
    await expect(dialog.locator('.diff')).toContainText(draft)
    await page.screenshot({ path: info.outputPath('script-review.png') })
    await button(page, 'Cancel').click()
    await expect(source).toHaveValue(draft)
    page.once('dialog', (d) => d.accept())
    await button(page, 'Close').click()
    await expect(opener).toBeFocused()
  } finally {
    await close()
  }
})

test('Closing immediately after undo to a clean map restores the redo cursor', async () => {
  const { app, close, restart, map, before } = await launchStudio()
  try {
    let page = await app.firstWindow()
    await ready(page)
    await page.getByTitle('Rotate right', { exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.studio.recovery())).toMatchObject({ undo: 1, redo: 0 })
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 0
    })
    const closed = app.waitForEvent('close', { timeout: 12000 })
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await closed
    page = await restart()
    await expect(page.locator('.recover')).toContainText('1 redo', { timeout: 15000 })
    await button(page, 'Resume').click()
    await expect(page.getByTitle('Redo (Ctrl Shift Z)')).toBeEnabled()
    await ready(page)
    await expect(page.locator('button.save')).toBeDisabled()
    await page.keyboard.press('Control+Shift+z')
    await expect(page.locator('button.save')).toBeEnabled()
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
  } finally {
    await close()
  }
})

test('Keep map draft flushes on normal close, resumes redo and detects external conflict on restart', async ({}, info) => {
  const { app, close, restart, map, before } = await launchStudio()
  try {
    let page = await app.firstWindow()
    await ready(page)
    await terrain(page)
    await page.getByLabel('Block movement').click()
    await page.getByLabel('Block movement').click()
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeEnabled()
    const closed = app.waitForEvent('close', { timeout: 12000 })
    await app.evaluate(({ BrowserWindow, dialog }) => {
      dialog.showMessageBoxSync = () => 2
      BrowserWindow.getAllWindows()[0].close()
    })
    await closed
    page = await restart()
    await expect(page.getByRole('dialog', { name: 'Recover map draft' })).toContainText('1 redo', {
      timeout: 15000,
    })
    await button(page, 'Inspect').click()
    await expect(page.locator('.diff')).toContainText('m50_50')
    await page.screenshot({ path: info.outputPath('recovery.png') })
    await button(page, 'Resume').click()
    await expect(page.getByLabel('Block movement')).toBeChecked()
    await page.keyboard.press('Control+Shift+z')
    await expect(page.getByLabel('Block movement')).not.toBeChecked()
    const recovery = () => page.evaluate(() => window.studio.recovery())
    await expect.poll(recovery).toBeUndefined()
    await page.keyboard.press('Control+z')
    await expect(page.getByLabel('Block movement')).toBeChecked()
    // Abrupt exit skips the close flush. Wait for the debounced checkpoint.
    await expect.poll(recovery).toMatchObject({ undo: 1, redo: 1, issues: [] })
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    fs.writeFileSync(map, before + '\n')
    page = await restart()
    await expect(page.locator('.recover')).toContainText('changed on disk', { timeout: 15000 })
    await expect(button(page, 'Resume')).toBeDisabled()
    await button(page, 'Inspect').click()
    await expect(page.locator('.recover .diff')).toHaveCount(2)
    page.once('dialog', (d) => d.accept())
    await button(page, 'Discard').click()
    await expect(page.locator('.recover')).toHaveCount(0)
    page = await restart()
    await ready(page)
    await expect(page.locator('.recover')).toHaveCount(0)
    expect(fs.readFileSync(map, 'utf8')).toBe(before + '\n')
  } finally {
    await close()
  }
})

test('Save history explains a dependent NPC spawn and lets the user restore in order', async ({}, info) => {
  const { app, root, close, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await ready(page)
    const id = Math.max(...idMap(root, 'npc').values()) + 1
    const file = 'scripts/skill_fishing/configs/fishing.npc'
    const original = fs.readFileSync(path.join(root, file), 'utf8')
    const symbol = 'history_npc'
    const after = before.replace('==== OBJ ====', '0 4 4: ' + id + '\n==== OBJ ====')
    await page.evaluate(
      async ({ file, id, original, symbol, before, after }) => {
        await window.studio.save({
          file,
          before: original,
          after: original + '\n[' + symbol + ']\nname=Example\n',
          allocate: { symbol, id },
        })
        // The creation must still be available after reversing the 20th save.
        const script = 'scripts/login_logout/login.rs2'
        let text = await window.studio.source(script)
        for (let i = 1; i <= 18; i++) {
          const update = text + '\n// Edit ' + i
          await window.studio.save({ file: script, before: text, after: update })
          text = update
        }
        await window.studio.save({ file: 'maps/m50_50.jm2', before, after })
      },
      { file, id, original, symbol, before, after },
    )
    await menu(page, 'Save history')
    const history = page.locator('.teamRail')
    const restore = button(page, 'Restore batch')
    await expect(history.getByRole('button')).toHaveCount(20)
    await history.getByText('pack/npc.pack').click()
    await expect(page.getByRole('alert')).toContainText('m50_50.jm2')
    await expect(page.getByRole('alert')).toContainText('NPC ID ' + id)
    await expect(page.getByRole('alert')).toContainText('3204, 3204 on plane 0')
    await expect(restore).toBeDisabled()
    await page.screenshot({ path: info.outputPath('dependent-restore.png') })
    expect(fs.readFileSync(map, 'utf8')).toBe(after)
    await history.getByText('maps/m50_50.jm2').click()
    await restore.click()
    await ready(page)
    await menu(page, 'Save history')
    await expect(history.getByRole('button')).toHaveCount(20)
    await history.getByText('pack/npc.pack').click()
    await restore.click()
    await ready(page)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    expect(fs.readFileSync(path.join(root, file), 'utf8')).toBe(original)
    expect(idMap(root, 'npc').has(symbol)).toBe(false)
  } finally {
    await close()
  }
})

test('Resume a linked island, save, restart and restore every touched Content file', async ({}, info) => {
  const { app, root, restart, close } = await launchStudio()
  const paths = [
    'maps/labels.txt',
    'maps/m48_46.jm2',
    'maps/m47_50.jm2',
    'pack/npc.pack',
    'scripts/skill_fishing/configs/fishing.npc',
    'scripts/areas/area_port_sarim/configs/port_sarim.npc',
    'scripts/areas/area_port_sarim/scripts/sailors.rs2',
  ]
  const read = () => paths.map((file) => fs.readFileSync(path.join(root, file)))
  const originals = read()
  try {
    let page = await app.firstWindow()
    await ready(page)
    const input = page.getByLabel('Area, square or X, Z')
    await input.fill('m48_46')
    await input.press('Enter')
    await expect(page.locator('.status')).toContainText('m48_46')
    await button(page, 'Edit').click()
    await button(page, 'Generate Island').click()
    await button(page, 'Apply').click()
    await expect(page.locator('button.save')).toBeEnabled()
    await expect
      .poll(() => page.evaluate(async () => (await window.studio.recovery())?.patches.length))
      .toBeGreaterThan(5)
    page = await restart()
    await expect(page.locator('.recover')).toBeVisible({ timeout: 15000 })
    await button(page, 'Resume').click()
    await expect(page.getByLabel('Jump to m47_50')).toBeVisible()
    expect(read()).toEqual(originals)
    await page.locator('button.save').click()
    await button(page, 'Save all changes').click()
    // The draft already shows the island label before the worker has saved it.
    await expect(page.locator('.modal.review')).toHaveCount(0, { timeout: 15000 })
    await ready(page)
    await expect(page.locator('.mapName')).toContainText('Codexia', { timeout: 15000 })
    expect(read().every((bytes, i) => !bytes.equals(originals[i]))).toBe(true)
    page = await restart()
    await ready(page)
    await menu(page, 'Save history')
    await expect(page.locator('.historyPath')).toHaveCount(paths.length)
    await expect(button(page, 'Restore batch')).toBeEnabled()
    await page.screenshot({ path: info.outputPath('history.png') })
    await button(page, 'Restore batch').click()
    await expect(page.locator('.modal.history')).toHaveCount(0)
    await ready(page)
    expect(read()).toEqual(originals)
    await menu(page, 'Save history')
    await expect(page.locator('.teamRail')).toContainText('Restored #')
    expect((await page.evaluate(() => window.studio.saveHistory())).length).toBe(2)
  } finally {
    await close()
  }
})

test('Shared edits combine incoming terrain, resolve stack conflicts and preserve a cancelled draft', async ({}, info) => {
  const { app, close, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await ready(page)
    await page.keyboard.press('r')
    await expect(page.locator('button.save')).toBeEnabled()
    const other = before
      .replace('0 26 32: u50', '0 26 32: u48')
      .replace('0 25 32: 1278 10 3', '0 25 32: 1278 10 2')
    fs.writeFileSync(map, other)
    await page.getByText('Changes on disk', { exact: false }).click()
    const conflict = page.locator('.mergeConflict')
    await expect(conflict).toHaveCount(1)
    await expect(conflict).toContainText('LOC · 3225, 3232')
    await expect(button(page, 'Save merged changes')).toBeDisabled()
    const incoming = page.getByText('Incoming map changes', { exact: false })
    await incoming.click()
    await expect(page.locator('details .diff')).toContainText('0 26 32: u48')
    await incoming.click()
    await expect(page.locator('details .diff')).toHaveCount(0)
    await button(page, 'Use local').click()
    await expect(page.locator('.diff')).toContainText('1278 10 2')
    await page.screenshot({ path: info.outputPath('merge.png') })
    await button(page, 'Cancel').click()
    await expect(page.locator('button.save')).toBeEnabled()
    expect(fs.readFileSync(map, 'utf8')).toBe(other)
    await page.locator('button.save').click()
    await button(page, 'Review merge').click()
    await button(page, 'Use incoming').click()
    await expect(button(page, 'Accept disk version')).toBeEnabled()
    fs.writeFileSync(map, other.replace('0 26 32: u48', '0 26 32: f1 u48'))
    await expect(page.locator('.teamNote')).toContainText('changed during review')
    await button(page, 'Restart review').click()
    await button(page, 'Use local').click()
    await button(page, 'Save merged changes').click()
    await expect(page.locator('.modal.shared')).toHaveCount(0)
    await ready(page)
    const saved = readMap(fs.readFileSync(map, 'utf8'))
    expect(saved.locs.find((l) => l.id === 1278 && l.x === 25 && l.z === 32)?.angle).toBe(0)
    expect(saved.land.get(26 * 64 + 32)).toMatchObject({ u: 48, flags: 1 })
    fs.writeFileSync(map, before)
    await page.getByText('Changes on disk', { exact: false }).click()
    await button(page, 'Reload project').click()
    await expect(page.locator('.shared')).toHaveCount(0)
    await ready(page)
    await expect(page.locator('.teamAlert')).toHaveCount(0)
  } finally {
    await close()
  }
})

test('Git Changes separates index, disk and editor drafts and jumps through review', async ({}, info) => {
  const { app, map, before, root, close } = await launchStudio((map) => {
    const cwd = path.dirname(path.dirname(path.dirname(map)))
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=project@example.invalid', ...args], {
        cwd,
      })
    const name = 'Content/maps/m50_50.jm2'
    git('init', '-qb', 'practice')
    fs.writeFileSync(
      path.join(cwd, '.gitignore'),
      'Content/*\n!Content/maps/\nContent/maps/*\n!Content/maps/m50_50.jm2\n!Content/maps/m51_50.jm2\n',
    )
    git('add', name)
    git('commit', '-qm', 'Original map')
    fs.appendFileSync(map, '\n')
    git('add', name)
    fs.appendFileSync(map, '\n')
  })
  try {
    const page = await app.firstWindow()
    await ready(page)
    const index = path.join(root, '../.git/index')
    const original = fs.readFileSync(index)
    await terrain(page)
    await page.getByLabel('Block movement').click()
    await menu(page, 'Git Changes')
    const modal = page.getByRole('dialog')
    await expect(modal).toContainText('Original map')
    for (const section of ['Staged', 'Unstaged', 'Untracked'])
      await expect(modal.getByLabel(section, { exact: true }).getByRole('button')).toHaveCount(1)
    await modal.getByLabel('Unstaged', { exact: true }).getByRole('button').click()
    await expect(modal.locator('.diff')).toContainText('m50_50')
    await page.screenshot({ path: info.outputPath('git.png') })
    await button(page, 'Open file').click()
    await expect(page.locator('.review')).toBeVisible()
    await button(page, 'Save file').click()
    await expect(page.locator('button.save')).toBeDisabled()
    await menu(page, 'Git Changes')
    await modal.getByLabel('Unstaged', { exact: true }).getByRole('button').click()
    await expect(modal.locator('.diff')).toContainText('0 25 32: h30 f1 u50')
    await modal.getByLabel('Untracked', { exact: true }).getByRole('button').click()
    await expect(modal.locator('.diff')).toContainText('==== MAP ====')
    await button(page, 'Open file').click()
    await expect(page.locator('.status')).toContainText('m51_50')
    expect(fs.readFileSync(index)).toEqual(original)
    expect(fs.readFileSync(map, 'utf8')).toBe(before.replace('0 25 32: h30 u50', '0 25 32: h30 f1 u50'))
  } finally {
    await close()
  }
})

test('NPC inspector edits one stat, preserves a draft across tabs and persists until disabled or removed', async ({}, info) => {
  const { app, restart, root, close } = await launchStudio()
  try {
    const file = path.join(root, 'scripts/areas/area_alkharid/configs/alkharid.npc')
    const read = () => fs.readFileSync(file, 'utf8')
    const before = read()
    let page = await app.firstWindow()
    await ready(page)
    const open = async () => {
      await page.getByLabel('Asset category').selectOption('npc')
      await page.getByPlaceholder('Search npcs').fill('al_kharid_warrior')
      await page.locator('[title^="al_kharid_warrior •"]').first().click()
      await page.getByText('Edit definition').click()
      await expect(page.locator('.npcMode')).toBeVisible()
    }
    const manifest = path.resolve('examples/extensions/npc-stats.json')
    await pick(app, manifest, manifest)
    await menu(page, 'Extensions')
    await button(page, 'Install extension').click()
    await expect(page.locator('.extensionEntry')).toContainText('NPC stats')
    await button(page, 'Install extension').click()
    await expect(page.locator('.toast.error')).toContainText('already installed')
    await button(page, 'Dismiss').click()
    await page.keyboard.press('Escape')
    await open()
    const layout = page.getByLabel('Inspector layout')
    await layout.selectOption('lostengine.npc-stats')
    const fields = page.locator('.extensionFields')
    await expect(fields).toContainText('Missing from this definition')
    const hitpoints = fields.getByLabel('hitpoints', { exact: true })
    await hitpoints.fill('5001')
    await expect(button(page, 'Review changes')).toBeDisabled()
    await hitpoints.fill('24')
    await button(page, 'Fields').click()
    await button(page, 'Source').click()
    await expect(page.getByLabel('Source', { exact: true })).toHaveValue(/hitpoints=24/)
    await layout.selectOption('lostengine.npc-stats')
    await expect(hitpoints).toHaveValue('24')
    await page.screenshot({ path: info.outputPath('stats.png') })
    await button(page, 'Review changes').click()
    await expect(page.locator('.diff .add')).toHaveCount(1)
    await expect(page.locator('.diff .del')).toHaveCount(1)
    await button(page, 'Save file').click()
    await expect(page.locator('.modal')).toHaveCount(0, { timeout: 15000 })
    await ready(page)
    expect(read()).toBe(
      before.replace(/(\[al_kharid_warrior\][\s\S]*?hitpoints=)19/, (_, prefix) => prefix + '24'),
    )
    page = await restart()
    await ready(page)
    await open()
    await page.getByLabel('Inspector layout').selectOption('lostengine.npc-stats')
    await expect(page.locator('.extensionFields').getByLabel('hitpoints')).toHaveValue('24')
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
    await menu(page, 'Extensions')
    await button(page, 'Disable').click()
    await expect(button(page, 'Enable')).toBeVisible()
    await page.screenshot({ path: info.outputPath('disabled.png') })
    await page.keyboard.press('Escape')
    await open()
    await expect(page.getByLabel('Inspector layout')).toHaveCount(0)
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
    await menu(page, 'Extensions')
    page.once('dialog', (d) => d.accept())
    await button(page, 'Remove').click()
    await expect(page.locator('.extensionEntry')).toHaveCount(0)
  } finally {
    await close()
  }
})

test('An item inspector addresses repeated parameter rows and numeric field names in the same source draft', async ({}, info) => {
  const { app, root, close } = await launchStudio()
  try {
    const file = path.join(root, 'scripts/skill_combat/configs/melee/2hswords.obj')
    const before = fs.readFileSync(file, 'utf8')
    const layout = path.join(path.dirname(root), 'equipment.json')
    fs.writeFileSync(
      layout,
      JSON.stringify({
        version: 1,
        id: 'practice.equipment',
        name: 'Equipment',
        target: 'obj',
        revisions: [289],
        groups: [{ name: 'Bonuses', fields: ['2dxof', 'param'].map((name) => ({ name, control: 'field' })) }],
      }),
    )
    const page = await app.firstWindow()
    await ready(page)
    await pick(app, layout)
    await menu(page, 'Extensions')
    await button(page, 'Install extension').click()
    await expect(page.locator('.extensionEntry')).toContainText('Equipment')
    await page.keyboard.press('Escape')
    await page.getByLabel('Asset category').selectOption('obj')
    await page.getByPlaceholder('Search items').fill('bronze_2h_sword')
    await page.getByTitle('bronze_2h_sword • 1307').click()
    await page.getByText('Edit definition').click()
    await page.getByLabel('Inspector layout').selectOption('practice.equipment')
    const fields = page.locator('.extensionFields')
    await expect(fields.getByLabel('2dxof')).toHaveValue('3')
    await expect(fields.getByLabel('param 1', { exact: true })).toHaveValue('stabattack,-4')
    await fields.getByLabel('param 2').fill('slashattack,12')
    await page.screenshot({ path: info.outputPath('equipment.png') })
    await button(page, 'Fields').click()
    await expect(page.getByRole('dialog').getByLabel('slashattack', { exact: true })).toHaveValue('12')
    await button(page, 'Review changes').click()
    await expect(page.locator('.diff .add')).toHaveCount(1)
    await expect(page.locator('.diff .del')).toHaveCount(1)
    await button(page, 'Save file').click()
    await ready(page)
    expect(fs.readFileSync(file, 'utf8')).toBe(before.replace('param=slashattack,9', 'param=slashattack,12'))
  } finally {
    await close()
  }
})

test('Copy landscape publishes all 534 maps, remembers the new folder and keeps template saves separate', async ({}, info) => {
  const { app, restart, close, root, map, before } = await launchStudio(undefined, 'welcome')
  try {
    const parent = path.dirname(root)
    const copy = path.join(parent, 'Practice')
    const output = path.join(copy, 'maps/m50_50.jm2')
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1000, height: 680 })
    await expect(page.getByRole('heading', { name: 'Open a LostCity project' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('welcome.png') })
    await pick(app, root, parent)
    await button(page, 'New project').click()
    await button(page, 'Choose template').click()
    await expect(page.locator('.projectSummary')).toContainText('534 maps')
    await page.getByLabel('Project name').fill('Practice')
    await button(page, 'Choose parent').click()
    await expect(page.getByLabel('Preset')).toHaveValue('copy')
    await page.screenshot({ path: info.outputPath('copy.png') })
    await button(page, 'Create project').click()
    await expect(page.locator('.modal.newProject')).toHaveCount(0, { timeout: 30000 })
    await ready(page)
    await expect(page.locator('.projectName')).toHaveAttribute('title', copy)
    expect(fs.readdirSync(path.join(copy, 'maps')).filter((n) => n.endsWith('.jm2'))).toHaveLength(534)
    expect(fs.readFileSync(output, 'utf8')).toBe(before)
    await terrain(page)
    await page.getByLabel('Block movement').click()
    await page.locator('button.save').click()
    await button(page, 'Save file').click()
    await expect(page.locator('button.save')).toBeDisabled()
    expect(fs.readFileSync(output, 'utf8')).not.toBe(before)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    const again = await restart(true)
    await ready(again)
    await expect(again.locator('.projectName')).toHaveAttribute('title', copy)
    await menu(again, 'Save history')
    await expect(again.locator('.historyPath')).toContainText('maps/m50_50.jm2')
    const edited = fs.readFileSync(output, 'utf8')
    await expect(button(again, 'Restore batch')).toBeEnabled()
    fs.writeFileSync(output, edited + '\n')
    await button(again, 'Restore batch').click()
    await expect(again.locator('.toast.error')).toContainText('changed outside')
    expect(fs.readFileSync(output, 'utf8')).toBe(edited + '\n')
    await button(again, 'Dismiss').click()
    await button(again, 'Refresh').click()
    await expect(again.locator('.history .teamError')).toContainText('changed outside')
    await expect(button(again, 'Restore batch')).toBeDisabled()
    fs.writeFileSync(output, edited)
    await button(again, 'Refresh').click()
    await expect(button(again, 'Restore batch')).toBeEnabled()
    await button(again, 'Restore batch').click()
    await expect(again.locator('.modal.history')).toHaveCount(0, { timeout: 15000 })
    await ready(again)
    expect(fs.readFileSync(output, 'utf8')).toBe(before)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
  } finally {
    await close()
  }
})
