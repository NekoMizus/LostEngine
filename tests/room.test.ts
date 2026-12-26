import { Assets } from '../packages/renderer/assets.ts'
import { afterEach, expect, it } from 'vitest'
import type { Project } from '../packages/core/api.ts'
import { projectRoom, roomCatalog, roomChanges, timber, type Outline } from '../packages/core/room.ts'
import { applyRoom, get, set, startRoom, undo, useStudio } from '../packages/core/store.ts'
import type { Definition } from '../packages/formats/definitions.ts'
import { key, readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

function def(kind: string, id: number, symbol: string, fields: Record<string, string> = {}): Definition {
  return { kind, id, symbol, name: '', line: 1, file: '', fields }
}
const project: Project = {
  root: '',
  labels: [],
  animations: {},
  animationIds: new Map(),
  files: [],
  diagnostics: [],
  nextIds: {},
  maps: ['m1_1'],
  revision: 289,
  catalog: {
    texture: [],
    flo: [def('flo', 8, 'woodenfloor', { overlay: 'yes' }), def('flo', 2, 'earth')],
    loc: [
      def('loc', 5, 'timberwall', { model: 'wall' }),
      def('loc', 8, 'thatched_timberroof', { model: 'roof' }),
      def('loc', 10, 'arch', { model: 'arch', blockwalk: 'no' }),
      def('loc', 11, 'table', { length: '3' }),
    ],
  },
  textures: {},
  models: Object.fromEntries(
    ['wall_1', 'wall_3', 'roof_a', 'roof_s', 'roof_h', 'arch_1'].map((n) => [n, new Uint8Array()]),
  ),
}
const map = 'm1_1'
const at = (x: number, z: number, level = 0) => ({ x: x + 64, z: z + 64, level })
const start = at(10, 10),
  end = at(14, 16),
  opening = at(12, 10)
const outline = { start, end, opening }
const draft = { catalog: roomCatalog(project), options: timber, outline, hideRoof: false }
const text =
  '==== MAP ====\n' +
  Array.from({ length: 4096 }, (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 f8 u1\n').join('') +
  '==== LOC ====\n0 2 2: 11\n==== NPC ====\n0 12 12: 9\n==== OBJ ====\n0 12 12: 2 55\n'
const flat = readMap(text)
function begin(plan: Outline = outline) {
  set({ ...useStudio.getInitialState(), project, map, selection: start, region: { [map]: flat } }, true)
  startRoom()
  set({ room: { ...get().room!, outline: plan } })
}
afterEach(() => set(useStudio.getInitialState(), true))

it.each([at(10, 13), at(12, 16), at(14, 13), opening])(
  'seals every edge except $x,$z and covers the whole floor',
  (door) => {
    const plan = projectRoom(flat, map, 0, { ...draft, outline: { start: end, end: start, opening: door } })
    expect(plan.issues).toEqual([])
    expect(plan.walls.filter((w) => w.shape === 0)).toHaveLength(15)
    expect(plan.walls.filter((w) => w.shape === 2)).toMatchObject([
      { ...start, angle: 3 },
      { ...at(10, 16), angle: 0 },
      { ...at(14, 10), angle: 2 },
      { ...end, angle: 1 },
    ])
    expect(plan.roof).toHaveLength(35)
    expect(plan.points).toHaveLength(35)
    for (const [i, p] of plan.points.entries()) {
      const sides = [p.x === start.x, p.z === end.z, p.x === end.x, p.z === start.z]
      const angles = sides.flatMap((on, i) => (on ? [i] : []))
      const wall = plan.walls.find((w) => p.x === w.x && p.z === w.z)
      if (!angles.length || (door.x === p.x && door.z === p.z)) expect(wall).toBeUndefined()
      else {
        expect(wall?.angle).toBe(angles[0] === 0 && angles[1] === 3 ? 3 : angles[0])
        expect(wall?.level).toBe(0)
      }
      const roof = plan.roof[i]
      expect(roof).toMatchObject({ ...p, level: 1, shape: [17, 12, 13][angles.length] })
      if (angles.length) expect(roof.angle).toBe(angles[0] === 0 && angles[1] === 3 ? 1 : (angles[0] + 2) % 4)
    }
    begin({ ...outline, opening: door })
    applyRoom()
    const saved = get().region[map]
    expect(get().tool).toBe('Select')
    expect(get().undoStack).toHaveLength(1)
    expect(saved.locs).toHaveLength(55)
    expect(saved.locs[0]).toEqual(flat.locs[0])
    expect(saved.npcs).toEqual(flat.npcs)
    expect(saved.objects).toEqual(flat.objects)
    expect([...saved.land.values()].filter((t) => t.o === 9)).toHaveLength(35)
    expect(saved.land.get(key({ level: 0, x: 12, z: 10 }))).toMatchObject({ h: 30, u: 1, o: 9, flags: 12 })
    undo()
    expect(get().region[map]).toEqual(flat)
    expect(get().drafts).toEqual({})
    undo(true)
    expect(packMap(get().region[map])).toEqual(packMap(saved))
  },
)

it('filters presets and rejects unavailable shapes, blocking doorways and invalid symbols', () => {
  expect(draft.catalog.hasTimber).toBe(true)
  expect(roomCatalog({ ...project, revision: 225 }).hasTimber).toBe(false)
  const models = { ...project.models }
  delete models.roof_s
  const catalog = roomCatalog({ ...project, models })
  expect(catalog.hasTimber).toBe(false)
  expect(catalog.choices('roof')).toEqual([])
  expect(() => roomChanges(projectRoom(flat, map, 0, { ...draft, catalog }))).toThrow('shape 13')
  expect(draft.catalog.errors({ ...timber, doorway: 'timberwall' })).toContain(
    'Choose a nonblocking doorway without actions.',
  )
  expect(draft.catalog.errors({ ...timber, floor: 'unknown' })).toHaveLength(1)
})

it('places a nonblocking arch on an unroofed upper floor and keeps flags and spawns', () => {
  const square = readMap(text.replace('==== LOC ====', '3 12 9: u1\n3 12 10: o4;1;3 f8\n==== LOC ===='))
  const upper = { ...draft, outline: { start: at(10, 10, 3), end: at(14, 16, 3), opening: at(12, 10, 3) } }
  expect(() => roomChanges(projectRoom(square, map, 3, upper))).toThrow('planes 0–2')
  const plan = projectRoom(square, map, 3, {
    ...upper,
    options: { ...timber, floor: 'earth', doorway: 'arch', roof: '' },
  })
  expect(plan.roof).toEqual([])
  expect(plan.walls).toContainEqual({ ...at(12, 10, 3), angle: 3, shape: 0, id: 10, line: 0 })
  expect(roomChanges(plan)).toContainEqual({
    kind: 'tile',
    at: { level: 3, x: 12, z: 10 },
    tile: { h: 0, flags: 8, o: 0, u: 3, shape: 0, rotation: 0 },
  })
})

it.each([
  ['slope', text.replace('0 15 17: h30', '0 15 17: h31'), 'Flatten'],
  ['blocked path', text.replace('0 12 9: h30 f8', '0 12 9: h30 f9'), 'blocked'],
  ['flag overflow', text.replace('0 11 11: h30 f8', '0 11 11: h30 f32'), 'limit'],
  ['bridge', text.replace('==== LOC', '1 10 11: f2\n==== LOC'), 'bridges'],
  ['upper floor', text.replace('==== LOC', '1 10 11: u1\n==== LOC'), 'occupies'],
  ['roof height', text.replace('==== LOC', '1 10 11: h1\n==== LOC'), 'roof height'],
  ['roof overlap', text.replace('0 2 2: 11', '1 13 11: 11'), 'Scenery'],
  ['rotated footprint', text.replace('0 2 2: 11', '0 8 12: 11 10 1'), 'Scenery'],
])('marks and rejects %s', (_, source, reason) => {
  const plan = projectRoom(readMap(source), map, 0, draft)
  expect(plan.invalid.size).toBeGreaterThan(0)
  expect(() => roomChanges(plan)).toThrow(reason)
})

it.each([
  { opening: undefined },
  { opening: start },
  { end: at(11, 14) },
  { end: at(63, 17) },
  { end: at(64, 16) },
  { end: at(14, 16, 1) },
])('refuses invalid plans without history %o', (patch) => {
  begin({ ...outline, ...patch })
  applyRoom()
  expect(get().error).toBeTruthy()
  expect(get().undoStack).toEqual([])
  expect(get().region[map]).toBe(flat)
  expect(get().drafts).toEqual({})
})

it('drops plans on navigation, tool changes and source changes', () => {
  for (const patch of [
    { selection: at(11, 10, 1) },
    { map: 'm0_0' },
    { tool: 'Select' as const },
    { region: { [map]: readMap(text) } },
  ]) {
    begin()
    set(patch)
    expect(get().room).toBeUndefined()
    expect(get().tool).toBe('Select')
    expect(get().drafts).toEqual({})
  }
})

it('requires the thatch texture and renders the roof with the replacement material', () => {
  const roof = def('loc', 8, 'thatched_timberroof', { model: 'roof', retex1s: 'tile', retex1d: 'thatch' })
  const p = {
    ...project,
    catalog: { ...project.catalog, loc: [...project.catalog.loc, roof] },
    textures: { tile: new Uint8Array() },
  }
  const catalog = roomCatalog(p)
  expect(catalog.hasTimber).toBe(false)
  expect(catalog.choices('roof')).toEqual([])
  const assets = new Assets(p)
  try {
    assets.textureIds.set('tile', 6)
    assets.textureIds.set('thatch', 18)
    assets.models.set('roof_h', {
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      faces: [{ a: 0, b: 1, c: 2, alpha: 0, colour: 6, texture: 0 }],
      axes: [[0, 1, 2]],
      labels: new Uint8Array(),
    })
    expect(assets.geometry(roof, 17)?.materials[0]).toBe(assets.material(18))
  } finally {
    assets.dispose()
  }
})
