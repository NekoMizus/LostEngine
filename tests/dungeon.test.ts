import { afterEach, expect, it } from 'vitest'
import type { Project } from '../packages/core/api.ts'
import {
  dungeonChanges,
  dungeonDefaults as defaults,
  generateDungeon,
  projectDungeon,
} from '../packages/core/dungeon.ts'
import { roomCatalog } from '../packages/core/room.ts'
import { applyDungeon, get, set, startArea, startDungeon, undo, useStudio } from '../packages/core/store.ts'
import { captureArea } from '../packages/core/tools.ts'
import { key, readMap } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

const map = 'm1_1'
function def(kind: string, id: number, symbol: string, fields: Record<string, string> = {}) {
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
  maps: [map],
  revision: 289,
  catalog: {
    flo: [def('flo', 10, 'darkstone', { overlay: 'yes' }), def('flo', 2, 'earth')],
    loc: [
      def('loc', 1, 'castlewall', { model: 'wall' }),
      def('loc', 2, 'bench', { length: '3' }),
      def('loc', 3, 'arch', { model: 'wall', blockwalk: 'no' }),
    ],
  },
  textures: {},
  models: { wall_1: new Uint8Array(), wall_3: new Uint8Array() },
}
const catalog = roomCatalog(project)
const text =
  '==== MAP ====\r\n' +
  Array.from({ length: 4096 }, (_, i) => '0 ' + (i >> 6) + ' ' + (i & 63) + ': h30 f8 u1\r\n').join('') +
  '2 13 13: h30 u4\r\n==== LOC ====\r\n0 4 4: 2\r\n==== NPC ====\r\n0 8 7: 1\r\n==== OBJ ====\r\n0 5 7: 2 4'
const flat = readMap(text)
const start = { x: 74, z: 74, level: 0 },
  end = { x: 90, z: 86, level: 0 }
function rectangle(reverse = false, level = 0) {
  const a = { ...start, level },
    b = { ...end, level }
  return captureArea(flat, map, reverse ? b : a, reverse ? a : b, catalog.index.loc.ids)
}
const area = rectangle()
function begin(square = flat, selection = area) {
  set({ ...useStudio.getInitialState(), project, map, selection: start, region: { [map]: square } }, true)
  startArea()
  set({ rectangle: selection })
  startDungeon()
}
afterEach(() => set(useStudio.getInitialState(), true))

it('connects all rooms and seals every exposed edge once, even for narrow passages', () => {
  for (const [width, length, rooms] of [
    [5, 5, 1],
    [17, 13, 6],
    [13, 27, 12],
    [31, 31, 49],
    [64, 64, 225],
  ]) {
    for (const seed of [0, 289, 999999])
      for (const corridor of [1, 2, 3]) {
        const d = generateDungeon(width, length, { ...defaults, seed, corridor, rooms })
        expect(d.rooms).toHaveLength(rooms)
        const index = (x: number, z: number) => x * length + z
        const gates = new Set([...d.entrance, ...d.exit].map((p) => index(p.x, p.z)))
        expect(gates.size).toBe(2 * corridor)
        const occupied = new Set<number>()
        for (const r of d.rooms) {
          expect([r.width, r.length].every((n) => n >= 3 && n <= 7)).toBe(true)
          for (let x = r.x; x < r.x + r.width; x++)
            for (let z = r.z; z < r.z + r.length; z++) {
              const k = index(x, z)
              if (occupied.has(k) || !d.reachable.has(k)) throw Error('Overlapping or unreachable room')
              occupied.add(k)
            }
        }
        const edges = new Set<string>()
        for (let x = 0; x < width; x++)
          for (let z = 0; z < length; z++) {
            const k = index(x, z),
              walk = d.reachable.has(k)
            if (!x || !z || x === width - 1 || z === length - 1) expect(walk).toBe(gates.has(k))
            if (x && walk !== d.reachable.has(k - length)) edges.add(k + 'W')
            if (z < length - 1 && walk !== d.reachable.has(k + 1)) edges.add(k + 'N')
          }
        const anchors = new Set<number>()
        for (const w of d.walls) {
          const k = index(w.x, w.z)
          anchors.add(k)
          if (w.angle === 0 && !edges.delete(k + 'W')) throw Error('Unexpected west wall')
          if ((w.angle === 1 || w.shape === 2) && !edges.delete(k + 'N')) throw Error('Unexpected north wall')
        }
        expect(anchors.size).toBe(d.walls.length)
        expect(edges.size).toBe(0)
      }
  }
})

