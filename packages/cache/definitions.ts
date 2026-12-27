import { Reader } from './container.ts'
import type { Definition } from '../formats/definitions.ts'
// LostCity Client d19982a (500), src/config/*Type.decodeInner. Other profiles only
// use compatible layouts confirmed by the local importer and its 468, 681 and OS 217 samples.
const locations: Record<number, string> = {
  14: 'width:b',
  15: 'length:b',
  17: 'noWalkOrRangeBlock',
  18: 'noRangeBlock',
  19: 'active:b',
  21: 'hillSkew',
  22: 'shareLight',
  23: 'occlude',
  24: 'anim:h',
  27: 'wall',
  28: 'wallWidth:b',
  29: 'ambient:s',
  39: 'contrast:s',
  60: 'mapFunction:h',
  62: 'mirror',
  64: 'noShadow',
  65: 'resizeX:h',
  66: 'resizeY:h',
  67: 'resizeZ:h',
  68: 'mapScene:h',
  69: 'approach:b',
  70: 'offsetX:i',
  71: 'offsetY:i',
  72: 'offsetZ:i',
  73: 'forceDecor',
  74: 'breakRoute',
  75: 'raiseObject:b',
  78: 'sound:hb',
  81: 'skew:b',
  82: 'op82',
  88: 'op88',
  89: 'fixedAnimStart',
  90: 'op90',
  91: 'members',
  93: 'skewAmount:i',
  94: 'op94',
  95: 'op95',
}
const items: Record<number, string> = {
  1: 'model:h',
  4: 'zoom:h',
  5: 'rotationX:h',
  6: 'rotationY:h',
  7: 'offsetX:i',
  8: 'offsetY:i',
  11: 'stackable',
  12: 'cost:l',
  16: 'members',
  23: 'maleModel:hb',
  24: 'maleModel2:h',
  25: 'femaleModel:hb',
  26: 'femaleModel2:h',
  65: 'tradeable',
  78: 'maleModel3:h',
  79: 'femaleModel3:h',
  90: 'maleHead:h',
  91: 'femaleHead:h',
  92: 'maleHead2:h',
  93: 'femaleHead2:h',
  95: 'rotationZ:h',
  96: 'dummy:b',
  97: 'certificate:h',
  98: 'template:h',
  110: 'resizeX:h',
  111: 'resizeY:h',
  112: 'resizeZ:h',
  113: 'ambient:s',
  114: 'contrast:s',
  115: 'team:b',
  121: 'lentLink:h',
  122: 'lentTemplate:h',
  124: 'wearOffsets:biiiiii',
}
const npcs: Record<number, string> = {
  12: 'size:b',
  13: 'readyAnim:h',
  14: 'walkAnim:h',
  17: 'walkAnimations:hhhh',
  93: 'hideMinimap',
  95: 'combatLevel:h',
  97: 'resizeH:h',
  98: 'resizeV:h',
  99: 'alwaysOnTop',
  100: 'ambient:s',
  101: 'contrast:s',
  103: 'turnSpeed:h',
}
const npc500: Record<number, string> = {
  15: 'turnLeftAnim:h',
  16: 'turnRightAnim:h',
  102: 'headIcon:h',
  107: 'inactive',
  109: 'noWalkSmoothing',
  111: 'op111',
  113: 'op113:hh',
  114: 'op114:ss',
  115: 'op115:bb',
  119: 'op119:s',
}
const configs: Record<string, Record<number, string>> = {
  inv: { 2: 'size:h' },
  varp: { 5: 'clientCode:h' },
  param: { 1: 'type:b', 2: 'defaultInt:l', 5: 'defaultString:t' },
  enum: { 1: 'inputType:b', 2: 'outputType:b', 3: 'defaultString:t', 4: 'defaultInt:l' },
  underlay: { 1: 'colour:c', 2: 'material:h', 3: 'materialScale:h' },
  overlay: {
    1: 'colour:c',
    2: 'material:b',
    3: 'material:h',
    5: 'noOcclusion',
    7: 'mapColour:c',
    8: 'defaultWater',
    9: 'materialScale:h',
    10: 'op10',
    11: 'priority:b',
    12: 'blend',
    13: 'fogColour:c',
    14: 'fogScale:b',
  },
  kit: { 1: 'type:b', 3: 'disabled' },
  seq: {
    2: 'loops:h',
    4: 'reachForward',
    5: 'priority:b',
    6: 'leftHand:h',
    7: 'rightHand:h',
    8: 'maxLoops:b',
    9: 'preMove:b',
    10: 'postMove:b',
    11: 'duplicateBehaviour:b',
    14: 'op14',
  },
  spot: {
    1: 'model:h',
    2: 'anim:h',
    4: 'resizeH:h',
    5: 'resizeV:h',
    6: 'angle:h',
    7: 'ambient:b',
    8: 'contrast:b',
    9: 'hillSkew',
  },
}
const oldSchoolItems: Record<number, string> = {
  13: 'wearSlot:b',
  14: 'wearSlot2:b',
  27: 'wearSlot3:b',
  75: 'weightGrams:i',
}

