import { integer } from './legacy.ts'

type Pair = [number, number]
type Envelope = { form: number; start: number; end: number; points: Pair[] }
type Pole = { low: Pair; high: Pair }
type Filter = { gain: Pair; bands: Pole[][]; points: Pair[] }
type Modulation = { speed: Envelope; depth: Envelope }
type Tone = {
  pitch: Envelope
  volume: Envelope
  vibrato?: Modulation
  tremolo?: Modulation
  gate?: Modulation
  voices: { gain: number; shift: number; delay: number }[]
  echo: number
  feedback: number
  length: number
  start: number
  filter?: Filter
}
export type Synth = { duration: number; tones: Tone[]; loop: Pair }

export function readSynth(bytes: Uint8Array): Synth {
  if (!(bytes instanceof Uint8Array) || bytes.length > 65535)
    throw Error('Expected a synth file up to 65535 bytes.')
  const { synth, size } = synthRecord(bytes)
  if (size !== bytes.length) throw Error('Unexpected trailing synth data.')
  return synth
}

// Legacy sounds.dat stores consecutive, self-delimiting synth records.
export function synthRecord(bytes: Uint8Array, withFilters = true, validate = true) {
  const offsets: number[] = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let p = 0
  function take(n: number) {
    p += n
    if (p > bytes.length) throw Error('Truncated synth data.')
    return p - n
  }
  const byte = () => view.getUint8(take(1))
  const word = () => view.getUint16(take(2))
  const int = () => view.getInt32(take(4))
  const pair = (): Pair => [word(), word()]
  const smart = (signed = false) =>
    bytes[p] < 128 ? byte() - (signed ? 64 : 0) : word() - (signed ? 49152 : 32768)
  const points = () => Array.from({ length: integer(byte(), 1, 255, 'Envelope points') }, pair)
  const envelope = (): Envelope => ({ form: byte(), start: int(), end: int(), points: points() })
  function optional<T>(read: () => T) {
    if (bytes[p]) return read()
    byte()
  }
  const modulation = () => optional(() => ({ speed: envelope(), depth: envelope() }))
  function filter(): Filter | undefined {
    const n = byte()
    if (!n) return
    const gain = pair(),
      mask = byte()
    const bands = [n >> 4, n & 15].map((count) =>
      Array.from({ length: integer(count, 0, 4, 'Filter pairs') }, () => {
        const low = pair()
        return { low, high: low }
      }),
    )
    bands.forEach((band, k) =>
      band.forEach((pole, i) => {
        if (mask & (1 << (4 * k + i))) pole.high = pair()
      }),
    )
    return { gain, bands, points: mask || gain[0] !== gain[1] ? points() : [[0, 0]] }
  }
  function tone(): Tone {
    const pitch = envelope(),
      volume = envelope()
    const vibrato = modulation(),
      tremolo = modulation(),
      gate = modulation()
    if (validate)
      for (const wave of [pitch, vibrato?.speed, tremolo?.speed])
        if (wave) integer(wave.form, 1, 4, 'Waveform')
    const voices: Tone['voices'] = []
    for (let gain = smart(); gain; gain = smart()) {
      if (voices.length >= 5) throw Error('At most five harmonics per tone.')
      voices.push({ gain, shift: smart(true), delay: smart() })
    }
    const echo = smart(),
      feedback = smart(),
      length = !validate ? word() : integer(word(), 1, 10000, 'Tone length in ms'),
      start = word()
    offsets.push(p)
    return {
      pitch,
      volume,
      vibrato,
      tremolo,
      gate,
      voices,
      echo,
      feedback,
      length,
      start,
      filter: withFilters ? filter() : undefined,
    }
  }
  const tones: Tone[] = []
  for (let i = 0; i < 10; i++) {
    const value = optional(tone)
    if (value) tones.push(value)
  }
  const loop = pair()
  if (p > 65535) throw Error('Synth record too large.')
  const duration = Math.max(0, ...tones.map((t) => t.start + t.length))
  if (validate) integer(duration, 1, 19998, 'Sound duration in ms')
  if (validate && (loop[0] > loop[1] || loop[1] > duration)) throw Error('Invalid synth loop.')
  return { size: p, offsets, synth: { tones, loop, duration: duration / 1000 } }
}

// Before revision 274 each tone ended immediately after its start time.
export function convertSynth(bytes: Uint8Array, withFilters: boolean) {
  const { offsets, size } = synthRecord(bytes, !withFilters)
  if (size !== bytes.length) throw Error('Unexpected trailing synth data.')
  const converted = new Uint8Array(size + offsets.length * (withFilters ? 1 : -1))
  let prev = 0,
    at = 0
  for (const offset of offsets) {
    converted.set(bytes.subarray(prev, offset), at)
    at += offset - prev
    if (withFilters) at++
    else if (bytes[offset]) throw Error('This client cannot play filtered sounds.')
    prev = offset + (withFilters ? 0 : 1)
  }
  converted.set(bytes.subarray(prev), at)
  return converted
}

