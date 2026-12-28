import fs from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { projectFixture, mapFile, exampleMap } from './team-fixture.ts'
import { checkpoint, unpack } from '../packages/core/checkpoint.ts'
import { forgetDraft, recovery, recoveryFile, resume, writeCheckpoint } from '../packages/core/recovery.ts'
import {
  get,
  loadProject,
  set,
  useStudio,
  paintCollision,
  undo,
  dirty,
  review,
  discard,
  save,
} from '../packages/core/store.ts'
import { connectProjects, resumeDraft } from '../packages/core/team.ts'
import { Workspace } from '../packages/core/project.ts'

let f: ReturnType<typeof projectFixture>
let disconnect: (() => void) | undefined
const at = { level: 0, x: 65, z: 65 }
const next = { ...at, x: 66 }
beforeEach(() => {
  f = projectFixture()
  set(
    {
      ...useStudio.getInitialState(),
      project: f.ws.project(),
      region: f.ws.region('m1_1'),
      map: 'm1_1',
      selection: at,
    },
    true,
  )
})
afterEach(() => {
  disconnect?.()
  disconnect = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
  set(useStudio.getInitialState(), true)
  f.close()
})
function prepare() {
  paintCollision([at], true)
  paintCollision([next], true)
  undo()
  const packet = checkpoint(get())
  writeCheckpoint(f.tmp, f.ws, packet)
  return packet
}
it('resumes the cursor, selection and redo without writing Content and advances baselines after save', async () => {
  const packet = prepare()
  expect(packet.texts).toHaveLength(3)
  const restarted = new Workspace(f.root)
  try {
    const info = recovery(f.tmp, restarted)!
    expect(info).toMatchObject({ undo: 1, redo: 1, issues: [] })
    set(
      { ...useStudio.getInitialState(), project: restarted.project(), recovery: info, panel: 'recover' },
      true,
    )
    vi.stubGlobal('window', {
      studio: {
        resume: async (id: string) => resume(f.tmp, restarted, id),
        squares: async (names: string[]) => restarted.squares(names),
        save: async (patches: []) => restarted.save(patches),
      },
    })
    await resumeDraft()
    expect(get().selection).toEqual(at)
    expect(get().region.m1_1.land.get(65)?.flags).toBe(1)
    expect(get().region.m1_1.land.has(129)).toBe(false)
    expect(f.read(mapFile)).toBe(exampleMap)
    undo(true)
    expect(get().selection).toEqual(next)
    expect(get().region.m1_1.land.get(129)?.flags).toBe(1)
    review()
    await save()
    expect(dirty()).toBe(false)
    undo()
    expect(get().drafts.m1_1.before).toBe(f.read(mapFile))
    writeCheckpoint(f.tmp, restarted, checkpoint(get()))
    expect(recovery(f.tmp, restarted)?.issues).toEqual([])
  } finally {
    restarted.index.close()
  }
})
it('rejects changed, deleted or corrupt baselines while retaining the draft for inspection', () => {
  prepare()
  const info = recovery(f.tmp, f.ws)!
  f.write(mapFile, exampleMap + '\r\n')
  expect(() => resume(f.tmp, f.ws, info.id)).toThrow(/changed/)
  const stale = recovery(f.tmp, f.ws)!
  expect(stale.issues[0]).toContain(mapFile)
  expect(stale.patches[0].after).toContain('f1')
  expect(stale.incoming[0].after).toBe(f.read(mapFile))
  fs.unlinkSync(f.full(mapFile))
  expect(recovery(f.tmp, f.ws)?.issues[0]).toContain('missing')
  fs.writeFileSync(recoveryFile(f.tmp, f.ws), 'bad')
  const corrupt = recovery(f.tmp, f.ws)!
  expect(corrupt.issues[0]).toContain('damaged')
  expect(() => forgetDraft(f.tmp, f.ws, info.id)).toThrow(/changed/)
  forgetDraft(f.tmp, f.ws, corrupt.id)
  expect(recovery(f.tmp, f.ws)).toBeUndefined()
})

