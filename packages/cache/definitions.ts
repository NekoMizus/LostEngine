import { Reader } from './container.ts'
import type { Definition } from '../formats/definitions.ts'
// Fixed-width fields by revision 500 opcode. Unknown encodings stop the record at their offset.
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
  89: 'op89',
  90: 'op90',
  91: 'op91',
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
export function cacheDefinition(kind: 'obj' | 'loc', id: number, data: Buffer): Definition {
  const fields: Record<string, string> = {}
  const r = new Reader(data)
  const def = { kind, id, name: '', fields, symbol: kind + '_' + id, line: 0, file: 'cache' }
  function read(format: string) {
    return [...format]
      .map((c) =>
        c === 'l'
          ? r.i32()
          : c === 'h'
            ? r.u16()
            : c === 's'
              ? (r.u8() << 24) >> 24
              : c === 'i'
                ? (r.u16() << 16) >> 16
                : r.u8(),
      )
      .join(', ')
  }
  function list(format: string, n = r.u8()) {
    return Array.from({ length: n }, () => read(format)).join(' / ')
  }
  while (r.pos < data.length) {
    const op = r.u8()
    if (op === 0) return def
    if (op === 2) def.name = r.str()
    else if (op >= 30 && op < (kind === 'obj' ? 40 : 35)) fields['action' + (op - 29)] = r.str()
    else if (op === 40 || op === 41 || op === 42)
      fields[op === 40 ? 'recolours' : op === 41 ? 'textures' : 'palette'] = list(op === 42 ? 's' : 'hh')
    else if (kind === 'loc' && (op === 1 || op === 5)) fields.models = list(op === 1 ? 'hb' : 'h')
    else if (kind === 'loc' && (op === 77 || op === 92)) {
      fields.morph = read(op === 77 ? 'hh' : 'hhh')
      fields.variants = list('h', r.u8() + 1)
    } else if (kind === 'loc' && op === 79) {
      fields.delays = read('hhb')
      fields.sounds = list('h')
    } else if (kind === 'obj' && op >= 100 && op <= 109) fields['stack' + (op - 99)] = read('hh')
    else if (op === 249) {
      for (let n = r.u8(); n > 0; n--) {
        const text = r.u8(),
          key = r.u24()
        fields['param ' + key] = text ? r.str() : String(r.i32())
      }
    } else {
      const schema = (kind === 'obj' ? items : locations)[op]
      if (!schema) throw Error('Unsupported opcode ' + op + ' at ' + (r.pos - 1))
      const [name, format] = schema.split(':')
      fields[name] = format ? read(format) : 'yes'
    }
  }
  throw Error('Unterminated definition')
}