export type Js5Profile = '500' | '468' | '681' | 'os217'
type Kind =
  | 'obj'
  | 'loc'
  | 'npc'
  | 'inv'
  | 'varp'
  | 'varbit'
  | 'kit'
  | 'underlay'
  | 'overlay'
  | 'param'
  | 'struct'
  | 'enum'
  | 'seq'
  | 'spot'
const common: Record<number, Kind> = { 1: 'underlay', 3: 'kit', 4: 'overlay', 5: 'inv', 16: 'varp' }
const grouped: Record<number, Kind> = { 6: 'loc', 9: 'npc', 10: 'obj', 12: 'seq', 13: 'spot', 14: 'varbit' }
const splitArchives: Record<number, [Kind, number]> = {
  16: ['loc', 256],
  18: ['npc', 128],
  19: ['obj', 256],
  20: ['seq', 128],
  21: ['spot', 256],
  22: ['varbit', 1024],
}
export function definitionLayout(profile: Js5Profile, archive: number, group: number) {
  const split = profile === '500' || profile === '681'
  if (archive === 2) {
    if (common[group]) return { kind: common[group], base: 0 }
    if (profile === '500' && group === 11) return { kind: 'param' as const, base: 0 }
    if (profile === '500' && group === 26) return { kind: 'struct' as const, base: 0 }
    if (!split && grouped[group]) return { kind: grouped[group], base: 0 }
  }
  if (!split) return
  if (profile === '500' && archive === 17) return { kind: 'enum' as const, base: group * 256 }
  const layout = splitArchives[archive]
  if (layout) return { kind: layout[0], base: group * layout[1] }
}

