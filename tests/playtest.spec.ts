import { test, expect, type Page, type ElectronApplication } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fullBuild } from '../packages/packer/full.ts'
import type { PlayReply, PlayCommand } from '../packages/core/playtest.ts'
import { launchStudio, isMuted, openMutedClient } from './desktop.ts'

async function client(app: ElectronApplication, page: Page, launch: () => Promise<void>) {
  const popup = app.waitForEvent('window', { timeout: 60000 }).catch(() => undefined)
  await launch()
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 60000 })
  if (await page.locator('.toast.error').count()) throw Error(await page.locator('.toast.error').innerText())
  const win = await popup
  if (!win) throw Error('No test client')
  await expect(win.locator('canvas#canvas')).toBeVisible()
  expect(await isMuted(app, win)).toBe(true)
  expect(await win.evaluate(() => 'studio' in window)).toBe(false)
  return win
}
async function login(win: Page, user: string) {
  const canvas = win.locator('canvas#canvas')
  await win.waitForTimeout(4000)
  await canvas.click({ position: { x: 462, y: 291 } })
  await win.waitForTimeout(250)
  await win.keyboard.type(user, { delay: 30 })
  await win.keyboard.press('Tab')
  await win.keyboard.type('local', { delay: 30 })
  await canvas.click({ position: { x: 302, y: 321 } })
}
async function script(page: Page, file: string) {
  await page.getByLabel('Asset category').selectOption('files')
  await page.getByPlaceholder('Search source files').fill(path.basename(file))
  await page
    .locator('button.asset')
    .and(page.getByTitle(file, { exact: true }))
    .click()
  const source = page.getByLabel('Source', { exact: true })
  await expect(source).toBeFocused()
  return source
}
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const error = (page: Page) => page.locator('.toast.error')
function fixture(map: string) {
  const file = path.resolve(map, '../../scripts/login_logout/login.rs2')
  fs.writeFileSync(
    file,
    fs
      .readFileSync(file, 'utf8')
      .replace('[login,_]', '[login,_]\n%tutorial = ^tutorial_complete;')
      .replace('last_login_info;', 'mes("Ready.");'),
  )
}
test('Play draft isolates pending map and script edits, preserves undo and clears private stages', async ({}, info) => {
  test.setTimeout(180000)
  const { app, close, map, root, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    const tmp = await app.evaluate(({ app }) => app.getPath('temp'))
    const folder = fs.readdirSync(tmp).find((n) => n.startsWith('lostengine-play-'))!
    const temporary = path.join(tmp, folder)
    const stages = () => fs.readdirSync(temporary)
    await page.setViewportSize({ width: 1000, height: 680 })
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.status')).toContainText('X 3226')
    await page.screenshot({ path: info.outputPath('pending.png') })
    await click(page, 'Play muted')
    await expect(page.getByRole('dialog')).toContainText('Review changes')
    await click(page, 'Cancel')
    fs.writeFileSync(map, before + '\n')
    await click(page, 'Play draft')
    await expect(error(page)).toContainText('changed outside', { timeout: 30000 })
    fs.writeFileSync(map, before)
    const win = await client(app, page, () => click(page, 'Play draft'))
    expect(stages()).toHaveLength(1)
    const text = fs.readFileSync(path.join(temporary, stages()[0], 'content/maps/m50_50.jm2'), 'utf8')
    expect(text).toContain('0 26 32: 1278')
    expect(text).not.toContain('0 25 32: 1278')
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
    await expect(page.locator('.liveList')).toContainText('Cook', { timeout: 12000 })
    await page.getByLabel('Find player, NPC or index').fill('Cook')
    await page.locator('.liveList button').first().click()
    await click(page, 'Follow')
    await expect(page.locator('.liveDetail')).toContainText('First seen')
    await expect(page.locator('.liveDetail')).toContainText('Spawn · 3209, 3215')
    await expect(page.locator('.liveList button[aria-pressed=true]')).toContainText('Cook')
    await expect(page.getByRole('button', { name: 'Center', exact: true })).toBeEnabled()
    await page.screenshot({ path: info.outputPath('live.png') })
    await expect(page.locator('.status')).toContainText('X 3226')
    await click(page, 'Console')
    await expect(page.locator('.playPanel')).toContainText('controls are off')
    await expect(
      page.evaluate(() => window.studio.playControl(2, { kind: 'heal', player: 'p1-1' })),
    ).rejects.toThrow(/disabled/)
    await win.close()
    await expect(page.locator('.playPanel')).toHaveCount(0)
    await expect.poll(stages).toHaveLength(0)
    await page.keyboard.press('Control+z')
    await expect(page.locator('button.save')).toBeDisabled()
    await expect(page.locator('.status')).toContainText('X 3225')
    const rs = 'scripts/areas/area_lumbridge/scripts/cook.rs2'
    const editor = await script(page, rs)
    const bad = '[opnpc1,cook]\nthis_is_not_a_command;\n'
    await editor.fill(bad)
    await page.locator('.sourcePlay').getByText('Play draft').click()
    await expect(error(page)).toContainText('Draft 3', { timeout: 50000 })
    await expect(error(page)).toContainText('cook.rs2')
    await expect(editor).toHaveValue(bad)
    expect(fs.readFileSync(path.join(root, rs), 'utf8')).not.toBe(bad)
    expect(stages()).toHaveLength(0)
    await click(page, 'Review changes')
    await click(page, 'Discard changes')
    const saved = await client(app, page, () => click(page, 'Play muted'))
    await expect(page.locator('.playPanel')).toContainText('Saved build')
    const builds = await app.evaluate(({ app }) => app.getPath('userData'))
    const output = path.join(builds, 'builds')
    expect(
      fs.readFileSync(path.join(output, fs.readdirSync(output)[0], 'content/maps/m50_50.jm2'), 'utf8'),
    ).toBe(before)
    await saved.close()
  } finally {
    await close()
  }
})

