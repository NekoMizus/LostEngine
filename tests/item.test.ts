import { expect, it } from 'vitest'
import { Assets, hsl } from '../packages/renderer/assets.ts'
import type { Project } from '../packages/core/api.ts'
import type { Model } from '../packages/formats/model.ts'
import { itemChanges, itemIssues, splitPair, type ItemIndex } from '../packages/formats/item.ts'
import { definitionCopy, record, removeFields, sectionText, setField } from '../packages/formats/records.ts'

const index: ItemIndex = {
  params: new Map([
    ['slashattack', 'int'],
    ['anim', 'seq'],
    ['note', 'string'],
    ['quest', 'boolean'],
    ['place', 'coord'],
    ['skill', 'stat'],
    ['base', 'npc_stat'],
  ]),
  constants: new Map([
    ['true', '1'],
    ['slash', '-3'],
  ]),
  symbols: new Map([
    ['model', new Set(['blade', 'grip'])],
    ['seq', new Set(['attack'])],
  ]),
}
const rows = (body: string) => record('[sword]\n' + body, 1)!.fields
const errors = (s: string) => itemIssues(rows(s), index)

it.each(['\n', '\r\n'])('updates a single repeated item row and preserves source with %j', (nl) => {
  const src = [
    '[other]',
    '[sword]',
    '// keep',
    'param=slashattack,2',
    'param=note,a,b',
    '  param=slashattack,-1  // second',
    'recol1s=5',
    'recol1d=7',
    'recol1d=8',
    'model=blade',
    'manwear=grip,-6',
    'weight=8lb',
    'wearpos=righthand',
    'wearpos2=lefthand',
    'unknown=value',
    '',
    '[next]',
  ].join(nl)
  const section = sectionText(src, 2)
  const before = record(section, 1)!.fields
  const draft = setField(section, 1, 'param', 'slashattack,12', before[2])
  expect(itemChanges(before, record(draft, 1)!.fields)).toEqual([
    { key: 'param slashattack #2', before: '-1', after: '12' },
  ])
  expect(definitionCopy(draft, 1, 'copy', src)).toBe(
    src + nl + nl + section.replace('[sword]', '[copy]').replace(',-1', ',12'),
  )
  expect(setField(section, 1, 'recol1d', '9', before[5])).toBe(section.replace('recol1d=8', 'recol1d=9'))
  expect(removeFields(section, [before[5]])).toBe(section.replace('recol1d=8' + nl, ''))
  expect(splitPair(before[1].value)).toEqual(['note', 'a,b'])
})

it('accepts constants, signed offsets, invisible equipment and wearable stacks', () => {
  expect(
    errors(
      [
        'model=blade',
        'manwear=grip,-128',
        'womanwear=blade,127',
        'manwear2=grip',
        '2dxof=65535',
        '2dyof=-2',
        'stackable=true',
        'wearpos=righthand',
        'wearpos2=lefthand',
        'param=slashattack,^slash',
        'param=quest,^true',
        'param=note,hello,there',
        'param=anim,attack',
        'param=skill,fishing',
        'param=base,attack',
        'param=anim,null',
        'param=place,3_255_255_63_63',
        'cost=0x12',
        'recol1s=0',
        'recol1d=32767',
      ].join('\n'),
    ),
  ).toEqual([])
  expect(errors('wearpos=ring\niop2=Wear')).toEqual([])
  for (const w of ['-32.768kg', '32767g', '8lb', '0.5oz']) expect(errors('weight=' + w)).toEqual([])
})

it.each([
  'weight=32.768kg',
  'weight=73lb',
  'weight=1200oz',
  'weight=12',
  'weight=ag',
  'weight=3kgz',
  'model=lost',
  'manwear=blade',
  'manwear=blade,128',
  'womanwear=grip,-129',
  'manwear=blade,1,2',
  'manwear3=grip',
  'womanhead2=blade',
  'stackable=on',
  'wearpos=gloves',
  'wearpos2=feet',
  'wearpos=hat\nwearpos2=hat',
  'iop2=Wield',
  'param=missing,2',
  'param=slashattack,1.5',
  'param=anim,lost',
  'param=quest,2',
  'param=base,fishing',
  'param=skill,unknown',
  'param=place,1_2_3_4_64',
  'cost=1e3',
  '2dxof=65536',
  'recol1d=3',
  'recol2s=1\nrecol2d=2',
  'recol1s=12x\nrecol1d=3',
])('rejects invalid item rows %s', (s) => {
  expect(errors(s).length).toBeGreaterThan(0)
})

it('warns on inherited errors but blocks newly duplicated rows', () => {
  const existing = 'wearpos=righthand\nwearpos=righthand'
  const result = itemIssues(rows(existing + '\nwearpos=righthand'), index, rows(existing))
  expect(result.map((e) => e.inherited)).toEqual([true, false])
})

it('applies item recolors in client order without changing the cached model or original geometry', () => {
  const assets = new Assets({
    revision: 289,
    models: { blade: new Uint8Array() },
    catalog: { loc: [], flo: [], texture: [] },
  } as unknown as Project)
  const def = {
    kind: 'obj',
    file: 'swords.obj',
    name: 'Blade',
    id: 1,
    line: 1,
    symbol: 'blade',
    fields: { model: 'blade' },
  }
  const model: Model = {
    vertices: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
    labels: new Uint8Array(3),
    axes: [],
    faces: [{ a: 0, b: 1, c: 2, colour: 5, texture: -1, alpha: 0 }],
  }
  assets.models.set('blade', model)
  const original = assets.geometry(def)!
  const draft = {
    ...def,
    fields: { ...def.fields, recol1s: '5', recol1d: '15', recol2s: '15', recol2d: '55' },
  }
  const preview = assets.geometry(draft, undefined, undefined, true)!
  expect(preview.geometry.getAttribute('color').getX(0)).toBeCloseTo(hsl(55).r)
  expect(original.geometry.getAttribute('color').getX(0)).toBeCloseTo(hsl(5).r)
  expect(assets.geometry(def)).toBe(original)
  expect(model.faces[0].colour).toBe(5)
  preview.geometry.dispose()
  assets.dispose()
})
