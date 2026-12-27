import { key, origin, squareName, type Point } from '../formats/map.ts'
import type { Definition } from '../formats/definitions.ts'
import type { NpcHandler } from '../formats/npc.ts'
import { buildCollisionIndex, inspectStep, neighbor, terrainAt, type CollisionCatalog } from './collision.ts'
import { findRoute } from './route.ts'
import type { Region } from './api.ts'
import type { Boss } from './boss.ts'

export const activities = {
  travel: 'Travel route',
  patrol: 'NPC patrol',
  cutscene: 'Cutscene',
  course: 'Checkpoint run',
  boss: 'Boss encounter',
  skill: 'Custom skill',
}
export type Activity = keyof typeof activities
export type Design = Gameplay | Boss
export type Shot = { height: number; aim: number; duration: number; delay: number; line: string }
export type Gameplay = { name: string; points: Point[] } & (
  | {
      kind: 'skill'
      symbol: string
      thresholds: number[]
      training: string
      xp: number
      unlock: number
      advanced: string
      advancedXp: number
      ticks: number
    }
  | { kind: 'travel'; members: boolean; coins: number }
  | {
      kind: 'patrol'
      spawn?: { line: number; id: number; symbol: string }
      waits: number[]
      mode: 'loop' | 'reverse'
    }
  | { kind: 'cutscene'; shots: Shot[] }
  | { kind: 'course'; limit: number; message: string; checkpoints: number }
)
export type Skill = Extract<Gameplay, { kind: 'skill' }>
export const maxSkillXp = 2147483647
export const newShot = (): Shot => ({ height: 480, aim: 120, duration: 5, delay: 0, line: '' })
export function newGameplay(kind: Gameplay['kind']): Gameplay {
  const base = { name: '', points: [] }
  switch (kind) {
    case 'skill':
      return {
        kind,
        name: 'Surveying',
        symbol: 'surveying',
        points: [],
        thresholds: [0, 10, 20, 35, 50],
        training: 'Survey',
        xp: 10,
        ticks: 3,
        unlock: 3,
        advanced: 'Triangulate',
        advancedXp: 30,
      }
    case 'travel':
      return { ...base, kind, members: false, coins: 0 }
    case 'patrol':
      return { ...base, kind, mode: 'loop', waits: [] }
    case 'cutscene':
      return { ...base, kind, shots: [newShot()] }
    case 'course':
      return { ...base, kind, limit: 100, checkpoints: 2, message: 'Course complete!' }
  }
}
export function pointLabels(g: Gameplay) {
  switch (g.kind) {
    case 'skill':
      return ['Landmark']
    case 'travel':
      return ['A · Travel NPC', 'A · Arrival', 'B · Travel NPC', 'B · Arrival']
    case 'patrol':
      return ['1 · Spawn', ...g.points.slice(1).map((_, i) => i + 2 + ' · Stop')]
    case 'cutscene':
      return ['Scene NPC', ...g.shots.flatMap((_, i) => [i + 1 + ' · Camera', i + 1 + ' · Look at'])]
    case 'course':
      return [
        'Start',
        ...Array.from({ length: g.checkpoints }, (_, i) => 'Check ' + (i + 1)),
        'Finish',
        'Return',
      ]
  }
}
export function gameSymbol(g: Design) {
  if (g.kind === 'skill') return 'skill_' + g.symbol
  return g.kind + '_' + g.name.toLowerCase().replace(/[ -]+/g, '_')
}
export function coursePillars(g: Extract<Gameplay, { kind: 'course' }>) {
  return pointLabels(g)
    .slice(0, -1)
    .map((label, i) => ({
      symbol: gameSymbol(g) + (!i ? '' : i <= g.checkpoints ? '_check_' + i : '_finish'),
      name: g.name + ' - ' + label,
    }))
}
export const distance = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
export const coord = (p: Point) => [p.level, p.x >> 6, p.z >> 6, p.x & 63, p.z & 63].join('_')
export const home = (p: Point) => squareName(p.x, p.z)
export const tile = (p: Point) => ({ x: p.x & 63, z: p.z & 63, level: p.level })
export function sceneLength(shots: Shot[]) {
  return shots.reduce((sum, s) => sum + s.duration + s.delay, 0)
}
export function whole(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max
}
export function plain(s: string) {
  return typeof s === 'string' && s.length <= 80 && !/[^\x20-\x7e]|[<>@|]/.test(s)
}
export function designName(name: string) {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9 -]{0,23}$/.test(name) || name !== name.trim())
    return 'Use 1–24 letters, digits, spaces or hyphens, starting with a letter.'
  return ''
}
export function skillError(g: Skill) {
  if (typeof g.symbol !== 'string' || !/^[a-z][a-z0-9_]{0,23}$/.test(g.symbol))
    return 'Use up to 24 lowercase letters, digits or underscores, starting with a letter.'
  const levels = g.thresholds
  if (!Array.isArray(levels) || !whole(levels.length, 2, 99) || levels[0] !== 0)
    return 'Use 2–99 levels starting at 0 XP.'
  for (let i = 1; i < levels.length; i++)
    if (!whole(levels[i], levels[i - 1] + 1, maxSkillXp))
      return 'Level ' + (i + 1) + ' needs a higher whole XP total, up to ' + maxSkillXp + '.'
  if (!whole(g.unlock, 2, levels.length)) return 'Unlock the second action at level 2–' + levels.length + '.'
  if (!whole(g.ticks, 1, 100)) return 'Choose 1–100 ticks per action.'
  if (!whole(g.xp, 1, maxSkillXp) || !whole(g.advancedXp, 1, maxSkillXp))
    return 'Use 1–' + maxSkillXp + ' whole XP per action.'
  const names = new Set(['hidden', 'progress', 'examine', 'walk here', 'cancel'])
  for (const action of [g.training, g.advanced]) {
    if (typeof action !== 'string' || !/^[a-zA-Z][a-zA-Z -]{0,15}$/.test(action) || action !== action.trim())
      return 'Use 1–16 letters, spaces or hyphens per action, starting with a letter.'
    if (names.has(action.toLowerCase())) return 'Use two distinct, unreserved action names.'
    names.add(action.toLowerCase())
  }
  return ''
}

