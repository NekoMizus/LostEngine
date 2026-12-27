import { EventEmitter } from 'node:events'
import { beforeEach, expect, it, vi } from 'vitest'
import { fork } from 'node:child_process'
import { BrowserWindow } from 'electron'
import { Playtests } from '../apps/desktop/playtest.ts'

vi.mock('electron', () => ({ BrowserWindow: vi.fn() }))
vi.mock('node:child_process', () => ({ fork: vi.fn() }))

const address = 'http://127.0.0.1:4200'
const children = [],
  windows = []
let failLoad = false
beforeEach(() => {
  failLoad = false
  windows.length = children.length = 0
  fork.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      pid: 1234,
      exitCode: null,
      signalCode: null,
      connected: true,
      send: vi.fn(),
      kill: vi.fn((signal) => {
        child.signalCode = signal
        child.connected = false
        child.emit('exit')
      }),
    })
    children.push(child)
    return child
  })
  BrowserWindow.mockImplementation(function (options) {
    const win = Object.assign(new EventEmitter(), {
      options,
      setMenu: vi.fn(),
      webContents: Object.assign(new EventEmitter(), {
        setWindowOpenHandler: vi.fn(),
        setAudioMuted: vi.fn(),
      }),
      destroyed: false,
      isDestroyed() {
        return this.destroyed
      },
      destroy() {
        this.destroyed = true
        this.emit('closed')
      },
      async loadURL(url) {
        expect(url).toBe(address + '/rs2.cgi')
        if (failLoad) throw Error('Load failed')
      },
    })
    windows.push(win)
    return win
  })
})
function session() {
  let status
  const send = vi.fn(async (op) => (op === 'reloadBuild' ? '/reload' : { output: '/build', revision: 289 }))
  const play = new Playtests(send, (s) => {
    status = s
  })
  async function start(options = {}) {
    const result = play.start(true, options)
    await Promise.resolve()
    children.at(-1).emit('message', address)
    await result
    return status.id
  }
  return { play, send, start, status: () => status }
}

it('fails closed on an invalid address or failed first launch and allows a fresh start', async () => {
  const { play, start, status, send } = session()
  const first = play.start(true, { draft: {} })
  await Promise.resolve()
  children[0].emit('message', 'http://192.0.2.1:80')
  await expect(first).rejects.toThrow(/Invalid playtest/)
  expect(children[0].kill).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith('dropStage', '/build')
  expect(windows).toHaveLength(0)
  failLoad = true
  await expect(start()).rejects.toThrow(/Load failed/)
  expect(children[1].kill).toHaveBeenCalledOnce()
  failLoad = false
  const id = await start()
  expect(status().clients).toEqual([1])
  failLoad = true
  await expect(play.control(id, { kind: 'add' })).rejects.toThrow(/Load failed/)
  expect(status().clients).toEqual([1])
  expect(children[2].kill).not.toHaveBeenCalled()
  await play.shutdown()
})

it('ignores late close events and rejects requests after child exit and on world replacement', async () => {
  const { play, start, status } = session()
  const first = await start()
  const call = play.control(first, { kind: 'players' })
  const rejected = expect(call).rejects.toThrow(/exited/)
  children[0].exitCode = 1
  children[0].emit('exit')
  await rejected
  expect(windows[0].isDestroyed()).toBe(true)
  expect(status()).toBeUndefined()
  const second = await start()
  await play.control(second, { kind: 'add' })
  const partitions = windows.map((w) => w.options.webPreferences.partition)
  expect(new Set(partitions).size).toBe(3)
  expect(partitions.every((p) => !p.startsWith('persist:'))).toBe(true)
  const third = await start()
  windows[1].emit('closed')
  children[1].emit('message', { id: 1, reply: {} })
  expect(status().id).toBe(third)
  expect(children[1].kill).toHaveBeenCalledOnce()
  await expect(play.control(second, { kind: 'stop' })).rejects.toThrow(/replaced/)
  expect(status().id).toBe(third)
  await play.shutdown()
  expect(children[2].kill).toHaveBeenCalledOnce()
})

it('serializes reload, rejects an expired response and discards the private candidate', async () => {
  const { play, start, send, status } = session()
  const sessionId = await start()
  const reload = play.control(sessionId, { kind: 'reload' })
  const rejected = expect(reload).rejects.toThrow(/stopped/)
  await expect(play.control(sessionId, { kind: 'reload' })).rejects.toThrow(/already running/)
  expect(children[0].send).toHaveBeenCalledOnce()
  const next = await start()
  await rejected
  children[0].emit('message', { id: 1, reply: { message: 'obsolete' } })
  expect(send).toHaveBeenCalledWith('dropStage', '/reload')
  expect(send).not.toHaveBeenCalledWith('acceptScripts', sessionId)
  expect(status()).toMatchObject({ id: next, scripts: 1 })
  await play.shutdown()
})

it('keeps local client management available when the live hooks are missing', async () => {
  const { play, start, status } = session()
  const id = await start()
  children[0].emit('message', { event: 'unavailable', message: 'No live tools' })
  await expect(play.control(id, { kind: 'players' })).rejects.toThrow(/No live/)
  await expect(play.control(id, { kind: 'reload' })).rejects.toThrow(/No live/)
  await play.control(id, { kind: 'add' })
  expect(status().clients).toEqual([1, 2])
  await play.control(id, { kind: 'stop' })
  await play.shutdown()
})
