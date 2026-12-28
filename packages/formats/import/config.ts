import { hsl15 } from '../colour.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { distance, rgbOf } from './palette.ts'
import { UnsupportedMotion } from './animation.ts'

export type Fields = Record<string, string>
export type Part = { id: string; shape: number }
export type SourcePaint = {
  pairs: [number, number][]
  textures?: Map<number, number>
  bake?: boolean
}
export const paintWarnings = {
  replacement: 'Replacement colours approximated in RGB15',
  colour: 'These colours require private model copies with the substitutions applied to their faces',
  material: 'Material substitutions require private model copies. Baked surfaces use static colours',
}
const rgb = new Map<number, number>()
const higherCodes = new Map<number, number>()
for (let n = 32767; n >= 0; n--) {
  const word = hsl15(n)
  const previous = rgb.get(word)
  if (n < 100 && previous !== undefined && previous >= 100) higherCodes.set(word, previous)
  rgb.set(word, n)
}
function sourceColour(word: number) {
  const code = rgb.get(word)
  check(
    code !== undefined,
    'Unrepresentable recolour source ' + word + '. Changing it could repaint other faces.',
  )
  return code
}
// Compare the colours the client will actually display after the compiler
// packs RGB15. Quantizing the preview RGB directly would apply gamma twice.
const representable = [...rgb, ...higherCodes].map(([word, code]) => ({ code, colour: rgbOf(word) }))
const approximations = new Map<number, number>()
function replacement(value: number, index: number, metadata: Fields, losses?: Set<string>, minimum = 0) {
  const exact = rgb.get(value)
  if (!losses || (exact !== undefined && exact >= minimum)) return exact
  if (higherCodes.has(value)) return higherCodes.get(value)
  metadata['recolour ' + index] = String(value)
  losses.add(paintWarnings.replacement)
  const key = minimum * 65536 + value
  const cached = approximations.get(key)
  if (cached !== undefined) return cached
  const colour = rgbOf(value)
  let best = Infinity,
    code = 0
  for (const p of representable) {
    if (p.code < minimum) continue
    const score = distance(colour, p.colour)
    if (score < best) {
      best = score
      code = p.code
    }
  }
  approximations.set(key, code)
  return code
}

