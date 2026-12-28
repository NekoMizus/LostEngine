import { landscapeIssues } from './landscape-check.ts'
import { dialogueLabels, type DialogueIndex } from '../formats/dialogue.ts'
import { shopScripts, type ShopScript } from '../formats/shop.ts'
import { npcHandlers, type NpcHandler } from '../formats/npc.ts'
import { randomUUID } from 'node:crypto'
import type { ArtDraft, ArtReview, AudioKind, ImageKind } from './art.ts'
import { prepareArt, verifyAssets, type ArtBatch } from './create-art.ts'
import { loadSheet, pngSize, sprites } from './images.ts'
import { listMedia, mediaFile, mediaReferences } from './media.ts'
import { isDeepStrictEqual } from 'node:util'
import type { Design } from './gameplay.ts'
import { prepareHud, readHud } from './create-hud.ts'
import { hudFile, hudPreferences } from '../formats/hud.ts'
import type { HudDraft, HudReview } from './hud.ts'
import { prepareGameplay } from './create-gameplay.ts'
import { prepareQuest } from './create-quest.ts'
import type { QuestOptions } from '../formats/quest.ts'
import { prepareSquare, writeSquare } from './create-square.ts'
import { backedSave, fingerprint } from './backups.ts'
import { detect } from '../revisions/detect.ts'
import path from 'node:path'
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { origin, squareName, type Point } from '../formats/map.ts'
import { mapCodec, maxDefinitionId } from '../revisions/index.ts'
import { sourceDefinitions, type Catalog } from '../formats/definitions.ts'
import { parseIds, idMap, mapIds, mapNames, MapBuild } from '../packer/build.ts'
import { filePath, walk, readAsset, readText, saveBatch, scriptFolders, scriptTarget } from './files.ts'
import { scriptFilename, scriptTemplate } from './script.ts'
import type {
  ScriptOptions,
  NewScript,
  Project,
  Patch,
  Region,
  Match,
  SquareOptions,
  SquareReview,
  QuestReview,
  GameplayReview,
} from './api.ts'

