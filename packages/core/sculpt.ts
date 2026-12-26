import { baseHeight } from './height.ts'
import { floors, point } from './island.ts'
import {
  emptyTile,
  key,
  origin,
  checkPoint,
  type Square,
  type Point,
  type Tile,
  type MapChange,
} from '../formats/map.ts'
import type { Catalog } from '../formats/definitions.ts'

export const modes = ['Land', 'Water', 'Sand', 'Raise', 'Lower', 'Flatten', 'Smooth'] as const
export type SculptMode = (typeof modes)[number]

export function sculpt(
  square: Square,
  map: string,
  catalog: Catalog,
  cells: Point[],
  start: Point,
  mode: SculptMode,
  strength: number,
): MapChange[] {
  const f = floors(catalog)
  const offset = origin(map)
  const changes = new Map<number, Tile>()
  const original = (p: Point) => square.land.get(key(p)) ?? emptyTile
  const current = (p: Point) => changes.get(key(p)) ?? original(p)
  const height = (p: Point) => {
    const h = original(p).h
    return h === 1 ? 0 : h || baseHeight(p.x + offset.x, p.z + offset.z) * 16
  }
  const vertices = new Map<number, Point>()
  const surface = mode === 'Land' || mode === 'Water' || mode === 'Sand'
  for (const at of cells) {
    checkPoint(at)
    if (at.level !== 0) throw Error('Sculpt terrain on plane 0.')
    if (surface) {
      const t = original(at)
      const wet = mode === 'Water'
      const flags = wet ? t.flags | 1 : t.flags & ~1
      if (flags > 32) throw Error('Cannot block water on flags 32. No tiles changed.')
      changes.set(key(at), {
        ...t,
        u: wet ? t.u || f.grass : mode === 'Land' ? f.grass : f.sand,
        o: wet ? f.water : 0,
        shape: 0,
        rotation: 0,
        flags,
      })
      if (!wet) continue
      if (at.x === 63 || at.z === 63)
        throw Error('Water needs all four corners in this square. Move one tile inward.')
    }
    for (let x = at.x; x <= Math.min(63, at.x + 1); x++)
      for (let z = at.z; z <= Math.min(63, at.z + 1); z++) vertices.set(key(point(x, z)), point(x, z))
  }
  // Read all heights from the same snapshot, updating each shared corner at most once.
  for (const [k, p] of vertices) {
    const { x, z } = p
    let h = height(p)
    if (mode === 'Water') h = 0
    else {
      if (
        !x ||
        !z ||
        [p, point(x - 1, z), point(x, z - 1), point(x - 1, z - 1)].some((q) => current(q).o === f.water)
      )
        continue
      if (mode === 'Flatten') h = height(start)
      else if (mode === 'Smooth') {
        const neighbors = [point(x - 1, z), point(x, z - 1)]
        if (x < 63) neighbors.push(point(x + 1, z))
        if (z < 63) neighbors.push(point(x, z + 1))
        const mean = neighbors.reduce((sum, n) => sum + height(n), 0) / neighbors.length
        h += Math.max(-strength, Math.min(strength, mean - h))
      } else h = mode === 'Raise' ? Math.max(2, h + strength) : h - strength
    }
    changes.set(k, { ...current(p), h: Math.max(1, Math.min(255, Math.round(h))) })
  }
  const result: MapChange[] = []
  for (const [k, tile] of changes) {
    const at = point(k >> 6, k & 63),
      prev = original(at)
    if ((Object.keys(tile) as (keyof Tile)[]).some((field) => tile[field] !== prev[field]))
      result.push({ kind: 'tile', at, tile })
  }
  return result
}
