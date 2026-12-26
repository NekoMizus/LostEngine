import { modelNames } from '../formats/definitions.ts'
import {
  emptyTile,
  key,
  origin,
  squareName,
  type MapChange,
  type Placement,
  type Point,
  type Square,
} from '../formats/map.ts'
import type { Project } from './api.ts'
import { vertexStep } from './height.ts'
import { prefabCatalog } from './prefabs.ts'
import { footprint } from './tools.ts'

export type RoomOptions = { floor: string; wall: string; doorway: string; roof: string }
export type Outline = { start: Point; end: Point; opening?: Point }
export const timber: RoomOptions = {
  floor: 'woodenfloor',
  wall: 'timberwall',
  doorway: '',
  roof: 'thatched_timberroof',
}
const required = { wall: [0, 2], doorway: [0], roof: [12, 13, 17] }

export function roomCatalog(project: Project) {
  const index = prefabCatalog(project.catalog)
  const models = new Set(Object.keys(project.models))
  function issue(kind: keyof RoomOptions, name: string) {
    if (kind === 'floor') {
      const d = index.flo.names.get(name)
      if (!d || d.id > (d.fields.overlay === 'yes' ? 254 : 173)) return 'Choose a valid floor symbol.'
      if (d.fields.texture && !project.textures[d.fields.texture])
        return 'Missing floor texture ' + d.fields.texture + '.'
      return
    }
    if (!name && kind !== 'wall') return
    const d = index.loc.names.get(name)
    if (!d || d.id > 32766) return 'Choose a valid ' + kind + ' symbol.'
    if (kind === 'wall' && d.fields.blockwalk === 'no') return 'Choose a wall that blocks movement.'
    if (
      kind === 'doorway' &&
      (d.fields.blockwalk !== 'no' || Object.keys(d.fields).some((k) => /^op\d+$/.test(k)))
    )
      return 'Choose a nonblocking doorway without actions.'
    const missing = required[kind].filter((shape) => !modelNames(d, shape, models).length)
    if (missing.length) return name + ' lacks shape ' + missing.join(', ') + '.'
    for (const [k, v] of Object.entries(d.fields))
      if (/^retex\d+[sd]$/.test(k) && !project.textures[v]) return 'Missing texture ' + v + '.'
  }
  const kinds = Object.keys(timber) as (keyof RoomOptions)[]
  const errors = (options: RoomOptions) => kinds.flatMap((k) => issue(k, options[k]) ?? [])
  const choices = (kind: keyof RoomOptions) =>
    [...(kind === 'floor' ? index.flo : index.loc).names.keys()].filter((name) => !issue(kind, name))
  return { index, issue, choices, errors, hasTimber: project.revision === 289 && !errors(timber).length }
}
export type RoomCatalog = ReturnType<typeof roomCatalog>
export type RoomDraft = { catalog: RoomCatalog; options: RoomOptions; outline?: Outline; hideRoof: boolean }

export function buildingSite(
  square: Square,
  map: string,
  catalog: RoomCatalog,
  level: number,
  roofs: boolean,
) {
  const inside = (p: Point) => p.level === level && squareName(p.x, p.z) === map
  const o = origin(map)
  const local = (p: Point) => ({ x: p.x - o.x, z: p.z - o.z, level: p.level })
  const tile = (p: Point) => square.land.get(key(local(p))) ?? emptyTile
  const height = (x: number, z: number, l: number): number =>
    vertexStep(tile({ x, z, level: l }).h, x, z, l) + (l ? height(x, z, l - 1) : 0)
  const occupied = new Set<number>()
  for (const p of square.locs) {
    if (p.level !== level && !(roofs && p.level === level + 1)) continue
    const size = footprint(catalog.index.loc.ids.get(p.id), p)
    for (let x = p.x; x < Math.min(64, p.x + size.width); x++)
      for (let z = p.z; z < Math.min(64, p.z + size.length); z++) occupied.add(key({ x, z, level: p.level }))
  }
  return { inside, local, tile, height, occupied }
}

