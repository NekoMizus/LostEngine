import fs from 'node:fs'
import path from 'node:path'
import type { Patch } from './api.ts'
import type { HudDraft, HudSource } from './hud.ts'
import { fingerprint } from './backups.ts'
import { allocate, designSources } from './design.ts'
import { creationTarget, readText, walk } from './files.ts'
import { loadSheet, sprites } from './images.ts'
import { maskComments } from '../formats/dialogue.ts'
import { sourceDefinitions, type Definition } from '../formats/definitions.ts'
import { framePixels, transparent } from '../formats/pixels.ts'
import {
  hasPrayers,
  hudFile,
  hudPreferences,
  hudProc,
  iconKey,
  maxActions,
  maxOrbs,
  orbBounds,
  prefName,
  validateHud,
  type HudDesign,
  type HudIcon,
  type HudMetric,
  type PackedHud,
  type Prayer,
} from '../formats/hud.ts'
import { parseIds } from '../packer/build.ts'

function hudSources(root: string) {
  const sources = designSources(root, [], '', [], [])
  let interfaces: Map<string, number> | undefined
  return {
    ...sources,
    components() {
      if (!interfaces) {
        const file = 'pack/interface.pack'
        const text = readText(root, file)
        sources.inputs.set(file, text)
        // The 225 and 245.2 tables reuse null:null for unassigned slots.
        interfaces = parseIds(text.replace(/^(\d+)=null:null$/gm, '$1=null:$1'), 'interface')
      }
      return interfaces
    },
  }
}
type Sources = ReturnType<typeof hudSources>
const optional = (root: string, file: string) =>
  fs.lstatSync(path.join(root, file), { throwIfNoEntry: false }) ? readText(root, file) : null

function readDesign(root: string) {
  const text = optional(root, hudFile)
  if (text === null) return { base: null, design: null }
  try {
    if (Buffer.byteLength(text) > 256 * 1024) throw Error('Layout exceeds 256 KiB.')
    const design: HudDesign = JSON.parse(text)
    validateHud(design)
    return { base: fingerprint(text), design }
  } catch (e) {
    throw Error(hudFile + ' · ' + (e as Error).message)
  }
}

const integerVar = (d: Definition) => (d.fields.type ?? 'int') === 'int'
const numericVar = (d: Definition) => integerVar(d) || d.fields.type === 'boolean'

function bitMaximum(d: Definition) {
  if (!d.fields.startbit || !d.fields.endbit) return
  const start = Number(d.fields.startbit)
  const end = Number(d.fields.endbit)
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 31 || end < start) return
  // Varbits include both endpoints. A full-width player variable is a signed integer.
  return Math.min(2147483647, 2 ** (end - start + 1) - 1)
}

