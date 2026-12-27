import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { remapSquare, type MapAsset, type Square } from '../formats/map.ts'
import { MapBuild, mapNames, parseIds } from '../packer/build.ts'
import { detect } from '../revisions/detect.ts'
import { mapCodec } from '../revisions/index.ts'
import { readText } from './files.ts'
import type { Patch } from './api.ts'
import type { Workspace } from './project.ts'

export type TransferSource = { root: string; revision: number; maps: string[] }
type Asset = { id: number; symbol: string }
export type TransferRow = Asset & {
  key: string
  kind: MapAsset
  count: number
  target?: number
  issue?:
    'Missing source ID' | 'Ambiguous source' | 'Missing symbol' | 'Ambiguous symbol' | 'Outside ID range'
}
export type Matches = {
  id: string
  from: string
  to: string
  rows: TransferRow[]
  options: Partial<Record<MapAsset, Asset[]>>
}
export type TransferReview = { id: string; patch: Patch; bytes: number; streams: number }
const limits: Record<MapAsset, number> = { loc: 32766, npc: 65535, obj: 65535, underlay: 173, overlay: 254 }
const packs = ['loc', 'npc', 'obj', 'flo'] as const
function pack(kind: MapAsset) {
  return kind === 'underlay' || kind === 'overlay' ? 'flo' : kind
}
function packFile(kind: string) {
  return 'pack/' + kind + '.pack'
}

// The read-only side can have unresolved IDs, including competing names for
// one number. Never pick one of them implicitly. Destination packs stay strict.
function sourceIndex(text: string, kind: string) {
  const index = new Map<number, string[]>()
  const names = new Set<string>()
  const ambiguous = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const entry = /^(\d+)=(.+)$/.exec(line)
    if (!entry || !Number.isSafeInteger(+entry[1])) throw Error('Invalid source ' + kind + ' ID record.')
    const id = +entry[1],
      symbol = entry[2]
    const list = index.get(id) ?? []
    list.push(symbol)
    index.set(id, list)
    if (names.has(symbol)) ambiguous.add(symbol)
    names.add(symbol)
  }
  return { index, ambiguous }
}

function match(square: Square, source: Map<string, string>, destination: Map<string, string>) {
  const rows = new Map<string, TransferRow>()
  const options: Matches['options'] = {}
  remapSquare(square, (kind, id) => {
    const key = kind + '-' + id
    const row = rows.get(key)
    if (row) row.count++
    else rows.set(key, { key, kind, id, symbol: '', count: 1 })
    return id
  })
  for (const kind of packs) {
    const file = packFile(kind)
    const { index, ambiguous } = sourceIndex(source.get(file)!, kind)
    const targets = parseIds(destination.get(file)!, kind)
    const folded = new Map<string, number>()
    for (const name of targets.keys()) {
      const key = name.toLowerCase()
      folded.set(key, (folded.get(key) ?? 0) + 1)
    }
    for (const row of rows.values()) {
      if (pack(row.kind) !== kind) continue
      const names = index.get(row.id) ?? []
      row.symbol = names.join(' / ')
      const target = targets.get(row.symbol)
      if (!names.length) row.issue = 'Missing source ID'
      else if (names.length !== 1 || ambiguous.has(row.symbol)) row.issue = 'Ambiguous source'
      else if (target === undefined)
        row.issue = (folded.get(row.symbol.toLowerCase()) ?? 0) > 1 ? 'Ambiguous symbol' : 'Missing symbol'
      else if (target > limits[row.kind]) row.issue = 'Outside ID range'
      else row.target = target
      if (row.issue && !options[row.kind])
        options[row.kind] = [...targets]
          .filter(([, id]) => id <= limits[row.kind])
          .map(([symbol, id]) => ({ symbol, id }))
    }
  }
  return {
    rows: [...rows.values()].sort(
      (a, b) => Number(!!b.issue) - Number(!!a.issue) || a.kind.localeCompare(b.kind) || a.id - b.id,
    ),
    options,
  }
}