function recolours(
  r: R,
  kind: string,
  fields: Fields,
  metadata: Fields,
  losses?: Set<string>,
  paint?: SourcePaint,
  legacy = false,
) {
  const n = r.u8()
  const pairs = Array.from({ length: n }, (): [number, number] => [r.u16(), r.u16()])
  const direct = (s: number, d: number) => (kind === 'npc' || kind === 'obj') && s < 100 && d < 100
  const limit = kind === 'spotanim' || kind === 'idk' ? 6 : 9
  if (paint) {
    check(!paint.pairs.length, 'Duplicate colour table')
    paint.pairs = pairs
    if (losses && (n > limit || pairs.some(([s, d]) => !direct(s, d) && !rgb.has(s)))) {
      paint.bake = true
      metadata['Face colours'] = pairs.map(([s, d]) => s + ' → ' + d).join(', ')
      losses.add(paintWarnings.colour)
      return
    }
  }
  check(n <= limit, 'Too many recolours')
  for (const [j, [a, d]] of pairs.entries()) {
    const i = j + 1
    if (legacy && kind === 'loc' && a < 50 && d < 50) {
      fields['retex' + i + 's'] = String(a)
      fields['retex' + i + 'd'] = String(d)
      continue
    }
    const raw = direct(a, d)
    const threshold = kind === 'npc' || kind === 'obj'
    let src = raw ? a : sourceColour(a)
    if (losses && !raw && threshold && src < 100 && (rgb.get(d) ?? 0) < 100) src = higherCodes.get(a) ?? src
    // The packer writes two low numbers verbatim, bypassing RGB15.
    const dst = raw ? d : replacement(d, i, metadata, losses, threshold && src < 100 ? 100 : 0)
    check(dst !== undefined && (raw || !threshold || src >= 100 || dst >= 100), 'Unrepresentable recolour')
    fields['recol' + i + 's'] = String(src)
    fields['recol' + i + 'd'] = String(dst)
  }
}
function textures(r: R, paint: SourcePaint) {
  check(!paint.textures, 'Duplicate texture table')
  paint.textures = new Map()
  for (let n = r.u8(); n; n--) {
    const from = r.u16(),
      to = r.u16()
    check(from !== 65535, 'Cannot create texture axes on previously untextured faces')
    check(!paint.textures.has(from) || paint.textures.get(from) === to, 'Conflicting texture substitutions')
    paint.textures.set(from, to)
  }
}
const simple: Record<string, Record<number, string>> = {
  loc: {
    14: 'width:b',
    15: 'length:b',
    18: 'blockrange:no',
    19: 'active:t',
    21: 'hillskew:yes',
    22: 'sharelight:yes',
    23: 'occlude:yes',
    24: 'anim:a',
    60: 'mapfunction:h',
    68: 'mapscene:h',
    28: 'wallwidth:b',
    29: 'ambient:s',
    39: 'contrast:s',
    62: 'mirror:yes',
    64: 'shadow:no',
    65: 'resizex:h',
    66: 'resizey:h',
    67: 'resizez:h',
    70: 'offsetx:i',
    71: 'offsety:i',
    72: 'offsetz:i',
    73: 'forcedecor:yes',
    74: 'breakroutefinding:yes',
    75: 'raiseobject:t',
  },
  npc: {
    12: 'size:b',
    13: 'readyanim:a',
    14: 'walkanim:a',
    90: 'resizex:h',
    91: 'resizey:h',
    92: 'resizez:h',
    102: 'headicon:h',
    93: 'minimap:no',
    95: 'vislevel:h',
    97: 'resizeh:h',
    98: 'resizev:h',
    99: 'alwaysontop:yes',
    100: 'ambient:s',
    101: 'contrast:s',
    103: 'turnspeed:h',
  },
  obj: {
    1: 'model:m',
    4: '2dzoom:h',
    5: '2dxan:h',
    6: '2dyan:h',
    7: '2dxof:i',
    8: '2dyof:i',
    10: 'code10:h',
    11: 'stackable:yes',
    12: 'cost:l',
    16: 'members:yes',
    23: 'manwear:w',
    24: 'manwear2:m',
    25: 'womanwear:w',
    26: 'womanwear2:m',
    65: 'tradeable:yes',
    78: 'manwear3:m',
    79: 'womanwear3:m',
    90: 'manhead:m',
    91: 'womanhead:m',
    92: 'manhead2:m',
    93: 'womanhead2:m',
    95: '2dzan:h',
    110: 'resizex:h',
    111: 'resizey:h',
    112: 'resizez:h',
    113: 'ambient:s',
    114: 'contrast:s',
    115: 'team:b',
  },
}

