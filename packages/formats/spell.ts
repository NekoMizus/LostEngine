import { sourceDefinitions, type Catalog, type Definition } from './definitions.ts'
import { resolved, type ItemIndex } from './item.ts'
import { fieldUpdate, record, type Field } from './records.ts'

const types = {
  anim: 'seq',
  staffanim: 'seq',
  spotanim_origin: 'spotanim',
  spotanim_proj: 'spotanim',
  spotanim_target: 'spotanim',
  sound_success: 'synth',
  sound_fail: 'synth',
}
export type Phase = keyof typeof types
const phases = Object.keys(types) as Phase[]
const table = 'magic_spell_table'
const int = [-2147483648, 2147483647] as const
const byte = [0, 255] as const
const projectileArgs = [
  ['Start height', '×4 units', ...byte],
  ['End height', '×4 units', ...byte],
  ['Launch delay', 'cycles', 0, 65535],
  ['Angle', '1/256 turn', ...byte],
  ['Base flight', 'cycles', ...int],
  ['Start offset', 'units', ...byte],
  ['Range step', 'cycles/tile', ...int],
] as const
const target = [['Impact height', 'units', -32768, 32767]] as const
export function parameters(key: Phase) {
  if (key === 'spotanim_proj') return projectileArgs
  if (key === 'spotanim_target') return target
  return [] as const
}

function compatible(catalog: Catalog) {
  const tables = catalog.dbtable?.filter((d) => d.symbol === table)
  if (tables?.length !== 1) return false
  const columns = tables[0].fields.column?.split('\n') ?? []
  const matches = (key: string, signature: string) => {
    const rows = columns.filter((c) => c.split(',')[0] === key)
    return rows.length === 1 && rows[0] === key + ',' + signature
  }
  return (
    matches('spell', 'int,INDEXED,REQUIRED') &&
    phases.every((k) => matches(k, types[k] + ',int'.repeat(parameters(k).length)))
  )
}

export type Effect = {
  field: Field
  kind: string
  values: string[]
  asset?: Definition
  numbers: number[]
  errors: string[]
}
export type Spell = { row: Definition; effects: Partial<Record<Phase, Effect>>; npc: boolean }
function inspect(row: Definition, text: string, catalog: Catalog, index: ItemIndex) {
  const form = record(text, row.line)
  const effects: Spell['effects'] = {}
  if (
    !form ||
    form.fields.some((f) => f.name === 'data') ||
    row.fields.table !== table ||
    !row.fields.spell ||
    row.fields.spell.includes('\n') ||
    ['convertobj', 'tele_coord', 'loc_type'].some((k) => Object.hasOwn(row.fields, k))
  )
    return
  for (const key of phases) {
    const fields = form.fields.filter((f) => f.name.trim() === key)
    if (
      !fields.length &&
      !Object.hasOwn(row.fields, key) &&
      !['anim', 'spotanim_target', 'sound_success'].includes(key)
    )
      continue
    const field = fields[0]
    if (
      fields.length !== 1 ||
      !/^\s*data\s*=/.test(field.prefix) ||
      row.fields[key] !== field.value ||
      field.value.includes('"')
    )
      return
    const values = field.value.split(',').map((v) => v.trim())
    const args = parameters(key)
    if (values.length !== 1 + args.length) return
    const kind = types[key]
    const symbol = resolved(values[0], index)
    const matches = catalog[kind]?.filter((d) => d.symbol === symbol)
    const asset = matches?.length === 1 ? matches[0] : undefined
    const errors: string[] = []
    if (!asset || asset.id < 0) errors.push('Unknown or unpacked ' + kind + ' · ' + symbol)
    else if (kind === 'synth' && !asset.fields.path) errors.push('Missing sound file · ' + symbol)
    const numbers = args.map(([label, , min, max], i) => {
      const raw = resolved(values[i + 1], index)
      const n = Number(raw)
      if (!/^(-?\d+|0x[\da-fA-F]+)$/.test(raw) || n < min || n > max) {
        errors.push(label + ' must be an integer from ' + min + ' to ' + max + ' · ' + raw)
        return NaN
      }
      return n
    })
    effects[key] = { field, kind, values, asset, numbers, errors }
  }
  return { effects, row, npc: !row.fields.spellcom }
}

