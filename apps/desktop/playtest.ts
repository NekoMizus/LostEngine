import { BrowserWindow } from 'electron'
import { fork, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  checkCommand,
  maxClients,
  type PlayCommand,
  type PlayOptions,
  type PlayReply,
  type PlayRequest,
  type PlayStatus,
} from '../../packages/core/playtest.ts'
import { runtimeAdapter } from '../../packages/revisions/index.ts'
import type { BuildResult } from '../../packages/packer/build.ts'

type Send = (op: string, arg: unknown, signal?: AbortSignal) => Promise<unknown>
type Update = (status?: PlayStatus, error?: string) => void
// Only the desktop can supply the path of a verified reload candidate.
type WorldCommand = PlayCommand | { kind: 'reload'; stage: string }
type WorldMessage =
  | { event: 'debug'; pause?: PlayStatus['pause']; warning?: string }
  | { event: 'unavailable'; message: string }
  | { id: number; reply: PlayReply }
  | { id: number; error: string }
type Session = {
  status: PlayStatus
  abort: AbortController
  child?: ChildProcess
  address?: string
  temporary?: string
  windows: Map<number, BrowserWindow>
  nextClient: number
  nextRequest: number
  reloading: boolean
  calls: Map<number, { reject: (error: Error) => void; resolve: (reply: PlayReply) => void }>
}

export class Playtests {
  private serial = 0
  private current?: Session
  private closing = new Set<Promise<void>>()
  private readonly send: Send
  private readonly update: Update
  constructor(send: Send, update: Update) {
    this.send = send
    this.update = update
  }

