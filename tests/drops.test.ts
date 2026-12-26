import { expect, it } from 'vitest'
import { dropEdits, dropPreview, dropTables, editDrops } from '../packages/formats/drops.ts'

const items = new Set(['bronze_axe', 'plainstaff', 'coins', 'firerune', 'cert_coal'])
const axe = 'obj_add(npc_coord, bronze_axe, 1, ^lootdrop_duration);'
const staff = 'obj_add(npc_coord, plainstaff, 1, ^lootdrop_duration);'
const coins = 'obj_add(npc_coord, coins, 20, ^lootdrop_duration);'
const roll = 'def_int $pick = random(128);'
const main = `${roll}
if ($pick < 6) { // first
    ${axe}
} else if ($pick < 10) ${staff}`
const script = `[ai_queue3,_barbarian]
gosub(npc_death);
if (npc_findhero = ^false) { return; }
obj_add(npc_coord, npc_param(death_drop), 1, ^lootdrop_duration);
~trail_easycluedrop(128, npc_coord);
if (random(512) = 0) { ${coins} }
/* [label,fake]
${main} */
mes("if ($pick < 6) // ${axe}");
${main} else {
    ${coins}
}
[label,other]
${main}`

it.each(['\n', '\r\n'])(
  'moves exactly two of 128 outcomes without rewriting surrounding source (%j)',
  (nl) => {
    const before = script.replaceAll('\n', nl)
    const [table, other] = dropTables(before)
    expect(table.header).toBe('[ai_queue3,_barbarian]')
    expect(other.header).toBe('[label,other]')
    expect(table.notes.map((n) => n.kind)).toEqual(['Configured', 'Special', 'Independent'])
    expect(table.notes[2].text).toBe('coins × 20 · 1/512')
    expect(table.total).toBe(128)
    const edits = dropEdits(table)
    expect(edits.map((e) => e.weight)).toEqual(['6', '4', '118'])
    expect(editDrops(before, table, edits, items)).toBe(before)
    edits[0].weight = '4'
    edits[1].weight = '6'
    const after = editDrops(before, table, edits, items)
    expect(after).toBe(
      before.replace('");' + nl + roll + nl + 'if ($pick < 6', '");' + nl + roll + nl + 'if ($pick < 4'),
    )
    for (const [text, cutoff] of [
      [before, 6],
      [after, 4],
    ] as const) {
      const [t] = dropTables(text)
      const { ranges, error } = dropPreview(t, dropEdits(t), items)
      expect(error).toBe('')
      expect(ranges.reduce((n, r) => n + r.weight, 0)).toBe(128)
      expect(ranges.at(-1)).toEqual({ start: 10, weight: 118 })
      for (let n = 0; n < 128; n++) {
        const expected = n < cutoff ? 'bronze_axe' : n < 10 ? 'plainstaff' : 'coins'
        const matches = t.branches.filter(
          (_, i) => n >= ranges[i].start && n < ranges[i].start + ranges[i].weight,
        )
        expect(matches).toHaveLength(1)
        expect(matches[0].item?.value).toBe(expected)
        expect(t.branches.find((b) => !b.threshold || n < Number(b.threshold.value))?.item?.value).toBe(
          expected,
        )
      }
    }
  },
)

it('preserves inline comments, whitespace, repeated rewards and implicit unassigned slots', () => {
  const text =
    main.replace('128', '500').replace(staff, axe.replace('bronze_axe, 1', '/* keep */ bronze_axe,\t1 ')) +
    ' // end'
  const [table] = dropTables(text)
  expect(table.branches.at(-1)).toMatchObject({ label: 'Unassigned', weight: 490 })
  const edits = dropEdits(table)
  edits[1] = { item: 'cert_coal', quantity: '100', weight: '0' }
  const after = editDrops(text, table, edits, items)
  expect(after).toBe(text.replace('< 10', '< 6').replace('*/ bronze_axe,\t1', '*/ cert_coal,\t100'))
  expect(dropTables(after)[0].branches.map((b) => b.weight)).toEqual([6, 0, 494])
  edits[1].weight = '494'
  expect(dropTables(editDrops(text, table, edits, items))[0].branches.at(-1)?.weight).toBe(0)
  expect(() => editDrops('// changed\n' + text, table, edits, items)).toThrow(/changed/)
})

