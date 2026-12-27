import fs from 'node:fs'
import path from 'node:path'
import { sourceDefinitions, type Catalog, type Definition } from '../formats/definitions.ts'
import { maskComments } from '../formats/dialogue.ts'
import { key, modify, type MapChange, type SpawnRow } from '../formats/map.ts'
import { idMap, mapIds, mapNames } from '../packer/build.ts'
import { mapCodec } from '../revisions/index.ts'
import type { Patch, Region } from './api.ts'
import { creationTarget, readText, walk } from './files.ts'
import {
  coord,
  coursePillars,
  gameSymbol,
  gameplayError,
  gameplayMap,
  gameplayMaps,
  home,
  patrolConflict,
  stationaryNpc,
  tile,
  type Gameplay,
  type Design,
} from './gameplay.ts'
import { gameplayScript } from './gameplay-scripts.ts'
import type { Workspace } from './project.ts'
import { allocate } from './design.ts'
import { prepareBoss } from './create-boss.ts'
import { skillSources } from './create-skill.ts'

function sources(root: string, g: Gameplay, patches: Patch[]) {
  if (g.kind === 'skill') return skillSources(root, g, patches)
  const catalog: Catalog = {}
  const handlers: { trigger: string; target: string }[] = []
  const approaches = g.kind === 'course' ? ['aploc1', 'aploc2'] : g.kind === 'patrol' ? [] : ['apnpc1']
  const packs = new Map(['npc', 'loc', 'obj', 'inv'].map((k) => [k, idMap(root, k)]))
  const symbol = gameSymbol(g)
  const variants = g.kind === 'course' ? coursePillars(g) : [{ symbol, name: g.name }]
  const symbols = new Set(variants.map((v) => v.symbol))
  const helpers =
    g.kind === 'course'
      ? ['tag', 'abandon', 'clock', 'clear', 'timeout']
      : g.kind === 'cutscene'
        ? ['play', 'hold', 'reset', 'end']
        : []
  const targets = new Set(helpers.map((suffix) => symbol + '_' + suffix))
  const variables =
    g.kind === 'course'
      ? [symbol + '_next', symbol + '_start']
      : g.kind === 'patrol'
        ? [symbol + '_turn']
        : []
  const varKinds = ['varn', 'vars', 'varbit', 'varp']
  for (const kind of varKinds) {
    if (!fs.existsSync(path.join(root, 'pack', kind + '.pack'))) continue
    const pack = idMap(root, kind)
    packs.set(kind, pack)
    if (variables.some((v) => pack.has(v))) throw Error('Variable already registered in ' + kind + '.pack.')
  }
  // Re-scan the source tree on both review and write, including files added
  // after the last index. Never replace a handler or attach to a shared type.
  for (const file of walk(root, 'scripts')) {
    const kind = file.split('.').at(-1)!
    if (kind === 'rs2') {
      const raw = readText(root, file)
      const clean = maskComments(raw)
      if (clean === undefined) throw Error('Check quotes and comments in ' + file)
      for (const [, trigger, target] of clean.matchAll(/^\s*\[\s*(\w+)\s*,\s*([^\s\]]+)\s*\]/gm)) {
        handlers.push({ trigger, target })
        if (target === '_' && approaches.includes(trigger))
          throw Error('Conflicting global approach handler in ' + file)
        if (symbols.has(target) || (targets.has(target) && ['proc', 'timer', 'label'].includes(trigger)))
          throw Error('Conflicting handler in ' + file + ' for ' + target)
      }
      if (
        file.startsWith('scripts/general/scripts/travel_') &&
        g.points.some((p, i) => (g.kind !== 'cutscene' || !i) && clean.includes('$dest = ' + coord(p) + ';'))
      )
        throw Error('A travel route already uses this arrival tile.')
    } else if (packs.has(kind) || varKinds.includes(kind)) {
      for (const d of sourceDefinitions.read(readText(root, file), file, packs.get(kind) ?? new Map())) {
        if (symbols.has(d.symbol) || variables.includes(d.symbol))
          throw Error('Symbol already declared in ' + file)
        ;(catalog[kind] ??= []).push(d)
      }
    }
  }
  function definition(kind: string, name: string) {
    const matches = catalog[kind]?.filter((d) => d.symbol === name)
    if (matches?.length !== 1 || (matches[0].id < 0 && kind !== 'varn'))
      throw Error('Missing or ambiguous ' + kind + ' ' + name)
    return matches[0]
  }
  if (g.kind === 'travel' && g.coins) {
    if (
      definition('obj', 'coins').fields.stackable !== 'yes' ||
      definition('inv', 'inv').fields.size !== '28'
    )
      throw Error('Expected stackable coins and the standard inventory.')
  }
  if (g.kind === 'cutscene') definition('varp', 'lastcombat')
  if (g.kind === 'patrol') {
    definition('varn', 'npc_poison')
    definition('varn', 'npc_lastcombat')
    if (!handlers.some((h) => h.target === 'npc_poison_timer' && h.trigger === 'proc'))
      throw Error('Missing standard NPC poison timer.')
  }
  return {
    catalog,
    definition,
    handlers,
    variables,
    variants,
    inputs: new Map<string, string | Uint8Array>(),
    models: idMap(root, 'model'),
    links: undefined,
  }
}

