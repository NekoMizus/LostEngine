import { afterEach, expect, it, vi } from 'vitest'
import type { Project, Region } from '../packages/core/api.ts'
import { arrange, stroke } from '../packages/core/tools.ts'
import {
  get,
  set,
  useStudio,
  group,
  paintTiles,
  paintCollision,
  remove,
  copyGroup,
  pasteTool,
  placeScenery,
  togglePlacement,
  transform,
  undo,
  world,
  mapStream,
  cancelPending,
  review,
  save,
} from '../packages/core/store.ts'
import { readMap, type Point, origin } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'
import { changedChunks } from '../packages/renderer/coverage.ts'

const empty = '==== MAP ====\n==== LOC ====\n'
const a = { x: 63, z: 63, level: 0 },
  b = { x: 64, z: 64, level: 0 }
const maps = ['m0_0', 'm0_1', 'm1_0', 'm1_1']
function start(region: Region = Object.fromEntries(maps.map((n) => [n, readMap(empty)]))) {
  set(
    {
      ...useStudio.getInitialState(),
      map: maps[0],
      selection: a,
      region,
      project: { maps, catalog: {} } as Project,
    },
    true,
  )
  return region
}
afterEach(() => {
  vi.unstubAllGlobals()
  set(useStudio.getInitialState(), true)
})

it('interpolates and deduplicates world tiles and packs each square in one undo frame', async () => {
  const region = start()
  const points = new Map<string, Point>()
  stroke(points, a, b, 3)
  stroke(points, b, a, 3)
  expect(points.size).toBe(14)
  const cells = [...points.values()]
  paintTiles(cells, { field: 'u', value: 7 }, b)
  expect(get().undoStack).toHaveLength(1)
  expect(get().map).toBe('m1_1')
  expect(changedChunks(region, get().region)).toEqual(new Set(['32,32', '32,64', '64,32', '64,64']))
  for (const name of maps) {
    const { x, z } = origin(name)
    const keys = []
    for (let i = 62; i <= 65; i++)
      for (let j = 62; j <= 65; j++) {
        if (Math.abs(i - j) <= 2 && i >= x && i < x + 64 && j >= z && j < z + 64)
          keys.push((i - x) * 64 + j - z)
      }
    const square = get().region[name]
    expect([...square.land.keys()].sort((a, b) => a - b)).toEqual(keys)
    const bytes = Array(16384).fill(0)
    for (const k of keys.reverse()) bytes.splice(k, 0, 88)
    expect(packMap(square).m).toEqual(Uint8Array.from(bytes))
  }
  paintTiles(cells, { field: 'u', value: 7 })
  expect(get().undoStack).toHaveLength(1)
  const write = vi.fn()
  vi.stubGlobal('window', { studio: { save: write } })
  review()
  await save()
  expect(write.mock.calls[0][0]).toHaveLength(4)
  const stream = mapStream()
  try {
    stream.request([], new Set())
    expect(Object.keys(get().region)).toEqual(['m1_1'])
    undo()
    expect(get().region).toEqual(region)
    expect(get().selection).toEqual(a)
    expect(Object.keys(get().drafts)).toHaveLength(4)
    undo(true)
    expect(get().selection).toEqual(b)
    expect(get().drafts).toEqual({})
  } finally {
    stream.stop()
  }
})

it('rotates a stacked group through x=64, retains levels, and selects the exact new rows', () => {
  const west = readMap(empty + '0 63 10: 2 10 3\n0 63 10: 2 10 3\n1 63 9: 3\n0 63 10: 2 10 3\n')
  const east = readMap(empty + '0 0 10: 2\n')
  const region = start({ m0_0: west, m1_0: east })
  set({ selection: world(west.locs[2], 'm0_0') })
  togglePlacement(west.locs[1])
  togglePlacement(west.locs[0])
  const original = group()
  transform({ x: 64 }, 1)
  expect(get().map).toBe('m1_0')
  expect(get().undoStack).toHaveLength(1)
  expect(group()).toMatchObject([
    { x: 64, z: 10, level: 0, id: 2, line: 4, angle: 0 },
    { x: 64, z: 10, level: 0, id: 2, line: 5, angle: 0 },
    { x: 63, z: 10, level: 1, id: 3, line: 3, angle: 1 },
  ])
  expect([...packMap(get().region.m1_0).l]).toEqual([3, 11, 40, 1, 40, 1, 40, 0, 0])
  const moved = group()
  undo()
  expect(get().region).toEqual(region)
  expect(group()).toEqual(original)
  undo(true)
  expect(group()).toEqual(moved)
  copyGroup()
  pasteTool()
  placeScenery(arrange(get().clipboard, { x: 64, z: 12, level: 1 }, 0))
  expect(get().tool).toBe('Paste')
  expect(group().map((p) => p.x)).toEqual([64, 64, 63])
  expect(get().region.m1_0.locs).toHaveLength(5)
  undo()
  remove()
  expect(get().region.m1_0.source).toBe(east.source)
  expect(get().region.m0_0.locs).toHaveLength(1)
})

