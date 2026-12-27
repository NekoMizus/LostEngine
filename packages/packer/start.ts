import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clientFiles, operatorFiles, platform, verifyGame } from './inventory.ts'

async function start() {
  const root = import.meta.dirname
  const supplied = process.argv[2]
  if (!supplied) throw Error('Usage: node start.mjs /path/to/trusted-client-and-key')
  if (
    process.platform !== platform.os ||
    process.arch !== platform.arch ||
    parseInt(process.versions.node) < platform.minimumNode
  )
    throw Error('Requires Linux x64 with Node.js 24 or newer.')
  const manifest = verifyGame(root)
  const operator = fs.realpathSync(supplied)
  process.env.LOSTENGINE_LOCAL_KEY = operatorFiles(operator)
  const players = path.join(root, 'players')
  fs.mkdirSync(players, { recursive: true, mode: 0o700 })
  if (fs.realpathSync(players) !== players) throw Error('Use an unlinked players directory.')
  const lock = path.join(players, '.running')
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx' })
  let work: string | undefined
  process.on('exit', () => {
    fs.unlinkSync(lock)
    if (work) fs.rmSync(work, { recursive: true, force: true })
  })
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'lostengine-game-'))
  process.chdir(work)
  fs.mkdirSync('data/config', { recursive: true })
  fs.symlinkSync(players, 'data/players', 'dir')
  fs.writeFileSync(
    'data/config/world.json',
    JSON.stringify({
      build: { srcDir: 'data/zones', liveReload: false, startup: false },
      node: { debug: false, production: true },
      web: { allowedOrigin: 'disabled' },
    }),
    { flag: 'wx' },
  )
  for (const file of clientFiles) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.join(operator, file), file)
  }
  // The cache reader opens some files for update. Give it a disposable copy.
  for (const entry of manifest.files) {
    if (!entry.file.startsWith('data/')) continue
    fs.mkdirSync(path.dirname(entry.file), { recursive: true })
    fs.copyFileSync(path.join(root, entry.file), entry.file, fs.constants.COPYFILE_FICLONE)
  }
  const load = (file: string) => import(new URL('./runtime/' + file + '.js', import.meta.url).href)
  const { default: world } = await load('engine/World')
  const { startWeb } = await load('web')
  await world.start()
  const address = await startWeb()
  const stop = () => {
    if (world.shutdownTick === -1) world.rebootTimer(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  console.log('Open ' + address + '/rs2.cgi  •  Ctrl+C to save and stop.')
}

start().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