function text(r: R, legacy: boolean) {
  if (!legacy) return r.str()
  const end = r.data.indexOf(10, r.pos)
  check(end !== -1, 'Unterminated legacy string')
  const value = r.data.toString('latin1', r.pos, end)
  r.pos = end + 1
  return value
}
// Reference-only data is exposed in Properties. Cache category, parameter
// and cursor IDs are private to a client build and cannot be assigned to
// an older server's symbols.
type Motion = { ready?: number; walk?: number; back?: number; left?: number; right?: number }
function named(
  kind: string,
  b: Buffer,
  profile: string,
  motions: Map<number, Motion>,
  losses?: Set<string>,
  paint?: SourcePaint,
) {
  const legacy = profile === 'legacy'
  const hd = profile === '681',
    r = new R(b),
    fields: Fields = {},
    metadata: Fields = {},
    parts: Part[] = [],
    refs = new Map<string, number[]>()
  const model = () => (hd ? r.wide() : r.u16())
  for (let op = r.u8(); op; op = r.u8()) {
    if (!legacy && op === 249) {
      for (let i = r.u8(); i; i--) {
        const t = r.u8(),
          id = r.u24()
        check(t <= 1, 'Invalid parameter type')
        metadata['param ' + id] = t ? r.str() : String(r.i32())
      }
    } else if (
      profile === 'os217' &&
      ((kind === 'npc' && op === 18) || (kind === 'obj' && op === 94) || (kind === 'loc' && op === 61))
    ) {
      metadata.category = String(r.u16())
    } else if (kind === 'obj' && profile === 'os217' && op === 148) metadata.placeholder = String(r.u16())
    else if (kind === 'obj' && profile === 'os217' && op === 42) metadata.shiftClick = String(r.s())
    else if (kind === 'obj' && (hd || profile === 'os217') && op === 139) metadata.variant = String(r.u16())
    else if (kind === 'obj' && (hd || profile === '500') && op === 121) metadata.lent = String(r.u16())
    else if (kind === 'obj' && hd && [125, 126].includes(op)) {
      const x = r.s(),
        y = r.s(),
        z = r.s(),
        key = op === 125 ? 'manwear' : 'womanwear'
      const part = refs.get(key)
      check(part, 'Missing wearable model for offsets')
      if (x || z) {
        check(losses, 'HD wearable offsets')
        metadata[key + ' offset'] = [x, y, z].join(', ')
        losses.add('Kept vertical wear offset only for ' + key + ' · check fit on the character')
      }
      part[1] = y
    } else if (kind === 'obj' && hd && op >= 127 && op <= 130)
      metadata['cursor ' + op] = r.u8() + ', ' + r.u16()
    else if (kind === 'npc' && hd && op === 127) {
      const id = r.u16(),
        motion = motions.get(id)
      check(motion, 'Unsupported movement set ' + id)
      if (motion.ready !== undefined) refs.set('readyanim', [motion.ready])
      const { walk, left, right, back } = motion
      if (walk !== undefined)
        refs.set(
          'walkanim',
          left !== undefined && right !== undefined && back !== undefined
            ? [walk, back, left, right]
            : [walk],
        )
      metadata.movementSet = String(id)
    } else if (kind === 'npc' && hd && op === 119) metadata.walkMask = String(r.u8())
    else if (kind === 'npc' && hd && op === 125) metadata.direction = String(r.u8())
    else if (kind === 'npc' && hd && (op === 135 || op === 136))
      metadata['cursor ' + op] = r.u8() + ', ' + r.u16()
    else if (kind === 'npc' && hd && op === 137) metadata.attackCursor = String(r.u16())
    else if (kind === 'loc' && hd && (op === 99 || op === 100))
      metadata['cursor ' + op] = r.u8() + ', ' + r.u16()
    else if (kind === 'npc' && hd && (op === 158 || op === 159)) metadata.optionPriority = String(159 - op)
    else if (kind === 'npc' && hd && op === 163) metadata.slayerType = String(r.u8())
    else if (kind === 'npc' && hd && op >= 150 && op <= 154)
      metadata['members option ' + (op - 149)] = r.str()
    else if (kind === 'loc' && hd && op === 103) fields.occlude = 'no'
    else if (kind === 'loc' && !legacy && op === 27) fields.blockwalk = 'yes'
    else if (legacy && op === 3) fields.desc = text(r, true)
    else if (kind === 'obj' && (op === 97 || op === 98))
      refs.set(op === 97 ? 'certlink' : 'certtemplate', [r.u16()])
    else if (kind === 'obj' && op >= 100 && op < 110) refs.set('count' + (op - 99), [r.u16(), r.u16()])
    else if (kind === 'obj' && op === 96 && hd) {
      const priority = r.u8()
      if (priority) {
        check(losses, 'Non-default item render priority')
        metadata.renderPriority = String(priority)
        losses.add('Non-default item render priority removed')
      }
    } else if (op === 2) fields.name = text(r, legacy)
    else if (op >= 30 && op <= (kind === 'obj' ? 39 : 34))
      fields[op >= 35 ? 'iop' + (op - 34) : 'op' + (op - 29)] = text(r, legacy)
    else if (op === 40) recolours(r, kind, fields, metadata, losses, paint, legacy)
    else if (op === 41 && !legacy && paint) textures(r, paint)
    else if (op === 41 && !legacy && kind === 'loc') {
      const n = r.u8()
      const first = Object.keys(fields).filter((k) => /^recol\ds$/.test(k)).length
      check(first + n <= 9, 'Too many colour and texture substitutions')
      for (let i = 1; i <= n; i++)
        for (const side of ['s', 'd']) fields['retex' + (first + i) + side] = String(r.u16())
    } else if (kind === 'loc' && (op === 1 || op === 5)) {
      check(!parts.length && (!hd || op === 1), 'Alternate model list')
      for (let n = r.u8(); n; n--) {
        if (hd) {
          const shape = r.u8()
          for (let j = r.u8(); j; j--) parts.push({ id: String(model()), shape })
        } else parts.push({ id: String(model()), shape: op === 1 ? r.u8() : 10 })
      }
    } else if (kind === 'loc' && op === 17) {
      fields.blockwalk = 'no'
      if (!legacy) fields.blockrange = 'no'
    } else if (kind === 'loc' && op === 69) {
      const v = r.u8()
      check([14, 13, 11, 7].includes(v), 'Directional flags')
      fields.forceapproach = ['north', 'east', 'south', 'west'][[14, 13, 11, 7].indexOf(v)]
    } else if (kind === 'npc' && (op === 1 || op === 60)) {
      const n = r.u8()
      for (let j = 1; j <= n; j++) refs.set((op === 1 ? 'model' : 'head') + j, [model()])
    } else if (kind === 'npc' && op === 17)
      refs.set(
        'walkanim',
        Array.from({ length: 4 }, () => r.u16()),
      )
    else if (kind === 'obj' && profile === 'os217' && [13, 14, 27].includes(op)) {
      const slot = [
        'hat',
        'back',
        'front',
        'righthand',
        'torso',
        'lefthand',
        'arms',
        'legs',
        'head',
        'hands',
        'feet',
        'jaw',
        'ring',
        'quiver',
      ][r.u8()]
      check(slot, 'Unknown wear slot')
      fields[op === 13 ? 'wearpos' : op === 14 ? 'wearpos2' : 'wearpos3'] = slot
    } else if (kind === 'obj' && op === 75 && profile === 'os217') fields.weight = r.short() + 'g'
    else {
      check(
        legacy ||
          !(
            (kind === 'npc' && [90, 91, 92, 102].includes(op)) ||
            (kind === 'obj' && op === 10) ||
            (kind === 'loc' && op === 60 && profile === 'os217')
          ),
        'Unknown revision-specific opcode ' + op,
      )
      const spec = simple[kind][op]
      check(spec, 'Unsupported ' + kind + ' opcode ' + op)
      const [key, t] = spec.split(':')
      if (t === 'm' || t === 'w') {
        const id = model()
        refs.set(key, t === 'm' ? [id] : [id, hd ? 0 : r.s()])
      } else if (t === 'a') refs.set(key, [hd ? r.wide() : r.u16()])
      else if (t === 't') {
        const n = r.u8()
        check(n <= 1, 'Non-boolean flag')
        fields[key] = n ? 'yes' : 'no'
      } else
        fields[key] = String(
          t === 'b'
            ? r.u8()
            : t === 'h'
              ? r.u16()
              : t === 's'
                ? r.s()
                : t === 'i'
                  ? r.short()
                  : t === 'l'
                    ? r.i32()
                    : t,
        )
    }
  }
  r.end()
  check(!refs.has('certtemplate'), 'Certificate requires server-side links')
  refs.delete('certlink') // Generated by the destination compiler from the base item.
  for (const [k, ids] of refs) fields[k] = ids.join(',')
  if (kind === 'npc' && (!fields.vislevel || fields.vislevel === '0')) fields.vislevel = 'hide'
  if (!legacy && kind === 'loc' && parts.some((p) => p.shape === 22)) {
    if (fields.blockwalk === 'yes')
      check(
        fields.active === 'yes' || (!fields.active && Object.keys(fields).some((k) => /^op/.test(k))),
        'Floor decoration collision requires an active loc',
      )
    else fields.blockwalk = 'no'
  }
  return { fields, parts, metadata }
}
function sequence(b: Buffer, profile: string, metadata: Fields) {
  const legacy = profile === 'legacy'
  const r = new R(b),
    fields: Fields = {},
    frames: number[] = [],
    delays: number[] = []
  for (let op = r.u8(); op; op = r.u8()) {
    if (legacy && op === 1) {
      const n = r.u8()
      for (let i = 1; i <= n; i++) {
        frames.push(r.u16())
        const other = r.u16()
        if (other !== 65535) fields['iframe' + i] = String(other)
        delays.push(r.u16())
      }
    } else if (op === 1) {
      const n = r.u16()
      if (!n && profile === 'os217') throw new UnsupportedMotion('No traditional frames')
      check(n > 0, 'No traditional frames')
      check(n <= 255 && !frames.length, 'Frame count')
      for (let i = 0; i < n; i++) delays.push(r.u16())
      for (let i = 0; i < n; i++) frames.push(r.u16())
      for (let i = 0; i < n; i++) frames[i] += 65536 * r.u16()
    } else if (op === 2) fields.loops = String(r.u16())
    else if (op === 3) fields.walkmerge = Array.from(r.bytes(r.u8()), (n) => 'label_' + n).join(',')
    else if (op === 4) fields.reachforward = 'yes'
    else if (op === 5) fields.priority = String(r.u8())
    else if (op === 6 || op === 7) {
      const id = r.u16()
      const field = op === 6 ? 'replaceheldleft' : 'replaceheldright'
      if (profile === '681') fields[field] = id === 65535 ? 'hide' : String(id)
      else {
        check(!id || id >= 512, 'Unsupported equipment override')
        fields[field] = id ? String(id - 512) : 'hide'
      }
    } else if (op === 8) fields.maxloops = String(r.u8())
    else if (op >= 9 && op <= 11) {
      const value = r.u8()
      check(value < 3, 'Sequence mode')
      fields[['preanim_move', 'postanim_move', 'duplicatebehaviour'][op - 9]] = [
        ['delaymove', 'delayanim', 'merge'],
        ['delaymove', 'abortanim', 'merge'],
        ['0', 'reset', 'reset_loop'],
      ][op - 9][value]
    } else if (!legacy && op === 12) {
      const count = r.u8()
      const ids = Array.from({ length: count }, () => r.u16())
      for (let i = 0; i < count; i++) {
        const group = r.u16()
        if (ids[i] === 65535) continue
        check(i < frames.length, 'Interface frame outside the sequence')
        fields['iframe' + (i + 1)] = String(group * 65536 + ids[i])
      }
    } else if (!legacy && op === 13) {
      const grouped = profile === '500' || profile === '681'
      const count = grouped ? r.u16() : r.u8()
      check(count <= 255, 'Sound cue count')
      const sounds = []
      for (let i = 1; i <= count; i++) {
        const n = grouped ? r.u8() : 1
        if (!n) continue
        const sound = r.u24()
        const rest = Array.from({ length: n - 1 }, () => r.u16())
        if (sound) sounds.push(i + '=' + [sound, ...rest].join(','))
      }
      if (sounds.length) metadata.frameSounds = sounds.join(' / ')
    } else if ((profile === '681' && [14, 15, 18].includes(op)) || (profile === '500' && op === 14)) {
      metadata['sequence flag ' + op] = 'yes'
    } else if (profile === '681' && op === 19) {
      metadata['volume ' + r.u8()] = String(r.u8())
    } else if (profile === '681' && op === 20) {
      metadata['sound range ' + r.u8()] = r.u16() + ', ' + r.u16()
    } else if (profile === 'os217' && op === 14) throw new UnsupportedMotion('Skeletal curve sequence')
    else throw Error('Unsupported sequence opcode ' + op)
  }
  r.end()
  check(
    frames.length &&
      (legacy || delays.every((n) => n > 0)) &&
      Number(fields.priority ?? 0) <= 10 &&
      Number(fields.loops ?? 0) <= 1000,
    'Invalid sequence values',
  )
  frames.forEach((id, i) => {
    fields['frame' + (i + 1)] = String(id)
    if (delays[i]) fields['delay' + (i + 1)] = String(delays[i])
  })
  return fields
}
const kitParts = [
  'man_hair',
  'man_jaw',
  'man_torso',
  'man_arms',
  'man_hands',
  'man_legs',
  'man_feet',
  'woman_hair',
  'woman_jaw',
  'woman_torso',
  'woman_arms',
  'woman_hands',
  'woman_legs',
  'woman_feet',
]

