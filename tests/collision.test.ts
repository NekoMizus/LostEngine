import { afterEach, expect, it } from 'vitest'
import {
  buildCollisionIndex,
  directions,
  inspectStep,
  neighbor,
  previewFix,
} from '../packages/core/collision.ts'
import { applyFix, get, inspectEdge, set, stageFix, undo, useStudio } from '../packages/core/store.ts'
import { readMap } from '../packages/formats/map.ts'
import type { Definition } from '../packages/formats/definitions.ts'
import { pickDirection } from '../packages/renderer/collision.ts'

function def(id: number, fields: Definition['fields']): Definition {
  return { kind: 'loc', symbol: 'loc' + id, id, name: '', line: 1, file: 'test.loc', fields }
}
const catalog = {
  definitions: new Map(
    [
      def(1, { model: 'wall' }),
      def(2, { blockwalk: 'no', model: 'door' }),
      def(3, { blockrange: 'no' }),
      def(4, { width: '2', length: '3' }),
      def(5, { active: 'no', op1: 'Read' }),
      def(6, { op1: 'Take' }),
      def(7, { model: 'base' }),
      def(8, { active: 'yes' }),
    ].map((d) => [d.id, d]),
  ),
  names: new Set(['wall_1', 'wall_3', 'door_1', 'base']),
}
const map = 'm1_1'
const at = (x: number, z: number, level = 0) => ({ x: 64 + x, z: 64 + z, level })
const center = at(8, 8)
function square(locs = '', land = '') {
  return readMap(['==== MAP ====', land, '==== LOC ====', locs].join('\r\n'))
}
function index(locs: string, land = '', level = 0) {
  return buildCollisionIndex({ [map]: square(locs, land) }, catalog, level)
}
function step(locs: string, land = '') {
  return inspectStep(index(locs, land), at(7, 8), center)
}
afterEach(() => set(useStudio.getInitialState(), true))

it.each([0, 1, 2, 3])('projects all wall shapes at angle %i in both directions', (angle) => {
  const straight = angle * 2
  for (const shape of [0, 1, 2, 3]) {
    const data = index('0 8 8: 1 ' + shape + ' ' + angle)
    for (const [side, [x, z]] of directions.entries()) {
      const other = neighbor(center, side)
      expect(pickDirection(72.5 + x * 0.4, 72.5 + z * 0.4)).toBe(side)
      const faces = shape === 0 ? [straight] : shape === 2 ? [straight, (straight + 2) % 8] : [straight + 1]
      const blocked =
        faces.includes(side) ||
        !!(side % 2 && faces.some((f) => (f + 1) % 8 === side || (f + 7) % 8 === side))
      for (const [from, to] of [
        [center, other],
        [other, center],
      ]) {
        const result = inspectStep(data, from, to)
        expect(result.movement).toBe(blocked ? 'Blocked' : 'Open')
        expect(result.projectiles).toBe(result.movement)
        expect(result.rows.length).toBe(Number(blocked))
      }
    }
  }
})

it('distinguishes open doorways, low walls, ground decoration and solid scenery', () => {
  expect(step('0 8 8: 2 0')).toMatchObject({
    movement: 'Open',
    projectiles: 'Open',
    rows: [{ loc: { id: 2 } }],
  })
  expect(step('0 8 8: 3 0')).toMatchObject({ movement: 'Blocked', projectiles: 'Open' })
  for (const shape of [4, 5, 6, 7, 8]) expect(step('0 8 8: 1 ' + shape).movement).toBe('Open')
  for (const id of [1, 5]) expect(step('0 8 8: ' + id + ' 22').movement).toBe('Open')
  for (const id of [6, 7, 8])
    expect(step('0 8 8: ' + id + ' 22')).toMatchObject({ movement: 'Blocked', projectiles: 'Open' })
  for (const shape of [9, 10, 11, 13, 21]) {
    const data = index('0 6 7: 4 ' + shape + ' 1')
    expect(inspectStep(data, at(9, 8), center).movement).toBe('Blocked')
    expect(inspectStep(data, center, at(8, 9)).movement).toBe('Open')
  }
})

