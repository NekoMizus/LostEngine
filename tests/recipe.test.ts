import { expect, it } from 'vitest'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
import { editRecipe, gemSchema, recipeDraft, rewards, successRolls } from '../packages/formats/recipe.ts'

const file = 'scripts/custom/cuts.dbrow'
const schema = `[gem_cutting_table]
column=experience,int
column=uncut_gem,obj,REQUIRED,INDEXED
column=notes,string,LIST
column=cut_gem,namedobj
column=skill_anim,seq
column=level,int
column=success_rate,int,int
column=product_name,string
column=level_fail_name,string`
const base = `[cut]
table=gem_cutting_table
data=uncut_gem,raw
data=cut_gem,cut_gem
data=notes,one
  data = level,^unlock  // level
data=experience,1075
data=skill_anim,cutting
data=notes,two`
const neighbor = '\n\n[another]\ntable=gem_cutting_table\ndata=uncut_gem,other'
const index = {
  constants: new Map([
    ['unlock', '43'],
    ['alias', 'other'],
    ['low', '100'],
  ]),
  params: new Map(),
  symbols: new Map(),
}
function defs(text: string, path: string) {
  return sourceDefinitions.read(
    text,
    path,
    new Map(['raw', 'other', 'cut_gem', 'cutting'].map((s, i) => [s, i])),
  )
}
function catalog(table = schema) {
  return {
    dbtable: defs(table, 'elsewhere.dbtable'),
    obj: defs('[raw]\n[other]\n[cut_gem]\nname=Diamond', 'a.obj'),
    seq: defs('[cutting]', 'a.seq'),
    dbrow: defs(base, file),
  }
}
function draft(text: string, original = base, project = catalog()) {
  return recipeDraft(original, text, file, 1, project, index)!
}

it('recognizes only compatible gem schemas and handles missing or mistyped optional columns', () => {
  expect(gemSchema(catalog(schema.replace('INDEXED', 'LIST')))).toBeUndefined()
  expect(gemSchema(catalog(schema.replace('skill_anim,seq', 'skill_anim,int')))).toBeUndefined()
  expect(draft(base, base.replace('gem_cutting_table', 'other'))).toBeUndefined()
  const reduced = schema.split('column=product_name')[0].replace('success_rate,int,int', 'success_rate,int')
  const recipe = draft(base, base, catalog(reduced)).recipe!
  for (const key of ['success_rate', 'product_name', 'level_fail_name'])
    expect(recipe.schema.supported.has(key)).toBe(false)
  expect(recipe.level).toBe(43)
  expect(recipe.product).toBe('Diamond')
  expect(recipe.plural).toBe('diamonds')
  expect(recipe.animation?.id).toBe(3)
})

it.each(['\n', '\r\n'])('preserves other columns, comments, order and adjacent rows with %j', (nl) => {
  const original = (base + neighbor).replaceAll('\n', nl)
  const { settings, issues } = draft(original, original).recipe!
  expect(issues).toEqual([])
  expect(editRecipe(original, 1, 'level', '^unlock', settings.get('level'))).toBe(original)
  const changed = editRecipe(original, 1, 'level', '45', settings.get('level'))
  expect(changed).toBe(original.replace('^unlock', '45'))
  const added = editRecipe(changed, 1, 'success_rate', '^low,245')
  expect(added).toBe(changed.replace('notes,two', 'notes,two' + nl + 'data=success_rate,^low,245'))
  const next = draft(added, original)
  expect(next.warning).toBe('')
  expect(next.recipe?.rates).toEqual([100, 245])
  expect(editRecipe(added, 1, 'success_rate', undefined, next.recipe!.settings.get('success_rate'))).toBe(
    changed,
  )
})

