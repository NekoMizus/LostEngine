import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { hash } from 'node:crypto'
const digest = (b: string | Buffer) => hash('sha256', b)

function variable(r: R) {
  let n = 0
  for (let i = 0; i < 4; i++) {
    const b = r.u8()
    n = n * 128 + (b & 127)
    if (b < 128) return n
  }
  throw Error('Invalid MIDI variable integer')
}
function stream(cc: number) {
  if (cc === 0 || cc === 32) return 'program'
  if ([64, 65, 120, 121, 123].includes(cc)) return 'switch'
  return [1, 7, 10, 33, 39, 42, 99, 98, 101, 100].includes(cc) ? String(cc) : 'other'
}
// JS5 separates event types, deltas and channel data. All accumulators span tracks.
export function unpackTrack(b: Buffer) {
  if (b.toString('latin1', 0, 4) === 'MThd') return b
  check(b.length >= 5 && b.length < 8 * 1024 * 1024, 'Track size')
  const tracks = b.at(-3)!,
    division = b.readUInt16BE(b.length - 2),
    r = new R(b.subarray(0, -3))
  check(tracks > 0 && tracks <= 128 && division > 0 && division < 32768, 'Track header')
  const counts = Array(8).fill(0)
  let tempos = 0,
    events = 0
  while (counts[7] < tracks) {
    check(++events <= 150000, 'Too many MIDI events')
    const op = r.u8()
    if (op === 23) tempos++
    else {
      check(op === 7 || (op & 15) < 7, 'Unknown music event')
      counts[op & 15]++
    }
  }
  const ops = new R(r.data.subarray(0, r.pos)),
    start = r.pos
  for (let i = 0; i < start; i++) variable(r)
  const deltas = new R(r.data.subarray(start, r.pos)),
    controls = new R(r.bytes(counts[2]))
  const sizes: Record<string, number> = {
    switch: 0,
    poly: counts[5],
    pressure: counts[4],
    high: counts[3],
    note: counts[0] + counts[1] + counts[5],
    on: counts[0],
    other: 0,
    off: counts[1],
    program: counts[6],
    low: counts[3],
    tempo: tempos * 3,
  }
  let cc = 0
  for (const n of controls.data) {
    cc = (cc + n) & 127
    const k = stream(cc)
    sizes[k] = (sizes[k] ?? 0) + 1
  }
  const lanes = new Map<string, R>()
  for (const k of 'switch poly pressure high 1 7 10 note on other off 33 39 42 program low 99 98 101 100 tempo'.split(
    ' ',
  ))
    lanes.set(k, new R(r.bytes(sizes[k] ?? 0)))
  r.end()
  const next = (k: string) => lanes.get(k)!.s()
  const header = Buffer.alloc(14)
  header.write('MThd')
  header.writeUInt32BE(6, 4)
  header.writeUInt16BE(tracks > 1 ? 1 : 0, 8)
  header.writeUInt16BE(tracks, 10)
  header.writeUInt16BE(division, 12)
  const pieces = [header],
    state = new Uint8Array(128)
  let channel = 0,
    note = 0,
    on = 0,
    off = 0,
    pitch = 0,
    pressure = 0,
    poly = 0
  cc = 0
  for (let t = 0; t < tracks; t++) {
    const out: number[] = []
    while (true) {
      const i = deltas.pos
      variable(deltas)
      out.push(...deltas.data.subarray(i, deltas.pos))
      const op = ops.u8(),
        k = op & 15
      if (op === 7) {
        out.push(255, 47, 0)
        break
      }
      if (op === 23) {
        out.push(255, 81, 3, ...lanes.get('tempo')!.bytes(3))
        continue
      }
      channel ^= op >> 4
      out.push([144, 128, 176, 224, 208, 160, 192][k] | channel)
      if (k === 0 || k === 1 || k === 5) {
        note = (note + next('note')) & 127
        out.push(
          note,
          k === 0
            ? (on = (on + next('on')) & 127)
            : k === 1
              ? (off = (off + next('off')) & 127)
              : (poly = (poly + next('poly')) & 127),
        )
      } else if (k === 2) {
        cc = (cc + controls.u8()) & 127
        state[cc] = (state[cc] + next(stream(cc))) & 127
        out.push(cc, state[cc])
      } else if (k === 3) {
        pitch = (pitch + next('low') + 128 * next('high')) & 16383
        out.push(pitch & 127, pitch >> 7)
      } else if (k === 4) out.push((pressure = (pressure + next('pressure')) & 127))
      else {
        const n = lanes.get('program')!.u8()
        check(n < 128, 'Invalid program')
        out.push(n)
      }
    }
    const h = Buffer.alloc(8)
    h.write('MTrk')
    h.writeUInt32BE(out.length, 4)
    pieces.push(h, Buffer.from(out))
  }
  for (const lane of [ops, controls, deltas, ...lanes.values()]) lane.end()
  return Buffer.concat(pieces)
}

// Compare absolute times, tempo and all channel messages, independent of running status and metadata.
export function trackInfo(b: Buffer) {
  if (b.toString('latin1', 0, 4) === 'RIFF') {
    const i = b.indexOf('MThd')
    check(i >= 12, 'Invalid RIFF MIDI')
    b = b.subarray(i, i + b.readUInt32LE(i - 4))
  }
  const r = new R(b)
  check(r.bytes(4).toString() === 'MThd' && r.i32() === 6 && r.u16() <= 1, 'MIDI header')
  const tracks = r.u16(),
    division = r.u16(),
    events: string[] = []
  check(tracks && division && division < 32768, 'MIDI timing')
  let ticks = 0
  for (let i = 0; i < tracks; i++) {
    check(r.bytes(4).toString() === 'MTrk', 'Track chunk')
    const raw = new R(r.bytes(r.i32()))
    let tick = 0,
      status = 0
    while (true) {
      tick += variable(raw)
      if (raw.data[raw.pos] >= 128) status = raw.u8()
      if (status === 255) {
        const type = raw.u8(),
          data = raw.bytes(variable(raw))
        if (type === 47) {
          check(!data.length, 'End of track')
          break
        }
        if (type === 81) {
          check(data.length === 3, 'Tempo length')
          events.push(tick + '/tempo/' + data.toString('hex'))
        }
        status = 0
      } else if (status === 240 || status === 247) {
        events.push(tick + '/sysex/' + digest(raw.bytes(variable(raw))))
        status = 0
      } else {
        check(status >= 128 && status < 240, 'Channel event')
        const cmd = status >> 4,
          a = raw.u8(),
          v = cmd === 12 || cmd === 13 ? 0 : raw.u8()
        check(a < 128 && v < 128, 'Channel data')
        events.push([tick, cmd === 9 && !v ? status - 16 : status, a, cmd === 8 ? 0 : v].join('/'))
      }
    }
    raw.end()
    ticks = Math.max(ticks, tick)
  }
  r.end()
  return {
    tracks,
    division,
    ticks,
    events: events.length,
    signature: digest(JSON.stringify([division, ticks, events])),
  }
}
