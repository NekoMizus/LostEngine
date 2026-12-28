import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { check, problem } from '../../cache/checks.ts'
import { setBytes, splitSet, writeBase225, writeFrame225 } from '../../formats/import/animation.ts'
import type { Fields } from '../../formats/import/config.ts'
import { toPng } from '../../formats/import/graphic.ts'
import { inspectModel, paintModel, remapModel } from '../../formats/import/model.ts'
import { assetLimit } from '../../formats/legacy.ts'
import { record, removeFields, setField } from '../../formats/records.ts'
import { convertSynth } from '../../formats/synth.ts'
import { MapBuild } from '../../packer/build.ts'
import { fullBuild, roots } from '../../packer/full.ts'
import { capabilities } from '../../packer/runtime.ts'
import { fingerprint, type Change } from '../backups.ts'
import { filePath, readText, walk } from '../files.ts'
import { checkPng } from '../images.ts'
import { checkFields, safeValue } from './fields.ts'
import { isLocModel, key, linkedFields, Progress, title, type Asset } from './catalog.ts'
import { packIds } from './content.ts'
import { mergeLayers } from './maps.ts'
import type { Decision, Selection } from './selection.ts'
import type { ImportReview, ReviewFiles } from './api.ts'

export type ProjectRoot = { root: string; revision: number }
export type Prepared = { review: ImportReview; changes: Change[] }
const textFile = /^(?:pack|scripts|maps)\/|\.opt$/
const limit = 16 * 1024 ** 2

// Compare the entire input set, including additions/deletions and referenced
// assets that will be reused without appearing in the output patches.
export async function snapshot(root: string, progress: Progress, cache = false) {
  const files = cache
    ? fs.readdirSync(root).filter((f) => /^main_file_cache\.(dat2?|idx\d+)$/.test(f))
    : roots.flatMap((dir) => walk(root, dir))
  const records: string[] = []
  let total = 0
  for (const [i, file] of files.sort().entries()) {
    if (!(i % 128)) await progress.tick('Checking source files', i, files.length)
    const full = filePath(root, file)
    const { size } = fs.statSync(full)
    total += size
    check(size <= (cache ? 1536 * 1024 ** 2 : limit) && total <= 2 * 1024 ** 3, 'Oversized source · ' + file)
    if (cache) {
      const stream = fs.createReadStream(full, { highWaterMark: 4 * 1024 ** 2, signal: progress.signal })
      const digest = createHash('sha256')
      for await (const data of stream) digest.update(data)
      records.push(file, digest.digest('hex'))
    } else records.push(file, fingerprint(fs.readFileSync(full)))
  }
  return fingerprint(JSON.stringify(records))
}

function checkPath(root: string, file: string) {
  check(
    (/^(?:pack|maps|scripts|models|sprites|synth|textures|songs|jingles|fonts|title)\//.test(file) ||
      file === 'binary/title.jpg') &&
      file.split('/').every((p) => p && !/[\\:\x00-\x1f]|[. ]$/.test(p)),
    'Invalid import path.',
  )
  const dir = path.join(root, path.dirname(file))
  check(
    fs.realpathSync(dir) === dir && fs.statSync(dir).isDirectory(),
    'Missing or linked destination folder · ' + file,
  )
}