function replace(square: Square, matches: Matches, choices: Record<string, number>) {
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw Error('Invalid replacements.')
  const ids = new Map<string, number>()
  const pending = new Set(Object.keys(choices))
  for (const row of matches.rows) {
    if (row.target !== undefined) ids.set(row.key, row.target)
    else {
      if (!pending.delete(row.key)) throw Error('Choose a replacement for every unresolved symbol.')
      const id = choices[row.key]
      if (
        !Number.isInteger(id) ||
        id < 0 ||
        id > limits[row.kind] ||
        !matches.options[row.kind]?.some((asset) => asset.id === id)
      )
        throw Error('Invalid ' + row.kind + ' replacement for ' + (row.symbol || row.id) + '.')
      ids.set(row.key, id)
    }
  }
  if (pending.size) throw Error('Unexpected replacement. Compare symbols again.')
  return remapSquare(square, (kind, id) => ids.get(kind + '-' + id)!)
}

function snapshot(root: string, name: string, archive = false) {
  const files = new Map<string, string>()
  for (const kind of [...packs, ...(archive ? ['map'] : [])]) {
    const file = packFile(kind)
    files.set(file, readText(root, file))
  }
  const file = 'maps/' + name + '.jm2'
  const text = readText(root, file)
  files.set(file, text)
  return { root, file, text, files }
}
type Snapshot = ReturnType<typeof snapshot>
function unchanged({ root, files }: Snapshot) {
  for (const [file, text] of files)
    if (readText(root, file) !== text)
      throw Error(file + ' changed outside LostEngine. Compare symbols again.')
}

function packTransfer(
  temporary: string,
  revision: number,
  name: string,
  destination: Snapshot,
  after: string,
) {
  const stage = fs.mkdtempSync(path.join(temporary, 'transfer-'))
  try {
    if (revision !== 225) {
      const ids = parseIds(destination.files.get('pack/map.pack')!, 'map')
      for (const key of [name, 'l' + name.slice(1)])
        if ((ids.get(key) ?? 65535) >= 65535) throw Error('Missing or invalid map ID ' + key)
    }
    for (const [file, text] of destination.files) {
      const full = path.join(stage, file)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, file === destination.file ? after : text, { flag: 'wx' })
    }
    return new MapBuild(stage, revision).run([name], stage)
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

type Comparison = {
  source: Snapshot
  destination: Snapshot
  square: Square
  matches: Matches
  review?: TransferReview
}
export class MapTransfer {
  readonly source: TransferSource
  private readonly ws: Workspace
  private comparison?: Comparison
  constructor(ws: Workspace, folder: string, profile?: number) {
    this.ws = ws
    const root = fs.realpathSync(folder)
    if (root === ws.root || root.startsWith(ws.root + path.sep) || ws.root.startsWith(root + path.sep))
      throw Error('Choose a separate Content project as the source.')
    const revision = detect(root, profile)
    mapCodec(revision)
    const maps = mapNames(root)
    if (!maps.length) throw Error('No JM2 squares found in this source.')
    this.source = { root, revision, maps }
  }
  compare(from: string, to: string): Matches {
    this.comparison = undefined
    if (!this.source.maps.includes(from) || !this.ws.maps.includes(to))
      throw Error('Choose existing source and destination squares.')
    const source = snapshot(this.source.root, from)
    const destination = snapshot(this.ws.root, to, this.ws.revision !== 225)
    const square = mapCodec(this.source.revision).parse(source.text)
    const matches = { id: randomUUID(), from, to, ...match(square, source.files, destination.files) }
    this.comparison = { source, destination, square, matches }
    return structuredClone(matches)
  }
  preview(id: string, choices: Record<string, number>, temporary: string): TransferReview {
    const c = this.comparison
    if (!c || c.matches.id !== id) throw Error('Compare symbols again.')
    c.review = undefined
    unchanged(c.source)
    unchanged(c.destination)
    const after = replace(c.square, c.matches, choices)
    const patch = { file: c.destination.file, before: c.destination.text, after }
    this.ws.checkPatches(patch)
    const { bytes, streams } = packTransfer(temporary, this.ws.revision, c.matches.to, c.destination, after)
    c.review = { id: randomUUID(), patch, bytes, streams }
    return structuredClone(c.review)
  }
  save(id: string) {
    const c = this.comparison
    if (!c?.review || c.review.id !== id) throw Error('Review the transfer again.')
    this.comparison = undefined
    unchanged(c.source)
    unchanged(c.destination)
    const { patch } = c.review
    if (patch.after === patch.before) throw Error('The destination is already identical.')
    this.ws.save(patch)
    return { name: c.matches.to, patch }
  }
}