it('isolates checkpoints on folder switches and shows the recovered diff even if the initial map cannot load', async () => {
  prepare()
  const other = projectFixture()
  const project = get().project!
  const record = recovery(f.tmp, f.ws)!
  try {
    let active = other.ws
    vi.stubGlobal('window', {
      studio: {
        recovery: async () => recovery(f.tmp, active),
        region: async (map: string) => active.region(map),
      },
    })
    await loadProject('default', undefined, active.project())
    expect(get().recovery).toBeUndefined()
    expect(dirty()).toBe(false)
    active = f.ws
    f.write(mapFile, 'partial')
    await loadProject('default', undefined, project)
    expect(get().panel).toBe('recover')
    expect(get().recovery?.id).toBe(record.id)
    expect(get().recovery?.issues[0]).toContain(mapFile)
    expect(get().recovery?.patches).toEqual(record.patches)
    expect(f.read(mapFile)).toBe('partial')
  } finally {
    other.close()
  }
})
it('retains linked registrations, detects script conflicts and isolates scopes', () => {
  const file = 'scripts/old.npc'
  const before = f.read(file)
  paintCollision([at], true)
  const related = [{ file, before, after: before + '[ferry]', allocate: { id: 1, symbol: 'ferry' } }]
  set({ related })
  const packet = checkpoint(get())
  writeCheckpoint(f.tmp, f.ws, packet)
  const result = recovery(f.tmp, f.ws)!
  expect(result.issues).toEqual([])
  expect(result.patches[0]).toEqual(related[0])
  expect(recoveryFile(f.tmp, { root: f.root, revision: 245.2 })).not.toBe(recoveryFile(f.tmp, f.ws))
  expect(() => writeCheckpoint(f.tmp, f.ws, { ...packet, root: f.tmp })).toThrow(/project/)
  f.write(file, before + '[other]')
  f.write('pack/npc.pack', '0=renamed')
  expect(recovery(f.tmp, f.ws)?.issues.join(' ')).toMatch(/old.npc.*npc.pack/)
})
it('trims older history before the latest text and keeps the previous atomic checkpoint on failure', () => {
  const first = prepare()
  const trimmed = checkpoint(get(), 1)
  expect(unpack(trimmed).undoStack).toEqual([])
  expect(unpack(trimmed).drafts).toEqual(unpack(first).drafts)
  const previous = recovery(f.tmp, f.ws)
  vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
    throw Error('interrupted')
  })
  expect(() => writeCheckpoint(f.tmp, f.ws, trimmed)).toThrow(/interrupted/)
  expect(recovery(f.tmp, f.ws)).toEqual(previous)
})
it('keeps undo frames that fit when the next redo frame exceeds the checkpoint budget', () => {
  const full = unpack(prepare())
  const active = checkpoint({ ...get(), undoStack: [], redoStack: [] })
  const budget = active.texts.reduce((sum, text) => sum + text.length, 0)
  const packet = checkpoint(get(), budget)
  expect(packet.texts).toEqual(active.texts)
  expect(unpack(packet)).toEqual({ ...full, redoStack: [] })
  expect(full.undoStack).toHaveLength(1)
  expect(full.redoStack).toHaveLength(1)
})
it('persists only map data and rejects injected metadata and unused strings', () => {
  prepare()
  const s = { ...get(), selection: { ...at, custom: 'private' }, play: { password: 'private' } }
  const packet = checkpoint(s)
  expect(JSON.stringify(packet)).not.toContain('private')
  for (const invalid of [
    { ...packet, play: s.play },
    { ...packet, texts: [...packet.texts, 'private'] },
    { ...packet, data: JSON.stringify({ ...JSON.parse(packet.data), play: s.play }) },
  ])
    expect(() => writeCheckpoint(f.tmp, f.ws, invalid)).toThrow(/Unexpected/)
  expect(recovery(f.tmp, f.ws)?.issues).toEqual([])
})
it('debounces committed edits, flushes the last selection for shutdown and clears an explicit discard', async () => {
  vi.useFakeTimers()
  let keep!: () => void
  const write = vi.fn(async () => {})
  const remove = vi.fn(async () => {})
  vi.stubGlobal('window', {
    studio: {
      checkpoint: write,
      discardDraft: remove,
      onChanges: () => () => {},
      onKeepDraft: (fn: () => void) => {
        keep = fn
        return () => {}
      },
    },
  })
  disconnect = connectProjects()
  paintCollision([at], true)
  paintCollision([next], true)
  await vi.advanceTimersByTimeAsync(350)
  expect(write).toHaveBeenCalledTimes(1)
  undo()
  keep()
  expect(write).toHaveBeenLastCalledWith(checkpoint(get()), true)
  review()
  discard()
  await vi.advanceTimersByTimeAsync(500)
  expect(write).toHaveBeenCalledTimes(2)
  expect(remove).toHaveBeenCalledOnce()
})

it('tracks a clean undo cursor, cancels stale writes on save and re-arms after a rejected save', async () => {
  vi.useFakeTimers()
  const write = vi.fn(async () => {})
  const remove = vi.fn(async () => {})
  const publish = vi.fn().mockRejectedValueOnce(Error('conflict')).mockResolvedValue(undefined)
  vi.stubGlobal('window', {
    studio: {
      checkpoint: write,
      save: publish,
      discardDraft: remove,
      onChanges: () => () => {},
      onKeepDraft: () => () => {},
    },
  })
  disconnect = connectProjects()
  paintCollision([at], true)
  undo()
  expect(write).toHaveBeenCalledWith(checkpoint(get()), false)
  await vi.advanceTimersByTimeAsync(350)
  expect(write).toHaveBeenCalledOnce()
  undo(true)
  paintCollision([next], true)
  undo()
  review()
  await save()
  await vi.advanceTimersByTimeAsync(350)
  expect(write).toHaveBeenCalledTimes(2)
  expect(dirty()).toBe(true)
  await save()
  set({ selection: next })
  await vi.advanceTimersByTimeAsync(350)
  expect(dirty()).toBe(false)
  expect(write).toHaveBeenCalledTimes(2)
  undo(true)
  review()
  await save()
  await vi.advanceTimersByTimeAsync(350)
  expect(write).toHaveBeenCalledTimes(2)
  undo()
  await vi.advanceTimersByTimeAsync(350)
  undo(true)
  expect(dirty()).toBe(false)
  expect(remove).toHaveBeenCalledOnce()
})
