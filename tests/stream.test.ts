import { it, expect, vi } from 'vitest'
import { OrthographicCamera, Vector3 } from 'three'
import { coverage, mapOrigins, changedChunks } from '../packages/renderer/coverage.ts'
import type { Project } from '../packages/core/api.ts'
import { readMap } from '../packages/formats/map.ts'
import {
  mapStream,
  set,
  get,
  useStudio,
  go,
  paintCollision,
  dirty,
  undo,
  review,
  save,
  discard,
  source,
  build,
  open,
  play,
} from '../packages/core/store.ts'

it('reuses buffered chunks, covers distant corners at minimum zoom and retires old chunks', () => {
  const maps = mapOrigins(Array.from({ length: 400 }, (_, i) => 'm' + (i % 20) + '_' + Math.floor(i / 20)))
  const camera = new OrthographicCamera(-24, 24, 12, -12, 0.1, 1200)
  function at(x: number, zoom = 1) {
    const target = new Vector3(x, 0, -320)
    camera.position.set(x, 600, -319.99)
    camera.lookAt(target)
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    return coverage(camera, target, maps, 0)
  }
  const start = at(320)
  const moved = at(332)
  expect(moved.chunks.every((c) => start.chunks.some((cached) => cached.id === c.id))).toBe(true)
  const far = at(320, 0.3)
  expect(far.chunks.map((c) => c.id)).toEqual(expect.arrayContaining(['224,256', '384,352']))
  expect(far.names).toContain('m7_5')
  expect(at(900, 0.3).keep.has('m5_5')).toBe(false)
  expect(at(900, 0.3).retain.has('320,320')).toBe(false)
  camera.position.set(320, 76, 275)
  camera.lookAt(320, 0, -320)
  expect(coverage(camera, new Vector3(320, 0, -320), maps, 0).names).toContain('m5_9')
})
it('invalidates only the edited chunk and its sampled borders', () => {
  const region = (x: number, z: number, u: number) => ({
    m1_1: readMap('==== MAP ====\n0 ' + x + ' ' + z + ': u' + u + '\n==== LOC ===='),
  })
  expect(changedChunks(region(5, 5, 1), region(5, 5, 2))).toEqual(new Set(['64,64']))
  expect(changedChunks(region(0, 31, 1), region(0, 31, 2))).toEqual(
    new Set(['32,64', '32,96', '64,64', '64,96']),
  )
})
it('coalesces reads, pins drafts and ignores responses after disposal', async () => {
  const square = readMap('==== MAP ====\n0 1 1: u1\n==== LOC ====')
  const squares = vi.fn(async () => ({ m1_1: square, m2_2: square }))
  vi.stubGlobal('window', { studio: { squares } })
  set({ ...useStudio.getInitialState(), map: 'm0_0', region: { m0_0: square } })
  const stream = mapStream()
  try {
    const request = (name: string) => stream.request([name], new Set([name]))
    request('m1_1')
    request('m1_1')
    await Promise.resolve()
    request('m1_1')
    expect(squares).toHaveBeenCalledTimes(1)
    expect(get().region.m1_1).toBe(square)
    request('m2_2')
    stream.stop()
    await Promise.resolve()
    expect(Object.keys(get().region)).toEqual(['m0_0'])
  } finally {
    vi.unstubAllGlobals()
    set(useStudio.getInitialState())
  }
})

it('pins edits across navigation, ignores a late read and restores evicted history after saving', async () => {
  const square = readMap('==== MAP ====\n0 1 1: u1\n==== LOC ====')
  const a = { x: 1, z: 1, level: 0 },
    b = { x: 65, z: 1, level: 0 },
    c = { x: 641, z: 1, level: 0 }
  const disk = { m0_0: square, m1_0: square, m10_0: square }
  let resolve!: (value: typeof disk) => void
  const late = new Promise<typeof disk>((done) => {
    resolve = done
  })
  const write = vi
    .fn()
    .mockRejectedValueOnce(Error('m1_0 changed outside LostEngine'))
    .mockResolvedValue(undefined)
  vi.stubGlobal('window', { studio: { squares: () => late, region: async () => disk, save: write } })
  set({
    ...useStudio.getInitialState(),
    project: { maps: Object.keys(disk) } as Project,
    map: 'm0_0',
    region: { m0_0: square },
    selection: a,
  })
  const stream = mapStream()
  try {
    stream.request(['m1_0'], new Set(['m1_0']))
    paintCollision([a], true)
    await go(b)
    const end = { ...b, z: 2 }
    paintCollision([end], true)
    resolve(disk)
    await late
    expect(get().region.m1_0.land.get(66)?.flags).toBe(1)
    await go(c)
    stream.request([], new Set())
    expect(Object.keys(get().region).sort()).toEqual(Object.keys(disk).sort())
    expect(get().panel).toBeNull()
    expect(dirty()).toBe(true)
    for (const action of [() => source('scripts/test.npc'), () => build(), () => open('choose'), play]) {
      await action()
      expect(get().panel).toBe('review')
      expect(get().review?.patches.map((p) => p.file)).toEqual(['maps/m0_0.jm2', 'maps/m1_0.jm2'])
      set({ panel: null, review: undefined })
    }
    await go(a)
    undo()
    expect(get()).toMatchObject({ map: 'm1_0', selection: b, focus: b })
    expect(Object.keys(get().drafts)).toEqual(['m0_0'])
    await go(a)
    undo(true)
    expect(get()).toMatchObject({ map: 'm1_0', selection: end, focus: end })
    const saved = get().region
    review()
    const pending = get().review
    await save()
    expect(write).toHaveBeenCalledWith(pending?.patches)
    expect(get().review).toBe(pending)
    expect(get().error).toContain('changed outside')
    expect(get().undoStack).toHaveLength(2)
    await save()
    expect(dirty()).toBe(false)
    await go(c)
    stream.request([], new Set())
    expect(Object.keys(get().region)).toEqual(['m10_0'])
    undo()
    undo()
    expect(get().map).toBe('m0_0')
    expect(Object.keys(get().drafts).sort()).toEqual(['m0_0', 'm1_0'])
    undo(true)
    expect(Object.keys(get().drafts)).toEqual(['m1_0'])
    undo()
    review()
    discard()
    expect(get().region).toEqual(saved)
    expect(dirty()).toBe(false)
    expect(get().undoStack).toHaveLength(0)
    expect(get().redoStack).toHaveLength(0)
  } finally {
    stream.stop()
    vi.unstubAllGlobals()
    set(useStudio.getInitialState(), true)
  }
})
