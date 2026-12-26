import { afterEach, expect, it } from 'vitest'
import type { Project } from '../packages/core/api.ts'
import type { SpawnFields } from '../packages/core/spawns.ts'
import {
  applySpawn,
  dirty,
  get,
  inspectSpawn,
  placeSpawn,
  previewSpawn,
  removeSpawn,
  set,
  undo,
  useStudio,
} from '../packages/core/store.ts'
import { menuAt } from '../packages/editors/context.tsx'
import { modify, readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

const map = 'm1_1'
const point = { x: 65, z: 66, level: 0 }
const source = [
  '==== MAP ====',
  '0 5 5: o6 f1',
  '0 6 5: u1',
  '0 63 10: o6 f1',
  '==== LOC ====',
  '0 1 2: 3',
  '==== NPC ====',
  '0 1 2: 7',
  '0 2 3: 8',
  '0 1 2: 7',
  '==== OBJ ====',
  '0 1 2: 9 1',
  '0 1 2: 9 0',
  '0 1 2: 9 1',
].join('\r\n')

function def(kind: string, id: number, name: string) {
  return { kind, id, name, file: '', fields: {}, line: 1, symbol: name.toLowerCase() }
}
const catalog: Project['catalog'] = {
  npc: [def('npc', 7, 'Man'), def('npc', 8, 'Fishing spot')],
  obj: [def('obj', 9, 'Arrow'), def('obj', 10, 'Rune')],
  flo: [def('flo', 5, 'Water')],
}
function start(text = source) {
  const square = readMap(text)
  set(
    {
      ...useStudio.getInitialState(),
      map,
      project: { maps: [map, 'm2_1'], catalog } as Project,
      selection: point,
      region: { [map]: square },
      layers: new Set(['NPC spawns', 'Ground items']),
    },
    true,
  )
  return square
}
function stage(values: Partial<SpawnFields>) {
  const current = get().spawnDraft!
  const draft = { ...current, fields: { ...current.fields, ...values } }
  set({ spawnDraft: draft })
  return draft
}
afterEach(() => set(useStudio.getInitialState(), true))

it('inspects and moves the second identical NPC in place, leaving selection and preview clean', () => {
  const square = start()
  const menu = menuAt({ point, scenery: [] }, { definitions: new Map(), floors: new Map() }, 0, 0)!
  const second = menu.targets[1]
  expect(second.detail).toContain('Row 10')
  second.actions.find(([name]) => name === 'Select and inspect')![1]()
  expect(get().spawnDraft?.row).toBe(square.spawns[2])
  applySpawn(get().spawnDraft!)
  const draft = stage({ x: 68, z: 69, level: 3 })
  expect(previewSpawn(draft)).toMatchObject({ error: '', changed: true, at: { x: 4, z: 5, level: 3 } })
  expect(dirty()).toBe(false)
  expect(get().undoStack).toHaveLength(0)
  applySpawn(draft)
  const edited = source.replace('0 1 2: 7\r\n==== OBJ', '3 4 5: 7\r\n==== OBJ')
  expect(get().region[map].source).toBe(edited)
  expect(get().selection).toEqual({ x: 68, z: 69, level: 3 })
  expect(get().spawnDraft).toBeUndefined()
  expect(get().undoStack).toHaveLength(1)
  undo()
  expect(get().region[map].source).toBe(source)
  expect(dirty()).toBe(false)
  second.actions.find(([name]) => name === 'Remove spawn')![1]()
  expect(get().error).toContain('again')
  expect(get().region[map].source).toBe(source)
  undo(true)
  expect(get().region[map].source).toBe(edited)
})

it('removes only the selected row, invalidates stale selections and checks original row values', () => {
  const square = start()
  const row = square.spawns[5]
  inspectSpawn({ map, square, row })
  const draft = stage({ count: 14 })
  set({ selection: { ...point, x: 67 } })
  expect(get().spawnDraft).toBeUndefined()
  applySpawn(draft)
  expect(dirty()).toBe(false)
  removeSpawn({ map, square, row })
  expect(get().region[map].source).toBe(source.slice(0, -'0 1 2: 9 1'.length))
  undo()
  expect(get().region[map].source).toBe(source)
  const change = { kind: 'spawn', type: 'OBJ', at: row, id: 10, count: 1, before: row } as const
  expect(() => modify(source + '0', change)).toThrow(/Stale/)
  expect(() => modify(source, { ...change, type: 'NPC' })).toThrow(/Stale/)
  expect(() => modify(source, { ...change, count: 256 })).toThrow(/255/)
  const padded = source.replace(/9 1$/, '009 01')
  expect(modify(padded, { ...change, id: 9 })).toBe(padded)
})

it('rejects invalid moves and quantities, then packs a replacement and a quantity of 255 in one frame', () => {
  const square = start()
  inspectSpawn({ map, square, row: square.spawns[5] })
  const original = get().spawnDraft!.fields
  for (const change of [
    { count: 256 },
    { count: 0 },
    { count: -1 },
    { count: 1.5 },
    { count: NaN },
    { x: 128 },
    { x: 64.5 },
    { z: 63 },
    { level: 4 },
    { level: -1 },
    { id: 7 },
    { id: 65536 },
  ]) {
    const draft = stage({ ...original, ...change })
    expect(previewSpawn(draft).error).toBeTruthy()
    applySpawn(draft)
    expect(get().region[map]).toBe(square)
    expect(get().undoStack).toHaveLength(0)
  }
  applySpawn(stage({ ...original, id: 10, count: 255 }))
  expect(get().region[map].source).toBe(source.replace(/9 1$/, '10 255'))
  expect([...packMap(get().region[map]).o]).toEqual([0, 66, 3, 0, 9, 1, 0, 9, 0, 0, 10, 255])
  undo()
  expect(get().region[map].source).toBe(source)
  const restored = get().region[map]
  inspectSpawn({ map, square: restored, row: restored.spawns[4] })
  applySpawn(stage({ x: 66 }))
  expect(get().region[map].objects.get(130)).toEqual([{ id: 9, count: 0 }])
})

it('counts entries separately by type and excludes the original row from capacity checks', () => {
  const square = start(source + '\r\n0 2 2: 9 1'.repeat(255))
  inspectSpawn({ map, square, row: square.spawns[3] })
  applySpawn(stage({ x: 66 }))
  expect(get().error).toContain('255')
  expect(dirty()).toBe(false)
  inspectSpawn({ map, square, row: square.spawns[6] })
  applySpawn(stage({ count: 255 }))
  expect(get().region[map].objects.get(130)).toHaveLength(255)
  placeSpawn({ ...point, x: 66 }, catalog.npc[0])
  expect(get().region[map].npcs.get(130)).toEqual([7])
  placeSpawn(point, catalog.obj[1])
  expect(get().region[map].objects.get(66)?.at(-1)).toEqual({ id: 10, count: 1 })
})

it('checks fishing water and banks on the destination plane, including pending IDs and neighboring drafts', () => {
  const square = start()
  set({
    related: [{ file: 'fish.npc', before: '', after: '', allocate: { symbol: 'island_saltfish', id: 11 } }],
  })
  inspectSpawn({ map, square, row: square.spawns[0] })
  expect(previewSpawn(stage({ id: 8 })).error).toContain('water')
  expect(previewSpawn(stage({ id: 11, x: 69, z: 69 })).error).toBe('')
  expect(previewSpawn(stage({ level: 1 })).error).toContain('water')
  const draft = stage({ x: 127, z: 74, level: 0 })
  expect(previewSpawn(draft).names).toEqual(['m2_1'])
  const bank = (tile: string) =>
    set({ region: { [map]: square, m2_1: readMap('==== MAP ====\n0 0 10: ' + tile + '\n==== LOC ====') } })
  bank('u1')
  expect(previewSpawn(draft).error).toBe('')
  bank('u1 f1')
  applySpawn(draft)
  expect(get().error).toContain('bank')
  expect(get().region[map]).toBe(square)
  bank('u1')
  applySpawn(draft)
  expect(get().region[map].npcs.get(63 * 64 + 10)).toEqual([11])
  placeSpawn(point, catalog.npc[1])
  expect(get().error).toContain('water')
  expect(get().undoStack).toHaveLength(1)
})
