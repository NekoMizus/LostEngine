import { check, problem } from '../../cache/checks.ts'
import { key as position, readMap, remapSquare, type MapAsset, type Tile } from '../../formats/map.ts'
import { terrain, scenery } from '../../formats/import/map.ts'
import { fingerprint } from '../backups.ts'
import { key, type Entry, type Link } from './catalog.ts'

const sections = ['MAP', 'LOC', 'NPC', 'OBJ'] as const
export type Layer = (typeof sections)[number]
type Visit = {
  tile: (k: number, t: Tile) => void
  loc: (k: number, id: number, shape: number, angle: number) => void
  spawn: (k: number, kind: 'npc' | 'obj', id: number, count: number) => void
}
export type Layers = {
  text?: string
  size: number
  js5: boolean
  read: (visitor: Visit) => void
  links: Link[]
  summary: Partial<Record<Layer, string>>
}
export type MapSource = { m?: Buffer; l?: Buffer; warning?: string; groups?: string[] }
const pos = (k: number) => [k >> 12, (k >> 6) & 63, k & 63].join(' ') + ': '

export function mapKey(js5: boolean, kind: MapAsset, id: number) {
  if (kind === 'underlay' || kind === 'overlay') return key('flo', (js5 ? kind[0] : '') + id)
  return key(kind, id)
}

export function layers(id: string, source: string | MapSource, profile: string): Partial<Entry> {
  check(/^m\d+_\d+$/.test(id), 'Expected a map square')
  const [x, z] = id.slice(1).split('_').map(Number)
  const js5 = typeof source !== 'string' && profile !== 'legacy'
  let warning: string | undefined
  let read: Layers['read']
  if (typeof source === 'string') {
    const text = source
    read = (v) => {
      const data = readMap(text)
      for (const [k, t] of data.land) v.tile(k, t)
      for (const p of data.locs) v.loc(position(p), p.id, p.shape, p.angle)
      for (const s of data.spawns) v.spawn(position(s), s.type === 'NPC' ? 'npc' : 'obj', s.id, s.count)
    }
  } else {
    const wide = profile === 'os217'
    warning = source.warning
    let { m, l } = source
    let environment = 0
    try {
      if (m) {
        const end = terrain(m, wide, () => {}, profile === '681')
        environment = m.length - end
        m = m.subarray(0, end)
      }
    } catch (e) {
      m = undefined
      warning = problem(e)
    }
    try {
      if (l) scenery(l, () => {})
    } catch (e) {
      l = undefined
      warning = problem(e)
    }
    check(m || l, warning ?? 'No readable map layers')
    if (!m || !l)
      warning = (m ? 'Scenery' : 'Terrain') + ' unavailable. ' + (warning ?? 'Missing cache group.')
    if (environment)
      warning = [warning, 'HD environment data stays in the source (' + environment + ' bytes).']
        .filter(Boolean)
        .join(' ')
    read = (v) => {
      if (m) terrain(m, wide, v.tile)
      if (l) scenery(l, v.loc)
    }
    source = { m, l }
  }
  const size = typeof source === 'string' ? source.length : (source.m?.length ?? 0) + (source.l?.length ?? 0)
  const active =
    typeof source === 'string'
      ? [...sections]
      : sections.filter((s) => (s === 'MAP' ? !!source.m : s === 'LOC' && !!source.l))
  const { summary, links } = measure(read, js5, active)
  const map: Layers = {
    read,
    js5,
    summary,
    size,
    links,
    text: typeof source === 'string' ? source : undefined,
  }
  return {
    map,
    digest: fingerprint(JSON.stringify(summary)),
    warning,
    error: x >= 100 || z >= 255 ? 'Outside the client map index' : undefined,
    size,
    title: id,
  }
}