// One pass at the client's sample rate. The audition does not repeat loop points.
export const sampleRate = 22050
const samples = (ms: number) => Math.floor((ms * sampleRate) / 1000)
function envelope(points: Pair[], length: number) {
  let i = 0,
    start = 0
  return (sample: number) => {
    while (i + 1 < points.length && sample >= Math.trunc((points[i + 1][0] * length) / 65536)) {
      i++
      start = sample
    }
    const from = points[i][1],
      to = points[i + 1]
    if (!to) return from
    return Math.trunc(
      from + ((to[1] - from) * (sample - start)) / (Math.trunc((to[0] * length) / 65536) - start),
    )
  }
}

function wave(shape: number, phase: number, amplitude: number) {
  const f = (phase & 32767) / 32768
  if (shape === 1) return f < 0.5 ? amplitude : -amplitude
  if (shape === 2) return Math.trunc(Math.sin(f * 2 * Math.PI) * amplitude)
  if (shape === 3) return Math.trunc((2 * f - 1) * amplitude)
  // Stable noise for repeatable auditions.
  return (Math.imul(Math.trunc(phase / 2607), 0x6d2b79f5) < 0 ? -1 : 1) * amplitude
}

function oscillator(shape: Envelope, length: number, ms: number, shift = 0) {
  let phase = 0
  const scale = (32.768 * ms) / length
  const base = Math.trunc(shape.start * scale)
  const range = Math.trunc((shape.end - shape.start) * scale * 2 ** (shift / 120))
  return (pitch: number, volume: number) => {
    const value = wave(shape.form, phase, volume)
    phase = (phase + base + (Math.imul(range, pitch) >> 16)) | 0
    return value
  }
}

function applyFilter(signal: Int32Array, filter: Filter) {
  const progress = envelope(filter.points, signal.length + 1)
  let forward: number[] = [],
    feedback: number[] = []
  for (let n = 0; n < signal.length; n++) {
    if (!(n % 128)) {
      const t = progress(n) / 65536
      const lerp = (a: number, b: number) => a + (b - a) * t
      const gain = 10 ** (-lerp(...filter.gain) / 6553.6)
      // Cascade pairs of conjugate poles/zeros into the two filter polynomials.
      const [a, b] = filter.bands.map((band) => {
        let coefficients = [1]
        for (const { low, high } of band) {
          const radius = 1 - 10 ** (-lerp(low[1], high[1]) / 13107.2)
          const hz = 32.703197 * 2 ** (lerp(low[0], high[0]) / 8192)
          const linear = -2 * radius * Math.cos((2 * Math.PI * hz) / sampleRate)
          const next = Array(coefficients.length + 2).fill(0)
          coefficients.forEach((value, i) => {
            next[i] += value
            next[i + 1] += linear * value
            next[i + 2] += radius * radius * value
          })
          coefficients = next
        }
        return coefficients
      })
      forward = a.map((c) => gain * c).reverse()
      feedback = b.slice(1)
    }
    let value = 0
    for (let i = 0; i < forward.length; i++) value += forward[i] * (signal[n + i] ?? 0)
    for (let i = 0; i < feedback.length && i < n; i++) value -= feedback[i] * signal[n - i - 1]
    signal[n] = value
  }
}

function generate(tone: Tone) {
  const length = samples(tone.length)
  const result = new Int32Array(length)
  if (tone.length < 10) return result
  const pitch = envelope(tone.pitch.points, length),
    volume = envelope(tone.volume.points, length)
  const modulation = (mod?: Modulation) => {
    if (!mod) return () => 0
    const rate = envelope(mod.speed.points, length),
      depth = envelope(mod.depth.points, length)
    const sample = oscillator(mod.speed, length, tone.length)
    return (i: number) => sample(rate(i), depth(i)) >> 1
  }
  const vibrato = modulation(tone.vibrato),
    tremolo = modulation(tone.tremolo)
  const voices = tone.voices.map((v) => ({
    start: samples(v.delay),
    gain: v.gain / 200,
    sample: oscillator(tone.pitch, length, tone.length, v.shift),
  }))
  for (let i = 0; i < length; i++) {
    const frequency = pitch(i) + vibrato(i)
    const level = volume(i) * (1 + tremolo(i) / 32768)
    for (const v of voices)
      if (i + v.start < length) result[i + v.start] += v.sample(frequency, Math.trunc(level * v.gain))
  }
  if (tone.gate) {
    const { speed, depth } = tone.gate
    const release = envelope(speed.points, length),
      attack = envelope(depth.points, length)
    let muted = true,
      elapsed = 0
    for (let i = 0; i < length; i++) {
      const off = release(i),
        on = attack(i)
      const threshold = speed.start + (((speed.end - speed.start) * (muted ? off : on)) >> 8)
      elapsed += 256
      if (elapsed >= threshold) {
        muted = !muted
        elapsed = 0
      }
      if (muted) result[i] = 0
    }
  }
  if (tone.echo && tone.feedback) {
    const delay = samples(tone.echo)
    for (let i = delay; i < length; i++)
      result[i] += Math.trunc(Math.imul(result[i - delay], tone.feedback) / 100)
  }
  if (tone.filter) applyFilter(result, tone.filter)
  return result
}

export function synthPreview(synth: Synth) {
  const raw = new Int8Array(Math.ceil(synth.duration * sampleRate))
  for (const tone of synth.tones) {
    const at = samples(tone.start)
    const data = generate(tone)
    for (let i = 0; i < data.length; i++) raw[at + i] += Math.max(-32768, Math.min(32767, data[i])) >> 8
  }
  return Float32Array.from(raw, (value) => value / 128)
}
