import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { launchStudio, login, openMutedClient } from './desktop.ts'
import { starterHud, hudData } from '../packages/formats/hud.ts'
import { verifyGame } from '../packages/packer/inventory.ts'

test('Export a saved game, sign in twice with a muted client and shut down cleanly', async ({}, info) => {
  test.setTimeout(160000)
  const { app, close, root } = await launchStudio((map) => {
    const login = path.resolve(map, '../../scripts/login_logout/login.rs2')
    fs.writeFileSync(
      login,
      fs
        .readFileSync(login, 'utf8')
        .replace(
          '[login,_]',
          `[login,_]
if (%tutorial < ^tutorial_complete) {
    %tutorial = ^tutorial_complete;
    p_teleport(0_50_50_22_21);
}`,
        )
        .replace('last_login_info;', 'mes("Local game ready.");'),
    )
  })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.status')).toBeVisible({ timeout: 20000 })
    test.skip(
      (await page.locator('button.play').isDisabled()) ||
        process.platform !== 'linux' ||
        process.arch !== 'x64',
      'Requires 289 client on Linux x64',
    )
    const target = path.join(path.dirname(root), 'Local game')
    const operator = path.resolve('.ai/LostCity/Engine')
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, target)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const design = starterHud()
    const prayer = design.orbs[1]
    prayer.selectable = true
    prayer.actions.push({ id: 10, label: 'Switch run mode', kind: 'run' })
    await page.evaluate(async (design) => {
      const review = await window.studio.previewHud({ base: null, design, starters: [] })
      await window.studio.saveHud(review.reviewId)
    }, design)
    await click('Build')
    await click('Export local game')
    await expect(page.locator('.busy')).toHaveCount(0, { timeout: 70000 })
    await expect(page.locator('.toast.error')).toHaveCount(0)
    await page.getByLabel('Filter export files').fill('server/maps')
    await expect(page.getByRole('dialog')).toContainText('data/pack/server/maps')
    await page.screenshot({ path: info.outputPath('game.png') })
    await click('Export to new folder')
    await expect(page.getByRole('dialog')).toContainText(target, { timeout: 15000 })
    const manifest = verifyGame(target)
    expect(manifest.files.map((e) => e.file)).toEqual(
      expect.arrayContaining([hudData, 'runtime/hud-player.js', 'runtime/hud.js']),
    )
    expect(
      manifest.files.every(
        ({ file }) => !/(?:\.pem|\.log|\.jm2|\.rs2|\.sav|^content\/|\.build\/|^public\/)/.test(file),
      ),
    ).toBe(true)
    const start = path.join(target, 'start.mjs')
    const options = { cwd: path.dirname(root), timeout: 15000, encoding: 'utf8' } as const
    const missing = spawnSync(process.execPath, [start, root], options)
    expect(missing.status).toBe(1)
    expect(missing.stderr).toContain('view/client.ejs')
    const save = path.join(target, 'players/main/package.sav')
    let elapsed = 0
    for (let i = 0; i < 2; i++) {
      const child = spawn(
        process.execPath,
        ['--import', path.resolve('tests/isolated-game.mjs'), start, operator],
        {
          cwd: options.cwd,
          env: { ...process.env, GAME_ROOT: target },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      const exit = once(child, 'exit')
      let log = ''
      child.stdout.on('data', (chunk) => (log += chunk))
      child.stderr.on('data', (chunk) => (log += chunk))
      try {
        await expect
          .poll(() => (child.exitCode === null ? log : 'Exited: ' + log), { timeout: 30000 })
          .toContain('Open http://127.0.0.1:')
        expect(log).toContain('Loading game map')
        const win = await openMutedClient(app, log.match(/http:\/\/127\.0\.0\.1:\d+/)![0], 'export' + i)
        await login(win, 'package')
        const orb = win.locator('#lost-hud [data-orb=prayer]')
        await expect(orb).toHaveAttribute('aria-disabled', 'false', { timeout: 20000 })
        await expect(orb).toHaveAttribute('data-primary', i ? '10' : '1')
        await orb.click({ button: 'right' })
        await win.getByText('Set up quick prayers', { exact: true }).click()
        const thick = win.getByRole('button', { name: 'Thick Skin' })
        await expect(thick).toHaveAttribute('aria-pressed', String(!!i))
        if (!i) {
          await thick.click()
          await win.getByText('Save quick prayers', { exact: true }).click()
          await orb.click({ button: 'right' })
          await win.getByText('Set left-click action', { exact: true }).click()
          await win.getByText('Switch run mode', { exact: true }).click()
          await expect(orb).toHaveAttribute('data-primary', '10')
        } else await win.getByText('Cancel', { exact: true }).click()
        // Let the world accrue a few ticks in each session before shutdown.
        await win.waitForTimeout(2000)
        await win.screenshot({ path: info.outputPath(i ? 'local-relogin.png' : 'local-login.png') })
        child.kill('SIGINT')
        await expect.poll(() => child.exitCode, { timeout: 20000 }).toBe(0)
        await win.close()
        expect(log).toContain('Server shutdown complete')
        const bytes = fs.readFileSync(save)
        expect([bytes.readUInt16BE(4), bytes.readUInt16BE(6)]).toEqual([3222, 3221])
        expect(bytes.readUInt32BE(24)).toBeGreaterThan(elapsed)
        elapsed = bytes.readUInt32BE(24)
        expect(verifyGame(target)).toEqual(manifest)
      } finally {
        if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
        await exit
      }
    }
    fs.appendFileSync(path.join(target, 'data/pack/server/maps'), '!')
    const corrupt = spawnSync(process.execPath, [start, operator], options)
    expect(corrupt.status).toBe(1)
    expect(corrupt.stderr).toContain('checksum mismatch')
  } finally {
    await close()
  }
})
