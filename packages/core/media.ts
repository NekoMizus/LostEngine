import path from 'node:path'
import fs from 'node:fs'
import { readMidi } from '../formats/midi.ts'
import { readSynth } from '../formats/synth.ts'
import { maskComments } from '../formats/dialogue.ts'
import { idMap } from '../packer/build.ts'
import { readAsset, filePath, walk, readText } from './files.ts'
import { replacement } from './images.ts'
import type { Workspace } from './project.ts'
import type { Project, Match } from './api.ts'
import type { AudioKind, Media, AudioFile, PickKind, Picked } from './art.ts'

function audioFile(kind: AudioKind, name: string, bytes: Uint8Array): AudioFile {
  if (kind === 'synth') return { kind, name, bytes, duration: readSynth(bytes).duration }
  const { duration, tracks } = readMidi(bytes)
  return { kind, name, bytes, duration, tracks }
}

// Only main supplies this absolute path, directly from the native chooser.
export async function pickedAsset(kind: PickKind, file: string): Promise<Picked> {
  const ext = path.extname(file)
  if (ext.toLowerCase() !== '.' + (kind === 'midi' ? 'mid' : kind)) throw Error('Unexpected file extension.')
  const bytes = readAsset(file)
  const name = path.basename(file, ext)
  if (kind === 'obj') return { kind, name, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  if (kind === 'png') return { kind, name, part: await replacement(bytes) }
  return audioFile(kind, name, new Uint8Array(bytes))
}

export function mediaFile(root: string, kind: AudioKind, file: string) {
  if (
    !['midi', 'synth'].includes(kind) ||
    typeof file !== 'string' ||
    file.split('/').some((s) => !s || s === '.' || s === '..' || s.includes('\\')) ||
    !(kind === 'synth' ? /^synth\/.+\.synth$/ : /^(?:songs|jingles)\/.+\.mid$/).test(file)
  )
    throw Error('Unknown media file.')
  return audioFile(kind, path.parse(file).name, new Uint8Array(readAsset(filePath(root, file))))
}

export function orderIds(text: string) {
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((row) => {
      if (!/^\d+$/.test(row) || +row >= 65535) throw Error('Invalid synth.order entry.')
      return +row
    })
}

export function listMedia(root: string, kind: AudioKind): Media[] {
  if (kind !== 'synth' && kind !== 'midi') throw Error('Unknown media library.')
  const sound = kind === 'synth'
  const pack = 'pack/' + kind + '.pack'
  const ids = fs.existsSync(path.join(root, pack)) ? idMap(root, kind) : new Map<string, number>()
  const order =
    sound && fs.existsSync(path.join(root, 'pack/synth.order'))
      ? orderIds(readText(root, 'pack/synth.order'))
      : []
  const ext = sound ? '.synth' : '.mid'
  const files = (sound ? ['synth'] : ['songs', 'jingles'])
    .flatMap((dir) => walk(root, dir))
    .filter((f) => f.endsWith(ext))
  const counts = new Map<string, number>()
  const seen = new Set<string>()
  for (const f of files) {
    const key = path.basename(f, ext).toLowerCase()
    counts.set(key, 1 + (counts.get(key) ?? 0))
  }
  function entry(symbol: string, file: string): Media {
    const id = ids.get(symbol),
      issues: string[] = []
    const row: Media = {
      symbol,
      id,
      file,
      issues,
      category: sound ? 'synth' : !file ? 'unknown' : file.startsWith('songs/') ? 'song' : 'jingle',
    }
    if (!file) issues.push('Missing file')
    if (id === undefined) issues.push('Unregistered')
    if ((counts.get(symbol.toLowerCase()) ?? 0) > 1) issues.push('Duplicate basename')
    if (sound && id !== undefined) {
      const index = order.indexOf(id)
      if (id > 999) issues.push('Outside client sound range')
      if (index === -1) issues.push('Missing packing order')
      else {
        row.order = index + 1
        if (index !== order.lastIndexOf(id)) issues.push('Duplicate packing order')
      }
    } else if (file && !sound) {
      try {
        const info = mediaFile(root, kind, file)
        row.tracks = info.tracks
        row.duration = info.duration
      } catch (e) {
        issues.push((e as Error).message)
      }
    }
    return row
  }
  const list = files.map((f) => {
    const symbol = path.basename(f, ext)
    seen.add(symbol)
    return entry(symbol, f)
  })
  for (const symbol of ids.keys()) if (!seen.has(symbol)) list.push(entry(symbol, ''))
  return list.sort((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity) || a.symbol.localeCompare(b.symbol))
}

export function mediaReferences(
  ws: Workspace,
  project: Project,
  kind: AudioKind | 'sprite',
  symbol: string,
  frame?: number,
) {
  if (
    !['synth', 'midi', 'sprite'].includes(kind) ||
    !symbol ||
    typeof symbol !== 'string' ||
    symbol.length > 128
  )
    throw Error('Invalid media search.')
  const results = new Map<string, Match>()
  function add(file: string, line: number, preview: string) {
    results.set(file + '#' + line, { file, line, preview: preview.trim().slice(0, 180) })
  }
  const keys = new Set([symbol])
  if (kind === 'midi') {
    const rows = project.catalog.dbrow ?? []
    for (const d of rows) if (d.fields.table === 'music' && d.fields.track === symbol) keys.add(d.symbol)
    for (const d of rows)
      if (d.fields.table === 'musicregion' && keys.has(d.fields.musicdata))
        add(d.file, d.line, 'Map square ' + d.fields.mapsquare + ' · ' + d.fields.musicdata)
  }
  const query = ws.index.prepare('SELECT file,body FROM sources WHERE instr(body,?)>0 ORDER BY file')
  const parameters = new Set(
    project.catalog.param?.filter((p) => p.fields.type === kind).map((p) => p.symbol),
  )
  // A name such as "eat" can occur in unrelated dialogue, descriptions and
  // other columns of the same row. Match the declared type of each tuple field.
  const columns = new Map<string, string[]>()
  if (kind !== 'sprite') {
    for (const table of project.catalog.dbtable ?? []) {
      for (const field of (table.fields.column ?? '').split('\n')) {
        const [name, ...types] = field.split(',').map((v) => v.trim())
        if (types.includes(kind)) columns.set(table.symbol + ':' + name, types)
      }
    }
    if (kind === 'midi') columns.set('music:track', ['midi'])
  }
  for (const key of keys) {
    const pattern = new RegExp('(?<![\\w$^%:-])' + key.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&') + '(?![\\w-])')
    for (const { file: filename, body } of query.iterate(key)) {
      const file = String(filename)
      if (kind === 'sprite' && !file.endsWith('.if')) continue
      const text = String(body)
      const lines = (maskComments(text) ?? text).split(/\r?\n/)
      let table = ''
      lines.forEach((raw, i) => {
        const line = raw.trim()
        if (line.startsWith('[')) {
          table = ''
          return
        }
        if (file.endsWith('.dbrow') && /^table\s*=/.test(line))
          table = line.slice(line.indexOf('=') + 1).trim()
        if (!line.includes(key)) return
        if (kind === 'sprite') {
          const match = /^(?:(?:active)?graphic|slot\d+)\s*=\s*([\w-]+)\s*,\s*(\d+)(?:\s*:.*)?\s*$/.exec(line)
          if (!match || match[1] !== symbol || (frame !== undefined && +match[2] !== frame)) return
        } else if (file.endsWith('.rs2')) {
          const code = line.replace(/"(?:\\.|[^"\\])*"/g, (s, offset) => {
            if (s.slice(1, -1) !== key) return ' '
            const prefix = line.slice(0, offset)
            return /\b(?:sound_synth|midi_song|midi_jingle|music_jingle)\s*\(\s*$/.test(prefix) ||
              /\bdef_(?:synth|midi)\b.*=\s*$/.test(prefix)
              ? s
              : ' '
          })
          if (!pattern.test(code)) return
        } else if (file.endsWith('.dbrow')) {
          if (!/^data\s*=/.test(line)) return
          const [name, ...values] = line
            .slice(line.indexOf('=') + 1)
            .split(',')
            .map((v) => v.trim())
          const types = columns.get(table + ':' + name)
          if (!types || !values.some((v, i) => v === symbol && types[i] === kind)) return
        } else if (file.endsWith('.constant')) {
          if (line.slice(line.indexOf('=') + 1).trim() !== symbol) return
        } else {
          const param = /^param\s*=\s*([\w-]+)\s*,\s*(.+)$/.exec(line)
          if (!param || !parameters.has(param[1]) || param[2] !== symbol) return
        }
        add(file, i + 1, line)
      })
    }
  }
  return [...results.values()]
}
