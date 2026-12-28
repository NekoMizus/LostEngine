import path from 'node:path'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { check } from '../../cache/checks.ts'
import { checkProfile, DiskCache } from '../../cache/disk.ts'
import { cacheFolder, extractCache, identifyCache } from '../../cache/input.ts'
import { readKeys } from '../../cache/keys.ts'
import { detect } from '../../revisions/detect.ts'
import { publish } from '../backups.ts'
import { Progress } from './catalog.ts'
import { content } from './content.ts'
import { Dictionary } from './dictionary.ts'
import { legacyCatalog } from './legacy.ts'
import { js5Catalog } from './js5.ts'
import { Comparison } from './matching.ts'
import { Selection } from './selection.ts'
import { filePage, prepare, snapshot, type ProjectRoot, type Prepared } from './prepare.ts'
import type { LibraryInfo, LibraryMode, LibrarySource, ChangeChoice, ConversionRequest } from './api.ts'

type Session = {
  info: LibraryInfo
  dir: string
  input: string
  project?: ProjectRoot
  cache?: DiskCache
  keys?: Map<string, number[]>
  selection?: Selection
  sourceStamp?: string
  projectStamp?: string
  prepared?: Prepared
}

// One session belongs to a native picker and (for imports) the exact open
// workspace. The renderer only receives opaque IDs, summaries and page data.
export class AssetLibrary {
  private current?: Session
  private dictionary?: Dictionary
  private storage: string
  private temporary: string
  private dist: string
  constructor(storage: string, temporary: string, dist: string) {
    this.storage = storage
    this.temporary = temporary
    this.dist = dist
  }
  private names() {
    return (this.dictionary ??= new Dictionary(
      path.join(this.storage, 'asset-names.sqlite'),
      path.join(this.dist, 'names'),
    ))
  }
  close(id?: string) {
    if (!this.current || (id && this.current.info.id !== id)) return
    const { dir } = this.current
    this.current = undefined
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
    } catch (e) {
      console.warn('Unable to remove temporary asset files', e)
    }
  }
  shutdown() {
    this.close()
    this.dictionary?.close()
    this.dictionary = undefined
  }
  async open(
    source: LibrarySource,
    mode: LibraryMode,
    file: string,
    project: ProjectRoot | undefined,
    progress: Progress,
    preferred?: number,
  ) {
    check(mode === 'import' || mode === 'browse', 'Choose browse or import.')
    check(source !== 'project' || mode === 'browse', 'Choose a different source.')
    check(mode === 'browse' || project, 'Open Content before starting an import.')
    this.close()
    const dir = fs.mkdtempSync(path.join(this.temporary, 'library-'))
    try {
      let input = fs.realpathSync(file)
      const info: LibraryInfo = {
        id: randomUUID(),
        source,
        name: path.basename(input),
        mode,
        format: 'Content',
        profile: 'unknown',
        verified: false,
        destination: mode === 'import' ? project?.revision : undefined,
      }
      const session: Session = { input, info, dir, project: mode === 'import' ? project : undefined }
      if (source === 'zip') {
        await progress.tick('Opening ZIP', 0, undefined, true)
        await extractCache(input, dir, progress.signal)
        input = dir
      }
      if (
        fs.existsSync(path.join(input, 'Content/pack/model.pack')) &&
        !fs.existsSync(path.join(input, 'pack/model.pack'))
      ) {
        const nested = path.join(input, 'Content')
        check(fs.realpathSync(nested) === nested, 'Linked Content folder.')
        input = nested
      }
      if (fs.existsSync(path.join(input, 'pack/model.pack'))) {
        check(
          mode !== 'import' || input !== project?.root,
          'Choose another Content folder or use the project viewer.',
        )
        info.profile = detect(input, source === 'project' ? project?.revision : preferred)
        info.verified = source === 'project'
      } else {
        input = cacheFolder(input)
        const disk = (session.cache = new DiskCache(input))
        if (disk.info.revision === 289) {
          info.format = 'Legacy'
          info.profile = 289
        } else {
          info.format = 'JS5'
          await progress.tick('Detecting JS5 layout', 0, undefined, true)
          Object.assign(info, identifyCache(disk, file))
        }
      }
      progress.signal.throwIfAborted()
      session.input = input
      this.current = session
      return { ...info }
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true })
      throw e
    }
  }
  private session(id: string) {
    const session = this.current
    check(session && id === session.info.id, 'Reopen the asset source.')
    return session
  }
  pickKeys(id: string, file: string) {
    const s = this.session(id)
    check(s.info.format === 'JS5' && !s.selection, 'Choose keys before scanning a JS5 source.')
    s.keys = readKeys(file)
    s.info.keys = path.basename(file)
    return s.info.keys
  }
  private profile(
    { info, input }: Session,
    profile: LibraryInfo['profile'],
  ): asserts profile is Exclude<LibraryInfo['profile'], 'unknown'> {
    check(!info.verified || info.profile === profile, 'This source has a verified layout.')
    if (info.format === 'JS5') {
      check(typeof profile === 'string' && profile !== 'unknown', 'Choose a JS5 layout to scan.')
      checkProfile(profile)
    } else if (info.format === 'Legacy') check(profile === 289, 'Invalid legacy layout.')
    else {
      check(typeof profile === 'number', 'Choose a Content revision.')
      detect(input, profile)
    }
  }
  install(id: string, file: string, profile: LibraryInfo['profile']) {
    const s = this.session(id)
    check(!s.selection, 'Load dictionaries before scanning.')
    if (profile !== 'unknown' || file.endsWith('.pack')) this.profile(s, profile)
    return this.names().install(file, s.info.format === 'Legacy' ? 'legacy' : String(profile))
  }
  async scan(id: string, profile: LibraryInfo['profile'], progress: Progress) {
    const s = this.session(id)
    const { input, cache, info, project } = s
    s.prepared = undefined
    s.selection = undefined
    this.profile(s, profile)
    info.profile = profile
    await progress.tick('Opening asset dictionary', 0, undefined, true)
    const dictionary = this.names()
    if (project && info.source !== 'zip') s.sourceStamp = await snapshot(input, progress, !!cache)
    const source = cache
      ? typeof profile === 'number'
        ? await legacyCatalog(cache, dictionary.legacyGraphics(), progress)
        : await js5Catalog(cache, profile, s.keys ?? new Map(), progress)
      : await content(input, Number(profile), progress)
    await source.index(dictionary, progress)
    if (project) s.projectStamp = await snapshot(project.root, progress)
    const destination = project ? await content(project.root, project.revision, progress) : undefined
    await destination?.index(dictionary, progress)
    const comparison = new Comparison(source, destination)
    await comparison.compare(progress)
    progress.signal.throwIfAborted()
    s.selection = new Selection(comparison)
  }
  selection(id: string) {
    const s = this.session(id)
    check(s.selection, 'Scan the source first.')
    return s.selection
  }
  identify(id: string, k: string, name: string) {
    const s = this.session(id)
    const sel = this.selection(id)
    const row = sel.comparison.get(k)
    check(typeof name === 'string', 'Enter a name')
    const original = row.conversion?.original ?? row
    this.names().identify(sel.source.profile, original, name)
    sel.source.name(original, this.names())
    row.aliases = original.aliases
    if (!sel.destination) sel.comparison.matches.get(k)!.confidence = row.aliases[0]?.confidence ?? 'Unknown'
    s.prepared = undefined
    sel.refresh()
  }
  choose(id: string, change: ChangeChoice) {
    this.session(id).prepared = undefined
    this.selection(id).change(change)
  }
  async convert(id: string, request: ConversionRequest, progress: Progress) {
    this.session(id).prepared = undefined
    const selection = this.selection(id)
    return selection.converter.run(selection, request, progress)
  }
  private async unchanged(s: Session, progress: Progress) {
    const message = ' changed during review. Open the source again.'
    if (s.sourceStamp)
      check(s.sourceStamp === (await snapshot(s.input, progress, !!s.cache)), 'The source' + message)
    check(s.projectStamp === (await snapshot(s.project!.root, progress)), 'The project' + message)
  }
  async review(id: string, progress: Progress) {
    const s = this.session(id)
    s.prepared = undefined
    const sel = this.selection(id)
    check(s.project, 'Read-only asset viewer.')
    await this.unchanged(s, progress)
    const batch = await prepare(s.project, sel, s.dir, this.dist, progress)
    progress.signal.throwIfAborted()
    s.prepared = batch
    return batch.review
  }
  files(id: string, offset: number, query?: string) {
    const prepared = this.current?.prepared
    check(prepared && prepared.review.id === id, 'Review the files again.')
    return filePage(prepared, offset, query)
  }
  async apply(id: string, project: ProjectRoot, storage: string, progress: Progress) {
    const s = this.current
    const batch = s?.prepared
    check(
      s && project && s.project === project && batch && id === batch.review.id,
      'Review these files in the open project first.',
    )
    s.prepared = undefined
    await this.unchanged(s, progress)
    progress.signal.throwIfAborted()
    publish(storage, project, batch.changes)
    this.close()
    return batch.changes.length
  }
}
