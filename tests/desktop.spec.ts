import { spawnSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { launchStudio } from './desktop.ts'

test('desktop tests use the Codex window class on X11', async () => {
  test.skip(
    process.platform !== 'linux' || !process.env.DISPLAY || !!process.env.WAYLAND_DISPLAY,
    'Requires X11',
  )
  const { app, close } = await launchStudio()
  try {
    const window = await app.browserWindow(await app.firstWindow())
    const id = await window.evaluate((win) => win.getNativeWindowHandle().readUInt32LE())
    const result = spawnSync('xprop', ['-id', String(id), 'WM_CLASS'], { encoding: 'utf8' })
    if (result.error && 'code' in result.error) test.skip(result.error.code === 'ENOENT', 'Requires xprop')
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toMatch(/, "Codex"$/)
  } finally {
    await close()
  }
})
