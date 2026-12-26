import { modelNames } from '../formats/definitions.ts'
import {
  emptyTile,
  key,
  origin,
  squareName,
  type MapChange,
  type Placement,
  type Tile,
} from '../formats/map.ts'
import type { Project, Region } from './api.ts'
import { prefabCatalog } from './prefabs.ts'
import { biomeMaps, areaBounds, maxSpacing, footprint, type Area } from './tools.ts'

export type BiomeOptions = {
  seed: number
  density: number
  spacing: number
  floors: { symbol: string; weight: number }[]
  scenery: string[]
  clearings: Set<number>
}
export function biomeCatalog(project: Project, pendingFish: number[] = []) {
  const index = prefabCatalog(project.catalog)
  const models = new Set(Object.keys(project.models))
  const fish = new Set(pendingFish)
  for (const d of index.npc.ids.values()) if (d.name === 'Fishing spot') fish.add(d.id)
  const floors = new Map(
    [...index.flo.names].filter(
      ([symbol, d]) =>
        d.id <= 173 &&
        d.fields.overlay !== 'yes' &&
        symbol !== 'water' &&
        (!d.fields.texture || project.textures[d.fields.texture]),
    ),
  )
  const scenery = new Map(
    [...index.loc.names].filter(
      ([, d]) =>
        d.id <= 32766 &&
        [d.fields.width, d.fields.length].every(
          (v) => v === undefined || (Number.isInteger(+v) && +v > 0 && +v <= 64),
        ) &&
        modelNames(d, 10, models).length &&
        !Object.entries(d.fields).some(([k, v]) => /^retex\d+[sd]$/.test(k) && !project.textures[v]),
    ),
  )
  return { index, floors, scenery, fish, project }
}
type Catalog = ReturnType<typeof biomeCatalog>

export function forest(catalog: Catalog): BiomeOptions {
  const floors = [
    { symbol: 'grassland', weight: 60 },
    { symbol: 'muddygrass', weight: 25 },
    { symbol: 'lightgrass', weight: 15 },
  ].filter((f) => catalog.floors.has(f.symbol))
  const scenery = ['tree', 'tree2', 'oaktree', 'fern'].filter((name) => catalog.scenery.has(name))
  return { seed: 289, density: scenery.length ? 12 : 0, spacing: 1, floors, scenery, clearings: new Set() }
}

// Mix coordinates independently so exclusions and palette edits never shift later samples.
function sample(seed: number, x: number, z: number, channel: number) {
  let n = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ Math.imul(channel, 0xc2b2ae3d)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Each jittered site owns a small patch of one weighted material.
function material(seed: number, x: number, z: number) {
  let best = Infinity,
    value = 0
  const i = Math.floor(x / 3),
    j = Math.floor(z / 3)
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      const dx = 3 * a + 3 * sample(seed, a, b, 1) - x
      const dz = 3 * b + 3 * sample(seed, a, b, 2) - z
      if (dx * dx + dz * dz < best) {
        best = dx * dx + dz * dz
        value = sample(seed, a, b, 3)
      }
    }
  return value
}

