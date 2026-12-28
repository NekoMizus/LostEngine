import { record, removeFields, setField, type Field } from './records.ts'

export type ItemIndex = {
  constants: Map<string, string>
  symbols: Map<string, Set<string>>
  params: Map<string, string>
}
export const slots = [
  'hat',
  'back',
  'front',
  'righthand',
  'torso',
  'lefthand',
  'arms',
  'legs',
  'head',
  'hands',
  'feet',
  'jaw',
  'ring',
  'quiver',
]
export const wear = ['manwear', 'manwear2', 'manwear3', 'womanwear', 'womanwear2', 'womanwear3']
export const heads = ['manhead', 'manhead2', 'womanhead', 'womanhead2']
export const models = ['model', ...wear, ...heads]
export const flags = ['stackable', 'members', 'tradeable']
export const bonuses = [
  'stabattack',
  'slashattack',
  'crushattack',
  'magicattack',
  'rangeattack',
  'stabdefence',
  'slashdefence',
  'crushdefence',
  'magicdefence',
  'rangedefence',
  'strengthbonus',
  'attackbonus',
  'prayerbonus',
  'rangebonus',
  'attackrange',
  'attackrate',
]
export const positions = ['wearpos', 'wearpos2', 'wearpos3']
export const framing = ['2dzoom', '2dxan', '2dyan', '2dzan', '2dxof', '2dyof']
export function frameItem(text: string, line: number, updates: Record<string, string | undefined>) {
  for (const key of framing) {
    if (!Object.hasOwn(updates, key)) continue
    const current = record(text, line)!.fields.findLast((f) => f.name === key)
    const value = updates[key]
    if (value === current?.value) continue
    text = value === undefined ? removeFields(text, [current!]) : setField(text, line, key, value, current)
  }
  return text
}
export function hasOffset(key: string) {
  return key === 'manwear' || key === 'womanwear'
}
export function splitPair(value: string) {
  const comma = value.indexOf(',')
  return comma === -1 ? [value, ''] : [value.slice(0, comma), value.slice(comma + 1)]
}
export function resolved(value: string, index: ItemIndex) {
  return value.replace(/\^([^, ]+)/g, (raw, key) => index.constants.get(key) ?? raw)
}
const bool = /^(yes|no|true|false|1|0)$/
function integer(s: string, min = -2147483648, max = 2147483647) {
  return /^(-?\d+|0x[\da-fA-F]+)$/.test(s) && Number(s) >= min && Number(s) <= max
}
const npcStats = new Set(['hitpoints', 'attack', 'strength', 'defence', 'magic', 'ranged'])
const playerStats = new Set([
  ...npcStats,
  'prayer',
  'cooking',
  'woodcutting',
  'fletching',
  'fishing',
  'firemaking',
  'crafting',
  'smithing',
  'mining',
  'herblore',
  'agility',
  'thieving',
  'slayer',
  'farming',
  'runecraft',
])
export function paramError(value: string, index: ItemIndex) {
  if (!value.includes(',')) return 'Use parameter,value.'
  const [name, v] = splitPair(value)
  const type = index.params.get(name)
  if (!type) return 'Unknown parameter · ' + name
  if (v === 'null') return
  if (type === 'int') return integer(v) ? undefined : name + ' needs a whole number.'
  if (type === 'string') return v.length <= 1000 ? undefined : 'Maximum 1000 characters.'
  if (type === 'boolean') return bool.test(v) ? undefined : 'Enter yes, no, true, false, 1 or 0.'
  if (type === 'coord') {
    const parts = v.split('_')
    if (parts.length !== 5 || parts.some((n, i) => !integer(n, 0, [3, 255, 255, 63, 63][i])))
      return 'Invalid coordinate.'
    return
  }
  const kind = type === 'namedobj' ? 'obj' : type === 'component' ? 'interface' : type
  const symbols = kind === 'stat' ? playerStats : kind === 'npc_stat' ? npcStats : index.symbols.get(kind)
  if (!symbols?.has(v) || (type === 'interface' && v.includes(':'))) return 'Unknown ' + type + ' · ' + v
}

