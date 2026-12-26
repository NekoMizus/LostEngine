import { expect, it } from 'vitest'
import {
  activateLayer,
  activeLayer,
  choose,
  get,
  group,
  paintCollision,
  set,
  toggle,
  togglePlacement,
  undo,
  useStudio,
  world,
} from '../packages/core/store.ts'
import { menuAt } from '../packages/editors/context.tsx'
import { readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

const map = 'm2_1'
const point = { x: 128, z: 64, level: 0 }
const second = { ...point, z: 65 }
const source = [
  '==== MAP ====',
  '0 0 0: h20 o3;2;1 f6 u4',
  '0 0 2: f32',
  '1 0 0: u1',
  '==== LOC ====',
  '0 0 0: 2',
  '0 0 0: 2 10 3',
  '1 0 0: 3',
  '==== NPC ====',
  '0 0 0: 9',
  '==== OBJ ====',
  '0 0 0: 7 5',
].join('\r\n')
const tree = { id: 2, kind: 'loc', name: 'Tree', fields: {}, symbol: 'tree', file: 'tree.loc', line: 1 }
const assets = { definitions: new Map([[2, tree]]), floors: new Map() }
function start() {
  const square = readMap(source)
  set({
    ...useStudio.getInitialState(),
    map,
    saved: source,
    region: { [map]: square },
    selection: world(square.locs[0], map),
  })
  return square.locs
}

it('switches asset categories, drops incompatible brushes and leaves hidden tools', () => {
  start()
  choose(tree)
  expect(activeLayer()).toBe('Scenery')
  activateLayer('NPC spawns')
  expect(get().assetCategory).toBe('npc')
  expect(get().brush).toBeUndefined()
  expect(get().layers.has('NPC spawns')).toBe(true)
  toggle('NPC spawns')
  expect(get().tool).toBe('Select')
  activateLayer('Collision')
  expect(get()).toMatchObject({ tool: 'Collision', size: 1, collisionMode: 'Block' })
  toggle('Grid')
  expect(activeLayer()).toBe('Collision')
  toggle('Collision')
  expect(activeLayer()).toBeUndefined()
})

it('updates just the terrain movement bit, packs it, and undoes a whole stroke', () => {
  start()
  activateLayer('Collision')
  paintCollision([point, second], true)
  const blocked = get().region[map]
  expect(blocked.land.get(0)).toEqual({ ...readMap(source).land.get(0), flags: 7 })
  expect(blocked.land.get(1)?.flags).toBe(1)
  expect(blocked.land.get(4096)?.flags).toBe(0)
  expect([...packMap(blocked).m.slice(0, 8)]).toEqual([11, 3, 56, 85, 1, 20, 50, 0])
  paintCollision([point, second], true)
  expect(get().undoStack).toHaveLength(1)
  undo()
  expect(get().region[map].source).toBe(source)
  undo(true)
  paintCollision([point, second], false)
  expect(get().region[map].source).toBe(source)
})

it('rejects unencodable, cross-plane or cross-square strokes atomically', () => {
  start()
  for (const p of [
    { ...point, z: 66 },
    { ...point, level: 1 },
    { ...point, x: 127 },
  ]) {
    set({ error: '' })
    paintCollision([point, p], true)
    expect(get().error).toBeTruthy()
    expect(get().region[map].source).toBe(source)
    expect(get().undoStack).toHaveLength(0)
  }
})

it('lists visible stacks once on the working plane and edits only the named row', () => {
  const [a, b, roof] = start()
  togglePlacement(b)
  const hit = { point, scenery: [a, a, roof].map((loc) => ({ map, loc })) }
  const menu = () => menuAt(hit, assets, 0, 0)!
  expect(menu().targets.map((t) => t.name)).toEqual(['Tree', 'Tree', 'Terrain'])
  const [first] = menu().targets
  first.actions.find(([name]) => name === 'Rotate right')![1]()
  expect(get().region[map].locs.map((p) => p.angle)).toEqual([1, 3, 0])
  undo()
  expect(group()).toHaveLength(2)
  menu().targets[0].actions.find(([name]) => name === 'Copy')![1]()
  expect(get().clipboard).toEqual([a])
  expect(menu().paste).toBeDefined()
  set({ clipboard: [a, b] })
  expect(menu().paste).toBeUndefined()
  toggle('Scenery')
  activateLayer('Ground items')
  expect(menu().targets.map((t) => t.layer)).toEqual(['Ground items', 'Terrain'])
  menu().targets[0].actions.find(([name]) => name === 'Remove spawn')![1]()
  expect(get().region[map].objects.size).toBe(0)
  expect(get().region[map].npcs.get(0)).toEqual([9])
  set({ selection: { ...point, level: 1 } })
  expect(menu()).toBeNull()
})

it('keeps a sampled placement shape and angle, and pastes one copy at the targeted tile', () => {
  const [, b] = start()
  const target = () => menuAt({ point: second, scenery: [{ map, loc: b }] }, assets, 0, 0)!
  target().targets[1].actions.find(([name]) => name === 'Sample scenery')![1]()
  expect(get()).toMatchObject({ tool: 'Place', brush: tree, size: 1, sampledShape: 10, angle: 3 })
  target().targets[1].actions.find(([name]) => name === 'Copy')![1]()
  target().paste!()
  expect(get().region[map].locs.at(-1)).toMatchObject({ id: 2, level: 0, x: 0, z: 1, angle: 3 })
  undo()
  expect(get().region[map].source).toBe(source)
  set({ region: { ...get().region, m1_1: readMap(source) } })
  const neighbor = menuAt({ point: { ...point, x: 64 }, scenery: [] }, assets, 0, 0)!
  expect(neighbor.paste).toBeUndefined()
  expect(neighbor.targets[0].actions.map(([name]) => name)).toEqual([
    'Select and inspect',
    'Frame scenery',
    'Sample scenery',
  ])
})