test('Playtest tools share one world, validate console actions, restore a quest and reload saved scripts', async ({}, info) => {
  test.setTimeout(220000)
  const { app, close, root, map, before } = await launchStudio(fixture)
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    const rs = 'scripts/areas/area_lumbridge/scripts/cook.rs2'
    const file = path.join(root, rs)
    const old = fs.readFileSync(file, 'utf8')
    const panel = page.locator('.playPanel')
    await click(page, 'Playtest tools')
    await page.getByLabel('Enable test controls').check()
    await page.setViewportSize({ width: 1270, height: 810 })
    const first = await client(app, page, () => click(page, 'Start muted'))
    const second = await client(app, page, () => click(page, 'Add test client'))
    await expect(panel).toContainText('Clients 1, 2')
    expect(new URL(first.url()).origin).toEqual(new URL(second.url()).origin)
    await first.evaluate(() => localStorage.setItem('marker', 'first'))
    expect(await second.evaluate(() => localStorage.getItem('marker'))).toBeNull()
    await Promise.all([login(first, 'testone'), login(second, 'testtwo')])
    await click(page, 'Console')
    const participants = panel.getByLabel('Test player')
    await expect(participants).toContainText('Testone', { timeout: 18000 })
    await expect(participants).toContainText('Testtwo', { timeout: 18000 })
    const player = async (name: string) =>
      (await participants.locator('option').filter({ hasText: name }).getAttribute('value'))!
    const one = await player('Testone'),
      two = await player('Testtwo')
    await participants.selectOption(one)
    await click(page, 'Restore health')
    await expect(panel.locator('.testHistory')).toContainText('Health')
    await page.getByLabel('Quantity').fill('12')
    await click(page, 'Give item')
    await expect(panel.locator('.testHistory')).toContainText('+12 coins')
    await page.screenshot({ path: info.outputPath('console.png') })
    await page.getByLabel('Item symbol').fill('knife')
    await page.getByLabel('Quantity').fill('1000')
    await click(page, 'Give item')
    await expect(panel.getByRole('alert')).toContainText('Insufficient')
    await page.getByLabel('Quantity').fill('1')
    await click(page, 'Give item')
    await expect(panel.locator('.testHistory')).toContainText('1 knife · 1')
    await panel.getByRole('button', { name: /Teleport/ }).click()
    await expect(panel.getByRole('alert')).toContainText('blocked')
    const jump = page.getByLabel('Area, square or X, Z')
    await jump.fill('3222, 3221')
    await jump.press('Enter')
    await panel.getByRole('button', { name: /Teleport · 3222/ }).click()
    await expect(panel.locator('.testHistory')).toContainText('Teleported to 3222, 3221')
    await click(page, 'Entities')
    await panel.getByLabel('Find player, NPC or index').fill('Testone')
    await panel.locator('.liveList button').first().click()
    await expect(panel.locator('.liveDetail')).toContainText('3222, 3221')
    await click(page, 'Follow')
    await expect(panel.locator('.liveDetail')).toContainText('Following')
    await expect(panel.locator('.liveList button[aria-pressed=true]')).toContainText('Testone')
    await page.screenshot({ path: info.outputPath('track-player.png') })
    await click(page, 'Quest')
    await expect(panel.locator('.liveDetail')).toContainText('Unstarted → Active')
    await click(page, 'Apply stage')
    await expect(panel.locator('.liveDetail')).toContainText('Active → Active')
    await page.getByLabel('Proposed stage').selectOption('2')
    await page.screenshot({ path: info.outputPath('quest.png') })
    await click(page, 'Apply stage')
    await expect(panel.locator('.liveDetail')).toContainText('Completed → Completed')
    await expect(
      page.evaluate(
        (player) => window.studio.playControl(1, { kind: 'stage', player, expected: 0, value: 1 }),
        one,
      ),
    ).rejects.toThrow(/changed/)
    await participants.selectOption(two)
    await expect(panel.locator('.liveDetail')).toContainText('Unstarted → Completed')
    await participants.selectOption(one)
    await expect(panel.locator('.liveDetail')).toContainText('Completed → Completed')
    await click(page, 'Restore original')
    await expect(panel.locator('.liveDetail')).toContainText('Unstarted → Completed')
    await click(page, 'Console')
    const edit = await script(page, rs)
    await edit.fill(old.replace('What am I to do?', 'Dinner is ready!'))
    await click(page, 'Review changes')
    await click(page, 'Save file')
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 20000 })
    await click(page, 'Reload scripts')
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 50000 })
    if (await error(page).count()) throw Error(await error(page).innerText())
    await expect(panel).toContainText('Scripts v2')
    await expect(participants).toHaveValue(one)
    await expect(panel).toContainText('3222, 3221')
    await click(page, 'Give item')
    await expect(panel.locator('.testHistory')).toContainText('13 in inventory')
    fs.writeFileSync(file, old + '\nnot_a_command;\n')
    await click(page, 'Reload scripts')
    await expect(error(page)).toContainText('cook.rs2', { timeout: 50000 })
    await expect(panel).toContainText('Scripts v2')
    fs.writeFileSync(map, before + '\n')
    await click(page, 'Reload scripts')
    await expect(error(page)).toContainText('m50_50.jm2', { timeout: 20000 })
    await click(page, 'Dismiss')
    await first.close()
    await expect(panel).toContainText('Clients 2')
    await expect(participants).not.toContainText('Testone', { timeout: 10000 })
    await expect(
      page.evaluate((player) => window.studio.playControl(1, { kind: 'heal', player }), one),
    ).rejects.toThrow(/disconnected/)
    await participants.selectOption(two)
    await click(page, 'Restore health')
    await expect(panel.locator('.testHistory')).toContainText('Testtwo · Health')
    for (let i = 0; i < 3; i++) await client(app, page, () => click(page, 'Add test client'))
    await expect(panel.getByText('Add test client')).toBeDisabled()
    await expect(page.evaluate(() => window.studio.playControl(1, { kind: 'add' }))).rejects.toThrow(/four/)
    await click(page, 'Stop all')
    await expect.poll(() => app.windows().length).toBe(1)
    await expect(page.evaluate(() => window.studio.playControl(1, { kind: 'players' }))).rejects.toThrow(
      /stopped/,
    )
  } finally {
    await close()
  }
})

