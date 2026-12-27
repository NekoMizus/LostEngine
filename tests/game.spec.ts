import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { launchStudio, openMutedClient } from './desktop.ts'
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
        const canvas = win.locator('canvas#canvas')
        await win.waitForTimeout(4000)
        await canvas.click({ position: { x: 462, y: 291 } })
        await win.waitForTimeout(250)
        await win.keyboard.type('package', { delay: 30 })
        await win.keyboard.press('Tab')
        await win.keyboard.type('local', { delay: 30 })
        await canvas.click({ position: { x: 302, y: 321 } })
        await win.waitForTimeout(5500)
        if (!i) await win.screenshot({ path: info.outputPath('local-login.png') })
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
