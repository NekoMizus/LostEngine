import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  FileKey,
  FolderOpen,
  Layers,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { get, loadProject, notice, report, set, useStudio } from '../../core/store.ts'
import type { Patch } from '../../core/api.ts'
import type {
  LibraryInfo,
  LibrarySource,
  LibraryProgress,
  ReviewFiles,
  ImportReview,
} from '../../core/import/api.ts'
import { message, size } from './format.ts'
import { Browser } from './browser.tsx'
import '../../ui/library.css'

type Options = NonNullable<ReturnType<typeof get>['library']>
type Diff = (patches: Patch[]) => ReactNode
const studio = window.studio
const revisions = [225, 244, 245.2, 254, 274, 289, 291]
export default function Library({ options, diff }: { options: Options; diff: Diff }) {
  const project = useStudio((s) => s.project)
  const [info, source] = useState<LibraryInfo>()
  const [mode, setMode] = useState(options.mode)
  const [scanned, ready] = useState(false)
  const [status, show] = useState<LibraryProgress>()
  const [loading, busy] = useState(false)
  const [error, fail] = useState('')
  const [installed, log] = useState('')
  const [review, files] = useState<ImportReview>()
  const publishing = useStudio((s) => s.publishing)
  const live = useRef(true),
    id = useRef('')
  const importing = mode === 'import'
  function dispose() {
    if (id.current) void studio.closeLibrary(id.current).catch(report)
    id.current = ''
  }
  useEffect(() => {
    live.current = true
    const off = studio.onLibrary(show)
    if (options.source) pick(options.source)
    return () => {
      live.current = false
      off()
      void studio.cancelLibrary().catch(report)
      dispose()
    }
  }, [])
  async function run(stage: string, fn: () => Promise<void>) {
    if (loading) return
    busy(true)
    show({ stage, count: 0 })
    fail('')
    try {
      await fn()
    } catch (e) {
      if (live.current) fail(message(e))
    } finally {
      if (live.current) {
        show(undefined)
        busy(false)
      }
    }
  }
  async function scan(input: LibraryInfo) {
    await studio.scanLibrary(input.id, input.profile)
    if (live.current) ready(true)
  }
  function pick(which: LibrarySource, next = mode) {
    void run('Opening source', async () => {
      const result = await studio.pickLibrary(which, next)
      if (!result) return
      if (!live.current) {
        await studio.closeLibrary(result.id)
        return
      }
      id.current = result.id
      if (!result.verified && result.format === 'JS5' && result.profile === 'unknown' && options.profile)
        result.profile = options.profile
      source(result)
      setMode(next)
      if (which === 'project') await scan(result)
    })
  }
  function reset() {
    dispose()
    files(undefined)
    ready(false)
    source(undefined)
    fail('')
    log('')
  }
  function install(kind: 'folder' | 'file') {
    void run('Indexing names', async () => {
      const n = await studio.installNames(info!.id, kind, info!.profile)
      if (n !== null) log(n.toLocaleString() + ' dictionary entries read.')
    })
  }
  async function save() {
    if (!review) return
    set({ publishing: true })
    try {
      await run('Saving with backup', async () => {
        let count
        try {
          count = await studio.applyAssets(review.id)
        } catch (e) {
          files(undefined)
          throw e
        }
        id.current = ''
        set({ panel: null, library: undefined })
        try {
          await loadProject('reload')
          notice(
            'Imported ' +
              count +
              (count === 1 ? ' file' : ' files') +
              '. Restore the previous version in File → Save history.',
          )
        } catch (e) {
          report('Import saved. Reload the project. ' + message(e))
        }
      })
    } finally {
      set({ publishing: false })
    }
  }
  const title =
    info?.format === 'JS5' ? 'JS5 layout' : info?.format === 'Legacy' ? 'Legacy cache' : 'Content revision'
  return (
    <div className="lib">
      {error && (
        <div className="libError" role="alert">
          <span>{error}</span>
          <button onClick={() => fail('')}>Dismiss</button>
        </div>
      )}
      <div className="libContent" inert={loading}>
        {!info ? (
          <div className="libStart libPick">
            <div className="libIntro">
              <span className="libKicker">
                {importing ? 'Destination · Content ' + project?.revision : 'Read-only browsing'}
              </span>
              <h2>{importing ? 'Compare another revision' : 'Choose an asset source'}</h2>
              <p>
                {importing
                  ? 'Nothing is selected by default. Review individual changes, required assets and files before saving.'
                  : 'Explore models, graphics, definitions, maps and sounds. You can browse a cache without opening a project.'}
              </p>
            </div>
            <div className="libSources">
              {project && !importing && (
                <button onClick={() => pick('project')}>
                  <Layers />
                  <b>Current project</b>
                  <span>View Content {project.revision}</span>
                </button>
              )}
              <button onClick={() => pick('folder')}>
                <FolderOpen />
                <b>Choose folder</b>
                <span>Content, .dat or .dat2 cache</span>
              </button>
              <button onClick={() => pick('zip')}>
                <Archive />
                <b>Open cache ZIP</b>
                <span>OpenRS2 disk archive</span>
              </button>
              {options.fromCache && options.source === 'cache' && (
                <button onClick={() => pick('cache')}>
                  <Database />
                  <b>Current cache</b>
                  <span>From the cache browser</span>
                </button>
              )}
            </div>
            <p className="libNote">
              <BookOpen /> Includes offline cache names and historical model fingerprints.
            </p>
          </div>
        ) : !scanned ? (
          <div className="libStart libPick">
            <div className="libIntro">
              <span className="libKicker">
                {importing ? 'Import into Content ' + info.destination : 'Read-only browsing'}
              </span>
              <h2>{info.name}</h2>
              <p>
                {info.format === 'JS5'
                  ? info.verified
                    ? 'Verified against the configuration archive.'
                    : 'Confirm the layout for this cache before scanning.'
                  : info.format === 'Content'
                    ? 'Check the source revision, especially for customized Content.'
                    : 'Legacy disk cache with JAG archives and numbered indexes.'}
              </p>
            </div>
            <div className="libSetup">
              <div>
                <label htmlFor="libProfile">{title}</label>
                {info.format === 'Legacy' ? (
                  <span>Classic .dat</span>
                ) : (
                  <select
                    id="libProfile"
                    value={info.profile}
                    disabled={info.verified}
                    onChange={(e) =>
                      source({
                        ...info,
                        profile:
                          info.format === 'Content'
                            ? Number(e.target.value)
                            : (e.target.value as LibraryInfo['profile']),
                      })
                    }
                  >
                    {info.format === 'Content' ? (
                      revisions.map((n) => <option key={n}>{n}</option>)
                    ) : (
                      <>
                        <option value="unknown" disabled>
                          Choose layout
                        </option>
                        <option value="468">468</option>
                        <option value="500">500</option>
                        <option value="681">681 / 682</option>
                        <option value="os217">Old School 217</option>
                      </>
                    )}
                  </select>
                )}
              </div>
              {info.format === 'JS5' && (
                <div>
                  <div>
                    <b>Map keys</b>
                    <small>{info.keys ?? 'Optional OpenRS2 JSON for encrypted scenery'}</small>
                  </div>
                  <button
                    onClick={() =>
                      void run('Reading group keys', async () => {
                        const keys = await studio.pickKeys(info.id)
                        if (keys) source({ ...info, keys })
                      })
                    }
                  >
                    <FileKey />
                    {info.keys ? 'Change keys' : 'Load keys'}
                  </button>
                </div>
              )}
              <div>
                <div>
                  <b>Asset dictionary</b>
                  <small>{installed || 'Bundled names are active. Add local aliases if needed.'}</small>
                </div>
                <div className="libActions">
                  <button title="TSV, .pack or RuneLite gameval .java" onClick={() => install('file')}>
                    Load names
                  </button>
                  <button onClick={() => install('folder')}>Reference Content</button>
                </div>
              </div>
            </div>
            <div className="libActions">
              <button onClick={reset}>
                <ChevronLeft />
                Change source
              </button>
              <button
                className="primary"
                disabled={info.profile === 'unknown'}
                onClick={() => void run('Reading assets', () => scan(info))}
              >
                {importing ? 'Compare assets' : 'Scan assets'}
                <ChevronRight />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div hidden={!!review} className="libPage">
              <Browser
                run={run}
                paused={loading || !!review}
                info={info}
                initial={options}
                reset={reset}
                fail={fail}
                review={() =>
                  void run('Checking changes', async () => files(await studio.reviewAssets(info.id)))
                }
              />
            </div>
            {review && (
              <Files
                review={review}
                back={() => files(undefined)}
                save={() => void save()}
                fail={fail}
                diff={diff}
              />
            )}
          </>
        )}
      </div>
      {loading && (
        <div
          className="libLoading"
          role="status"
          onKeyDown={(e) => {
            if (e.key === 'Tab') e.stopPropagation()
          }}
        >
          <LoaderCircle />
          <strong>{status?.stage}</strong>
          <progress
            max={status?.total}
            value={status?.total ? Math.min(status.count, status.total) : undefined}
          />
          <small>
            {status?.count
              ? status.count.toLocaleString() + (status.total ? ' / ' + status.total.toLocaleString() : '')
              : ''}
          </small>
          {!publishing && <button onClick={() => void studio.cancelLibrary().catch(report)}>Cancel</button>}
        </div>
      )}
    </div>
  )
}