it('tracks the chosen symbol and blocks changes to other rows or ambiguous targets', () => {
  const original = base + neighbor
  expect(draft(original.replace('another', 'different'), original).warning).toMatch(/outside/)
  expect(draft(original.replace('[cut]', '[gone]'), original).warning).toMatch(/header/)
  expect(draft(original.replace('another', 'cut'), original).warning).toMatch(/header/)
  expect(draft('// comment\n' + original, original).recipe?.row.line).toBe(2)
  expect(draft(original.replace('table=gem_cutting_table', 'table=other'), original).warning).toMatch(/table/)
})

it('checks indexed items against resolved values in the draft and in other files', () => {
  const changed = base.replace('gem,raw', 'gem,^alias')
  expect(draft(changed + neighbor, base + neighbor).warning).toContain('another')
  const project = catalog()
  project.dbrow.push(...defs(neighbor, 'other.dbrow'))
  expect(draft(changed, base, project).warning).toContain('another')
  project.dbrow[1].fields.table = 'other'
  expect(draft(changed, base, project).warning).toBe('')
})

it.each([
  ['level,^unlock', 'level,0'],
  ['level,^unlock', 'level,100'],
  ['level,^unlock', 'level,1.1'],
  ['experience,1075', 'experience,-1'],
  ['experience,1075', 'experience,2000000001'],
  ['cut_gem,cut_gem', 'cut_gem,unknown'],
  ['uncut_gem,raw', 'uncut_gem,null'],
  ['skill_anim,cutting', 'skill_anim,raw'],
  ['data=skill_anim,cutting', ''],
  ['level,^unlock', 'level,1\ndata=level,1'],
])('blocks invalid edits from %s to %s', (from, to) => {
  expect(draft(base.replace(from, to)).warning).toBeTruthy()
})

it.each(['', '1', '-1,0', '1.5,2', '2,1', '1,2,3', 'null,5', '1,2147483648', '0,^unknown'])(
  'rejects incomplete or invalid rates %s',
  (pair) => {
    expect(draft(base + '\ndata=success_rate,' + pair).warning).toMatch(/success_rate/)
  },
)

it('uses table defaults, explicit nulls and message overrides without inserting defaults', () => {
  const project = catalog(schema + '\ndefault=success_rate,100,245')
  const recipe = draft(base, base, project).recipe!
  expect(recipe.rates).toEqual([100, 245])
  expect(recipe.settings.has('success_rate')).toBe(false)
  const text =
    base + '\ndata=success_rate,null,null\ndata=level_fail_name,red topaz\ndata=product_name,"Red, Topaz"'
  expect(draft(text, base, project).recipe).toMatchObject({
    plural: 'red topaz',
    product: 'Red, Topaz',
    rates: undefined,
    issues: [],
  })
})

it('keeps existing unrelated problems visible without accepting new ones', () => {
  const invalid = base.replace('skill_anim,cutting', 'skill_anim,missing')
  const draft1 = draft(invalid.replace('1075', '0'), invalid)
  expect(draft1.recipe?.issues).toHaveLength(1)
  expect(draft1.warning).toBe('')
  expect(draft(invalid.replace('missing', 'unknown'), invalid).warning).toContain('skill_anim')
})

it('matches stat_random rounding, saturation and integer XP conversion before display', () => {
  expect(successRolls(1)).toBe(256)
  expect(successRolls(1, [0, 0])).toBe(1)
  expect(successRolls(16, [100, 245])).toBe(122)
  expect(successRolls(110, [100, 245])).toBe(246)
  expect(successRolls(99, [100, 300])).toBe(256)
  expect(rewards(1075)).toEqual({ success: 107.5, failure: 26.9 })
  expect(rewards(250)).toEqual({ success: 25, failure: 6.3 })
  expect(rewards(1)).toEqual({ success: 0.1, failure: 0 })
})

it('does not offer to replace another gem or insert over a hidden field', () => {
  const moved = base.replace('[cut]', '[next]')
  expect(draft(moved, moved).warning).toMatch(/Reload/)
  const hidden = base.replace('1075', '1075 /* units */')
  expect(draft(hidden, hidden).warning).toMatch(/experience/)
  expect(draft(base + '\ndata=success_rate').warning).toMatch(/column,value/)
})
