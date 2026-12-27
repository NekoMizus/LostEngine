import { play, stopPlay } from './playtest.ts'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { BuildResult } from '../../packages/packer/build.ts'
import type { Project } from '../../packages/core/api.ts'
app.setName('LostEngine')
app.whenReady().then(() => {
  const output = path.join(app.getPath('userData'), 'builds')
  fs.mkdirSync(output, { recursive: true })
  const worker = new Worker(path.join(__dirname, 'worker.cjs'), {
    workerData: { output, prefabs: path.join(app.getPath('userData'), 'prefabs.sqlite') },
  })
  let number = 0,
    failed = '',
    dirty = false,
    latest = '',
    opening = false
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  worker.on('message', ({ id, value, error }) => {
    const call = pending.get(id)
    if (error) call?.reject(Error(error))
    else call?.resolve(value)
    pending.delete(id)
  })
  worker.on('error', (e) => {
    failed = String(e)
    for (const call of pending.values()) call.reject(Error(failed))
    pending.clear()
  })
  function send(op: string, arg: unknown) {
    if (failed) throw Error(failed)
    return new Promise<unknown>((resolve, reject) => {
      const id = ++number
      pending.set(id, { resolve, reject })
      worker.postMessage({ op, arg, id })
    })
  }
  const window = new BrowserWindow({
    width: 1540,
    height: 975,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#15171b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  window.setMenu(null)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.on('close', (e) => {
    if (
      dirty &&
      dialog.showMessageBoxSync(window, {
        type: 'warning',
        message: 'Discard unsaved changes?',
        buttons: ['Keep editing', 'Discard'],
        defaultId: 0,
        cancelId: 0,
      }) === 0
    )
      e.preventDefault()
  })
  window.on('closed', () => {
    stopPlay()
    void worker.terminate()
  })
  const recent = path.join(app.getPath('userData'), 'last-project.txt')
  let revision: number | undefined
  let current =
    process.env.LOSTENGINE_CONTENT ||
    (fs.existsSync(recent) ? fs.readFileSync(recent, 'utf8') : path.resolve('.ai/LostCity/Content'))
  ipcMain.on('dirty', (e, v) => {
    if (e.sender === window.webContents) dirty = !!v
  })
  ipcMain.handle('studio', async (e, op, arg) => {
    if (e.senderFrame !== window.webContents.mainFrame || opening) throw Error('Project unavailable')
    if (op === 'open') {
      opening = true
      try {
        let root = current
        if (arg === 'choose') {
          const chosen = await dialog.showOpenDialog(window, {
            title: 'Open LostCity Content',
            properties: ['openDirectory'],
          })
          if (chosen.canceled) return null
          root = chosen.filePaths[0]
        } else if (!fs.existsSync(root)) return null
        const preferred = typeof arg === 'number' ? arg : arg === 'reload' ? revision : undefined
        const project = (await send('open', { root, revision: preferred })) as Project
        project.canCompile = project.revision === 289 && fs.existsSync(path.join(__dirname, 'engine289.mjs'))
        project.canPlay =
          project.canCompile &&
          ['data/config/private.pem', 'view/client.ejs', 'public/client'].every((file) =>
            fs.existsSync(path.resolve(__dirname, '../.ai/LostCity/Engine', file)),
          )
        current = project.root
        revision = project.revision
        if (arg === 'choose') fs.writeFileSync(recent, current)
        return project
      } finally {
        opening = false
      }
    }
    if (op === 'pickAsset') {
      if (revision !== 289 || !['obj', 'png', 'synth', 'midi'].includes(arg))
        throw Error('Unsupported import.')
      const ext = arg === 'midi' ? 'mid' : arg
      opening = true
      try {
        const chosen = await dialog.showOpenDialog(window, {
          title: 'Choose ' + arg.toUpperCase(),
          filters: [{ name: arg.toUpperCase(), extensions: [ext] }],
          properties: ['openFile'],
        })
        return chosen.canceled ? null : await send(op, [arg, chosen.filePaths[0]])
      } finally {
        opening = false
      }
    }
    if (op === 'cacheOpen') {
      if (arg === true && latest) return send(op, path.join(latest, 'data/pack'))
      const chosen = await dialog.showOpenDialog(window, {
        title: 'Open legacy or JS5 cache folder',
        properties: ['openDirectory'],
      })
      return chosen.canceled ? null : send(op, chosen.filePaths[0])
    }
    if (op === 'play') {
      const result = (await send('build', 'full')) as BuildResult
      latest = result.output!
      await play(latest, arg === true)
      return result
    }
    if (op === 'reveal') {
      if (latest) await shell.openPath(latest)
      return
    }
    const value = await send(op, arg)
    if (op === 'build') latest = (value as BuildResult).output!
    return value
  })
  window.loadFile(path.join(__dirname, 'ui/index.html'))
})
app.on('window-all-closed', () => app.quit())
