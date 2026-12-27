import fs from 'node:fs'
import path from 'node:path'
import type { Workspace } from './project.ts'
import type { Patch } from './api.ts'
import { readText, walk, creationTarget } from './files.ts'
import { idMap, parseIds } from '../packer/build.ts'
import { sourceDefinitions, type Catalog } from '../formats/definitions.ts'
import { maskComments } from '../formats/dialogue.ts'
import { npcHandlers, type NpcHandler } from '../formats/npc.ts'
import { questError, questScript, type QuestOptions } from '../formats/quest.ts'

function append(file: string, before: string, lines: string[]): Patch {
  const nl = before.includes('\r\n') ? '\r\n' : '\n'
  return { file, before, after: before + (before && !before.endsWith('\n') ? nl : '') + lines.join(nl) + nl }
}
function nextId(ids: Map<string, number>, count = 1) {
  let next = 0
  for (const n of ids.values()) next = Math.max(next, n + 1)
  if (next + count > 32767) throw Error('No available IDs.')
  return next
}
const questList = 'scripts/player/interfaces/questlist.if'
const quests = 'scripts/general/scripts/quests.rs2'

function journalPatches(root: string, name: string, title: string): Patch[] {
  const file = 'pack/interface.pack'
  const pack = readText(root, file)
  const ids = parseIds(pack, 'interface')
  const before = readText(root, questList)
  const parts = sourceDefinitions.read(before, questList, new Map())
  const layer = parts.find((d) => d.symbol === 'com_0')
  const children = parts.filter((d) => d.fields.layer === 'com_0')
  const heading = 'lostengine_quests'
  const header = parts.find((d) => d.symbol === heading)
  const scroll = Number(layer?.fields.scroll)
  if (
    !ids.has('questlist') ||
    layer?.fields.type !== 'layer' ||
    layer.fields.width !== '168' ||
    !Number.isInteger(scroll) ||
    scroll < 1 ||
    scroll > 32700 ||
    !children.length ||
    new Set(parts.map((d) => d.symbol)).size !== parts.length ||
    parts.some((d) => !ids.has('questlist:' + d.symbol) || d.symbol === name || d.fields.text === title) ||
    children.some(
      ({ fields: f }) =>
        f.type !== 'text' || !/^\d+$/.test(f.y) || !/^\d+$/.test(f.height) || +f.y + +f.height > scroll,
    ) ||
    (header && (header.fields.text !== 'CUSTOM QUESTS:' || !children.includes(header))) ||
    ids.has('questlist:' + name) ||
    (!header && ids.has('questlist:' + heading))
  )
    throw Error('Unrecognized quest list or occupied entry.')
  const names = header ? [name] : [heading, name]
  const start = nextId(ids, names.length)
  const orderFile = 'pack/interface.order'
  const order = readText(root, orderFile)
  const rows = order.split(/\r?\n/)
  const numbers = rows.filter(Boolean).map(Number)
  const used = new Set(numbers)
  if (
    rows.some((r) => r && !/^\d+$/.test(r)) ||
    used.size !== numbers.length ||
    used.size !== ids.size ||
    [...ids.values()].some((id) => !used.has(id))
  )
    throw Error('Inconsistent interface order.')
  // Match the 289 packer's placement after the last component of this interface.
  const group = new Set(
    [...ids].filter(([s]) => s === 'questlist' || s.startsWith('questlist:')).map(([, id]) => id),
  )
  const at = rows.findLastIndex((row) => !!row && group.has(+row))
  rows.splice(at + 1, 0, ...names.map((_, i) => String(start + i)))
  const y = scroll + (header ? 0 : 18)
  const lines = header
    ? []
    : [
        '',
        '[' + heading + ']',
        'layer=com_0',
        'type=text',
        'x=5',
        'y=' + scroll,
        'width=150',
        'height=14',
        'font=b12_full',
        'shadowed=yes',
        'text=CUSTOM QUESTS:',
        'colour=0xF99B15',
      ]
  lines.push(
    '',
    '[' + name + ']',
    'layer=com_0',
    'type=text',
    'x=10',
    'y=' + y,
    'buttontype=normal',
    'width=154',
    'height=14',
    'font=p12_full',
    'shadowed=yes',
    'text=' + title,
    'colour=0xFF0000',
    'overcolour=0xFFFFFF',
    'option=' + title,
  )
  const list = append(questList, before, lines)
  const match = /^\[com_0\]\r?\n(?:[^\[\r\n][^\r\n]*\r?\n)*?scroll=(\d+)$/m.exec(before)
  if (!match || Number(match[1]) !== scroll) throw Error('Cannot locate quest scroll height.')
  list.after = list.after.replace(match[0], match[0].replace(/\d+$/, String(y + 18)))
  const script = readText(root, quests)
  const anchor = 'if_settab(questlist, ^tab_quest_journal);'
  const clean = maskComments(script)
  if (clean === undefined) throw Error('Invalid quest list refresh script.')
  const sections = clean.split(/(?=^\[)/m).filter((s) => s.startsWith('[proc,update_questlist]'))
  if (
    sections.length !== 1 ||
    !sections[0].trimEnd().endsWith('\n' + anchor) ||
    sections[0].split(anchor).length !== 2
  )
    throw Error('Cannot locate the quest list refresh.')
  const offset = clean.indexOf(sections[0]) + sections[0].indexOf(anchor)
  const line = '~send_quest_progress_colour(questlist:' + name + ', %' + name + ', 2);'
  return [
    append(
      file,
      pack,
      names.map((s, i) => start + i + '=questlist:' + s),
    ),
    { file: orderFile, before: order, after: rows.join(order.includes('\r\n') ? '\r\n' : '\n') },
    list,
    {
      file: quests,
      before: script,
      after:
        script.slice(0, offset) + line + (script.includes('\r\n') ? '\r\n' : '\n') + script.slice(offset),
    },
  ]
}

export function prepareQuest(ws: Workspace, q: QuestOptions) {
  if (ws.revision !== 289) throw Error('Quest design requires revision 289.')
  const root = ws.root
  const name = 'quest_' + q.symbol
  const script = ws.prepareScript({ folder: q.folder, filename: name, template: 'blank' })
  const config = 'scripts/general/configs/' + name + '.varp'
  creationTarget(root, config)
  const pack = 'pack/varp.pack'
  const before = readText(root, pack)
  const vars = parseIds(before, 'varp')
  if (vars.has(name)) throw Error('Variable already registered: ' + name)
  for (const kind of ['varbit', 'vars', 'varn']) {
    if (fs.existsSync(path.join(root, 'pack', kind + '.pack')) && idMap(root, kind).has(name))
      throw Error('Variable already registered: ' + name)
  }
  const catalog: Catalog = {}
  const handlers: NpcHandler[] = []
  const packs = new Map(['npc', 'obj'].map((k) => [k, idMap(root, k)]))
  const procs = new Set<string>()
  let occupied = false
  // Include new files and handlers introduced after the project was opened.
  for (const file of walk(root, 'scripts')) {
    const kind = file.split('.').at(-1)!
    if (!['varp', 'varbit', 'vars', 'varn', 'npc', 'obj', 'inv', 'rs2', 'mesanim'].includes(kind)) continue
    const text = readText(root, file)
    if (kind === 'rs2') {
      handlers.push(...npcHandlers(text, file))
      const clean = maskComments(text)
      if (clean === undefined)
        throw Error('Cannot check handler ownership. Check quotes and comments in ' + file)
      for (const [, trigger, target] of clean.matchAll(/^\s*\[\s*(proc|if_button)\s*,\s*([^\s\]]+)\s*\]/gm)) {
        if (trigger === 'proc') procs.add(target)
        else if (target === 'questlist:' + name) occupied = true
      }
    } else {
      for (const d of sourceDefinitions.read(text, file, packs.get(kind) ?? new Map())) {
        if (kind.startsWith('var') && d.symbol === name) throw Error('Variable already declared in ' + file)
        ;(catalog[kind] ??= []).push(d)
      }
    }
  }
  const error = questError(q, catalog, handlers)
  if (error) throw Error(error)
  if (
    !procs.has('chatnpc') ||
    !procs.has('p_choice2') ||
    !catalog.mesanim?.some((d) => d.symbol === 'neutral' && [1, 2, 3, 4].every((i) => d.fields['len' + i]))
  )
    throw Error('Missing standard chat procedures or neutral expression.')
  const patches: Patch[] = [
    append(pack, before, [nextId(vars) + '=' + name]),
    { file: config, before: '', create: true, after: '[' + name + ']\nscope=perm\n' },
  ]
  if (q.journal) {
    try {
      if (
        occupied ||
        ['quest_journal', 'send_quest_progress', 'send_quest_progress_colour'].some((p) => !procs.has(p))
      )
        throw Error('Occupied journal handler or missing journal procedures.')
      patches.push(...journalPatches(root, name, q.title))
    } catch (e) {
      throw Error(
        'Journal unavailable. ' + (e as Error).message + ' Choose Dialogue only or fix the project.',
      )
    }
  }
  patches.push({ ...script, after: questScript(q, catalog) })
  if (patches.some((p) => Buffer.byteLength(p.after) > 16 * 1024 * 1024))
    throw Error('Quest source too large.')
  return { file: script.file, patches }
}