function section(name: string, fields: Fields) {
  check(/^\w+$/.test(name), 'Invalid definition name')
  const lines = ['[' + name + ']']
  for (const [k, value] of Object.entries(fields)) {
    check(/^\w+$/.test(k) && safeValue(value), 'Unsafe value for ' + k)
    lines.push(k + '=' + value)
  }
  return lines.join('\n') + '\n'
}
type Edit = { line: number; symbol: string; fields: Fields; keys: Set<string> }
// Edit from the last section upwards. Preserve comments and all unrelated
// properties, including repeated server-side params and scripts.
function editSections(text: string, edits: Edit[]) {
  const rows = text.split('\n')
  for (const edit of edits.sort((a, b) => b.line - a.line)) {
    let end = edit.line
    while (end < rows.length && !/^\s*\[/.test(rows[end])) end++
    let body = rows.slice(edit.line - 1, end).join('\n')
    const original = record(body, 1)
    check(original && original.symbol === edit.symbol, 'Definition changed · ' + edit.symbol)
    const remove = []
    for (const key of edit.keys) {
      const fields = original.fields.filter((f) => f.name === key)
      check(
        fields.every((f) => f.value === fields[0].value),
        'Conflicting values for ' + key,
      )
      const value = edit.fields[key]
      if (value === undefined) {
        remove.push(...fields)
      } else {
        check(safeValue(value), 'Unsafe value for ' + key)
        for (const field of fields) body = setField(body, 1, key, value, field)
      }
    }
    body = removeFields(body, remove)
    for (const key of edit.keys) {
      if (edit.fields[key] !== undefined && !original.fields.some((f) => f.name === key))
        body = setField(body, 1, key, edit.fields[key])
    }
    const next = record(body, 1)!
    for (const k of edit.keys) {
      const current = next.fields.filter((f) => f.name === k)
      check(
        current[0]?.value === edit.fields[k] && current.every((f) => f.value === edit.fields[k]),
        'Could not safely patch ' + edit.symbol + ' · ' + k,
      )
    }
    if (end < rows.length && text.includes('\r\n') && !body.endsWith('\r')) body += '\r'
    rows.splice(edit.line - 1, end - edit.line + 1, ...body.split('\n'))
  }
  return rows.join('\n')
}
class Writer {
  changes: Change[] = []
  private written = new Set<string>()
  private folders = new Map<string, Set<string>>()
  private edits = new Map<string, Edit[]>()
  private additions = new Map<string, string[]>()
  private size = 0
  private root: string
  private revision: number
  private selection: Selection
  constructor(project: ProjectRoot, selection: Selection) {
    this.root = project.root
    this.revision = project.revision
    this.selection = selection
  }
  private put(file: string, output: string | Buffer, create: boolean) {
    checkPath(this.root, file)
    const folded = file.toLowerCase()
    check(!this.written.has(folded), 'Conflicting changes to ' + file)
    this.written.add(folded)
    if (create) {
      const dir = path.dirname(file)
      if (!this.folders.has(dir))
        this.folders.set(dir, new Set(fs.readdirSync(path.join(this.root, dir)).map((n) => n.toLowerCase())))
      check(!this.folders.get(dir)!.has(path.basename(folded)), 'File already exists · ' + file)
    }
    const before = create ? null : fs.readFileSync(filePath(this.root, file))
    const after = Buffer.from(output)
    if (before?.equals(after)) return
    check(
      after.length && after.length <= (textFile.test(file) ? limit : assetLimit),
      'Invalid size for ' + file,
    )
    this.size += after.length + (before?.length ?? 0)
    check(this.size <= 512 * 1024 ** 2, 'Import batch exceeds 512 MiB. Use smaller selections.')
    this.changes.push({ file, before, after })
  }
  private add(kind: string, value: string) {
    const list = this.additions.get(kind) ?? []
    list.push(value)
    this.additions.set(kind, list)
  }
  private edit(file: string, edit: Edit) {
    const list = this.edits.get(file) ?? []
    list.push(edit)
    this.edits.set(file, list)
  }
  private id = (k: string) => {
    const id = this.selection.binding(k)?.id
    check(id !== undefined && Number.isInteger(id) && id >= 0, 'Unresolved ID · ' + k)
    return id
  }
  private geometry(item: Asset) {
    const data = remapModel(item.bytes!, item.model!.offsets, (n) => this.id(key('texture', n)))
    inspectModel(data)
    return data
  }
  private async write({ asset: item, choice, fields, painted }: Decision) {
    if (choice.action === 'reuse') return
    const s = this.selection
    const { symbol: name, current: old, frames, id } = s.assigned.get(item.key)!
    const create = !old
    if (item.map) {
      const text = mergeLayers(item.map, old?.map?.text, fields!, this.id)
      this.put(old?.file ?? 'maps/' + name + '.jm2', text, create)
    } else if (item.model) this.put(old?.file ?? 'models/' + name + '.ob2', this.geometry(item), create)
    else if (frames) {
      const converted = splitSet(item.bytes!).map((f, i) => ({ ...f, id: frames[i] }))
      if (this.revision === 225) {
        const dest = s.destination!
        this.put(old?.file ?? 'models/' + name + '.base', writeBase225(converted[0].base), create)
        for (const frame of converted) {
          const file = old
            ? dest.paths.get('anim:' + frame.id)
            : 'models/' + s.frameNames.get(frame.id) + '.frame'
          check(file, 'Missing frame file')
          this.put(file, writeFrame225(frame, old?.base ?? id), create)
        }
      } else this.put(old?.file ?? 'models/' + name + '.anim', setBytes(converted), create)
    } else if (item.kind === 'title' && item.id === 'background') {
      check(old?.file === 'binary/title.jpg' && item.bytes, 'Expected the title background')
      this.put(old.file, item.bytes, false)
    } else if (item.graphic) {
      const dir =
        item.kind === 'texture'
          ? 'textures'
          : item.kind === 'font'
            ? 'fonts'
            : item.kind === 'title'
              ? 'title'
              : 'sprites'
      const image = item.graphic(),
        png = await toPng(image)
      checkPng(png)
      this.put(old?.file ?? dir + '/' + name + '.png', png, create)
      const meta = dir + '/meta/' + name + '.opt',
        exists = fs.existsSync(path.join(this.root, meta))
      if (image.count > 1 || exists) {
        const options = image.width + 'x' + image.height
        if (exists) {
          check(!create, 'Existing sprite metadata · ' + meta)
          const prev = readText(this.root, meta)
          this.put(meta, prev.replace(/^[^\r\n]*/, options), false)
        } else this.put(meta, options + '\n', true)
      }
    } else if (item.components) {
      const data = item.components.map(({ name, fields }) => ({
        name,
        fields: linkedFields(s.source, 'interface', fields, s.inspect),
      }))
      if (old) {
        const file = old.file!,
          text = readText(this.root, file)
        const headers = [...text.matchAll(/^\s*\[(\w+)]/gm)]
        for (const [i, c] of data.entries()) {
          const header = headers[i]
          check(header?.[1] === c.name, 'Widget layout changed')
          const line = text.slice(0, header.index! + header[0].indexOf('[')).split('\n').length
          this.edit(file, {
            line,
            symbol: c.name,
            fields: c.fields,
            keys: new Set([...Object.keys(old.components![i].fields), ...Object.keys(c.fields)]),
          })
        }
      } else this.put('scripts/' + name + '.if', data.map((c) => section(c.name, c.fields)).join('\n'), true)
    } else if (item.fields) {
      const output = linkedFields(
        s.source,
        item.kind,
        item.fields,
        (link) => painted?.get(link.key) ?? s.inspect(link),
      )
      const active = new Set(fields)
      if (item.kind === 'loc' && (!old || active.has('models'))) {
        for (const k of Object.keys(old?.fields ?? {})) if (isLocModel(k)) active.add(k)
        active.delete('models')
        for (const [i, stem] of (s.scenery.get(item.key) ?? []).entries()) {
          const k = i ? 'model' + (i + 1) : 'model'
          active.add(k)
          output[k] = stem
        }
      }
      if (old) {
        const merged = { ...old.fields }
        for (const k of active)
          if (output[k] !== undefined) merged[k] = output[k]
          else delete merged[k]
        checkFields(this.revision, item.kind, merged)
        this.edit(old.file!, { line: old.line!, symbol: name, fields: merged, keys: active })
      } else {
        checkFields(this.revision, item.kind, output)
        check(!(item.kind === 'obj' && name.startsWith('cert_')), 'Reserved certificate symbol.')
        this.add(item.kind, section(name, output))
      }
    } else if (item.bytes) {
      const synth = item.kind === 'synth'
      check(synth || item.kind === 'song' || item.kind === 'jingle', 'Unrecognized asset format')
      const bytes = synth && this.revision < 274 ? Buffer.from(convertSynth(item.bytes, false)) : item.bytes
      this.put(
        old?.file ?? (synth ? 'synth/' : item.kind + 's/') + name + (synth ? '.synth' : '.mid'),
        bytes,
        create,
      )
    } else throw Error('No conversion available')
  }
  private packs() {
    const append = new Map<string, string[]>()
    const line = (file: string, value: string) => {
      const lines = append.get(file) ?? []
      lines.push(value)
      append.set(file, lines)
    }
    for (const { pack, symbol, id } of this.selection.registrations) {
      line('pack/' + pack + '.pack', id + '=' + symbol)
      if (
        ['synth', 'interface'].includes(pack) ||
        (this.revision === 225 && ['anim', 'base', 'model'].includes(pack))
      )
        line('pack/' + pack + '.order', String(id))
    }
    for (const [file, lines] of append) {
      const text = readText(this.root, file),
        nl = text.includes('\r\n') ? '\r\n' : '\n'
      const after = text + (text && !text.endsWith('\n') ? nl : '') + lines.join(nl) + nl
      if (file.endsWith('.pack')) packIds(after, path.basename(file, '.pack'))
      this.put(file, after, false)
    }
  }
  async prepare(progress: Progress) {
    const s = this.selection
    let i = 0
    for (const d of s.decisions.values()) {
      await progress.tick('Preparing changes', ++i, s.decisions.size)
      try {
        await this.write(d)
      } catch (e) {
        throw Error(d.asset.key + ' · ' + problem(e))
      }
    }
    for (const copy of s.copies) {
      if (copy.paint) {
        const source = s.source.items.get(copy.source)
        check(source?.model && !source.error, 'Missing paintable geometry for ' + copy.source)
        const painted = paintModel(source.bytes!, source.model, copy.paint, source.faceMaterials)
        const data = remapModel(painted, inspectModel(painted).offsets, (n) => this.id(key('texture', n)))
        inspectModel(data)
        this.put('models/' + copy.symbol + '.ob2', data, true)
        continue
      }
      const decision = s.decisions.get(copy.source)
      const data =
        decision && decision.choice.action !== 'reuse'
          ? this.geometry(decision.asset)
          : s.binding(copy.source)?.current?.bytes
      check(data, 'Missing geometry for ' + copy.source)
      this.put('models/' + copy.symbol + '.ob2', data, true)
    }
    for (const [file, edits] of this.edits)
      this.put(file, editSections(readText(this.root, file), edits), false)
    for (const [kind, records] of this.additions) {
      const stem = 'scripts/import_' + s.source.profile.replace('.', '_')
      let file = stem + '.' + kind,
        n = 1
      while (fs.existsSync(path.join(this.root, file))) file = stem + '_' + n++ + '.' + kind
      this.put(file, records.join('\n'), true)
    }
    this.packs()
    check(this.changes.length, 'This selection would leave every file unchanged.')
    return this.changes
  }
}

export async function prepare(
  project: ProjectRoot,
  selection: Selection,
  temp: string,
  dist: string,
  progress: Progress,
): Promise<Prepared> {
  const summary = selection.summary()
  check(!summary.issues, 'Resolve selection issues before reviewing the files.')
  check(summary.added + summary.updated, 'Select at least one change to review.')
  const changes = await new Writer(project, selection).prepare(progress)
  const { revision, root } = project
  const squares = changes.filter((c) => c.file.startsWith('maps/')).map((c) => path.basename(c.file, '.jm2'))
  const stage = (folder: string) => {
    for (const change of changes) {
      if (!change.file.startsWith('pack/') && !change.file.startsWith('maps/')) continue
      const file = path.join(folder, change.file)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, change.after!)
    }
    if (squares.length) new MapBuild(folder, revision).run(squares)
  }
  let validation = 'Checked asset formats, IDs and references'
  if (squares.length)
    validation += ' and packed ' + squares.length + (squares.length === 1 ? ' map square' : ' map squares')
  if (capabilities(dist, revision).canCompile) {
    await progress.tick('Validating with the ' + revision + ' compiler', 0, undefined, true)
    const result = await fullBuild(root, temp, dist, revision, undefined, {
      signal: progress.signal,
      prepare(folder) {
        stage(folder)
        for (const change of changes)
          if (!/^(maps|pack)\//.test(change.file)) {
            const output = path.join(folder, change.file)
            fs.mkdirSync(path.dirname(output), { recursive: true })
            fs.writeFileSync(output, change.after!)
          }
      },
    })
    fs.rmSync(result.output!, { recursive: true, force: true })
    validation += ' · Full ' + revision + ' build passed'
  } else if (squares.length) {
    const folder = fs.mkdtempSync(path.join(temp, 'verify-'))
    try {
      fs.mkdirSync(path.join(folder, 'pack'))
      for (const kind of ['obj', 'npc', 'loc', ...(revision === 225 ? [] : ['map'])]) {
        const rel = 'pack/' + kind + '.pack'
        fs.copyFileSync(filePath(root, rel), path.join(folder, rel))
      }
      stage(folder)
    } finally {
      fs.rmSync(folder, { recursive: true, force: true })
    }
  }
  const conversions: ImportReview['conversions'] = []
  for (const { asset, choice, motionUsers } of selection.decisions.values()) {
    if (conversions.length >= 50) break
    if (asset.conversion && choice.action !== 'reuse') {
      const { style, notes } = asset.conversion.report
      conversions.push({ key: asset.key, description: [style, ...notes].join(' · ') })
    } else if (motionUsers?.length) {
      const target = selection.comparison.current(choice.target)!
      const actors = motionUsers
        .slice(0, 3)
        .map((actor) => title(actor) + ' (' + actor.key + ')')
        .join(', ')
      conversions.push({
        key: asset.key,
        description:
          'Use ' +
          title(target) +
          ' (' +
          target.key +
          ') on ' +
          actors +
          (motionUsers.length > 3 ? ' and ' + (motionUsers.length - 3) + ' more' : ''),
      })
    }
  }
  for (const copy of selection.copies) {
    if (conversions.length >= 50) break
    const report = copy.paint && selection.source.items.get(copy.source)?.conversion?.report
    if (report)
      conversions.push({
        key: copy.source + ' → ' + copy.symbol,
        description: [report.style, ...report.notes].join(' · '),
      })
  }
  const review: ImportReview = {
    id: randomUUID(),
    files: changes.length,
    bytes: changes.reduce((n, c) => n + c.after!.length, 0),
    created: changes.filter((c) => !c.before).length,
    examples: changes.slice(0, 5).map((c) => c.file),
    validation,
    summary,
    conversions,
  }
  return { review, changes }
}

export function filePage({ changes }: Prepared, offset: number, query = ''): ReviewFiles {
  check(Number.isSafeInteger(offset) && offset >= 0, 'Invalid review page')
  check(typeof query === 'string' && query.length <= 240, 'Search within 240 characters.')
  const text = query.trim().toLowerCase()
  const matches = text ? changes.filter((c) => c.file.toLowerCase().includes(text)) : changes
  const files = matches.slice(offset, offset + 20).map(({ file, before, after }) => ({
    file,
    before: before?.length ?? null,
    after: after!.length,
    patch:
      textFile.test(file) && (before?.length ?? 0) + after!.length <= 512 * 1024
        ? { file, before: before?.toString() ?? '', after: after!.toString() }
        : undefined,
  }))
  return { files, total: matches.length }
}
