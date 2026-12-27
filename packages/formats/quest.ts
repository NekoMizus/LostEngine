import type { Catalog, Definition } from './definitions.ts'
import { actionLinks, type NpcHandler } from './npc.ts'
import { quote } from './dialogue.ts'

export const replies = {
  offer: 'Will you help me with a delivery?',
  decline: 'Maybe another time.',
  accept: 'Thank you! Bring everything to me when you are ready.',
  missing: 'You still need a few things.',
  full: 'Please make room for your reward first.',
  success: 'Just what I needed! Here is your reward.',
  complete: 'Thanks again for helping me.',
}
export type Delivery = { symbol: string; count: number }
export type QuestOptions = {
  title: string
  symbol: string
  folder: string
  npc: string
  required: Delivery[]
  reward: Delivery
  journal: boolean
  description: string
  dialogue: typeof replies
}
export type QuestStage = 0 | 1 | 2
export const stackLimit = 2147483647
const identifier = /^[a-zA-Z]\w*$/
export function questItem(d: Definition) {
  return (
    d.id >= 0 &&
    identifier.test(d.symbol) &&
    !d.symbol.startsWith('cert_') &&
    !d.fields.dummyitem &&
    [undefined, 'yes', 'no'].includes(d.fields.stackable)
  )
}
export function questNpc(d: Definition) {
  return d.id >= 0 && identifier.test(d.symbol) && d.fields.op1?.toLowerCase() === 'talk-to'
}

function plain(s: string) {
  return typeof s === 'string' && !!s.trim() && !/[^\x20-\x7e]|[<>@|]/.test(s)
}

