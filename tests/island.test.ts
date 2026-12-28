import type { Project } from '../packages/core/api.ts'
import { applyDraft } from '../apps/desktop/play-build.ts'
import {
  get,
  set,
  sculptStroke,
  useStudio,
  applyIsland,
  go,
  paintCollision,
  undo,
  review,
  discard,
} from '../packages/core/store.ts'
import { expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  checkOcean,
  defaults,
  generateIsland,
  islandTerrain,
  point,
  type Island,
} from '../packages/core/island.ts'
import { prepareIsland, stationary } from '../packages/core/island-content.ts'
import { projectFixture } from './team-fixture.ts'
import { sculpt, sculptFootprint, type SculptMode } from '../packages/core/sculpt.ts'
import { Workspace } from '../packages/core/project.ts'
import { readMap, modify, key, emptyTile } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'

const catalog = {
  flo: ['water', 'grassland', 'sand', 'woodenfloor'].map((symbol, id) => ({
    symbol,
    id,
    name: '',
    file: '',
    kind: 'flo',
    line: 0,
    fields: {},
  })),
}
const ocean = readMap(
  '==== MAP ====\n' +
    Array.from({ length: 4096 }, (_, k) => '0 ' + (k >> 6) + ' ' + (k & 63) + ': h1 o1 f1 u2\n').join('') +
    '==== LOC ====\n',
)

function components({ cells }: Island, water: boolean) {
  const left = new Set(cells.filter((t) => (t.surface === 'water') === water).map(key))
  const sizes: number[] = []
  for (const root of left) {
    const queue = [root]
    left.delete(root)
    for (const k of queue) {
      for (const step of [-64, 64, -1, 1]) {
        const next = k + step
        if (Math.abs((next & 63) - (k & 63)) <= 1 && left.delete(next)) queue.push(next)
      }
    }
    sizes.push(queue.length)
  }
  return sizes.sort((a, b) => b - a)
}

it('keeps the robot face, inner banks, dock and building pad connected across presets', () => {
  const initial = generateIsland(defaults)
  expect(generateIsland(defaults)).toEqual(initial)
  expect(generateIsland({ ...defaults, seed: 4 })).not.toEqual(initial)
  for (const width of [42, 44, 48])
    for (const beach of [1, 3, 4]) {
      const island = generateIsland({ ...defaults, width, beach, hills: 48, seed: width * beach })
      const { cells, spots } = island
      const at = (x: number, z: number) => cells[key(point(x, z))]
      expect(components(island, false)).toHaveLength(1)
      expect(components(island, true).slice(1)).toEqual([120, 64, 64])
      expect(cells.every((t) => t.surface === at(63 - t.x, t.z).surface)).toBe(true)
      expect(cells.every((t) => t.surface === 'water' || Math.min(t.x, t.z, 63 - t.x, 63 - t.z) >= 4)).toBe(
        true,
      )
      expect(
        cells
          .filter((t) => Math.abs(t.x - 32) <= 6 && Math.abs(t.z - 32) <= 6)
          .every((t) => t.h === 6 && t.surface === 'grass'),
      ).toBe(true)
      expect(
        cells
          .filter((t) => t.surface === 'water' && t.x < 63 && t.z < 63)
          .every(({ x, z }) =>
            [at(x, z), at(x + 1, z), at(x, z + 1), at(x + 1, z + 1)].every((t) => t.h === 1),
          ),
      ).toBe(true)
      expect(at(31, 7).surface).toBe('dock')
      expect(at(32, 6).surface).toBe('dock')
      expect(at(34, 5).surface).toBe('water')
      expect(new Set(spots.map(key)).size).toBe(6)
      for (const { x, z } of spots) {
        expect(at(x, z).surface).toBe('water')
        expect(at(x, z + (z === 20 ? 1 : -1)).surface).toBe('grass')
      }
      for (const pair of [spots.slice(0, 2), spots.slice(2, 4), spots.slice(4)])
        expect(pair.map((p) => p.fish).sort()).toEqual(['freshfish', 'saltfish'])
    }
})

it('keeps organic land connected and leaves the boat in water', () => {
  for (const seed of [0, 8, 289, 55341, 999999]) {
    const island = generateIsland({ ...defaults, shape: 'Organic', seed })
    expect(components(island, false)).toHaveLength(1)
    expect(components(island, true)).toHaveLength(1)
    expect(island.spots).toEqual([])
    expect(
      island.cells
        .filter((t) => t.x >= 34 && t.x <= 36 && t.z >= 5 && t.z <= 7)
        .every((t) => t.surface === 'water'),
    ).toBe(true)
  }
})

