import { afterEach, expect, it, vi } from 'vitest'
import type { Project } from '../packages/core/api.ts'
import { biomeCatalog, forest, projectBiome } from '../packages/core/biome.ts'
import {
  applyBiome,
  get,
  mapStream,
  pendingFishingIds,
  set,
  startArea,
  startBiome,
  undo,
  useStudio,
} from '../packages/core/store.ts'
import { biomeMaps, captureArea } from '../packages/core/tools.ts'
import { key, readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

function def(kind: string, id: number, symbol: string, fields: Record<string, string> = {}) {
  return { kind, id, symbol, name: symbol, line: 1, file: '', fields }
}
const map = 'm1_1'
const project: Project = {
  root: '',
  labels: [],
  animations: {},
  animationIds: new Map(),
  files: [],
  diagnostics: [],
  nextIds: {},
  revision: 289,
  maps: [map],
  catalog: {
    flo: [
      def('flo', 0, 'grassland'),
      def('flo', 1, 'lightgrass'),
      def('flo', 2, 'muddygrass'),
      def('flo', 3, 'water', { overlay: 'yes' }),
      def('flo', 4, 'road', { overlay: 'yes' }),
      def('flo', 5, 'missing', { texture: 'gone' }),
      def('flo', 174, 'high'),
    ],
    loc: [
      def('loc', 1, 'tree', { model: 'plant', width: '2', length: '3' }),
      def('loc', 2, 'fern', { model: 'plant' }),
      def('loc', 3, 'invalid', { model: 'plant', width: '-1' }),
      def('loc', 4, 'missing', { model: 'gone' }),
    ],
    npc: [def('npc', 7, 'Fishing spot')],
  },
  models: { plant: new Uint8Array() },
  textures: {},
}
const catalog = biomeCatalog(project)
const options = forest(catalog)
const point = (x: number, z: number) => ({ x: x + 64, z: z + 64, level: 0 })
const square = readMap(
  '==== MAP ====\r\n' +
    Array.from({ length: 4096 }, (_, i) => {
      const x = i >> 6,
        z = i & 63
      const data = x === 14 ? 'o5;2;1 f8' : x === 22 && z === 10 ? 'o4 f1' : x === 20 && z === 8 ? 'f9' : 'f8'
      return '0 ' + x + ' ' + z + ': h' + (i % 60) + ' ' + data + ' u1\r\n'
    }).join('') +
    '1 19 8: f2\r\n==== LOC ====\r\n0 8 12: 1 11 1\r\n1 16 10: 2\r\n==== NPC ====\r\n0 22 10: 7\r\n0 17 12: 8\r\n==== OBJ ====\r\n0 17 13: 9 3',
)
const region = { [map]: square }
function rectangle(from = point(10, 5), to = point(31, 25)) {
  return captureArea(square, map, from, to, catalog.index.loc.ids)
}
const area = rectangle()
function begin(rect = area, active = project) {
  set({ ...useStudio.getInitialState(), project: active, map, selection: rect.anchor, region }, true)
  startArea()
  set({ rectangle: rect })
  startBiome()
}
afterEach(() => {
  vi.unstubAllGlobals()
  set(useStudio.getInitialState(), true)
})

it('reproduces mixed JM2 edits from either corner, and undoes and redoes one frame', async () => {
  async function build(rect = area) {
    begin(rect)
    await applyBiome(rect, options)
    expect(get().undoStack).toHaveLength(1)
    const saved = get().region[map]
    expect(saved.locs.length).toBeGreaterThan(square.locs.length)
    expect(saved.locs.slice(0, 2)).toEqual(square.locs)
    expect(saved.npcs).toEqual(square.npcs)
    expect(saved.objects).toEqual(square.objects)
    expect(saved.source.endsWith('0 17 13: 9 3')).toBe(true)
    for (const [k, t] of saved.land) {
      const x = (k >> 6) & 63,
        z = k & 63
      const original = square.land.get(k)!
      if (k >= 4096 || x < 10 || x > 31 || z < 5 || z > 25 || t.o) {
        if (t.u !== original.u) throw Error('Changed protected terrain')
      }
      if (t.h !== original.h || t.flags !== original.flags) throw Error('Changed height or flags')
    }
    return saved
  }
  const first = await build()
  expect((await build(rectangle(point(31, 25), point(10, 5)))).source).toBe(first.source)
  expect((await build()).source).toBe(first.source)
  undo()
  expect(get().region[map]).toEqual(square)
  expect(get().drafts).toEqual({})
  undo(true)
  expect(packMap(get().region[map])).toEqual(packMap(first))
})

it('weights patches independently of scenery and samples each eligible tile at most once', () => {
  const all = rectangle(point(0, 0), point(63, 63))
  const plan = projectBiome(region, all, catalog, options)
  const share = [...plan.surfaces.values()].filter((u) => u === 1).length / plan.surfaces.size
  expect(share).toBeGreaterThan(0.5)
  expect(share).toBeLessThan(0.7)
  const other = projectBiome(region, all, catalog, { ...options, seed: 290 })
  expect(other.surfaces).not.toEqual(plan.surfaces)
  expect(other.placements).not.toEqual(plan.placements)
  const bare = projectBiome(region, all, catalog, { ...options, density: 0, scenery: [] })
  expect(bare.surfaces).toEqual(plan.surfaces)
  expect(bare.placements).toHaveLength(0)
  const dense = projectBiome(region, all, catalog, {
    ...options,
    density: 100,
    spacing: 0,
    scenery: ['fern'],
    floors: [],
  })
  expect(dense.placements.length + dense.mask.size).toBe(4096)
  expect(dense.changed).toBe(0)
})

it('keeps complete rotated footprints clear of paths, banks, clearings, spawns and one another', () => {
  const k = (x: number, z: number) => (x - 10) * area.length + z - 5
  const plan = projectBiome(region, area, catalog, {
    ...options,
    density: 100,
    spacing: 2,
    scenery: ['tree'],
    clearings: new Set([k(15, 10)]),
  })
  for (const [x, z, reason] of [
    [10, 12, 'Existing scenery'],
    [10, 13, 'Existing scenery'],
    [17, 12, 'NPC'],
    [17, 13, 'Ground item'],
    [20, 8, 'Blocked'],
    [19, 8, 'Bridge'],
    [22, 10, 'Water'],
    [21, 10, 'Fishing bank'],
    [23, 10, 'Fishing bank'],
    [22, 9, 'Fishing bank'],
    [22, 11, 'Fishing bank'],
    [15, 10, 'Clearing'],
    [14, 14, 'Overlay'],
  ] as const) {
    expect(plan.mask.get(k(x, z))).toBe(reason)
    expect(plan.surfaces.has(k(x, z))).toBe(false)
  }
  expect(plan.mask.has(k(16, 10))).toBe(false)
  expect(new Set(plan.placements.map((p) => p.width))).toEqual(new Set([2, 3]))
  const occupied = new Set(['0,7', '0,8'])
  for (const p of plan.placements) {
    expect(p.width).toBe(p.angle % 2 ? 3 : 2)
    expect(p.x + p.width).toBeLessThanOrEqual(area.width)
    expect(p.z + p.length).toBeLessThanOrEqual(area.length)
    for (let x = p.x - 2; x < p.x + p.width + 2; x++)
      for (let z = p.z - 2; z < p.z + p.length + 2; z++)
        if (occupied.has(x + ',' + z)) throw Error('Insufficient gap')
    for (let x = p.x; x < p.x + p.width; x++)
      for (let z = p.z; z < p.z + p.length; z++) {
        expect(plan.mask.has(x * area.length + z)).toBe(false)
        occupied.add(x + ',' + z)
      }
  }
  expect(
    [...plan.skipped.values()].reduce((a, b) => a + b, 0) + plan.placements.length + plan.mask.size,
  ).toBe(area.cells.length)
})

it('pins neighboring scenery and pending island banks without editing the neighbor', async () => {
  const west = readMap(
    '==== MAP ====\n0 63 5: o4 f1\n==== LOC ====\n0 63 10: 1 10 1\n==== NPC ====\n0 63 5: 88',
  )
  const edge = rectangle(point(0, 4), point(5, 13))
  const both = { ...project, maps: [map, 'm0_1'] }
  begin(edge, both)
  const related = [
    { file: 'fish.npc', before: '', after: '', allocate: { symbol: 'island_freshfish', id: 88 } },
  ]
  set({ related })
  const index = biomeCatalog(both, pendingFishingIds(related))
  expect(() => projectBiome(region, edge, index, options)).toThrow('m0_1')
  vi.stubGlobal('window', { studio: { squares: async () => ({ m0_1: west }) } })
  const stream = mapStream()
  try {
    stream.preview(biomeMaps(both, edge))
    await Promise.resolve()
    stream.request([], new Set())
    const plan = projectBiome(get().region, edge, index, options)
    expect(plan.mask.get(1)).toBe('Fishing bank')
    expect(plan.mask.get(edge.length + 6)).toBe('Existing scenery')
    await applyBiome(edge, { ...options, floors: [{ symbol: 'lightgrass', weight: 1 }] })
    expect(Object.keys(get().drafts)).toEqual([map])
    expect(get().region.m0_1).toBe(west)
    expect(get().region[map].land.get(key({ level: 0, x: 0, z: 5 }))?.u).toBe(1)
  } finally {
    stream.stop()
  }
})

it('leaves protected, unchanged, cancelled and stale selections clean', async () => {
  const road = rectangle(point(14, 0), point(14, 63))
  begin(road)
  await applyBiome(road, options)
  expect(get().error).toContain('No changes')
  begin()
  await applyBiome(area, { ...options, density: 0, floors: [{ symbol: 'grassland', weight: 1 }] })
  expect(get().error).toContain('No changes')
  await applyBiome(rectangle(), options)
  expect(get().error).toContain('again')
  set({ panel: null })
  await applyBiome(area, options)
  expect(get().region[map]).toBe(square)
  expect(get().undoStack).toHaveLength(0)
  expect(get().drafts).toEqual({})
})

it('rejects invalid settings, missing models, overlays and upper planes', () => {
  expect(options.scenery).toEqual(['tree', 'fern'])
  for (const patch of [
    { seed: NaN },
    { density: 101 },
    { spacing: -1 },
    { spacing: 1.5 },
    { scenery: [] },
    { scenery: ['missing'] },
    { scenery: ['invalid'] },
    { floors: [{ symbol: 'grassland', weight: 0 }] },
    ...['road', 'water', 'missing', 'high'].map((symbol) => ({ floors: [{ symbol, weight: 1 }] })),
  ])
    expect(() => projectBiome(region, area, catalog, { ...options, ...patch })).toThrow()
  expect(() =>
    projectBiome(region, { ...area, anchor: { ...area.anchor, level: 1 } }, catalog, options),
  ).toThrow('plane 0')
})