export function skillProgress(g: Skill, total: number) {
  const cap = g.thresholds.at(-1)!
  const xp = Math.min(total, cap)
  const level = g.thresholds.findLastIndex((threshold) => xp >= threshold) + 1
  return { xp, cap, level, next: g.thresholds[level], unlocked: level >= g.unlock }
}

export function gameplayError(g: Gameplay) {
  if (typeof g.kind !== 'string' || !Object.hasOwn(activities, g.kind)) return 'Unknown activity.'
  const error = designName(g.name)
  if (error) return error
  if (g.kind === 'skill') {
    const issue = skillError(g)
    if (issue) return issue
  }
  const pts = g.points
  if (!Array.isArray(pts) || pts.length > 18) return 'Too many targets.'
  for (const p of pts)
    if (!p || !whole(p.x, 0, 16383) || !whole(p.z, 0, 16383) || !whole(p.level, 0, 3))
      return 'Invalid world coordinates or plane.'
  if (g.kind === 'cutscene' && (!Array.isArray(g.shots) || !whole(g.shots.length, 1, 8)))
    return 'Choose 1–8 shots.'
  if (g.kind === 'course' && !whole(g.checkpoints, 1, 15)) return 'Choose 1–15 checkpoints.'
  if (pts.length !== pointLabels(g).length) return 'Pick every marked tile.'
  if (g.kind !== 'cutscene' && new Set(pts.map(coord)).size !== pts.length)
    return 'Overlapping targets. Choose distinct tiles.'
  if (g.kind !== 'travel' && pts.some((p) => p.level !== pts[0].level))
    return 'Keep all targets on one plane.'
  switch (g.kind) {
    case 'travel':
      if (typeof g.members !== 'boolean' || !whole(g.coins, 0, 2147483647))
        return 'Enter a whole fare of 0–2147483647 coins.'
      for (const i of [0, 2])
        if (pts[i].level !== pts[i + 1].level || distance(pts[i], pts[i + 1]) !== 1)
          return 'Pick each arrival adjacent to its NPC on the same plane.'
      if (pts.some((p) => ['0_47_50_19_10', '0_47_50_19_11'].includes(coord(p))))
        return 'The Port Sarim berth is reserved for the island ferry.'
      break
    case 'patrol':
      if (!g.spawn || !whole(pts.length, 2, 16))
        return 'Choose a stationary spawn and at least one more stop (16 total).'
      if (
        !['loop', 'reverse'].includes(g.mode) ||
        !Array.isArray(g.waits) ||
        g.waits.length !== pts.length ||
        Array.from(g.waits).some((w) => !whole(w, 0, 600))
      )
        return 'Choose Loop or Reverse and waits of 0–600 ticks.'
      break
    case 'cutscene':
      // Players can stand two 8-tile zones from the edge of the loaded 13×13
      // zones. Reserve one tile for approaching the NPC and one for sampling.
      if (pts.some((p) => distance(p, pts[0]) > 14))
        return 'Keep camera and look tiles within 14 tiles of the scene NPC.'
      for (const [i, s] of g.shots.entries()) {
        if (
          !s ||
          !whole(s.height, 1, 4096) ||
          !whole(s.aim, 0, 4096) ||
          !whole(s.delay, 0, 50) ||
          !whole(s.duration, 1, 50)
        )
          return 'Use camera height 1–4096, look height 0–4096, delay 0–50 and duration 1–50 ticks.'
        if (!plain(s.line)) return 'Use plain dialogue up to 80 characters without markup.'
        if (!distance(pts[2 * i + 1], pts[2 * i + 2]))
          return 'Camera and look target must be different tiles in shot ' + (i + 1) + '.'
      }
      if (sceneLength(g.shots) > 100) return 'Limit the scene to 100 ticks including delays.'
      break
    case 'course':
      if (!whole(g.limit, 1, 6000)) return 'Enter a time limit of 1–6000 ticks.'
      if (!plain(g.message) || !g.message.trim())
        return 'Enter a plain completion message of 1–80 characters without markup.'
  }
  return ''
}
function stationary(f: Definition['fields']) {
  return (
    !f.huntmode &&
    !f.timer &&
    !Object.keys(f).some((k) => /^patrol\d+$/.test(k)) &&
    (f.defaultmode === 'none' ||
      ((!f.defaultmode || f.defaultmode === 'wander') &&
        (f.wanderrange === '0' || f.moverestrict === 'nomove')))
  )
}
export function stationaryNpc(d: Definition) {
  const f = d.fields
  return d.id >= 0 && !!f.walkanim && (f.size ?? '1') === '1' && stationary(f)
}
export function patrolConflict(d: Definition, { trigger, target }: Pick<NpcHandler, 'trigger' | 'target'>) {
  return (
    (target === d.symbol && /^(ai_|[ao]pnpc)/.test(trigger)) ||
    (!!d.fields.category && target === '_' + d.fields.category && trigger === 'ai_timer')
  )
}

