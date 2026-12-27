import { expect, it } from 'vitest'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
import type { ItemIndex } from '../packages/formats/item.ts'
import { melee, equip, hitChance, expected } from '../packages/formats/melee.ts'
import { trials, trialCap, swing } from '../packages/formats/trials.ts'

const record = (kind: string, symbol: string, text: string) =>
  sourceDefinitions.read('[' + symbol + ']\n' + text, 'test.' + kind, new Map())[0]
const index: ItemIndex = { params: new Map(), symbols: new Map(), constants: new Map([['slash_style', '1']]) }
const levels = { attack: 20, strength: 20, defence: 20, hitpoints: 20 }
const catalog = {
  dbrow: [
    record(
      'dbrow',
      'weapon_stab_table',
      'table=combat_style_table\ndata=damagestyle,0\ndata=damagetype,0\ndata=damagestyle,1\ndata=damagetype,^slash_style',
    ),
  ],
  param: Object.entries({
    stabattack: 0,
    slashattack: 0,
    attackbonus: 0,
    slashdefence: 0,
    stabdefence: 0,
    damagetype: 2,
    attackrate: 4,
    max_dealt: 1000,
    strengthbonus: 0,
  }).map(([key, def]) => record('param', key, 'type=int\ndefault=' + def)),
}
const sword = record(
  'obj',
  'bronze_sword',
  'wearpos=righthand\ncategory=weapon_stab\nparam=stabattack,4\nparam=slashattack,3\nparam=slashdefence,2\nparam=strengthbonus,5',
)
const warrior = (extra = '') =>
  record(
    'npc',
    'al_kharid_warrior',
    'attack=7\nstrength=5\ndefence=4\nhitpoints=19\nparam=attackbonus,10\nparam=strengthbonus,9\nparam=stabdefence,12\nparam=slashdefence,15\nparam=damagetype,^slash_style\n' +
      extra,
  )
const fight = (extra = '', mode = 0) => melee(warrior(extra), [sword], levels, mode, catalog, index)
const options = { trials: 1000, seed: 289, retaliate: true }

it('reproduces the warrior melee rolls, style selection, rounding and last parameter override', () => {
  const { player, npc } = fight()
  expect(player).toMatchObject({ attack: 31 * 68, defence: 28 * 66, maxHit: 3, interval: 4, type: 'stab' })
  expect(npc).toMatchObject({ attack: 16 * 74, defence: 13 * 76, maxHit: 2, interval: 4, type: 'slash' })
  const slash = fight('param=slashdefence,40\nparam=max_dealt,2\nparam=attackrate,5', 1)
  expect(slash.npc.defence).toBe(13 * 104)
  expect(slash.npc.interval).toBe(5)
  expect(slash.player).toMatchObject({ attack: 28 * 67, maxHit: 2, effective: { strength: 31 } })
  expect(expected(player, npc)).toBeCloseTo((1 - 990 / 4218) * 1.5)
})

it('matches all possible inclusive rolls for small bounds and misses ties', () => {
  for (let a = 0; a <= 8; a++)
    for (let d = 0; d <= 8; d++) {
      let hits = 0
      for (let x = 0; x <= a; x++) for (let y = 0; y <= d; y++) if (x > y) hits++
      expect(hitChance(a, d)).toBeCloseTo(hits / ((a + 1) * (d + 1)), 12)
    }
  const { player, npc } = fight()
  const sample = (...rolls: number[]) => swing(player, npc, () => rolls.shift()!)
  expect(sample(1, 1, 3)).toBe(0)
  expect(sample(1, 0, 0)).toBe(0)
  expect(sample(player.attack, npc.defence, 3)).toBe(3)
})

it('replays seeded fights, bounds long trials and distinguishes no wins from no damage', () => {
  const first = trials(fight(), options)
  expect(first).toEqual(trials(fight(), options))
  expect(first).not.toEqual(trials(fight(), { ...options, seed: 0 }))
  expect(first).toMatchObject({ unwinnable: false, timeouts: 0 })
  expect(trials(fight('param=max_dealt,0'), options)).toEqual({ unwinnable: true })
  expect(trials(fight('hitpoints=5000'), { ...options, retaliate: false, trials: 5 })).toMatchObject({
    wins: 0,
    losses: 0,
    timeouts: 5,
  })
  expect(() => trials(fight(), { ...options, trials: trialCap + 1 })).toThrow(/trials/)
  expect(() => trials(fight(), { ...options, seed: -1 })).toThrow(/seed/)
})

it('rejects unresolved bonus defaults, invalid intervals and unsupported styles', () => {
  const missing = { ...catalog, param: catalog.param.filter((p) => p.symbol !== 'attackbonus') }
  expect(() => melee(warrior(), [sword], levels, 0, missing, index)).toThrow(/attackbonus/)
  expect(() => fight('param=attackrate,0')).toThrow(/attackrate/)
  expect(() => fight('param=damagetype,3')).toThrow(/damagetype/)
  expect(() => fight('param=strengthbonus,^stale')).toThrow(/strengthbonus/)
  expect(() => fight('param=strengthbonus,2147483647')).toThrow(/roll/)
  expect(() => fight('hitpoints=0')).toThrow(/hitpoints/)
  expect(() => fight('', 8)).toThrow(/style/)
})

it('replaces all conflicting equipment for a two-handed weapon', () => {
  const shield = record('obj', 'shield', 'wearpos=lefthand')
  const hat = record('obj', 'hat', 'wearpos=hat')
  const both = record('obj', 'greatsword', 'wearpos=righthand\nwearpos2=lefthand')
  expect(equip([sword, hat, shield], both)).toEqual([hat, both])
  expect(equip([both], shield)).toEqual([shield])
})
