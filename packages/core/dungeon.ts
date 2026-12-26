import { key, origin, type MapChange, type Point, type Square } from '../formats/map.ts'
import { buildingSite, type RoomCatalog } from './room.ts'
import type { Area } from './tools.ts'

export type DungeonOptions = {
  seed: number
  rooms: number
  min: number
  max: number
  corridor: number
  floor: string
  wall: string
}
export const dungeonDefaults: DungeonOptions = {
  seed: 289,
  rooms: 6,
  min: 3,
  max: 7,
  corridor: 2,
  floor: 'darkstone',
  wall: 'castlewall',
}
type Cell = { x: number; z: number }
type Box = Cell & { width: number; length: number }
type Wall = Cell & { shape: number; angle: number }

// Relative to the southwest corner. Each partition leaves a one-tile gap between its children.
export function generateDungeon(width: number, length: number, options: DungeonOptions) {
  const { min, max, corridor, rooms: count } = options
  let seed = options.seed
  function range(n: number, lo: number, hi: number, label: string) {
    if (!Number.isInteger(n) || n < lo || n > hi)
      throw Error(label + ' must be a whole number from ' + lo + ' to ' + hi + '.')
  }
  range(seed, 0, 999999, 'Seed')
  range(width, 5, 64, 'Area width')
  range(length, 5, 64, 'Area length')
  range(min, 3, 62, 'Minimum room size')
  range(max, min, 62, 'Maximum room size')
  range(corridor, 1, min, 'Corridor width')
  const slots = (size: number) => Math.floor((size + 1) / (min + 1))
  const capacity = slots(width - 2) * slots(length - 2)
  if (!capacity) throw Error('Enlarge the area or reduce the minimum room size. Leave a one-tile perimeter.')
  range(count, 1, capacity, 'Room count for this area and minimum size')
  const random = (lo: number, hi: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return lo + Math.floor((seed / 4294967296) * (hi - lo + 1))
  }
  const index = (x: number, z: number) => x * length + z
  const open = new Set<number>()
  const carve = (x: number, z: number, w: number, h: number) => {
    for (let i = x; i < x + w; i++) for (let j = z; j < z + h; j++) open.add(index(i, j))
  }
  // Return the southwest corner of a corridor-width square in each room.
  const center = (r: Box) => ({
    x: r.x + Math.floor((r.width - corridor) / 2),
    z: r.z + Math.floor((r.length - corridor) / 2),
  })
  function partition(x: number, z: number, w: number, h: number, n: number): Box[] {
    if (n === 1) {
      const rw = random(min, Math.min(w, max)),
        rh = random(min, Math.min(h, max))
      const room = { x: random(x, x + w - rw), z: random(z, z + h - rh), width: rw, length: rh }
      carve(room.x, room.z, rw, rh)
      return [room]
    }
    const across = slots(h) < 2 || (slots(w) >= 2 && (w === h ? !!random(0, 1) : w > h))
    const span = across ? w : h
    const capacityAt = (cut: number) => slots(cut) * slots(across ? h : w)
    // Only consider feasible cuts. A split on a slot boundary always preserves full capacity.
    const cuts: number[] = []
    for (let i = min; i < span - min; i++) if (capacityAt(i) + capacityAt(span - i - 1) >= n) cuts.push(i)
    const cut = cuts[random(0, cuts.length - 1)],
      rest = span - cut - 1
    const left = Math.max(
      1,
      n - capacityAt(rest),
      Math.min(n - 1, capacityAt(cut), Math.round((n * cut) / span)),
    )
    const a = partition(x, z, across ? cut : w, across ? h : cut, left)
    const b = across
      ? partition(x + cut + 1, z, rest, h, n - left)
      : partition(x, z + cut + 1, w, rest, n - left)
    let best = Infinity,
      p = center(a[0]),
      q = center(b[0])
    for (const r of a)
      for (const s of b) {
        const from = center(r),
          to = center(s)
        const distance = Math.abs(from.x - to.x) + Math.abs(from.z - to.z)
        if (distance < best) {
          best = distance
          p = from
          q = to
        }
      }
    const horizontalFirst = random(0, 1)
    carve(Math.min(p.x, q.x), horizontalFirst ? p.z : q.z, Math.abs(p.x - q.x) + corridor, corridor)
    carve(horizontalFirst ? q.x : p.x, Math.min(p.z, q.z), corridor, Math.abs(p.z - q.z) + corridor)
    return [...a, ...b]
  }
  const rooms = partition(1, 1, width - 2, length - 2, count)
  const across = width >= length
  const axis = across ? 'x' : 'z'
  const end = (across ? width : length) - 1
  const centers = rooms.map(center).sort((a, b) => a[axis] - b[axis])
  function gate(last: boolean) {
    const p = last ? centers.at(-1)! : centers[0]
    const start = last ? p[axis] : 0
    const size = last ? end - start + 1 : p[axis] + 1
    if (across) carve(start, p.z, size, corridor)
    else carve(p.x, start, corridor, size)
    return Array.from({ length: corridor }, (_, i) =>
      across ? { x: last ? end : 0, z: p.z + i } : { x: p.x + i, z: last ? end : 0 },
    )
  }
  const entrance = gate(false),
    exit = gate(true)
  const reachable = new Set([index(entrance[0].x, entrance[0].z)])
  for (const k of reachable) {
    const z = k % length
    for (const next of [k - length, k + length, z ? k - 1 : k, z < length - 1 ? k + 1 : k])
      if (open.has(next)) reachable.add(next)
  }
  if (reachable.size !== open.size) throw Error('Disconnected dungeon. Try another seed.')
  // Own each shared edge once, on its east or south tile. Even a one-wide passage
  // therefore needs at most one wall placement per tile (west + north = shape 2).
  const walls: Wall[] = []
  for (let x = 0; x < width; x++)
    for (let z = 0; z < length; z++) {
      const cell = open.has(index(x, z))
      const west = x > 0 && open.has(index(x - 1, z)) !== cell
      const north = z < length - 1 && open.has(index(x, z + 1)) !== cell
      if (west || north) walls.push({ x, z, shape: west && north ? 2 : 0, angle: west ? 0 : 1 })
    }
  return { width, length, rooms, entrance, exit, reachable, walls }
}
export type DungeonLayout = ReturnType<typeof generateDungeon>