export function gameplayMaps(g: Gameplay, locs: Definition[]) {
  // A scenery footprint can start on another square. Include all possible
  // southwest anchors, the patrol search window and both sides of walls.
  let span = 5
  for (const { fields } of locs)
    for (const n of [Number(fields.width), Number(fields.length)]) if (whole(n, span + 1, 255)) span = n
  const names = new Set<string>()
  const margin = g.kind === 'patrol' ? 32 : 0
  for (const p of g.points)
    for (let x = (p.x - margin - span + 1) & ~63; x <= p.x + margin + 1; x += 64)
      for (let z = (p.z - margin - span + 1) & ~63; z <= p.z + margin + 1; z += 64)
        names.add(squareName(x, z))
  return names
}

function* spawnTiles(region: Region, npcs: Definition[]) {
  const types = new Map(npcs.map((d) => [d.id, d]))
  for (const [map, square] of Object.entries(region)) {
    const o = origin(map)
    for (const row of square.spawns) {
      const npc = row.type === 'NPC' ? types.get(row.id) : undefined
      const raw = Number(npc?.fields.size ?? 1)
      const size = whole(raw, 1, 5) ? raw : 1
      for (let x = 0; x < size; x++)
        for (let z = 0; z < size; z++)
          yield { row, map, npc, p: { x: o.x + row.x + x, z: o.z + row.z + z, level: row.level } }
    }
  }
}

export type Leg = { from: number; to: number; path: Point[]; warning?: string; error?: string }
export function patrolLegs(
  g: Extract<Gameplay, { kind: 'patrol' }>,
  region: Region,
  catalog: CollisionCatalog,
  npcs: Definition[],
): Leg[] {
  if (g.points.length < 2) return []
  const index = buildCollisionIndex(region, catalog, g.points[0].level)
  // The runtime's normal walkers respect NPC occupancy. Only the selected
  // spawn leaves its tile. Moving actors can still delay a walker in Play.
  const occupied = new Map<string, Set<number>>()
  const passesNpcs = npcs.find((n) => n.id === g.spawn?.id)?.fields.blockwalk === 'none'
  for (const { p, npc, row, map } of spawnTiles(region, npcs)) {
    if (!npc || p.level !== index.level || !stationary(npc.fields)) continue
    if (map === home(g.points[0]) && row.line === g.spawn?.line) continue
    if (npc.fields.blockwalk === 'none' || (passesNpcs && npc.fields.blockwalk !== 'all')) continue
    const ground = terrainAt(index, p.x, p.z)
    if (!ground) continue
    const tiles = occupied.get(ground.map) ?? new Set()
    tiles.add(key(ground.at))
    occupied.set(ground.map, tiles)
  }
  const order = g.points.map((_, i) => i)
  if (g.mode === 'reverse') order.push(...order.slice(1, -1).reverse())
  return order.map((from, i) => {
    const to = order[(i + 1) % order.length],
      a = g.points[from],
      b = g.points[to]
    const label = from + 1 + ' → ' + (to + 1) + ' · '
    const fail = (reason: string) => ({ from, to, path: [a, b], error: label + reason })
    if (a.level !== index.level || b.level !== index.level || !distance(a, b))
      return fail('Choose distinct stops on one plane.')
    if (distance(a, b) > 31) return fail('Add a stop within 31 tiles.')
    const result = findRoute(index, a, b, {
      size: 1,
      limit: 64,
      avoid: ({ map, at, tile }) =>
        (index.level > 0 && !tile.u && !tile.o) || !!occupied.get(map)?.has(key(at)),
    })
    if (!result.path.length) return fail(result.status)
    return {
      from,
      to,
      path: result.path,
      warning: result.failure ? label + 'Direct path blocked or unknown. Walking around it.' : undefined,
    }
  })
}

