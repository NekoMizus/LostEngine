import fs from 'node:fs'
import path from 'node:path'
import { gameManifest, measure, gameData, zones, regular, verifyGame } from './inventory.ts'

// GameMap checks the source maps directory before it reads the packed store.
// Ship only zone coordinates, without source comments or other project files.
export function prepareZones(build: string) {
  const folder = path.join(build, 'data/zones/maps')
  fs.mkdirSync(folder, { recursive: true })
  for (const name of zones) {
    const source = 'content/maps/' + name
    const rows = fs.statSync(path.join(build, source), { throwIfNoEntry: false })?.size
      ? fs
          .readFileSync(regular(build, source, 16 * 1024 * 1024), 'utf8')
          .split(/\r?\n/)
          .filter((line) => line && !line.startsWith('//'))
      : []
    if (rows.some((line) => !/^\d(?:_\d{1,3}){4}$/.test(line))) throw Error('Invalid map zone in ' + name)
    fs.writeFileSync(path.join(folder, name), rows.join('\n') + '\n')
  }
}

const launchFiles = [
  'dist/start.mjs',
  'dist/START.txt',
  'LICENSE',
  'THIRD_PARTY_NOTICES.txt',
  'dist/runtime/3rdparty/bzip2-wasm/LICENSE',
]
function runtimeFile(name: string) {
  if (launchFiles.includes(name)) return true
  if (name.startsWith('dist/runtime/')) return /\.(?:m?js|json|wasm)$/.test(name)
  if (!name.startsWith('node_modules/')) return false
  return (
    /\.(?:[cm]?js|json)$/.test(name) ||
    /^(?:license|licence|notice|copying|copyright|readme)(?:-[\w-]+)?(?:\.(?:md|txt))?$/i.test(
      path.basename(name),
    )
  )
}

export function runtimeInventory(dist: string) {
  const runtime: string[] = JSON.parse(fs.readFileSync(regular(dist, 'game-files.json'), 'utf8'))
  for (const name of runtime) {
    if (!runtimeFile(name)) throw Error('Unexpected runtime file: ' + name)
  }
  return runtime
}

export function reviewGame(build: string, dist: string) {
  prepareZones(build)
  const repo = path.dirname(dist)
  const runtime = runtimeInventory(dist)
  const sources = new Map<string, string>()
  const files = [...gameData, ...runtime].map((name) => {
    const root = name.startsWith('data/') ? build : repo
    const file = name.replace(/^dist\//, '')
    sources.set(file, regular(root, name))
    return { ...measure(root, name), file }
  })
  const manifest = gameManifest(files)
  return { manifest, sources }
}

export function newFolder(destination: string, excluded: string[]) {
  const parent = path.dirname(destination)
  if (
    path.resolve(destination) !== destination ||
    fs.realpathSync(parent) !== parent ||
    excluded.some((root) => destination === root || destination.startsWith(root + path.sep))
  )
    throw Error('Choose an unlinked destination outside the source and build folders.')
  if (fs.lstatSync(destination, { throwIfNoEntry: false }))
    throw Error('Destination already exists. Choose a new folder.')
  fs.mkdirSync(destination, { mode: 0o700 })
}

export function exportGame(review: ReturnType<typeof reviewGame>, destination: string, excluded: string[]) {
  newFolder(destination, excluded)
  try {
    for (const [file, source] of review.sources) {
      const target = path.join(destination, file)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
    }
    fs.writeFileSync(
      path.join(destination, 'manifest.json'),
      JSON.stringify(review.manifest, null, 2) + '\n',
      { flag: 'wx' },
    )
    if (verifyGame(destination).id !== review.manifest.id) throw Error('Game changed during export.')
    return destination
  } catch (error) {
    fs.rmSync(destination, { recursive: true, force: true })
    throw error
  }
}
