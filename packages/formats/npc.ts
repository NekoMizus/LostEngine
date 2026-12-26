import { fieldUpdate, record, type Field } from './records.ts'

export type NpcHandler = { trigger: string; target: string; file: string; line: number }

export function npcHandlers(text: string, file: string) {
  const handlers: NpcHandler[] = []
  // Preserve line numbers and ignore comment markers inside RuneScript strings.
  const clean = text.replace(/"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (part) =>
    part.startsWith('"') ? part : part.replace(/[^\n]/g, ' '),
  )
  clean.split('\n').forEach((row, i) => {
    const m = /^\s*\[\s*([oa]pnpc[1-5])\s*,\s*([^\s\]]+)\s*\]/.exec(row)
    if (m) handlers.push({ trigger: m[1], target: m[2], file, line: i + 1 })
  })
  return handlers
}

export function actionLinks(handlers: NpcHandler[], slot: string, symbol: string, category?: string) {
  const targets = [symbol, category && '_' + category, '_']
  return ['opnpc', 'apnpc'].flatMap((prefix) => {
    const trigger = prefix + slot.slice(2)
    for (const [index, target] of targets.entries()) {
      if (!target || (target === '_' && index !== 2)) continue
      const matches = handlers.filter((h) => h.trigger === trigger && h.target === target)
      if (matches.length) return matches.map((h) => ({ ...h, scope: ['NPC', 'Category', 'Global'][index] }))
    }
    return []
  })
}

export const stats = ['hitpoints', 'attack', 'strength', 'defence', 'magic', 'ranged']
export function npcNumberError(key: string, value: string) {
  if (key === 'vislevel' || /^recol\d+[sd]$/.test(key)) {
    if (key === 'vislevel' && value === 'hide') return
    if (!/^(?:-?\d+|0x[\da-fA-F]+)$/.test(value))
      return key === 'vislevel' ? 'Enter a visible level or hide.' : key + ' needs a color number.'
    return
  }
  const max = stats.includes(key) ? 5000 : key === 'respawnrate' ? 12000 : key === 'size' ? 5 : undefined
  if (max === undefined) return
  if (!/^(?:\d+|0x[\da-fA-F]+)$/.test(value) || Number(value) > max)
    return key + ' must be a whole number from 0 to ' + max + '.'
}

export function npcFields(text: string, line: number, key: string, value: string, field?: Field) {
  if (field) return fieldUpdate(text, field, value)
  if (/[\r\n]/.test(value)) throw Error('Enter one value per line')
  const rows = text.split('\n')
  const end = record(text, line)!.end
  const cr = text.includes('\r\n') ? '\r' : ''
  let index = end
  while (index > line && !rows[index - 1].trim()) index--
  if (index === rows.length) rows[index - 1] += cr
  rows.splice(index, 0, key + '=' + value + (index === rows.length ? '' : cr))
  return rows.join('\n')
}

export function removeNpcFields(text: string, fields: Field[]) {
  const rows = text.split('\n')
  for (const field of [...fields].sort((a, b) => b.line - a.line)) {
    if (field.suffix.includes('//'))
      rows[field.line] = field.prefix.match(/^\s*/)![0] + field.suffix.trimStart()
    else {
      rows.splice(field.line, 1)
      if (field.line === rows.length) rows[field.line - 1] = rows[field.line - 1].replace(/\r$/, '')
    }
  }
  return rows.join('\n')
}
