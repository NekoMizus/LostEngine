import { afterEach, expect, it } from 'vitest'
import {
  captureStamp,
  copyGroup,
  discard,
  edit,
  get,
  pasteArea,
  placeArea,
  review,
  rotate,
  set,
  startArea,
  undo,
  useStudio,
  world,
} from '../packages/core/store.ts'
import { areaDefaults, captureArea, projectArea } from '../packages/core/tools.ts'
import type { Definition } from '../packages/formats/definitions.ts'
import type { Project } from '../packages/core/api.ts'
import { key, modify, readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

const source = [
  '==== MAP ====',
  '0 1 1: h8 o6;3;3 f7 u2',
  '0 2 1: h9 f4 u3',
  '0 3 1: f10 u4',
  '0 10 10: h42 o8;2;1 f6 u9',
  '0 11 10: h43 u7',
  '0 12 10: f32',
  '1 1 1: u5',
  '==== LOC ====',
  '1 1 1: 15',
  '0 10 10: 7',
  '0 1 1: 5 2 1',
  '0 1 1: 5 2 1',
  '0 3 5: 6 10 3',
  '==== NPC ====',
  '0 1 1: 4',
  '0 1 1: 4',
  '0 2 1: 8',
  '==== OBJ ====',
  '0 1 1: 3 55',
  '0 1 1: 3 55',
  '0 1 1: 3 6',
].join('\r\n')
const map = 'm1_2'
const point = (x: number, z: number) => ({ x: 64 + x, z: 128 + z, level: 0 })
const at = (x: number, z: number) => key({ x, z, level: 0 })
const all = { ...areaDefaults, blocking: true, npcs: true, items: true }
function start(text = source) {
  const square = readMap(text)
  set(
    { ...useStudio.getInitialState(), map, region: { [map]: square }, selection: world(square.locs[2], map) },
    true,
  )
  copyGroup()
  startArea()
  const rectangle = captureArea(square, map, point(1, 1), point(3, 5), new Map())
  set({ rectangle })
  return square
}
afterEach(() => set(useStudio.getInitialState(), true))

it('rotates a 3×5 capture into 5×3, clears blank materials and preserves heights and unrelated flags', () => {
  const before = start()
  expect(get().areaLayers).toEqual({
    floors: true,
    scenery: true,
    blocking: false,
    npcs: false,
    items: false,
  })
  captureStamp()
  pasteArea()
  rotate()
  const stamp = get().areaPreview!
  const preview = projectArea(before, stamp, point(10, 10), 1)
  expect(preview.points).toHaveLength(15)
  expect(preview.points.at(-1)).toEqual(point(14, 8))
  expect(preview.overlaps).toBe(1)
  expect(preview.spawns).toEqual([])
  expect(preview.placements).toMatchObject([
    { ...point(10, 10), angle: 2 },
    { ...point(10, 10), angle: 2 },
    { ...point(14, 8), angle: 0 },
  ])
  placeArea(point(10, 10))
  const after = get().region[map]
  expect(after.land.get(at(10, 10))).toEqual({ h: 42, o: 6, shape: 3, rotation: 0, flags: 6, u: 2 })
  expect(after.land.get(at(11, 10))).toMatchObject({ h: 43, u: 0 })
  expect(after.locs.slice(-3)).toMatchObject([
    { id: 5, shape: 2, angle: 2 },
    { id: 5 },
    { id: 6, x: 14, z: 8, angle: 0 },
  ])
  expect(after.npcs).toEqual(before.npcs)
  expect(after.objects).toEqual(before.objects)
  expect(get().clipboard).toHaveLength(1)
  expect(get().undoStack).toHaveLength(1)
  expect(get().areaPreview).toBe(stamp)
  placeArea(point(10, 10))
  expect(get().region[map].locs).toHaveLength(11)
  undo()
  expect(get().region[map]).toEqual(after)
  undo()
  expect(get().region[map].source).toBe(source)
  undo(true)
  expect(packMap(get().region[map])).toEqual(packMap(after))
})

it('clears selected source data first for overlapping moves, preserving duplicate spawns and item counts', () => {
  const before = start()
  set({ areaLayers: all })
  captureStamp(true)
  const target = point(2, 1)
  expect(projectArea(before, get().areaPreview!, target, 0).overlaps).toBe(0)
  placeArea(target)
  expect(get().error).toBe('')
  const square = get().region[map]
  expect(square.land.get(at(1, 1))).toEqual({ h: 8, u: 0, o: 0, rotation: 0, shape: 0, flags: 6 })
  expect(square.land.get(at(2, 1))).toEqual({ h: 9, u: 2, o: 6, shape: 3, rotation: 3, flags: 5 })
  expect(square.land.get(at(3, 1))).toMatchObject({ flags: 10, u: 3 })
  expect(square.npcs).toEqual(
    new Map([
      [at(2, 1), [4, 4]],
      [at(3, 1), [8]],
    ]),
  )
  expect(square.objects.size).toBe(1)
  expect(square.objects.get(at(2, 1))).toEqual(before.objects.get(at(1, 1)))
  expect(square.locs).toMatchObject([
    { id: 15, level: 1 },
    { id: 7 },
    { id: 5, x: 2 },
    { id: 5, x: 2 },
    { id: 6, x: 4 },
  ])
  expect(get().areaPreview).toBeUndefined()
  expect(get().undoStack).toHaveLength(1)
  undo()
  expect(get().region[map]).toEqual(before)
  expect(get().drafts).toEqual({})
})

it('preserves all other layers when copying only blocking or only spawns', () => {
  const before = start()
  set({ areaLayers: { ...areaDefaults, blocking: true, scenery: false, floors: false } })
  captureStamp()
  pasteArea()
  placeArea(point(10, 10))
  const after = get().region[map]
  expect(after.source).toBe(source.replace('f6 u9', 'f7 u9'))
  expect(after.locs).toEqual(before.locs)
  start()
  set({ areaLayers: { ...all, blocking: false, scenery: false, floors: false } })
  captureStamp()
  pasteArea()
  rotate(-1)
  placeArea(point(1, 5))
  expect(get().error).toContain('outside')
  placeArea(point(5, 1))
  placeArea(point(5, 1))
  const square = get().region[map]
  expect(square.npcs.get(at(5, 1))).toEqual([4, 4, 4, 4])
  expect(square.npcs.get(at(5, 2))).toEqual([8, 8])
  expect(square.objects.get(at(5, 1))?.map((i) => i.count)).toEqual([55, 55, 6, 55, 55, 6])
  expect(square.land).toEqual(before.land)
  expect(square.locs).toEqual(before.locs)
})

it('accepts reverse drags and rotates occupied multi-tile scenery around the first corner', () => {
  const before = start()
  const defs = new Map<number, Definition>([
    [
      6,
      {
        id: 6,
        name: 'Table',
        symbol: 'table',
        file: 'test.loc',
        line: 1,
        kind: 'loc',
        fields: { width: '2', length: '3' },
      },
    ],
  ])
  const area = captureArea(before, map, point(3, 5), point(1, 1), defs)
  expect(area).toMatchObject({ width: 3, length: 5, anchor: point(3, 5) })
  const project = (angle: number) =>
    projectArea(before, { area, layers: all, move: false }, point(20, 20), angle)
  expect(project(1).placements.at(-1)).toMatchObject({ ...point(20, 18), angle: 0 })
  expect(project(-1).placements.at(-1)).toMatchObject({ ...point(19, 20), angle: 2 })
  expect(project(4)).toEqual(project(0))
  expect(() => captureArea(before, map, point(3, 5), point(64, 0), defs)).toThrow(/inside/)
})

it('rejects bounds, flag overflow and spawn capacity without touching drafts, clipboard or history', () => {
  start(source + '\r\n' + '0 20 20: 2 1\r\n'.repeat(254))
  set({ areaLayers: all })
  captureStamp(true)
  const { region, drafts, undoStack, areaPreview } = get()
  for (const [target, reason] of [
    [point(62, 10), 'outside'],
    [point(12, 10), '32'],
    [point(20, 20), '255'],
    [{ ...point(1, 1), level: 1 }, 'plane'],
  ] as const) {
    placeArea(target)
    expect(get().error).toContain(reason)
    expect(get().region).toBe(region)
    expect(get().drafts).toBe(drafts)
    expect(get().undoStack).toBe(undoStack)
    expect(get().areaPreview).toBe(areaPreview)
  }
})

it('cancels stale moves and scopes the independent clipboard to its active square and plane', () => {
  start()
  captureStamp()
  captureStamp(true)
  edit({ kind: 'spawn', at: { x: 1, z: 1, level: 0 }, id: 10, type: 'NPC', count: 1 })
  expect(get().areaPreview).toBeUndefined()
  expect(get().rectangle).toBeUndefined()
  set({ tool: 'Select' })
  startArea()
  pasteArea()
  expect(get().areaPreview).toBeDefined()
  review()
  discard()
  expect(get().areaClipboard).toBeUndefined()
  start()
  captureStamp()
  set({ selection: { ...point(1, 1), level: 1 } })
  expect(get().areaClipboard).toBeUndefined()
  expect(get().tool).toBe('Select')
})

it('preserves section endings when replacing the last entry with or without a final newline', () => {
  for (const end of ['', '\r\n==== NPC ====\r\n']) {
    const text = '==== MAP ====\r\n==== LOC ====\r\n0 1 1: 3' + end
    const before = readMap(text).locs[0]
    expect(
      modify(text, [
        { kind: 'loc', before },
        { kind: 'loc', after: { ...before, x: 2 } },
      ]),
    ).toBe(text.replace('0 1 1', '0 2 1'))
  }
})

it('rotates in place without duplicating rows and leaves unchecked source layers alone', () => {
  const before = start()
  set({ rectangle: captureArea(before, map, point(1, 1), point(2, 2), new Map()) })
  captureStamp(true)
  rotate()
  placeArea(point(1, 1))
  const after = get().region[map]
  expect(after.land.get(at(1, 1))).toMatchObject({ flags: 7, h: 8, rotation: 0 })
  expect(after.land.get(at(2, 1))).toMatchObject({ flags: 4, h: 9, u: 0 })
  expect(after.land.get(at(1, 0))?.u).toBe(3)
  expect(after.locs).toHaveLength(before.locs.length)
  expect(after.locs.slice(-2).map((p) => p.angle)).toEqual([2, 2])
  expect(after.npcs).toEqual(before.npcs)
  expect(after.objects).toEqual(before.objects)
  undo()
  expect(get().region[map]).toEqual(before)
})

it('runs fishing protection against the final mixed-section draft before publishing any rows', () => {
  const square = start()
  const defaults = { file: '', line: 1, fields: {} }
  const flo = [{ ...defaults, kind: 'flo', id: 5, symbol: 'water', name: 'Water' }]
  const npc = [{ ...defaults, kind: 'npc', id: 4, symbol: 'spot', name: 'Fishing spot' }]
  const catalog: Project['catalog'] = { flo, npc }
  set({ project: { maps: [map], catalog } as Project })
  startArea()
  set({ rectangle: captureArea(square, map, point(1, 1), point(3, 5), new Map()) })
  captureStamp(true)
  placeArea(point(30, 30))
  expect(get().error).toContain('strand')
  expect(get().region[map]).toBe(square)
  expect(get().undoStack).toHaveLength(0)
})
