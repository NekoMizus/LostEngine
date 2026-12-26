import { afterEach, expect, it, vi } from 'vitest'
import { buildCollisionIndex, directions, inspectStep, neighbor } from '../packages/core/collision.ts'
import { findRoute, routeMaps } from '../packages/core/route.ts'
import { get, mapStream, set, useStudio, toggle } from '../packages/core/store.ts'
import type { Project } from '../packages/core/api.ts'
import { readMap } from '../packages/formats/map.ts'

const catalog = {
  definitions: new Map([
    [
      1,
      {
        id: 1,
        kind: 'loc',
        symbol: 'wall',
        name: '',
        fields: { blockrange: 'no' },
        file: 'test.loc',
        line: 1,
      },
    ],
  ]),
  names: new Set<string>(),
}
const square = (land = '', locs = '') => readMap(['==== MAP ====', land, '==== LOC ====', locs].join('\n'))
const p = (x: number, z: number) => ({ x, z, level: 0 })
const start = p(32, 32)
const small = { size: 1, limit: 32 } as const
const large = { size: 2, limit: 32 } as const
const index = (land = '', locs = '') => buildCollisionIndex({ m0_0: square(land, locs) }, catalog, 0)
afterEach(() => {
  set(useStudio.getInitialState(), true)
  vi.unstubAllGlobals()
})

it('counts moves, handles zero length and follows 289 tie breaking', () => {
  const data = index()
  expect(findRoute(data, start, start, small)).toMatchObject({ distance: 0, path: [start] })
  expect(findRoute(data, start, p(32, 35), small)).toMatchObject({
    distance: 3,
    path: [start, p(32, 33), p(32, 34), p(32, 35)],
  })
  expect(findRoute(data, start, p(34, 33), small).path).toEqual([start, p(33, 32), p(34, 33)])
  expect(() => findRoute(data, start, { ...start, level: 1 }, small)).toThrow(/plane/)
  expect(findRoute(data, start, p(16, 32), small).distance).toBe(16)
  expect(findRoute(data, start, p(48, 32), small).status).toBe('Outside search limit')
  expect(findRoute(data, start, p(47, 32), large).status).toBe('Outside search limit')
})

it('detours around a blocked diagonal and keeps all original bridge contributors', () => {
  const data = index('1 33 32: f3', '1 33 32: 1 0\n1 33 32: 1 0')
  const result = findRoute(data, start, p(33, 33), small)
  expect(result.path).toEqual([start, p(32, 33), p(33, 33)])
  expect(result.failure?.step.rows.map((r) => r.loc.line)).toEqual([4, 5])
  expect(result.failure?.step.terrain.find((t) => t.tile.flags)?.at.level).toBe(1)
  expect(result.failure?.step.projectiles).toBe('Open')
})

it('checks both leading corners and the swept flanks of a 2×2 actor in every direction', () => {
  for (const [d, [dx, dz]] of directions.entries()) {
    const to = neighbor(start, d)
    const data = index()
    const tiles = inspectStep(data, start, to, 2).terrain
    expect(tiles).toHaveLength(dx && dz ? 3 : 2)
    for (const { at } of tiles) {
      expect(at.x).toBeGreaterThanOrEqual(to.x)
      expect(at.x).toBeLessThanOrEqual(to.x + 1)
      expect(at.z).toBeGreaterThanOrEqual(to.z)
      expect(at.z).toBeLessThanOrEqual(to.z + 1)
      const blocked = index('0 ' + at.x + ' ' + at.z + ': f1')
      expect(findRoute(blocked, start, to, large).distance).not.toBe(1)
    }
  }
  // East movement catches an internal north wall. Northeast also sweeps the far north face.
  expect(inspectStep(index('', '0 34 32: 1 0 1'), start, p(33, 32), 2).movement).toBe('Blocked')
  expect(inspectStep(index('', '0 34 33: 1 0 1'), start, p(33, 32), 2).movement).toBe('Open')
  expect(inspectStep(index('', '0 34 33: 1 0 1'), start, p(33, 33), 2).movement).toBe('Blocked')
})

it('distinguishes narrow, unknown and open gates from an irrelevant unknown', () => {
  const gate = Array.from({ length: 32 }, (_, i) => i + 16)
    .filter((z) => z !== 32)
    .map((z) => '0 34 ' + z + ': f1')
    .join('\n')
  const goal = p(36, 32)
  expect(findRoute(index(gate), start, goal, small).distance).toBe(4)
  expect(findRoute(index(gate), start, goal, large).status).toBe('Unreachable within search area')
  const unresolved = index(gate, '0 34 32: 99 10')
  expect(findRoute(unresolved, start, goal, small)).toMatchObject({ status: 'Unknown territory', path: [] })
  expect(findRoute(unresolved, start, goal, large).status).toBe('Unreachable within search area')
  expect(findRoute(index(gate.replace('0 34 33: f1', '')), start, goal, large).distance).toBe(4)
})

it('uses loaded neighbors across a seam and rejects incomplete footprints', () => {
  const from = p(63, 32),
    to = p(65, 32)
  expect(findRoute(index(), from, to, small).failure?.step.missing).toEqual(['m1_0'])
  expect(findRoute(index(), from, from, large).status).toBe('Unknown territory')
  const loaded = buildCollisionIndex({ m0_0: square(), m1_0: square() }, catalog, 0)
  expect(findRoute(loaded, from, to, large).path).toEqual([from, p(64, 32), to])
  expect(routeMaps(from, 32)).toEqual(['m0_0', 'm1_0'])
})

it('pins the route across camera moves and releases it on plane or visibility changes', async () => {
  const project = { maps: ['m0_0', 'm1_0'] } as Project
  const squares = vi.fn(async () => ({ m1_0: square() }))
  vi.stubGlobal('window', { studio: { squares } })
  set({ project, map: 'm0_0', region: { m0_0: square() }, selection: start, layers: new Set(['Collision']) })
  const stream = mapStream()
  try {
    const route = { start: p(63, 32), end: p(65, 32) }
    set({ route, routeOptions: small })
    await vi.waitFor(() => expect(get().region.m1_0).toBeDefined())
    stream.request([], new Set())
    expect(get().region.m1_0).toBeDefined()
    expect(get().undoStack).toEqual([])
    set({ selection: { ...start, level: 1 } })
    expect(get().route).toBeUndefined()
    stream.request([], new Set())
    expect(get().region.m1_0).toBeUndefined()
    set({ selection: start, route })
    toggle('Collision')
    expect(get().route).toBeUndefined()
  } finally {
    stream.stop()
  }
})
