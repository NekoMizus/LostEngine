import path from 'node:path'
import { readSet } from '../formats/animation.ts'
import { decodeModel } from '../formats/model.ts'
import { readSynth } from '../formats/synth.ts'
import type { designSources } from './design.ts'
import { filePath, readAsset, readText, walk } from './files.ts'
import { orderIds } from './media.ts'

export function bossAssets(root: string, sources: ReturnType<typeof designSources>) {
  const { definition, inputs, pack, asset } = sources
  const files = [...walk(root, 'models'), ...walk(root, 'synth')]
  const models = new Set<string>(),
    sequences = new Set<string>(),
    sounds = new Set<string>()
  const frames = new Map<number, string>()
  function binary(kind: string, symbol: string, ext: string) {
    const matches = files.filter((f) => path.basename(f) === symbol + ext)
    if (matches.length !== 1 || !pack(kind).has(symbol))
      throw Error('Missing or ambiguous ' + kind + ' ' + symbol)
    return asset(matches[0])
  }
  function model(symbol: string) {
    if (models.has(symbol)) return
    const bytes = binary('model', symbol, '.ob2')
    try {
      decodeModel(bytes)
    } catch {
      throw Error('Invalid model ' + symbol)
    }
    models.add(symbol)
  }
  function sequence(symbol: string) {
    if (sequences.has(symbol)) return
    const { fields } = definition('seq', symbol)
    const count = Object.keys(fields).filter((k) => /^frame\d+$/.test(k)).length
    if (!count || count > 255) throw Error('Invalid sequence length for ' + symbol)
    for (let i = 1; i <= count; i++) {
      for (const key of ['frame' + i, 'iframe' + i]) {
        if (key.startsWith('i') && !fields[key]) continue
        const id = pack('anim').get(fields[key])
        if (id === undefined) throw Error('Missing ' + key + ' in ' + symbol)
        frames.set(id, fields[key])
      }
    }
    for (const held of [fields.replaceheldleft, fields.replaceheldright]) {
      if (held && held !== 'hide') definition('obj', held)
    }
    sequences.add(symbol)
  }
  function sound(symbol: string) {
    const bytes = binary('synth', symbol, '.synth')
    const file = 'pack/synth.order'
    const text = readText(root, file)
    inputs.set(file, text)
    const id = pack('synth').get(symbol)!
    if (id > 999 || orderIds(text).filter((n) => n === id).length !== 1)
      throw Error('Check synth.order for ' + symbol)
    try {
      readSynth(bytes)
    } catch {
      throw Error('Invalid sound ' + symbol)
    }
    sounds.add(symbol)
  }
  function projectile(symbol: string) {
    const { fields } = definition('spotanim', symbol)
    model(fields.model)
    if (fields.anim) sequence(fields.anim)
  }
  function resolveFrames() {
    // Frame IDs are in the leading table. A sequence can span several
    // animation sets and the set name need not match any frame name.
    const sets = new Set<string>()
    const found = new Set<number>()
    for (const file of files) {
      if (!file.endsWith('.anim')) continue
      const name = path.basename(file, '.anim')
      if (!pack('animset').has(name)) continue
      const bytes = readAsset(filePath(root, file))
      if (bytes.length < 2 || 2 + 3 * bytes.readUInt16BE() > bytes.length) continue
      for (let i = 0; i < bytes.readUInt16BE(); i++) {
        if (!frames.has(bytes.readUInt16BE(2 + 3 * i))) continue
        if (sets.has(name)) throw Error('Ambiguous animation set ' + name)
        inputs.set(file, bytes)
        sets.add(name)
        for (const f of readSet(bytes).frames) {
          if (frames.has(f.id) && found.has(f.id)) throw Error('Duplicate frame ' + frames.get(f.id))
          found.add(f.id)
        }
        break
      }
    }
    for (const [id, name] of frames) if (!found.has(id)) throw Error('Missing animation frame ' + name)
    return [
      'Sequences · ' + [...sequences].join(', '),
      'Models · ' + [...models].join(', '),
      'Sounds · ' + [...sounds].join(', '),
      frames.size + ' frames in ' + sets.size + ' animation sets',
    ]
  }
  return { model, sequence, sound, projectile, resolveFrames }
}
