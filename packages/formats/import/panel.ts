import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import type { Fields } from './config.ts'

export type Component = { name: string; fields: Fields }
// Decode only complete static panels. Never execute cached scripts.
export function panel(bytes: Buffer, fonts: Map<number, string>): Fields {
  const r = new R(bytes),
    type = r.u8()
  check(type !== 255, 'Scripted interface format')
  const button = r.u8(),
    code = r.u16()
  const x = r.short(),
    y = r.short(),
    width = r.u16(),
    height = r.u16(),
    trans = r.u8(),
    parent = r.u16(),
    hover = r.u16()
  check(!button && !code && hover === 65535, 'Interactive or client-bound component')
  check(!r.u8() && !r.u8(), 'Client expressions')
  const f: Fields = {
    type: ['layer', '', '', 'rect', 'text', 'graphic', 'model'][type],
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
    trans: String(trans),
  }
  if (parent !== 65535) f.layer = 'com_' + parent
  if (type === 0) {
    f.scroll = String(r.u16())
    if (r.u8()) f.hide = 'yes'
  } else if (type === 3 || type === 4) {
    if (type === 3) {
      if (r.u8()) f.fill = 'yes'
    } else {
      const align = r.u8(),
        vertical = r.u8(),
        spacing = r.u8(),
        font = fonts.get(r.u16())
      check(align <= 1 && vertical === 0 && !spacing && font, 'Different font or text layout')
      if (align) f.center = 'yes'
      f.font = font
      if (r.u8()) f.shadowed = 'yes'
      for (const k of ['text', 'activetext']) {
        const v = r.str()
        check(!/[\r\n\[\]<>]/.test(v) && !v.includes('//') && v.trim() === v, 'Unsupported text markup')
        if (v) f[k] = v
      }
    }
    for (const k of ['colour', 'activecolour', 'overcolour', 'activeovercolour']) f[k] = String(r.i32())
  } else if (type === 5) {
    for (const k of ['graphic', 'activegraphic']) {
      const n = r.i32()
      if (n === -1) continue
      f[k] = String(n) + ',0'
    }
  } else if (type === 6) {
    for (const k of ['model', 'activemodel', 'anim', 'activeanim']) {
      const n = r.u16()
      if (n === 65535) continue
      f[k] = String(n)
    }
    for (const k of ['zoom', 'xan', 'yan']) f[k] = String(r.u16())
  } else throw Error('Inventory widget or unknown component type ' + type)
  r.end()
  return f
}

// Legacy interfaces share a single stream. Walk even non-static controls to
// retain record boundaries, withholding the entire panel if any are present.
export function legacyPanels(data: Buffer) {
  const r = new R(data)
  const limit = r.u16()
  const panels = new Map<number, { components: Component[]; error?: string }>()
  const parents = new Map<number, { id: number; x: number; y: number }>()
  const text = () => {
    const end = data.indexOf(10, r.pos)
    check(end >= 0, 'Unterminated interface string')
    const v = data.toString('latin1', r.pos, end)
    r.pos = end + 1
    return v
  }
  const optional = () => {
    const high = r.u8()
    return high ? (high - 1) * 256 + r.u8() : -1
  }
  let root = -1
  while (r.pos < data.length) {
    let id = r.u16()
    if (id === 65535) {
      root = r.u16()
      id = r.u16()
    }
    check(root >= 0 && id < limit, 'Bad widget ID')
    const p = panels.get(root) ?? { components: [] }
    panels.set(root, p)
    const type = r.u8(),
      button = r.u8(),
      code = r.u16()
    const f: Fields = {
      type: ['layer', 'unused', 'inv', 'rect', 'text', 'graphic', 'model', 'invtext'][type],
      width: String(r.u16()),
      height: String(r.u16()),
      trans: String(r.u8()),
    }
    check(f.type, 'Unknown interface layout')
    const hover = optional(),
      comparisons = r.u8()
    r.bytes(3 * comparisons)
    const scripts = r.u8()
    for (let i = 0; i < scripts; i++) r.bytes(r.u16() * 2)
    if (button || code || scripts || comparisons || hover !== -1 || [1, 2, 7].includes(type))
      p.error = 'Interactive or client-bound component'
    if (type === 0) {
      f.scroll = String(r.u16())
      if (r.u8()) f.hide = 'yes'
      for (let i = r.u16(); i; i--) parents.set(r.u16(), { id, x: r.short(), y: r.short() })
    }
    if (type === 1) r.bytes(3)
    if (type === 2) {
      r.bytes(6)
      for (let j = 0; j < 20; j++)
        if (r.u8()) {
          r.bytes(4)
          text()
        }
      for (let j = 0; j < 5; j++) text()
    }
    if (type === 3 && r.u8()) f.fill = 'yes'
    if (type === 1 || type === 4 || type === 7) {
      if (r.u8()) f.center = 'yes'
      f.font = ['p11_full', 'p12_full', 'b12_full', 'q8_full'][r.u8()] ?? ''
      if (r.u8()) f.shadowed = 'yes'
    }
    if (type === 4) {
      f.text = text()
      f.activetext = text()
    }
    if ([1, 3, 4, 7].includes(type)) f.colour = String(r.i32())
    if (type === 3 || type === 4)
      for (const key of ['activecolour', 'overcolour', 'activeovercolour']) f[key] = String(r.i32())
    if (type === 5) {
      const graphic = text(),
        active = text()
      if (graphic) f.graphic = graphic
      if (active) f.activegraphic = active
    }
    if (type === 6) {
      for (const field of ['model', 'activemodel', 'anim', 'activeanim']) {
        const n = optional()
        if (n !== -1) f[field] = String(n)
      }
      for (const field of ['zoom', 'xan', 'yan']) f[field] = String(r.u16())
    }
    if (type === 7) {
      r.bytes(5)
      for (let j = 0; j < 5; j++) text()
    }
    if (button === 2 || type === 2) {
      text()
      text()
      r.u16()
    }
    if ([1, 4, 5, 6].includes(button)) text()
    if (id !== root) p.components.push({ name: 'com_' + id, fields: f })
    else if (type !== 0 || +f.width !== 512 || +f.height !== 334 || f.hide) p.error = 'Custom interface root'
  }
  for (const [root, p] of panels)
    for (const component of p.components) {
      const parent = parents.get(Number(component.name.slice(4)))
      if (!parent) {
        p.error = 'Missing interface parent'
        continue
      }
      if (parent.id !== root) component.fields.layer = 'com_' + parent.id
      component.fields.x = String(parent.x)
      component.fields.y = String(parent.y)
    }
  return panels
}