it('uses catalog floor IDs and encodes the water, shore and clear movement flags', () => {
  const island = generateIsland(defaults)
  const result = readMap(modify(ocean.source, islandTerrain(ocean, catalog, island)))
  expect(result.land.get(key(point(32, 32)))).toEqual({ ...emptyTile, u: 2, h: 6 })
  expect(result.land.get(key(point(31, 7)))).toEqual({ ...emptyTile, u: 2, h: 1, o: 4 })
  expect(result.land.get(key(point(28, 10)))).toMatchObject({ u: 3, flags: 0 })
  for (const spot of island.spots)
    expect(result.land.get(key(spot))).toEqual({ ...emptyTile, u: 2, o: 1, h: 1, flags: 1 })
  expect([...packMap(result).m.slice(0, 6)]).toEqual([2, 1, 50, 83, 1, 1])
  for (const bad of [
    result,
    { ...ocean, npcs: new Map([[4, [3]]]) },
    { ...ocean, objects: new Map([[4, []]]) },
  ])
    expect(() => checkOcean(bad, 1)).toThrow(/empty/)
})

it('sculpts shared corners once and preserves unrelated flags, water and other planes', () => {
  const p = point(32, 32),
    next = point(32, 33)
  let square = readMap(modify(ocean.source, islandTerrain(ocean, catalog, generateIsland(defaults))))
  const brush = (cells: (typeof p)[], start: typeof p, mode: SculptMode) => {
    const footprint = sculptFootprint(cells, start, mode, 4, new Set(['m0_0']))
    const { changes } = sculpt({ m0_0: square }, catalog, footprint, () => false)
    return Array.from(changes.values(), (change) => ({ kind: 'tile' as const, ...change }))
  }
  const changes = brush([p, next], p, 'Raise')
  expect(changes).toHaveLength(6)
  square = readMap(modify(square.source, changes))
  expect(square.land.get(key(next))?.h).toBe(10)
  const apply = (mode: SculptMode, at = p, start = at) => {
    square = readMap(modify(square.source, brush([at], start, mode)))
    return square.land.get(key(at))!
  }
  expect(apply('Smooth').h).toBeLessThan(10)
  expect(apply('Flatten', p, point(30, 30)).h).toBe(6)
  expect(apply('Lower').h).toBe(2)
  expect(apply('Lower').h).toBe(1)
  square.land.get(key(p))!.flags = 6
  expect(apply('Water')).toMatchObject({ h: 1, o: 1, flags: 7 })
  expect(apply('Raise').h).toBe(1)
  expect(apply('Land')).toMatchObject({ u: 2, o: 0, flags: 6 })
  expect(apply('Sand')).toMatchObject({ u: 3, o: 0, flags: 6 })
  expect(() => apply('Raise', { ...p, level: 1 })).toThrow(/plane 0/)
  expect(() => apply('Water', point(63, 30))).toThrow(/Missing square/)
  square.land.get(key(p))!.flags = 32
  expect(() => apply('Water')).toThrow(/32/)
})

it('copies only stationary fishing behaviour and keeps the whirlpool parameter', () => {
  const npc = stationary(
    '[0_50_50_freshfish]\ncategory=freshfish\ntimer=1\nparam=whirlpool,macro\nparam=fishing_movement_enum,river\nop1=Lure\nop3=Bait',
    1,
    'freshfish',
  )
  expect(npc).toContain('param=whirlpool,macro')
  expect(npc).toContain('category=freshfish')
  expect(npc).toContain('moverestrict=nomove')
  expect(npc).not.toMatch(/timer=|fishing_movement_enum/)
})

