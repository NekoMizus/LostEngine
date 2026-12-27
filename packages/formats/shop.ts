import type { Definition } from './definitions.ts'
import { resolved, type ItemIndex, type ItemIssue } from './item.ts'
import type { Field } from './records.ts'

export type ShopIndex = { objects: Map<string, number>; scripts: ShopScript[] }
export type ShopScript = {
  file: string
  line: number
  name: string
  inventory?: string
  npc?: string
  rates?: string[]
}
const flags = ['restock', 'stackall', 'allstock']
export function stocked(fields: Definition['fields']) {
  return Object.keys(fields).some((k) => k.startsWith('stock')) || /^(yes|1|true)$/.test(fields.restock)
}

function unsigned(value: string, max: number) {
  return /^(?:\d+|0x[\da-fA-F]+)$/.test(value) && Number(value) <= max
}
export function shopStock(
  fields: Field[],
  index: ItemIndex,
  objects: Map<string, number>,
  baseline?: Field[],
) {
  const settings = new Map(fields.map((f) => [f.name, f]))
  const get = (key: string, fallback: string) => resolved(settings.get(key)?.value ?? fallback, index)
  const enabled = (key: string) => /^(yes|true|1)$/.test(get(key, 'no'))
  const size = get('size', '0')
  const capacity = unsigned(size, 65535) ? Number(size) : 0
  const limit = Math.min(255, capacity)
  const scope = get('scope', 'temp')
  const issues: ItemIssue[] = []
  const seen = new Set<number>()
  function error(field: Field, message: string) {
    issues.push({ field, message, inherited: false })
  }
  const rows = fields
    .filter((f) => f.name.startsWith('stock'))
    .map((field) => {
      const slot = /^stock(\d+)$/.test(field.name) ? Number(field.name.slice(5)) : NaN
      const parts = field.value.split(',')
      const [symbol, count, rate] = parts.map((v) => resolved(v, index))
      const id = objects.get(symbol)
      if (!Number.isInteger(slot) || slot < 1 || slot > limit)
        error(
          field,
          limit ? 'Choose a slot within capacity (1–' + limit + ').' : 'Set a positive capacity for stock.',
        )
      else if (seen.has(slot)) error(field, 'Duplicate stock slot ' + slot + '.')
      seen.add(slot)
      if (parts.length > 3) error(field, 'Use item,count or item,count,rate.')
      if (id === undefined || id < 0 || id >= 65535) error(field, 'Choose an item with a valid packed ID.')
      if (!unsigned(count, 65535)) error(field, 'Count must be 0–65535.')
      if (rate !== undefined && !unsigned(rate, 2147483647))
        error(field, 'Rate must be 0–2147483647 ticks or omitted.')
      return { field, slot, symbol, count: Number(count), rate: Number(rate ?? 0) }
    })
  for (const field of fields) {
    const value = resolved(field.value, index)
    if (field.name === 'size' && !unsigned(value, 65535)) error(field, 'Capacity must be 0–65535.')
    if (field.name === 'scope' && !['shared', 'perm', 'temp'].includes(value))
      error(field, 'Use shared, perm or temp.')
    if (flags.includes(field.name) && !/^(yes|no|1|0|true|false)$/.test(value))
      error(field, 'Choose yes or no.')
  }
  if (baseline && issues.length) {
    const old = shopStock(baseline, index, objects).issues
    for (const issue of issues) {
      const at = old.findIndex(
        (e) =>
          e.message === issue.message &&
          e.field.name === issue.field.name &&
          e.field.value === issue.field.value,
      )
      if (at >= 0) {
        issue.inherited = true
        old.splice(at, 1)
      }
    }
  }
  return { rows, settings, scope, enabled, capacity, limit, issues }
}
export type Stock = ReturnType<typeof shopStock>

export function moveStock(text: string, stock: Stock, from: number, to: number) {
  if (!Number.isInteger(to) || to < 1 || to > stock.limit) throw Error('Destination outside stock range.')
  const source = stock.rows.filter((row) => row.slot === from)
  const target = stock.rows.filter((row) => row.slot === to)
  if (source.length !== 1 || target.length > 1) throw Error('Check missing or duplicate slots.')
  if (from === to) return text
  const lines = text.split('\n')
  for (const { field, slot } of [...source, ...target]) {
    lines[field.line] = lines[field.line].replace(field.name, 'stock' + (slot === from ? to : from))
  }
  return lines.join('\n')
}

