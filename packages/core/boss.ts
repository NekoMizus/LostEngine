import type { Definition } from '../formats/definitions.ts'
import type { NpcHandler } from '../formats/npc.ts'
import { designName, plain, whole } from './gameplay.ts'

export const melee = { stab: 'Stab', slash: 'Slash', crush: 'Crush' }
export const shots = { crossbowbolt: 'Crossbow bolt', iron_arrow: 'Iron arrow', steel_arrow: 'Steel arrow' }
export type Boss = {
  kind: 'boss'
  name: string
  base: string
  hp: number
  threshold: number
  respawn: number
  style: keyof typeof melee
  strike: string
  meleeTicks: number
  projectile: keyof typeof shots
  shoot: string
  rangedTicks: number
  range: number
  ranged: number
  message: string
}

export const newBoss = (): Boss => ({
  kind: 'boss',
  name: '',
  base: 'guard1',
  hp: 100,
  threshold: 50,
  respawn: 100,
  style: 'stab',
  strike: 'human_sword_stab',
  meleeTicks: 4,
  projectile: 'crossbowbolt',
  shoot: 'human_crossbow',
  rangedTicks: 3,
  range: 6,
  ranged: 30,
  message: 'Keep your distance!',
})

// The runtime compares HP * 100 with max HP * percent. Do not round a percentage first.
export const lastRangedHp = (g: Boss) => Math.floor((g.hp * g.threshold - 1) / 100)
export function bossLife(g: Boss, hp: number, ranged = false) {
  return { hp, ranged: ranged || (hp > 0 && hp <= lastRangedHp(g)) }
}
export function bossError(g: Boss) {
  const error = designName(g.name)
  if (error) return error
  if (typeof g.base !== 'string' || !/^[a-zA-Z_][\w ]{0,127}$/.test(g.base)) return 'Select a base NPC.'
  if (
    ![g.strike, g.shoot].every((s) => typeof s === 'string' && s !== 'null' && /^[a-zA-Z_]\w{0,127}$/.test(s))
  )
    return 'Select an NPC and both animation sequences.'
  if (
    typeof g.style !== 'string' ||
    !Object.hasOwn(melee, g.style) ||
    typeof g.projectile !== 'string' ||
    !Object.hasOwn(shots, g.projectile)
  )
    return 'Choose valid attack presets.'
  if (!whole(g.hp, 2, 5000) || !whole(g.threshold, 1, 99))
    return 'Use 2–5000 hitpoints and a threshold of 1–99%.'
  if (lastRangedHp(g) < 1) return 'Increase HP or the threshold to leave at least one living ranged hitpoint.'
  if (!whole(g.respawn, 1, 12000)) return 'Enter a respawn interval of 1–12000 ticks.'
  if (!whole(g.meleeTicks, 1, 100) || !whole(g.rangedTicks, 1, 100)) return 'Use cooldowns of 1–100 ticks.'
  if (!whole(g.range, 2, 10) || !whole(g.ranged, 1, 5000))
    return 'Use a range of 2–10 tiles and ranged level 1–5000.'
  if (!plain(g.message) || !g.message.trim())
    return 'Enter a plain transition line of 1–80 characters without markup.'
  return ''
}
// NPC overrides are ordered. The engine uses the last occurrence.
export function bossParam(d: Definition | undefined, key: string) {
  const row = d?.fields.param?.split('\n').findLast((s) => s.split(',')[0].trim() === key)
  return row?.slice(row.indexOf(',') + 1).trim()
}
export function bossBase(d: Definition) {
  return (
    d.id >= 0 &&
    d.fields.op2?.toLowerCase() === 'attack' &&
    !d.fields.timer &&
    !d.fields.category?.includes('\n') &&
    Object.keys(d.fields).some((k) => /^model\d*$/.test(k))
  )
}
export function bossConflict(d: Definition, h: NpcHandler) {
  if (!/^(?:ai_|[ao]pnpc2$)/.test(h.trigger)) return false
  if (h.target === d.symbol) return true
  // Category death tables are intentionally inherited.
  if (!d.fields.category || h.target !== '_' + d.fields.category) return false
  return h.trigger !== 'ai_queue3' || !h.file.startsWith('scripts/drop tables/scripts/')
}
