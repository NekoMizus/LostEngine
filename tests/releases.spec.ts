import { unlockTestReleases } from './release-fixture.ts'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test, expect } from '@playwright/test'
import { launchStudio, login, openMutedClient } from './desktop.ts'
import { starterHud, hudFile, hudData } from '../packages/formats/hud.ts'
import { prerequisites } from '../packages/packer/inventory.ts'
import { readActive } from '../packages/packer/managed.ts'

test('Server releases stage two saved builds, guard the service and reverse activation', async ({}, info) => {
  test.setTimeout(240000)
  const { app, root, close } = await launchStudio()
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.status')).toBeVisible({ timeout: 20000 })
    test.skip(
      (await page.locator('button.play').isDisabled()) ||
        process.platform !== 'linux' ||
        process.arch !== 'x64',
      'Needs the local Linux 289 integration',
    )
    const parent = path.dirname(root)
    const [install, operator, players, releases] = ['game', 'operator', 'players', 'releases'].map((name) =>
      path.join(parent, name),
    )
    for (const file of prerequisites) {
      fs.mkdirSync(path.dirname(path.join(operator, file)), { recursive: true })
      fs.copyFileSync(path.join('.ai/LostCity/Engine', file), path.join(operator, file))
    }
    fs.mkdirSync(players)
    fs.mkdirSync(releases)
    const save = path.join(players, 'existing.sav')
    fs.writeFileSync(save, 'untouched')
    fs.writeFileSync(
      path.join(operator, 'server.json'),
      JSON.stringify({ revision: 289, members: true, players }),
    )
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths[0] })
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] })
      },
      [install, operator, releases],
    )
    const click = async (name: string | RegExp) => {
      await page.getByRole('button', { name, exact: true }).click()
      await expect(page.locator('.busy')).toHaveCount(0, { timeout: 75000 })
      const error = page.locator('.toast.error')
      if (await error.count()) throw Error(name + ' ' + (await error.innerText()))
    }
    await click('Build')
    await click('Export local game')
    await click('Export to new folder')
    await click('Done')
    await click('Build')
    await click('Server releases')
    await click('Choose runtime')
    await click('Choose operator')
    await click('Choose releases')
    await click('Review saved build')
    await expect(page.getByRole('dialog')).toContainText('Dry run')
    expect(fs.readdirSync(releases)).toEqual([])
    await click('Stage and test')
    await expect(page.getByRole('dialog')).toContainText('Loopback check passed')
    expect(readActive(releases)).toEqual({})
    await click('Activate release')
    const first = readActive(releases).active!
    expect(first).toHaveLength(64)
    const file = path.join(root, 'scripts/login_logout/login.rs2')
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8').replace('[login,_]', '[login,_]\nmes("Version two.");'),
    )
    const layout = { version: 1, orbs: [starterHud().orbs[0]] }
    fs.writeFileSync(path.join(root, hudFile), JSON.stringify(layout))
    await click('Review saved build')
    await expect(page.getByRole('dialog')).toContainText('script.dat')
    await expect(page.getByRole('dialog')).toContainText(hudData)
    await page.screenshot({ path: info.outputPath('release.png') })
    await click('Stage and test')
    expect(readActive(releases).active).toBe(first)
    await click('Activate release')
    const second = readActive(releases).active!
    expect(first).not.toBe(second)
    const server = spawn(
      process.execPath,
      [path.join(install, 'start.mjs'), operator, '--releases', releases],
      {
        cwd: parent,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    const exit = once(server, 'exit')
    let log = ''
    server.stdout.on('data', (data) => (log += data))
    server.stderr.on('data', (data) => (log += data))
    try {
      await expect.poll(() => log, { timeout: 20000 }).toContain('Open http://127.0.0.1:')
      expect(log).toContain('Active release ' + second)
      const client = await openMutedClient(app, log.match(/http:\/\/127\.0\.0\.1:\d+/)![0], 'managed-hud')
      await login(client, 'managedhud')
      await expect(client.locator('#lost-hud [data-orb=hp]')).toHaveAttribute('data-value', '10', {
        timeout: 20000,
      })
      await client.close()
      await page.getByRole('button', { name: /Roll back to/ }).click()
      await expect(page.locator('.toast.error')).toContainText('Stop the managed service')
      expect(readActive(releases).active).toBe(second)
      await click('Check releases')
      await expect(page.getByRole('button', { name: /Roll back to/ })).toBeDisabled()
      server.kill('SIGINT')
      await expect.poll(() => server.exitCode, { timeout: 20000 }).toBe(0)
    } finally {
      if (server.exitCode === null && !server.signalCode) server.kill('SIGKILL')
      await exit
    }
    await click('Check releases')
    await click(/Roll back to/)
    expect(readActive(releases)).toEqual({ active: first, previous: second })
    expect(fs.readFileSync(save, 'utf8')).toBe('untouched')
    expect(fs.readdirSync(releases)).toHaveLength(3)
  } finally {
    unlockTestReleases(path.join(path.dirname(root), 'releases'))
    await close()
  }
})
