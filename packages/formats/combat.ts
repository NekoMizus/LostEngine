import { paramError, resolved, type ItemIndex } from './item.ts'
import { handlerLinks, npcNumberError, stats, type NpcHandler } from './npc.ts'
import { setField, type Field } from './records.ts'

export const sequences = [
  'attack_anim',
  'defend_anim',
  'magicattack_anim',
  'rangeattack_anim',
  'death_anim',
  'spawn_anim',
]
const sounds = ['attack_sound', 'defend_sound', 'rangeattack_sound', 'death_sound']
export const groups = [
  { title: 'Base levels', keys: stats },
  {
    title: 'Offense',
    keys: [
      'damagetype',
      'attackrate',
      'attackrange',
      'attackbonus',
      'strengthbonus',
      'rangeattack',
      'rangebonus',
      'magicattack',
    ],
  },
  { title: 'Defense', keys: ['stabdefence', 'slashdefence', 'crushdefence', 'magicdefence', 'rangedefence'] },
  { title: 'Animations', keys: sequences },
  { title: 'Sounds', keys: sounds },
  {
    title: 'Timing and behavior',
    keys: ['respawnrate', 'retreat', 'poison_severity', 'combat_xp_multiplier'],
  },
]
const keys = new Set(groups.flatMap((g) => g.keys))
export const baseDefaults = new Map<string, string>([
  ...stats.map((key) => [key, '1'] as const),
  ['attackrange', '0'],
  ['respawnrate', '100'],
])

export function parameterType(key: string) {
  if (sequences.includes(key)) return 'seq'
  if (sounds.includes(key)) return 'synth'
  return 'int'
}

// Retain the complete left side of each parameter so fieldUpdate touches only its value.
export function combatRows(fields: Field[]) {
  const rows = new Map<string, Field[]>()
  for (let field of fields) {
    if (field.name === 'param') {
      const match = /^(\s*(\w+)\s*,\s*)/.exec(field.value)
      if (!match || !keys.has(match[2]) || baseDefaults.has(match[2])) continue
      field = {
        ...field,
        name: match[2],
        prefix: field.prefix + match[1],
        value: field.value.slice(match[1].length),
      }
    } else if (!baseDefaults.has(field.name)) continue
    const list = rows.get(field.name) ?? []
    list.push(field)
    rows.set(field.name, list)
  }
  return rows
}

export function editCombat(text: string, line: number, key: string, value: string, field?: Field) {
  if (baseDefaults.has(key)) return setField(text, line, key, value, field)
  if (field) return setField(text, line, 'param', value, field)
  return setField(text, line, 'param', key + ',' + value)
}

export function combatIssues(fields: Field[], index: ItemIndex, baseline: Field[] = []) {
  function check(list: Field[]) {
    const issues: { field: Field; message: string; inherited: boolean }[] = []
    for (const [key, rows] of combatRows(list)) {
      for (const field of rows) {
        const value = resolved(field.value, index)
        let message: string | undefined
        if (value.includes('^')) message = 'Unresolved constant · ' + value
        else if (baseDefaults.has(key)) message = npcNumberError(key, value)
        else if (index.params.get(key) !== parameterType(key))
          message = 'Missing or incompatible parameter · ' + key
        else message = paramError(key + ',' + value, index)
        if (message) issues.push({ field, message, inherited: false })
      }
    }
    for (const field of list) {
      if (field.name === 'param' && keys.has(field.value.trim()) && !baseDefaults.has(field.value.trim()))
        issues.push({ field, message: 'Use parameter,value.', inherited: false })
    }
    for (const field of list.filter((f) => f.name === 'param').slice(255))
      issues.push({ field, message: 'At most 255 parameters.', inherited: false })
    return issues
  }
  const existing = check(baseline)
  return check(fields).map((issue) => {
    const i = existing.findIndex(
      (e) =>
        e.field.name === issue.field.name &&
        e.field.value === issue.field.value &&
        e.message === issue.message,
    )
    if (i >= 0) existing.splice(i, 1)
    return { ...issue, inherited: i >= 0 }
  })
}

export const roles = new Map([
  ['ai_opplayer2', 'Attack'],
  ['ai_applayer2', 'Approach'],
  ['ai_queue1', 'Retaliation'],
  ['ai_queue2', 'Damage'],
  ['ai_queue3', 'Death'],
  ['ai_spawn', 'Spawn'],
  ['ai_timer', 'Timer'],
  ['ai_despawn', 'Despawn'],
  ['opnpc2', 'Player operation'],
  ['apnpc2', 'Player approach'],
])
export function combatLinks(handlers: NpcHandler[], symbol: string, category?: string, op2?: string) {
  const triggers = new Set([
    ...roles.keys(),
    ...handlers.filter((h) => h.trigger.startsWith('ai_queue')).map((h) => h.trigger),
  ])
  return [...triggers].flatMap((trigger) =>
    !op2 && !trigger.startsWith('ai_') ? [] : handlerLinks(handlers, trigger, symbol, category),
  )
}