export class RecordFailure extends Error {
  status: 'unsupported' | 'damaged'
  offset: number
  opcode?: number
  partial: Definition
  constructor(message: string, partial: Definition, offset: number, opcode?: number, unsupported = false) {
    super(message + ' at byte ' + offset)
    this.status = unsupported ? 'unsupported' : 'damaged'
    this.partial = partial
    this.offset = offset
    this.opcode = opcode
  }
}
export function cacheDefinition(
  kind: Kind,
  id: number,
  data: Buffer,
  profile: Js5Profile = '500',
): Definition {
  const fields: Record<string, string> = {}
  const r = new Reader(data)
  const def = { kind, id, name: '', fields, symbol: kind + '_' + id, line: 0, file: 'cache' }
  const hd = profile === '681'
  const model = hd ? 'w' : 'h'
  function read(format: string) {
    return [...format]
      .map((c) => {
        switch (c) {
          case 'c':
            return '#' + r.u24().toString(16).padStart(6, '0')
          case 't':
            return r.str()
          case 'w':
            return r.wide()
          case 'l':
            return r.i32()
          case 'h':
            return r.u16()
          case 's':
            return (r.u8() << 24) >> 24
          case 'i':
            return (r.u16() << 16) >> 16
          default:
            return r.u8()
        }
      })
      .join(', ')
  }
  function list(format: string, n = r.u8()) {
    return Array.from({ length: n }, () => read(format)).join(' / ')
  }
  function schema(op: number) {
    if (kind === 'npc') return npcs[op] ?? (profile === '500' ? npc500[op] : undefined)
    if (kind === 'loc') {
      if (hd && op === 24) return 'anim:w'
      if (profile !== '500' && op >= 82) return
      return locations[op]
    }
    if (kind === 'obj') {
      if (profile === 'os217' && oldSchoolItems[op]) return oldSchoolItems[op]
      if (op >= 121 && profile !== '500') return
      if (hd && (op === 23 || op === 25)) return
      const field = items[op]
      return hd && field && /(?:model|head)\d?:h$/i.test(field) ? field.slice(0, -1) + 'w' : field
    }
    if (kind === 'spot' && hd && (op === 1 || op === 2)) return op === 1 ? 'model:w' : 'anim:w'
    if (profile !== '500') {
      if (kind === 'underlay' && op !== 1) return
      if (kind === 'overlay' && ![1, 2, 5].includes(op)) return
      if (kind === 'seq' && [6, 7, 14].includes(op)) return
      if (kind === 'spot' && op === 9) return
    }
    return configs[kind]?.[op]
  }
  function frames(count: number) {
    const ids = Array.from({ length: count }, () => r.u16())
    return ids.map((id) => id + 65536 * r.u16()).join(', ')
  }
  const named = kind === 'loc' || kind === 'npc' || kind === 'obj'
  while (r.pos < data.length) {
    const offset = r.pos
    const op = r.u8()
    try {
      if (op === 0) {
        if (r.pos !== data.length) throw new RecordFailure('Unexpected data after terminator', def, r.pos, op)
        return def
      }
      if (kind === 'seq' && op === 1) {
        const count = r.u16()
        fields.delays = list('h', count)
        fields.frames = frames(count)
      } else if (kind === 'seq' && op === 3) fields.walkMerge = list('b')
      else if (kind === 'seq' && op === 12 && profile === '500') fields.interfaceFrames = frames(r.u8())
      else if (kind === 'seq' && op === 13 && profile === '500') {
        fields.sounds = Array.from({ length: r.u16() }, () => {
          const count = r.u8()
          return count ? [r.u24(), ...Array.from({ length: count - 1 }, () => r.u16())].join(', ') : '—'
        }).join(' / ')
      } else if (kind === 'enum' && (op === 5 || op === 6)) {
        for (let i = r.u16(); i > 0; i--) fields['value ' + r.i32()] = read(op === 5 ? 't' : 'l')
      } else if (kind === 'kit' && op === 2) fields.models = list(model)
      else if (kind === 'kit' && op >= 60 && op < (profile === '500' ? 70 : 65))
        fields['head' + (op - 59)] = read(model)
      else if (kind === 'varbit' && op === 1) {
        fields.baseVar = read('h')
        const start = r.u8(),
          end = r.u8()
        if (start > end || end > 31) throw Error('Invalid bit range')
        fields.startBit = String(start)
        fields.endBit = String(end)
      } else if (named && op === 2) def.name = r.str()
      else if (named && op >= 30 && op < (kind === 'obj' ? 40 : 35)) fields['action' + (op - 29)] = r.str()
      else if (
        (named || kind === 'kit' || kind === 'spot') &&
        (op === 40 || op === 41 || (named && op === 42 && profile !== 'os217'))
      )
        fields[op === 40 ? 'recolours' : op === 41 ? 'textures' : 'palette'] = list(op === 42 ? 's' : 'hh')
      else if (kind === 'npc' && (op === 1 || op === 60)) fields[op === 1 ? 'models' : 'heads'] = list(model)
      else if (kind === 'loc' && hd && op === 1) {
        fields.models = Array.from({ length: r.u8() }, () => 'Shape ' + r.u8() + ' → ' + list(model)).join(
          ' · ',
        )
      } else if (kind === 'loc' && !hd && (op === 1 || op === 5)) fields.models = list(op === 1 ? 'hb' : 'h')
      else if (kind === 'loc' && !hd && (op === 77 || op === 92)) {
        fields.morph = read(op === 77 ? 'hh' : 'hhh')
        fields.variants = list('h', r.u8() + 1)
      } else if (kind === 'npc' && profile === '500' && (op === 106 || op === 118)) {
        fields.morph = read(op === 106 ? 'hh' : 'hhh')
        fields.variants = list('h', r.u8() + 1)
      } else if (kind === 'loc' && op === 79 && !hd) {
        fields.delays = read('hhb')
        fields.sounds = list('h')
      } else if (kind === 'obj' && op >= 100 && op <= 109) fields['stack' + (op - 99)] = read('hh')
      else if ((named || kind === 'struct') && op === 249) {
        for (let n = r.u8(); n > 0; n--) {
          const text = r.u8(),
            key = r.u24()
          if (text > 1) throw Error('Invalid parameter type')
          fields['param ' + key] = text ? r.str() : String(r.i32())
        }
      } else {
        const spec = schema(op)
        if (!spec) throw new RecordFailure('Unsupported opcode ' + op, def, offset, op, true)
        const [name, format] = spec.split(':')
        fields[name] = format ? read(format) : 'yes'
      }
    } catch (error) {
      if (error instanceof RecordFailure) throw error
      const reason = error instanceof RangeError ? 'Truncated operand' : (error as Error).message
      throw new RecordFailure(reason + ' for opcode ' + op, def, offset, op)
    }
  }
  throw new RecordFailure('Unterminated definition', def, r.pos)
}
