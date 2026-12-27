import { expect, it } from 'vitest'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
import {
  estimate,
  thresholds,
  training,
  treeDraft,
  treeMethods,
  treeSchema,
} from '../packages/formats/progression.ts'

const file = 'scripts/alternate/trees.dbrow'
const schema = `[woodcutting_trees]
column=levelrequired,int
column=tree,loc,LIST,INDEXED,REQUIRED
column=productexp,int`
const base = `[normal]
table=woodcutting_trees
data=tree,a
data=tree,b
  data = levelrequired, 0  // no restriction
data=successchance,axe,32,50
data=productexp,250 // stored
data=successchance,axe2,64,100

[other]
table=some_table
data=productexp,250`
const index = { constants: new Map([['reward', '325']]), params: new Map(), symbols: new Map() }
function catalog(source = base, table = schema) {
  const read = (text: string, path: string) => sourceDefinitions.read(text, path, new Map())
  return {
    dbtable: read(table, 'elsewhere.dbtable'),
    dbrow: read(source, file),
    loc: read('[a]\ncategory=tree\n[b]\ncategory=tree', 'trees.loc'),
  }
}
function method(source = base) {
  return treeMethods(catalog(source), index)[0]
}
function goal(start = '0', target = '2', rate = '') {
  return training(start, target, rate).goal!
}

it('matches 289 thresholds on either side of each level boundary', () => {
  expect(thresholds.slice(1, 5)).toEqual([0, 830, 1740, 2760])
  expect(thresholds[15]).toBe(24110)
  expect(thresholds[99]).toBe(130344310)
  for (let i = 2; i <= 99; i++) {
    expect(goal(String(thresholds[i] / 10)).level).toBe(i)
    expect(goal(String((thresholds[i] - 1) / 10)).level).toBe(i - 1)
  }
  expect(goal('200000000', '99')).toMatchObject({ level: 99, remaining: 0 })
})

it('rounds up successful chops in integer tenths and estimates elapsed time only with a rate', () => {
  expect(estimate(goal(), 0, 250)).toEqual({ locked: false, actions: 4, seconds: undefined })
  expect(estimate(goal('0', '2', '120'), 0, 325)).toMatchObject({ actions: 3, seconds: 90 })
  expect(estimate(goal('8'), 1, 375).actions).toBe(2)
  expect(estimate(goal('7.9'), 1, 375).actions).toBe(3)
  expect(estimate(goal('82.9', '2', '7.5'), 1, 375)).toMatchObject({ actions: 1, seconds: 480 })
  expect(estimate(goal('82.9', '2', '7'), 1, 1).seconds).toBe(515)
  expect(estimate(goal('83'), 1, 0).actions).toBe(0)
  expect(estimate(goal('84', '2', '1'), 15, 375)).toEqual({ locked: true, actions: 0, seconds: 0 })
  expect(estimate(goal(), 1, 0).actions).toBeUndefined()
  expect(estimate(goal(), 1, undefined).actions).toBeUndefined()
  expect(estimate(goal('2410.9', '16'), 15, 375)).toMatchObject({ locked: true, actions: undefined })
  expect(estimate(goal('2411', '16'), 15, 375).locked).toBe(false)
})
it('rejects invalid XP or levels and keeps action counts available for invalid rates', () => {
  for (const s of ['', '-1', '0.01', '1e2', '200000000.1', 'Infinity'])
    expect(training(s, '2', '').goal).toBeUndefined()
  for (const s of ['0', '100', '1.1', '']) expect(training('0', s, '').goal).toBeUndefined()
  for (const rate of ['0', '-2', 'NaN', 'Infinity', '1x']) {
    const result = training('0', '2', rate)
    expect(result.error).toBeTruthy()
    expect(estimate(result.goal!, 1, 250)).toMatchObject({ actions: 4, seconds: undefined })
  }
})
it('requires a compatible table and groups repeated locations by method', () => {
  expect(treeMethods(catalog(), index)).toHaveLength(1)
  expect(method()).toMatchObject({ trees: ['a', 'b'], level: 0, reward: 250 })
  for (const s of [
    schema + '\n' + schema,
    schema.replace('INDEXED', ''),
    schema.replace('productexp,int', 'productexp,int,LIST'),
  ])
    expect(treeSchema(catalog(base, s))).toBe(false)
})
it.each(['\n', '\r\n'])('replaces just the two selected literals with %j endings', (nl) => {
  const text = base.replaceAll('\n', nl)
  const draft = treeDraft(text, method(text), { levelrequired: '15', productexp: '325' })
  expect(draft.warning).toBe('')
  expect(draft.after).toBe(text.replace(' 0  //', ' 15  //').replace('250', '325'))
  expect(treeDraft(text, method(text), {}).changed).toBe(false)
})
it('leaves unsupported fields alone and refuses stale or duplicate identities', () => {
  for (const value of ['^reward', '1+1', '0xFA', '250 /* comment */', '250\ndata=productexp,10']) {
    const text = base.replace('250', value)
    const draft = treeDraft(text, method(text), { productexp: '400' })
    expect(draft.reward.editable).toBe(false)
    expect(draft.after).toBe(text)
    if (value === '^reward') expect(draft.reward.number).toBe(325)
  }
  const missing = base.replace('data=productexp,250', '')
  expect(treeDraft(missing, method(missing), {}).reward.editable).toBe(false)
  for (const text of ['\n' + base, base.replace('250', '500'), base.replace('[other]', '[normal]')]) {
    const draft = treeDraft(text, method(), { productexp: '325' })
    expect(draft.warning).toMatch(/Reload/)
    expect(draft.after).toBe(text)
  }
})
it('recognizes quest-only jungle trees and validates editable ranges', () => {
  const project = catalog()
  project.loc[0].fields.category = 'jungle_tree'
  project.loc[1].fields.category = 'jungle_bush'
  const jungle = treeMethods(project, index)[0]
  expect(treeDraft(base, jungle, { levelrequired: '45' }).level.editable).toBe(false)
  for (const edits of [
    { levelrequired: '100' },
    { levelrequired: '' },
    { productexp: '-1' },
    { productexp: '2000000001' },
    { productexp: '1\n' },
  ]) {
    expect(treeDraft(base, method(), edits).warning).toBeTruthy()
  }
  expect(treeDraft(base, method(), { levelrequired: '99', productexp: '2000000000' }).warning).toBe('')
})