test('Debug script binds an NPC handler and steps into a procedure without repeating the reward', async ({}, info) => {
  test.setTimeout(150000)
  const file = 'scripts/general/scripts/test_break.rs2'
  const { app, close, root } = await launchStudio((map) => {
    fixture(map)
    const login = path.resolve(map, '../../scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('[login,_]', '[login,_]\ninv_clear(inv);\nqueue(test_break,0,5);') +
        '\n[queue,test_break]\nnpc_add(movecoord(coord, 0, 0, 1), seth, 100);\np_opnpc(1);\n',
    )
    fs.writeFileSync(
      path.resolve(map, '../../' + file),
      '[opnpc1,seth]\ndef_int $amount = 7;\n~test_give($amount, "apple");\n\n[proc,test_give](int $amount, string $fruit)\ninv_add(inv, coins, $amount);\nmes($fruit);\n',
    )
  })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    await click(page, 'Playtest tools')
    await page.getByLabel('Enable test controls').check()
    const editor = await script(page, file)
    const win = await client(app, page, () => click(page, 'Debug script'))
    await click(page, 'Breakpoint · 1')
    await expect(error(page)).toContainText('No instruction')
    await click(page, 'Dismiss')
    await editor.press('Control+Home')
    await editor.press('ArrowDown')
    await editor.press('ArrowDown')
    await click(page, 'Breakpoint · 3')
    await expect(page.getByText('Remove breakpoint · 3')).toBeVisible()
    await page.screenshot({ path: info.outputPath('breakpoint.png') })
    await login(win, 'trace')
    const stop = page.getByRole('dialog', { name: 'Paused RuneScript' })
    await expect(stop).toContainText('[opnpc1,seth]', { timeout: 19000 })
    await expect(stop.locator('pre.current')).toContainText('~test_give')
    await click(page, 'Step')
    await expect(stop.locator('pre.current')).toContainText('inv_add')
    await expect(stop).toContainText('int 0 = 7')
    await expect(stop).toContainText('string 0 = "apple"')
    await expect(stop).toContainText('[opnpc1,seth] · 3')
    await page.screenshot({ path: info.outputPath('paused.png') })
    await click(page, 'Continue')
    await expect(stop).toHaveCount(0)
    await click(page, 'Close')
    await click(page, 'Console')
    const player = page.getByLabel('Test player')
    await expect(player).toContainText('Trace')
    await player.selectOption({ index: 1 })
    await click(page, 'Give item')
    await expect(page.locator('.testHistory')).toContainText('8 in inventory')
    fs.appendFileSync(path.join(root, file), '// external edit\n')
    await script(page, file)
    await click(page, 'Breakpoint · 1')
    await expect(error(page)).toContainText('Source differs')
    await page.locator('.sourcePlay').getByText('Stop all').click()
    await expect.poll(() => app.windows().length).toBe(1)
  } finally {
    await close()
  }
})

