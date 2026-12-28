import { slots, weightError } from '../../formats/item.ts'
import { check } from '../../cache/checks.ts'
import type { Fields } from '../../formats/import/config.ts'
import type { AssetKind } from './api.ts'

const client: Partial<Record<AssetKind, RegExp>> = {
  obj: /^(name|desc|i?op[1-5]|model|recol[1-9][sd]|2d(zoom|xan|yan|zan|xof|yof)|code10|stackable|cost|members|(wo)?man(wear[23]?|head2?)|count([1-9]|10)|resize[xyz]|ambient|contrast|team|wearpos[23]?|weight|tradeable)$/,
  npc: /^(name|desc|op[1-5]|(model|head)[1-9]\d?|size|recol[1-9][sd]|readyanim|walkanim|resize[xyzhv]|minimap|vislevel|alwaysontop|ambient|contrast|headicon|turnspeed)$/,
  loc: /^(name|desc|op[1-5]|model[2-5]?|re(col|tex)[1-9][sd]|width|length|blockwalk|blockrange|active|hillskew|sharelight|occlude|anim|wallwidth|ambient|contrast|mapfunction|mirror|shadow|resize[xyz]|mapscene|forceapproach|offset[xyz]|forcedecor|breakroutefinding|raiseobject)$/,
  seq: /^((i?frame|delay)[1-9]\d{0,2}|loops|priority|maxloops|reachforward|walkmerge|replaceheld(left|right)|(pre|post)anim_move|duplicatebehaviour)$/,
  idk: /^(type|disable|(model|head)[1-9]|recol[1-6][sd])$/,
  spotanim: /^(model|anim|resize[hv]|angle|ambient|contrast|recol[1-6][sd])$/,
  flo: /^(texture|colour|overlay|occlude)$/,
  varbit: /^(basevar|startbit|endbit)$/,
  varp: /^clientcode$/,
  inv: /^size$/,
}
export const definitions = Object.keys(client) as AssetKind[]
export function fieldsFor(kind: AssetKind, raw: Fields) {
  return Object.fromEntries(Object.entries(raw).filter(([field]) => client[kind]?.test(field)))
}

export function safeValue(value: string) {
  return value.length <= 2048 && value === value.trim() && !/[\x00-\x1f\x7f\[\]]|\/\/|\/\*|\*\//.test(value)
}

const booleans =
  /^(alwaysontop|members|minimap|tradeable|blockrange|blockwalk|active|hillskew|sharelight|occlude|mirror|shadow|forcedecor|breakroutefinding|raiseobject|stackable|reachforward|disable|overlay)$/
const numeric =
  /^(width|length|size|wallwidth|ambient|contrast|offset[xyz]|mapscene|mapfunction|resize[hvxyz]|turnspeed|headicon|vislevel|2d(zoom|[xyz]an|[xy]of)|team|cost|priority|loops|maxloops|delay\d+|angle|colour|recol\d[sd]|startbit|endbit|clientcode)$/
const byte = /^(width|length|wallwidth|team|maxloops)$/
function validNumber(kind: AssetKind, field: string, value: string) {
  if (field === 'vislevel' && value === 'hide') return true
  if (!/^(?:-?\d+|0x[0-9a-f]+)$/i.test(value)) return false
  const n = Number(value)
  if (!Number.isSafeInteger(n)) return false
  const range = (lo: number, hi: number) => n >= lo && n <= hi
  if (field === 'size') return range(1, kind === 'npc' ? 5 : 65535)
  if (/^resize/.test(field)) return range(1, kind === 'npc' || kind === 'spotanim' ? 512 : 65535)
  if (/^recol/.test(field)) return range(0, 32767)
  if (/^2d[xyz]an/.test(field)) return range(0, 2047)
  if (/^(2d[xy]of|offset[xyz])$/.test(field)) return range(-32768, 65535)
  if (byte.test(field)) return range(field === 'width' || field === 'length' ? 1 : 0, 255)
  if (field === 'ambient' || field === 'contrast') return range(-128, 127)
  if (field === 'angle') return range(0, 360)
  if (field === 'colour') return range(0, 0xffffff)
  if (field === 'cost') return range(0, 0x7fffffff)
  if (field === 'priority') return range(0, 10)
  if (field === 'loops') return range(0, 1000)
  if (field === 'startbit' || field === 'endbit') return range(0, 31)
  return range(0, 65535)
}
function validOption(k: string, v: string) {
  if (booleans.test(k)) return ['yes', 'no', 'true', 'false'].includes(v)
  if (k === 'forceapproach') return ['north', 'east', 'south', 'west'].includes(v)
  if (k === 'type') return /^(wo)?man_(hair|jaw|torso|arms|hands|legs|feet)$/.test(v)
  if (k === 'weight') return !weightError(v)
  if (k.startsWith('wearpos')) return slots.includes(v)
  if (k === 'preanim_move') return ['delaymove', 'delayanim', 'merge'].includes(v)
  if (k === 'postanim_move') return ['delaymove', 'abortanim', 'merge'].includes(v)
  if (k === 'duplicatebehaviour') return ['0', 'reset', 'reset_loop'].includes(v)
  if (k === 'walkmerge') {
    const labels = v.split(',')
    return labels.length <= 255 && labels.every((s) => /^label_\d+$/.test(s) && Number(s.slice(6)) <= 255)
  }
  if (/^count/.test(k))
    return /^[^,]+,\d+$/.test(v) && Number(v.split(',')[1]) >= 1 && Number(v.split(',')[1]) <= 65535
  if (/^(wo)?manwear$/.test(k))
    return /^[^,]+,-?\d+$/.test(v) && Number(v.split(',')[1]) >= -128 && Number(v.split(',')[1]) <= 255
  return true
}

