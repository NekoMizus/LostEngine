import { sourceDefinitions, type Catalog } from './definitions.ts'
import { resolved, type ItemIndex } from './item.ts'
import { fieldUpdate, record, type Field } from './records.ts'

// Player.getExpByLevel stores tenths. Round each increment before accumulating.
export const thresholds = [0, 0]
let points = 0
for (let level = 1; level < 99; level++) {
  points += Math.floor(level + 300 * 2 ** (level / 7))
  thresholds.push(Math.floor(points / 4) * 10)
}

const cap = 2_000_000_000
function integer(s: string, max: number) {
  return /^\d+$/.test(s) && Number(s) <= max ? Number(s) : undefined
}

export function training(start: string, target: string, rate: string) {
  const digits = /^(\d+)(?:\.(\d)?)?$/.exec(start)
  const units = digits && integer(digits[1] + (digits[2] ?? '0'), cap)
  const level = integer(target, 99)
  const hourly = Number(rate)
  if (units == null) return { error: 'Enter 0–200,000,000 XP with at most one decimal place.' }
  if (!level) return { error: 'Enter a whole target level from 1 to 99.' }
  const rateError = rate && (!/^(?:\d+\.?\d*|\.\d+)$/.test(rate) || !Number.isFinite(hourly) || hourly <= 0)
  return {
    error: rateError ? 'Enter a positive hourly rate or leave it blank.' : '',
    goal: {
      level: thresholds.findLastIndex((xp) => xp <= units),
      target: thresholds[level],
      remaining: Math.max(0, thresholds[level] - units),
      hourly: rateError || !rate ? undefined : hourly,
    },
  }
}
type Goal = NonNullable<ReturnType<typeof training>['goal']>

export function estimate(goal: Goal, level?: number, reward?: number) {
  const locked = level !== undefined && goal.level < level
  const actions = !goal.remaining
    ? 0
    : locked || level === undefined || !reward
      ? undefined
      : Math.floor((goal.remaining + reward - 1) / reward)
  const seconds = actions !== undefined && goal.hourly ? Math.ceil((actions * 3600) / goal.hourly) : undefined
  return { locked, actions, seconds: Number.isSafeInteger(seconds) ? seconds : undefined }
}

export const treeTable = 'woodcutting_trees'
export function treeSchema(catalog: Catalog) {
  const tables = catalog.dbtable?.filter((d) => d.symbol === treeTable)
  if (tables?.length !== 1) return false
  const columns = new Map<string, string[]>()
  for (const column of tables[0].fields.column?.split('\n') ?? []) {
    const [key, ...parts] = column.split(',').map((s) => s.trim())
    if (columns.has(key)) return false
    columns.set(key, parts)
  }
  const tree = columns.get('tree')
  return (
    tree?.[0] === 'loc' &&
    ['LIST', 'INDEXED', 'REQUIRED'].every((s) => tree.includes(s)) &&
    tree.length === 4 &&
    ['levelrequired', 'productexp'].every((key) => {
      const parts = columns.get(key)
      return parts?.[0] === 'int' && parts.slice(1).every((s) => s === 'REQUIRED')
    })
  )
}

export function treeMethods(catalog: Catalog, index: ItemIndex) {
  if (!treeSchema(catalog)) return []
  const categories = new Map(catalog.loc?.map((d) => [d.symbol, d.fields.category]))
  const symbols = new Set<string>()
  const duplicates = new Set<string>()
  for (const { symbol } of catalog.dbrow ?? []) {
    if (symbols.has(symbol)) duplicates.add(symbol)
    symbols.add(symbol)
  }
  return (catalog.dbrow ?? [])
    .filter((d) => d.fields.table === treeTable)
    .map((row) => {
      const trees = row.fields.tree?.split('\n').map((s) => resolved(s.trim(), index)) ?? []
      // The Legends' Quest handler awards productexp but never reads levelrequired.
      const jungle =
        trees.length > 0 &&
        trees.every((s) => ['jungle_tree', 'jungle_bush'].includes(categories.get(s) ?? ''))
      const read = (key: string, max: number) => integer(resolved(row.fields[key]?.trim() ?? '', index), max)
      return {
        row,
        trees,
        jungle,
        ambiguous: duplicates.has(row.symbol),
        level: jungle ? 0 : read('levelrequired', 99),
        reward: read('productexp', cap),
      }
    })
}
export type TreeMethod = ReturnType<typeof treeMethods>[number]
export type TreeEdits = Partial<Record<'levelrequired' | 'productexp', string>>

// Use the original source for both field identity and offsets, even while an input is empty.
export function treeDraft(original: string, method: TreeMethod, edits: TreeEdits) {
  const { row, jungle } = method
  const matches = sourceDefinitions.read(original, row.file, new Map()).filter((d) => d.symbol === row.symbol)
  const form = record(original, row.line)
  const current = matches[0]
  const stale =
    method.ambiguous ||
    matches.length !== 1 ||
    current.line !== row.line ||
    form?.symbol !== row.symbol ||
    current.fields.table !== treeTable ||
    ['tree', 'levelrequired', 'productexp'].some((k) => current.fields[k] !== row.fields[k])
  function literal(key: keyof TreeEdits): Field | undefined {
    if (stale || (jungle && key === 'levelrequired')) return
    const fields = form!.fields.filter((f) => f.name === key && /^\s*data\s*=/.test(f.prefix))
    const field = fields[0]
    if (fields.length !== 1 || field.value !== current.fields[key] || !/^\s*\d+$/.test(field.value)) return
    return { ...field, prefix: field.prefix + field.value.match(/^\s*/)![0], value: field.value.trimStart() }
  }
  let after = original
  let warning = stale ? 'Tree source changed or is ambiguous. Reload the project.' : ''
  function setting(key: keyof TreeEdits, max: number, fallback?: number) {
    const field = literal(key)
    const edit = edits[key]
    const value = field ? (edit ?? field.value) : (row.fields[key] ?? '')
    if (field && edit !== undefined && edit !== field.value) {
      if (integer(edit, max) === undefined) warning = 'Enter a whole ' + key + ' from 0 to ' + max + '.'
      else after = fieldUpdate(after, field, edit)
    }
    return { value, editable: !!field, number: field ? integer(value, max) : fallback }
  }
  const level = setting('levelrequired', 99, method.level)
  const reward = setting('productexp', cap, method.reward)
  return { level, reward, after, warning, changed: after !== original || (!!warning && !stale) }
}