export class Workspace {
  root: string
  maps: string[]
  files: string[]
  ids: ReturnType<typeof mapIds>
  registrations: Record<string, string>
  index: DatabaseSync
  revision: number
  private backups?: string
  constructor(root: string, revision?: number, backups?: string) {
    this.backups = backups
    this.root = fs.realpathSync(root)
    this.revision = detect(this.root, revision)
    this.maps = mapNames(this.root)
    if (!this.maps.length) throw Error('Choose the Content folder with maps, pack, scripts and models.')
    this.ids = mapIds(this.root)
    const packs = [...Object.keys(this.ids), 'flo', 'map'].filter((kind) =>
      fs.existsSync(path.join(this.root, 'pack', kind + '.pack')),
    )
    this.registrations = Object.fromEntries(
      packs.map((kind) => {
        const file = 'pack/' + kind + '.pack'
        return [file, fingerprint(readText(this.root, file))]
      }),
    )
    this.files = walk(this.root, 'scripts')
      .filter((p) => /\.\w+$/.test(p) && !/\.(jpg|png|gitkeep)$/i.test(p))
      .sort()
    this.index = new DatabaseSync(':memory:')
    this.index.exec('CREATE TABLE sources (file TEXT PRIMARY KEY, body TEXT NOT NULL)')
  }
  project(login?: Point): Project {
    const root = this.root
    const catalog: Catalog = {},
      diagnostics: string[] = []
    const kinds = [
      'loc',
      'obj',
      'npc',
      'flo',
      'seq',
      'spotanim',
      'dbrow',
      'if',
      'inv',
      'dbtable',
      'param',
      'enum',
      'varp',
    ]
    const packs = new Map(
      kinds.map((k) => [
        k,
        fs.existsSync(path.join(root, 'pack', k + '.pack')) ? idMap(root, k) : new Map<string, number>(),
      ]),
    )
    const constants = new Map<string, string>()
    const structs = new Set<string>()
    const handlers: NpcHandler[] = []
    const dialogueIndex: DialogueIndex = { labels: [], expressions: new Set() }
    const scripts: ShopScript[] = []
    const insert = this.index.prepare('INSERT OR REPLACE INTO sources VALUES (?,?)')
    for (const file of this.files) {
      const text = readText(root, file)
      insert.run(file, text)
      const kind = file.split('.').at(-1)!
      if (this.revision === 289 && kind === 'rs2') {
        for (const h of npcHandlers(text, file)) handlers.push(h)
        for (const l of dialogueLabels(text, file)) dialogueIndex.labels.push(l)
        for (const s of shopScripts(text, file)) scripts.push(s)
      }
      if (this.revision === 289 && kind === 'mesanim') {
        for (const d of sourceDefinitions.read(text, file, new Map()))
          if ([1, 2, 3, 4].every((i) => d.fields['len' + i])) dialogueIndex.expressions.add(d.symbol)
      }
      if (this.revision === 289 && kind === 'constant') {
        for (const row of text.split(/\r?\n/)) {
          const match = /^\s*\^?(\w+)\s*=\s*(.*)$/.exec(row)
          if (match) constants.set(match[1], match[2].trim())
        }
      }
      if (this.revision === 289 && kind === 'struct') {
        for (const d of sourceDefinitions.read(text, file, new Map())) structs.add(d.symbol)
      }
      if (!packs.has(kind)) continue
      for (const d of sourceDefinitions.read(text, file, packs.get(kind)!)) {
        if (d.kind === 'dbrow' && d.fields.table === 'magic_spell_table') d.kind = 'spell'
        ;(catalog[d.kind] ??= []).push(d)
      }
    }
    const binaries = (kind: string, dir: string, ext: string) => {
      const data: Record<string, Uint8Array> = Object.create(null)
      const names = idMap(root, kind)
      const missing = new Set(names.keys())
      catalog[kind] = []
      for (const file of walk(root, dir).filter((f) => f.endsWith(ext))) {
        const symbol = path.basename(file, ext)
        if (!names.has(symbol)) continue
        const p = filePath(root, file)
        missing.delete(symbol)
        catalog[kind].push({ id: names.get(symbol)!, symbol, name: '', file, kind, line: 1, fields: {} })
        if (kind === 'texture' && this.revision === 289) {
          try {
            const bytes = readAsset(p)
            pngSize(bytes)
            data[symbol] = new Uint8Array(bytes)
          } catch (e) {
            diagnostics.push(file + ' · ' + (e as Error).message)
          }
        } else {
          if (fs.statSync(p).size > 2 ** 20) throw Error('Asset too large ' + file)
          data[symbol] = new Uint8Array(fs.readFileSync(p))
        }
      }
      for (const symbol of missing) diagnostics.push('Missing ' + kind + ' ' + symbol)
      return data
    }
    const models = binaries('model', 'models', '.ob2')
    const animations = fs.existsSync(path.join(root, 'pack/animset.pack'))
      ? binaries('animset', 'models', '.anim')
      : {}
    const animationIds = idMap(root, 'anim')
    const textures = binaries('texture', 'textures', '.png')
    for (const list of Object.values(catalog)) list.sort((a, b) => a.id - b.id)
    const labelRows = readText(root, 'maps/labels.txt').split(/\r?\n/)
    const labels = labelRows
      .filter((row) => row.startsWith('='))
      .map((row) => {
        const [name, x, z] = row.slice(1).split(',')
        return { name: name.replaceAll('/', ' '), x: Number(x), z: Number(z) }
      })
      .filter((p) => this.maps.includes(squareName(p.x, p.z)))
    const nextIds = Object.fromEntries(
      Object.entries(this.ids).map(([kind, ids]) => [kind, Math.max(-1, ...ids) + 1]),
    )
    nextIds.flo = Math.max(-1, ...packs.get('flo')!.values()) + 1
    let itemIndex: Project['itemIndex']
    if (this.revision === 289) {
      const symbols = new Map<string, Set<string>>()
      const params = new Map(catalog.param?.map((d) => [d.symbol, d.fields.type]))
      const types = new Set(params.values())
      // Sound references also come from spells, independently of parameter types.
      if (types.has('component')) types.add('interface')
      const soundPack = 'pack/synth.pack'
      if (fs.existsSync(path.join(root, soundPack))) {
        const text = readText(root, soundPack)
        const ids = parseIds(text, 'synth')
        symbols.set('synth', new Set(ids.keys()))
        const paths = new Map(
          walk(root, 'synth')
            .filter((f) => f.endsWith('.synth'))
            .map((f) => [path.basename(f, '.synth'), f]),
        )
        catalog.synth = text.split(/\r?\n/).flatMap((row, i) => {
          if (!row) return []
          const symbol = row.slice(row.indexOf('=') + 1)
          return [
            {
              symbol,
              id: ids.get(symbol)!,
              kind: 'synth',
              file: soundPack,
              line: i + 1,
              name: '',
              fields: { path: paths.get(symbol) ?? '' },
            },
          ]
        })
      }
      for (const kind of ['interface', 'midi']) {
        if (types.has(kind) && fs.existsSync(path.join(root, 'pack', kind + '.pack')))
          symbols.set(kind, new Set(idMap(root, kind).keys()))
      }
      for (const [kind, names] of packs) {
        if (kind !== 'obj' && kind !== 'seq' && !types.has(kind)) continue
        symbols.set(kind, new Set([...names.keys(), ...(catalog[kind] ?? []).map((d) => d.symbol)]))
      }
      if (types.has('category')) {
        const categories = new Set<string>()
        for (const kind of ['obj', 'npc', 'loc']) {
          for (const d of catalog[kind] ?? []) if (d.fields.category) categories.add(d.fields.category)
        }
        symbols.set('category', categories)
      }
      symbols.set('struct', structs)
      symbols.set('model', new Set(Object.keys(models)))
      itemIndex = { constants, symbols, params }
    }
    const project: Project = {
      root,
      revision: this.revision,
      maps: this.maps,
      labels,
      catalog,
      ...(this.revision === 289 && {
        itemIndex,
        shopIndex: { objects: packs.get('obj')!, scripts },
        npcHandlers: handlers,
        dialogueIndex,
        npcSymbols: new Set(packs.get('npc')!.keys()),
      }),
      files: this.files,
      animations,
      animationIds,
      models,
      textures,
      diagnostics,
      nextIds,
    }
    const start = labelRows.find((row) => row.startsWith('=Landscape/start,'))
    if (start && this.revision === 289) {
      const [, x, z] = start.split(',')
      project.playIssues = landscapeIssues(root, this.maps, login)
      if (Number.isInteger(+x) && Number.isInteger(+z) && this.maps.includes(squareName(+x, +z)))
        project.start = { x: +x, z: +z, level: 0 }
      else project.playIssues.unshift('The Landscape start label needs an existing map tile.')
      diagnostics.unshift(...project.playIssues)
    }
    this.indexed = project
    return project
  }
  private indexed?: Project
  private artReview?: { id: string; draft: ArtDraft; batch: ArtBatch }
  private artProject() {
    if (this.revision !== 289) throw Error('Art editing requires revision 289.')
    return this.indexed ?? this.project()
  }
  spriteList() {
    this.artProject()
    return sprites(this.root)
  }
  async sheet(kind: ImageKind, symbol: string) {
    // The HUD can read project sprite frames in every editable profile.
    if (kind !== 'sprite') this.artProject()
    return (await loadSheet(this.root, kind, symbol)).sheet
  }
  media(kind: AudioKind) {
    this.artProject()
    return listMedia(this.root, kind)
  }
  audio(kind: AudioKind, file: string) {
    this.artProject()
    return mediaFile(this.root, kind, file)
  }
  references(kind: AudioKind | 'sprite', symbol: string, frame?: number) {
    return mediaReferences(this, this.artProject(), kind, symbol, frame)
  }
  async previewArt(input: ArtDraft): Promise<ArtReview> {
    this.artReview = undefined
    const draft = structuredClone(input)
    const batch = await prepareArt(this, this.artProject(), draft)
    const id = randomUUID()
    this.artReview = { id, draft, batch }
    const { asset, patches, details, palette } = batch
    return structuredClone({
      reviewId: id,
      kind: draft.kind,
      symbol: draft.symbol,
      file: asset.file,
      size: asset.after.length,
      previous: asset.before?.length,
      patches,
      details,
      palette,
    })
  }
  async saveArt(id: string) {
    const pending = this.artReview
    if (!pending || pending.id !== id) throw Error('Review this asset again.')
    this.artReview = undefined
    const batch = await prepareArt(this, this.artProject(), pending.draft)
    if (!isDeepStrictEqual(batch, pending.batch))
      throw Error('Project changed outside LostEngine. Review this asset again.')
    if (batch.palette && (batch.palette.packedColors > 255 || batch.palette.lostTransparency))
      throw Error('Reduce the palette to preserve transparency and fit 255 entries.')
    this.publish(batch.patches, undefined, batch)
    return batch.asset.file
  }
  region(name: string) {
    if (!this.maps.includes(name)) throw Error('Map square not found')
    const center = origin(name)
    const names = []
    for (let dx = -64; dx <= 64; dx += 64)
      for (let dz = -64; dz <= 64; dz += 64) {
        const neighbor = squareName(center.x + dx, center.z + dz)
        if (this.maps.includes(neighbor)) names.push(neighbor)
      }
    return this.squares(names)
  }
  squares(names: string[]) {
    const region: Region = {}
    const codec = mapCodec(this.revision)
    for (const name of new Set(names)) {
      if (!this.maps.includes(name)) throw Error('Map square not found')
      try {
        region[name] = codec.parse(readText(this.root, 'maps/' + name + '.jm2'), this.ids)
      } catch (e) {
        throw Error(name + ' — ' + (e as Error).message)
      }
    }
    return region
  }
  scriptFolders() {
    return scriptFolders(this.root).sort()
  }
  private checkScript(file: string) {
    if (this.files.some((f) => f.toLowerCase() === file.toLowerCase()))
      throw Error(file + ' already exists in this project.')
    scriptTarget(this.root, file)
  }
  prepareScript(options: ScriptOptions): NewScript {
    if (typeof options.folder !== 'string') throw Error('Choose a script folder.')
    const file = options.folder + '/' + scriptFilename(options.filename)
    this.checkScript(file)
    return { file, create: true, before: '', after: scriptTemplate(options) }
  }
  source(file: string) {
    if (
      file !== 'maps/labels.txt' &&
      !(this.revision === 289 && file === 'pack/synth.pack') &&
      !this.files.includes(file)
    )
      throw Error('Unknown project source')
    return readText(this.root, file)
  }
  private hud?: { draft: HudDraft; id: string; batch: Awaited<ReturnType<typeof prepareHud>> }
  readHud() {
    return readHud(this.root)
  }
  async previewHud(input: HudDraft): Promise<HudReview> {
    this.hud = undefined
    const draft = structuredClone(input)
    const batch = await prepareHud(this.root, draft)
    const id = randomUUID()
    this.hud = { draft, id, batch }
    return structuredClone({ reviewId: id, patches: batch.patches, warnings: batch.warnings })
  }
  private async reviewedHud(id: string, copy?: string) {
    const pending = this.hud
    if (!pending || pending.id !== id) throw Error('Review the HUD again.')
    if (!copy) this.hud = undefined
    for (const root of copy ? [this.root, copy] : [this.root]) {
      // The full build copies files and can omit empty script folders.
      if (root === copy)
        for (const patch of pending.batch.patches)
          if (patch.create) fs.mkdirSync(path.join(root, path.dirname(patch.file)), { recursive: true })
      const current = await prepareHud(root, pending.draft)
      if (!isDeepStrictEqual(current, pending.batch))
        throw Error('Project changed outside LostEngine. Review the HUD again.')
    }
    return pending.batch
  }
  async applyHudDraft(id: string, copy: string) {
    if (fs.realpathSync(copy) === this.root) throw Error('Use a private copy for HUD drafts.')
    const { patches } = await this.reviewedHud(id, copy)
    saveBatch(copy, patches)
  }
  async saveHud(id: string) {
    const { patches, inputs } = await this.reviewedHud(id)
    if (!patches.length) throw Error('No HUD changes to save.')
    this.publish(patches, inputs)
    return hudFile
  }
  private gameplay?: { options: Design; reviewId: string; batch: ReturnType<typeof prepareGameplay> }
  previewGameplay(options: Design): GameplayReview {
    this.gameplay = undefined
    const batch = prepareGameplay(this, options)
    const reviewId = randomUUID()
    this.gameplay = { options: structuredClone(options), reviewId, batch }
    const { inputs, ...review } = batch
    return structuredClone({ reviewId, ...review })
  }
  createGameplay(reviewId: string) {
    const pending = this.gameplay
    if (!pending || reviewId !== pending.reviewId) throw Error('Review this design again.')
    this.gameplay = undefined
    const current = prepareGameplay(this, pending.options)
    if (!isDeepStrictEqual(current, pending.batch))
      throw Error('Project changed outside LostEngine. Review this design again.')
    const ids = mapIds(this.root)
    for (const patch of current.patches) {
      if (patch.file === 'pack/npc.pack' || patch.file === 'pack/loc.pack') {
        const kind = patch.file === 'pack/npc.pack' ? 'npc' : 'loc'
        ids[kind] = new Set(parseIds(patch.after, kind).values())
      }
    }
    this.publish(current.patches, current.inputs)
    this.ids = ids
    return current.file
  }
  private quest?: { options: QuestOptions; review: QuestReview }
  previewQuest(options: QuestOptions) {
    this.quest = undefined
    const review = { reviewId: randomUUID(), ...prepareQuest(this, options) }
    this.quest = { options: structuredClone(options), review }
    return structuredClone(review)
  }
  createQuest(reviewId: string) {
    const pending = this.quest
    if (!pending || reviewId !== pending.review.reviewId) throw Error('Review this quest again.')
    this.quest = undefined
    const current = prepareQuest(this, pending.options)
    if (!isDeepStrictEqual(current.patches, pending.review.patches))
      throw Error('Project changed outside LostEngine. Review this quest again.')
    this.publish(current.patches)
    return current.file
  }
  private creation?: { options: SquareOptions; review: SquareReview }
  previewSquare(options: SquareOptions): SquareReview {
    this.creation = undefined
    const review = { reviewId: randomUUID(), ...prepareSquare(this, options) }
    this.creation = { options: { ...options }, review }
    return structuredClone(review)
  }
  createSquare(reviewId: string) {
    const pending = this.creation
    if (!pending || reviewId !== pending.review.reviewId) throw Error('Review this square again.')
    this.creation = undefined
    const current = prepareSquare(this, pending.options)
    if (!isDeepStrictEqual(current.patches, pending.review.patches))
      throw Error('Project files changed outside LostEngine. Review this square again.')
    const [map, ...support] = current.patches
    backedSave(
      this.backups,
      this,
      [{ file: map.file, create: true, before: '', after: map.after }, ...support],
      undefined,
      (finish) => writeSquare(this.root, current, finish),
    )
    for (const p of support) if (p.file === 'pack/map.pack') this.registrations[p.file] = fingerprint(p.after)
    this.maps.push(current.name)
    return current.name
  }
  private checkRegistrations(written: Patch[] = []) {
    for (const [file, digest] of Object.entries(this.registrations)) {
      // A pack written by this batch was already checked against its new text.
      if (written.some((p) => p.file === file)) continue
      if (fingerprint(readText(this.root, file)) !== digest)
        throw Error(file + ' changed outside LostEngine. Reload the project before assigning IDs.')
    }
  }
  // Stage related definitions, ID allocations and maps in memory before writing any file.
  checkPatches(input: Patch | Patch[]) {
    const patches = Array.isArray(input) ? input : [input]
    const staged = new Map<string, Patch>()
    const packs = new Map<string, Map<string, number>>()
    const stage = (file: string, before: string, after: string) => {
      const prev = staged.get(file)
      if ((prev?.after ?? readText(this.root, file)) !== before)
        throw Error(file + ' changed outside LostEngine. Reopen the project before saving.')
      staged.set(file, { file, before: prev?.before ?? before, after })
    }
    const created = new Set<string>()
    for (const { file, before, after, allocate, create } of patches) {
      if (file === hudFile || file === hudPreferences)
        throw Error('Use UI → HUD Designer to edit HUD settings.')
      if (
        typeof before !== 'string' ||
        typeof after !== 'string' ||
        Buffer.byteLength(after) > 16 * 1024 * 1024 ||
        Buffer.from(after).toString() !== after ||
        after.includes('\0')
      )
        throw Error('Invalid source text')
      if (create !== undefined) {
        if (
          create !== true ||
          typeof file !== 'string' ||
          before !== '' ||
          allocate !== undefined ||
          created.has(file.toLowerCase())
        )
          throw Error('Invalid script creation')
        this.checkScript(file)
        created.add(file.toLowerCase())
        staged.set(file, { create, file, before, after })
        continue
      }
      if (this.files.includes(file)) {
        if (allocate) {
          const kind = file.split('.').at(-1)!
          const { symbol, id } = allocate
          if (
            !['loc', 'obj', 'npc'].includes(kind) ||
            !/^\w+$/.test(symbol) ||
            !after.includes('[' + symbol + ']')
          )
            throw Error('Invalid definition')
          const pack = 'pack/' + kind + '.pack'
          const text = staged.get(pack)?.after ?? readText(this.root, pack)
          const names = packs.get(kind) ?? idMap(this.root, kind)
          const max = maxDefinitionId(kind)
          if (id > max)
            throw Error(
              kind.toUpperCase() + ' IDs cannot exceed ' + max + ' in revision ' + this.revision + '.',
            )
          if (names.has(symbol) || Math.max(-1, ...names.values()) + 1 !== id)
            throw Error('Symbol or ID unavailable. Reload the project and choose a new symbol.')
          names.set(symbol, id)
          packs.set(kind, names)
          const nl = text.includes('\r\n') ? '\r\n' : '\n'
          stage(pack, text, text + (!text || text.endsWith('\n') ? '' : nl) + id + '=' + symbol + nl)
        }
      } else if (file !== 'maps/labels.txt' && !this.maps.some((m) => file === 'maps/' + m + '.jm2'))
        throw Error('Unknown map')
      stage(file, before, after)
    }
    if (packs.size || [...staged.keys()].some((file) => file.endsWith('.jm2'))) this.checkRegistrations()
    const ids = mapIds(this.root)
    for (const [kind, names] of packs) ids[kind as keyof typeof ids] = new Set(names.values())
    for (const { file, after } of staged.values()) {
      if (file.endsWith('.jm2') && file.startsWith('maps/')) mapCodec(this.revision).parse(after, ids)
    }
    return { patches: [...staged.values()], ids }
  }
  save(input: Patch | Patch[]) {
    const { patches, ids } = this.checkPatches(input)
    this.publish(patches)
    this.ids = ids
  }
  private publish(patches: Patch[], inputs?: ReadonlyMap<string, string | Uint8Array>, art?: ArtBatch) {
    const sources = patches.filter((p) => p.create || this.files.includes(p.file))
    backedSave(this.backups, this, patches, art?.asset, (finish) =>
      saveBatch(
        this.root,
        patches,
        () => {
          for (const p of patches)
            if (readText(this.root, p.file) !== p.after) throw Error(p.file + ' changed during save.')
          if (patches.some((p) => p.file.endsWith('.jm2') || Object.hasOwn(this.registrations, p.file)))
            this.checkRegistrations(patches)
          for (const [file, input] of inputs ?? []) {
            const same =
              typeof input === 'string'
                ? readText(this.root, file) === input
                : readAsset(filePath(this.root, file)).equals(input)
            if (!same) throw Error(file + ' changed during save.')
          }
          if (art) verifyAssets(this.root, art)
          if (!sources.length) return finish()
          this.index.exec('BEGIN')
          try {
            const upsert = this.index.prepare('INSERT OR REPLACE INTO sources VALUES (?,?)')
            for (const { file, after } of sources) upsert.run(file, after)
            finish()
            this.index.exec('COMMIT')
          } catch (e) {
            this.index.exec('ROLLBACK')
            throw e
          }
        },
        art?.asset,
      ),
    )
    for (const patch of patches)
      if (Object.hasOwn(this.registrations, patch.file))
        this.registrations[patch.file] = fingerprint(patch.after)
    if (sources.some((p) => p.create)) {
      for (const patch of sources) if (patch.create) this.files.push(patch.file)
      this.files.sort()
    }
    if (art || sources.length) {
      this.indexed = undefined
      this.artReview = undefined
    }
  }
  find(symbol: string) {
    if (!symbol || symbol.length > 128) return []
    const hits: Match[] = []
    const rows = this.index.prepare('SELECT file,body FROM sources WHERE instr(body,?)>0 ORDER BY file')
    for (const row of rows.iterate(symbol)) {
      const lines = String(row.body).split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(symbol))
          hits.push({ file: String(row.file), line: i + 1, preview: lines[i].trim().slice(0, 180) })
        if (hits.length >= 200) return hits
      }
    }
    return hits
  }
  build(name: string, output: string) {
    if (name && !this.maps.includes(name)) throw Error('Unknown map square')
    return new MapBuild(this.root, this.revision).run(name ? [name] : this.maps, output)
  }
}
