import { capabilities } from '../../packages/packer/runtime.ts'
import { Playtests } from './playtest.ts'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { BuildResult } from '../../packages/packer/build.ts'
import type { Project } from '../../packages/core/api.ts'
import type { Template } from '../../packages/core/landscape.ts'
app.setName('LostEngine')
if (process.platform === 'linux') {
  const windowClass = app.commandLine.getSwitchValue('class')
  if (windowClass) app.setDesktopName(windowClass)
}
app.whenReady().then(() => {
  const output = path.join(app.getPath('userData'), 'builds')
  const temporary = fs.mkdtempSync(path.join(app.getPath('temp'), 'lostengine-play-'))
  fs.mkdirSync(output, { recursive: true })
  const worker = new Worker(path.join(__dirname, 'worker.cjs'), {
    workerData: {
      output,
      temporary,
      userData: app.getPath('userData'),
      prefabs: path.join(app.getPath('userData'), 'prefabs.sqlite'),
    },
  })
  let number = 0,
    failed = '',
    dirty = false,
    mapDraft = false,
    closing = false,
    latest = '',
    opening = false
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let libraryJob: AbortController | undefined
  let scan: AbortController | undefined
  let cacheJob: AbortController | undefined
  worker.on('message', ({ id, value, error, changes, progress, library }) => {
    if (library) {
      if (!window.isDestroyed()) window.webContents.send('library', library)
      return
    }
    if (progress) {
      if (!window.isDestroyed()) window.webContents.send('scan', progress)
      return
    }
    if (changes) {
      if (!window.isDestroyed()) window.webContents.send('changes', changes)
      return
    }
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
  function send(op: string, arg: unknown, signal?: AbortSignal) {
    if (failed) throw Error(failed)
    signal?.throwIfAborted()
    const id = ++number
    const cancel = () => worker.postMessage({ op: 'cancel', arg: id })
    signal?.addEventListener('abort', cancel, { once: true })
    return new Promise<unknown>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      worker.postMessage({ op, arg, id })
    }).finally(() => signal?.removeEventListener('abort', cancel))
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
  const play = new Playtests(send, (status, error) => {
    if (!window.isDestroyed()) window.webContents.send('playStatus', status, error)
  })
  window.webContents.on('render-process-gone', () => play.stop())
  window.webContents.on('did-start-navigation', (_, _url, inPlace, main) => {
    if (main && !inPlace) play.stop()
  })
  function finishClose() {
    dirty = false
    window.close()
  }
  window.on('close', (e) => {
    if (!dirty) return
    e.preventDefault()
    if (closing) return
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      message: mapDraft ? 'Keep your map draft for next time?' : 'Discard unsaved changes?',
      detail: mapDraft
        ? 'Keep map draft stores edits, linked changes and history locally. Any separate source, art, HUD and gameplay drafts will be discarded.'
        : '',
      buttons: ['Keep editing', 'Discard', ...(mapDraft ? ['Keep map draft'] : [])],
      defaultId: 0,
      cancelId: 0,
    })
    if (!choice) return
    closing = true
    if (choice === 2) window.webContents.send('keepDraft')
    else if (mapDraft) {
      send('discardDraft', undefined)
        .then(finishClose)
        .catch((error) => {
          closing = false
          dialog.showErrorBox('Could not discard the checkpoint', error.message)
        })
    } else finishClose()
  })
  let drained = false
  app.on('will-quit', (e) => {
    if (!drained) e.preventDefault()
  })
  window.on('closed', async () => {
    worker.postMessage({ op: 'cancel' })
    try {
      await play.shutdown()
      await send('shutdown', null)
    } catch (e) {
      console.error(e)
    } finally {
      try {
        await worker.terminate()
        await fs.promises.rm(temporary, { recursive: true, force: true, maxRetries: 3 })
      } finally {
        drained = true
        app.quit()
      }
    }
  })
  const recent = path.join(app.getPath('userData'), 'last-project.txt')
  let revision: number | undefined
  let current =
    process.env.LOSTENGINE_CONTENT ||
    (fs.existsSync(recent) ? fs.readFileSync(recent, 'utf8') : path.resolve('.ai/LostCity/Content'))
  let template: Template | undefined, parent: string | undefined, creation: AbortController | undefined
  const integration = (revision: number) => capabilities(__dirname, revision)
  ipcMain.on('dirty', (e, v, maps) => {
    if (e.senderFrame === window.webContents.mainFrame && !closing) {
      dirty = !!v
      mapDraft = !!maps
    }
  })
  ipcMain.handle('studio', async (e, op, arg) => {
    if (e.senderFrame !== window.webContents.mainFrame) throw Error('Project unavailable')
    if (op === 'cancelLibrary') return libraryJob?.abort()
    if (op === 'closeLibrary') return send(op, arg)
    if (op === 'cancelProject') return creation?.abort()
    if (op === 'checkpoint') {
      if (closing && !arg.closing) return
      try {
        await send(op, arg.packet)
        if (closing && arg.closing) finishClose()
      } catch (error) {
        closing = false
        throw error
      }
      return
    }
    if (op === 'cancelCacheCopy') return cacheJob?.abort()
    if (op === 'closeCacheCopy') return send(op, null)
    if (op === 'closeTransfer') return send(op, null)
    if (opening) throw Error('Project unavailable')
    if (
      [
        'pickLibrary',
        'scanLibrary',
        'convertAssets',
        'reviewAssets',
        'applyAssets',
        'pickKeys',
        'installNames',
      ].includes(op)
    ) {
      if (libraryJob) throw Error('Wait for the asset operation to finish.')
      if (
        ((op === 'pickLibrary' && arg.mode === 'import') || op === 'reviewAssets' || op === 'applyAssets') &&
        dirty
      )
        throw Error('Save or discard open edits before importing.')
      const job = (libraryJob = new AbortController())
      try {
        if (op === 'pickLibrary') {
          const { source, mode } = arg
          if (!['project', 'cache', 'folder', 'zip'].includes(source)) throw Error('Unknown asset source.')
          if (source === 'project' || source === 'cache') return await send(op, { source, mode }, job.signal)
          const chosen = await dialog.showOpenDialog(
            window,
            source === 'zip'
              ? {
                  title: 'Open a cache ZIP',
                  properties: ['openFile'],
                  filters: [{ name: 'OpenRS2 cache', extensions: ['zip'] }],
                }
              : { title: 'Choose a Content or cache folder', properties: ['openDirectory'] },
          )
          return chosen.canceled
            ? null
            : await send(op, { source, mode, file: chosen.filePaths[0] }, job.signal)
        }
        if (op === 'pickKeys' || op === 'installNames') {
          const keys = op === 'pickKeys'
          const chosen = await dialog.showOpenDialog(
            window,
            !keys && arg.kind === 'folder'
              ? {
                  title: 'Choose reference Content',
                  properties: ['openDirectory'],
                }
              : {
                  title: keys ? 'Open matching OpenRS2 group keys' : 'Open a name dictionary',
                  properties: ['openFile'],
                  filters: [
                    {
                      name: keys ? 'Keys' : 'Dictionary',
                      extensions: keys ? ['json'] : ['tsv', 'txt', 'pack', 'java'],
                    },
                  ],
                },
          )
          return chosen.canceled
            ? null
            : await send(op, { id: arg.id, profile: arg.profile, file: chosen.filePaths[0] }, job.signal)
        }
        return await send(op, arg, job.signal)
      } finally {
        libraryJob = undefined
      }
    }
    if (op === 'pickTemplate' || op === 'pickParent' || op === 'installExtension' || op === 'pickTransfer') {
      opening = true
      try {
        const chosen = await dialog.showOpenDialog(
          window,
          op === 'installExtension'
            ? {
                title: 'Install inspector extension',
                properties: ['openFile'],
                filters: [{ name: 'JSON manifest', extensions: ['json'] }],
              }
            : {
                title:
                  op === 'pickTransfer'
                    ? 'Choose read-only Content source'
                    : op === 'pickTemplate'
                      ? 'Choose Content template'
                      : 'Choose destination parent',
                properties: ['openDirectory'],
              },
        )
        if (chosen.canceled || !chosen.filePaths.length) return null
        const file = chosen.filePaths[0]
        if (op === 'pickParent') return (parent = file)
        if (op === 'installExtension' || op === 'pickTransfer') return await send(op, file)
        template = (await send(op, file)) as Template
        return { ...template, ...integration(template.revision) }
      } finally {
        opening = false
      }
    }
    if (op === 'open' || op === 'createProject') {
      opening = true
      try {
        let project: Project
        if (op === 'createProject') {
          if (!template || !parent) throw Error('Choose a Content template and a destination parent.')
          creation = new AbortController()
          project = (await send(op, { template, parent, options: arg }, creation.signal)) as Project
          template = undefined
          parent = undefined
        } else {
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
          project = (await send('open', { root, revision: preferred })) as Project
        }
        if (current !== project.root || revision !== project.revision) {
          play.stop()
          latest = ''
        }
        Object.assign(project, integration(project.revision))
        if (project.playIssues?.length) {
          project.canPlay = false
          project.playReason = project.playIssues[0]
        }
        current = project.root
        revision = project.revision
        if (arg === 'choose' || op === 'createProject') {
          try {
            fs.writeFileSync(recent, current)
          } catch {
            project.diagnostics.unshift('Could not remember this folder for the next launch.')
          }
        }
        return project
      } finally {
        opening = false
        creation = undefined
      }
    }
    if (op === 'pickRelease') {
      const labels = {
        installation: 'Choose a matching local game installation',
        operator: 'Choose the operator folder with server.json',
        releases: 'Choose a releases folder',
      }
      if (!Object.hasOwn(labels, arg)) throw Error('Unknown release folder.')
      opening = true
      try {
        const chosen = await dialog.showOpenDialog(window, {
          title: labels[arg as keyof typeof labels],
          properties: ['openDirectory'],
        })
        if (chosen.canceled || !chosen.filePaths.length) return null
        return await send(op, { field: arg, folder: chosen.filePaths[0] })
      } finally {
        opening = false
      }
    }
    if (op === 'pickCacheSource' || op === 'previewCacheCopy' || op === 'exportCacheCopy') {
      opening = true
      const job = new AbortController()
      cacheJob = job
      try {
        if (op === 'exportCacheCopy') {
          const choice = await dialog.showSaveDialog(window, {
            title: 'Create a new cache folder',
            defaultPath: 'Cache 289 copy',
          })
          if (choice.canceled || !choice.filePath) return null
          return await send(op, { id: arg, destination: choice.filePath }, job.signal)
        }
        const choice = await dialog.showOpenDialog(
          window,
          op === 'pickCacheSource'
            ? {
                title: 'Choose the original legacy 289 cache',
                properties: ['openDirectory'],
              }
            : { title: 'Choose uncompressed replacement data', properties: ['openFile'] },
        )
        if (choice.canceled || !choice.filePaths.length) return null
        const file = choice.filePaths[0]
        return await send(
          op,
          op === 'pickCacheSource' ? file : { archive: arg.archive, group: arg.group, file },
          job.signal,
        )
      } catch (error) {
        if (job.signal.aborted) return null
        throw error
      } finally {
        cacheJob = undefined
        opening = false
      }
    }
    if (op === 'exportGame') {
      opening = true
      try {
        const choice = await dialog.showSaveDialog(window, {
          title: 'Create new local game folder',
          defaultPath: 'Local game',
        })
        if (choice.canceled || !choice.filePath) return null
        return await send(op, { id: arg, destination: choice.filePath })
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
    if (op === 'cancelScan') return scan?.abort()
    if (op === 'scanCache') {
      if (scan) throw Error('Cache scan already running')
      scan = new AbortController()
      try {
        return await send(op, arg, scan.signal)
      } finally {
        scan = undefined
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
      if (!revision) throw Error('Open a project before Play.')
      const status = integration(revision)
      if (!status.canPlay) throw Error(status.compileReason ?? status.playReason)
      const result = await play.start(arg.muted === true, arg.options)
      if (result.output) latest = result.output
      return result
    }
    if (op === 'playControl') return play.control(arg.id, arg.request)
    if (op === 'cancelPlay') return play.stop()
    if (
      [
        'playBuild',
        'reloadBuild',
        'acceptScripts',
        'checkBreakpoint',
        'dropStage',
        'closePlay',
        'shutdown',
        'cancel',
      ].includes(op)
    )
      throw Error('Private worker operation.')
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
// The editor close handler drains the worker and its compiler before quitting.
app.on('window-all-closed', () => {})
