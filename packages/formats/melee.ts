import type { Catalog, Definition } from './definitions.ts'
import { resolved, slots, type ItemIndex } from './item.ts'

export type Levels = { attack: number; strength: number; defence: number; hitpoints: number }
const damage = ['stab', 'slash', 'crush']
const stances = ['Accurate', 'Aggressive', 'Defensive', 'Controlled']
const bonuses = [
  [3, 0, 0],
  [0, 3, 0],
  [0, 0, 3],
  [1, 1, 1],
]

export function occupies(obj: Definition) {
  return [obj.fields.wearpos, obj.fields.wearpos2, obj.fields.wearpos3].filter(Boolean)
}
export function equip(gear: Definition[], obj: Definition) {
  const used = occupies(obj)
  if (!used.length || used.some((s) => !slots.includes(s)))
    throw Error(obj.symbol + ' has no supported equipment slot.')
  return [...gear.filter((item) => !occupies(item).some((s) => used.includes(s))), obj]
}

function value(source: string, index: ItemIndex, name: string, min: number, max: number) {
  const raw = resolved(source.trim(), index)
  if (!/^(?:-?\d+|0x[\da-f]+)$/i.test(raw) || Number(raw) < min || Number(raw) > max)
    throw Error(name + ' must be an integer from ' + min + ' to ' + max + ' · ' + source)
  return Number(raw)
}

export function weaponStyles(gear: Definition[], catalog: Catalog, index: ItemIndex) {
  const weapon = gear.find((d) => d.fields.wearpos === 'righthand')
  const category = weapon?.fields.category ?? 'weapon_unarmed'
  const symbol = category + '_table'
  const table = catalog.dbrow?.find((d) => d.symbol === symbol && d.fields.table === 'combat_style_table')
  if (!table?.fields.damagestyle || !table.fields.damagetype)
    throw Error('No supported melee style table · ' + symbol)
  const types = table.fields.damagetype.split('\n')
  const styles = table.fields.damagestyle.split('\n').map((raw, i) => {
    const stance = value(raw, index, 'damagestyle', 0, 3)
    const type = value(types[i] ?? '', index, 'damagetype', 0, 2)
    return { stance, type: damage[type], label: stances[stance] + ' · ' + damage[type] }
  })
  return { weapon, styles, table }
}

export type Fighter = {
  effective: Levels
  type: string
  attackBonus: number
  defenceBonus: number
  strengthBonus: number
  interval: number
  attack: number
  defence: number
  maxHit: number
}
function roll(level: number, bonus: number) {
  const result = level * (bonus + 64)
  if (result < 0 || result > 2147483647 - 320) throw Error('Combat roll outside the supported integer range.')
  return result
}
function fighter(
  effective: Levels,
  type: string,
  attackBonus: number,
  defenceBonus: number,
  strengthBonus: number,
  interval: number,
  cap = 2147483647,
): Fighter {
  return {
    effective,
    type,
    attackBonus,
    defenceBonus,
    strengthBonus,
    interval,
    attack: roll(effective.attack, attackBonus),
    defence: roll(effective.defence, defenceBonus),
    maxHit: Math.min(cap, Math.floor((roll(effective.strength, strengthBonus) + 320) / 640)),
  }
}

// Independent inclusive rolls. A tie misses, and a successful roll can deal zero damage.
export function hitChance(attack: number, defence: number) {
  return attack <= defence ? attack / (2 * (defence + 1)) : 1 - (defence + 2) / (2 * (attack + 1))
}
export function expected(attacker: Fighter, defender: Fighter) {
  return (hitChance(attacker.attack, defender.defence) * attacker.maxHit) / 2
}
export type Duel = { player: Fighter; npc: Fighter }
export function melee(
  npc: Definition,
  gear: Definition[],
  levels: Levels,
  mode: number,
  catalog: Catalog,
  index: ItemIndex,
) {
  const { weapon, styles, table } = weaponStyles(gear, catalog, index)
  const style = styles[mode]
  if (!style) throw Error('Select a melee attack style.')
  for (const [key, n] of Object.entries(levels))
    if (!Number.isInteger(n) || n < 1 || n > 99) throw Error(key + ' must be an integer from 1 to 99.')
  if (npc.symbol === 'tbwt_beast' || /^horror_dagganoth_(air|water|earth|fire|ranged)$/.test(npc.symbol))
    throw Error('This NPC uses a special melee immunity outside the basic model.')
  const defaults = new Set<Definition>()
  function param(d: Definition, key: string, min = -2147483648, max = 2147483647) {
    const dec = catalog.param?.find((p) => p.symbol === key)
    if (dec?.fields.type !== 'int') throw Error('Missing integer parameter · ' + key)
    const row = d.fields.param?.split('\n').findLast((s) => s.split(',')[0].trim() === key)
    if (!row) defaults.add(dec)
    const raw = row?.includes(',') ? row.slice(row.indexOf(',') + 1) : (row ?? dec.fields.default)
    if (raw === undefined) throw Error('Missing default · ' + key)
    return value(raw, index, d.symbol + ' · ' + key, min, max)
  }
  const total = (key: string) => gear.reduce((sum, d) => sum + param(d, key), 0)
  const stat = (key: string) =>
    value(
      npc.fields[key]?.split('\n').at(-1) ?? '1',
      index,
      npc.symbol + ' · ' + key,
      key === 'hitpoints' ? 1 : 0,
      5000,
    )
  const [a, s, d] = bonuses[style.stance]
  const type = damage[param(npc, 'damagetype', 0, 2)]
  const player = fighter(
    {
      attack: levels.attack + 8 + a,
      strength: levels.strength + 8 + s,
      defence: levels.defence + 8 + d,
      hitpoints: levels.hitpoints,
    },
    style.type,
    total(style.type + 'attack'),
    total(type + 'defence'),
    total('strengthbonus'),
    weapon ? param(weapon, 'attackrate', 1) : 4,
    param(npc, 'max_dealt', 0),
  )
  const opponent = fighter(
    {
      attack: stat('attack') + 9,
      strength: stat('strength') + 9,
      defence: stat('defence') + 9,
      hitpoints: stat('hitpoints'),
    },
    type,
    param(npc, 'attackbonus'),
    param(npc, style.type + 'defence'),
    param(npc, 'strengthbonus'),
    param(npc, 'attackrate', 1),
  )
  return { player, npc: opponent, defaults: [...defaults], table }
}
