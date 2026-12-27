import fs from 'node:fs'
import path from 'node:path'
import { sourceDefinitions } from '../formats/definitions.ts'
import { modify, type MapChange, type Tile } from '../formats/map.ts'
import { idMap, parseIds } from '../packer/build.ts'
import { mapCodec } from '../revisions/index.ts'
import type { Patch, SquareOptions } from './api.ts'
import { readText, saveBatch, withStagedFile } from './files.ts'
import { checkOcean, point } from './island.ts'
import type { Workspace } from './project.ts'
import { squareNameFor, squareTile } from './square.ts'

function append(file: string, before: string, rows: string[]): Patch {
  const nl = before.includes('\r\n') ? '\r\n' : '\n'
  const after = before + (before && !before.endsWith('\n') ? nl : '') + rows.join(nl) + nl
  if (Buffer.byteLength(after) > 16 * 1024 * 1024) throw Error(file + ' would be too large.')
  return { file, before, after }
}

function mapAllocation(root: string, name: string) {
  const file = 'pack/map.pack'
  const before = readText(root, file)
  const ids = parseIds(before, 'map')
  const used = new Set(ids.values())
  let next = 0
  for (const id of used) next = Math.max(next, id + 1)
  const rows = [name, 'l' + name.slice(1)].map((symbol) => {
    if (ids.has(symbol)) throw Error('Map ID already assigned to ' + symbol)
    // Reserve 0xffff, the missing archive sentinel in the client index.
    if (next >= 65535) next = 0
    while (used.has(next)) next++
    if (next >= 65535) throw Error('No free map IDs.')
    used.add(next)
    return next++ + '=' + symbol
  })
  return append(file, before, rows)
}

// Older projects can contain zero-padded filenames for the same coordinates.
function occupies(candidate: string, name: string) {
  return candidate.replace(/^m0*(\d+)_0*(\d+)$/, 'm$1_$2') === name
}

function destination(root: string, name: string) {
  const dir = path.join(root, 'maps')
  if (fs.realpathSync(dir) !== dir || !fs.statSync(dir).isDirectory()) throw Error('Invalid maps directory.')
  const target = path.join(dir, name + '.jm2')
  if (fs.readdirSync(dir).some((file) => file.endsWith('.jm2') && occupies(file.slice(0, -4), name)))
    throw Error(name + ' already exists on disk.')
  return target
}

export function squareFloors(root: string, files: string[]) {
  const ids = idMap(root, 'flo')
  const flo = files
    .filter((f) => f.endsWith('.flo'))
    .flatMap((file) => sourceDefinitions.read(readText(root, file), file, ids))
  return { flo }
}

export function squareSource(tile: (x: number, z: number) => Tile) {
  const terrain = Array.from({ length: 4096 }, (_, i): MapChange => {
    const at = point(i >> 6, i & 63)
    return { kind: 'tile', at, tile: tile(at.x, at.z) }
  })
  return modify('==== MAP ====\n\n==== LOC ====\n\n==== NPC ====\n\n==== OBJ ====\n', terrain)
}

export function prepareSquare(ws: Workspace, { x, z, preset, label = '' }: SquareOptions) {
  const codec = mapCodec(ws.revision)
  const name = squareNameFor(x, z, codec.maxSquare)
  if (ws.maps.some((candidate) => occupies(candidate, name)))
    throw Error(name + ' already exists in this project.')
  destination(ws.root, name)

  const tile = squareTile(squareFloors(ws.root, ws.files), preset)
  const after = squareSource(() => tile)
  const square = codec.parse(after)
  if (preset === 'ocean') checkOcean(square, tile.o)
  codec.encode(square)
  const patches: Patch[] = [{ file: 'maps/' + name + '.jm2', before: '', after }]
  if (ws.revision !== 225) patches.push(mapAllocation(ws.root, name))
  if (typeof label !== 'string') throw Error('Invalid square label.')
  label = label.trim()
  if (label) {
    if (!/^[A-Za-z][A-Za-z0-9 -]{0,23}$/.test(label))
      throw Error('Use up to 24 letters, numbers, spaces or hyphens, starting with a letter.')
    const file = 'maps/labels.txt'
    const before = readText(ws.root, file)
    if (
      before
        .split(/\r?\n/)
        .some((row) => row.split(',')[0].replaceAll('/', ' ').toLowerCase() === '=' + label.toLowerCase())
    )
      throw Error('That label already exists.')
    patches.push(append(file, before, ['=' + [label, x * 64 + 32, z * 64 + 32, 1].join(',')]))
  }
  return { name, patches }
}

// Publish the complete JM2 last. A competing creator can never be overwritten,
// and rollback only needs to restore existing files with matching contents.
export function writeSquare(
  root: string,
  { name, patches }: ReturnType<typeof prepareSquare>,
  finish: () => void,
) {
  const [map, ...support] = patches
  withStagedFile(destination(root, name), map.after, (tmp) => {
    saveBatch(root, support, () => {
      for (const p of support) {
        if (readText(root, p.file) !== p.after) throw Error(p.file + ' changed during creation.')
      }
      const file = destination(root, name)
      fs.linkSync(tmp, file)
      try {
        finish()
      } catch (error) {
        const staged = fs.lstatSync(tmp, { bigint: true })
        const current = fs.lstatSync(file, { bigint: true })
        if (
          current.dev === staged.dev &&
          current.ino === staged.ino &&
          readText(root, map.file) === map.after
        )
          fs.unlinkSync(file)
        throw error
      }
    })
  })
}