function measure(read: Layers['read'], js5: boolean, active: Layer[], remap?: Map<string, number>) {
  const summary: Layers['summary'] = {}
  const links = new Map<string, Link>()
  const ref = (field: Layer, kind: MapAsset, n: number, shape?: number) => {
    const k = mapKey(js5, kind, n),
      label = field + k + '/' + shape
    if (!remap && !links.has(label)) links.set(label, { field, key: k, shape })
    return remap?.get(k) ?? n
  }
  const tiles = Buffer.alloc(16384 * 8)
  const rows = { LOC: [] as number[], NPC: [] as number[], OBJ: [] as number[] }
  let count = 0
  read({
    tile: (k, t) => {
      const i = k * 8
      count++
      tiles.writeUInt16BE(t.u ? ref('MAP', 'underlay', t.u - 1) + 1 : 0, i)
      tiles.writeUInt16BE(t.o ? ref('MAP', 'overlay', t.o - 1) + 1 : 0, i + 2)
      tiles[i + 4] = t.h
      tiles[i + 5] = t.shape
      tiles[i + 6] = t.rotation
      tiles[i + 7] = t.flags
    },
    loc: (k, n, shape, angle) => {
      check(n <= 0x7fffffff && rows.LOC.length < 200000, 'Excessive scenery data')
      rows.LOC.push((ref('LOC', 'loc', n, shape) * 16384 + k) * 128 + shape * 4 + angle)
    },
    spawn: (k, kind, n, num) => {
      const layer = kind === 'npc' ? 'NPC' : 'OBJ'
      rows[layer].push((ref(layer, kind, n) * 16384 + k) * 256 + num)
    },
  })
  if (active.includes('MAP')) summary.MAP = count + ' tiles · ' + fingerprint(tiles)
  for (const k of ['LOC', 'NPC', 'OBJ'] as const) {
    if (!active.includes(k)) continue
    const values = rows[k]
    if (k === 'LOC') values.sort((a, b) => Math.floor(a / 128) - Math.floor(b / 128))
    summary[k] = values.length + ' placements · ' + fingerprint(JSON.stringify(values))
  }
  return { summary, links: [...links.values()] }
}

// A locally allocated loc or floor ID may differ from the source. Compare
// the placements in destination ID space, including after a manual match.
export function mappedLayers(map: Layers, resolve: (key: string) => number | undefined) {
  const remap = new Map<string, number>()
  const added = new Set<Layer>()
  for (const { field, key } of map.links) {
    const to = resolve(key)
    if (to === undefined || !Number.isInteger(to)) continue
    if (to < 0) added.add(field as Layer)
    else if (to !== Number(key.split(':')[1].replace(/^[uo]/, ''))) remap.set(key, to)
  }
  if (!added.size && !remap.size) return map.summary
  const summary = measure(map.read, map.js5, Object.keys(map.summary) as Layer[], remap).summary
  for (const layer of added) summary[layer] += ' (new references)'
  return summary
}

function split(text: string) {
  const result: Partial<Record<Layer, string>> = {}
  for (const part of text.split(/(?=^==== )/m)) {
    const name = /^==== (MAP|LOC|NPC|OBJ) ====/.exec(part)?.[1] as Layer | undefined
    if (name) result[name] = part
  }
  return result
}
export function mergeLayers(
  layers: Layers,
  current: string | undefined,
  active: Set<string>,
  resolve: (key: string) => number,
) {
  const target = split(current ?? '')
  const map = (kind: MapAsset, id: number) => resolve(mapKey(layers.js5, kind, id))
  const nl = current?.includes('\r\n') ? '\r\n' : '\n'
  if (layers.text) {
    const mapped = remapSquare(readMap(layers.text), (kind, id) => {
      const field = kind === 'underlay' || kind === 'overlay' ? 'MAP' : kind.toUpperCase()
      return active.has(field) ? map(kind, id) : id
    })
    const source = split(mapped)
    for (const layer of sections) if (active.has(layer)) target[layer] = source[layer]
  } else {
    const land = ['==== MAP ===='],
      locs = ['==== LOC ====']
    layers.read({
      tile: (k, t) => {
        if (!active.has('MAP')) return
        const tokens = [
          t.h && 'h' + t.h,
          t.o && 'o' + (map('overlay', t.o - 1) + 1) + ';' + t.shape + ';' + t.rotation,
          t.flags && 'f' + t.flags,
          t.u && 'u' + (map('underlay', t.u - 1) + 1),
        ]
        land.push(pos(k) + tokens.filter(Boolean).join(' '))
      },
      loc: (k, id, shape, angle) => {
        if (active.has('LOC')) locs.push(pos(k) + [map('loc', id), shape, angle].join(' '))
      },
      spawn: () => {},
    })
    if (active.has('MAP')) target.MAP = land.join(nl) + nl
    if (active.has('LOC')) target.LOC = locs.join(nl) + nl
  }
  let out = ''
  for (const layer of sections)
    if (target[layer]) {
      if (out && !out.endsWith('\n')) out += nl
      out += target[layer]
    }
  readMap(out)
  return out
}
