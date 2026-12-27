import { sourceDefinitions, type Catalog, type Definition } from './definitions.ts'
import { resolved, type ItemIndex } from './item.ts'
import { record, setField, removeFields, type Field } from './records.ts'

export const gemTable = 'gem_cutting_table'
const required = new Map([
  ['uncut_gem', 'obj'],
  ['cut_gem', 'namedobj'],
  ['level', 'int'],
  ['experience', 'int'],
  ['skill_anim', 'seq'],
])
const optional = new Map([
  ['level_fail_name', 'string'],
  ['product_name', 'string'],
  ['success_rate', 'int,int'],
])

export function gemSchema(catalog: Catalog) {
  const tables = catalog.dbtable?.filter((d) => d.symbol === gemTable)
  if (tables?.length !== 1) return
  const columns = new Map<string, string[]>()
  const defaults = new Map<string, string>()
  for (const row of tables[0].fields.column?.split('\n') ?? []) {
    const [name, ...parts] = row.split(',')
    if (columns.has(name)) return
    columns.set(name, parts)
  }
  for (const row of tables[0].fields.default?.split('\n') ?? []) {
    const [name, ...parts] = row.split(',')
    defaults.set(name, parts.join(','))
  }
  const supported = new Set<string>()
  for (const [name, type] of [...required, ...optional]) {
    const parts = columns.get(name)
    if (parts && !parts.includes('LIST') && parts.filter((p) => p !== p.toUpperCase()).join(',') === type)
      supported.add(name)
    else if (required.has(name)) return
  }
  if (!columns.get('uncut_gem')!.includes('INDEXED') || !columns.get('uncut_gem')!.includes('REQUIRED'))
    return
  return { columns, defaults, supported }
}
type Schema = NonNullable<ReturnType<typeof gemSchema>>

export function editRecipe(
  text: string,
  line: number,
  key: string,
  value: string | undefined,
  field?: Field,
) {
  if (value === undefined) return field ? removeFields(text, [field]) : text
  return field ? setField(text, line, key, value, field) : setField(text, line, 'data', key + ',' + value)
}

function unsigned(value: string, max: number) {
  return /^(?:\d+|0x[\da-fA-F]+)$/.test(value) && Number(value) <= max ? Number(value) : NaN
}

// stat_random compares a roll of 0..255 against the sum of two separately rounded terms.
export function successRolls(level: number, rates?: number[]) {
  if (!rates) return 256
  const l = Math.min(level, 99)
  return Math.min(256, Math.floor((rates[0] * (99 - l)) / 98) + Math.floor((rates[1] * (l - 1)) / 98) + 1)
}
export function rewards(units: number) {
  return { success: units / 10, failure: Math.floor((units + 2) / 4) / 10 }
}