// Validate effective walking planes, including terrain above bridge links.
export function gameplayMap(g: Gameplay, region: Region, catalog: CollisionCatalog, npcs: Definition[]) {
  const warnings = new Set<string>()
  const indexes = new Map<number, ReturnType<typeof buildCollisionIndex>>()
  const labels = pointLabels(g)
  const occupied = new Set<string>()
  for (const { p } of spawnTiles(region, npcs)) occupied.add(coord(p))
  for (const [i, p] of g.points.entries()) {
    const square = region[home(p)]
    const label = labels[i] + ' (' + coord(p) + ')'
    if (!square) throw Error(label + ' needs an existing map square.')
    if (g.kind === 'cutscene' && i > 0) continue
    let index = indexes.get(p.level)
    if (!index) {
      index = buildCollisionIndex(region, catalog, p.level)
      indexes.set(p.level, index)
    }
    const ground = terrainAt(index, p.x, p.z)!
    const rows = index.cells.get(p.x + ',' + p.z) ?? []
    if (ground.tile.flags & 1 || rows.some((r) => !r.sides && r.movement && !r.unknown))
      throw Error(label + ' is blocked.')
    const bare = !ground.tile.u && !ground.tile.o
    if (ground.at.level > 3 || (bare && p.level > 0)) throw Error(label + ' has no floor on this plane.')
    const border = [-1, 0, 1].some((dx) => [-1, 0, 1].some((dz) => !region[squareName(p.x + dx, p.z + dz)]))
    if (ground.at.level !== p.level || rows.some((r) => r.unknown) || bare || border)
      warnings.add(label + ' has uncertain collision or floor height. Check it in Play.')
    if (
      (g.kind === 'skill' || (g.kind === 'course' && i < g.points.length - 1)) &&
      ground.at.level !== p.level
    )
      throw Error(label + ' cannot place a pillar on a bridge link.')
    if (
      (g.kind !== 'patrol' || i !== 0) &&
      (occupied.has(coord(p)) || square.locs.some((l) => key(l) === key(ground.at)))
    )
      throw Error(label + ' is occupied.')
    if (g.kind === 'skill') {
      // A solid shape 10 landmark needs a walkable face for the client's operation.
      const sides = [0, 2, 4, 6].map((d) => {
        const side = neighbor(p, d)
        if (!whole(side.x, 0, 16383) || !whole(side.z, 0, 16383)) return 'Blocked'
        const adjacent = terrainAt(index, side.x, side.z)
        if (p.level && adjacent && !adjacent.tile.u && !adjacent.tile.o) return 'Blocked'
        return inspectStep(index, p, side).movement
      })
      if (sides.every((s) => s === 'Blocked')) throw Error(label + ' needs a walkable side.')
      if (!sides.includes('Open')) warnings.add(label + ' has uncertain access. Check it in Play.')
    }
    if (g.kind === 'travel' && i % 2) {
      const step = inspectStep(index, g.points[i - 1], p)
      if (step.movement === 'Blocked') throw Error(label + ' is separated from the NPC by a blocked step.')
      if (step.movement === 'Unknown') warnings.add(label + ' has uncertain access.')
    }
  }
  const legs = g.kind === 'patrol' ? patrolLegs(g, region, catalog, npcs) : []
  for (const leg of legs) {
    if (leg.error) throw Error(leg.error)
    if (leg.warning) warnings.add(leg.warning)
  }
  return { legs, warnings: [...warnings] }
}

export function sceneFrame(g: Extract<Gameplay, { kind: 'cutscene' }>, time: number) {
  let end = 0
  for (const [i, shot] of g.shots.entries()) {
    const start = end + shot.delay
    end = start + shot.duration
    if (time >= end) continue
    const index = time < start ? i - 1 : i
    if (index < 0) return
    const from = Math.max(0, index - 1)
    return {
      index,
      from,
      progress: time < start ? 1 : Math.min(1, (time - start) / Math.min(shot.duration, 2)),
      line: time < start ? '' : shot.line,
    }
  }
}
