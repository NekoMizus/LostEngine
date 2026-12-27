import fs from 'node:fs'
import path from 'node:path'
import { clientFiles, gameData, operatorFiles } from './inventory.ts'

// Always run the trusted launcher in a fresh process. The cache reader opens
// files for update, so no world gets a writable handle to a release.
export async function runWorld(
  work: string,
  source: string,
  operator: string,
  members: boolean,
  players?: string,
) {
  process.env.LOSTENGINE_LOCAL_KEY = operatorFiles(operator)
  process.chdir(work)
  fs.mkdirSync('data/config', { recursive: true })
  if (players) fs.symlinkSync(players, 'data/players', 'dir')
  fs.writeFileSync(
    'data/config/world.json',
    JSON.stringify({
      build: { srcDir: 'data/zones', liveReload: false, startup: false },
      node: { debug: false, production: true, members },
      web: { allowedOrigin: 'disabled' },
    }),
    { flag: 'wx' },
  )
  fs.mkdirSync('public', { recursive: true })
  // Readiness never serves or evaluates operator JavaScript or EJS templates.
  if (players)
    for (const file of clientFiles) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.copyFileSync(path.join(operator, file), file)
    }
  for (const file of gameData) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.join(source, file), file, fs.constants.COPYFILE_FICLONE)
    fs.chmodSync(file, 0o600)
  }
  const load = (file: string) => import(new URL('./runtime/' + file + '.js', import.meta.url).href)
  const { default: world } = await load('engine/World')
  const { startWeb } = await load('web')
  await world.start()
  const address = await startWeb()
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(address)) throw Error('Expected a loopback world.')
  const stop = () => {
    if (world.shutdownTick === -1) world.rebootTimer(0)
  }
  return { address, stop }
}