function inspect(fields: Field[], schema: Schema, catalog: Catalog, index: ItemIndex, others: Definition[]) {
  const settings = new Map<string, Field>()
  const issues: { key: string; message: string; value?: string }[] = []
  const error = (key: string, message: string) =>
    issues.push({ key, message, value: settings.get(key)?.value })
  for (const field of fields) {
    if (!/^\s*data\s*=/.test(field.prefix)) continue
    if (!field.prefix.includes(',')) error('data', 'Use data=column,value.')
    if (settings.has(field.name) && schema.supported.has(field.name))
      error(field.name, 'Duplicate column. Correct it in Source.')
    settings.set(field.name, field)
  }
  const get = (key: string) => resolved(settings.get(key)?.value ?? schema.defaults.get(key) ?? '', index)
  for (const [key, props] of schema.columns) {
    if ((required.has(key) || props.includes('REQUIRED')) && !settings.has(key))
      error(key, 'Required column missing.')
  }
  function asset(key: string, kind: string) {
    const value = get(key)
    const def = catalog[kind]?.find((d) => d.symbol === value && d.id >= 0)
    if (!def) error(key, kind === 'obj' ? 'Choose a packed item.' : 'Choose a packed sequence.')
    return def
  }
  const input = asset('uncut_gem', 'obj')
  const output = asset('cut_gem', 'obj')
  const animation = asset('skill_anim', 'seq')
  const conflict =
    input &&
    others.find(
      (d) =>
        d.fields.table === gemTable &&
        d.fields.uncut_gem?.split('\n').some((v) => resolved(v, index) === input.symbol),
    )
  if (conflict) error('uncut_gem', 'Already used by [' + conflict.symbol + '].')
  const level = unsigned(get('level'), 99)
  if (!(level >= 1)) error('level', 'Enter a whole Crafting level from 1 to 99.')
  const units = unsigned(get('experience'), 2000000000)
  if (!Number.isFinite(units)) error('experience', 'Enter 0–2000000000 whole XP units.')
  let rates: number[] | undefined
  if (
    schema.supported.has('success_rate') &&
    (settings.has('success_rate') || schema.defaults.has('success_rate'))
  ) {
    const value = get('success_rate')
    if (value !== 'null,null') {
      rates = value.split(',').map((v) => unsigned(v, 2147483647))
      if (rates.length !== 2 || !(rates[0] <= rates[1]))
        error('success_rate', 'Enter two whole rates from 0 to 2147483647, low first.')
    }
  }
  function name(key: string, fallback: string) {
    if (!schema.supported.has(key)) return fallback
    const value = get(key)
    const quoted = /^"[^"]*"$/.test(value)
    const decoded = quoted ? value.slice(1, -1) : value
    if ((!quoted && /[",]/.test(value)) || decoded.length > 1000)
      error(key, 'Use one name of up to 1000 characters. Quote names containing commas.')
    return !decoded || decoded === 'null' ? fallback : decoded
  }
  const product = name('product_name', output?.name || output?.symbol || '…')
  const plural = name('level_fail_name', (output?.name || output?.symbol || '…').toLowerCase() + 's')
  return { settings, issues, input, output, animation, level, units, rates, product, plural }
}

export function recipeDraft(
  original: string,
  text: string,
  file: string,
  line: number,
  catalog: Catalog,
  index: ItemIndex,
) {
  const schema = gemSchema(catalog)
  if (!schema) return
  const initial = record(original, line)
  const indexed = catalog.dbrow?.find((d) => d.file === file && d.line === line)
  if (indexed?.fields.table === gemTable && indexed.symbol !== initial?.symbol)
    return { warning: 'The selected recipe moved. Reload the project before editing.' }
  if (!initial?.fields.some((f) => f.name === 'table' && f.value === gemTable)) return
  const rows = sourceDefinitions.read(text, file, new Map())
  const matches = rows.filter((d) => d.symbol === initial.symbol)
  const row = matches[0]
  const form = row && record(text, row.line)
  if (matches.length !== 1 || row.fields.table !== gemTable || !form)
    return { warning: 'Restore the selected gem header and table in Source.' }
  // record skips inline block comments. Never insert a second value over a hidden column.
  for (const key of schema.supported) {
    const count = form.fields.filter((f) => f.name === key).length
    if (count !== (row.fields[key]?.split('\n').length ?? 0))
      return { warning: 'Move inline block comments off ' + key + ' in Source.' }
  }
  const before = original.split('\n')
  const after = text.split('\n')
  const outside =
    before.slice(0, line - 1).join('\n') !== after.slice(0, row.line - 1).join('\n') ||
    before.slice(initial.end).join('\n') !== after.slice(form.end).join('\n')
  const others = (catalog.dbrow ?? []).filter((d) => d.file !== file && d.fields.table === gemTable)
  const current = inspect(form.fields, schema, catalog, index, [...others, ...rows.filter((d) => d !== row)])
  const old = current.issues.length
    ? inspect(initial.fields, schema, catalog, index, [
        ...others,
        ...sourceDefinitions.read(original, file, new Map()).filter((d) => d.line !== line),
      ]).issues
    : []
  const warning = current.issues.find((issue) => {
    const at = old.findIndex(
      (i) => i.key === issue.key && i.value === issue.value && i.message === issue.message,
    )
    if (at < 0) return true
    old.splice(at, 1)
    return false
  })
  return {
    recipe: { ...current, schema, row },
    warning: outside
      ? 'Only edit the selected gem. Restore changes outside [' + row.symbol + '].'
      : warning
        ? warning.key + ' · ' + warning.message
        : '',
  }
}
export type Recipe = NonNullable<NonNullable<ReturnType<typeof recipeDraft>>['recipe']>
