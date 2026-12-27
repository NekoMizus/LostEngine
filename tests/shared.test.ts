import fs from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mergeInputs, watchProject } from '../packages/core/shared.ts'
import { mergeMap } from '../packages/core/merge.ts'
import { Workspace } from '../packages/core/project.ts'
import { readMap } from '../packages/formats/map.ts'
import { projectFixture, exampleMap, mapFile } from './team-fixture.ts'

let f: ReturnType<typeof projectFixture>
beforeEach(() => {
  f = projectFixture()
})
afterEach(() => f.close())
const local = { file: mapFile, before: exampleMap, after: exampleMap.replace('u1', 'u2') }
const remote = { file: mapFile, before: exampleMap, after: exampleMap.replace('u1', 'u1\r\n0 3 2: u1') }

it('merges independent tiles, leaves cancellation inert and rechecks a third concurrent write', () => {
  const other = new Workspace(f.root, 289, f.storage)
  try {
    other.save(remote)
    expect(() => f.ws.save(local)).toThrow(/changed outside/)
    const review = mergeInputs(f.ws, [local])
    expect(review.problems).toEqual([])
    const { conflicts, patch } = mergeMap(review.maps[0])
    expect(conflicts).toEqual([])
    expect(patch.after).toBe(remote.after.replace('u1', 'u2'))
    expect(local.before).toBe(exampleMap)
    expect(f.read(mapFile)).toBe(remote.after)
    const third = remote.after.replace('u1', 'f1 u1')
    other.save({ ...remote, before: remote.after, after: third })
    expect(() => f.ws.save(patch)).toThrow(/changed outside/)
    const again = mergeInputs(f.ws, [local])
    const merge = mergeMap(again.maps[0])
    expect(merge.conflicts).toHaveLength(1)
    f.ws.save(mergeMap(again.maps[0], { [merge.conflicts[0].id]: 'local' }).patch)
    expect(f.read(mapFile)).toBe(patch.after)
  } finally {
    other.index.close()
  }
})

it('compares ordered LOC, NPC and OBJ stacks independently and never guesses a duplicate', () => {
  const before =
    '==== MAP ====\n0 1 1: h1 u1\n==== LOC ====\n0 1 1: 7\n0 1 1: 7\n==== NPC ====\n0 1 1: 8\n0 1 1: 9\n==== OBJ ====\n0 1 1: 3 4'
  const input = {
    file: mapFile,
    before,
    after: before.replace('0 1 1: 7\n', '').replace('1: 9', '1: 10').replace('h1 u1', 'u1 f1 h1'),
    incoming: before.replace('h1 u1', 'u1 h1').replace('1: 8', '1: 11').replace('3 4', '3 5'),
  }
  const result = mergeMap(input)
  expect(result.conflicts.map((c) => c.tile)).toEqual(['LOC · 65, 65 · plane 0', 'NPC · 65, 65 · plane 0'])
  const [loc, npc] = result.conflicts
  expect(loc.ambiguous).toBe(true)
  expect(npc.base).toEqual(['0 1 1: 8', '0 1 1: 9'])
  expect(npc.local).toEqual(['0 1 1: 8', '0 1 1: 10'])
  expect(npc.incoming).toEqual(['0 1 1: 11', '0 1 1: 9'])
  const text = mergeMap(input, { [loc.id]: 'local', [npc.id]: 'incoming' }).patch.after
  expect(text).toBe(input.incoming.replace('0 1 1: 7\n', '').replace('u1 h1', 'u1 f1 h1'))
})

it('preserves incoming layout and handles deletions, additions, missing sections and matching concurrent edits', () => {
  const before = '==== MAP ====\r\n0 1 1: u1\r\n==== LOC ====\r\n0 1 1: 2'
  const after = '==== MAP ====\n==== LOC ====\n==== NPC ====\n0 1 1: 9\n0 1 1: 8'
  const incoming = before.replace('0 1 1: u1\r\n', '0 1 2: u1\r\n')
  const { conflicts, patch } = mergeMap({ file: mapFile, before, after, incoming })
  expect(conflicts).toEqual([])
  const map = readMap(patch.after)
  expect(map.locs).toEqual([])
  expect(map.npcs.get(65)).toEqual([9, 8])
  expect(map.land.has(66)).toBe(true)
  expect(patch.after).not.toMatch(/(?<!\r)\n/)
  expect(mergeMap({ file: mapFile, before, after, incoming: after }).patch.after).toBe(after)
})

it('blocks a changed linked script, repurposed ID or missing map', () => {
  const file = 'scripts/old.rs2'
  expect(mergeInputs(f.ws, [{ file, before: 'stale', after: '// edit' }, local]).problems[0]).toMatch(
    /old.rs2/,
  )
  f.write('pack/npc.pack', '0=other')
  expect(mergeInputs(f.ws, [local]).problems[0]).toMatch(/npc.pack/)
  fs.unlinkSync(f.full(mapFile))
  expect(mergeInputs(f.ws, [local]).problems[0]).toMatch(/removed/)
})
it.each(['\r\n', '\n'])(
  'keeps adjacent headers and line endings intact when adding several rows with %j',
  (nl) => {
    const before = ['==== MAP ====', '==== LOC ====', '==== NPC ====', '==== OBJ ===='].join(nl)
    const remote = before.replace('==== LOC ====', '==== LOC ====' + nl + '0 2 2: 1')
    const after = [
      '==== MAP ====',
      '0 1 1: u1',
      '0 1 2: u1',
      '==== LOC ====',
      '0 4 3: 2',
      '==== NPC ====',
      '0 3 4: 5',
      '==== OBJ ====',
      '0 6 5: 3 1',
    ].join(nl)
    for (const suffix of ['', nl]) {
      const { patch } = mergeMap({ file: mapFile, before, after, incoming: remote + suffix })
      expect(patch.after).toBe(after.replace('==== LOC ====', '==== LOC ====' + nl + '0 2 2: 1') + suffix)
    }
  },
)
it('coalesces external changes, filters own writes and disposes watchers', async () => {
  const notify = vi.fn()
  const watcher = watchProject(f.ws, notify)
  try {
    f.ws.save(local)
    watcher.saved([local])
    f.write('scripts/old.rs2', 'one')
    f.write('scripts/old.rs2', 'two')
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1))
    expect(notify.mock.calls[0][0].files).toEqual(['scripts/old.rs2'])
    fs.unlinkSync(f.full(mapFile))
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2))
    expect(notify.mock.calls[1][0].files).toEqual([mapFile])
  } finally {
    watcher.close()
  }
})