function checkAssets(root: string, base: Definition, models: Map<string, number>) {
  const assets = Object.entries(base.fields).filter(([k]) => /^(model\d*|head\d+)$/.test(k))
  const available = new Set(
    walk(root, 'models')
      .filter((f) => f.endsWith('.ob2'))
      .map((f) => path.basename(f, '.ob2')),
  )
  if (
    !assets.some(([k]) => k.startsWith('model')) ||
    assets.some(([, s]) => !models.has(s) || !available.has(s))
  )
    throw Error('Missing model for ' + base.symbol)
  const seq = idMap(root, 'seq')
  for (const k of ['readyanim', 'walkanim'])
    if (base.fields[k]?.split(',').some((s) => !seq.has(s)))
      throw Error('Missing animation for ' + base.symbol)
}

function variant(g: Gameplay, base: Definition, { symbol, name }: { symbol: string; name: string }) {
  if (g.kind === 'skill')
    return `// LostEngine custom skill: ${symbol}
[${symbol}]
name=${name}
model=${base.fields.model}
active=yes
blockrange=no
forcedecor=yes
op1=${g.training}
op2=${g.advanced}
op3=Progress
desc=${g.advanced} unlocks at level ${g.unlock} ${g.name}.
`
  const rows = ['[' + symbol + ']']
  for (const [field, values] of Object.entries(base.fields)) {
    if (g.kind === 'patrol') {
      if (['wanderrange', 'maxrange', 'moverestrict', 'defaultmode'].includes(field)) continue
    } else if (
      !/^(?:model\d*|head\d+|recol\d+[sd]|walkanim|readyanim|vislevel|blockrange|forcedecor)$/.test(field)
    )
      continue
    for (const value of values.split('\n')) rows.push(field + '=' + value)
  }
  if (g.kind === 'patrol')
    rows.push('wanderrange=0', 'maxrange=64', 'moverestrict=normal', 'defaultmode=none', 'timer=1')
  else {
    rows.push('name=' + name)
    if (g.kind === 'course')
      rows.push(
        'active=yes',
        'op1=Tag',
        'op2=Abandon',
        'desc=Tag the start, each checkpoint in order and the finish within ' + g.limit + ' ticks.',
      )
    else {
      rows.push('wanderrange=0', 'moverestrict=nomove', 'defaultmode=none')
      if (g.kind === 'travel')
        rows.push(
          'op1=Travel',
          'desc=' +
            (g.members ? 'Members only. ' : '') +
            (g.coins ? g.coins + ' coins each way.' : 'Free travel.'),
        )
      else rows.push('op1=Watch')
    }
  }
  return rows.join('\n') + '\n'
}