it('preflights linked saves, including stale files, chained ID allocations and both maps', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'island-save-'))
  try {
    for (const dir of ['scripts', 'maps', 'pack']) fs.mkdirSync(path.join(root, dir))
    const map = '==== MAP ====\n==== LOC ====\n'
    const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
    for (const kind of ['npc', 'loc', 'obj'])
      fs.writeFileSync(path.join(root, 'pack/' + kind + '.pack'), '0=old\r\n')
    for (const name of ['m1_1', 'm2_2']) fs.writeFileSync(path.join(root, 'maps/' + name + '.jm2'), map)
    const file = 'scripts/test.npc'
    fs.writeFileSync(path.join(root, file), '[old]')
    fs.writeFileSync(path.join(root, 'maps/labels.txt'), '')
    const ws = new Workspace(root, 289)
    try {
      const patches = [
        { file: 'maps/labels.txt', before: '', after: '=Codexia,96,96,1\n' },
        { file, before: '[old]', after: '[old]\n[a]', allocate: { id: 1, symbol: 'a' } },
        { file, before: '[old]\n[a]', after: '[old]\n[a]\n[b]', allocate: { id: 2, symbol: 'b' } },
        { file: 'maps/m1_1.jm2', before: map, after: map + '==== NPC ====\n0 1 1: 1' },
      ]
      const second = { file: 'maps/m2_2.jm2', before: map, after: map + '==== NPC ====\n0 1 1: 2' }
      const complete = [...patches, second]
      const files = complete.map((p) => p.file)
      const copy = path.join(root, 'stage')
      for (const name of ['pack', 'maps', 'scripts'])
        fs.cpSync(path.join(root, name), path.join(copy, name), { recursive: true })
      expect(() => applyDraft(ws, copy, { patches, files })).toThrow(/Incomplete/)
      expect(() => applyDraft(ws, copy, { patches: complete, files: files.toReversed() })).toThrow(
        /Incomplete/,
      )
      expect(() =>
        applyDraft(ws, copy, { patches: [...patches, { ...second, before: 'stale' }], files }),
      ).toThrow(/changed outside/)
      expect(read('stage/pack/npc.pack')).toBe('0=old\r\n')
      applyDraft(ws, copy, { patches: complete, files })
      expect(read('stage/pack/npc.pack')).toBe('0=old\r\n1=a\r\n2=b\r\n')
      expect(read('stage/' + second.file)).toBe(second.after)
      expect(() => ws.save([...patches, { ...second, before: 'stale' }])).toThrow(/changed outside/)
      expect(() => ws.save([...patches, { ...second, after: second.after + '9' }])).toThrow(/Unknown NPC/)
      expect(read(file)).toEqual('[old]')
      expect(read('pack/npc.pack')).toEqual('0=old\r\n')
      expect(read('maps/labels.txt')).toEqual('')
      expect(read('maps/m1_1.jm2')).toEqual(map)
      ws.save([...patches, second])
      expect(read('pack/npc.pack')).toBe('0=old\r\n1=a\r\n2=b\r\n')
      expect(ws.region('m2_2').m2_2.npcs.get(65)).toEqual([2])
    } finally {
      ws.index.close()
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('starts empty definition packs at ID zero without inserting an empty row', () => {
  const f = projectFixture()
  const file = 'scripts/old.npc'
  const before = f.read(file)
  f.write('pack/npc.pack', '')
  f.write('pack/flo.pack', '')
  const ws = new Workspace(f.root, 289)
  try {
    const { nextIds } = ws.project()
    const id = nextIds.npc
    expect(id).toBe(0)
    expect(nextIds.flo).toBe(0)
    ws.save({ file, before, after: before + '[first]\n', allocate: { id, symbol: 'first' } })
    expect(f.read('pack/npc.pack')).toBe('0=first\n')
  } finally {
    ws.index.close()
    f.close()
  }
})

it('allows the last 11-bit NPC type and refuses a linked allocation past it without writing', () => {
  const f = projectFixture()
  const file = 'scripts/old.npc'
  const before = f.read(file)
  const pack = 'pack/npc.pack'
  const registrations = '0=old\n2046=previous\n'
  f.write(pack, registrations)
  const last = { file, before, after: before + '[last]\n', allocate: { id: 2047, symbol: 'last' } }
  const extra = {
    file,
    before: last.after,
    after: last.after + '[extra]\n',
    allocate: { id: 2048, symbol: 'extra' },
  }
  const ws = new Workspace(f.root, 289)
  try {
    expect(ws.project().nextIds.npc).toBe(2047)
    expect(() => ws.save([last, extra])).toThrow(/NPC.*2047/)
    expect(f.read(pack)).toBe(registrations)
    expect(f.read(file)).toBe(before)
    ws.save(last)
    expect(f.read(pack)).toBe(registrations + '2047=last\n')
    expect(() => ws.save(extra)).toThrow(/NPC.*2047/)
    const other = new Workspace(f.root, 291)
    try {
      expect(() => other.checkPatches(extra)).toThrow(/NPC.*2047.*291/)
    } finally {
      other.index.close()
    }
  } finally {
    ws.index.close()
    f.close()
  }
})

function islandProject(maps: string[]): Project {
  return {
    root: '',
    revision: 289,
    catalog,
    maps,
    labels: [],
    files: [],
    models: {},
    textures: {},
    animations: {},
    animationIds: new Map(),
    diagnostics: [],
    nextIds: { npc: 1 },
  }
}

it('checks the whole island fishing allocation before staging a map draft', async () => {
  const map = 'm48_46'
  const project = islandProject([map])
  const island = generateIsland({ ...defaults, ferry: false })
  project.catalog = {
    ...catalog,
    npc: ['0_48_50_saltfish', '0_50_50_freshfish'].map((symbol, id) => ({
      symbol,
      id,
      kind: 'npc',
      file: symbol + '.npc',
      name: 'Fishing spot',
      line: 1,
      fields: {},
    })),
  }
  const api = {
    source: async (file: string) =>
      file === 'maps/labels.txt'
        ? ''
        : '[' + file.split('.')[0] + ']\ncategory=' + (file.includes('saltfish') ? 'saltfish' : 'freshfish'),
    region: async () => ({}),
  }
  project.nextIds.npc = 2047
  await expect(prepareIsland(api, project, map, ocean, island)).rejects.toThrow(/NPC.*2047/)
  project.nextIds.npc = 2046
  const result = await prepareIsland(api, project, map, ocean, island)
  expect(new Set(readMap(result.text).spawns.map((p) => p.id))).toEqual(new Set([2046, 2047]))
})

it('rejects a whole stroke if it fills a pool spawn or takes the last dry bank', () => {
  const map = 'm48_46'
  const at = point(18, 38)
  const source = modify(ocean.source, islandTerrain(ocean, catalog, generateIsland(defaults)))
  const square = readMap(modify(source, { kind: 'spawn', type: 'NPC', at, id: 19, count: 1 }))
  set({
    ...useStudio.getInitialState(),
    map,
    project: islandProject([map]),
    region: { [map]: square },
    related: [{ file: 'spots.npc', before: '', after: '', allocate: { symbol: 'island_saltfish', id: 19 } }],
  })
  const spot = point(48 * 64 + 18, 46 * 64 + 38)
  sculptStroke([point(spot.x - 6, spot.z), spot], spot)
  expect(get().error).toContain('strand')
  const bank = point(spot.x, spot.z - 1)
  set({ sculptMode: 'Water' })
  sculptStroke([bank], bank)
  expect(get().error).toContain('walkable bank')
  expect(get().undoStack).toHaveLength(0)
  expect(get().region[map]).toBe(square)
})

it('blocks a ferry on a dirty port but retains unrelated edits across island undo and discard', async () => {
  const port = 'm47_50',
    map = 'm48_46'
  const square = readMap('==== MAP ====\n==== LOC ====\n')
  const region = { [map]: ocean, [port]: square }
  const project = islandProject(Object.keys(region))
  const dock = point(3027, 3210)
  const source = vi.fn(async () => '')
  vi.stubGlobal('window', { studio: { source } })
  set({ ...useStudio.getInitialState(), project, map: port, region, selection: dock })
  try {
    paintCollision([dock], true)
    const edited = get().region[port]
    await go(point(3104, 2976))
    await applyIsland(generateIsland(defaults), 'Codexia')
    expect(get().error).toContain('Port Sarim')
    expect(source).not.toHaveBeenCalled()
    expect(get().undoStack).toHaveLength(1)
    await applyIsland(generateIsland({ ...defaults, ferry: false, fishing: false }), 'Codexia')
    expect(get().related[0].file).toBe('maps/labels.txt')
    expect(get().region[port]).toBe(edited)
    await go(dock)
    undo()
    expect(get().map).toBe(map)
    expect(get().related).toEqual([])
    expect(Object.keys(get().drafts)).toEqual([port])
    undo(true)
    review()
    expect(get().review?.patches.map((p) => p.file)).toEqual([
      'maps/labels.txt',
      'maps/m47_50.jm2',
      'maps/m48_46.jm2',
    ])
    discard()
    expect(get().region).toEqual(region)
    expect(get().related).toEqual([])
  } finally {
    vi.unstubAllGlobals()
    set(useStudio.getInitialState(), true)
  }
})
