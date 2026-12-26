import { expect, it } from 'vitest'
import {
  actionLinks,
  npcFields,
  npcHandlers,
  npcNumberError,
  removeNpcFields,
  stats,
} from '../packages/formats/npc.ts'
import { record, sectionText, definitionCopy } from '../packages/formats/records.ts'
import { Assets } from '../packages/renderer/assets.ts'
import type { Project } from '../packages/core/api.ts'

it.each(['\n', '\r\n'])('copies only the NPC section including unknown rows and comments with %j', (nl) => {
  const body = [
    '[shop] // old',
    '// keep',
    '/*',
    '[ignored]',
    '*/',
    'name=Trader',
    'param=a,1',
    '  param=b,2 // second',
    'unknown=3',
    '',
  ].join(nl)
  const text = '[other]' + nl + body + nl + '[next]' + nl + 'name=Next'
  const section = sectionText(text, 2)
  expect(section).toBe(body + nl)
  const fields = record(section, 1)!.fields
  const draft = npcFields(section, 1, 'param', 'b,4', fields[2])
  const copy = definitionCopy(draft, 1, 'other_shop', text)
  expect(copy).toBe(text + nl + nl + body.replace('[shop]', '[other_shop]').replace('b,2', 'b,4') + nl)
  expect(() => definitionCopy(draft, 1, 'bad-name', text)).toThrow()
  const added = npcFields(text, 2, 'op3', 'Trade')
  expect(added).toBe(text.replace('unknown=3', 'unknown=3' + nl + 'op3=Trade'))
  expect(removeNpcFields(added, [record(added, 2)!.fields.at(-1)!])).toBe(text)
  expect(removeNpcFields(section, [fields[2]])).toBe(body.replace('param=b,2 ', '') + nl)
  const next = record(text, 2)!.end + 1
  const last = npcFields(text, next, 'size', '3')
  expect(removeNpcFields(last, [record(last, next)!.fields.at(-1)!])).toBe(text)
})

it('matches exact NPC and category handlers independently for operate and approach, then global', () => {
  const handlers = npcHandlers(
    `// [opnpc1,guard]
/*
[opnpc1,guard]
*/
[opnpc1,guard2]
mes("/*");
[opnpc1, guard] @talk;
[opnpc1,_citizen]
[apnpc1,_citizen]
[opnpc1,_]
[apnpc2,_]`,
    'scripts/guard.rs2',
  )
  expect(handlers).toHaveLength(6)
  expect(actionLinks(handlers, 'op1', 'guard', 'citizen')).toMatchObject([
    { scope: 'NPC', line: 7 },
    { scope: 'Category', line: 9 },
  ])
  expect(actionLinks(handlers, 'op1', 'copy', 'citizen').map((h) => h.line)).toEqual([8, 9])
  expect(actionLinks(handlers, 'op1', 'copy')).toMatchObject([{ scope: 'Global', line: 10 }])
  expect(actionLinks(handlers, 'op2', 'copy')).toMatchObject([{ scope: 'Global', line: 11 }])
  expect(actionLinks(handlers, 'op3', 'copy')).toEqual([])
})

it('checks packed NPC numeric ranges without rewriting values', () => {
  for (const name of stats) {
    for (const value of ['0', '5000', '0x10']) expect(npcNumberError(name, value)).toBeUndefined()
    for (const value of ['', '-1', '1.5', '5001', '1e2']) expect(npcNumberError(name, value)).toBeTruthy()
  }
  expect(npcNumberError('respawnrate', '12000')).toBeUndefined()
  expect(npcNumberError('respawnrate', '12001')).toBeTruthy()
  expect(npcNumberError('size', '6')).toBeTruthy()
  expect(npcNumberError('vislevel', 'hide')).toBeUndefined()
  expect(npcNumberError('recol1d', '2x')).toBeTruthy()
})

it('keeps draft parts, colors, missing models and animation out of the shared geometry cache', () => {
  const assets = new Assets({
    revision: 289,
    models: { a: [], b: [] },
    catalog: { loc: [], flo: [], texture: [] },
  } as unknown as Project)
  const def = {
    id: 1,
    kind: 'npc',
    symbol: 'guard',
    name: 'Guard',
    file: 'guards.npc',
    line: 1,
    fields: { model1: 'a' },
  }
  const model = {
    vertices: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
    labels: new Uint8Array(3),
    faces: [{ a: 0, b: 1, c: 2, colour: 5, texture: -1, alpha: 0 }],
    axes: [],
  }
  const snapshot = structuredClone(model)
  assets.models.set('a', model)
  assets.models.set('b', {
    ...model,
    vertices: [
      [1, 0, 1],
      [1, 1, 1],
      [2, 0, 1],
    ],
  })
  const original = assets.geometry(def)!
  const draft = { ...def, fields: { model1: 'b', recol1s: '5', recol1d: '45' } }
  const mesh = assets.geometry(draft, undefined, undefined, true)!
  expect(mesh.geometry.getAttribute('position').getX(0)).toBe(1)
  expect(mesh.geometry.getAttribute('color').getX(0)).not.toBe(
    original.geometry.getAttribute('color').getX(0),
  )
  const posed = assets.geometry(
    def,
    undefined,
    { id: 1, delay: 1, steps: [{ type: 1, labels: new Uint8Array([0]), values: [128, 0, 0] }] },
    true,
  )!
  expect(posed.geometry.getAttribute('position').getX(0)).toBe(1)
  expect(assets.geometry({ ...def, fields: { model1: 'missing' } }, undefined, undefined, true)).toBeNull()
  expect(model).toEqual(snapshot)
  expect(assets.geometry(def)).toBe(original)
  expect(assets.geometries.size).toBe(1)
  mesh.geometry.dispose()
  posed.geometry.dispose()
  assets.dispose()
})
