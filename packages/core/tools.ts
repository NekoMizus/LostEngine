import type { Project } from './api.ts'
import type { Definition } from '../formats/definitions.ts'
import {
  emptyTile,
  key,
  origin,
  squareName,
  type Square,
  type MapChange,
  type Tile,
  type Placement,
  type Point,
} from '../formats/map.ts'

// Use the primary placement as the pivot, preserving relative world offsets.
export function arrange(items: Placement[], target: Point, turns: number) {
  const pivot = items[0]
  return items.map((p) => {
    let x = p.x - pivot.x,
      z = p.z - pivot.z
    for (let i = 0; i < (turns + 4) % 4; i++) [x, z] = [z, -x]
    return {
      ...p,
      x: target.x + x,
      z: target.z + z,
      level: target.level + p.level - pivot.level,
      angle: (p.angle + turns + 4) % 4,
    }
  })
}

export type BrushCell = Point & { weight?: number }
export type BrushShape = 'Square' | 'Circle'

export function stroke(
  points: Map<string, BrushCell>,
  from: Point,
  to: Point,
  size: number,
  shape: BrushShape = 'Square',
  falloff = false,
) {
  const steps = Math.max(1, Math.abs(to.x - from.x), Math.abs(to.z - from.z))
  const r = Math.floor(size / 2)
  for (let i = 0; i <= steps; i++) {
    const cx = Math.round(from.x + ((to.x - from.x) * i) / steps)
    const cz = Math.round(from.z + ((to.z - from.z) * i) / steps)
    for (let x = cx - r; x <= cx + r; x++)
      for (let z = cz - r; z <= cz + r; z++) {
        const distance =
          shape === 'Circle' ? Math.hypot(x - cx, z - cz) : Math.max(Math.abs(x - cx), Math.abs(z - cz))
        if (distance > r) continue
        const id = to.level + ':' + x + ',' + z
        const weight = falloff ? 1 - distance / (r + 1) : 1
        const previous = points.get(id)
        if (previous && (previous.weight ?? 1) >= weight) continue
        const p = { x, z, level: to.level }
        points.set(id, falloff ? { ...p, weight } : p)
      }
  }
}

export function footprint(d: Definition | undefined, p: Placement) {
  let width = 1,
    length = 1
  if (p.shape === 10 || p.shape === 11) {
    width = Number(d?.fields.width) || 1
    length = Number(d?.fields.length) || 1
    if (p.angle % 2) [width, length] = [length, width]
  }
  return { width, length }
}

export const areaDefaults = { floors: true, blocking: false, scenery: true, npcs: false, items: false }
export type AreaLayers = typeof areaDefaults
type Cell = {
  x: number
  z: number
  tile: Tile
  npcs: number[]
  items: { id: number; count: number }[]
}
export type Area = {
  map: string
  anchor: Point
  width: number
  length: number
  cells: Cell[]
  locs: (Placement & { width: number; length: number })[]
}
export type AreaStamp = { area: Area; layers: AreaLayers; move: boolean }

export const maxSpacing = 8
export function areaBounds(area: Area) {
  const x = area.anchor.x + area.cells[0].x,
    z = area.anchor.z + area.cells[0].z
  return { x, z, east: x + area.width - 1, north: z + area.length - 1 }
}

// Anchors are southwest corners. Include nearby anchors even when the camera cannot see them.
export function biomeMaps(project: Project, area: Area) {
  let extent = 1
  for (const d of project.catalog.loc ?? [])
    for (const v of [d.fields.width, d.fields.length]) if (Number.isInteger(+v)) extent = Math.max(extent, +v)
  const { x, z, east, north } = areaBounds(area)
  return project.maps.filter((name) => {
    const o = origin(name)
    return (
      o.x <= east + maxSpacing &&
      o.z <= north + maxSpacing &&
      o.x + 63 + extent - 1 >= x - maxSpacing &&
      o.z + 63 + extent - 1 >= z - maxSpacing
    )
  })
}

function localPoint(p: Point) {
  return { level: p.level, x: p.x & 63, z: p.z & 63 }
}

// The first corner is the pivot, even when dragging west or south.
export function captureArea(
  square: Square,
  map: string,
  anchor: Point,
  end: Point,
  definitions: Map<number, Definition>,
): Area {
  if (anchor.level !== end.level || [anchor, end].some((p) => squareName(p.x, p.z) !== map))
    throw Error('Select an area inside the active square and plane.')
  const cells: Cell[] = []
  const keys = new Set<number>()
  const width = Math.abs(end.x - anchor.x) + 1,
    length = Math.abs(end.z - anchor.z) + 1
  for (let i = 0; i < width; i++)
    for (let j = 0; j < length; j++) {
      const x = Math.min(anchor.x, end.x) + i,
        z = Math.min(anchor.z, end.z) + j
      const k = key(localPoint({ x, z, level: anchor.level }))
      keys.add(k)
      cells.push({
        x: x - anchor.x,
        z: z - anchor.z,
        tile: { ...(square.land.get(k) ?? emptyTile) },
        npcs: [...(square.npcs.get(k) ?? [])],
        items: (square.objects.get(k) ?? []).map((item) => ({ ...item })),
      })
    }
  const o = origin(map)
  const locs = square.locs
    .filter((p) => keys.has(key(p)))
    .map((p) => ({
      ...p,
      x: p.x + o.x - anchor.x,
      z: p.z + o.z - anchor.z,
      ...footprint(definitions.get(p.id), p),
    }))
  return { map, anchor: { ...anchor }, width, length, cells, locs }
}

