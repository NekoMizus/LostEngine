import { expect, it } from 'vitest'
import {
  baseDefaults,
  combatIssues,
  combatLinks,
  combatRows,
  editCombat,
} from '../packages/formats/combat.ts'
import { itemChanges, type ItemIndex } from '../packages/formats/item.ts'
import { npcHandlers } from '../packages/formats/npc.ts'
import { record, removeFields } from '../packages/formats/records.ts'

const index: ItemIndex = {
  constants: new Map([
    ['slash_style', '1'],
    ['skill', '42'],
  ]),
  params: new Map([
    ['attack_anim', 'seq'],
    ['defend_sound', 'synth'],
    ['damagetype', 'int'],
    ['magicdefence', 'int'],
  ]),
  symbols: new Map([
    ['seq', new Set(['slash', 'stab'])],
    ['synth', new Set(['hit'])],
  ]),
}
const fields = (body: string) => record('[guard]\n' + body, 1)!.fields

it.each(['\n', '\r\n'])('changes a single occurrence without rewriting adjacent rows with %j', (nl) => {
  const text = [
    '[guard]',
    '// keep',
    'param=magicdefence,-1',
    'param=custom,a,b',
    '  param = magicdefence,  2 // second',
    'param=attack_anim,slash',
    '[other]',
    'attack=1',
  ].join(nl)
  const rows = (value: string) => combatRows(record(value, 1)!.fields)
  const before = rows(text)
  expect([...before.keys()]).toEqual(['magicdefence', 'attack_anim'])
  const changed = editCombat(text, 1, 'magicdefence', '20', before.get('magicdefence')![1])
  const after = editCombat(changed, 1, 'attack_anim', 'stab', rows(changed).get('attack_anim')![0])
  expect(after).toBe(text.replace('2 //', '20 //').replace('slash', 'stab'))
  expect(itemChanges([...before.values()].flat(), [...rows(after).values()].flat())).toEqual([
    { key: 'magicdefence #2', before: '2', after: '20' },
    { key: 'attack_anim', before: 'slash', after: 'stab' },
  ])
  const added = editCombat(text, 1, 'damagetype', '^slash_style')
  expect(added).toBe(text.replace('[other]', 'param=damagetype,^slash_style' + nl + '[other]'))
  expect(removeFields(added, rows(added).get('damagetype')!)).toBe(text)
  expect(editCombat(text, 1, 'attackrange', '3')).toContain(nl + 'attackrange=3' + nl)
  expect(baseDefaults.get('attackrange')).toBe('0')
  expect(baseDefaults.get('respawnrate')).toBe('100')
  expect(baseDefaults.get('magic')).toBe('1')
})

it('validates resolved levels, typed parameters and signed bonuses without guessing missing constants', () => {
  expect(
    combatIssues(
      fields(
        'attack=^skill\nattackrange=32767\nparam=damagetype,^slash_style\nparam=magicdefence,-2147483648\nparam=attack_anim,slash\nparam=defend_sound,hit\nparam=attack_anim,null\nparam=unknown,thing',
      ),
      index,
    ),
  ).toEqual([])
  for (const row of [
    'attack=5001',
    'attackrange=32768',
    'respawnrate=12001',
    'param=magicdefence,2147483648',
    'param=attack_anim,hit',
    'param=attack_anim',
    'param=defend_sound,slash',
    'param=attack_anim,',
    'param=attack_sound,hit',
  ]) {
    expect(combatIssues(fields(row), index), row).toHaveLength(1)
  }
  const row = 'param=damagetype,^missing'
  expect(combatIssues(fields(row + '\n' + row), index, fields(row))).toMatchObject([
    { inherited: true, message: 'Unresolved constant · ^missing' },
    { inherited: false },
  ])
  expect(combatIssues(fields('param=other,1\n'.repeat(255) + row), index).at(-1)?.message).toContain('255')
})

it('selects each AI trigger independently and keeps player actions separate', () => {
  const handlers = npcHandlers(
    `// [ai_spawn,guard]
[ai_spawn,_]
[ai_queue1,_]
[ai_queue1,guard]
[ai_opplayer2,_]
[ai_opplayer2,_soldiers]
[ai_applayer2,guard]
[opnpc2,_]
[ai_queue3,other]
/* [ai_queue2,guard] */`,
    'ai.rs2',
  )
  expect(combatLinks(handlers, 'guard', 'soldiers', 'Attack').map((h) => h.line)).toEqual([6, 7, 4, 2, 8])
  expect(combatLinks(handlers, 'trader').map((h) => h.line)).toEqual([5, 3, 2])
  expect(combatLinks([], 'trader')).toEqual([])
})