test('Simulate compares warrior drafts with reproducible worker trials without writing Content', async ({}, info) => {
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1100, height: 780 })
    const file = path.join(root, 'scripts/areas/area_alkharid/configs/alkharid.npc')
    const before = fs.readFileSync(file)
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    await page.getByLabel('Asset category').selectOption('npc')
    await page.getByPlaceholder('Search npcs').fill('al_kharid_warrior')
    await page.locator('[title^="al_kharid_warrior •"]').first().click()
    await page.getByText('Edit definition').click()
    const modal = page.getByRole('dialog')
    const button = (name: string) => modal.getByRole('button', { name, exact: true }).click()
    await button('Combat')
    await modal.getByLabel('slashdefence', { exact: true }).fill('40')
    await button('Simulate')
    const gear = modal.getByLabel('Equipment', { exact: true })
    await gear.fill('bronze_sword')
    await button('Equip')
    await modal.getByLabel('Attack style').selectOption('2')
    const table = modal.getByRole('table')
    await expect(table.getByRole('row', { name: /Defense roll/ })).toContainText('1027')
    await expect(table.getByRole('row', { name: /Defense roll/ })).toContainText('1352')
    await button('Run trials')
    await expect(modal.locator('.trialPair')).toContainText('median')
    const results = await modal.locator('.trialPair').innerText()
    await modal.locator('.trialPair').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('simulate.png') })
    await button('bronze_sword')
    await expect(modal.getByLabel('Handler source')).toHaveValue(/\[bronze_sword\]/)
    await button('Back to simulation')
    await button('Run trials')
    await expect(modal.locator('.trialPair')).toHaveText(results, { useInnerText: true })
    await page.setViewportSize({ width: 1000, height: 680 })
    await button('Combat')
    await modal.getByLabel('hitpoints', { exact: true }).fill('5000')
    await button('Simulate')
    await expect(modal.getByLabel('Attack style')).toHaveValue('2')
    await modal.getByLabel('Trials', { exact: true }).fill('5000')
    await modal.getByLabel('NPC retaliates').uncheck()
    await button('Run trials')
    await button('Cancel trials')
    await expect(modal.locator('.trialPair')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('simulate-compact.png') })
    await button('Combat')
    await expect(modal.getByLabel('slashdefence', { exact: true })).toHaveValue('40')
    expect(fs.readFileSync(file).equals(before)).toBe(true)
  } finally {
    await close()
  }
})

