import { modelNames, type Definition } from '../formats/definitions.ts'
import {
  emptyTile,
  key,
  modify,
  origin,
  readMap,
  squareName,
  type Placement,
  type Point,
  type MapChange,
  type Square,
} from '../formats/map.ts'
import type { Region } from './api.ts'

// Clockwise from JM2 angle zero. Even indices are straight wall directions.
export const directions = [
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
] as const
export const compass = ['W', 'NW', 'N', 'NE', 'E', 'SE', 'S', 'SW']
export function neighbor(p: Point, direction: number): Point {
  const [dx, dz] = directions[direction]
  return { x: p.x + dx, z: p.z + dz, level: p.level }
}
export type CollisionCatalog = { definitions: Map<number, Definition>; names: Set<string> }
export type Obstacle = {
  map: string
  loc: Placement
  def?: Definition
  movement: boolean
  projectiles: boolean
  unknown: boolean
  // Bit per outgoing wall direction. Zero represents a solid footprint.
  sides: number
}
export type CollisionIndex = { region: Region; level: number; cells: Map<string, Obstacle[]> }
export function terrainAt({ region, level }: CollisionIndex, x: number, z: number) {
  const map = squareName(x, z)
  const square = region[map]
  if (!square) return
  const at = { x: x & 63, z: z & 63, level: 1 }
  const link = square.land.get(key(at))?.flags ?? 0
  at.level = level + Number(!!(link & 2))
  const tile = square.land.get(key(at)) ?? emptyTile
  return { map, at, tile, link }
}

function active(d: Definition, names: Set<string>) {
  if (d.fields.active !== undefined) return d.fields.active === 'yes'
  return Object.keys(d.fields).some((k) => /^op[1-5]$/.test(k)) || modelNames(d, 10, names).length > 0
}

export function buildCollisionIndex(
  region: Region,
  catalog: CollisionCatalog,
  level: number,
): CollisionIndex {
  const cells = new Map<string, Obstacle[]>()
  function add(x: number, z: number, b: Obstacle) {
    const id = x + ',' + z
    const list = cells.get(id)
    if (list) list.push(b)
    else cells.set(id, [b])
  }
  for (const [map, square] of Object.entries(region)) {
    const o = origin(map)
    for (const loc of square.locs) {
      const { shape, angle } = loc
      if (loc.level < level || loc.level > level + 1 || (shape >= 4 && shape <= 8)) continue
      const link = square.land.get(key({ ...loc, level: 1 }))?.flags ?? 0
      if (loc.level - Number(!!(link & 2)) !== level) continue
      const x = o.x + loc.x,
        z = o.z + loc.z
      const def = catalog.definitions.get(loc.id)
      const fields = def?.fields
      const movement = !!def && fields?.blockwalk !== 'no' && (shape !== 22 || active(def, catalog.names))
      const projectiles = movement && shape !== 22 && fields?.blockrange !== 'no'
      const entry = { map, loc, def, movement, projectiles, unknown: !def, sides: 0 }
      if (shape < 4) {
        const first = angle * 2 + Number(shape === 1 || shape === 3)
        for (const side of shape === 2 ? [first, (first + 2) % 8] : [first]) {
          const [dx, dz] = directions[side]
          entry.sides |= 1 << side
          add(x + dx, z + dz, { ...entry, sides: 1 << ((side + 4) % 8) })
        }
        add(x, z, entry)
        continue
      }
      if (def && !movement) continue
      let width = Number(fields?.width ?? 1),
        length = Number(fields?.length ?? 1)
      if (shape === 22) width = length = 1
      if (![width, length].every((n) => Number.isInteger(n) && n > 0 && n <= 255)) {
        add(x, z, { ...entry, unknown: true })
        continue
      }
      if (angle % 2) [width, length] = [length, width]
      for (let dx = 0; dx < width; dx++) for (let dz = 0; dz < length; dz++) add(x + dx, z + dz, entry)
    }
  }
  return { region, level, cells }
}