export function spellDraft(
  original: string,
  text: string,
  file: string,
  line: number,
  catalog: Catalog,
  index: ItemIndex,
): { line?: number; spell?: Spell; reason?: string; warning?: string } | undefined {
  const read = (value: string) => sourceDefinitions.read(value, file, new Map())
  const initial = read(original).find((d) => d.line === line)
  if (initial?.fields.table !== table || !phases.some((k) => Object.hasOwn(initial.fields, k))) return
  const indexed = catalog.spell?.filter(
    (d) => (d.file === file && d.line === line) || d.symbol === initial.symbol,
  )
  if (
    indexed &&
    (indexed.length !== 1 ||
      indexed[0].symbol !== initial.symbol ||
      indexed[0].file !== file ||
      indexed[0].line !== line)
  )
    return { reason: 'Spell source changed. Reload the project to refresh the selected row.' }
  const rows = read(text).filter((d) => d.symbol === initial.symbol)
  const row = rows[0]
  if (rows.length !== 1 || row.fields.table !== table)
    return {
      reason: 'Restore a unique spell header and table in Source.',
      warning: 'The selected spell is missing or ambiguous.',
    }
  if (!compatible(catalog))
    return { line: row.line, reason: 'Unsupported magic spell table. Use Source to inspect its columns.' }
  const spell = inspect(row, text, catalog, index)
  const before = inspect(initial, original, catalog, index)
  if (!spell)
    return {
      line: row.line,
      reason: 'Unsupported, missing or repeated effect tuple. Check the spell in Source.',
      warning: before ? 'Restore the combat spell tuples in Source.' : undefined,
    }
  for (const key of phases) {
    const problem = spell.effects[key]?.errors.find((e) => !before?.effects[key]?.errors.includes(e))
    if (problem) return { line: row.line, spell, warning: problem }
  }
  return { line: row.line, spell }
}

// Retain the exact separators, whitespace and spelling of every other argument.
export function editEffect(text: string, effect: Effect, i: number, value: string) {
  const { field } = effect
  const parts = field.value.split(',')
  if (!/^[\w^-]*$/.test(value) || !Object.hasOwn(parts, i)) throw Error('Enter a single symbol or integer.')
  if (text.split('\n')[field.line] !== field.prefix + field.value + field.suffix)
    throw Error('Spell row changed.')
  parts[i] = parts[i].replace(/^(\s*).*?(\s*)$/, (_, left, right) => left + value + right)
  return fieldUpdate(text, field, parts.join(','))
}

export type Point = { x: number; z: number }
export function spellFlight(from: Point, to: Point, projectile?: number[], npc = false) {
  const dx = to.x - from.x,
    dz = to.z - from.z
  const range = Math.max(Math.abs(dx), Math.abs(dz))
  if (!projectile) return { range, impact: npc ? 64 : 0 }
  const [start, end, delay, angle, base, offset, step] = projectile
  const flight = base + range * step
  const impact = delay + flight
  if (
    !range ||
    !projectile.every(Number.isInteger) ||
    !Number.isInteger(impact) ||
    flight < 0 ||
    impact > 65535 ||
    [64, 192].includes(angle)
  )
    return { range, impact: 0, warning: 'Unsupported projectile timing or angle at this range.' }
  const distance = Math.hypot(dx, dz)
  const initial = offset / 128
  // ClientProj advances once on both the launch and impact cycles.
  const dt = flight + 1
  const speed = (distance - initial) / dt
  const vy = Math.abs(speed) * Math.tan((angle * Math.PI) / 128)
  const correction = ((end - start) / 32 - vy * dt) / (dt * dt)
  function position(cycle: number) {
    const t = cycle - delay + 1
    if (t < 1 || t > dt) return
    const k = (initial + speed * t) / distance
    return {
      x: from.x + dx * k,
      z: from.z + dz * k,
      y: start / 32 + t * (vy + correction * t),
      pitch: Math.atan2(vy + 2 * correction * t, Math.abs(speed)),
    }
  }
  return { range, impact, delay, position }
}
