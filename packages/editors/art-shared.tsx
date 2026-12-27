import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton, SearchBar } from '../ui/widgets.tsx'
import { get, leaveArt, set, source, task } from '../core/store.ts'
import type { Match, Project } from '../core/api.ts'
import type { ArtSelection, ArtDraft } from '../core/art.ts'

export type ArtProps = { project: Project; selection: ArtSelection; reviewing: boolean }

export function useDraft(changed: boolean) {
  useEffect(() => {
    set({ sourceDirty: changed })
    return () => set({ sourceDirty: false })
  }, [changed])
}

export function useAsset<T>(key: string, load: () => Promise<T>): { value?: T; error?: string } {
  const [data, update] = useState<{ key: string; value?: T; error?: string }>()
  useEffect(() => {
    if (!key) return
    let live = true
    load()
      .then((value) => {
        if (live) update({ key, value })
      })
      .catch((e) => {
        if (live) update({ key, error: e.message })
      })
    return () => {
      live = false
    }
  }, [key])
  return data?.key === key ? data : {}
}

export function ArtList<T>({
  title,
  items,
  active,
  select,
  describe,
  render,
  children,
}: {
  title: string
  items: T[]
  active?: T
  select: (entry: T) => void
  describe: (entry: T) => string
  render: (entry: T) => ReactNode
  children?: ReactNode
}) {
  const [q, search] = useState(''),
    [page, move] = useState<number>()
  const activeRow = useRef<HTMLButtonElement>(null)
  const results = useMemo(
    () => (q ? items.filter((item) => describe(item).toLowerCase().includes(q.toLowerCase())) : items),
    [items, q, describe],
  )
  const size = 60
  const current = page ?? (active ? Math.max(0, Math.floor(results.indexOf(active) / size)) : 0)
  const start = Math.min(current, Math.max(0, Math.ceil(results.length / size) - 1)) * size
  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [active, start])
  return (
    <div className="artList">
      {children}
      <SearchBar
        value={q}
        hint={'Search ' + title}
        change={(v) => {
          search(v)
          move(v ? 0 : undefined)
        }}
      />
      <div className="artListRows" key={q + start}>
        {results.slice(start, start + size).map((item, i) => (
          <button
            key={i}
            ref={item === active ? activeRow : undefined}
            className={item === active ? 'active' : ''}
            title={describe(item)}
            onClick={() => {
              if (item !== active && leaveArt()) select(item)
            }}
          >
            {render(item)}
          </button>
        ))}
        {!results.length && <p>No matches</p>}
      </div>
      <div className="artRow">
        <small>
          {results.length ? start + 1 : 0}–{Math.min(results.length, start + size)} of {results.length}
        </small>
        <span className="right" />
        <IconButton title={'Previous ' + title} disabled={!start} click={() => move(start / size - 1)}>
          <ChevronLeft />
        </IconButton>
        <IconButton
          title={'Next ' + title}
          disabled={start + size >= results.length}
          click={() => move(start / size + 1)}
        >
          <ChevronRight />
        </IconButton>
      </div>
    </div>
  )
}

export function References({ rows }: { rows: Match[] }) {
  const [limit, show] = useState(20)
  return (
    <div className="artReferences">
      <strong>References · {rows.length}</strong>
      {!rows.length && <p>No literal references found.</p>}
      {rows.slice(0, limit).map((row) => (
        <button
          key={row.file + ':' + row.line}
          title={row.file}
          onClick={() => {
            if (leaveArt()) source(row.file, row.line)
          }}
        >
          <span className="ellipsis">
            {row.file.split('/').at(-1)} · {row.line}
          </span>
          <small className="ellipsis">{row.preview}</small>
          <ArrowUpRight />
        </button>
      ))}
      {rows.length > limit && <button onClick={() => show(limit + 40)}>Show more</button>}
    </div>
  )
}

export function SymbolInput({ value, change }: { value: string; change: (s: string) => void }) {
  return (
    <label className="artField">
      New symbol
      <input
        aria-label="New asset symbol"
        spellCheck={false}
        value={value}
        placeholder="my_asset"
        maxLength={40}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}
export function proposedSymbol(name: string) {
  const value = name.toLowerCase().replace(/[^a-z0-9_]+/g, '_')
  return (/^[a-z]/.test(value) ? value : 'asset_' + value).slice(0, 40)
}

export function ReviewButton({ draft, onReview }: { draft?: ArtDraft; onReview?: () => void }) {
  return (
    <button
      className="primary"
      disabled={!draft || !draft.symbol}
      onClick={() => {
        if (!draft) return
        onReview?.()
        void task('Checking asset', async () => {
          const artReview = await window.studio.previewArt(draft)
          set({ artReview, ...('frame' in draft ? { art: { ...get().art!, frame: draft.frame } } : {}) })
        })
      }}
    >
      Review changes
    </button>
  )
}
