import { integer, assetLimit } from './legacy.ts'

type Event = { tick: number; tempo?: number; key?: number; velocity?: number }
export type Midi = {
  format: number
  tracks: number
  division: number
  duration: number
  notes: { time: number; key: number; velocity: number }[]
}

// Standard MIDI files with a single PPQN clock. Never interpret SysEx or external commands.
export function readMidi(bytes: Uint8Array): Midi {
  if (!(bytes instanceof Uint8Array) || bytes.length > assetLimit)
    throw Error('Expected a MIDI file of at most 1 MiB.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let p = 0,
    end = bytes.length
  function take(n: number) {
    const pos = p
    p += n
    if (p > end) throw Error('Truncated MIDI track or header.')
    return pos
  }
  const byte = () => view.getUint8(take(1))
  const u16 = () => view.getUint16(take(2))
  const u32 = () => view.getUint32(take(4))
  function variable() {
    let value = 0
    for (let i = 0; i < 4; i++) {
      const b = byte()
      value = value * 128 + (b & 127)
      if (b < 128) return value
    }
    throw Error('Invalid MIDI variable-length value.')
  }
  if (u32() !== 0x4d546864 || u32() !== 6) throw Error('Expected a standard MThd header.')
  const format = integer(u16(), 0, 1, 'MIDI format')
  const tracks = integer(u16(), 1, format === 0 ? 1 : 128, 'MIDI track count')
  const division = u16()
  if (!division || division > 32767)
    throw Error('Only ticks per quarter note are supported. Choose PPQN timing.')
  const events: Event[] = []
  let last = 0,
    total = 0
  for (let i = 0; i < tracks; i++) {
    if (u32() !== 0x4d54726b) throw Error('Missing MTrk chunk.')
    const length = u32()
    if (!length || length > end - p) throw Error('Truncated or empty MIDI track.')
    end = p + length
    let tick = 0,
      running = 0,
      closed = false
    while (p < end) {
      if (++total > 150000) throw Error('Too many MIDI events.')
      tick += variable()
      let status = byte()
      if (status < 128) {
        if (!running) throw Error('Invalid MIDI running status.')
        status = running
        p--
      }
      running = status < 240 ? status : 0
      if (status === 255) {
        const type = byte(),
          size = variable()
        if (type === 47) {
          if (size || p !== end) throw Error('Invalid end of track.')
          closed = true
        } else if (type === 81) {
          if (size !== 3) throw Error('Invalid tempo event.')
          const tempo = byte() * 65536 + u16()
          if (!tempo) throw Error('Invalid MIDI tempo.')
          events.push({ tick, tempo })
        } else take(size)
      } else if (status === 240 || status === 247) take(variable())
      else if (status >= 240) throw Error('Unsupported MIDI system event.')
      else {
        const code = status >> 4,
          a = byte(),
          b = code === 12 || code === 13 ? 0 : byte()
        if (a > 127 || b > 127) throw Error('Invalid MIDI event data.')
        if (code === 8 || code === 9)
          events.push({ tick, key: (status & 15) * 128 + a, velocity: code === 8 ? 0 : b })
      }
    }
    if (!closed) throw Error('Missing MIDI end of track.')
    last = Math.max(last, tick)
    end = bytes.length
  }
  if (p !== end) throw Error('Unexpected data after MIDI tracks.')
  let micros = 500000,
    tick = 0,
    duration = 0
  const notes: Midi['notes'] = []
  events.push({ tick: last })
  for (const event of events.sort((a, b) => a.tick - b.tick)) {
    duration += ((event.tick - tick) * micros) / (division * 1000000)
    if (duration > 3600) throw Error('MIDI duration exceeds one hour.')
    tick = event.tick
    if (event.tempo) micros = event.tempo
    if (event.key !== undefined && duration < 30)
      notes.push({ time: duration, key: event.key, velocity: event.velocity! })
  }
  return { format, tracks, division, duration, notes }
}

// Render the first 30 seconds of the selected file with a bounded polyphonic monitor.
export function midiPreview(midi: Midi, rate: number) {
  const output = new Float32Array(Math.ceil(Math.min(30, midi.duration) * rate))
  const voices = new Map<number, { start: number; frequency: number; gain: number }>()
  let next = 0
  for (let i = 0; i < output.length; i++) {
    const seconds = i / rate
    while (next < midi.notes.length && midi.notes[next].time <= seconds) {
      const { key, velocity, time } = midi.notes[next++]
      voices.delete(key)
      if (!velocity) continue
      if (voices.size === 32) voices.delete(voices.keys().next().value!)
      voices.set(key, { start: time, frequency: 440 * 2 ** (((key % 128) - 69) / 12), gain: velocity / 127 })
    }
    let value = 0
    for (const { start, frequency, gain } of voices.values()) {
      const t = seconds - start
      value += Math.sin(2 * Math.PI * frequency * t) * gain * Math.min(1, t * 200) * Math.exp(-t * 0.8)
    }
    output[i] = Math.tanh(value * 0.24)
  }
  return output
}
