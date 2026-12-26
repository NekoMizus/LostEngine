export type NpcHandler = { trigger: string; target: string; file: string; line: number }

export function npcHandlers(text: string, file: string) {
  const handlers: NpcHandler[] = []
  // Preserve line numbers and ignore comment markers inside RuneScript strings.
  const clean = text.replace(/"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (part) =>
    part.startsWith('"') ? part : part.replace(/[^\n]/g, ' '),
  )
  clean.split('\n').forEach((row, i) => {
    const m =
      /^\s*\[\s*([oa]pnpc[1-5]|ai_(?:[oa]pplayer2|queue\d+|spawn|despawn|timer))\s*,\s*([^\s\]]+)\s*\]/.exec(
        row,
      )
    if (m) handlers.push({ trigger: m[1], target: m[2], file, line: i + 1 })
  })
  return handlers
}

export function actionLinks(handlers: NpcHandler[], slot: string, symbol: string, category?: string) {
  return ['opnpc', 'apnpc'].flatMap((prefix) =>
    handlerLinks(handlers, prefix + slot.slice(2), symbol, category),
  )
}

export function handlerLinks(handlers: NpcHandler[], trigger: string, symbol: string, category?: string) {
  const targets = [symbol, category && '_' + category, '_']
  for (const [index, target] of targets.entries()) {
    if (!target || (target === '_' && index !== 2)) continue
    const matches = handlers.filter((h) => h.trigger === trigger && h.target === target)
    if (matches.length) return matches.map((h) => ({ ...h, scope: ['NPC', 'Category', 'Global'][index] }))
  }
  return []
}

export const stats = ['hitpoints', 'attack', 'strength', 'defence', 'magic', 'ranged']
const limits = new Map([
  ['respawnrate', 12000],
  ['attackrange', 32767],
  ['size', 5],
])
export function npcNumberError(key: string, value: string) {
  if (key === 'vislevel' || /^recol\d+[sd]$/.test(key)) {
    if (key === 'vislevel' && value === 'hide') return
    if (!/^(?:-?\d+|0x[\da-fA-F]+)$/.test(value))
      return key === 'vislevel' ? 'Enter a visible level or hide.' : key + ' needs a color number.'
    return
  }
  const max = stats.includes(key) ? 5000 : limits.get(key)
  if (max === undefined) return
  if (!/^(?:\d+|0x[\da-fA-F]+)$/.test(value) || Number(value) > max)
    return key + ' must be a whole number from 0 to ' + max + '.'
}
