import { sourceDefinitions, type Definition } from './definitions.ts'
import { record, setField } from './records.ts'
import { integer } from './legacy.ts'

export type Bounds = { x: number; y: number; width: number; height: number }
export type Component = {
  definition: Definition
  local: Bounds
  bounds: Bounds
  parent: Bounds
  clip: Bounds
  clipped: boolean
  depth: number
  hiddenBy: string[]
  stride?: { x: number; y: number }
}
export type InterfaceLayout = { root: Bounds; components: Component[]; warnings: string[] }
const fields = ['x', 'y', 'width', 'height'] as const

function intersect(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

export function interfaceLayout(text: string, file: string): InterfaceLayout {
  const definitions = sourceDefinitions.read(text, file, new Map())
  const warnings: string[] = []
  const components: Component[] = []
  const rootDef = sourceDefinitions.read('[root]\n' + text.split('[', 1)[0], file, new Map())[0]
  const root: Bounds = {
    x: 0,
    y: 0,
    width: Number(rootDef.fields.width ?? 512),
    height: Number(rootDef.fields.height ?? 334),
  }
  for (const k of ['width', 'height'] as const) {
    if (!Number.isInteger(root[k]) || root[k] < 1 || root[k] > 65535) {
      warnings.push('Invalid root ' + k)
      root[k] = k === 'width' ? 512 : 334
    }
  }
  const children = new Map<string, Definition[]>()
  const byName = new Map<string, Definition>()
  for (const d of definitions) {
    if (byName.has(d.symbol)) warnings.push('Duplicate component ' + d.symbol)
    byName.set(d.symbol, d)
    const layer = d.fields.layer ?? ''
    if (!children.has(layer)) children.set(layer, [])
    children.get(layer)!.push(d)
  }
  const visited = new Set<Definition>()
  function add(d: Definition, parent: Bounds, clip: Bounds, depth: number, hidden: string[] = []) {
    if (visited.has(d)) return
    visited.add(d)
    const local: Bounds = { x: 0, y: 0, width: 1, height: 1 }
    for (const k of fields) {
      const offset = k === 'x' || k === 'y'
      const raw = d.fields[k] ?? (offset ? '0' : '')
      const n = Number(raw)
      if (!/^-?\d+$/.test(raw) || n < (offset ? -32768 : 1) || n > (offset ? 32767 : 65535))
        warnings.push(d.symbol + ' · invalid ' + k)
      else local[k] = n
    }
    const bounds = { ...local, x: parent.x + local.x, y: parent.y + local.y }
    // Inventory dimensions count slots. Keep those values for source edits
    // while drawing, clipping and hit-testing in client pixels.
    let stride: Component['stride']
    if (d.fields.type === 'inv' || d.fields.type === 'invtext') {
      const text = d.fields.type === 'invtext'
      const w = text ? 115 : 32,
        h = text ? 12 : 32
      const [mx, my] = (d.fields.margin ?? '0,0').split(',').map(Number)
      if (!Number.isInteger(mx) || !Number.isInteger(my) || mx <= -w || my <= -h)
        warnings.push(d.symbol + ' · invalid slot margins')
      else {
        stride = { x: w + mx, y: h + my }
        bounds.width = w + (local.width - 1) * stride.x
        bounds.height = h + (local.height - 1) * stride.y
      }
    }
    const visible = intersect(clip, bounds)
    const hiddenBy =
      d.fields.hide === 'yes' && ['layer', 'overlay'].includes(d.fields.type) ? [...hidden, d.symbol] : hidden
    components.push({
      definition: d,
      local,
      bounds,
      parent,
      clip,
      depth,
      hiddenBy,
      stride,
      clipped: visible.width !== bounds.width || visible.height !== bounds.height,
    })
    if (depth >= 64) {
      warnings.push('Too many nested layers at ' + d.symbol)
      return
    }
    for (const child of children.get(d.symbol) ?? []) add(child, bounds, visible, depth + 1, hiddenBy)
  }
  for (const d of definitions) {
    const layer = d.fields.layer
    if (layer && !byName.has(layer)) warnings.push(d.symbol + ' · missing parent ' + layer)
    else if (layer && !['overlay', 'layer'].includes(byName.get(layer)!.fields.type))
      warnings.push(layer + ' is not a layer')
    if (!layer || !byName.has(layer)) add(d, root, root, 0)
  }
  for (const d of definitions)
    if (!visited.has(d)) {
      warnings.push('Parent cycle at ' + d.symbol)
      add(d, root, root, 0)
    }
  return { root, components, warnings }
}

export function layoutEdit(text: string, d: Definition, changes: Partial<Bounds>) {
  for (const key of fields) {
    const value = changes[key]
    if (value === undefined) continue
    const offset = key === 'x' || key === 'y'
    integer(value, offset ? -32768 : 1, offset ? 32767 : 65535, key)
    const section = record(text, d.line)
    if (section?.symbol !== d.symbol) throw Error('Component moved. Select it again.')
    const rows = section.fields.filter((f) => f.name === key)
    if (rows.length > 1) throw Error('Duplicate ' + key + ' on ' + d.symbol)
    if (Number(rows[0]?.value ?? (offset ? 0 : NaN)) === value) continue
    text = setField(text, d.line, key, String(value), rows[0])
  }
  return text
}

// Reveal the selected component's hidden layers, leaving unrelated tooltips concealed.
export function shown(c: Component, selected?: Component) {
  return c.hiddenBy.every((name) => selected?.hiddenBy.includes(name))
}

export function layoutAt(components: Component[], x: number, y: number, selected?: Component) {
  const contains = (b: Bounds) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
  return components.findLast((c) => shown(c, selected) && contains(c.clip) && contains(c.bounds))
}

// The tree is in draw order. Siblings and their children can be interleaved in source.
export function componentAtLine(components: Component[], line: number) {
  let match: Component | undefined
  for (const c of components)
    if (c.definition.line <= line && (!match || c.definition.line > match.definition.line)) match = c
  return match ?? components[0]
}

export function dragBounds(
  start: Bounds,
  dx: number,
  dy: number,
  resize: boolean,
  snap: number,
  stride?: Component['stride'],
) {
  integer(snap, 1, 64, 'Snap')
  if (resize && stride)
    return {
      width: Math.max(1, start.width + Math.round(dx / stride.x)),
      height: Math.max(1, start.height + Math.round(dy / stride.y)),
    }
  const move = (value: number, delta: number) => (delta ? Math.round((value + delta) / snap) * snap : value)
  return resize
    ? { width: Math.max(1, move(start.width, dx)), height: Math.max(1, move(start.height, dy)) }
    : { x: move(start.x, dx), y: move(start.y, dy) }
}
