import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const content = path.resolve(process.env.LOSTENGINE_CONTENT || '.ai/LostCity/Content')
export async function isMuted(app: ElectronApplication, page: Page) {
  const window = await app.browserWindow(page)
  return window.evaluate((win) => win.webContents.isAudioMuted())
}

export async function playMuted(app: ElectronApplication, page: Page) {
  const popup = app.waitForEvent('window', { timeout: 55000 }).catch(() => undefined)
  await page.getByRole('button', { name: 'Play muted' }).click()
  await expect(page.locator('.busy')).toHaveCount(0, { timeout: 55000 })
  if (await page.locator('.toast.error').count()) throw Error(await page.locator('.toast.error').innerText())
  const client = await popup
  if (!client) throw Error('No playtest window')
  await expect(client.locator('canvas#canvas')).toBeVisible()
  expect(await isMuted(app, client)).toBe(true)
  expect(await isMuted(app, page)).toBe(false)
  return client
}

export async function openMutedClient(app: ElectronApplication, address: string, partition: string) {
  expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  const popup = app.waitForEvent('window')
  await app.evaluate(
    async ({ BrowserWindow }, { url, partition }) => {
      const win = new BrowserWindow({
        width: 980,
        height: 720,
        webPreferences: { sandbox: true, partition },
      })
      win.webContents.setAudioMuted(true)
      await win.loadURL(url)
    },
    { url: address + '/rs2.cgi', partition },
  )
  const client = await popup
  await expect(client.locator('canvas#canvas')).toBeVisible()
  expect(await isMuted(app, client)).toBe(true)
  return client
}

export async function launchStudio(
  prepare?: (map: string) => void,
  start: 'content' | 'welcome' = 'content',
) {
  test.skip(!fs.existsSync(content), 'Requires local revision 289 Content')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lostengine-'))
  const root = path.join(tmp, 'LostCity/Content')
  fs.cpSync(content, root, { recursive: true, filter: (p) => !p.includes('/.git') })
  const map = path.join(root, 'maps', 'm50_50.jm2')
  prepare?.(map)
  const before = fs.readFileSync(map, 'utf8')
  const launch = (selected: string) =>
    electron.launch({
      args: [
        '--user-data-dir=' + tmp + '/user',
        '--disable-dev-shm-usage',
        '--enable-unsafe-swiftshader',
        '.',
      ],
      env: {
        ...process.env,
        LOSTENGINE_CONTENT: selected,
        TMPDIR: tmp,
        XDG_CONFIG_HOME: tmp + '/config',
        XDG_CACHE_HOME: tmp + '/cache',
      },
    })
  let app = await launch(start === 'welcome' ? path.join(tmp, 'missing') : root)
  async function stop() {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
  }
  async function restart(remember = false) {
    await stop()
    app = await launch(remember ? '' : root)
    return app.firstWindow()
  }
  async function close() {
    await stop()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return { app, close, restart, map, root, before }
}
