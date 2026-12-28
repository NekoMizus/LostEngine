import { useEffect, useState, type ReactNode } from 'react'
import { History, RefreshCw, RotateCcw } from 'lucide-react'
import type { SavePoint, RestoreReview } from '../core/backups.ts'
import type { Patch } from '../core/api.ts'
import { dirty, open, review, useStudio } from '../core/store.ts'
import { discardRecovery, restoreSave, resumeDraft } from '../core/team.ts'

export type Diff = (patches: Patch[]) => ReactNode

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
            {point?.paths.map((path) => {
              const file = preview?.files.find((f) => f.file === path)
              return (
                <div className="historyPath" key={path}>
                  <code>{path}</code>
                  {file && (
                    <small>
                      {file.to === null
                        ? 'Remove added file'
                        : file.from === null
                          ? 'Recreate file'
                          : 'Replace'}
                      {file.binary ? ' · Binary' : ''} · {file.from ?? 0} → {file.to ?? 0} bytes
                    </small>
                  )}
                </div>
              )
            })}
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
            {preview && preview.patches.length > 0 && diff(preview.patches)}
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
