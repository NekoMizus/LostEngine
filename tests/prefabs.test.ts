import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { prefabLibrary } from '../packages/core/prefab-library.ts'
import { captureDesign, prefabCatalog, resolveDesign, validateDesign } from '../packages/core/prefabs.ts'
import { areaChanges, areaDefaults, captureArea, projectArea } from '../packages/core/tools.ts'
import type { Definition } from '../packages/formats/definitions.ts'
import { readMap } from '../packages/formats/map.ts'

const square = readMap(`==== MAP ====
0 1 1: h8 u1 o3;2;3 f5
==== LOC ====
0 1 1: 5
0 1 1: 5
==== NPC ====
0 1 1: 2
0 1 1: 2
==== OBJ ====
0 1 1: 6 5
0 1 1: 6 0`)
function def(kind: string, id: number, symbol: string, fields: Record<string, string> = {}): Definition {
  return { kind, id, symbol, name: '', file: '', line: 1, fields }
}
const catalog = {
  flo: [def('flo', 0, 'grass'), def('flo', 2, 'road')],
  loc: [def('loc', 5, 'table')],
  obj: [def('obj', 6, 'apple')],
  npc: [def('npc', 2, 'guard')],
}
const index = prefabCatalog(catalog)
const area = captureArea(square, 'm0_0', { level: 0, x: 3, z: 5 }, { level: 0, x: 1, z: 1 }, index.loc.ids)
const layers = { ...areaDefaults, blocking: true, npcs: true, items: true }
const design = captureDesign(area, layers, index)
const target = { level: 2, x: 90, z: 150 }

it('roundtrips a reversed capture by symbol on another plane and square using current footprints', () => {
  const stored = JSON.parse(JSON.stringify(design))
  validateDesign(stored)
  expect(stored.pivot).toEqual({ x: 2, z: 4 })
  expect(stored.cells[0]).toEqual({
    floor: { underlay: 'grass', overlay: 'road', shape: 2, rotation: 3 },
    blocked: true,
    npcs: ['guard', 'guard'],
    items: [
      { symbol: 'apple', count: 5 },
      { symbol: 'apple', count: 0 },
    ],
  })
  expect(stored.locs).toEqual(Array(2).fill({ x: 0, z: 0, symbol: 'table', shape: 10, angle: 0 }))
  const next = prefabCatalog({
    flo: [def('flo', 1, 'grass'), def('flo', 5, 'road')],
    loc: [def('loc', 7, 'table', { width: '2', length: '3' })],
    obj: [def('obj', 4, 'apple')],
    npc: [def('npc', 8, 'guard')],
  })
  const stamp = resolveDesign(stored, next, 'm1_2', target)
  const dest = readMap('==== MAP ====\n2 22 24: h42 f6\n==== LOC ====\n')
  const preview = projectArea(dest, stamp, target, 1)
  expect(preview.error).toBe('')
  expect(preview.points[0]).toEqual({ x: 86, z: 152, level: 2 })
  expect(preview.placements).toMatchObject(Array(2).fill({ x: 86, z: 151, angle: 1, id: 7, level: 2 }))
  const changes = areaChanges(dest, stamp, target, 1)
  expect(changes.filter((c) => c.kind === 'spawn')).toMatchObject([
    { id: 8 },
    { id: 8 },
    { id: 4, count: 5 },
    { id: 4, count: 0 },
  ])
  expect(changes.find((c) => c.kind === 'tile')).toMatchObject({
    tile: { u: 2, o: 6, flags: 7, h: 42, shape: 2, rotation: 0 },
  })
  expect(() => areaChanges(dest, stamp, { ...target, x: 65 }, 1)).toThrow(/outside/)
})

it('only requires checked layers and refuses missing, renamed, unallocated or incompatible assets', () => {
  const partial = prefabCatalog({ flo: catalog.flo })
  expect(() => captureDesign(area, layers, partial)).toThrow(/Missing npc ID 2/)
  const floors = captureDesign(area, { ...areaDefaults, scenery: false }, partial)
  expect(floors.locs).toEqual([])
  expect(Object.keys(floors.cells[0])).toEqual(['floor'])
  expect(resolveDesign(floors, partial, 'm1_2', target).area.cells[0].npcs).toEqual([])
  const renamed = prefabCatalog({
    ...catalog,
    loc: [def('loc', 5, 'chair')],
    npc: [def('npc', -1, 'guard')],
    flo: [def('flo', 174, 'grass'), def('flo', 2, 'road')],
  })
  expect(() => resolveDesign(design, renamed, 'm1_2', target)).toThrow(/flo grass.*npc guard.*loc table/)
})

it('isolates revisions and projects, enforces names and skips corrupt or unsupported records', ({
  onTestFinished,
}) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prefabs-'))
  onTestFinished(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'prefabs.sqlite')
  const project = { root: '/first', revision: 245.2 }
  const create = { kind: 'create' as const, design, name: ' Cottage ' }
  const [first] = prefabLibrary(file, project, create).entries
  expect(first.name).toBe('Cottage')
  expect(prefabLibrary(file, project).entries).toEqual([first])
  for (const name of ['cottage', '  ', 'a'.repeat(81)])
    expect(() => prefabLibrary(file, project, { ...create, name })).toThrow(/name/)
  for (const other of [
    { ...project, root: '/second' },
    { ...project, revision: 245 },
  ]) {
    expect(prefabLibrary(file, other).entries).toEqual([])
    prefabLibrary(file, other, create)
    expect(() => prefabLibrary(file, other, { kind: 'delete', id: first.id })).toThrow(/no longer/)
  }
  const [copy] = prefabLibrary(file, project, { kind: 'duplicate', id: first.id, name: 'Annex' }).entries
  expect(copy.id).not.toBe(first.id)
  expect(copy.design).toEqual(first.design)
  expect(() => prefabLibrary(file, project, { kind: 'rename', id: copy.id, name: 'COTTAGE' })).toThrow(
    /exists/,
  )
  prefabLibrary(file, project, { kind: 'rename', id: copy.id, name: 'Lodge' })
  const bad = { ...design, cells: [] }
  expect(() => prefabLibrary(file, project, { ...create, name: 'Invalid', design: bad })).toThrow(
    /dimensions/,
  )
  expect(() => validateDesign({ ...design, locs: [{ ...design.locs[0], x: design.width }] })).toThrow(
    /scenery/,
  )
  expect(() =>
    validateDesign({
      ...design,
      cells: design.cells.map((c) => ({ ...c, items: [{ symbol: 'a', count: 256 }] })),
    }),
  ).toThrow(/tile/)
  const db = new DatabaseSync(file)
  try {
    for (const raw of ['{', JSON.stringify(bad), JSON.stringify({ ...design, version: 2 })]) {
      db.prepare('UPDATE prefabs SET design=? WHERE id=?').run(raw, first.id)
      const result = prefabLibrary(file, project)
      expect(result.warnings[0]).toContain('Cottage')
      expect(result.entries).toEqual([{ ...copy, name: 'Lodge' }])
    }
  } finally {
    db.close()
  }
  expect(prefabLibrary(file, project, { kind: 'delete', id: copy.id }).entries).toEqual([])
})
