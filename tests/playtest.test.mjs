import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { cookQuest, observer } from '../apps/desktop/controls.mjs'
import { checkCommand } from '../packages/core/playtest.ts'
import { PlayInputs, scriptChanges } from '../apps/desktop/play-build.ts'
import { replaceScripts } from '../apps/desktop/reload.mjs'

function files(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'play-inputs-'))
  const write = (name, text) => {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  try {
    fn(root, write)
  } finally {
    fs.rmSync(root, { force: true, recursive: true })
  }
}

it('gates all test mutations, limits command arguments and keeps reload paths private', () => {
  const player = 'p1-23'
  const tile = { x: 0, z: 16383, level: 3 }
  const give = { kind: 'give', player, item: 'bronze_sword', count: 1 }
  for (const command of [
    give,
    { kind: 'teleport', player, tile },
    { kind: 'heal', player },
    { kind: 'quest', player },
    { kind: 'stage', player, expected: 1, value: 2 },
  ]) {
    expect(() => checkCommand(command, true, false)).not.toThrow()
    expect(() => checkCommand(command, false, true)).toThrow(/disabled/)
  }
  for (const command of [
    undefined,
    null,
    {},
    { kind: 'reload', stage: 'other' },
    { kind: 'exec' },
    ...[-1, 0, 0.5, 1000001, Infinity, NaN, '3'].map((count) => ({ ...give, count })),
    { ...give, item: '../money' },
    { ...give, player: 'n0-1' },
    { ...give, player: 'p1' },
    { kind: 'teleport', player, tile: { ...tile, level: 4 } },
    { kind: 'sample', center: { ...tile, x: 16384 } },
    { kind: 'sample', center: tile, track: 'p2-1a' },
    { kind: 'stage', player, expected: 1, value: 3 },
    { kind: 'stage', player, expected: -1, value: 'restore' },
    { kind: 'step', token: -1 },
    { kind: 'break', point: { file: 'scripts/../code.rs2', line: 1 }, source: '' },
  ])
    expect(() => checkCommand(command, true, true)).toThrow()
  expect(() => checkCommand({ kind: 'continue', token: 1 }, true, false)).toThrow()
  expect(() => checkCommand({ kind: 'players' }, false, false)).not.toThrow()
})

it('bounds the live view and retires handles on NPC despawn, reuse and reconnect', () => {
  const center = { x: 3200, z: 3200, level: 0 }
  const base = {
    ...center,
    isActive: true,
    hasWaypoints: () => false,
    levels: [1, 2, 3, 4],
    baseLevels: [5, 6, 7, 8],
  }
  const player = {
    ...base,
    displayName: 'Tester',
    slot: 1,
    client: { state: 1 },
    username: 'private',
    password: 'private',
  }
  const npcs = Array.from({ length: 110 }, (_, nid) => ({
    ...base,
    nid,
    type: 7,
    startX: center.x,
    startZ: center.z,
    startLevel: 0,
  }))
  const zone = { getAllNpcsUnsafe: () => npcs }
  const world = {
    players: [null, player],
    gameMap: { zonemap: { zones: new Map([[1, zone]]) } },
    getNpc: (i) => npcs[i],
    removeNpc: (e) => {
      e.isActive = false
    },
  }
  const live = observer(
    world,
    { get: () => ({ name: 'Cook' }) },
    { zoneIndex: (x, z) => (x === 3200 && z === 3200 ? 1 : 0) },
  )
  const first = live.sample({ center })
  expect(first.entities).toHaveLength(96)
  const [p, n] = first.entities
  expect(p).toEqual({
    ...center,
    index: 1,
    handle: expect.any(String),
    name: 'Tester',
    kind: 'player',
    moving: false,
    health: 4,
    maxHealth: 8,
  })
  expect(live.player(p.handle)).toBe(player)
  npcs[0].x += 40
  expect(live.sample({ center, track: n.handle }).entities[0]).toMatchObject({
    x: 3240,
    spawn: center,
    moving: true,
    handle: n.handle,
  })
  world.removeNpc(npcs[0])
  expect(live.sample({ center, track: n.handle }).lost).toBe('despawned')
  npcs[0].isActive = true
  expect(live.sample({ center, track: n.handle }).lost).toBe('reused')
  npcs[1] = { ...npcs[1] }
  expect(live.sample({ center, track: first.entities[2].handle }).lost).toBe('reused')
  player.client = { state: 1 }
  expect(() => live.player(p.handle)).toThrow(/disconnected/)
  const replacement = live.players()[0]
  player.level = 1
  expect(live.sample({ center }).entities).not.toContainEqual(expect.objectContaining({ kind: 'player' }))
  expect(live.sample({ center, track: replacement.handle }).entities).toHaveLength(1)
  player.loggingOut = true
  expect(live.players()).toEqual([])
})