export function projectBiome(region: Region, area: Area, catalog: Catalog, options: BiomeOptions) {
  const { seed, spacing, density, clearings } = options
  const { width, length, map } = area
  const { x: x0, z: z0, east, north } = areaBounds(area)
  if (area.anchor.level !== 0 || squareName(x0, z0) !== map || squareName(east, north) !== map)
    throw Error('Select a rectangle on plane 0 in the active square.')
  function check(value: number, min: number, max: number, name: string) {
    if (!Number.isInteger(value) || value < min || value > max)
      throw Error(name + ' must be a whole number from ' + min + ' to ' + max + '.')
  }
  check(seed, 0, 999999, 'Seed')
  check(density, 0, 100, 'Density')
  check(spacing, 0, maxSpacing, 'Spacing')
  let total = 0
  const floors = options.floors.map(({ symbol, weight }) => {
    check(weight, 1, 999, 'Floor weight')
    const d = catalog.floors.get(symbol)
    if (!d) throw Error('Choose a valid underlay for ' + symbol + '.')
    total += weight
    return { u: d.id + 1, limit: total }
  })
  const scenery = options.scenery.map((symbol) => {
    const d = catalog.scenery.get(symbol)
    if (!d) throw Error('Choose valid scenery for ' + symbol + '.')
    return d
  })
  if (density && !scenery.length) throw Error('Add scenery or set density to zero.')
  if (!floors.length && !density) throw Error('Add a floor or increase scenery density.')
  const o = origin(map)
  const local = (x: number, z: number) => ({ x: x - o.x, z: z - o.z, level: 0 })
  const index = (x: number, z: number) => (x - x0) * length + z - z0
  const mask = new Map<number, string>()
  const reserved = new Set<number>()
  function mark(x: number, z: number, w: number, h: number, reason: string, gap = 0) {
    for (let a = Math.max(x0, x - gap); a <= Math.min(east, x + w - 1 + gap); a++)
      for (let b = Math.max(z0, z - gap); b <= Math.min(north, z + h - 1 + gap); b++) {
        const k = index(a, b)
        if (a >= x && b >= z && a < x + w && b < z + h && reason) mask.set(k, reason)
        reserved.add(k)
      }
  }
  for (const name of biomeMaps(catalog.project, area)) {
    const square = region[name]
    if (!square) throw Error('Waiting for ' + name + ' to check nearby scenery and fishing banks.')
    const base = origin(name)
    for (const p of square.locs)
      if (p.level === 0) {
        const size = footprint(catalog.index.loc.ids.get(p.id), p)
        mark(base.x + p.x, base.z + p.z, size.width, size.length, 'Existing scenery', spacing)
      }
    for (const [k, ids] of square.npcs)
      if (k < 4096 && ids.some((id) => catalog.fish.has(id))) {
        const x = base.x + (k >> 6),
          z = base.z + (k & 63)
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ])
          mark(x + dx, z + dz, 1, 1, 'Fishing bank')
      }
  }
  const square = region[map]
  const water = catalog.index.flo.names.get('water')
  function protectedTile(t: Tile, k: number, i: number) {
    if (clearings.has(i)) return 'Clearing'
    if (water && (t.o === water.id + 1 || t.u === water.id + 1)) return 'Water'
    if (t.o) return 'Overlay'
    if (t.flags & 1) return 'Blocked'
    if ((square.land.get(k + 4096)?.flags ?? 0) & 2) return 'Bridge'
    if (square.npcs.has(k)) return 'NPC'
    if (square.objects.has(k)) return 'Ground item'
    return mask.get(i)
  }
  const changes: MapChange[] = []
  const surfaces = new Map<number, number>()
  const candidates: { x: number; z: number; order: number }[] = []
  const protectedCounts = new Map<string, number>()
  const skipped = new Map<string, number>()
  const count = (counts: Map<string, number>, reason: string) =>
    counts.set(reason, (counts.get(reason) ?? 0) + 1)
  for (let x = x0; x <= east; x++)
    for (let z = z0; z <= north; z++) {
      const at = local(x, z),
        k = key(at),
        i = index(x, z)
      const t = square.land.get(k) ?? emptyTile
      const reason = protectedTile(t, k, i)
      if (reason) {
        mask.set(i, reason)
        count(protectedCounts, reason)
        continue
      }
      if (total) {
        const value = material(seed, x, z) * total
        const { u } = floors.find((f) => value < f.limit)!
        surfaces.set(i, u)
        if (t.u !== u) changes.push({ kind: 'tile', at, tile: { ...t, u } })
      }
      if (sample(seed, x, z, 4) * 100 < density) candidates.push({ x, z, order: sample(seed, x, z, 5) })
      else count(skipped, 'Density')
    }
  const changed = changes.length
  const placements: (Placement & { width: number; length: number })[] = []
  // Random priority avoids a directional bias. Each anchor gets exactly one attempt.
  for (const { x, z } of candidates.sort((a, b) => a.order - b.order)) {
    const d = scenery[Math.floor(sample(seed, x, z, 6) * scenery.length)]
    const p = { ...local(x, z), id: d.id, line: 0, shape: 10, angle: Math.floor(sample(seed, x, z, 7) * 4) }
    const size = footprint(d, p)
    const right = x + size.width - 1,
      top = z + size.length - 1
    let reason = ''
    if (right > east || top > north) reason = 'Boundary'
    else
      for (let a = x; a <= right; a++)
        for (let b = z; b <= top; b++) {
          const k = index(a, b)
          if (mask.has(k)) reason = 'Protected footprint'
          else if (reserved.has(k) && !reason) reason = 'Spacing or overlap'
        }
    if (reason) {
      count(skipped, reason)
      continue
    }
    mark(x, z, size.width, size.length, '', spacing)
    placements.push({ ...p, ...size, x: x - x0, z: z - z0 })
    changes.push({ kind: 'loc', after: p })
  }
  return { width, length, mask, protectedCounts, skipped, surfaces, placements, changed, changes }
}
export type BiomePlan = ReturnType<typeof projectBiome>
export function biomeChanges(plan: BiomePlan) {
  if (!plan.changes.length) throw Error('No changes to apply.')
  return plan.changes
}