export function fieldProblem(kind: AssetKind, fields: Fields) {
  for (const [k, v] of Object.entries(fields)) {
    if (!client[kind]?.test(k) || !safeValue(v)) return 'Unsupported field or value for ' + k
    if (numeric.test(k) ? !validNumber(kind, k, v) : !validOption(k, v))
      return 'Invalid ' + kind + ' value for ' + k
    if (/^re(col|tex)\d[sd]$/.test(k) && !fields[k.slice(0, -1) + (k.endsWith('s') ? 'd' : 's')])
      return 'Incomplete colour or texture pair ' + k
  }
  if (kind === 'seq' && (!fields.frame1 || Object.keys(fields).filter((k) => /^frame/.test(k)).length > 255))
    return 'Expected 1 to 255 frames'
  if (kind === 'spotanim' && !fields.model) return 'Missing effect model'
  if (kind === 'idk' && (!fields.type || !(fields.model1 || fields.head1)))
    return 'Missing kit body part or model'
  if (kind === 'varbit' && !(fields.basevar && fields.startbit && fields.endbit))
    return 'Incomplete variable range'
  if (kind === 'varp' && !fields.clientcode) return 'No client variable binding'
  if (kind === 'inv' && !fields.size) return 'No inventory size'
  return undefined
}

export function revisionIssue(revision: number, kind: string, field: string) {
  if (revision === 225) {
    if (kind === 'seq' && ['preanim_move', 'postanim_move', 'duplicatebehaviour'].includes(field)) return true
    if (kind === 'obj' && /^(resize[xyz]|ambient|contrast)$/.test(field)) return true
    if (kind === 'npc' && /^(ambient|contrast|headicon|alwaysontop)$/.test(field)) return true
  }
  if (
    revision < 254 &&
    ((kind === 'npc' && field === 'turnspeed') ||
      (kind === 'loc' && (field === 'raiseobject' || /^model\d/.test(field))))
  )
    return true
  if (revision < 245.2 && kind === 'loc' && field === 'breakroutefinding') return true
  return revision < 289 && kind === 'obj' && field === 'team'
}
const slotGroups = ['frame', 'model', 'head', 're(?:col|tex)', 'count'].map((prefix) => ({
  prefix,
  pattern: new RegExp('^' + prefix + '(\\d+)s?$'),
}))
export function checkFields(revision: number, kind: AssetKind, fields: Fields) {
  const issue = fieldProblem(kind, fields)
  check(!issue, issue!)
  for (const k of Object.keys(fields))
    check(!revisionIssue(revision, kind, k), 'Revision ' + revision + ' does not support ' + k)
  // Legacy scenery colours and textures share one substitution table.
  for (const { prefix, pattern } of slotGroups) {
    const slots = Object.keys(fields).flatMap((k) => {
      const match = pattern.exec(k)
      return match ? [Number(match[1])] : []
    })
    if (kind !== 'loc' || prefix !== 'model')
      check(
        !slots.length || (slots.length === Math.max(...slots) && new Set(slots).size === slots.length),
        'Missing or duplicate ' + (prefix.startsWith('re') ? 'colour or texture' : prefix) + ' slot.',
      )
  }
  if (kind === 'seq') {
    for (const field of Object.keys(fields)) {
      const index = /^(?:delay|iframe)(\d+)$/.exec(field)?.[1]
      if (index) check(fields['frame' + index], 'Missing sequence frame ' + index)
    }
  }
  if (kind === 'varbit')
    check(
      +fields.startbit >= 0 && +fields.endbit < 32 && +fields.startbit <= +fields.endbit,
      'Invalid variable range.',
    )
  if (kind === 'npc' && fields.walkanim)
    check([1, 4].includes(fields.walkanim.split(',').length), 'Invalid walk animation list')
}