const units = new Map([
  ['kg', 1000],
  ['g', 1],
  ['oz', 28.3495],
  ['lb', 453.592],
])
export function weightInGrams(v: string) {
  const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+))(kg|g|oz|lb)$/.exec(v)
  if (match) return Number(match[1]) * units.get(match[2])!
}
export function weightError(v: string) {
  const grams = weightInGrams(v)
  if (grams === undefined) return 'Include a number and g, kg, oz or lb.'
  if (grams < -32768 || grams > 32767) return 'Weight must fit -32768 to 32767 grams.'
}
function valueError(key: string, v: string, index: ItemIndex) {
  if (key === 'param') return paramError(v, index)
  if (models.includes(key)) {
    const [name, offset] = splitPair(v)
    if (!index.symbols.get('model')?.has(hasOffset(key) ? name : v))
      return 'Missing model · ' + (v || 'choose a symbol')
    if (hasOffset(key) && !integer(offset, -128, 127)) return 'Enter a model and offset from -128 to 127.'
  } else if (positions.includes(key)) {
    if (!slots.includes(v)) return 'Unknown equipment slot · ' + v
  } else if (key === 'weight') {
    return weightError(v)
  } else if (key.startsWith('recol')) {
    if (!/^recol[1-9][sd]$/.test(key) || !integer(v, 0, 32767))
      return 'Use recol1s/d through recol9s/d and colors 0–32767.'
  } else if (flags.includes(key)) {
    if (!bool.test(v)) return 'Enter yes, no, true, false, 1 or 0.'
  } else if (key === 'cost') {
    if (!integer(v)) return 'Enter a signed 32-bit integer.'
  } else if (framing.includes(key) || ['resizex', 'resizey', 'resizez', 'respawnrate'].includes(key)) {
    if (key.endsWith('an') && !integer(v, 0, 2047)) return 'Use a 2D angle from 0 to 2047.'
    if (!integer(v, key.endsWith('of') ? -32768 : 0, 65535)) return 'Enter a valid 16-bit number.'
  } else if (['team', 'ambient', 'contrast'].includes(key)) {
    if (!(key === 'team' ? integer(v, 0, 255) : integer(v, -128, 127))) return 'Enter a valid byte.'
  } else if (/^i?op/.test(key) || key === 'name' || key === 'desc') {
    if (!/^(i?op[1-5]|name|desc)$/.test(key)) return 'Choose an action from 1 to 5.'
    if (v.length > 1000) return 'Maximum 1000 characters.'
  } else if (key === 'code10' && !index.symbols.get('seq')?.has(v)) return 'Unknown sequence · ' + v
  else if (key === 'dummyitem' && !['graphic_only', 'inv_only'].includes(v))
    return 'Use graphic_only or inv_only.'
  else if (key.startsWith('count')) {
    const [name, n] = splitPair(v)
    if (!/^count([1-9]|10)$/.test(key) || !index.symbols.get('obj')?.has(name) || !integer(n, 1, 65535))
      return 'Use an item symbol and a count of 1–65535.'
  } else if (['certlink', 'certtemplate'].includes(key) && !index.symbols.get('obj')?.has(v))
    return 'Unknown item · ' + v
}

export type ItemIssue = { field: Field; message: string; inherited: boolean }
export function itemIssues(fields: Field[], index: ItemIndex, baseline: Field[] = []): ItemIssue[] {
  const errors: ItemIssue[] = []
  const keys = new Set<string>(),
    occupied = new Set<string>()
  let count = 0
  for (const field of fields) {
    const key = field.name,
      v = resolved(field.value, index)
    let message = valueError(key, v, index)
    if (positions.includes(key)) {
      if (keys.has(key) || occupied.has(v)) message = 'Duplicate equipment slot · ' + v
      occupied.add(v)
    }
    if (key === 'param' && ++count > 255) message = 'At most 255 parameters.'
    if (/^recol[1-9][sd]$/.test(key)) {
      const prefix = key.slice(0, -1),
        n = Number(key[5])
      if (keys.has(key)) message = 'Repeated recolor row.'
      else if (!fields.some((f) => f.name === prefix + (key.endsWith('s') ? 'd' : 's')))
        message = 'Complete both recolor values.'
      else if (n > 1 && !fields.some((f) => f.name === 'recol' + (n - 1) + 's'))
        message = 'Missing previous recolor pair.'
    }
    if ([...wear, ...heads, ...positions].includes(key) && /[23]$/.test(key)) {
      const previous = key.slice(0, -1) + (key.endsWith('3') ? '2' : '')
      if (!fields.some((f) => f.name === previous)) message = 'Requires ' + previous + '.'
    }
    if (key === 'iop2' && /^(wear|equip|wield)$/i.test(v) && !fields.some((f) => f.name === 'wearpos'))
      message = 'Choose a primary equipment slot.'
    if (message) errors.push({ field, message, inherited: false })
    keys.add(key)
  }
  // Match by occurrence, so duplicating an already invalid row still blocks review.
  if (baseline.length) {
    const existing = itemIssues(baseline, index)
    for (const e of errors) {
      const i = existing.findIndex(
        (old) =>
          old.field.name === e.field.name && old.field.value === e.field.value && old.message === e.message,
      )
      if (i >= 0) {
        existing.splice(i, 1)
        e.inherited = true
      }
    }
  }
  return errors
}

export function itemChanges(original: Field[], draft: Field[]) {
  function values(rows: Field[]) {
    const map = new Map<string, string>()
    for (const f of rows) {
      const [key, value] = f.name === 'param' ? splitPair(f.value) : [f.name, f.value]
      const label = f.name === 'param' ? 'param ' + key : key
      let name = label
      for (let i = 2; map.has(name); i++) name = label + ' #' + i
      map.set(name, value)
    }
    return map
  }
  const before = values(original),
    after = values(draft)
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((key) => before.get(key) !== after.get(key))
    .map((key) => ({ key, before: before.get(key), after: after.get(key) }))
}
