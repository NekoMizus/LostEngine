import { expect, it } from 'vitest'
import { editEffect, spellDraft, spellFlight } from '../packages/formats/spell.ts'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
import { record } from '../packages/formats/records.ts'

const schema = `[magic_spell_table]
column=spell,int,INDEXED,REQUIRED
column=anim,seq
column=staffanim,seq
column=spotanim_origin,spotanim
column=spotanim_proj,spotanim,int,int,int,int,int,int,int
column=spotanim_target,spotanim,int
column=sound_success,synth
column=sound_fail,synth`
const base = `[strike]
table=magic_spell_table
data=spell,^wind
data=spellcom,magic:wind
data=anim,cast
data=staffanim,staff
data=spotanim_origin,origin
  data = spotanim_proj, wind , 43,31,^delay,16, -5 ,64,10  // travel
data=spotanim_target,hit,124
data=sound_success,success
data=stat_change,attack,0,5
data=stat_change,strength,0,5
// keep wind
[another]
data=spotanim_proj,wind,43,31,51,16,-5,64,10`.replaceAll('\n', '\r\n')
const index = { constants: new Map([['delay', '51']]), symbols: new Map(), params: new Map() }
function defs(kind: string, text: string) {
  const ids = new Map(['cast', 'staff', 'origin', 'wind', 'water', 'hit', 'success'].map((x, i) => [x, i]))
  return sourceDefinitions.read(text, 'test.' + kind, ids)
}
const catalog = {
  seq: defs('seq', '[cast]\n[staff]'),
  spotanim: defs('spotanim', '[origin]\n[wind]\n[water]\n[hit]'),
  synth: defs('synth', '[success]\npath=synth/success.synth'),
  dbtable: defs('dbtable', schema),
}
function draft(text = base, original = base) {
  return spellDraft(original, text, 'test.dbrow', 1, catalog, index)!
}
it('replaces one token, keeping tuple spacing, constants, comments, repeated rows and CRLF', () => {
  const { spell, warning } = draft()
  expect(warning).toBeUndefined()
  const shot = spell!.effects.spotanim_proj!
  expect(shot.numbers).toEqual([43, 31, 51, 16, -5, 64, 10])
  const changed = editEffect(base, shot, 0, 'water')
  expect(changed).toBe(base.replace(' wind ,', ' water ,'))
  const next = draft(changed).spell!.effects.spotanim_proj!
  expect(next.asset?.symbol).toBe('water')
  expect(editEffect(changed, next, 5, '-12')).toBe(changed.replace(' -5 ', ' -12 '))
  expect(() => editEffect(changed, shot, 1, '50')).toThrow(/changed/)
  for (const value of ['x,1', 'bad\nline', '//', 'a/*'])
    expect(() => editEffect(base, shot, 0, value)).toThrow()
  expect(editEffect(base, spell!.effects.spotanim_target!, 1, '0')).toBe(base.replace('hit,124', 'hit,0'))
})
it('follows a moved header and rejects ambiguous or unsupported edits', () => {
  expect(draft('// note\n' + base).line).toBe(2)
  for (const text of [
    base + '\n[strike]',
    base.replace('43,31', '43'),
    base.replace('64,10', '64,10,1'),
    base.replace('data=anim', 'data=anim,cast\ndata=anim'),
    base.replace('hit,124', 'hit,124 /* hidden */'),
    base.replace('data=anim', 'data=convertobj,other\ndata=anim'),
  ]) {
    expect(draft(text).spell).toBeUndefined()
    expect(draft(text).reason).toBeTruthy()
    expect(draft(text).warning).toBeTruthy()
  }
  const changed = { ...catalog, dbtable: defs('dbtable', schema.replace('anim,seq', 'anim,seq,LIST')) }
  expect(spellDraft(base, base, 'test.dbrow', 1, changed, index)?.reason).toMatch(/table/)
})
it('warns for new errors and allows a missing animation to be repaired', () => {
  const missing = base.replace('anim,cast', 'anim,absent')
  expect(draft(missing).warning).toContain('absent')
  expect(draft(missing, missing).warning).toBeUndefined()
  const cast = draft(missing, missing).spell!.effects.anim!
  expect(editEffect(missing, cast, 0, 'cast')).toBe(base)
  for (const text of [
    base.replace('43,31', '256,31'),
    base.replace('^delay', '65536'),
    base.replace(' -5 ', ' -2147483649 '),
    base.replace(',16,', ',-1,'),
    base.replace('hit,124', 'hit,32768'),
    base.replace('success,success', 'success,invalid'),
  ]) {
    expect(draft(text).warning).toBeTruthy()
  }
})
it('leaves conversion spells alone and supports combat rows without travel or staff', () => {
  const enchant = '[enchant]\ntable=magic_spell_table\ndata=convertobj,a,b,c,d,e\ndata=convertobj,f,g,h,i,j'
  expect(draft(enchant, enchant)).toBeUndefined()
  expect(record(enchant, 1)?.fields.filter((f) => f.name === 'convertobj')).toHaveLength(2)
  const npc = base
    .split('\r\n')
    .filter((l) => !/(spellcom|staffanim|spotanim_origin|spotanim_proj)/.test(l))
    .join('\n')
  expect(draft(npc, npc).spell?.npc).toBe(true)
  expect(draft(npc, npc).spell?.effects.spotanim_proj).toBeUndefined()
})
it('uses tile range for timing and world distance for the arc, including the last client cycle', () => {
  const from = { x: 2, z: 1 },
    to = { x: 6, z: 4 }
  const wind = [43, 31, 51, 16, -5, 64, 10]
  const shot = spellFlight(from, to, wind)
  expect(shot).toMatchObject({ range: 4, delay: 51, impact: 86 })
  expect(shot.position!(50)).toBeUndefined()
  expect(shot.position!(51)?.x).toBeCloseTo(2.5)
  expect(shot.position!(68)?.y).toBeGreaterThan(43 / 32)
  expect(shot.position!(86)).toMatchObject(to)
  expect(shot.position!(86)?.y).toBeCloseTo(31 / 32)
  expect(shot.position!(87)).toBeUndefined()
  expect(spellFlight(from, to).impact).toBe(0)
  expect(spellFlight(from, to, undefined, true).impact).toBe(64)
  expect(spellFlight(from, from, wind).warning).toBeTruthy()
  expect(spellFlight(from, { x: 3, z: 1 }, [45, 0, 75, 16, -24, 64, 10]).warning).toBeTruthy()
  expect(spellFlight(from, to, [43, 31, 65530, 16, -5, 64, 10]).warning).toBeTruthy()
})
