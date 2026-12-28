import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  FolderOpen,
  Search,
  X,
} from 'lucide-react'
import {
  categories,
  statuses,
  type AssetDetail,
  type AssetKind,
  type Filter,
  type LibraryInfo,
  type LibraryPage,
  type ResultRow,
  type ChangeChoice,
  type Choice,
  type ConversionRequest,
  type Status,
  type LinkRow,
} from '../../core/import/api.ts'
import { message } from './format.ts'
import { Preview } from './preview.tsx'
import { ConversionPanel, MotionPanel } from './conversion.tsx'

const api = window.studio
const count = (n: number) => n.toLocaleString()
const pretty = (s?: string) => s?.replace(/^(\d+ (?:tiles|placements)) · [0-9a-f]{64}\b/, '$1') ?? '—'
const options = Object.entries(categories)
const confidence = ['Confirmed', 'Exact', 'High', 'Suggested', 'Unknown'] as const
type Props = {
  paused: boolean
  info: LibraryInfo
  initial: { kind?: AssetKind; query?: string }
  fail: (s: string) => void
  reset: () => void
  review: () => void
  run: (stage: string, fn: () => Promise<void>) => Promise<void>
}
type Pick = (change: ChangeChoice) => void
const status = (s: Status) => <span className={'libStatus ' + s}>{statuses[s]}</span>
// Reflect a click immediately while the worker checks dependencies. A fresh
// row or field from the worker supersedes the local state, even on rejection.
function Toggle({
  entry,
  checked,
  disabled,
  label,
  onChange,
}: {
  entry: object
  checked: boolean
  disabled?: boolean
  label?: string
  onChange: (value: boolean) => void
}) {
  const [pending, show] = useState<{ entry: object; value: boolean }>()
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={disabled}
      checked={pending?.entry === entry ? pending.value : checked}
      onChange={(e) => {
        show({ entry, value: e.target.checked })
        onChange(e.target.checked)
      }}
    />
  )
}
function mark(row: ResultRow, choose: Pick, disabled: boolean) {
  const checked = row.choice?.action === 'add' || row.choice?.action === 'update'
  const manual = row.status === 'ambiguous' || row.manual
  if (!checked && (manual || (row.status !== 'new' && row.status !== 'updated')))
    return (
      <span className="libCheck">
        {row.issue ? (
          <AlertTriangle />
        ) : manual ? (
          <ChevronsRight />
        ) : row.choice?.action === 'reuse' ? (
          <Check />
        ) : null}
      </span>
    )
  return (
    <Toggle
      entry={row}
      disabled={disabled}
      label={'Select ' + row.key}
      checked={checked}
      onChange={() => {
        if (checked) choose({ key: row.key, choice: row.required ? { action: 'skip' } : undefined })
        else if (row.status === 'new') choose({ key: row.key, choice: { action: 'add' } })
        else choose({ key: row.key, choice: { action: 'update', target: row.target } })
      }}
    />
  )
}

