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

// Both supported clients draw the button labels into a 765 × 503 canvas.
// Wait for the white lettering, including on machines still loading the client.
export async function login(win: Page, user: string) {
  const canvas = win.locator('canvas#canvas')
  async function buttonReady(x: number, y: number) {
    await expect
      .poll(
        () =>
          canvas.evaluate(
            (el, { x, y }) => {
              const context = (el as HTMLCanvasElement).getContext('2d')!
              const pixels = context.getImageData(x - 60, y - 12, 120, 24).data
              return new Uint32Array(pixels.buffer).filter((p) => p === 0xffffffff).length
            },
            { x, y },
          ),
        { timeout: 20000 },
      )
      .toBeGreaterThan(60)
  }
  await buttonReady(462, 291)
  await canvas.click({ position: { x: 462, y: 291 } })
  await buttonReady(302, 321)
  await win.keyboard.type(user, { delay: 30 })
  await win.keyboard.press('Tab')
  await win.keyboard.type('local', { delay: 30 })
  await canvas.click({ position: { x: 302, y: 321 } })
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
        '--class=Codex',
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