  private check(s: Session) {
    if (this.current !== s) throw Error('Playtest stopped or replaced.')
  }
  private publish(s: Session) {
    if (this.current !== s) return
    s.status.clients = [...s.windows.keys()]
    this.update(s.status)
  }
  private cleanup(s: Session) {
    const done = async () => {
      const child = s.child
      if (child && child.exitCode === null && child.signalCode === null && child.pid) {
        const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
        child.kill('SIGKILL')
        await exited
      }
      if (s.temporary) await this.send('dropStage', s.temporary)
      if (!s.status.draft) await this.send('closePlay', s.status.id)
    }
    const task = done().catch((e) => console.error('Playtest cleanup', e))
    this.closing.add(task)
    task.then(() => this.closing.delete(task))
  }
  stop(s = this.current, error?: string) {
    if (!s || this.current !== s) return
    this.current = undefined
    s.abort.abort()
    for (const call of s.calls.values()) call.reject(Error(error || 'Playtest stopped.'))
    for (const win of s.windows.values()) if (!win.isDestroyed()) win.destroy()
    this.cleanup(s)
    this.update(undefined, error)
  }
  async shutdown() {
    this.stop()
    await Promise.all(this.closing)
  }
  async start(muted: boolean, options: PlayOptions = {}) {
    this.stop()
    const { draft, debug, controls } = options
    if (debug && draft) throw Error('Debugging requires a saved build.')
    const id = ++this.serial
    const s: Session = {
      status: {
        id,
        muted,
        controls: controls === true,
        debug: debug === true,
        draft: !!draft,
        clients: [],
        scripts: 1,
        breakpoints: [],
      },
      nextClient: 0,
      nextRequest: 0,
      reloading: false,
      windows: new Map(),
      calls: new Map(),
      abort: new AbortController(),
    }
    this.current = s
    try {
      const result = (await this.send('playBuild', { session: id, draft }, s.abort.signal)) as BuildResult
      if (draft) {
        s.temporary = result.output
        if (this.current !== s) this.cleanup(s)
      }
      this.check(s)
      await this.launch(s, result.output!, result.revision!)
      this.check(s)
      await this.addClient(s)
      this.check(s)
      return draft ? { ...result, output: undefined } : result
    } catch (e) {
      this.stop(s)
      if (draft) throw Error('Draft ' + id + ' · ' + (e as Error).message)
      throw e
    }
  }
  private async launch(s: Session, stage: string, revision: number) {
    const adapter = runtimeAdapter(revision)
    if (!adapter) throw Error('No launcher for revision ' + revision)
    const child = (s.child = fork(path.join(__dirname, adapter.directory, adapter.launcher), [], {
      cwd: stage,
      silent: true,
      execArgv: [],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        LOSTENGINE_CONTROLS: s.status.controls ? '1' : '0',
        LOSTENGINE_DEBUG: s.status.debug ? '1' : '0',
      },
    }))
    let log = ''
    for (const stream of [child.stdout!, child.stderr!])
      stream.on('data', (data) => {
        if (!s.address) log = (log + data).slice(-2400)
      })
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('World startup timed out. ' + log)), 60000)
      function fail(e: Error) {
        clearTimeout(timeout)
        reject(e)
      }
      child.once('error', (e) => {
        fail(e)
        this.stop(s, 'Local world failed.')
      })
      child.once('exit', () => {
        fail(Error('World exited. ' + log))
        this.stop(s, 'Local world exited.')
      })
      child.on('message', (message) => {
        if (this.current !== s) return
        if (!s.address) {
          if (typeof message !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(message))
            return fail(Error('Invalid playtest address'))
          clearTimeout(timeout)
          s.address = message
          resolve()
          return
        }
        if (!message || typeof message !== 'object') return
        const msg = message as WorldMessage
        if ('event' in msg) {
          if (msg.event === 'debug' && s.status.debug) {
            s.status.pause = msg.pause
            s.status.warning = msg.warning
            if (msg.warning) s.status.breakpoints = []
          } else if (msg.event === 'unavailable') s.status.unavailable = msg.message
          else return
          this.publish(s)
          return
        }
        const call = s.calls.get(msg.id)
        if ('error' in msg) call?.reject(Error(msg.error))
        else call?.resolve(msg.reply)
      })
    })
  }
  private async addClient(s: Session) {
    this.check(s)
    if (!s.address || !s.child?.connected) throw Error('World unavailable.')
    if (s.windows.size >= maxClients) throw Error('At most four test clients can share a world.')
    const n = ++s.nextClient
    const title =
      'LostEngine · ' +
      (s.status.draft ? 'Draft ' + s.status.id : s.status.debug ? 'Debug' : 'Playtest') +
      ' · Client ' +
      n
    const win = new BrowserWindow({
      width: 980,
      height: 720,
      title,
      backgroundColor: '#101114',
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        partition: 'preview-' + randomUUID(),
      },
    })
    s.windows.set(n, win)
    win.on('closed', () => {
      if (this.current !== s || !s.windows.delete(n)) return
      if (!s.windows.size) this.stop(s)
      else this.publish(s)
    })
    try {
      win.on('page-title-updated', (e) => e.preventDefault())
      win.setMenu(null)
      win.webContents.setAudioMuted(s.status.muted)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      win.webContents.once('render-process-gone', () => {
        if (!win.isDestroyed()) win.destroy()
      })
      await win.loadURL(s.address + '/rs2.cgi')
      this.check(s)
      if (win.isDestroyed()) throw Error('Client closed during startup.')
      this.publish(s)
      return { message: 'Client ' + n + ' opened.' }
    } catch (e) {
      if (!win.isDestroyed()) win.destroy()
      throw e
    }
  }
  private call(s: Session, command: WorldCommand): Promise<PlayReply> {
    this.check(s)
    if (!s.child?.connected || s.calls.size >= 16) throw Error('World unavailable or busy.')
    const id = ++s.nextRequest
    return new Promise<PlayReply>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(Error('World did not respond.'))
        // Never retry a mutation when its result is unknown.
        this.stop(s, 'World stopped after a timeout.')
      }, 20000)
      const finish = () => {
        clearTimeout(timeout)
        s.calls.delete(id)
      }
      s.calls.set(id, {
        resolve: (reply) => {
          finish()
          resolve(reply)
        },
        reject: (e) => {
          finish()
          reject(e)
        },
      })
      try {
        s.child!.send({ id, command }, (e) => {
          if (e) s.calls.get(id)?.reject(e)
        })
      } catch (e) {
        finish()
        reject(e)
      }
    })
  }
  private async reload(s: Session) {
    if (s.status.draft || s.status.debug) throw Error('Restart in saved Play to reload scripts.')
    if (s.reloading) throw Error('A script reload is already running.')
    s.reloading = true
    let stage: string | undefined
    try {
      stage = (await this.send('reloadBuild', s.status.id, s.abort.signal)) as string
      this.check(s)
      const reply = await this.call(s, { kind: 'reload', stage })
      this.check(s)
      await this.send('acceptScripts', s.status.id)
      this.check(s)
      s.status.scripts++
      this.publish(s)
      return reply
    } finally {
      s.reloading = false
      if (stage) await this.send('dropStage', stage)
    }
  }
  async control(id: number, request: PlayRequest): Promise<PlayReply> {
    const s = this.current
    if (!s || s.status.id !== id || !s.address) throw Error('Playtest stopped or replaced.')
    if (request.kind === 'stop') {
      this.stop(s)
      return {}
    }
    if (request.kind === 'add') return this.addClient(s)
    if (s.status.unavailable) throw Error(s.status.unavailable)
    if (request.kind === 'reload') return this.reload(s)
    checkCommand(request, s.status.controls, s.status.debug)
    if (s.status.pause && request.kind !== 'continue' && request.kind !== 'step')
      throw Error('Continue the paused script first.')
    if (request.kind === 'break') {
      await this.send('checkBreakpoint', { session: id, file: request.point.file, source: request.source })
    }
    const reply = await this.call(s, request)
    this.check(s)
    if (reply.breakpoints) {
      s.status.breakpoints = reply.breakpoints
      s.status.warning = undefined
      this.publish(s)
    }
    return reply
  }
}
