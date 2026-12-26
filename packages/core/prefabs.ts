import type { Catalog, Definition } from '../formats/definitions.ts'
import { emptyTile, type Point } from '../formats/map.ts'
import { areaDefaults, footprint, type Area, type AreaLayers, type AreaStamp } from './tools.ts'

export const layerLabels = {
  floors: 'Floors',
  blocking: 'Terrain blocking',
  scenery: 'Scenery',
  npcs: 'NPCs',
  items: 'Items',
}
type Offset = { x: number; z: number }
type Cell = {
  floor?: { underlay: string | null; overlay: string | null; shape: number; rotation: number }
  blocked?: boolean
  npcs?: string[]
  items?: { symbol: string; count: number }[]
}
export type Design = {
  version: 1
  width: number
  length: number
  pivot: Offset
  layers: AreaLayers
  // Southwest origin, X-major, matching captureArea's cell order.
  cells: Cell[]
  locs: (Offset & { symbol: string; shape: number; angle: number })[]
}
export type Prefab = { id: string; name: string; design: Design }
export type Library = { entries: Prefab[]; warnings: string[] }
export type PrefabChange =
  | { kind: 'create'; name: string; design: Design }
  | { kind: 'rename' | 'duplicate'; id: string; name: string }
  | { kind: 'delete'; id: string }

function integer(n: number, max: number) {
  return Number.isInteger(n) && n >= 0 && n <= max
}
function symbol(s: string) {
  return typeof s === 'string' && s.length > 0 && !/[\r\n\0]/.test(s)
}
export function validateDesign(d: Design) {
  if (d?.version !== 1) throw Error('Unsupported prefab version')
  const { width, length, pivot, layers, cells, locs } = d
  const keys = Object.keys(areaDefaults) as (keyof AreaLayers)[]
  if (
    !integer(width, 64) ||
    !width ||
    !integer(length, 64) ||
    !length ||
    !pivot ||
    ![0, width - 1].includes(pivot.x) ||
    ![0, length - 1].includes(pivot.z) ||
    !layers ||
    !keys.every((k) => typeof layers[k] === 'boolean') ||
    !keys.some((k) => layers[k]) ||
    !Array.isArray(cells) ||
    cells.length !== width * length ||
    !Array.isArray(locs) ||
    (!layers.scenery && locs.length)
  )
    throw Error('Invalid prefab dimensions or layers')
  for (const c of cells) {
    const f = c?.floor
    if (
      !c ||
      typeof c !== 'object' ||
      Array.isArray(c) ||
      (layers.floors
        ? !f ||
          (f.underlay !== null && !symbol(f.underlay)) ||
          (f.overlay !== null && !symbol(f.overlay)) ||
          !integer(f.shape, 11) ||
          !integer(f.rotation, 3) ||
          (!f.overlay && (f.shape || f.rotation))
        : f !== undefined) ||
      (layers.blocking ? typeof c.blocked !== 'boolean' : c.blocked !== undefined) ||
      (layers.npcs
        ? !Array.isArray(c.npcs) || c.npcs.length > 255 || !c.npcs.every(symbol)
        : c.npcs !== undefined) ||
      (layers.items
        ? !Array.isArray(c.items) ||
          c.items.length > 255 ||
          !c.items.every((i) => symbol(i?.symbol) && integer(i.count, 255))
        : c.items !== undefined)
    )
      throw Error('Invalid prefab tile')
  }
  for (const p of locs)
    if (
      !symbol(p?.symbol) ||
      !integer(p.x, width - 1) ||
      !integer(p.z, length - 1) ||
      !integer(p.shape, 22) ||
      !integer(p.angle, 3)
    )
      throw Error('Invalid prefab scenery')
}

type Kind = 'flo' | 'loc' | 'npc' | 'obj'
export function prefabCatalog(catalog: Catalog) {
  function index(kind: Kind) {
    const ids = new Map<number, Definition>(),
      names = new Map<string, Definition>()
    for (const d of catalog[kind] ?? [])
      if (d.id >= 0) {
        ids.set(d.id, d)
        names.set(d.symbol, d)
      }
    return { ids, names }
  }
  return { flo: index('flo'), loc: index('loc'), npc: index('npc'), obj: index('obj') }
}
type Index = ReturnType<typeof prefabCatalog>
export function captureDesign(area: Area, layers: AreaLayers, index: Index): Design {
  const name = (kind: Kind, id: number) => {
    const d = index[kind].ids.get(id)
    if (!d) throw Error('Missing ' + kind + ' ID ' + id + '. Reload the project or uncheck this layer.')
    return d.symbol
  }
  const pivot = { x: -area.cells[0].x, z: -area.cells[0].z }
  const cells = area.cells.map(({ tile, npcs, items }) => {
    const cell: Cell = {}
    if (layers.floors)
      cell.floor = {
        underlay: tile.u ? name('flo', tile.u - 1) : null,
        overlay: tile.o ? name('flo', tile.o - 1) : null,
        shape: tile.shape,
        rotation: tile.rotation,
      }
    if (layers.blocking) cell.blocked = !!(tile.flags & 1)
    if (layers.npcs) cell.npcs = npcs.map((id) => name('npc', id))
    if (layers.items) cell.items = items.map((i) => ({ symbol: name('obj', i.id), count: i.count }))
    return cell
  })
  const locs = layers.scenery
    ? area.locs.map((p) => ({
        x: p.x + pivot.x,
        z: p.z + pivot.z,
        symbol: name('loc', p.id),
        shape: p.shape,
        angle: p.angle,
      }))
    : []
  return { version: 1, width: area.width, length: area.length, pivot, layers: { ...layers }, cells, locs }
}

export function resolveDesign(d: Design, index: Index, map: string, anchor: Point): AreaStamp {
  const missing = new Set<string>()
  function id(kind: Kind, name: string, max: number) {
    const value = index[kind].names.get(name)?.id
    if (value !== undefined && integer(value, max)) return value
    missing.add(kind + ' ' + name)
    return -1
  }
  const { width, length, pivot, layers } = d
  const cells = d.cells.map((cell, i) => {
    const f = cell.floor
    const tile = {
      ...emptyTile,
      u: f?.underlay ? id('flo', f.underlay, 173) + 1 : 0,
      o: f?.overlay ? id('flo', f.overlay, 254) + 1 : 0,
      shape: f?.shape ?? 0,
      rotation: f?.rotation ?? 0,
      flags: Number(!!cell.blocked),
    }
    return {
      x: Math.floor(i / length) - pivot.x,
      z: (i % length) - pivot.z,
      tile,
      npcs: cell.npcs?.map((n) => id('npc', n, 65535)) ?? [],
      items: cell.items?.map((item) => ({ id: id('obj', item.symbol, 65535), count: item.count })) ?? [],
    }
  })
  const locs = d.locs.map((loc) => {
    const p = {
      id: id('loc', loc.symbol, 32766),
      x: loc.x - pivot.x,
      z: loc.z - pivot.z,
      shape: loc.shape,
      angle: loc.angle,
      line: 0,
      level: anchor.level,
    }
    return { ...p, ...footprint(index.loc.ids.get(p.id), p) }
  })
  if (missing.size)
    throw Error('Missing or incompatible: ' + [...missing].join(', ') + '. Restore symbols and reload.')
  return {
    move: false,
    layers: { ...layers },
    area: { map, anchor: { ...anchor }, width, length, cells, locs },
  }
}