function Files({
  review,
  save,
  back,
  fail,
  diff,
}: {
  review: ImportReview
  save: () => void
  back: () => void
  fail: (s: string) => void
  diff: Diff
}) {
  const [offset, page] = useState(0),
    [query, search] = useState(''),
    [data, load] = useState<ReviewFiles>(),
    [index, pick] = useState(0)
  useEffect(() => {
    let active = true
    load(undefined)
    pick(0)
    const timer = setTimeout(
      () =>
        studio.reviewFiles(review.id, offset, query).then(
          (r) => {
            if (active) load(r)
          },
          (e) => {
            if (active) fail(message(e))
          },
        ),
      query ? 130 : 0,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [review.id, offset, query])
  const row = data?.files[index]
  const total = data?.total ?? 0
  return (
    <div className="libFiles">
      <div className="libToolbar">
        <button onClick={back}>
          <ChevronLeft />
          Back to choices
        </button>
        <strong>
          {review.created} new {review.created === 1 ? 'file' : 'files'} · {review.files - review.created}{' '}
          changed · {size(review.bytes)}
        </strong>
        <span className="libOk">
          <Check />
          {review.validation}
        </span>
      </div>
      <div className="libSplit">
        <div className="libList">
          <div className="libSearch">
            {review.conversions.length > 0 && (
              <details className="libLosses">
                <summary>
                  {review.summary.converted} converted · {review.summary.replacements}{' '}
                  {review.summary.replacements === 1 ? 'animation replacement' : 'animation replacements'}
                </summary>
                <div>
                  {review.conversions.map((c) => (
                    <p key={c.key}>
                      <b>{c.key}</b>
                      <br />
                      {c.description}
                    </p>
                  ))}
                  {review.summary.converted + review.summary.replacements > review.conversions.length && (
                    <small>Showing the first 50. Use Back to choices to inspect all converted assets.</small>
                  )}
                </div>
              </details>
            )}
            <input
              type="search"
              aria-label="Search import files"
              placeholder="Search file paths"
              value={query}
              maxLength={240}
              onChange={(e) => {
                search(e.target.value)
                page(0)
              }}
            />
          </div>
          <div className="libRows" key={offset}>
            {data && !total && <p>No matching files</p>}
            {data?.files.map((file, i) => (
              <button
                key={file.file}
                className={'libFile ' + (index === i ? 'current' : '')}
                onClick={() => pick(i)}
              >
                <span>{file.file}</span>
                <small>
                  {size(file.before)} → {size(file.after)}
                </small>
              </button>
            ))}
          </div>
          <div className="libPager">
            <button aria-label="Previous files" disabled={!offset} onClick={() => page(offset - 20)}>
              <ChevronLeft />
            </button>
            {data
              ? total
                ? offset + 1 + '–' + Math.min(offset + 20, total) + ' of ' + total
                : '0 matches'
              : 'Loading…'}
            <button aria-label="Next files" disabled={offset + 20 >= total} onClick={() => page(offset + 20)}>
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="libFilePreview" key={row?.file}>
          {row?.patch
            ? diff([row.patch])
            : row && (
                <div className="libStart">
                  <Database />
                  <strong>{row.file}</strong>
                  <p>
                    {size(row.before)} → {size(row.after)}
                  </p>
                  <p>Binary or large file. Return to choices to inspect the asset.</p>
                </div>
              )}
        </div>
      </div>
      <footer>
        <span>
          <ShieldCheck />
          One restorable backup in File → Save history
        </span>
        <button onClick={back}>
          <RotateCcw />
          Revise selection
        </button>
        <button className="primary" disabled={!data} onClick={save}>
          Apply import · {review.files} {review.files === 1 ? 'file' : 'files'}
        </button>
      </footer>
    </div>
  )
}
