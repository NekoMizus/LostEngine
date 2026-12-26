import { expect, it } from 'vitest'
import { arrange, stroke } from '../packages/core/tools.ts'
import {
  get,
  set,
  group,
  transform,
  rotate,
  togglePlacement,
  remove,
  undo,
  edit,
  copyGroup,
  pasteTool,
  world,
  useStudio,
} from '../packages/core/store.ts'
import { modify, readMap, type Point } from '../packages/formats/map.ts'

const source = '==== MAP ====\r\n0 0 0: u2\r\n==== LOC ====\r\n0 10 10: 2\r\n0 10 10: 3\r\n0 12 11: 4 10 3'
const map = 'm0_0'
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
it('rotates around the last selected anchor, moves and removes as a single undoable group', () => {
  const locs = start()
  togglePlacement(locs[2])
  rotate()
  expect(group()).toMatchObject([
    { id: 4, x: 12, z: 11, angle: 0 },
    { id: 2, x: 11, z: 13, angle: 1 },
  ])
  transform({ x: 6, z: 6 })
  expect(group()).toMatchObject([
    { x: 6, z: 6 },
    { x: 5, z: 8 },
  ])
  remove()
  expect(get().region[map].locs.map((l) => l.id)).toEqual([3])
  undo()
  expect(group()).toHaveLength(2)
  undo()
  undo()
  expect(get().region[map].source).toBe(source)
  undo(true)
  expect(group()[1].angle).toBe(1)
})
it('rejects partial moves and pastes, and keeps stacked copies distinct', () => {
  const locs = start()
  togglePlacement(locs[2])
  transform({ x: 1 })
  expect(get().error).toContain('outside')
  expect(get().undoStack).toHaveLength(0)
  togglePlacement(locs[2])
  togglePlacement(locs[1])
  copyGroup()
  pasteTool()
  const paste = (x: number) =>
    edit(arrange(get().clipboard, { x, z: 3, level: 1 }, 1).map((after) => ({ kind: 'loc', after })))
  paste(64)
  expect(get().region[map].source).toBe(source)
  paste(3)
  expect(group().map((l) => l.id)).toEqual([3, 2])
  expect(get().region[map].source).toBe(source + '\r\n1 3 3: 3 10 1\r\n1 3 3: 2 10 1')
  undo()
  expect(get().region[map].source).toBe(source)
})
it('fills skipped tiles, clips edges, and deduplicates a backtracking stroke', () => {
  const cells = new Map<number, Point>()
  const start = { x: 0, z: 0, level: 0 },
    end = { ...start, x: 5 }
  stroke(cells, start, end, 3)
  stroke(cells, end, start, 3)
  expect(cells.size).toBe(14)
  const tile = { ...readMap(source).land.get(0)!, u: 3 }
  const after = modify(
    source,
    Array.from(cells.values(), (at) => ({ kind: 'tile', at, tile })),
  )
  expect(readMap(after).land.size).toBe(14)
  expect(after.endsWith(source.slice(source.indexOf('==== LOC')))).toBe(true)
})