export function prepareGameplay(ws: Workspace, g: Design) {
  if (ws.revision !== 289) throw Error('Gameplay design requires revision 289.')
  if (g.kind === 'boss') return prepareBoss(ws, g)
  const error = gameplayError(g)
  if (error) throw Error(error)
  const { root } = ws,
    symbol = gameSymbol(g)
  const script = ws.prepareScript({ folder: 'scripts/general/scripts', filename: symbol, template: 'blank' })
  const patches: Patch[] = []
  function config(kind: string, after: string) {
    const file = 'scripts/general/configs/' + symbol + '.' + kind
    creationTarget(root, file)
    patches.push({ file, before: '', create: true, after })
  }
  const { catalog, definition, handlers, variables, variants, inputs, models, links } = sources(
    root,
    g,
    patches,
  )
  const ids = mapIds(root),
    codec = mapCodec(289)
  const existing = new Set(mapNames(root))
  for (const p of g.points)
    if (!existing.has(home(p)) || !ws.maps.includes(home(p))) throw Error('Missing map square ' + home(p))
  const names = [...gameplayMaps(g, catalog.loc ?? [])].filter((m) => existing.has(m))
  const region: Region = {}
  for (const map of names) region[map] = codec.parse(readText(root, 'maps/' + map + '.jm2'), ids)
  const kind = g.kind === 'course' || g.kind === 'skill' ? 'loc' : 'npc'
  let before: SpawnRow | undefined
  let base: Definition
  if (g.kind === 'patrol') {
    const p = g.points[0],
      spawn = g.spawn!
    before = region[home(p)].spawns.find(
      (r) => r.line === spawn.line && r.type === 'NPC' && r.id === spawn.id && key(r) === key(tile(p)),
    )
    base = definition('npc', spawn.symbol)
    if (!before || base.id !== spawn.id) throw Error('The selected spawn changed. Pick it again.')
    if (!stationaryNpc(base))
      throw Error('Choose a stationary, single-tile NPC without a hunt, timer or patrol.')
    if (handlers.some((h) => patrolConflict(base, h)))
      throw Error('This NPC has a conflicting handler. Choose another stationary spawn.')
    config('varn', '[' + variables[0] + ']\ntype=int\n')
  } else if (g.kind === 'skill') {
    base = definition('loc', 'agility_ticketpillar')
  } else if (g.kind === 'course') {
    base = definition('loc', 'agility_ticketpillar')
    if (!base.fields.op1 || !base.fields.model) throw Error('Missing interactable ticket pillar.')
    allocate(root, 'varp', variables, patches)
    config('varp', variables.map((v) => '[' + v + ']\nscope=temp\n').join('\n'))
  } else base = definition('npc', 'seaman_lorris')
  const { legs, warnings } = gameplayMap(
    g,
    region,
    {
      definitions: new Map(catalog.loc?.map((d) => [d.id, d])),
      names: new Set(models.keys()),
    },
    catalog.npc ?? [],
  )
  if (g.kind !== 'skill') checkAssets(root, base, models)
  const id = allocate(
    root,
    kind,
    variants.map((v) => v.symbol),
    patches,
  )
  for (let i = 0; i < variants.length; i++) ids[kind].add(id + i)
  config(kind, variants.map((v) => variant(g, base, v)).join('\n'))
  const edits = new Map<string, MapChange[]>()
  const targets =
    g.kind === 'course'
      ? g.points.slice(0, -1)
      : g.kind === 'travel'
        ? [g.points[0], g.points[2]]
        : [g.points[0]]
  for (const [i, p] of targets.entries()) {
    const map = home(p),
      at = tile(p)
    const changes = edits.get(map) ?? []
    if (kind === 'loc')
      changes.push({ kind: 'loc', after: { ...at, id: id + i, shape: 10, angle: 0, line: 0 } })
    else changes.push({ kind: 'spawn', at, type: 'NPC', id, count: 1, before })
    edits.set(map, changes)
  }
  for (const [map, changes] of edits) {
    const before = region[map].source
    const after = modify(before, changes)
    codec.parse(after, ids)
    patches.push({ file: 'maps/' + map + '.jm2', before, after })
  }
  patches.push({ ...script, after: gameplayScript(g, legs) })
  if (patches.some((p) => Buffer.byteLength(p.after) > 16 * 1024 * 1024))
    throw Error('Generated file too large.')
  // Read-only destination and collision squares also need a final check
  // while every replacement can still be rolled back.
  for (const map of names) if (!edits.has(map)) inputs.set('maps/' + map + '.jm2', region[map].source)
  return {
    file: script.file,
    patches,
    warnings,
    inputs,
    links,
  }
}