// JM2 wall angles run clockwise from west. A corner joins this side to the next.
const steps = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
]
export function projectRoom(square: Square, map: string, level: number, draft: RoomDraft) {
  const { catalog, options, outline } = draft
  const issues = new Set(catalog.errors(options))
  const roofs = !!options.roof
  if (roofs && level === 3) issues.add('Clear Roof or build on planes 0–2.')
  const points: Point[] = [],
    walls: Placement[] = [],
    roof: Placement[] = [],
    changes: MapChange[] = []
  const invalid = new Set<Point>()
  let width = 0,
    length = 0,
    entrance: Point | undefined,
    landing: Point | undefined
  const result = () => ({
    width,
    length,
    points,
    walls,
    roof,
    entrance,
    landing,
    invalid,
    issues: [...issues],
    changes,
  })
  if (!outline) return result()
  const { start, end, opening } = outline
  const { inside, local, tile, height, occupied } = buildingSite(square, map, catalog, level, roofs)
  if (!inside(start) || !inside(end)) {
    issues.add('Draw inside the active square and plane.')
    return result()
  }
  const x0 = Math.min(start.x, end.x),
    z0 = Math.min(start.z, end.z)
  const x1 = Math.max(start.x, end.x),
    z1 = Math.max(start.z, end.z)
  width = x1 - x0 + 1
  length = z1 - z0 + 1
  if (width < 3 || length < 3) issues.add('Draw at least 3×3 tiles.')
  if (!inside({ x: x1 + 1, z: z1 + 1, level })) issues.add('Leave one tile at the north and east edges.')
  const globalError = issues.size > 0
  const base = height(x0, z0, level)
  const conflict = (p: Point, message: string) => {
    invalid.add(p)
    issues.add(message)
  }
  const check = (p: Point) => {
    if (tile(p).flags & 1) conflict(p, 'Movement is blocked.')
    if (tile({ ...p, level: 1 }).flags & 2) conflict(p, 'Move away from bridges.')
    if (occupied.has(key(local(p)))) conflict(p, 'Scenery overlaps the room or entrance.')
  }
  const piece = (p: Point, kind: 'wall' | 'doorway' | 'roof', shape: number, angle: number) => {
    const d = catalog.index.loc.names.get(options[kind])
    if (!d) return
    const loc = { ...p, id: d.id, shape, angle, line: 0 }
    if (invalid.has(p)) invalid.add(loc)
    ;(kind === 'roof' ? roof : walls).push(loc)
    changes.push({ kind: 'loc', after: { ...loc, ...local(loc) } })
  }
  const floor = catalog.index.flo.names.get(options.floor)
  for (let x = x0; x <= x1; x++)
    for (let z = z0; z <= z1; z++) {
      const p = { x, z, level }
      points.push(p)
      if (globalError) {
        invalid.add(p)
        continue
      }
      check(p)
      const above = { x, z, level: level + 1 }
      if (roofs) {
        check(above)
        if (tile(above).u || tile(above).o) conflict(above, 'A floor occupies the roof plane.')
      }
      for (const vx of [x, x + 1])
        for (const vz of [z, z + 1]) {
          if (height(vx, vz, level) !== base) conflict(p, 'Flatten the entire foundation first.')
          if (roofs && height(vx, vz, level + 1) !== base + 1.875)
            conflict(above, 'Use standard roof height.')
        }
      if (invalid.has(above)) invalid.add(p)
      const t = tile(p)
      const flags = roofs ? t.flags | 4 : t.flags
      if (flags > 32) conflict(p, 'Roof visibility would exceed the tile flag limit.')
      if (floor) {
        const overlay = floor.fields.overlay === 'yes'
        const next = {
          ...t,
          flags,
          u: overlay ? t.u : floor.id + 1,
          o: overlay ? floor.id + 1 : 0,
          shape: 0,
          rotation: 0,
        }
        if (t.u !== next.u || t.o !== next.o || t.shape || t.rotation || t.flags !== flags)
          changes.push({ kind: 'tile', at: local(p), tile: next })
      }
      const edges = [x === x0, z === z1, x === x1, z === z0]
      const corner = edges.findIndex((e, i) => e && edges[(i + 1) % 4])
      const side = edges.indexOf(true)
      if (corner >= 0) piece(p, 'wall', 2, corner)
      else if (side >= 0) {
        if (opening?.x === x && opening.z === z && opening.level === level) {
          entrance = p
          const [dx, dz] = steps[side]
          landing = { x: x + dx, z: z + dz, level }
          if (!inside(landing)) conflict(p, 'Leave a walkable approach inside this square.')
          else {
            check(landing)
            if (level && !tile(landing).u && !tile(landing).o)
              conflict(landing, 'Add an upper floor outside the opening.')
            if (invalid.has(landing)) invalid.add(p)
          }
          if (options.doorway) piece(p, 'doorway', 0, side)
        } else piece(p, 'wall', 0, side)
      }
      // Roof shape 12 slopes east at angle zero. Shape 13 caps the southeast corner.
      if (roofs) {
        if (corner >= 0) piece(above, 'roof', 13, (corner + 2) % 4)
        else if (side >= 0) piece(above, 'roof', 12, (side + 2) % 4)
        else piece(above, 'roof', 17, 0)
      }
    }
  if (opening && !entrance && !globalError) {
    issues.add('Pick a straight wall, away from corners.')
    const hit = points.find((p) => p.x === opening.x && p.z === opening.z)
    if (hit) invalid.add(hit)
  }
  return result()
}
export type RoomPlan = ReturnType<typeof projectRoom>
export function roomChanges(plan: RoomPlan) {
  if (plan.issues.length) throw Error(plan.issues.join(' '))
  if (!plan.entrance) throw Error('Click a straight wall segment for the opening.')
  return plan.changes
}