// Build 681 resolves common idle and walking sequences via the base
// animation set in archive 2, group 32. Keep unknown layouts unavailable.
export function movement(bytes: Buffer): Motion {
  const r = new R(bytes)
  const motion: Motion = {}
  const id = () => {
    const n = r.wide()
    return n === 32767 ? undefined : n
  }
  for (let op = r.u8(); op; op = r.u8()) {
    if (op === 1) {
      motion.ready = id()
      motion.walk = id()
    } else if (op === 40) motion.back = id()
    else if (op === 41) motion.left = id()
    else if (op === 42) motion.right = id()
    else if (
      (op >= 2 && op <= 9) ||
      op === 26 ||
      (op >= 38 && op <= 51) ||
      [30, 32, 33, 35, 36, 54].includes(op)
    )
      r.u16()
    else if ([29, 31, 34, 37].includes(op)) r.u8()
    else if (op === 53) continue
    else throw Error('Unsupported movement component')
  }
  r.end()
  return motion
}
export function config(
  kind: string,
  data: Buffer,
  profile: string,
  motions = new Map<number, Motion>(),
  losses?: Set<string>,
  paint?: SourcePaint,
): { fields: Fields; parts?: Part[]; symbol?: string; metadata?: Fields } {
  const legacy = profile === 'legacy',
    hd = profile === '681'
  if (['obj', 'npc', 'loc'].includes(kind)) return named(kind, data, profile, motions, losses, paint)
  const metadata: Fields = {}
  if (kind === 'seq') {
    return { fields: sequence(data, profile, metadata), metadata }
  }
  const r = new R(data),
    fields: Fields = {}
  const model = () => String(hd ? r.wide() : r.u16())
  let symbol: string | undefined
  if (kind === 'overlay') fields.overlay = 'yes'
  for (let op = r.u8(); op; op = r.u8()) {
    if (['overlay', 'underlay', 'flo'].includes(kind)) {
      if (op === 1) fields.colour = '0x' + r.u24().toString(16).padStart(6, '0')
      else if (op === 2 && kind !== 'underlay') fields.texture = String(r.u8())
      else if ((hd || profile === '500') && (kind === 'underlay' ? op === 2 : op === 3)) {
        const texture = r.u16()
        if (texture !== 65535) fields.texture = String(texture)
      } else if (op === 3 && legacy) fields.overlay = 'yes'
      else if (op === 5 && kind !== 'underlay') fields.occlude = 'no'
      else if (op === 6 && legacy) symbol = text(r, true)
      else if (!legacy && op === 7 && kind === 'overlay')
        metadata.mapColour = '0x' + r.u24().toString(16).padStart(6, '0')
      else if (hd || profile === '500') {
        if ((kind === 'underlay' && op === 3) || (kind === 'overlay' && op === 9))
          metadata.materialScale = String(r.u16())
        else if (kind === 'underlay' && hd && (op === 4 || op === 5)) metadata['underlay flag ' + op] = 'yes'
        else if (kind === 'overlay' && [8, 10, 12].includes(op)) metadata['overlay flag ' + op] = 'yes'
        else if (kind === 'overlay' && op === 11) metadata.priority = String(r.u8())
        else if (kind === 'overlay' && op === 13)
          metadata.waterColour = '0x' + r.u24().toString(16).padStart(6, '0')
        else if (kind === 'overlay' && op === 14) metadata.waterScale = String(r.u8())
        else if (hd && kind === 'overlay' && op === 16) metadata.waterIntensity = String(r.u8())
        else throw Error('Unsupported floor opcode ' + op)
      } else throw Error('Unsupported floor opcode ' + op)
    } else if (kind === 'idk' && op === 1) {
      fields.type = kitParts[r.u8()]
      check(fields.type, 'Unknown identity kit type')
    } else if (kind === 'idk' && op === 2) {
      const n = r.u8()
      for (let i = 1; i <= n; i++) fields['model' + i] = model()
    } else if (kind === 'idk' && op === 3) fields.disable = 'yes'
    else if (kind === 'idk' && op >= 60 && op < 65) fields['head' + (op - 59)] = model()
    else if (kind === 'spotanim' && op === 1) fields.model = model()
    else if (kind === 'spotanim' && op === 2) fields.anim = model()
    else if (kind === 'spotanim' && op >= 4 && op <= 8) {
      // Content accepts signed lighting values and writes their low byte verbatim.
      const value = op < 7 ? r.u16() : r.s()
      check(op !== 6 || value <= 360, 'Unsupported effect angle')
      fields[['resizeh', 'resizev', 'angle', 'ambient', 'contrast'][op - 4]] = String(value)
    } else if ((kind === 'idk' || kind === 'spotanim') && op === 41 && !legacy && paint) textures(r, paint)
    else if ((kind === 'idk' || kind === 'spotanim') && op >= 40 && op <= 55) {
      check(legacy ? op % 10 < 6 : op === 40, 'Unsupported recolour layout')
      if (!legacy) recolours(r, kind, fields, metadata, losses, paint)
      else {
        const value = rgb.get(r.u16())
        check(value !== undefined, 'Unrepresentable recolour')
        fields['recol' + ((op % 10) + 1) + (op >= 50 ? 'd' : 's')] = String(value)
      }
    } else if (kind === 'varp' && op === 5) fields.clientcode = String(r.u16())
    else if (kind === 'varbit' && op === 1) {
      fields.basevar = String(r.u16())
      const start = r.u8(),
        end = r.u8()
      check(start <= end && end < 32, 'Invalid bit range')
      fields.startbit = String(start)
      fields.endbit = String(end)
    } else if (kind === 'inv' && op === 2) fields.size = String(r.u16())
    else throw Error('Unsupported ' + kind + ' opcode ' + op)
  }
  r.end()
  check(Object.keys(fields).length, 'Empty definition')
  return { fields, symbol, metadata }
}