it('tests terrain on entry, both sides of a diagonal and the destination faces', () => {
  const data = index('0 9 9: 1 0', '0 8 9: f1\r\n0 9 8: f1')
  expect(inspectStep(data, center, at(8, 9)).movement).toBe('Blocked')
  expect(inspectStep(data, at(8, 9), center).movement).toBe('Open')
  const result = inspectStep(data, center, at(9, 9))
  expect(result.terrain.map((t) => t.tile.flags)).toEqual([1, 1, 0])
  expect(result.rows).toHaveLength(1)
  expect(result.projectiles).toBe('Blocked')
  expect(() => inspectStep(data, center, at(9, 9, 1))).toThrow()
  expect(() => inspectStep(data, center, at(9, 10))).toThrow()
})

it('lowers bridge sources at their anchor, skipping buried rows and retaining the original level', () => {
  const data = index('0 8 8: 1 0\r\n1 8 8: 3 0\r\n1 8 8: 4 10', '0 8 8: f1\r\n1 8 8: f3')
  const result = inspectStep(data, at(7, 8), center)
  expect(result.rows.map((b) => b.loc.id)).toEqual([3, 4])
  expect(result.terrain).toMatchObject([{ at: { level: 1 }, tile: { flags: 3 } }])
  expect(inspectStep(data, at(10, 8), at(9, 8)).movement).toBe('Blocked')
  expect(step('0 8 8: 1 0', '0 8 8: f1\r\n1 8 8: f2').movement).toBe('Open')
})

it('shows missing squares and definitions as unknown and resolves footprints across a loaded seam', () => {
  const west = square('0 63 8: 1 0 2\r\n0 63 8: 4 10')
  const from = at(63, 8),
    to = at(64, 8)
  const missing = buildCollisionIndex({ [map]: west }, catalog, 0)
  expect(inspectStep(missing, from, to)).toMatchObject({ movement: 'Unknown', missing: ['m2_1'] })
  const loaded = buildCollisionIndex({ [map]: west, m2_1: square() }, catalog, 0)
  expect(inspectStep(loaded, from, to).rows).toHaveLength(2)
  expect(inspectStep(loaded, to, from).movement).toBe('Blocked')
  expect(step('0 8 8: 999 0')).toMatchObject({ movement: 'Unknown', projectiles: 'Unknown' })
  expect(step('0 8 8: 999 0 2').movement).toBe('Open')
})

it('previews and clears just the bridge terrain bit across a seam, preserving stacked walls and history', () => {
  const east = square('1 0 8: 1 0\r\n1 0 8: 1 0', '1 0 8: h20 f7 u3')
  const from = at(63, 8)
  set({ map, region: { [map]: square(), m2_1: east }, selection: from })
  inspectEdge(from, 4)
  const current = () => inspectStep(buildCollisionIndex(get().region, catalog, 0), from, at(64, 8))
  stageFix('m2_1', { kind: 'terrain', at: current().terrain[0].at, block: false }, catalog)
  const preview = get().collisionPreview!
  expect(preview.after.source).toBe(east.source.replace('f7', 'f6'))
  expect(get().region.m2_1).toBe(east)
  applyFix(preview, catalog)
  expect(get().selection).toEqual(from)
  expect(current().movement).toBe('Blocked')
  const [a, b] = current().rows
  expect(a.loc.line).not.toBe(b.loc.line)
  stageFix(b.map, { kind: 'rotate', loc: b.loc, turns: -1 }, catalog)
  applyFix(get().collisionPreview!, catalog)
  expect(get().region.m2_1.locs.map((l) => l.angle)).toEqual([0, 3])
  expect(current().rows).toHaveLength(1)
  undo()
  expect(current().rows).toHaveLength(2)
  undo()
  expect(get().region.m2_1.source).toBe(east.source)
  undo(true)
  expect(get().region.m2_1.source).toBe(preview.after.source)
})

it('rejects expired previews, invalid flags, incompatible shapes and stale rows', () => {
  const before = square('0 8 8: 1 2', '0 8 8: f32')
  const loc = before.locs[0]
  set({ map, region: { [map]: before }, selection: center })
  inspectEdge(center, 0)
  stageFix(map, { kind: 'remove', loc }, catalog)
  const preview = get().collisionPreview!
  inspectEdge(center, 2)
  expect(get().collisionPreview).toBeUndefined()
  applyFix(preview, catalog)
  expect(get().error).toMatch(/expired/)
  expect(() => previewFix(before, map, { kind: 'terrain', at: loc, block: true }, catalog)).toThrow(/32/)
  expect(() => previewFix(before, map, { kind: 'replace', loc, id: 2 }, catalog)).toThrow(/compatible/)
  expect(() => previewFix(before, map, { kind: 'remove', loc: { ...loc } }, catalog)).toThrow(/current/)
  expect(get().undoStack).toEqual([])
})
