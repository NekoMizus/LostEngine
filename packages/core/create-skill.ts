import path from 'node:path'
import { sourceDefinitions } from '../formats/definitions.ts'
import { decodeModel } from '../formats/model.ts'
import { allocate, designSources } from './design.ts'
import { readText, walk } from './files.ts'
import { gameSymbol, type Skill } from './gameplay.ts'
import type { Patch } from './api.ts'

export function skillSources(root: string, g: Skill, patches: Patch[]) {
  const symbol = gameSymbol(g)
  const variables = [symbol + '_xp']
  const helpers = ['begin', 'complete', 'award', 'level', 'progress'].map((suffix) => symbol + '_' + suffix)
  const sources = designSources(root, ['loc', 'npc'], symbol, variables, helpers, g.points)
  const { definition, pack, handler, handlers, inputs, config } = sources
  const conflict = handlers.find((h) => h.target === '_' && /^[ao]ploc[123]$/.test(h.trigger))
  if (conflict) throw Error('Conflicting global ' + conflict.trigger + ' handler in ' + conflict.file)
  const combat = definition('varp', 'lastcombat')
  if ((combat.fields.type ?? 'int') !== 'int') throw Error('Expected an integer lastcombat variable.')
  for (const name of [
    'weakqueue*',
    'clearqueue',
    'coord',
    'coordx',
    'coordy',
    'coordz',
    'distance',
    'map_clock',
    'loc_coord',
    'loc_find',
    'add',
    'sub',
    'min',
    'max',
    'mes',
    'tostring',
  ])
    handler('command', name)
  const dialogue = handler('proc', 'mesbox')
  handler('proc', 'mesbox_page')
  const interfaces = pack('interface')
  const files = walk(root, 'scripts').filter((f) => f.endsWith('/message4.if'))
  if (files.length !== 1 || !interfaces.has('message4'))
    throw Error('Missing or ambiguous message4 interface.')
  const text = readText(root, files[0])
  inputs.set(files[0], text)
  const parts = sourceDefinitions.read(text, files[0], new Map())
  for (let i = 0; i <= 4; i++) {
    const name = 'com_' + i
    const matches = parts.filter((d) => d.symbol === name)
    if (
      !interfaces.has('message4:' + name) ||
      matches.length !== 1 ||
      matches[0].fields.type !== 'text' ||
      (i === 4 && matches[0].fields.buttontype !== 'pause')
    )
      throw Error('Expected the standard message4 dialogue and Continue button.')
  }

  const base = definition('loc', 'agility_ticketpillar')
  const model = base.fields.model
  const models = pack('model')
  const matches = walk(root, 'models').filter((f) => path.basename(f) === model + '.ob2')
  if (matches.length !== 1 || !models.has(model) || models.get(model)! >= 65535)
    throw Error('Missing or ambiguous landmark model.')
  try {
    decodeModel(sources.asset(matches[0]))
  } catch {
    throw Error('Invalid landmark model ' + model)
  }
  const id = allocate(root, 'varp', variables, patches)
  // Both packs are replacements checked by the batch writer.
  inputs.delete('pack/varp.pack')
  inputs.delete('pack/loc.pack')
  config(
    patches,
    'varp',
    `// LostEngine custom skill: ${symbol}
[${variables[0]}]
type=int
scope=perm
`,
  )
  const links = [
    'Persistent XP · %' + variables[0] + ' · #' + id + ' · cap ' + g.thresholds.at(-1),
    'Landmark · ' + model + ' · ' + g.training + ' / ' + g.advanced + ' / Progress',
    'Progress · [proc,mesbox] · ' + dialogue.file + ' · message4',
  ]
  return { ...sources, models, variables, variants: [{ symbol, name: g.name + ' marker' }], links }
}