function procedures(root: string, s: Sources) {
  const procedures: HudSource['procedures'] = []
  for (const { trigger, target: name, file, line } of s.handlers) {
    if (trigger !== 'proc' || !hudProc.test(name)) continue
    const text = readText(root, file)
    const code = maskComments(text)!
      .split('\n')
      .slice(line - 1)
      .join('\n')
    // A signature may continue on the next line. Never expose procedures with arguments or results.
    if (!/^\s*\[\s*proc\s*,\s*\w+\s*\](?:\s*\(\s*\)){0,2}(?!\s*\()/.test(code)) continue
    procedures.push({ name, file, line })
  }
  return procedures
}

export function readHud(root: string): HudSource {
  const s = hudSources(root)
  const maxima: HudSource['maxima'] = {}
  const varps = (s.catalog.varp ?? []).filter((d) => d.id >= 0 && numericVar(d))
  const varbits = (s.catalog.varbit ?? []).filter((d) => d.id >= 0)
  for (const d of varps) if (d.fields.type === 'boolean') maxima['varp:' + d.symbol] = 1
  for (const d of varbits) {
    const maximum = bitMaximum(d)
    if (maximum) maxima['varbit:' + d.symbol] = maximum
  }
  let prayers: Prayer[] = []
  const issues: HudSource['issues'] = {}
  for (const kind of ['prayers', 'run', 'special'] as const) {
    try {
      if (kind === 'prayers') prayers = prayerList(root, s)
      else bindControls(s, kind)
    } catch (error) {
      issues[kind] = (error as Error).message
    }
  }
  const sheets = sprites(root)
    .filter((f) => !f.reason)
    .map((f) => f.symbol)
  if (!sheets.includes('prayeron')) issues.prayers ??= 'Missing the prayeron sprite sheet.'
  return {
    ...readDesign(root),
    prayers,
    issues,
    varps: varps.map((d) => d.symbol).sort(),
    varbits: varbits.map((d) => d.symbol).sort(),
    maxima,
    sprites: sheets,
    procedures: procedures(root, s),
  }
}

function source(root: string, s: Sources, name: string) {
  const files = walk(root, 'scripts').filter((f) => f.endsWith('/' + name))
  if (files.length !== 1) throw Error('Expected one ' + name + ' for quick prayers.')
  const text = readText(root, files[0])
  s.inputs.set(files[0], text)
  return sourceDefinitions.read(text, files[0], new Map())
}

function button(s: Sources, name: string) {
  if (!s.components().has(name)) throw Error('Missing HUD button ' + name + '.')
  s.handler('if_button', name)
}

// Preserve the mapping from the prayer interface to the player variables. The numeric
// prayer constants use a different order, so they cannot be used as bit offsets.
function prayerList(root: string, s: Sources): Prayer[] {
  const rows = source(root, s, 'prayers.dbrow').filter((d) => d.fields.table === 'prayers')
  const buttons = source(root, s, 'prayer.if').filter((d) => d.fields.buttontype === 'toggle')
  if (!buttons.length || buttons.length > 30) throw Error('Quick prayers need 1–30 prayer buttons.')
  const ordered = Array.from({ length: buttons.length }, (_, i) => {
    const matches = buttons.filter((d) => d.fields.script1op1 === 'pushvar,prayer' + i)
    if (matches.length !== 1) throw Error('Expected a prayer button for prayer' + i + '.')
    const { symbol } = matches[0]
    s.definition('varp', 'prayer' + i)
    button(s, 'prayer:' + symbol)
    s.constant(symbol)
    return symbol
  })
  s.handler('proc', 'prayer_checks')
  const list = ordered.map((symbol) => {
    const matches = rows.filter((d) => d.fields.prayer === '^' + symbol)
    const d = matches[0]
    if (matches.length !== 1 || !d.name || !/^\d+$/.test(d.fields.level) || Number(d.fields.level) > 99)
      throw Error('Check the prayer row for ' + symbol + '.')
    let conflicts = 0
    for (const ref of d.fields.prayer_deactivate?.split('\n') ?? []) {
      const index = ordered.indexOf(ref.slice(1))
      if (!ref.startsWith('^') || index < 0) throw Error('Unknown conflicting prayer ' + ref + '.')
      conflicts |= 1 << index
    }
    return {
      symbol,
      row: d.symbol,
      name: d.name,
      level: Number(d.fields.level),
      members: ['^true', '1'].includes(d.fields.members),
      conflicts,
    }
  })
  for (const [i, p] of list.entries())
    for (const [j, q] of list.entries()) if (p.conflicts & (1 << j)) q.conflicts |= 1 << i
  return list
}

function preferences(root: string, design: HudDesign, s: Sources, patches: Patch[], editing: boolean) {
  const missing: string[] = []
  for (const o of design.orbs) {
    for (const kind of ['prayers', 'default'] as const) {
      if (kind === 'prayers' ? !hasPrayers(o) : !o.selectable) continue
      const name = prefName(o, kind)
      if (s.catalog.varp?.some((d) => d.symbol === name)) {
        const d = s.definition('varp', name)
        if (
          d.file !== hudPreferences ||
          !integerVar(d) ||
          d.fields.scope !== 'perm' ||
          d.fields.transmit === 'yes' ||
          d.fields.clientcode
        )
          throw Error('Invalid HUD preference ' + name + '.')
      } else {
        if (!editing) throw Error('Missing HUD preference ' + name + '. Review and save the HUD again.')
        if (
          ['varbit', 'varn', 'vars'].some(
            (k) =>
              s.catalog[k]?.some((d) => d.symbol === name) ||
              (s.inputs.has('pack/' + k + '.pack') && s.pack(k).has(name)),
          )
        )
          throw Error('Variable already registered: ' + name)
        missing.push(name)
      }
    }
  }
  if (!missing.length) return
  allocate(root, 'varp', missing, patches)
  const before = optional(root, hudPreferences)
  if (before === null) creationTarget(root, hudPreferences)
  const nl = before?.includes('\r\n') ? '\r\n' : '\n'
  const after =
    (before ?? '') +
    (before ? nl : '') +
    missing.map((name) => '[' + name + ']\ntype=int\nscope=perm\n'.replaceAll('\n', nl)).join(nl)
  patches.push(
    before === null
      ? { file: hudPreferences, before: '', after, create: true }
      : { file: hudPreferences, before, after },
  )
  s.inputs.delete(hudPreferences)
  s.inputs.delete('pack/varp.pack')
}

async function images(root: string, s: Sources, icons: HudIcon[]) {
  const result: PackedHud['icons'] = Object.create(null)
  for (const symbol of new Set(icons.map((icon) => icon.symbol))) {
    const { sheet, bytes, meta, metadata } = await loadSheet(root, 'sprite', symbol)
    if (sheet.reason) throw Error(symbol + ' · ' + sheet.reason)
    s.inputs.set(sheet.file, bytes)
    if (metadata !== undefined) s.inputs.set(meta, metadata)
    for (const icon of icons.filter((icon) => icon.symbol === symbol)) {
      const { width, height, pixels } = framePixels(sheet.image, sheet.layout, icon.frame)
      if (width > 64 || height > 64) throw Error('Use a HUD frame up to 64 × 64 pixels.')
      if (pixels.every((p) => p === transparent)) throw Error('Empty HUD frame ' + iconKey(icon))
      result[iconKey(icon)] = { width, height, pixels: Array.from(pixels) }
    }
  }
  return result
}

function bindControls(s: Sources, kind: 'run' | 'special') {
  if (kind === 'run') {
    s.definition('varp', 'option_run')
    button(s, 'controls:com_4')
    button(s, 'controls:com_5')
    return
  }
  s.definition('varp', 'sa_attack')
  s.definition('varp', 'sa_energy')
  s.handler('proc', 'duel_arena_spec_check')
  s.handler('proc', 'sa_enough_energy')
  // Some revisions register unused bars that have no corresponding action.
  const bars = s.handlers.filter((h) => h.trigger === 'if_button' && /^combat_\w+:specbar$/.test(h.target))
  if (!bars.length) throw Error('No combat special attack bars.')
  for (const bar of bars) button(s, bar.target)
}

async function resolveHud(root: string, design: HudDesign, starters?: string[]) {
  const s = hudSources(root)
  const patches: Patch[] = []
  const actions = design.orbs.flatMap((o) => o.actions)
  function metric(value: HudMetric | null | number) {
    if (typeof value !== 'string') return
    const [kind, name] = value.split(':')
    if (kind === 'special') s.definition('varp', 'sa_energy')
    if (kind === 'varp' && !numericVar(s.definition(kind, name)))
      throw Error('Expected integer or boolean varp ' + name)
    if (kind === 'varbit') {
      const bit = s.definition(kind, name)
      if (bit.id < 0) throw Error('Unregistered HUD varbit ' + name)
      if (!bitMaximum(bit)) throw Error('Invalid bit range for HUD varbit ' + name)
      s.definition('varp', bit.fields.basevar)
    }
  }
  for (const orb of design.orbs) {
    metric(orb.metric)
    if (orb.metric) metric(orb.maximum)
  }
  for (const kind of ['run', 'special'] as const)
    if (actions.some((a) => a.kind === kind)) bindControls(s, kind)
  const prayers = design.orbs.some(hasPrayers) ? prayerList(root, s) : []
  const icons = await images(root, s, [
    ...design.orbs.flatMap((o) => (o.icon ? [o.icon] : [])),
    ...prayers.map((_, frame) => ({ symbol: 'prayeron', frame })),
  ])
  const custom = new Set(actions.flatMap((a) => (a.kind === 'script' ? [a.procedure] : [])))
  const existing = custom.size ? procedures(root, s) : []
  if (starters?.some((name) => !custom.has(name)) || new Set(starters).size !== (starters?.length ?? 0))
    throw Error('Only create procedures bound to a HUD action.')
  for (const name of custom) {
    if (starters?.includes(name)) {
      if (s.handlers.some((h) => h.target === name)) throw Error('A handler already uses ' + name + '.')
      const file = 'scripts/general/scripts/' + name + '.rs2'
      creationTarget(root, file)
      patches.push({
        file,
        create: true,
        before: '',
        after: '[proc,' + name + ']\nmes("HUD action ' + name + '");\nreturn;\n',
      })
    } else {
      if (!existing.some((p) => p.name === name))
        throw Error('Expected a parameterless HUD procedure with no result: ' + name)
      s.handler('proc', name)
    }
  }
  preferences(root, design, s, patches, !!starters)
  const packed: PackedHud = { ...design, prayers, icons }
  return { patches, inputs: s.inputs, packed }
}

export async function prepareHud(root: string, draft: HudDraft) {
  const { design, base, starters } = draft
  validateHud(design)
  if (!Array.isArray(starters) || starters.length > maxOrbs * maxActions) throw Error('Invalid HUD starters.')
  const before = optional(root, hudFile)
  if ((before === null ? null : fingerprint(before)) !== base)
    throw Error('HUD changed outside LostEngine. Discard this draft and reopen the designer.')
  if (before === null) creationTarget(root, hudFile)
  const { patches, inputs } = await resolveHud(root, design, starters)
  const after = JSON.stringify(design, null, 2) + '\n'
  if (before !== after)
    patches.push(
      before === null ? { file: hudFile, create: true, before: '', after } : { file: hudFile, before, after },
    )
  else inputs.set(hudFile, before)
  const warnings: string[] = []
  for (const [i, orb] of design.orbs.entries()) {
    const b = orbBounds(orb)
    if (b.x < 67 && b.y < 37 && b.x + b.width > 34 && b.y + b.height > 4)
      warnings.push(orb.name + ' overlaps the compass.')
    for (const other of design.orbs.slice(i + 1)) {
      const a = orbBounds(other)
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
        warnings.push(other.name + ' may cover ' + orb.name + '.')
    }
  }
  return { patches, inputs, warnings }
}

export async function compileHud(root: string) {
  const { design } = readDesign(root)
  if (!design?.orbs.length) return
  return (await resolveHud(root, design)).packed
}