test('Two connected players trade and keep their state through dialogue reload and quest changes', async () => {
  test.setTimeout(180000)
  const { app, root, close } = await launchStudio(fixture)
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    const stage = async () => (await fullBuild(root, path.dirname(root), 'dist', 289)).output!
    const base = await stage()
    const script = path.join(root, 'scripts/areas/area_lumbridge/scripts/cook.rs2')
    fs.writeFileSync(script, fs.readFileSync(script, 'utf8').replace('What am I to do?', 'Dinner is ready!'))
    const changed = await stage()
    const child = fork(path.resolve('tests/playtest-world.mjs'), [], {
      cwd: base,
      env: { ...process.env, LOSTENGINE_CONTROLS: '1' },
    })
    try {
      const [address] = await once(child, 'message', { signal: AbortSignal.timeout(45000) })
      let serial = 0
      async function ask<T>(body: object): Promise<T> {
        const id = ++serial
        const response = once(child, 'message', { signal: AbortSignal.timeout(10000) })
        child.send({ id, ...body })
        const [msg] = await response
        expect(msg.id).toBe(id)
        if (msg.error) throw Error(msg.error)
        return msg.reply
      }
      type Snapshot = { quest: number; xp: number[]; items: number[]; tile: number[] }
      const run = (fixture: string) =>
        ask<{ a: Snapshot; b: Snapshot; messages: string[]; combat?: { player: number[]; npc: number[] } }>({
          fixture,
        })
      const control = (command: PlayCommand | { kind: 'reload'; stage: string }) =>
        ask<PlayReply>({ command })
      const clients = [
        await openMutedClient(app, address, 'apple'),
        await openMutedClient(app, address, 'berry'),
      ]
      await Promise.all(clients.map((w, i) => login(w, i ? 'berry' : 'apple')))
      const players = async () => (await control({ kind: 'players' })).entities!
      await expect.poll(async () => (await players()).length, { timeout: 17000 }).toBe(2)
      const roster = await players()
      const [apple, berry] = ['Apple', 'Berry'].map((name) => roster.find((p) => p.name === name)!.handle)
      await run('ready')
      await run('damage')
      expect((await control({ kind: 'heal', player: apple })).message).toContain('10 / 10')
      await control({ kind: 'give', player: apple, item: 'knife', count: 28 })
      await expect(control({ kind: 'give', player: apple, item: 'egg', count: 1 })).rejects.toThrow(
        /Insufficient/,
      )
      expect((await run('inspect')).a.items).toEqual([0, 28, 0])
      await run('ready')
      await control({ kind: 'give', player: apple, item: 'egg', count: 1 })
      await control({ kind: 'give', player: berry, item: 'knife', count: 1 })
      const trade = await run('trade')
      expect(trade.a.items).toEqual([0, 1, 0])
      expect(trade.b.items).toEqual([1, 0, 0])
      const original = await run('talk')
      expect(original.messages).toContain('What am I to do?')
      await control({ kind: 'reload', stage: changed })
      const resume = await run('continue')
      expect(resume.messages).toContain("What's wrong?")
      const next = await run('talk')
      expect(next.messages).toContain('Dinner is ready!')
      expect(next.a).toEqual(original.a)
      expect(next.b).toEqual(original.b)
      const idx = path.join(changed, 'data/pack/server/script.idx')
      fs.truncateSync(idx, 4)
      await expect(control({ kind: 'reload', stage: changed })).rejects.toThrow(/Script table/)
      expect((await run('talk')).messages).toContain('Dinner is ready!')
      await control({ kind: 'stage', player: apple, expected: 0, value: 1 })
      expect((await run('talk')).messages.join(' ')).toContain('finding the ingredients')
      expect((await run('journal')).messages.join(' ')).toContain('birthday')
      await control({ kind: 'stage', player: apple, expected: 1, value: 2 })
      expect((await run('talk')).messages.join(' ')).toContain('adventuring')
      const done = await run('journal')
      expect(done.messages.join(' ')).toContain('delicious looking cake')
      expect(done.a).toEqual({ ...original.a, quest: 2 })
      expect(done.b).toEqual(original.b)
      await control({ kind: 'stage', player: apple, expected: 2, value: 'restore' })
      const reset = await run('journal')
      expect(reset.messages.join(' ')).toContain('start this quest')
      expect(reset.a).toEqual(original.a)
      expect((await run('rolls')).combat).toEqual({ player: [1876, 1848, 3], npc: [1184, 1027, 2] })
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit')
        child.kill('SIGKILL')
        await exit
      }
    }
  } finally {
    await close()
  }
})

