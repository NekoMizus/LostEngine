import { baseHeight } from './height.ts'
import { floors, point } from './island.ts'
import type { Region } from './api.ts'
import type { BrushCell } from './tools.ts'
import { emptyTile, key, squareName, type Point, type Tile } from '../formats/map.ts'
import type { Catalog } from '../formats/definitions.ts'

export const modes = ['Land', 'Water', 'Sand', 'Raise', 'Lower', 'Flatten', 'Smooth'] as const
export type SculptMode = (typeof modes)[number]
export type Corner = Point & { amount: number }

const id = (p: Point) => p.x + ',' + p.z
const owner = (p: Point) => squareName(p.x, p.z)
const index = (p: Point) => key(point(p.x & 63, p.z & 63))
export function adjacent({ x, z, level }: Point) {
  return [
    { x: x - 1, z, level },
    { x: x + 1, z, level },
    { x, z: z - 1, level },
    { x, z: z + 1, level },
  ]
}
const touching = ({ x, z }: Point) => [point(x, z), point(x - 1, z), point(x, z - 1), point(x - 1, z - 1)]

export function walkableBank(tile: Tile | undefined, water: number) {
  return !!tile && tile.o !== water && !(tile.flags & 1)
}

export function guardFishingSpot(
  water: number,
  spot: Point,
  banks: Point[],
  before: (at: Point) => Tile | undefined,
  after: (at: Point) => Tile | undefined,
) {
  if (before(spot)?.o !== water) return
  if (after(spot)?.o !== water)
    throw Error('This would strand a fishing spot. Remove the spawn before changing its water tile.')
  const accessible = (read: typeof before) => banks.some((at) => walkableBank(read(at), water))
  if (accessible(before) && !accessible(after)) throw Error('Keep a walkable bank beside each fishing spot.')
}

// Resolve write owners and read-only dependencies before looking at any draft.
export function sculptFootprint(
  cells: BrushCell[],
  start: Point,
  mode: SculptMode,
  strength: number,
  maps: { has(name: string): boolean },
) {
  const names = new Set([owner(start)])
  const corners = new Map<string, Corner>()
  const spots = new Map<string, Point>()
  const surface = mode === 'Land' || mode === 'Sand' || mode === 'Water'
  for (const at of cells) {
    names.add(owner(at))
    if (surface) spots.set(id(at), at)
    if (mode === 'Land' || mode === 'Sand') continue
    // A new water tile can take the last bank of a spot across a seam.
    if (mode === 'Water') {
      for (const p of adjacent(at)) if (maps.has(owner(p))) spots.set(id(p), p)
    }
    const amount = Math.round(strength * (mode === 'Raise' || mode === 'Lower' ? (at.weight ?? 1) : 1))
    if (!amount) continue
    for (let x = at.x; x <= at.x + 1; x++)
      for (let z = at.z; z <= at.z + 1; z++) {
        const p = point(x, z)
        if ((corners.get(id(p))?.amount ?? 0) < amount) corners.set(id(p), { ...p, amount })
      }
  }
  if (mode === 'Water')
    for (const p of spots.values()) {
      names.add(owner(p))
      for (const q of adjacent(p)) if (maps.has(owner(q))) names.add(owner(q))
    }
  for (const p of corners.values()) {
    names.add(owner(p))
    if (mode !== 'Water') for (const q of touching(p)) names.add(owner(q))
    if (mode === 'Smooth') for (const q of adjacent(p)) names.add(owner(q))
  }
  return { cells, start, mode, surface, corners: [...corners.values()], names: [...names], spots }
}

export type SculptFootprint = ReturnType<typeof sculptFootprint>

export function sculpt(
  region: Region,
  catalog: Catalog,
  brush: SculptFootprint,
  isFishing: (id: number) => boolean,
) {
  const { cells, start, mode, surface, corners, names, spots } = brush
  if (start.level !== 0 || cells.some((p) => p.level !== 0)) throw Error('Sculpt terrain on plane 0.')
  for (const name of names) if (!region[name]) throw Error('Missing square ' + name)
  const f = floors(catalog)
  const changes = new Map<string, { at: Point; tile: Tile }>()
  const protectedCorners = new Set<Corner>()
  const original = (p: Point) => region[owner(p)]?.land.get(index(p))
  const current = (p: Point) => changes.get(id(p))?.tile ?? original(p)
  const height = (p: Point) => {
    const h = original(p)?.h
    return h === 1 ? 0 : h || baseHeight(p.x, p.z) * 16
  }
  if (surface)
    for (const at of cells) {
      const t = original(at) ?? emptyTile
      const wet = mode === 'Water'
      const flags = wet ? t.flags | 1 : t.flags & ~1
      if (flags > 32) throw Error('Cannot block water on flags 32. No tiles changed.')
      changes.set(id(at), {
        at,
        tile: {
          ...t,
          u: wet ? t.u || f.grass : mode === 'Land' ? f.grass : f.sand,
          o: wet ? f.water : 0,
          shape: 0,
          rotation: 0,
          flags,
        },
      })
    }
  for (const p of spots.values()) {
    if (region[owner(p)].npcs.get(index(p))?.some(isFishing))
      guardFishingSpot(f.water, p, mode === 'Water' ? adjacent(p) : [], original, current)
  }
  // All samples, including the smoothing halo, come from the same snapshot.
  for (const p of corners) {
    let h = 0
    if (mode !== 'Water') {
      if (touching(p).some((q) => original(q)?.o === f.water)) {
        protectedCorners.add(p)
        continue
      }
      h = height(mode === 'Flatten' ? start : p)
      if (mode === 'Smooth') {
        const mean = adjacent(p).reduce((sum, n) => sum + height(n), 0) / 4
        h += Math.max(-p.amount, Math.min(p.amount, mean - h))
      } else if (mode === 'Raise') h = Math.max(2, h + p.amount)
      else if (mode === 'Lower') h -= p.amount
    }
    const tile = { ...(current(p) ?? emptyTile), h: Math.max(1, Math.min(255, Math.round(h))) }
    changes.set(id(p), { at: p, tile })
  }
  for (const [k, { at, tile }] of changes) {
    const prev = original(at) ?? emptyTile
    if ((Object.keys(tile) as (keyof Tile)[]).every((field) => tile[field] === prev[field])) changes.delete(k)
  }
  return { changes, protectedCorners }
}