it('reproduces JM2 bytes, follows the saved route, and preserves other tiles and spawns', () => {
  const build = (reverse: boolean) => {
    const rect = rectangle(reverse)
    begin(flat, rect)
    applyDungeon(rect, defaults)
    expect(get().undoStack).toHaveLength(1)
    expect(get().tool).toBe('Select')
    return get().region[map]
  }
  const saved = build(false)
  expect(build(true).source).toBe(saved.source)
  expect(build(false).source).toBe(saved.source)
  expect(saved.npcs).toEqual(flat.npcs)
  expect(saved.objects).toEqual(flat.objects)
  expect(saved.locs[0]).toEqual(flat.locs[0])
  expect(
    saved.locs.slice(1).every((p) => p.x >= 10 && p.x <= 26 && p.z >= 10 && p.z <= 22 && p.level === 0),
  ).toBe(true)
  expect(saved.land.size).toBe(flat.land.size)
  expect(saved.source.endsWith('0 5 7: 2 4')).toBe(true)
  const { layout } = projectDungeon(flat, area, catalog, defaults)
  const open = new Set<number>()
  for (const [k, t] of saved.land) {
    const x = (k >> 6) & 63,
      z = k & 63
    if (k >= 4096 || x < 10 || x > 26 || z < 10 || z > 22) {
      expect(t).toEqual(flat.land.get(k))
      continue
    }
    expect(t).toMatchObject({ h: 30, u: 1, flags: t.o ? 8 : 9 })
    if (!(t.flags & 1)) {
      expect(t.o).toBe(11)
      open.add(k)
    }
  }
  const gate = (p: { x: number; z: number }) => key({ level: 0, x: p.x + 10, z: p.z + 10 })
  const visited = new Set([gate(layout.entrance[0])])
  for (const k of visited) for (const step of [-64, 64, -1, 1]) if (open.has(k + step)) visited.add(k + step)
  expect(visited).toEqual(open)
  expect(visited.has(gate(layout.exit[0]))).toBe(true)
  expect(visited.size).toBe(layout.reachable.size)
  undo()
  expect(get().region[map]).toEqual(flat)
  expect(get().drafts).toEqual({})
  undo(true)
  expect(packMap(get().region[map])).toEqual(packMap(saved))
})

it.each([
  ['Scenery', text.replace('0 4 4: 2', '0 8 13: 2 10 1')],
  ['NPCs', text.replace('0 8 7: 1', '0 12 12: 1')],
  ['ground items', text.replace('0 5 7: 2', '0 12 12: 2')],
  ['blocked', text.replace('0 10 10: h30 f8', '0 10 10: h30 f9')],
  ['overlays', text.replace('0 11 11: h30', '0 11 11: h30 o4')],
  ['bridges', text.replace('==== LOC', '1 11 11: f2\r\n==== LOC')],
  ['limit', text.replace('0 10 10: h30 f8', '0 10 10: h30 f32')],
  ['Flatten', text.replace('0 27 23: h30', '0 27 23: h31')],
])('previews and rejects %s in the current draft', (message, source) => {
  const square = readMap(source)
  begin(square)
  const plan = projectDungeon(square, area, catalog, defaults)
  expect(plan.invalid.length).toBeGreaterThan(0)
  expect(() => dungeonChanges(plan)).toThrow(message)
  applyDungeon(area, defaults)
  expect(get().error).toContain(message)
  expect(get().region[map]).toBe(square)
  expect(get().undoStack).toEqual([])
  expect(get().drafts).toEqual({})
})

it('validates dimensions, assets, stale selections and both approaches', () => {
  for (const patch of [
    { rooms: 13 },
    { min: 8 },
    { max: 2 },
    { seed: -1 },
    { corridor: 4 },
    { rooms: 1.1 },
    { wall: 'arch' },
    { floor: 'unknown' },
  ])
    expect(() => dungeonChanges(projectDungeon(flat, area, catalog, { ...defaults, ...patch }))).toThrow()
  begin()
  applyDungeon(rectangle(), defaults)
  expect(get().undoStack).toEqual([])
  const upper = rectangle(false, 3)
  const options = { ...defaults, floor: 'earth' }
  const plan = projectDungeon(flat, upper, catalog, options)
  expect(plan.invalid).toHaveLength(4)
  expect(() => dungeonChanges(plan)).toThrow('upper-plane')
  const approaches = plan.invalid.map((p) => '3 ' + (p.x + 10) + ' ' + (p.z + 10) + ': u1\n').join('')
  const square = readMap(text.replace('==== LOC', approaches + '==== LOC'))
  const changes = dungeonChanges(projectDungeon(square, upper, catalog, options))
  expect(changes.every((c) => (c.kind === 'loc' ? c.after?.level === 3 : c.at.level === 3))).toBe(true)
  expect(changes.some((c) => c.kind === 'tile' && c.tile.u === 3)).toBe(true)
})

it('keeps the requested width through the approach corridors on both axes', () => {
  for (const corridor of [1, 2, 3]) {
    for (const [width, length] of [
      [33, 5],
      [5, 33],
    ]) {
      const d = generateDungeon(width, length, { ...defaults, rooms: 1, max: 3, corridor })
      const r = d.rooms[0]
      for (let i = 0; i < 33; i++) {
        const crossSection = [1, 2, 3].filter((j) =>
          d.reachable.has(width === 33 ? i * length + j : j * length + i),
        )
        const offset = i - (width === 33 ? r.x : r.z)
        expect(crossSection).toHaveLength(offset >= 0 && offset < 3 ? 3 : corridor)
      }
    }
  }
})

it('rejects map edges and occupied landings without changing outside terrain', () => {
  const west = captureArea(flat, map, { ...start, x: 64 }, end, catalog.index.loc.ids)
  expect(() => dungeonChanges(projectDungeon(flat, west, catalog, defaults))).toThrow('active square')
  const east = captureArea(flat, map, start, { ...end, x: 127 }, catalog.index.loc.ids)
  expect(() => dungeonChanges(projectDungeon(flat, east, catalog, defaults))).toThrow('north and east')
  const { entrance, exit } = projectDungeon(flat, area, catalog, defaults)
  for (const [x, z] of [
    [entrance.x - 1, entrance.z],
    [exit.x + 1, exit.z],
  ]) {
    const prefix = '0 ' + (x - 64) + ' ' + (z - 64) + ': h30 '
    const square = readMap(text.replace(prefix + 'f8', prefix + 'f9'))
    const plan = projectDungeon(square, area, catalog, defaults)
    expect(plan.invalid).toEqual([{ x: x - start.x, z: z - start.z }])
    expect(() => dungeonChanges(plan)).toThrow('blocked')
  }
})
