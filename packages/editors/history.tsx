import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, History, RefreshCw, RotateCcw } from 'lucide-react'
import type { SavePoint, RestoreReview } from '../core/backups.ts'
import type { Patch } from '../core/api.ts'
import { dirty, open, review, useStudio } from '../core/store.ts'
import { discardRecovery, restoreSave, resumeDraft } from '../core/team.ts'

export type Diff = (patches: Patch[]) => ReactNode

function RestorePaths({
  point,
  preview,
  diff,
  onError,
}: {
  point: SavePoint
  preview?: RestoreReview
  diff: Diff
  onError: (message: string) => void
}) {
  const [query, search] = useState('')
  const [offset, page] = useState(0)
  const [selected, select] = useState('')
  const [patch, load] = useState<Patch>()
  const files = useMemo(() => new Map(preview?.files.map((f) => [f.file, f])), [preview])
  const paths = useMemo(
    () => point.paths.filter((p) => p.toLowerCase().includes(query.trim().toLowerCase())),
    [point, query],
  )
  const large = point.paths.length > 20
  useEffect(() => {
    if (!selected) return
    let live = true
    window.studio.previewRestore(point.id, selected).then(
      (result) => {
        if (live) load(result.patches[0])
      },
      (e) => {
        if (live) onError(e.message.replace(/^.*?Error: /, ''))
      },
    )
    return () => {
      live = false
    }
  }, [selected, point.id])
  const move = (n: number) => {
    page(n)
    select('')
  }
  return (
    <>
      {large && (
        <div className="teamRow">
          <input
            type="search"
            aria-label="Search saved files"
            placeholder="Search file paths"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              move(0)
            }}
          />
          <button aria-label="Previous saved files" disabled={!offset} onClick={() => move(offset - 20)}>
            <ChevronLeft />
          </button>
          {paths.length
            ? offset + 1 + '–' + Math.min(offset + 20, paths.length) + ' of ' + paths.length
            : 'No matches'}
          <button
            aria-label="Next saved files"
            disabled={offset + 20 >= paths.length}
            onClick={() => move(offset + 20)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {paths.slice(offset, offset + 20).map((path) => {
        const file = files.get(path)
        const tooBig = file && (file.to ?? 0) + (file.from ?? 0) > 512 * 1024
        return (
          <div key={path}>
            <div className="historyPath">
              <code>{path}</code>
              {file && (
                <small>
                  {file.to === null ? 'Remove added file' : file.from === null ? 'Recreate file' : 'Replace'}
                  {file.binary ? ' · Binary' : tooBig ? ' · Large file' : ''} · {file.from ?? 0} →{' '}
                  {file.to ?? 0} bytes
                </small>
              )}
              {large && file && !file.binary && !tooBig && (
                <button
                  onClick={() => {
                    load(undefined)
                    select(selected === path ? '' : path)
                  }}
                >
                  {selected === path ? 'Hide changes' : 'Show changes'}
                </button>
              )}
            </div>
            {selected === path && (patch ? diff([patch]) : <p>Loading changes…</p>)}
          </div>
        )
      })}
      {preview && preview.patches.length > 0 && diff(preview.patches)}
    </>
  )
}

export function SaveHistory({ diff }: { diff: Diff }) {
  const [points, load] = useState<SavePoint[]>()
  const [point, choose] = useState<SavePoint>()
  const [preview, show] = useState<RestoreReview>()
  const [error, fail] = useState('')
  const [version, refresh] = useState(0)
  const pending = useStudio(dirty)
  useEffect(() => {
    let live = true
    window.studio.saveHistory().then(
      (history) => {
        if (!live) return
        load(history)
        choose(
          (current) =>
            history.find((p) => p.id === current?.id) ??
            history.find((p) => p.state === 'saved') ??
            history[0],
        )
      },
      (e) => {
        if (live) fail(String(e))
      },
    )
    return () => {
      live = false
    }
  }, [version])
  useEffect(() => {
    if (!point) return
    let live = true
    if (point.state === 'saved')
      window.studio.previewRestore(point.id).then(
        (result) => {
          if (live) show(result)
        },
        (e) => {
          if (live) fail(e.message.replace(/^.*?Error: /, ''))
        },
      )
    return () => {
      live = false
    }
  }, [point])
  return (
    <>
      <div className="teamRow">
        <History />
        Up to 20 successful saves for this project and revision
        <button
          className="right"
          onClick={() => {
            load(undefined)
            show(undefined)
            fail('')
            refresh((v) => v + 1)
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </div>
      {points?.length ? (
        <div className="teamSplit">
          <div className="teamRail" aria-label="Restore points">
            {points.map((p) => (
              <button
                key={p.id}
                className={p === point ? 'active' : ''}
                onClick={() => {
                  if (p === point) return
                  choose(p)
                  show(undefined)
                  fail('')
                }}
              >
                <strong>{new Date(p.time).toLocaleString()}</strong>
                <span>
                  #{p.id} ·{' '}
                  {p.state === 'pending'
                    ? 'Interrupted'
                    : p.state === 'failed'
                      ? 'Failed'
                      : p.restored
                        ? 'Restored #' + p.restored
                        : p.paths.length + ' file' + (p.paths.length === 1 ? '' : 's')}
                </span>
                <code>{p.paths[0]}</code>
              </button>
            ))}
          </div>
          <section className="teamScroll">
            <strong>Restore preview · #{point?.id}</strong>
            {point && (
              <RestorePaths
                key={point.id}
                point={point}
                preview={preview}
                diff={diff}
                onError={(message) => {
                  show(undefined)
                  fail(message)
                }}
              />
            )}
            {point?.state !== 'saved' && (
              <p>
                This batch did not finish. Check these files on disk. Only successful saves can be restored.
              </p>
            )}
            {error && (
              <p role="alert" className="teamError">
                {error}
              </p>
            )}
          </section>
        </div>
      ) : (
        <p>{error || (points ? 'No saves in this project yet.' : 'Reading history…')}</p>
      )}
      <footer>
        <span className="muted">
          {pending ? 'Resolve your map draft before restoring.' : 'Restoring creates another backup.'}
        </span>
        {pending ? (
          <button className="right" onClick={() => review()}>
            Review draft
          </button>
        ) : (
          <button
            className="primary right"
            disabled={!point || !preview}
            onClick={() => restoreSave(point!.id)}
          >
            <RotateCcw />
            Restore batch
          </button>
        )}
      </footer>
    </>
  )
}

export function RecoverDraft({ diff }: { diff: Diff }) {
  const record = useStudio((s) => s.recovery)!
  const [inspect, mode] = useState(false)
  return (
    <>
      <div className="teamRow">
        <History />
        <strong>
          {record.time ? 'Map draft · ' + new Date(record.time).toLocaleString() : 'Unreadable map draft'}
        </strong>
        <span className="right muted">
          {record.undo} undo · {record.redo} redo
        </span>
      </div>
      <section className="teamScroll">
        {record.issues.map((issue, i) => (
          <p className="teamError" key={i}>
            {issue}
          </p>
        ))}
        <p>
          {record.issues.length
            ? 'Resume is unavailable. Keep a copy of any edits you need, or restore the original files and reload.'
            : 'Resume restores the map selection and history. Content stays unchanged until you save.'}
        </p>
        {inspect && (
          <>
            <strong>Recovered changes</strong>
            {record.patches.length ? diff(record.patches) : <p>No edits at this history position.</p>}
            {!!record.incoming.length && (
              <>
                <strong>Changes on disk</strong>
                {diff(record.incoming)}
              </>
            )}
          </>
        )}
      </section>
      <footer>
        <button className="danger" onClick={discardRecovery}>
          Discard
        </button>
        <button onClick={() => open('choose')}>Open another folder</button>
        {!!record.issues.length && <button onClick={() => open('reload')}>Reload</button>}
        <button autoFocus className="right" onClick={() => mode(!inspect)}>
          {inspect ? 'Hide diff' : 'Inspect'}
        </button>
        <button className="primary" disabled={!!record.issues.length} onClick={resumeDraft}>
          Resume
        </button>
      </footer>
    </>
  )
}