export function Browser({ paused, info, initial, fail, reset, review, run }: Props) {
  const importing = info.mode === 'import'
  const canConvert = importing && info.format === 'JS5'
  const [notice, announce] = useState('')
  const [filter, setFilter] = useState<Filter>({ query: initial.query ?? '', kind: initial.kind })
  const [offset, page] = useState(0),
    [items, show] = useState<LibraryPage>()
  const [key, focus] = useState(''),
    [version, refresh] = useState(0)
  const [candidate, match] = useState<string>(),
    [subject, animate] = useState<string>()
  const [detail, display] = useState<AssetDetail>(),
    [pending, wait] = useState(false)
  const [reading, loading] = useState(false)
  const [editing, busy] = useState(false),
    [issues, problems] = useState(false)
  const [trail, go] = useState<string[]>([])
  const list = useRef<HTMLDivElement>(null)
  function open(id: string, follow = false) {
    problems(false)
    if (id === key) return
    if (follow && key) go((t) => [...t.slice(-49), key])
    focus(id)
    match(undefined)
    animate(follow && id.startsWith('seq:') && /^(npc|loc|spotanim|model):/.test(key) ? key : undefined)
    display(undefined)
  }
  function search(next: Partial<Filter>) {
    wait(true)
    page(0)
    setFilter({ ...filter, ...next })
    go([])
    focus('')
    display(undefined)
    match(undefined)
    animate(undefined)
  }
  useEffect(() => {
    let live = true
    wait(true)
    const timer = setTimeout(
      () => {
        api
          .libraryPage(info.id, filter, offset)
          .then(
            (result) => {
              if (!live) return
              if (offset > 0 && offset >= result.total) {
                page(Math.floor(Math.max(0, result.total - 1) / 100) * 100)
                return
              }
              show(result)
              if (!key && result.rows[0]) focus(result.rows[0].key)
              if (!result.summary.issues) problems(false)
            },
            (e) => {
              if (live) fail(message(e))
            },
          )
          .finally(() => {
            if (live) wait(false)
          })
      },
      filter.query && !key ? 110 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [filter, offset, version])
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [filter, offset])
  useEffect(() => {
    if (!key) return
    loading(true)
    let active = true
    api
      .assetDetail(info.id, key, candidate, subject)
      .then(
        (value) => {
          if (!active) return
          display(value)
        },
        (e) => {
          if (active) fail(message(e))
        },
      )
      .finally(() => {
        if (active) loading(false)
      })
    return () => {
      active = false
    }
  }, [key, candidate, subject, version])
  function edit(action: () => Promise<void>) {
    if (editing) return
    busy(true)
    fail('')
    action()
      .catch((e) => fail(message(e)))
      .finally(() => {
        refresh((n) => n + 1)
        busy(false)
      })
  }
  const choose: Pick = (change) => edit(() => api.chooseAssets(info.id, change))
  function convert(request: ConversionRequest) {
    const bulk = 'filter' in request
    const n = (request.discard ? items?.converted : items?.convertible) ?? 0
    if (
      bulk &&
      !confirm(
        request.discard
          ? 'Discard ' + count(n) + ' conversions matching this filter and clear their import choices?'
          : 'Convert ' +
              count(n) +
              ' incompatible assets matching this filter to Content ' +
              info.destination +
              ' style? This may remove detail, patterns, transparency and effects or simplify motion. Review the results before applying.',
      )
    )
      return
    announce('')
    edit(() =>
      run('Preparing project style', async () => {
        const result = await api.convertAssets(info.id, request)
        if (
          result.changed &&
          result.changed === items?.total &&
          filter.conversion &&
          (request.discard ? filter.conversion === 'converted' : filter.conversion === 'available')
        )
          setFilter({ ...filter, conversion: request.discard ? 'available' : 'converted', status: undefined })
        if (bulk)
          announce(
            count(result.changed) +
              (request.discard ? ' discarded' : ' converted') +
              (result.failed ? ' · ' + count(result.failed) + ' blocked' : ''),
          )
        if (result.failed && bulk) fail('Some assets remain incompatible. ' + result.firstIssue)
      }),
    )
  }
  const summary = items?.summary
  const total = items?.total ?? 0
  const selected = (summary?.added ?? 0) + (summary?.updated ?? 0)
  const changePage = (offset: number) => {
    open('')
    page(offset)
  }
  return (
    <>
      <div className="libToolbar">
        <button
          onClick={() => {
            if (!selected || confirm('Clear this selection and choose a different source?')) reset()
          }}
        >
          <FolderOpen />
          Change source
        </button>
        <span className="libPath" title={info.name}>
          {info.name}
        </span>
        <b>
          {info.format} {info.format === 'Legacy' ? '.dat' : info.profile}
        </b>
        {importing ? (
          <>
            <ArrowRight />
            <b>Content {info.destination}</b>
          </>
        ) : (
          <span>Read only</span>
        )}
        {notice && <small role="status">{notice}</small>}
      </div>
      <div className="libSplit">
        <div className="libList">
          <div className="libSearch">
            <div className="libQuery">
              <Search />
              <input
                placeholder="Name, #ID, file or alias"
                aria-label="Search assets"
                value={filter.query}
                maxLength={240}
                onChange={(e) => search({ query: e.target.value })}
              />
              {filter.query && (
                <button aria-label="Clear search" onClick={() => search({ query: '' })}>
                  <X />
                </button>
              )}
            </div>
            <div className="libFilters">
              <select
                aria-label="Asset type"
                value={filter.kind ?? ''}
                onChange={(e) => search({ kind: (e.target.value as AssetKind) || undefined })}
              >
                <option value="">All asset types</option>
                {options.map(([k, name]) => (
                  <option key={k} value={k}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Asset status"
                value={filter.status ?? ''}
                onChange={(e) => search({ status: (e.target.value as Status) || undefined })}
              >
                <option value="">All statuses</option>
                {Object.entries(statuses)
                  .filter(([k]) =>
                    importing ? k !== 'view' : ['view', 'incompatible', 'unreadable'].includes(k),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </div>
            {canConvert && (
              <div className="libFilters">
                <select
                  aria-label="Conversion filter"
                  value={filter.conversion ?? ''}
                  onChange={(e) =>
                    search({ conversion: (e.target.value as Filter['conversion']) || undefined })
                  }
                >
                  <option value="">All artwork states</option>
                  <option value="available">Convertible</option>
                  <option value="converted">Converted</option>
                </select>
                {filter.conversion === 'converted' ? (
                  <button
                    disabled={editing || pending || !items?.converted}
                    onClick={() => convert({ filter, discard: true })}
                  >
                    Discard ({count(items?.converted ?? 0)})
                  </button>
                ) : (
                  <button
                    disabled={editing || pending || !items?.convertible}
                    title="Convert incompatible artwork across all filtered pages"
                    onClick={() => convert({ filter })}
                  >
                    Convert ({count(items?.convertible ?? 0)})
                  </button>
                )}
              </div>
            )}
            <div className="libFilters">
              <select
                aria-label="Match confidence"
                value={filter.confidence ?? ''}
                onChange={(e) =>
                  search({ confidence: (e.target.value as Filter['confidence']) || undefined })
                }
              >
                <option value="">Any confidence</option>
                {confidence.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              {importing ? (
                <select
                  aria-label="Selection filter"
                  value={filter.issues ? 'issues' : filter.selected ? 'selected' : ''}
                  onChange={(e) =>
                    search({ selected: e.target.value === 'selected', issues: e.target.value === 'issues' })
                  }
                >
                  <option value="">All choices</option>
                  <option value="selected">Selected & issues</option>
                  <option value="issues">Issues only</option>
                </select>
              ) : (
                <small>{count(total)} results</small>
              )}
            </div>
          </div>
          {importing && (
            <div className="libBulk">
              <button
                disabled={editing || pending || !items?.additions}
                title="Select every new asset matching this filter"
                onClick={() => choose({ filter, action: 'add' })}
              >
                Add new ({count(items?.additions ?? 0)})
              </button>
              <button
                disabled={editing || pending || !items?.updates}
                title="Select unchosen updates matching this filter"
                onClick={() => choose({ filter, action: 'update' })}
              >
                Update ({count(items?.updates ?? 0)})
              </button>
              <button
                disabled={editing || pending || !total}
                title="Clear choices matching this filter"
                onClick={() => choose({ filter, action: 'clear' })}
              >
                Clear
              </button>
            </div>
          )}
          <div ref={list} className="libRows" aria-busy={pending || editing}>
            {(!pending || key) &&
              items?.rows.map((row) => (
                <div
                  key={row.key}
                  className={'libRow' + (row.key === key ? ' active' : '') + (row.issue ? ' issue' : '')}
                >
                  {importing && mark(row, choose, editing || pending)}
                  <button
                    title={row.issue ?? row.reason}
                    aria-current={row.key === key}
                    onClick={() => open(row.key)}
                    onKeyDown={(e) => {
                      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
                      const el = e.currentTarget.parentElement!
                      const adjacent =
                        e.key === 'ArrowDown' ? el.nextElementSibling : el.previousElementSibling
                      const button = adjacent?.querySelector('button')
                      if (button) {
                        e.preventDefault()
                        button.focus()
                        button.click()
                      }
                    }}
                  >
                    <span>
                      <b>{row.name}</b>
                      <small>
                        {row.kind} · {row.id}
                        {row.conversion === 'available'
                          ? ' · convertible'
                          : row.conversion
                            ? ' · converted'
                            : ''}
                        {row.required ? ' · required' : row.choice ? ' · ' + row.choice.action : ''}
                      </small>
                    </span>
                    {(importing || row.status !== 'view') && status(row.status)}
                  </button>
                </div>
              ))}
            {!total &&
              !pending &&
              (detail?.conversion ? (
                <p>
                  Converted assets have left this filter.{' '}
                  <button
                    onClick={() =>
                      search({ conversion: 'converted', status: undefined, issues: false, selected: false })
                    }
                  >
                    Show converted
                  </button>
                </p>
              ) : (
                <p>No matching assets.</p>
              ))}
          </div>
          <div className="libPager">
            <button
              aria-label="Previous page"
              disabled={pending || !offset}
              onClick={() => changePage(offset - 100)}
            >
              <ChevronLeft />
            </button>
            <span>
              {editing
                ? 'Checking dependencies…'
                : pending
                  ? 'Searching…'
                  : total
                    ? count(offset + 1) + '–' + count(Math.min(offset + 100, total)) + ' of ' + count(total)
                    : '0 results'}
            </span>
            <button
              aria-label="Next page"
              disabled={pending || offset + 100 >= total}
              onClick={() => changePage(offset + 100)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        {detail ? (
          <Inspector
            key={detail.row.key}
            paused={paused}
            info={info}
            detail={detail}
            locked={pending || editing || reading || (candidate !== undefined && candidate !== detail.target)}
            target={(id) => match(id)}
            actor={animate}
            choose={(choice) => choose({ key: detail.row.key, choice })}
            convert={convert}
            identify={(name) => edit(() => api.identifyAsset(info.id, detail.row.key, name))}
            jump={(k) => open(k, true)}
            back={
              trail.length
                ? () => {
                    open(trail.at(-1)!)
                    go((t) => t.slice(0, -1))
                  }
                : undefined
            }
          />
        ) : (
          <div className="libStart">
            <Search />
            <span>{key || pending ? 'Reading asset…' : 'Choose an asset to inspect'}</span>
          </div>
        )}
      </div>
      {importing && summary && (
        <footer>
          <span>
            <b>{count(summary.added)} new</b> · {count(summary.updated)}{' '}
            {summary.updated === 1 ? 'update' : 'updates'} · {count(summary.required)} required
            {summary.converted > 0 && ' · ' + count(summary.converted) + ' converted'}
          </span>
          {!!summary.issues && (
            <button className="libWarn" onClick={() => problems(!issues)}>
              <AlertTriangle />
              {count(summary.issues)} {summary.issues === 1 ? 'issue' : 'issues'}
            </button>
          )}
          <button
            disabled={editing || !summary.choices}
            onClick={() => choose({ filter: { query: '' }, action: 'clear' })}
          >
            Clear all
          </button>
          <button
            className="primary"
            disabled={pending || editing || !selected || !!summary.issues}
            onClick={review}
          >
            Review files
            <ChevronRight />
          </button>
          {issues && (
            <div className="libIssues">
              <div>
                <strong>Resolve before import</strong>
                <button
                  onClick={() => {
                    problems(false)
                    search({
                      query: '',
                      kind: undefined,
                      status: undefined,
                      confidence: undefined,
                      conversion: undefined,
                      selected: false,
                      issues: true,
                    })
                  }}
                >
                  Show all issues
                </button>
                <button
                  disabled={editing || pending}
                  title="Deselect all changes that have an issue or depend on one"
                  onClick={() => {
                    problems(false)
                    choose({ action: 'deselectBlocked' })
                  }}
                >
                  Deselect affected
                </button>
                <button aria-label="Hide issues" onClick={() => problems(false)}>
                  <X />
                </button>
              </div>
              {summary.problems.map((p) => (
                <button key={p.key} onClick={() => open(p.key, true)}>
                  <code>{p.key}</code>
                  <span>{p.reason}</span>
                </button>
              ))}
            </div>
          )}
        </footer>
      )}
    </>
  )
}

type InspectorProps = {
  paused: boolean
  info: LibraryInfo
  detail: AssetDetail
  locked: boolean
  target: (key: string) => void
  actor: (key: string) => void
  choose: (choice?: Choice) => void
  convert: (request: ConversionRequest) => void
  identify: (name: string) => void
  jump: (key: string) => void
  back?: () => void
}
function Inspector({
  paused,
  info,
  detail: d,
  locked,
  target,
  actor,
  choose,
  convert,
  identify,
  jump,
  back,
}: InspectorProps) {
  const { row, changes } = d
  const importing = info.mode === 'import'
  const [alias, rename] = useState(d.aliases.find((a) => a.source === 'Manual')?.name ?? '')
  const [names, toggle] = useState(false)
  const [query, search] = useState(''),
    [found, results] = useState(d.candidates)
  const [name, symbol] = useState(row.choice?.symbol ?? '')
  const [subject, using] = useState('')
  const [tab, select] = useState(changes.length ? 'Changes' : 'Properties')
  const [compareCurrent, compare] = useState(false)
  function showComparison(button: HTMLButtonElement, current: boolean) {
    compare(current)
    if (window.innerHeight <= 780) button.parentElement?.scrollIntoView({ block: 'start' })
  }
  const original = d.original && (!d.current || !compareCurrent) ? d.original : undefined
  const views = d.motion
    ? [d.incoming, ...(d.motion.preview ? [d.motion.preview] : [])]
    : original
      ? [original, d.incoming]
      : d.current
        ? [d.current, d.incoming]
        : [d.incoming]
  const action = row.choice?.action
  const active = action === 'update' && row.choice?.target === d.target
  const approved =
    action === 'reuse' &&
    row.choice?.target === d.target &&
    row.choice?.subject === d.motion?.subject &&
    !row.issue
  const links = d.dependencies
  const options = query ? found : d.candidates
  const [error, fail] = useState('')
  useEffect(() => {
    if (!query) return
    let live = true
    const timer = setTimeout(
      () =>
        window.studio.libraryTargets(info.id, row.key, query).then(
          (r) => {
            if (live) results(r)
          },
          (e) => {
            if (live) fail(message(e))
          },
        ),
      120,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query])
  const badName = !!name && !/^[a-z][a-z0-9_]{0,39}$/.test(name)
  const tabs = Object.entries({
    Changes: changes.length,
    Properties: 1,
    Dependencies: links.length,
    References: d.references.length,
  })
  const current = tabs.some(([t, n]) => n && t === tab) ? tab : changes.length ? 'Changes' : 'Properties'
  const newSquare = row.kind === 'map' && !d.target && d.canCopy
  const chosen = changes.filter((c) => c.enabled).map((c) => c.field)
  function update(fields?: string[]) {
    choose({ action: 'update', target: d.target, fields })
  }
  function change(field: string, enabled: boolean) {
    const keys = enabled ? [...chosen, field] : chosen.filter((k) => k !== field)
    if (newSquare) choose({ action: 'add', fields: keys })
    else if (!keys.length) choose({ action: 'skip', fields: [] })
    else update(keys)
  }
  return (
    <div className="libInspector">
      <div className="libHeading">
        {back && (
          <button aria-label="Back to previous asset" onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <div>
          <small>
            {categories[row.kind]} · {row.id} · {row.confidence}
          </small>
          <h3 title={row.name}>{row.name}</h3>
        </div>
        {status(row.status)}
        <button aria-expanded={names} title="View and edit dictionary names" onClick={() => toggle(!names)}>
          <BookOpen />
          Names
        </button>
      </div>
      <div className="libDetail">
        {names && (
          <div className="libNames">
            {d.aliases.map((a) => (
              <div key={a.source + a.name}>
                <code>{a.name}</code>
                <span>
                  {a.source} · {a.confidence}
                </span>
              </div>
            ))}
            {!d.aliases.length && <p>No name found for this record.</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                identify(alias)
              }}
            >
              <input
                aria-label="Local alias"
                placeholder="Local alias for this asset"
                maxLength={192}
                value={alias}
                onChange={(e) => rename(e.target.value)}
              />
              <button disabled={locked} type="submit">
                Save alias
              </button>
              {d.aliases.some((a) => a.source === 'Manual') && (
                <button
                  type="button"
                  onClick={() => {
                    rename('')
                    identify('')
                  }}
                >
                  Remove
                </button>
              )}
            </form>
            <small>Aliases stay in your local dictionary. Saving a name leaves the project unchanged.</small>
          </div>
        )}
        {importing && row.kind !== 'other' && !d.motion && !d.needsSequence && (
          <div className="libMatch">
            {row.kind !== 'map' && (
              <input
                aria-label="Find destination"
                value={query}
                maxLength={100}
                placeholder="Find destination by name or #ID"
                onChange={(e) => search(e.target.value)}
              />
            )}
            <select
              aria-label="Match to existing asset"
              value={options.some((o) => o.key === d.target) ? d.target : ''}
              onChange={(e) => {
                target(e.target.value)
                search('')
                select('Changes')
              }}
            >
              <option value="" disabled>
                {options.length ? 'Choose a candidate (' + options.length + ')' : 'No candidates'}
              </option>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {error && <small>{error}</small>}
          </div>
        )}
        {row.issue && (
          <div className="libWarn">
            <AlertTriangle />
            {row.issue}
          </div>
        )}
        {row.conversion && <ConversionPanel detail={d} info={info} locked={locked} convert={convert} />}
        {d.motion && <MotionPanel detail={d} locked={locked} target={target} />}
        {d.needsSequence && (
          <p className="libWarn">
            This rig cannot be converted. Open a sequence in References to preview a project animation.
          </p>
        )}
        {importing && !d.features && !d.motion && (
          <p className="libReason">
            {row.reason}
            {row.required ? ' · Required by another selection' : ''}
          </p>
        )}
        {d.original && d.current && (
          <div className="libTabs">
            <button
              className={!compareCurrent ? 'active' : ''}
              aria-pressed={!compareCurrent}
              onClick={(e) => showComparison(e.currentTarget, false)}
            >
              Original / Converted
            </button>
            <button
              className={compareCurrent ? 'active' : ''}
              aria-pressed={compareCurrent}
              onClick={(e) => showComparison(e.currentTarget, true)}
            >
              Current / Converted
            </button>
          </div>
        )}
        <Preview
          paused={paused}
          views={views}
          labels={
            d.motion
              ? ['Incoming', 'Project animation']
              : d.original
                ? [original ? 'Original' : 'Current', 'Converted']
                : undefined
          }
          comparing={importing}
        />
        {(row.kind === 'seq' || row.kind === 'animset') && (
          <form
            className="libSubject"
            onSubmit={(e) => {
              e.preventDefault()
              actor(subject.trim())
            }}
          >
            <label>
              Preview on
              <input
                aria-label="Animation subject"
                placeholder="npc:0 or model:123"
                value={subject}
                onChange={(e) => using(e.target.value)}
              />
            </label>
            <button>Use model</button>
          </form>
        )}
        <div className="libTabs">
          {tabs.map(
            ([name, n]) =>
              n > 0 && (
                <button key={name} className={current === name ? 'active' : ''} onClick={() => select(name)}>
                  {name}
                  {name === 'Properties' ? '' : ' · ' + n}
                </button>
              ),
          )}
        </div>
        {current === 'Changes' ? (
          <div className="libFields">
            <div>
              <b>{row.kind === 'map' ? 'Map layers' : 'Update fields'}</b>
              <b>Current</b>
              <b>Incoming</b>
            </div>
            {changes.map((c) => (
              <label key={c.field}>
                <span title={c.locked}>
                  <Toggle
                    entry={c}
                    checked={c.enabled}
                    disabled={locked || !!c.locked || (!newSquare && !d.canUpdate)}
                    onChange={(enabled) => change(c.field, enabled)}
                  />
                  {c.field}
                  {c.locked && <small>{c.locked}</small>}
                </span>
                <code title={c.before}>{pretty(c.before)}</code>
                <code title={c.after}>{pretty(c.after)}</code>
              </label>
            ))}
            <small>
              {newSquare
                ? 'New squares include terrain and scenery. Check a spawn layer to import it too.'
                : 'Changing a field selects this update. Unchecked fields keep their current values.'}
            </small>
          </div>
        ) : current === 'Properties' ? (
          <div className="libProperties">
            {Object.entries({
              Source: d.incoming.file,
              Symbol: row.symbol,
              ...d.incoming.stats,
              ...d.incoming.fields,
              Fingerprint: d.incoming.digest,
            }).map(
              ([k, v]) =>
                v !== undefined && (
                  <div key={k}>
                    <span>{k}</span>
                    <code>{v}</code>
                  </div>
                ),
            )}
          </div>
        ) : (
          <Links links={current === 'References' ? d.references : links} jump={jump} />
        )}
      </div>
      {importing && (
        <div className="libDecisions">
          {row.choice && (
            <div>
              <small>
                {row.required
                  ? 'Required addition'
                  : action === 'add'
                    ? 'Add separately'
                    : action === 'reuse'
                      ? 'Use existing'
                      : action === 'update'
                        ? 'Update'
                        : 'Skipped'}
                {d.proposed ? ' · ' + d.proposed : ''}
              </small>
              <button onClick={() => choose()} disabled={locked || row.required}>
                Clear choice
              </button>
            </div>
          )}
          {d.motion && d.target && d.motion.preview && (
            <div>
              <button
                className={approved ? 'active' : 'primary'}
                disabled={locked}
                onClick={() => choose({ action: 'reuse', target: d.target, subject: d.motion?.subject })}
              >
                {approved ? 'Animation approved' : 'Approve animation'}
              </button>
            </div>
          )}
          {d.target && !d.motion && !d.needsSequence && (
            <div>
              <button
                disabled={locked}
                className={action === 'reuse' ? 'active' : ''}
                title="Use the destination when another selected asset needs this one"
                onClick={() => choose({ action: 'reuse', target: d.target })}
              >
                Reuse existing
              </button>
              {d.canUpdate ? (
                <button
                  className={active ? 'active' : 'primary'}
                  disabled={locked || (!!changes.length && !chosen.length)}
                  onClick={() => update(active ? row.choice?.fields : undefined)}
                >
                  {active ? 'Update selected' : 'Update existing'}
                </button>
              ) : (
                <small>{d.updateIssue}</small>
              )}
            </div>
          )}
          <div>
            {d.canCopy && row.kind !== 'map' && (
              <input
                aria-label="New symbol"
                placeholder="Automatic symbol"
                value={name}
                maxLength={40}
                aria-invalid={badName}
                onChange={(e) => symbol(e.target.value)}
              />
            )}
            {d.canCopy ? (
              <button
                className={action === 'add' ? 'active' : row.status === 'new' ? 'primary' : ''}
                title={
                  badName
                    ? 'Start with a lowercase letter. Use lowercase letters, digits and underscores.'
                    : 'Allocate a free ID and symbol.'
                }
                disabled={locked || badName}
                onClick={() =>
                  choose({ action: 'add', symbol: name || undefined, fields: newSquare ? chosen : undefined })
                }
              >
                {row.status === 'new' ? 'Add asset' : 'Import separately'}
              </button>
            ) : (
              !d.target && !d.motion && !row.conversion && <small>{d.copyIssue}</small>
            )}
            <button
              className={action === 'skip' ? 'active' : ''}
              disabled={locked}
              onClick={() => choose({ action: 'skip' })}
            >
              Skip
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Links({ links, jump }: { links: LinkRow[]; jump: (k: string) => void }) {
  const [n, more] = useState(80)
  return (
    <div className="libLinks">
      {links.slice(0, n).map((l) => (
        <button
          key={l.key}
          disabled={l.title.startsWith('Missing ') && l.status === 'unreadable'}
          onClick={() => jump(l.key)}
        >
          <span>{l.title}</span>
          {l.privateCopy && <small>Private copy</small>}
          {l.conversion && <small>{l.conversion === 'available' ? 'Convertible' : 'Converted'}</small>}
          {l.issue && <AlertTriangle />}
          {l.choice ?? status(l.status)}
          <ChevronRight />
        </button>
      ))}
      {links.length > n && <button onClick={() => more(n + 80)}>Show more</button>}
    </div>
  )
}