function destination(target: Point, turns: number, x: number, z: number, width = 1, length = 1): Point {
  // Rotate the occupied tiles and use their new southwest corner as the JM2 anchor.
  for (let i = 0; i < turns; i++) {
    ;[x, z, width, length] = [z, 1 - width - x, length, width]
  }
  return { x: target.x + x, z: target.z + z, level: target.level }
}

export function projectArea(square: Square, stamp: AreaStamp, target: Point, angle: number) {
  const { area, layers, move } = stamp
  const turns = ((angle % 4) + 4) % 4
  const points = area.cells.map((c) => destination(target, turns, c.x, c.z))
  const placements: Placement[] = layers.scenery
    ? area.locs.map((p) => ({
        ...destination(target, turns, p.x, p.z, p.width, p.length),
        line: 0,
        id: p.id,
        shape: p.shape,
        angle: (p.angle + turns) % 4,
      }))
    : []
  const spawns: Point[] = []
  const overlaps = new Set<number>()
  let error = ''
  if (
    target.level !== area.anchor.level ||
    [...points, ...placements].some((p) => squareName(p.x, p.z) !== area.map)
  )
    error = 'Area outside the active square or plane.'
  const sources = new Set(
    move ? area.cells.map((c) => key(localPoint(destination(area.anchor, 0, c.x, c.z)))) : [],
  )
  const occupied = new Set<number>()
  for (const p of square.locs) if (!layers.scenery || !sources.has(key(p))) occupied.add(key(p))
  const remaining = (k: number, npc: boolean) => {
    if (sources.has(k) && (npc ? layers.npcs : layers.items)) return 0
    return (npc ? square.npcs : square.objects).get(k)?.length ?? 0
  }
  const checkOverlap = (p: Point) => {
    const k = key(localPoint(p))
    if (occupied.has(k) || remaining(k, true) || remaining(k, false)) overlaps.add(k)
  }
  for (const p of placements) checkOverlap(p)
  for (const [i, c] of area.cells.entries()) {
    const p = points[i],
      k = key(localPoint(p))
    const npcs = layers.npcs ? c.npcs.length : 0,
      items = layers.items ? c.items.length : 0
    if (npcs || items) {
      spawns.push(p)
      checkOverlap(p)
      if (remaining(k, true) + npcs > 255 || remaining(k, false) + items > 255)
        error ||= 'Too many spawns on a tile (maximum 255 per type).'
    }
    if (layers.blocking && c.tile.flags & 1 && square.land.get(k)?.flags === 32)
      error ||= 'Cannot add a movement block to flags 32.'
  }
  return { points, placements, spawns, turns, error, overlaps: overlaps.size }
}

export function areaChanges(square: Square, stamp: AreaStamp, target: Point, angle: number): MapChange[] {
  const { area, layers, move } = stamp
  const { points, placements, turns, error } = projectArea(square, stamp, target, angle)
  if (error) throw Error(error)
  if (move && !turns && target.x === area.anchor.x && target.z === area.anchor.z) return []
  const changes: MapChange[] = []
  // Accumulate one final tile per position. Clear the entire source before any writes.
  const tiles = new Map<number, { at: Point; tile: Tile }>()
  function write(c: Cell, p: Point, clear: boolean) {
    const at = localPoint(p),
      k = key(at)
    if (layers.floors || layers.blocking) {
      const tile = { ...(tiles.get(k)?.tile ?? square.land.get(k) ?? emptyTile) }
      const src = clear ? emptyTile : c.tile
      if (layers.floors) {
        tile.u = src.u
        tile.o = src.o
        tile.shape = src.shape
        tile.rotation = src.o ? (src.rotation + turns) % 4 : 0
      }
      if (layers.blocking) tile.flags = (tile.flags & ~1) | (src.flags & 1)
      tiles.set(k, { at, tile })
    }
    if (layers.npcs)
      for (const id of c.npcs) changes.push({ kind: 'spawn', at, type: 'NPC', id, count: 1, remove: clear })
    if (layers.items)
      for (const item of c.items) changes.push({ kind: 'spawn', at, type: 'OBJ', ...item, remove: clear })
  }
  if (move) {
    for (const c of area.cells) write(c, destination(area.anchor, 0, c.x, c.z), true)
    if (layers.scenery)
      for (const { width, length, ...p } of area.locs) {
        const before = { ...p, ...localPoint(destination(area.anchor, 0, p.x, p.z)) }
        changes.push({ kind: 'loc', before })
      }
  }
  area.cells.forEach((c, i) => write(c, points[i], false))
  for (const p of placements) changes.push({ kind: 'loc', after: { ...p, ...localPoint(p) } })
  for (const [k, { at, tile }] of tiles) {
    const old = square.land.get(k) ?? emptyTile
    if (
      old.u !== tile.u ||
      old.o !== tile.o ||
      old.shape !== tile.shape ||
      old.rotation !== tile.rotation ||
      old.flags !== tile.flags
    )
      changes.push({ kind: 'tile', at, tile })
  }
  return changes
}