export type ActorSize = 1 | 2
// Offsets from the southwest anchor and incoming wall faces, shared by the
// detailed inspector and the route search. A corner checks three faces.
// On a diagonal a 2×2 actor sweeps five faces at each flanking tile.
export function stepChecks(direction: number, size: ActorSize) {
  const [dx, dz] = directions[direction]
  function probe(x: number, z: number, travel: number, radius: number) {
    let sides = 0
    for (let i = -radius; i <= radius; i++) sides |= 1 << ((travel + 4 + i) % 8)
    return { x, z, sides }
  }
  if (size === 1 && !(dx && dz)) return [probe(dx, dz, direction, 0)]
  const x = dx > 0 ? size : -1
  const z = dz > 0 ? size : -1
  if (!dz) return [probe(x, 0, dx < 0 ? 7 : 5, 1), probe(x, 1, dx < 0 ? 1 : 3, 1)]
  if (!dx) return [probe(0, z, dz < 0 ? 7 : 1, 1), probe(1, z, dz < 0 ? 5 : 3, 1)]
  const flank = (size - 1) * 2
  return [
    probe(x, z - dz, dx < 0 ? 0 : 4, flank),
    probe(x - dx, z, dz < 0 ? 6 : 2, flank),
    probe(x, z, direction, 1),
  ]
}

export function inspectStep(index: CollisionIndex, from: Point, to: Point, size: ActorSize = 1) {
  const dx = to.x - from.x,
    dz = to.z - from.z
  const direction = directions.findIndex(([x, z]) => dx === x && dz === z)
  if (direction < 0 || from.level !== index.level || to.level !== index.level)
    throw Error('Choose adjacent tiles on the same effective plane.')
  const missing = new Set<string>()
  const obstacles = new Map<string, Obstacle>()
  const terrain: NonNullable<ReturnType<typeof terrainAt>>[] = []
  function check(p: Point, sides: number) {
    const ground = terrainAt(index, p.x, p.z)
    if (ground) terrain.push(ground)
    else missing.add(squareName(p.x, p.z))
    for (const b of index.cells.get(p.x + ',' + p.z) ?? []) {
      if (!b.sides || b.sides & sides) obstacles.set(b.map + ':' + b.loc.line, b)
    }
  }
  for (let x = from.x; x < from.x + size; x++)
    for (let z = from.z; z < from.z + size; z++) {
      const map = squareName(x, z)
      if (!index.region[map]) missing.add(map)
    }
  for (const { x, z, sides } of stepChecks(direction, size))
    check({ x: from.x + x, z: from.z + z, level: index.level }, sides)
  const rows = [...obstacles.values()]
  const unknown = !!missing.size || rows.some((b) => b.unknown)
  function status(blocked: boolean) {
    return unknown ? 'Unknown' : blocked ? 'Blocked' : 'Open'
  }
  return {
    movement: status(terrain.some((t) => t.tile.flags & 1) || rows.some((b) => b.movement)),
    projectiles: status(rows.some((b) => b.projectiles)),
    rows,
    terrain,
    missing: [...missing],
  }
}

export function fitsWall(d: Definition, shape: number, names: Set<string>) {
  return d.kind === 'loc' && d.id >= 0 && d.id <= 32766 && shape < 4 && modelNames(d, shape, names).length > 0
}

export type Fix =
  | { kind: 'terrain'; at: Point; block: boolean }
  | { kind: 'rotate'; loc: Placement; turns: 1 | -1 }
  | { kind: 'replace'; loc: Placement; id: number }
  | { kind: 'remove'; loc: Placement }

export function collisionTile(square: Square, at: Point, block: boolean): MapChange {
  const tile = square.land.get(key(at)) ?? emptyTile
  const flags = block ? tile.flags | 1 : tile.flags & ~1
  if (flags > 32) throw Error('Cannot add a movement block to flags 32. No tiles changed.')
  return { kind: 'tile', at, tile: { ...tile, flags } }
}

export function previewFix(square: Square, map: string, fix: Fix, catalog: CollisionCatalog) {
  let change: MapChange
  if (fix.kind === 'terrain') change = collisionTile(square, fix.at, fix.block)
  else {
    const before = fix.loc
    if (before.shape >= 4 || !square.locs.includes(before)) throw Error('Select a current wall row.')
    change = { kind: 'loc', before }
    if (fix.kind === 'rotate') change.after = { ...before, angle: (before.angle + fix.turns + 4) % 4 }
    if (fix.kind === 'replace') {
      const d = catalog.definitions.get(fix.id)
      if (!d || !fitsWall(d, before.shape, catalog.names)) throw Error('Choose compatible wall scenery.')
      change.after = { ...before, id: fix.id }
    }
  }
  const source = modify(square.source, change)
  if (source === square.source) throw Error('This edit would not change the map.')
  return { map, square, fix, change, after: readMap(source) }
}
export type CollisionPreview = ReturnType<typeof previewFix>
