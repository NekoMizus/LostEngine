import { emptyTile, key, type MapChange, type Point, type Square } from '../formats/map.ts'
import type { Catalog } from '../formats/definitions.ts'

export type IslandOptions = {
  shape: 'Robot' | 'Organic'
  width: number
  beach: number
  hills: number
  clearing: number
  seed: number
  fishing: boolean
  ferry: boolean
}
export const defaults: IslandOptions = {
  shape: 'Robot',
  width: 44,
  beach: 3,
  hills: 24,
  clearing: 12,
  seed: 289,
  fishing: true,
  ferry: true,
}
export const point = (x: number, z: number): Point => ({ x, z, level: 0 })
export const pilot = point(32, 6)
export const landing = point(31, 7)
export const boat = point(34, 5)
export function assetId(catalog: Catalog, kind: string, symbol: string) {
  const asset = catalog[kind]?.find((d) => d.symbol === symbol && d.id >= 0)
  if (!asset) throw Error('Missing ' + kind + ' definition for ' + symbol)
  return asset.id
}
export function floors(catalog: Catalog) {
  const floor = (name: string) => assetId(catalog, 'flo', name) + 1
  return { water: floor('water'), grass: floor('grassland'), sand: floor('sand') }
}
export function checkOcean(square: Square, water: number) {
  if (
    square.locs.length ||
    square.objects.size ||
    square.npcs.size ||
    square.land.size !== 4096 ||
    [...square.land].some(([k, t]) => k >= 4096 || t.o !== water || t.shape || t.h !== 1 || t.flags !== 1)
  )
    throw Error('Choose an empty, flat ocean square with no scenery or spawns. Try m48_46 in revision 289.')
}

export type Surface = 'water' | 'sand' | 'grass' | 'dock'
export type IslandCell = Point & { surface: Surface; h: number }
export type Fish = 'saltfish' | 'freshfish'
export type Island = { cells: IslandCell[]; spots: (Point & { fish: Fish })[]; ferry: boolean }

// Coordinates are local. North is +Z. Leave a dry path from each bank to the clearing.
const pools = [
  { x: 16, z: 38, w: 8, d: 8 },
  { x: 40, z: 38, w: 8, d: 8 },
  { x: 20, z: 16, w: 24, d: 5 },
]

export function generateIsland(o: IslandOptions): Island {
  const robot = o.shape === 'Robot'
  const r = o.width / 2
  const a = o.clearing / 2
  let seed = o.seed
  function phase() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return (seed / 4294967296) * Math.PI * 2
  }
  const p = phase(),
    q = phase(),
    b = phase(),
    c = phase()
  const cells: IslandCell[] = []
  const spots: Island['spots'] = []
  const exterior: Point[] = []
  const elevation = new Float64Array(4096)
  for (let x = 0; x < 64; x++)
    for (let z = 0; z < 64; z++) {
      const dx = x - 31.5,
        dz = z - 31.5,
        ax = Math.abs(dx),
        az = Math.abs(dz)
      const theta = Math.atan2(dz, dx)
      const radius =
        r + 2.2 * Math.sin(theta * 3 + p) + 1.6 * Math.sin(theta * 5 + q) + Math.sin(theta * 8 + b)
      const head = ax < r && az < 22 && ax + az < r + 17
      const ears = ax < r + 4 && az < 6
      const antenna = (ax < 1 && z >= 54 && z < 58) || (ax < 3 && z >= 57 && z < 60)
      const inside = robot
        ? head || ears || antenna
        : Math.hypot(dx, dz) < Math.min(27.5, radius) && (!o.ferry || z >= 10)
      const pool = robot && pools.some((t) => x >= t.x && x < t.x + t.w && z >= t.z && z < t.z + t.d)
      const at = point(x, z)
      if (!inside) exterior.push(at)
      cells.push({ ...at, surface: inside && !pool ? 'grass' : 'water', h: 1 })
    }
  // Only the outer coast has sand. The three inner banks stay grassy.
  const at = (x: number, z: number) => cells[x * 64 + z]
  for (const { x, z } of exterior) {
    for (let i = Math.max(0, x - o.beach); i <= Math.min(63, x + o.beach); i++)
      for (let j = Math.max(0, z - o.beach); j <= Math.min(63, z + o.beach); j++)
        if (at(i, j).surface === 'grass' && (i - x) ** 2 + (j - z) ** 2 <= o.beach ** 2)
          at(i, j).surface = 'sand'
  }
  if (o.ferry) {
    for (let z = 5; z < 32; z++) {
      const reached = [30, 31, 32, 33].every((x) => at(x, z).surface !== 'water')
      if (reached) break
      for (let x = 30; x <= 33; x++) at(x, z).surface = 'dock'
    }
  }
  // Heights are shared by four tiles. Lock all water and dock corners to explicit sea level.
  for (const cell of cells) {
    const { x, z } = cell
    if (!x || !z) continue
    const adjacent = [cell, at(x - 1, z), at(x, z - 1), at(x - 1, z - 1)]
    if (adjacent.some((t) => t.surface === 'water' || t.surface === 'dock')) continue
    const dx = x - 32,
      dz = z - 32
    const fade = Math.min(1, Math.max(0, Math.max(Math.abs(dx), Math.abs(dz)) - a) / 5)
    const rolling =
      (2 + Math.sin(dx * 0.34 + b) * Math.cos(dz * 0.29 + c) + Math.sin(dz * 0.41 + p + dx * 0.15)) / 4
    const h = adjacent.some((t) => t.surface === 'sand') ? 2 : 6 + o.hills * fade * rolling
    elevation[key(cell)] = Math.round(h)
  }
  // Limit steep edges, including the inner banks, without changing any water vertex.
  for (const order of [cells, [...cells].reverse()]) {
    for (const cell of order) {
      const k = key(cell)
      if (!elevation[k]) continue
      elevation[k] = Math.min(
        elevation[k],
        6 + Math.min(elevation[k - 1], elevation[k + 1], elevation[k - 64], elevation[k + 64]),
      )
      cell.h = elevation[k]
    }
  }
  if (robot && o.fishing) {
    for (const [i, t] of pools.entries()) {
      const inset = Math.floor(t.w / 4)
      const z = i === 2 ? t.z + t.d - 1 : t.z
      spots.push(
        { ...point(t.x + inset, z), fish: i === 1 ? 'freshfish' : 'saltfish' },
        { ...point(t.x + t.w - 1 - inset, z), fish: i === 1 ? 'saltfish' : 'freshfish' },
      )
    }
  }
  return { cells, spots, ferry: o.ferry }
}
export function islandTerrain(square: Square, catalog: Catalog, island: Island): MapChange[] {
  const f = floors(catalog)
  checkOcean(square, f.water)
  const dock = island.ferry ? assetId(catalog, 'flo', 'woodenfloor') + 1 : 0
  return island.cells
    .filter((t) => t.surface !== 'water')
    .map(({ x, z, h, surface }) => ({
      kind: 'tile',
      at: point(x, z),
      tile: { ...emptyTile, h, u: surface === 'sand' ? f.sand : f.grass, o: surface === 'dock' ? dock : 0 },
    }))
}
