import fs from 'node:fs'
import path from 'node:path'

const fileOf = (script) => 'scripts/' + script.info.sourceFilePath.replaceAll('\\', '/')
const frame = (script, pc) => ({
  file: fileOf(script),
  name: script.name.slice(0, 128),
  line: script.lineNumber(pc) ?? 0,
  pc,
})
function excerpt({ file, line }) {
  const full = path.resolve('content', file)
  if (!line || !full.startsWith(path.resolve('content/scripts') + path.sep)) return []
  const start = Math.max(0, line - 3)
  try {
    return fs
      .readFileSync(full, 'utf8')
      .split(/\r?\n/)
      .slice(start, line + 2)
      .map((text, i) => ({ line: start + i + 1, text: text.slice(0, 240) }))
  } catch {
    // A missing preview must not abort the running script.
    return []
  }
}

export function installDebugger(provider, gate, send) {
  const points = new Map()
  let bindings = new Map()
  let token = 0
  let stepping
  // The client drops a silent connection after 15s. Count all stops in a single tick together.
  const budget = 9000
  let elapsed = 0
  function toggle({ point, source }) {
    const key = point.file + ':' + point.line
    if (points.has(key)) points.delete(key)
    else {
      if (points.size >= 32) throw Error('At most 32 breakpoints per session.')
      const matches = []
      for (const script of provider.scripts) {
        if (!script || fileOf(script) !== point.file) continue
        for (let i = 0; i < script.info.lines.length; i++) {
          const pc = script.info.pcs[i]
          if (
            script.info.lines[i] === point.line &&
            pc >= 0 &&
            pc < script.opcodes.length &&
            script.lineNumber(pc) === point.line
          )
            matches.push({ script, pc })
        }
      }
      if (!matches.length)
        throw Error('No instruction maps to line ' + point.line + '. Choose an executable line.')
      if (fs.readFileSync(path.resolve('content', point.file), 'utf8') !== source)
        throw Error('Source differs from the running build.')
      points.set(key, { point, matches })
    }
    bindings = new Map()
    for (const { matches } of points.values())
      for (const { script, pc } of matches) {
        if (!bindings.has(script)) bindings.set(script, new Set())
        bindings.get(script).add(pc)
      }
    return { breakpoints: Array.from(points.values(), (v) => v.point) }
  }
  function before(state) {
    const script = state.script,
      pc = state.pc + 1
    const step =
      stepping?.state.deref() === state &&
      (script !== stepping.script || pc <= stepping.pc || script.lineNumber(pc) !== stepping.line)
    if (!step && !bindings.get(script)?.has(pc)) return
    stepping = undefined
    const top = frame(script, pc)
    const frames = [top]
    for (let i = state.debugFp - 1; i >= 0 && frames.length < 16; i--) {
      const f = state.debugFrames[i]
      frames.push(frame(f.script, f.pc))
    }
    const pause = {
      token: ++token,
      frames,
      source: excerpt(top),
      remaining: budget - elapsed,
      integers: Array.from({ length: Math.min(16, script.intLocalCount) }, (_, i) => state.intLocals[i] ?? 0),
      strings: Array.from(
        { length: Math.min(16, script.stringLocalCount) },
        (_, i) => state.stringLocals[i]?.slice(0, 160) ?? null,
      ),
    }
    // Stop before ++pc. Preserve the entire synchronous interpreter and world call stack.
    const start = Date.now()
    Atomics.store(gate, 0, token)
    send({ event: 'debug', pause })
    Atomics.wait(gate, 0, token, Math.max(0, pause.remaining))
    const action = Atomics.exchange(gate, 0, 0)
    elapsed += Date.now() - start
    if (action === -2) stepping = { state: new WeakRef(state), script, pc, line: top.line }
    if (action > 0 || elapsed >= budget) {
      stepping = undefined
      points.clear()
      bindings.clear()
      send({ event: 'debug', warning: 'Auto-resumed to keep clients connected. Breakpoints cleared.' })
    } else send({ event: 'debug' })
  }
  globalThis.lostDebug = {
    before,
    takeDelay() {
      const delay = elapsed
      elapsed = 0
      return delay
    },
  }
  return { toggle }
}