test('Cancel and editor exit drain active draft compilers and remove their snapshots', async () => {
  const { app, close, map, before } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    const tmp = await app.evaluate(({ app }) => app.getPath('temp'))
    const folder = path.join(
      tmp,
      fs.readdirSync(tmp).find((n) => n.startsWith('lostengine-play-'))!,
    )
    await page.keyboard.press('ArrowRight')
    async function compiling() {
      await click(page, 'Play draft')
      // Created after copying and applying the checked snapshot, just before the compiler starts.
      await expect
        .poll(
          () =>
            fs.readdirSync(folder).some((dir) => fs.existsSync(path.join(folder, dir, 'data/raw/wordenc'))),
          { timeout: 18000, intervals: [50, 100, 150] },
        )
        .toBe(true)
    }
    await compiling()
    await click(page, 'Cancel playtest')
    await expect(error(page)).toContainText(/cancelled|aborted/i, { timeout: 20000 })
    await expect.poll(() => fs.readdirSync(folder)).toHaveLength(0)
    await expect(page.locator('button.save')).toBeEnabled()
    expect(app.windows()).toHaveLength(1)
    await compiling()
    const exit = app.waitForEvent('close', { timeout: 20000 })
    await app.evaluate(({ app, dialog }) => {
      dialog.showMessageBoxSync = () => 1
      setTimeout(() => app.quit(), 20)
    })
    await exit
    expect(fs.existsSync(folder)).toBe(false)
    expect(fs.readFileSync(map, 'utf8')).toBe(before)
  } finally {
    await close()
  }
})

test('Loop stops are distinct, time out safely and disconnect cleanly when paused', async () => {
  test.setTimeout(160000)
  const file = 'scripts/general/scripts/test_loop.rs2'
  const { app, close } = await launchStudio((map) => {
    fixture(map)
    const login = path.resolve(map, '../../scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace('[login,_]', '[login,_]\ninv_clear(inv);\nqueue(test_loop,0,3);'),
    )
    fs.writeFileSync(
      path.resolve(map, '../../' + file),
      '[queue,test_loop]\ndef_int $i = 0;\nwhile ($i < 2) {\n    inv_add(inv, coins, 1);\n    $i = add($i, 1);\n}\n',
    )
  })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.identity')).toContainText('1278', { timeout: 15000 })
    test.skip(await page.locator('button.play').isDisabled(), 'Requires Engine 289')
    const editor = await script(page, file)
    const start = async (user: string) => {
      const win = await client(app, page, () => click(page, 'Debug script'))
      await editor.press('Control+Home')
      for (let i = 0; i < 3; i++) await editor.press('ArrowDown')
      await click(page, 'Breakpoint · 4')
      await expect(page.getByText('Remove breakpoint · 4')).toBeVisible()
      await login(win, user)
      return win
    }
    const stop = page.getByRole('dialog', { name: 'Paused RuneScript' })
    const win = await start('looper')
    await expect(stop).toContainText('int 0 = 0', { timeout: 16000 })
    await click(page, 'Continue')
    await expect(stop).toContainText('int 0 = 1')
    await expect(stop).toHaveCount(0, { timeout: 12000 })
    await expect(page.locator('.sourcePlay')).toContainText('Auto-resumed')
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.studio.playControl(1, { kind: 'players' }))).entities?.length,
      )
      .toBe(1)
    await win.close()
    await expect(page.locator('.sourcePlay')).toContainText('Debug script')
    const again = await start('another')
    await expect(stop).toContainText('int 0 = 0', { timeout: 16000 })
    await again.close()
    await expect(stop).toHaveCount(0)
    await expect(page.locator('.sourcePlay')).toContainText('Debug script')
    await expect(
      page.evaluate(() => window.studio.playControl(2, { kind: 'continue', token: 1 })),
    ).rejects.toThrow(/stopped/)
  } finally {
    await close()
  }
})