it('requires the Cook declaration and constant and restores a snapshot only on the same connection', () =>
  files((root, write) => {
    const vars = { SCOPE_PERM: 2, getByName: () => undefined }
    const p = {
      client: {},
      value: 0,
      getVar() {
        return this.value
      },
      setVar(id, n) {
        expect(id).toBe(8)
        this.value = n
      },
    }
    const run = cookQuest(vars, { INT: 1 }, root)
    const read = { kind: 'quest' }
    expect(() => run(p, read)).toThrow(/cookquest/)
    vars.getByName = () => ({ id: 8, type: 1, scope: 1 })
    expect(() => run(p, read)).toThrow(/persistent/)
    vars.getByName = () => ({ id: 8, type: 1, scope: 2 })
    const constant = 'scripts/general/configs/quest.constant'
    write(constant, '^cook_complete = 4')
    expect(() => run(p, read)).toThrow(/cook_complete/)
    write(constant, '^cook_complete = 2\n')
    expect(run(p, read).quest.current).toBe(0)
    expect(run(p, { kind: 'stage', expected: 0, value: 1 }).quest).toEqual({ original: 0, current: 1 })
    p.value = 2
    expect(() => run(p, { kind: 'stage', expected: 1, value: 0 })).toThrow(/stage changed/)
    const undo = { kind: 'stage', expected: 2, value: 'restore' }
    expect(() => run({ ...p, client: {} }, undo)).toThrow(/No stage/)
    expect(run(p, undo).quest.current).toBe(0)
  }))

it('reload only promotes verified existing scripts and refuses stale or incompatible inputs', () =>
  files((root, write) => {
    const src = 'scripts/talk.rs2'
    const a = '[proc,answer](int $v)(int)\nreturn($v);'
    const b = a.replace('return($v)', 'return(2)')
    for (const name of ['scripts/a.npc', 'maps/m1_1.jm2', 'pack/npc.pack', 'sprites/example.png', src]) {
      expect(() => scriptChanges(new Map(), new Map([[name, '1']]))).toThrow(name)
      expect(() => scriptChanges(new Map([[name, '1']]), new Map())).toThrow(name)
    }
    for (const dir of ['base', 'candidate', 'live']) write(dir + '/' + src, a)
    const build = new PlayInputs(1, path.join(root, 'base'))
    const copy = path.join(root, 'candidate')
    const live = path.join(root, 'live')
    expect(() => build.prepare(copy)).toThrow(/No saved/)
    write('candidate/' + src, a.replace('(int)', '(string)'))
    expect(() => build.prepare(copy)).toThrow(/declarations/)
    write('candidate/' + src, a + '\n/* unterminated')
    expect(() => build.prepare(copy)).toThrow(/strings and comments/)
    write('candidate/' + src, b)
    build.prepare(copy)
    expect(() => build.verify(live, copy)).toThrow(/changed during/)
    expect(build.matches(src, a)).toBe(true)
    write('live/' + src, b)
    write('candidate/pack/script.pack', '0=other')
    expect(() => build.verify(live, copy)).toThrow(/script.pack/)
    write('base/pack/script.pack', '0=other')
    build.verify(live, copy)
    build.accept()
    expect(build.matches(src, b)).toBe(true)
    expect(() => build.prepare(live)).toThrow(/No saved/)
    expect(() => build.accept()).toThrow(/Expired/)
  }))

it('rejects damaged script tables and rolls all lookups back together after a bad decode', () =>
  files((root, write) => {
    const dat = Buffer.alloc(24)
    dat.writeUInt32BE(1)
    dat.writeUInt32BE(2, 4)
    const idx = Buffer.alloc(8)
    idx.writeUInt32BE(1)
    idx.writeUInt32BE(16, 4)
    const name = 'data/pack/server/script'
    write(name + '.dat', dat)
    write(name + '.idx', idx)
    const old = { scripts: [{ name: 'old' }], scriptNames: new Map(), scriptLookup: new Map() }
    const provider = {
      ...old,
      COMPILER_VERSION: 2,
      parse() {
        this.scripts = [{ name: 'bad' }]
        this.scriptNames = new Map()
        this.scriptLookup = new Map()
        return 1
      },
      get(i) {
        return this.scripts[i]
      },
    }
    const apply = () => replaceScripts(root, provider, class {}, {})
    expect(apply).toThrow(/Incompatible/)
    for (const key of Object.keys(old)) expect(provider[key]).toBe(old[key])
    write(name + '.dat', dat.slice(0, -1))
    expect(apply).toThrow(/Incomplete/)
    provider.COMPILER_VERSION = 3
    expect(apply).toThrow(/version/)
  }))