export function questError(q: QuestOptions, catalog: Catalog, handlers: NpcHandler[]) {
  if (typeof q.title !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 '!?-]{0,19}$/.test(q.title))
    return 'Enter a short title (up to 20 characters).'
  if (typeof q.symbol !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(q.symbol))
    return 'Start the symbol with a lowercase letter. Use up to 40 lowercase letters, digits or underscores.'
  const npcs = catalog.npc?.filter((d) => d.symbol === q.npc) ?? []
  if (npcs.length !== 1 || !questNpc(npcs[0])) return 'Choose a registered NPC with Talk-to in slot 1.'
  const owner = actionLinks(handlers, 'op1', q.npc, npcs[0].fields.category)[0]
  if (owner) return owner.scope + ' handler already owns Talk-to at ' + owner.file + ':' + owner.line
  const size = Number(catalog.inv?.find((d) => d.symbol === 'inv')?.fields.size)
  if (size !== 28) return 'This quest requires the standard 28-slot inventory.'
  if (!Array.isArray(q.required) || !q.required.length || q.required.length > size)
    return 'Choose 1–28 required items.'
  const seen = new Set<string>()
  let slots = 0
  for (const entry of [...q.required, q.reward]) {
    const defs = catalog.obj?.filter((d) => d.symbol === entry?.symbol) ?? []
    if (defs.length !== 1 || !questItem(defs[0]))
      return 'Choose registered, usable inventory items for the delivery and reward.'
    const { symbol, count } = entry
    if (seen.has(symbol)) return 'Use a different item for each requirement and the reward.'
    seen.add(symbol)
    if (!Number.isInteger(count) || count <= 0 || count > stackLimit)
      return 'Enter a positive whole quantity up to ' + stackLimit + '.'
    slots += defs[0].fields.stackable === 'yes' ? 1 : count
  }
  if (slots > size) return 'The delivery and reward must fit together in 28 slots.'
  if (typeof q.journal !== 'boolean' || (q.journal && (!plain(q.description) || q.description.length > 300)))
    return 'Enter a plain journal description (1–300 characters).'
  for (const key of Object.keys(replies) as (keyof typeof replies)[]) {
    const s = q.dialogue?.[key]
    if (!plain(s) || s.length > 200) return 'Enter plain text for ' + key + ' (1–200 characters, no markup).'
  }
  return ''
}

export function handIn(
  q: QuestOptions,
  stage: QuestStage,
  held: number[],
  space: number,
  rewardHeld: number,
  stackable: boolean,
) {
  if (stage !== 1) return stage === 2 ? 'complete' : 'offer'
  if (q.required.some((item, i) => !(held[i] >= item.count))) return 'missing'
  if (
    stackable
      ? rewardHeld + q.reward.count > stackLimit || (!rewardHeld && space < 1)
      : space < q.reward.count
  )
    return 'full'
  return 'success'
}
// Catalog names are user-editable too. Keep markup and long descriptions out of generated literals.
export function questText(q: QuestOptions, catalog: Catalog) {
  function name(kind: string, symbol: string) {
    const text = catalog[kind]?.find((d) => d.symbol === symbol)?.name
    return text && plain(text) && text.length <= 40 ? text : symbol.replaceAll('_', ' ')
  }
  const describe = (item: Delivery) => item.count + ' x ' + name('obj', item.symbol)
  const required = q.required.map(describe)
  const reminder = q.journal ? '' : '|Please bring me:|' + required.join('|')
  return {
    npc: name('npc', q.npc),
    required,
    reward: describe(q.reward),
    dialogue: { ...q.dialogue, accept: q.dialogue.accept + reminder, missing: q.dialogue.missing + reminder },
  }
}

export function questScript(q: QuestOptions, catalog: Catalog) {
  const text = questText(q, catalog)
  const v = '%quest_' + q.symbol
  const component = 'questlist:quest_' + q.symbol
  const chat = (key: keyof typeof replies) => '~chatnpc(' + quote('<p,neutral>' + text.dialogue[key]) + ');'
  const lines = [
    '[opnpc1,' + q.npc + ']',
    'if (' + v + ' = 0) {',
    '    ' + chat('offer'),
    '    def_int $choice = ~p_choice2("Yes, I will help.", 1, "No, thanks.", 2);',
    '    if ($choice = 1 & ' + v + ' = 0) {',
    '        ' + v + ' = 1;',
  ]
  const progress = '~send_quest_progress(' + component + ', ' + v + ', 2);'
  if (q.journal) lines.push('        ' + progress)
  lines.push(
    '        ' + chat('accept'),
    '    } else {',
    '        ' + chat('decline'),
    '    }',
    '    return;',
    '}',
    'if (' + v + ' ! 1) {',
    '    ' + chat('complete'),
    '    return;',
    '}',
  )
  const has = ({ symbol, count }: Delivery) => 'inv_total(inv, ' + symbol + ') >= ' + count
  const args = ({ symbol, count }: Delivery) => 'inv, ' + symbol + ', ' + count
  const missing = q.required.map((item) => 'inv_total(inv, ' + item.symbol + ') < ' + item.count)
  lines.push('if (' + missing.join(' | ') + ') {', '    ' + chat('missing'), '    return;', '}')
  lines.push(
    'if (inv_itemspace(' + args(q.reward) + ', inv_size(inv)) = false) {',
    '    ' + chat('full'),
    '    return;',
    '}',
  )
  // No pauses or queued work between the last check and marking the delivery complete.
  for (const item of q.required) lines.push('inv_del(' + args(item) + ');')
  lines.push('inv_add(' + args(q.reward) + ');', v + ' = 2;')
  if (q.journal) lines.push(progress)
  lines.push(chat('success'))
  if (q.journal) {
    lines.push(
      '',
      '[if_button,' + component + ']',
      'def_string $text = ' + quote('@dbl@' + q.description) + ';',
      'if (' + v + ' = 0) {',
      '    $text = append($text, ' + quote('|Speak to ' + text.npc + '.') + ');',
      '} else if (' + v + ' = 1) {',
    )
    for (const [i, item] of q.required.entries())
      lines.push(
        '    if (' + has(item) + ') {',
        '        $text = append($text, ' + quote('|@str@' + text.required[i]) + ');',
        '    } else {',
        '        $text = append($text, ' + quote('|@dre@' + text.required[i]) + ');',
        '    }',
      )
    lines.push(
      '} else {',
      '    $text = append($text, "|@red@QUEST COMPLETE!");',
      '}',
      '~quest_journal(' + quote(q.title) + ', $text);',
    )
  }
  return lines.join('\n') + '\n'
}
