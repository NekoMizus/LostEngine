import { BrowserWindow } from 'electron'
import { fork, type ChildProcess } from 'node:child_process'
import path from 'node:path'
let child: ChildProcess | undefined
let playWindow: BrowserWindow | undefined
export function stopPlay() {
  playWindow?.destroy()
  child?.kill('SIGKILL')
  child = undefined
  playWindow = undefined
}
export async function play(stage: string, muted: boolean) {
  stopPlay()
  const worker = (child = fork(path.join(__dirname, 'play.mjs'), [], {
    cwd: stage,
    silent: true,
    execArgv: [],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  }))
  let log = ''
  for (const stream of [worker.stdout!, worker.stderr!])
    stream.on('data', (s) => (log = (log + s).slice(-2400)))
  try {
    const address = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('World startup timed out. ' + log)), 60000)
      worker.once('message', (msg) => {
        clearTimeout(timeout)
        if (typeof msg === 'string' && /^http:\/\/127\.0\.0\.1:\d+$/.test(msg)) resolve(msg)
        else reject(Error('Invalid playtest address'))
      })
      worker.once('error', reject)
      worker.once('exit', () => {
        clearTimeout(timeout)
        if (child === worker) {
          child = undefined
          playWindow?.destroy()
        }
        reject(Error('World exited. ' + log))
      })
    })
    const win = (playWindow = new BrowserWindow({
      width: 980,
      height: 720,
      title: 'LostEngine · Playtest',
      backgroundColor: '#101114',
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        partition: 'preview-' + Date.now(),
      },
    }))
    win.setMenu(null)
    win.webContents.setAudioMuted(muted)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.on('closed', () => {
      worker.kill('SIGKILL')
      if (playWindow === win) playWindow = undefined
    })
    await win.loadURL(address + '/rs2.cgi')
  } catch (e) {
    stopPlay()
    throw e
  }
}