export function projectDungeon(square: Square, area: Area, catalog: RoomCatalog, options: DungeonOptions) {
  const { width, length, anchor, map } = area
  const layout = generateDungeon(width, length, options)
  const { level } = anchor
  const x0 = anchor.x + area.cells[0].x,
    z0 = anchor.z + area.cells[0].z
  const o = origin(map)
  const world = (p: Cell): Point => ({ x: x0 + p.x, z: z0 + p.z, level })
  const local = (p: Cell): Point => ({ x: x0 + p.x - o.x, z: z0 + p.z - o.z, level })
  const issues = new Set<string>()
  for (const kind of ['floor', 'wall'] as const) {
    const issue = catalog.issue(kind, options[kind])
    if (issue) issues.add(issue)
  }
  const invalid = new Set<Cell>()
  const changes: MapChange[] = []
  const floor = catalog.index.flo.names.get(options.floor)
  const wall = catalog.index.loc.names.get(options.wall)
  const { height, occupied, tile, inside } = buildingSite(square, map, catalog, level, false)
  const base = height(x0, z0, level)
  function conflict(p: Cell, msg: string) {
    issues.add(msg)
    invalid.add(p)
  }
  function check(cell: Cell, approach: boolean) {
    const p = world(cell)
    if (!inside(p)) return conflict(cell, 'Keep the dungeon and both approaches in the active square.')
    const k = key(local(cell))
    const t = tile(p)
    if (occupied.has(k)) conflict(cell, 'Scenery overlaps the dungeon or an approach.')
    if (square.npcs.has(k) || square.objects.has(k)) conflict(cell, 'Move NPCs and ground items first.')
    if (t.flags & 1) conflict(cell, 'Clear blocked tiles first.')
    if (tile({ ...p, level: 1 }).flags & 2) conflict(cell, 'Move away from bridges.')
    if (approach) {
      if (level && !t.u && !t.o) conflict(cell, 'Add a floor at each upper-plane approach.')
      return
    }
    if (t.o) conflict(cell, 'Clear existing overlays first.')
    if (!inside({ ...p, x: p.x + 1, z: p.z + 1 }))
      conflict(cell, 'Leave one tile at the north and east edges for foundation corners.')
    else
      for (const x of [p.x, p.x + 1])
        for (const z of [p.z, p.z + 1])
          if (height(x, z, level) !== base) conflict(cell, 'Flatten the entire foundation first.')
    const walk = layout.reachable.has(cell.x * length + cell.z)
    const flags = walk ? t.flags : t.flags | 1
    if (flags > 32) conflict(cell, 'Blocking would exceed the tile flag limit.')
    if (!floor) return
    const next = { ...t, flags }
    if (walk) {
      if (floor.fields.overlay === 'yes') next.o = floor.id + 1
      else next.u = floor.id + 1
    }
    if (flags !== t.flags || next.u !== t.u || next.o !== t.o)
      changes.push({ kind: 'tile', at: local(cell), tile: next })
  }
  for (let x = 0; x < width; x++) for (let z = 0; z < length; z++) check({ x, z }, false)
  for (const p of [...layout.entrance, ...layout.exit])
    check(width >= length ? { ...p, x: p.x === 0 ? -1 : width } : { ...p, z: p.z === 0 ? -1 : length }, true)
  if (wall)
    for (const p of layout.walls)
      changes.push({
        kind: 'loc',
        after: { ...local(p), id: wall.id, line: 0, shape: p.shape, angle: p.angle },
      })
  return {
    layout,
    entrance: world(layout.entrance[0]),
    exit: world(layout.exit[0]),
    invalid: [...invalid],
    issues: [...issues],
    changes,
  }
}
export type DungeonPlan = ReturnType<typeof projectDungeon>
export function dungeonChanges(plan: DungeonPlan) {
  if (plan.issues.length) throw Error(plan.issues.join(' '))
  return plan.changes
}
