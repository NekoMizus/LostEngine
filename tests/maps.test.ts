import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { readMap, modify } from '../packages/formats/map.ts'
import { packMap } from '../packages/packer/maps.ts'
import { mapNames, MapBuild } from '../packages/packer/build.ts'
import { saveFile } from '../packages/core/files.ts'
import { Workspace } from '../packages/core/project.ts'
import { decodeModel } from '../packages/formats/model.ts'
import { decodeSet } from '../packages/formats/animation.ts'
import { record, fieldUpdate } from '../packages/formats/records.ts'
import { detect } from '../packages/revisions/detect.ts'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
const example =
  '==== MAP ====\r\n0 0 8: h30 o6;3;2 f2 u48\r\n\r\n==== LOC ====\r\n0 0 8: 1257 22 2\r\n0 0 8: 1911 3 1\r\n0 0 8: 1938 4 2\r\n\r\n==== NPC ====\r\n1 1 1: 15\r\n1 1 1: 16\r\n==== OBJ ====\r\n3 63 63: 255 6'
describe('revision 289 maps', () => {
  it('edits padded terrain and placement coordinates by value without duplicating rows', () => {
    const source =
      '==== MAP ====\r\n0 01 001: u1\r\n==== LOC ====\r\n0 02 02: 001 010 00\r\n0 2 2: 1\r\n==== OBJ ====\r\n1 04 03: 009 02'
    const square = readMap(source)
    const at = { level: 0, x: 1, z: 1 }
    const tile = { ...square.land.get(65)!, flags: 1 }
    const changed = modify(source, { kind: 'tile', at, tile })
    expect(changed).toBe(source.replace('u1', 'f1 u1'))
    expect(readMap(changed).land.size).toBe(1)
    expect(modify(changed, { kind: 'tile', at, tile: { ...tile, flags: 0, u: 0 } })).toBe(
      source.replace('0 01 001: u1\r\n', ''),
    )
    const before = square.locs[0]
    expect(modify(source, { kind: 'loc', before, after: before })).toBe(source)
    expect(modify(source, { kind: 'loc', before, after: { ...before, angle: 1 } })).toBe(
      source.replace('001 010 00', '1 10 1'),
    )
    expect(modify(source, { kind: 'loc', before, after: { ...before, x: 4 } })).toBe(
      source.replace('0 02 02: 001 010 00', '0 4 2: 1'),
    )
    for (const stale of [{ x: 1 }, { id: 2 }, { shape: 9 }, { angle: 1 }, { level: 1 }])
      expect(() => modify(source, { kind: 'loc', before: { ...before, ...stale } })).toThrow(/Stale/)
    const spawn = { kind: 'spawn', type: 'OBJ', at: square.spawns[0], id: 9, count: 2 } as const
    expect(modify(source, { ...spawn, before: spawn.at, count: 3 })).toBe(source.replace('009 02', '9 3'))
    expect(modify(source, { ...spawn, remove: true })).toBe(source.replace('1 04 03: 009 02', ''))
  })
  it('preserves unrelated lines, line endings and stacked placements', () => {
    const before = readMap(example).locs[1]
    expect(modify(example, { kind: 'loc', before, after: before })).toBe(example)
    const changed = modify(example, { kind: 'loc', before, after: { ...before, x: 1, angle: 2 } })
    expect(changed).toBe(example.replace('0 0 8: 1911 3 1', '0 1 8: 1911 3 2'))
    expect(readMap(modify(example, { kind: 'loc', before })).locs.map((p) => p.id)).toEqual([1257, 1938])
    const added = modify(example, { kind: 'loc', after: { ...before, shape: 10, angle: 0 } })
    expect(readMap(added).locs.at(-1)).toMatchObject({ id: 1911, shape: 10, angle: 0 })
    expect(added.endsWith('255 6')).toBe(true)
  })
  it('encodes group counts, tile flags, smart deltas and terminators', () => {
    const { m, l, n, o } = packMap(readMap(example))
    expect([...m.subarray(8, 14)]).toEqual([16, 6, 51, 129, 1, 30])
    expect([...n]).toEqual([16, 65, 2, 0, 15, 0, 16])
    expect([...o]).toEqual([63, 255, 1, 0, 255, 6])
    expect([...l]).toEqual([132, 234, 9, 90, 0, 130, 142, 9, 13, 0, 27, 9, 18, 0, 0])
    expect([...packMap(readMap('==== MAP ====\n==== LOC ====')).l]).toEqual([0])
  })
  it('rejects unsupported records and out-of-square changes', () => {
    for (const bad of ['u0', 'h256', 'x1', 'o1;12', 'u48 u47'])
      expect(() => readMap(example.replace('u48', bad))).toThrow(/Line 2/)
    expect(() => readMap(example + '\n==== OTHER ====')).toThrow()
    const before = readMap(example).locs[1]
    expect(() => modify(example, { kind: 'loc', before, after: { ...before, z: 64 } })).toThrow()
    expect(() => modify(example.replace('1911', '1912'), { kind: 'loc', before })).toThrow(/Stale/)
  })
  it('adds and removes spawns and changes only the selected terrain tile', () => {
    const at = { level: 1, x: 2, z: 3 }
    const spawn = { kind: 'spawn', type: 'OBJ', id: 290, count: 5, at } as const
    const withSpawn = modify(example, spawn)
    expect(readMap(withSpawn).objects.get(4227)).toEqual([{ id: 290, count: 5 }])
    expect(readMap(modify(withSpawn, { ...spawn, remove: true })).objects.has(4227)).toBe(false)
    const tile = { ...readMap(example).land.get(8)!, rotation: 3 }
    expect(modify(example, { kind: 'tile', tile, at: { level: 0, x: 0, z: 8 } })).toBe(
      example.replace('o6;3;2', 'o6;3;3'),
    )
  })
  it('refuses stale and linked writes', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lostengine-file-')))
    try {
      fs.writeFileSync(root + '/map', 'edited elsewhere')
      expect(() => saveFile(root, 'map', example, 'new')).toThrow(/changed outside/)
      expect(fs.readFileSync(root + '/map', 'utf8')).toBe('edited elsewhere')
      saveFile(root, 'map', 'edited elsewhere', example)
      expect(fs.readFileSync(root + '/map', 'utf8')).toBe(example)
      if (process.platform !== 'win32') {
        fs.symlinkSync(root + '/map', root + '/link')
        expect(() => saveFile(root, 'link', example, 'new')).toThrow()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
  it('indexes repeated spell data and strips source comments', () => {
    const [spell] = sourceDefinitions.read(
      '/*\n[x]\n*/\n[spell]\ndata=convertobj,a,b\ndata=convertobj,c,d // note',
      'magic.dbrow',
      new Map(),
    )
    expect(spell.line).toBe(4)
    expect(spell.fields.convertobj).toBe('a,b\nc,d')
  })
  it('updates just one repeated spell field and preserves the comment and line endings', () => {
    const source = '[spell]\r\ndata=convertobj,a,b\r\n  data=convertobj,c,d  // note\r\n[next]\r\nname=Other'
    const fields = record(source, 1)!.fields
    expect(fields.map((f) => f.name)).toEqual(['convertobj', 'convertobj'])
    expect(fieldUpdate(source, fields[1], 'e,f')).toEqual(source.replace('c,d', 'e,f'))
    expect(() => fieldUpdate(source, fields[1], 'a\nb')).toThrow()
  })
  it('keeps JS5 cache inspection separate from source profiles', () => {
    expect(detect('.', 245.2)).toBe(245.2)
    expect(() => detect('.', 500)).toThrow(/profile/)
  })
})
const root = path.resolve('.ai/LostCity/Content'),
  crc = path.resolve('.ai/LostCity/Engine/data/raw/maps.crc')
describe.skipIf(!fs.existsSync(root) || !fs.existsSync(crc) || detect(root) !== 289)(
  'local 289 checkout',
  () => {
    it('matches every historical terrain and scenery CRC', () => {
      const maps = mapNames(root)
      expect(maps).toHaveLength(534)
      expect(new MapBuild(root).run(maps, undefined, crc)).toMatchObject({ streams: 2136, verified: 1068 })
    })
    it('indexes both magic sources, loads neighbors and decodes all available models', () => {
      const ws = new Workspace(root)
      try {
        const p = ws.project()
        expect(p.catalog.spell.map((d) => d.symbol)).toEqual(
          expect.arrayContaining(['magic_spell_wind_strike', 'magic_spell_teleport_varrock']),
        )
        expect(ws.find('firerune').length).toBeGreaterThan(0)
        expect(Object.keys(ws.region('m50_50'))).toHaveLength(9)
        expect(Object.keys(ws.squares(['m50_50', 'm50_50', 'm51_50']))).toEqual(['m50_50', 'm51_50'])
        expect(() => ws.squares(['../maps/m50_50'])).toThrow('Map square not found')
        expect(Object.keys(p.models).length).toBeGreaterThan(5000)
        for (const data of Object.values(p.models)) decodeModel(data)
        expect(Object.values(p.animations).reduce((count, bytes) => count + decodeSet(bytes).length, 0)).toBe(
          11229,
        )
      } finally {
        ws.index.close()
      }
    })
  },
)
