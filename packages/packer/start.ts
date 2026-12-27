import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { platform, verifyGame } from './inventory.ts'
import {
  directory,
  operatorConfig,
  readActive,
  releasePath,
  runtimeId,
  separate,
  serviceLock,
  verifyRelease,
} from './managed.ts'
import { runWorld } from './world.ts'

async function start() {
  const root = import.meta.dirname
  const [supplied, mode, folder] = process.argv.slice(2)
  if (!supplied || (mode !== undefined && (mode !== '--releases' || !folder)) || process.argv.length > 5)
    throw Error('Usage: node start.mjs /path/to/trusted-client-and-key [--releases /path/to/releases]')
  if (
    process.platform !== platform.os ||
    process.arch !== platform.arch ||
    parseInt(process.versions.node) < platform.minimumNode
  )
    throw Error('Requires Linux x64 with Node.js 24 or newer.')
  const manifest = verifyGame(root)
  const operator = fs.realpathSync(supplied)
  let source = root
  let players = path.join(root, 'players')
  let members = true
  if (folder) {
    const releases = directory(path.resolve(folder))
    const config = operatorConfig(operator)
    players = config.players
    members = config.members
    separate([root, operator, releases, players])
    // Hold the same lock used for switches, from pointer read until process exit.
    process.on('exit', serviceLock(releases))
    const { active } = readActive(releases)
    if (!active) throw Error('Activate a verified release first.')
    source = releasePath(releases, active)
    verifyRelease(source, runtimeId(manifest.files), active)
    console.log('Active release ' + active)
  }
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
  const { address, stop } = await runWorld(work, source, operator, members, players)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  console.log('Open ' + address + '/rs2.cgi  •  Ctrl+C to save and stop.')
}

start().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
