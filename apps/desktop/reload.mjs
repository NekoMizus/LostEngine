import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

// Called synchronously at the start of a world tick. Suspended states and stack frames retain
// their existing ScriptFile objects, so resuming a dialogue never restarts its handler.
export function replaceScripts(stage, provider, Packet, runner) {
  const file = path.join(stage, 'data/pack/server/script')
  const dat = fs.readFileSync(file + '.dat'),
    idx = fs.readFileSync(file + '.idx')
  const previous = {
    scripts: provider.scripts,
    scriptNames: provider.scriptNames,
    scriptLookup: provider.scriptLookup,
  }
  const count = previous.scripts.length
  // ScriptProvider treats incompatible versions and empty buffers as fatal startup errors.
  if (
    dat.length < 8 ||
    idx.length !== 4 + 4 * count ||
    idx.readUInt32BE(0) !== count ||
    dat.readUInt32BE(0) !== count ||
    dat.readUInt32BE(4) !== provider.COMPILER_VERSION
  )
    throw Error('Script table or compiler version changed. Restart Play.')
  let end = 8
  for (let i = 0; i < count; i++) {
    const size = idx.readUInt32BE(4 + i * 4)
    if (size && size < 16) throw Error('Incomplete compiled script ' + i)
    end += size
  }
  if (end !== dat.length) throw Error('Incomplete compiled script data.')
  try {
    const loaded = provider.parse(new Packet(dat), new Packet(idx))
    if (loaded < 1) throw Error('Candidate scripts did not decode.')
    for (let i = 0; i < count; i++) {
      const a = previous.scripts[i],
        b = provider.get(i)
      if (!a && !b) continue
      if (
        !a ||
        !b ||
        a.name !== b.name ||
        a.info.lookupKey !== b.info.lookupKey ||
        a.intArgCount !== b.intArgCount ||
        a.stringArgCount !== b.stringArgCount ||
        !isDeepStrictEqual(a.info.parameterTypes, b.info.parameterTypes) ||
        b.opcodes.some((op) => !runner.HANDLERS[op])
      )
        throw Error('Incompatible script ' + (a?.name || b.name) + '. Restart Play.')
    }
    return { message: 'Reloaded ' + loaded + ' scripts. Interact again.' }
  } catch (e) {
    Object.assign(provider, previous)
    throw e
  }
}