it('rejects an invalid destination, flag, stale row or plane without partially changing existing drafts', () => {
  start({
    m0_0: readMap(empty + '0 63 63: 1\n'),
    m1_1: readMap('==== MAP ====\n0 0 0: f32\n==== LOC ====\n'),
  })
  paintTiles([a], { field: 'o', value: 4 })
  const { region, drafts, undoStack, selection } = get()
  const p = { ...a, angle: 0, shape: 10, id: 1, line: 4 }
  for (const fail of [
    () => paintCollision([a, b], true),
    () => paintTiles([a, { ...b, x: 128 }], { field: 'u', value: 4 }),
    () => placeScenery([{ ...p, ...b, level: 4 }], [p]),
    () => placeScenery([{ ...p, ...b }], [{ ...p, id: 2 }]),
    () => placeScenery([{ ...p, ...b, x: 128 }], [p]),
  ]) {
    set({ error: '' })
    fail()
    expect(get().error).toBeTruthy()
    expect(get().region).toBe(region)
    expect(get().drafts).toBe(drafts)
    expect(get().undoStack).toBe(undoStack)
    expect(get().selection).toBe(selection)
  }
})

it.each(['commit', 'escape', 'tool', 'project', 'stop', 'failure'])(
  'defers the whole gesture and handles %s during loading',
  async (mode) => {
    const region = start({ m0_0: readMap(empty) })
    let resolve!: (region: Region) => void, reject!: (error: Error) => void
    const promise = new Promise<Region>((done, fail) => {
      resolve = done
      reject = fail
    })
    const squares = vi.fn(() => promise)
    vi.stubGlobal('window', { studio: { squares } })
    const stream = mapStream()
    try {
      stream.preview(['m1_1'])
      paintCollision([a, b], true)
      stream.preview([])
      stream.request([], new Set())
      expect(squares).toHaveBeenCalledTimes(1)
      expect(get().pending).toBeDefined()
      expect(get().region).toBe(region)
      if (mode === 'escape') cancelPending()
      if (mode === 'tool') set({ tool: 'Paint' })
      if (mode === 'project') set({ project: { ...get().project! } })
      if (mode === 'stop') stream.stop()
      if (mode === 'failure') reject(Error('m1_1 — unreadable'))
      else resolve({ m1_1: readMap(empty) })
      await promise.catch(() => {})
      expect(get().pending).toBeUndefined()
      if (mode === 'commit') {
        expect(get().region.m1_1.land.get(0)?.flags).toBe(1)
        expect(get().region.m0_0.land.get(4095)?.flags).toBe(1)
        expect(get().undoStack).toHaveLength(1)
      } else {
        expect(get().region.m0_0.source).toBe(empty)
        expect(get().drafts).toEqual({})
        expect(get().undoStack).toHaveLength(0)
        if (mode === 'failure') expect(get().error).toContain('unreadable')
      }
    } finally {
      stream.stop()
    }
  },
)

it('keeps long strokes distinct across local key collisions and on different planes', () => {
  const cells = new Map<string, Point>()
  const start = { x: 1, z: 0, level: 0 }
  stroke(cells, start, { ...start, z: 65 }, 1)
  stroke(cells, { ...start, x: 2 }, { ...start, x: 2, z: 65 }, 1)
  stroke(cells, { ...start, level: 1 }, { ...start, level: 1, z: 65 }, 1)
  expect(cells.size).toBe(198)
})

it('reloads an untouched selection on undo after painting on a different map', async () => {
  const region = start()
  const squares = vi.fn(async () => region)
  vi.stubGlobal('window', { studio: { squares } })
  const stream = mapStream()
  try {
    paintTiles([b], { field: 'o', value: 9 })
    stream.request([], new Set())
    expect(Object.keys(get().region)).toEqual(['m1_1'])
    undo()
    expect(squares).toHaveBeenCalledWith(['m0_0'])
    await Promise.resolve()
    expect(get()).toMatchObject({ map: 'm0_0', selection: a })
    expect(get().drafts).toEqual({})
    expect(get().region.m0_0).toBe(region.m0_0)
    undo(true)
    expect(get().region.m1_1.land.get(0)?.o).toBe(9)
  } finally {
    stream.stop()
  }
})

