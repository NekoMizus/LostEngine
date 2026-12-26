import { afterEach, expect, it, vi } from 'vitest'
import type { Project, Region } from '../packages/core/api.ts'
import { point } from '../packages/core/island.ts'
import { sculptFootprint } from '../packages/core/sculpt.ts'
import { get, mapStream, sculptStroke, set, startSculpt, undo, useStudio } from '../packages/core/store.ts'
import { stroke, type BrushCell, type BrushShape } from '../packages/core/tools.ts'
import { key, readMap, squareName, type Point } from '../packages/formats/map.ts'
import { Landscape } from '../packages/renderer/terrain.ts'
import type { Assets } from '../packages/renderer/assets.ts'

const maps = ['m0_0', 'm0_1', 'm1_0', 'm1_1']
const flo = ['water', 'grassland', 'sand'].map((symbol, id) => ({
  symbol,
  id,
  kind: 'flo',
  name: '',
  file: '',
  fields: {},
  line: 1,
}))
const npc = [{ ...flo[0], id: 7, kind: 'npc', name: 'Fishing spot' }]
const catalog: Project['catalog'] = { flo, npc }
const flat = readMap(
  '==== MAP ====\n' +
    Array.from({ length: 4096 }, (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 u2\n').join('') +
    '==== LOC ====\n',
)
function start(region: Region = Object.fromEntries(maps.map((n) => [n, flat])), available = maps) {
  set(
    {
      ...useStudio.getInitialState(),
      project: { maps: available, catalog } as Project,
      map: 'm0_0',
      selection: point(10, 10),
      region,
    },
    true,
  )
  startSculpt()
  set({ sculptMode: 'Raise', strength: 16 })
  return region
}
function height(x: number, z: number) {
  return get().region[squareName(x, z)].land.get(key(point(x & 63, z & 63)))?.h
}
function dab(p: Point, size: number, shape: BrushShape = 'Square', falloff = false) {
  const cells = new Map<string, BrushCell>()
  stroke(cells, p, p, size, shape, falloff)
  return [...cells.values()]
}
afterEach(() => {
  vi.unstubAllGlobals()
  set(useStudio.getInitialState(), true)
})

it.each([point(32, 32), point(63, 32), point(63, 63)])('raises identical flat summits at $x,$z', (center) => {
  const region = start()
  const cells = dab(center, 31, 'Square', true)
  expect(cells).toHaveLength(961)
  sculptStroke(cells, center)
  expect(get().undoStack).toHaveLength(1)
  expect(get().selection).toEqual(center)
  expect(Object.keys(get().drafts)).toHaveLength((center.x === 63 ? 2 : 1) * (center.z === 63 ? 2 : 1))
  const land = new Landscape({} as Assets, get().region)
  for (let i = -16; i <= 17; i++)
    for (let j = -16; j <= 17; j++) {
      const delta = 16 - Math.max(0, -i, i - 1, -j, j - 1)
      expect(land.height(center.x + i, center.z + j, 0) * 16).toBe(30 + delta)
    }
  undo()
  expect(get().region).toEqual(region)
  expect(get().drafts).toEqual({})
  undo(true)
  expect(height(center.x, center.z)).toBe(46)
})

it('keeps the strongest rounded circular contribution across skipped and retraced tiles', () => {
  start()
  const a = point(60, 63),
    b = point(69, 63)
  const cells = new Map<string, BrushCell>()
  stroke(cells, a, b, 15, 'Circle', true)
  stroke(cells, b, a, 15, 'Circle', true)
  set({ sculptMode: 'Lower', strength: 8 })
  sculptStroke([...cells.values()], a)
  expect(height(64, 64)).toBe(22)
  expect(height(63, 67)).toBe(25)
  expect(height(53, 63)).toBe(29)
  expect(height(53, 56)).toBe(30)
  expect(height(57, 59)).toBe(27)
  expect(get().undoStack).toHaveLength(1)
  expect(dab(a, 1, 'Circle', true)).toEqual([{ ...a, weight: 1 }])
  const single = dab(a, 15, 'Circle', true)
  expect(single).toHaveLength(149)
  expect(sculptFootprint(single, a, 'Raise', 1, new Set(maps)).corners.every((p) => p.amount === 1)).toBe(
    true,
  )
})

it('smooths a seam from the original four neighbors and flattens from the pointer-down corner', () => {
  const east = readMap(flat.source.replace('0 0 20: h30', '0 0 20: h46'))
  start({ m0_0: flat, m1_0: east })
  const a = point(63, 20),
    b = point(64, 20)
  set({ sculptMode: 'Smooth' })
  sculptStroke([b, a], a)
  expect(height(64, 20)).toBe(30)
  for (const p of [a, point(65, 20), point(64, 21)]) expect(height(p.x, p.z)).toBe(34)
  undo()
  set({ sculptMode: 'Flatten' })
  sculptStroke([a, b], b)
  expect(height(63, 20)).toBe(46)
  expect(height(65, 21)).toBe(46)
  expect(get().selection).toEqual(b)
})

it('levels all four water corners in their owners, then protects them from a neighboring brush', () => {
  start()
  const p = point(63, 63)
  set({ sculptMode: 'Water' })
  sculptStroke([p], p)
  expect(Object.keys(get().drafts)).toHaveLength(4)
  expect(get().region.m0_0.land.get(4095)).toMatchObject({ h: 1, flags: 1, o: 1 })
  expect(get().region.m1_1.land.get(0)).toMatchObject({ h: 1, flags: 0, o: 0 })
  set({ sculptMode: 'Raise' })
  sculptStroke(dab(p, 3), p)
  for (const x of [63, 64]) for (const z of [63, 64]) expect(height(x, z)).toBe(1)
  expect(height(65, 65)).toBe(46)
  undo()
  undo()
  expect(get().drafts).toEqual({})
})

it('rejects flooding the last bank of a spot in an untouched neighboring square', () => {
  const west = readMap(
    flat.source
      .replace('0 63 20: h30', '0 63 20: h1 o1 f1')
      .replace('0 63 19: h30', '0 63 19: h1 f1')
      .replace('0 63 21: h30', '0 63 21: h1 f1')
      .replace('0 62 20: h30', '0 62 20: h1 f1') + '==== NPC ====\n0 63 20: 7\n',
  )
  const region = start({ m0_0: west, m1_0: flat })
  set({ sculptMode: 'Water' })
  const bank = point(64, 20)
  sculptStroke([point(70, 20), bank], bank)
  expect(get().error).toContain('walkable bank')
  expect(get().region).toBe(region)
  expect(get().undoStack).toHaveLength(0)
})

it('rejects missing corner owners, water checks and smoothing samples without modifying earlier drafts', () => {
  start({ m0_0: flat }, ['m0_0'])
  const p = point(40, 20)
  sculptStroke([p], p)
  const { region, drafts, undoStack } = get()
  for (const [mode, x] of [
    ['Water', 63],
    ['Raise', 0],
    ['Smooth', 62],
  ] as const) {
    set({ sculptMode: mode, error: '' })
    sculptStroke([p, point(x, 20)], p)
    expect(get().error).toContain('outside existing maps')
    expect(get().region).toBe(region)
    expect(get().drafts).toBe(drafts)
    expect(get().undoStack).toBe(undoStack)
  }
})

it.each(['commit', 'change shape', 'change mode', 'change falloff', 'change strength', 'read failure'])(
  'defers a stroke for a read-only neighbor and handles %s',
  async (action) => {
    start({ m0_0: flat })
    const p = point(62, 20)
    set({ sculptMode: 'Smooth' })
    const east = readMap(flat.source.replace('0 0 20: h30', '0 0 20: h46'))
    const squares = vi.fn(async () => {
      if (action === 'read failure') throw Error('m1_0 — unreadable')
      return { m1_0: east }
    })
    vi.stubGlobal('window', { studio: { squares } })
    const stream = mapStream()
    try {
      sculptStroke([p], p)
      expect(get().pending?.names).toContain('m1_0')
      if (action === 'change shape') set({ sculptShape: 'Circle' })
      if (action === 'change mode') set({ sculptMode: 'Raise' })
      if (action === 'change strength') set({ strength: 2 })
      if (action === 'change falloff') set({ sculptFalloff: true })
      await Promise.resolve()
      expect(get().pending).toBeUndefined()
      expect(height(63, 20)).toBe(action === 'commit' ? 34 : 30)
      expect(Object.keys(get().drafts)).toEqual(action === 'commit' ? ['m0_0'] : [])
      if (action === 'read failure') expect(get().error).toContain('unreadable')
    } finally {
      stream.stop()
    }
  },
)