it('shows guaranteed grants separately on a handler without a roll', () => {
  const [table] = dropTables(`[ai_queue3,_bear]
gosub(npc_death);
if (npc_findhero = ^false) { return; }
obj_add(npc_coord, npc_param(death_drop), 1, ^lootdrop_duration);
obj_add(npc_coord, fur, 1, ^lootdrop_duration);
obj_add(npc_coord, raw_bear_meat, 1, ^lootdrop_duration);`)
  expect(table.total).toBeUndefined()
  expect(table.branches).toEqual([])
  expect(table.notes).toEqual([
    { kind: 'Configured', line: 4, text: 'npc_param(death_drop)' },
    { kind: 'Guaranteed', line: 5, text: 'fur × 1' },
    { kind: 'Guaranteed', line: 6, text: 'raw_bear_meat × 1' },
  ])
  expect(() => editDrops(main, table, [], items)).toThrow()
})

it.each([
  main.replace('128', '0'),
  main.replace('128', '$total'),
  main.replace('128', '2147483648'),
  main.replace('< 10', '< 5'),
  main.replace('< 10', '< 129'),
  main.replace('< 6', '<= 6'),
  main.replace('< 10', '< ^cutoff'),
  main.replace('else if', 'if'),
  main + '\n$pick = random(8);',
  main + '\nif ($pick = 0) { return; }',
  main.replace(axe, 'if (map_members = ^true) { ' + axe + ' }'),
  main.replace(axe, axe + staff),
  main.replace(axe, 'return;'),
  main.replace('1, ^', '~random_range(1,5), ^'),
  'if (x) { ' + main + ' }',
  main + ' else {',
  main + ' else',
])('blocks unsafe source %s', (text) => {
  const [table] = dropTables(text)
  expect(table.reason).toBeTruthy()
  expect(() => editDrops(text, table, dropEdits(table), items)).toThrow()
})

it('retains known branch odds without treating a procedure as a literal grant', () => {
  const text = main.replace(staff, 'obj_add(npc_coord, ~randomjewel, ^lootdrop_duration);')
  const [table] = dropTables(text)
  expect(table.reason).toBeTruthy()
  expect(table.branches[1]).toMatchObject({ label: 'Unresolved', weight: 4 })
  expect(table.notes[0].text).toContain('~randomjewel')
  expect(dropPreview(table, dropEdits(table), items).ranges.at(-1)).toEqual({ start: 10, weight: 118 })
})

it.each([
  { weight: '-1' },
  { weight: '125' },
  { weight: '1.2' },
  { weight: '' },
  { quantity: '0' },
  { quantity: '2147483648' },
  { item: 'bad' },
  { item: 'coins\n' },
])('rejects invalid drafts %j', (invalid) => {
  const [table] = dropTables(main)
  const edits = dropEdits(table)
  Object.assign(edits[0], invalid)
  expect(() => editDrops(main, table, edits, items)).toThrow()
})

it('edits a literal fallback and preserves an intentional empty branch', () => {
  const text = main.replace(axe, '/* no reward */') + ' else ' + coins
  const [table] = dropTables(text)
  expect(table.branches[0]).toMatchObject({ label: 'No drop', weight: 6 })
  const edits = dropEdits(table)
  edits[2].item = 'cheese+tom_batta'
  edits[2].quantity = '7'
  const after = editDrops(text, table, edits, new Set([...items, 'cheese+tom_batta']))
  expect(after).toBe(text.replace('coins, 20', 'cheese+tom_batta, 7'))
})