function fishing(region: Region) {
  start(region)
  const defaults = { file: '', line: 1, fields: {} }
  const flo = [{ ...defaults, kind: 'flo', id: 2, symbol: 'water', name: 'Water' }]
  const npc = [{ ...defaults, kind: 'npc', id: 9, symbol: 'spot', name: 'Fishing spot' }]
  set({ project: { ...get().project!, catalog: { flo, npc } } })
  return region
}

it('checks fishing spots against the destination draft before applying an overlay stroke', () => {
  const east = readMap('==== MAP ====\n0 0 0: o3\n==== LOC ====\n==== NPC ====\n0 0 0: 9')
  const region = fishing({ m0_0: readMap(empty), m1_1: east })
  paintTiles([a, b], { field: 'o', value: 5 })
  expect(get().error).toContain('strand')
  expect(get().region).toBe(region)
  expect(get().undoStack).toHaveLength(0)
})

it('protects the final bank across square boundaries on the correct plane, including draft banks', () => {
  const region = fishing({
    m0_0: readMap('==== MAP ====\n1 63 63: o3 f1\n0 62 63: u1\n==== LOC ====\n==== NPC ====\n1 63 63: 9'),
    m1_0: readMap('==== MAP ====\n1 0 63: u1\n==== LOC ===='),
    m0_1: readMap('==== MAP ====\n1 63 0: u1\n==== LOC ===='),
    m1_1: readMap(empty),
  })
  const east = { x: 64, z: 63, level: 1 }
  const north = { x: 63, z: 64, level: 1 }
  set({ selection: { ...a, level: 1 } })
  paintTiles([east, north], { field: 'o', value: 3 })
  expect(get().error).toContain('walkable bank')
  expect(get().region).toBe(region)
  expect(get().undoStack).toHaveLength(0)
  paintCollision([east], true)
  const first = get().region
  expect(get().undoStack).toHaveLength(1)
  paintCollision([north, { ...north, x: 62 }], true)
  expect(get().error).toContain('walkable bank')
  expect(get().region).toBe(first)
  expect(get().undoStack).toHaveLength(1)
})

it('allows one stroke to replace a bank with a walkable tile in another square', () => {
  fishing({
    m0_0: readMap('==== MAP ====\n0 63 63: o3 f1\n==== LOC ====\n==== NPC ====\n0 63 63: 9'),
    m1_0: readMap('==== MAP ====\n0 0 63: o4\n==== LOC ===='),
    m0_1: readMap('==== MAP ====\n0 63 0: o3 u1\n==== LOC ===='),
    m1_1: readMap(empty),
  })
  paintTiles(
    [
      { ...a, x: 64 },
      { ...a, z: 64 },
    ],
    { field: 'o', value: 0 },
  )
  expect(get().error).toBe('')
  expect(get().undoStack[0].edits).toHaveLength(2)
  expect(get().region.m1_0.land.size).toBe(0)
  expect(get().region.m0_1.land.get(4032)?.o).toBe(0)
})

it.each(['blocked', 'open', 'cancel', 'unreadable'])(
  'loads an unseen fishing neighbor before painting a bank (%s)',
  async (action) => {
    const bank = { x: 63, z: 8, level: 0 }
    const west = readMap('==== MAP ====\n0 63 8: u1\n==== LOC ====\n')
    fishing({ m0_0: west })
    const squares = vi.fn(async () => {
      if (action === 'unreadable') throw Error('m1_0 — unreadable')
      const extra = action === 'open' ? '0 1 8: u1\n' : ''
      return {
        m1_0: readMap('==== MAP ====\n0 0 8: o3 f1\n' + extra + '==== LOC ====\n==== NPC ====\n0 0 8: 9'),
      }
    })
    vi.stubGlobal('window', { studio: { squares } })
    const stream = mapStream()
    try {
      paintCollision([bank], true)
      expect(get().pending?.names).toContain('m1_0')
      expect(get().undoStack).toHaveLength(0)
      if (action === 'cancel') cancelPending()
      await Promise.resolve()
      expect(get().pending).toBeUndefined()
      expect(squares).toHaveBeenCalledWith(['m1_0'])
      if (action === 'open') {
        expect(get().undoStack).toHaveLength(1)
        expect(Object.keys(get().drafts)).toEqual(['m0_0'])
      } else {
        expect(get().region.m0_0).toBe(west)
        expect(get().undoStack).toHaveLength(0)
        if (action === 'blocked') expect(get().error).toContain('walkable bank')
        if (action === 'unreadable') expect(get().error).toContain('unreadable')
      }
    } finally {
      stream.stop()
    }
  },
)