export function refill(
  stock: Stock,
  count: number,
  rate: number,
  product?: { repeated: boolean; stackable: boolean },
) {
  if (stock.scope !== 'shared') return 'Only shared inventories refill on world ticks.'
  if (!stock.enabled('restock')) return 'Restocking is disabled.'
  if (!count) return 'Target count is zero. No refill.'
  if (!rate) return 'An omitted or zero rate disables automatic refill.'
  if (product?.repeated) return 'Repeated product. The engine may stack refills in another slot.'
  if (product && !product.stackable && !stock.enabled('stackall'))
    return 'Enable Stack all for predictable refills of non-stackable items.'
  const seconds = (n: number) => ((n * 6) / 10).toLocaleString('en-US') + ' s'
  return (
    'First unit within ' +
    seconds(rate) +
    ' on a world tick divisible by ' +
    rate +
    '. Full from empty in ' +
    seconds((count - 1) * rate) +
    '–' +
    seconds(count * rate) +
    '.'
  )
}

const procedures = new Set([
  'openshop',
  'openshop_activenpc',
  'price_mod',
  'adjusted_item_cost_buying',
  'adjusted_item_cost_selling',
  'calc_shop_value',
])
export function shopScripts(text: string, file: string) {
  const scripts: ShopScript[] = []
  if (!/openshop|price_mod|adjusted_item_cost|calc_shop_value/.test(text)) return scripts
  // Some trade handlers delegate to a local procedure or label (Zaff and Razmire).
  const callers = new Map<string, Set<string>>()
  const calls: { script: ShopScript; helper?: string }[] = []
  let helper: string | undefined
  let npc: string | undefined
  const clean = text.replace(/"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (part) =>
    part.replace(/[^\n]/g, ' '),
  )
  clean.split('\n').forEach((row, i) => {
    const header = /^\s*\[\s*(\w+)\s*,\s*([^\s\]]+)\s*\]/.exec(row)
    if (header) {
      helper = header[1] === 'proc' ? '~' + header[2] : header[1] === 'label' ? '@' + header[2] : undefined
      npc = /^[oa]pnpc[1-5]$/.test(header[1]) ? header[2] : undefined
      if (header[1] === 'proc' && procedures.has(header[2]))
        scripts.push({ file, line: i + 1, name: header[2] })
    }
    if (npc)
      for (const [target] of row.matchAll(/[~@]\w+/g)) {
        const names = callers.get(target) ?? new Set<string>()
        names.add(npc)
        callers.set(target, names)
      }
    for (const call of row.matchAll(/~openshop\s*\(\s*(\w+)\s*,([^\n;]*)/g)) {
      const parts = call[2]
        .split(',')
        .slice(0, 3)
        .map((v) => v.trim())
      calls.push({
        helper,
        script: { file, line: i + 1, name: 'openshop', inventory: call[1], npc, rates: parts },
      })
    }
  })
  for (const { script, helper } of calls) {
    const targets = helper && callers.get(helper)
    if (targets) for (const target of targets) scripts.push({ ...script, npc: target })
    else scripts.push(script)
  }
  return scripts
}

export function shopOwners(
  npcs: Definition[],
  params: Definition[],
  scripts: ShopScript[],
  symbol: string,
  index: ItemIndex,
) {
  const owners = []
  for (const npc of npcs) {
    if (!npc.fields.param?.includes('owned_shop')) continue
    const values = new Map<string, string>()
    for (const row of npc.fields.param.split('\n')) {
      const [key, value] = row.split(',')
      if (value) values.set(key.trim(), resolved(value.trim(), index))
    }
    if (values.get('owned_shop') !== symbol) continue
    const rates = ['shop_buy_multiplier', 'shop_sell_multiplier', 'shop_delta'].map(
      (k) => values.get(k) ?? params.find((p) => p.symbol === k)?.fields.default ?? '',
    )
    owners.push({ npc, rates, call: undefined })
  }
  for (const call of scripts)
    if (call.inventory === symbol)
      owners.push({ npc: npcs.find((n) => n.symbol === call.npc), rates: call.rates ?? [], call })
  return owners
}

// Standard revision 289 shop.rs2. RuneScript narrows each arithmetic result to int32.
export function shopPrice(cost: number, rates: string[], current: number, base: number, index: ItemIndex) {
  const values = rates.map((v) => resolved(v, index))
  if (
    values.length !== 3 ||
    !values.every((v) => /^-?\d+$/.test(v) && Number(v) === (Number(v) | 0)) ||
    !Number.isInteger(cost) ||
    !Number.isInteger(base) ||
    !Number.isInteger(current) ||
    current < 0 ||
    current > 2147483647
  )
    return
  const [buy, sell, delta] = values.map(Number)
  const diff = Math.min(1000, Math.max(-5000, ((current - base) * delta) | 0))
  const price = (multiplier: number) => {
    const result = ((Math.max(100, (multiplier - diff) | 0) * cost) / 1000) | 0
    return result < 0 ? 2000000000 : result
  }
  return { purchase: Math.max(1, price(sell)), resale: price(buy) }
}
