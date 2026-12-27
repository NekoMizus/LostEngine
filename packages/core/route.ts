import {
  directions,
  inspectStep,
  stepChecks,
  terrainAt,
  type ActorSize,
  type CollisionIndex,
} from './collision.ts'
import { squareName, type Point } from '../formats/map.ts'
import { stroke } from './tools.ts'

export type RouteOptions = { size: ActorSize; limit: 32 | 64 | 128 }
export type Route = { start: Point; end?: Point }
export type RouteResult = {
  status: 'Reachable' | 'Unknown territory' | 'Unreachable within search area' | 'Outside search limit'
  path: Point[]
  distance?: number
  failure?: { from: Point; to: Point; step: ReturnType<typeof inspectStep> }
}

export function routeMaps(start: Point, limit: number) {
  const names: string[] = []
  const left = start.x - limit / 2,
    bottom = start.z - limit / 2
  for (let x = left & ~63; x < left + limit; x += 64)
    for (let z = bottom & ~63; z < bottom + limit; z += 64) names.push(squareName(x, z))
  return names
}

type AvoidTile = (ground: NonNullable<ReturnType<typeof terrainAt>>) => boolean

function firstFailure(index: CollisionIndex, start: Point, end: Point, size: ActorSize, avoid?: AvoidTile) {
  const tiles = new Map<string, Point>()
  stroke(tiles, start, end, 1)
  let from = start
  for (const to of tiles.values()) {
    if (from.x === to.x && from.z === to.z) continue
    const step = inspectStep(index, from, to, size)
    if (avoid && step.terrain.some(avoid)) step.movement = 'Blocked'
    if (step.movement !== 'Open') return { from, to, step }
    from = to
  }
}

// Revision 289 searches cardinal steps before diagonals. Every move costs one.
const order = [0, 4, 6, 2, 7, 5, 1, 3]

export function findRoute(
  index: CollisionIndex,
  start: Point,
  end: Point,
  { size, limit, avoid }: RouteOptions & { avoid?: AvoidTile },
): RouteResult {
  if (start.level !== index.level || end.level !== index.level)
    throw Error('Choose route endpoints on the same effective plane.')
  const left = start.x - limit / 2,
    bottom = start.z - limit / 2
  const last = limit - size
  if (end.x < left || end.z < bottom || end.x > left + last || end.z > bottom + last)
    return { status: 'Outside search limit', path: [] }
  const failure = firstFailure(index, start, end, size, avoid)
  for (let x = start.x; x < start.x + size; x++)
    for (let z = start.z; z < start.z + size; z++)
      if (!index.region[squareName(x, z)]) return { status: 'Unknown territory', path: [], failure }

  // Cache the eight incoming faces per tile. Keep known and uncertain
  // obstacles separate so an unknown row cannot erase a definite blocker.
  const count = limit * limit
  const blocked = new Uint8Array(count),
    unknown = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const x = left + (i % limit),
      z = bottom + Math.floor(i / limit)
    const ground = terrainAt(index, x, z)
    if (!ground) unknown[i] = 255
    else if (ground.tile.flags & 1 || avoid?.(ground)) blocked[i] = 255
    for (const row of index.cells.get(x + ',' + z) ?? []) {
      if (row.unknown) unknown[i] |= row.sides || 255
      else if (row.movement) blocked[i] |= row.sides || 255
    }
  }
  const moves = order.map((d) => ({
    dx: directions[d][0],
    dz: directions[d][1],
    checks: stepChecks(d, size).map(({ x, z, sides }) => ({ offset: x + z * limit, sides })),
  }))
  const source = (limit / 2) * (limit + 1)
  const target = end.x - left + (end.z - bottom) * limit
  const queue = new Int32Array(count),
    parent = new Int32Array(count)
  let uncertain = false
  function search(allowUnknown: boolean) {
    parent.fill(-1)
    parent[source] = source
    queue[0] = source
    let tail = 1
    for (let head = 0; head < tail; head++) {
      const current = queue[head]
      if (current === target) return true
      const x = current % limit,
        z = Math.floor(current / limit)
      move: for (const { dx, dz, checks } of moves) {
        if (x + dx < 0 || x + dx > last || z + dz < 0 || z + dz > last) continue
        const next = current + dx + dz * limit
        if (parent[next] !== -1) continue
        for (const { offset, sides } of checks) {
          if (blocked[current + offset] & sides) continue move
          if (!allowUnknown && unknown[current + offset] & sides) {
            uncertain = true
            continue move
          }
        }
        parent[next] = current
        queue[tail++] = next
      }
    }
    return false
  }
  if (!search(false))
    return {
      status: uncertain && search(true) ? 'Unknown territory' : 'Unreachable within search area',
      path: [],
      failure,
    }
  const path = [end]
  for (let i = target; i !== source;) {
    i = parent[i]
    path.push({ x: left + (i % limit), z: bottom + Math.floor(i / limit), level: index.level })
  }
  return { status: 'Reachable', path: path.reverse(), distance: path.length - 1, failure }
}
