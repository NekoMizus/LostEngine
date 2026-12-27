import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Save } from 'lucide-react'
import { mergeMap, type MergeReview, type Side } from '../core/merge.ts'
import { draftPatches, open, useStudio, dirty } from '../core/store.ts'
import { saveMerge } from '../core/team.ts'
import type { Diff } from './history.tsx'

export function SharedEdits({ close, diff }: { close: () => void; diff: Diff }) {
  const external = useStudio((s) => s.external)
  const pending = useStudio(dirty)
  const [version, refresh] = useState(0)
  const [review, show] = useState<MergeReview>()
  const [error, fail] = useState('')
  const [choices, choose] = useState<Record<string, Side>>({})
  const [events, seen] = useState(external)
  const [expanded, expand] = useState(false)
  function restart() {
    choose({})
    expand(false)
    fail('')
    show(undefined)
    seen(external)
    refresh((v) => v + 1)
  }
  useEffect(() => {
    if (!pending) return
    let live = true
    window.studio.mergeInputs(draftPatches()).then(
      (data) => {
        if (live) show(data)
      },
      (e) => {
        if (live) fail(e.message.replace(/^.*?Error: /, ''))
      },
    )
    return () => {
      live = false
    }
  }, [pending, version])
  const result = useMemo(() => {
    if (!review || review.problems.length) return
    try {
      const merged = review.maps.map((p) => mergeMap(p, choices))
      return {
        conflicts: merged.flatMap((m) => m.conflicts),
        patches: [...review.related, ...merged.map((m) => m.patch)],
      }
    } catch (e) {
      return { error: 'Cannot safely merge this map. ' + (e as Error).message }
    }
  }, [review, choices])
  const unresolved = result?.conflicts?.filter((c) => !choices[c.id]).length ?? 0
  const changed = result?.patches?.filter((p) => p.before !== p.after)
  const incoming = review?.maps
    .filter((p) => p.before !== p.incoming)
    .map(({ file, before, incoming }) => ({ file, before, after: incoming }))
  const stale = events !== external
  return (
    <>
      <div className="teamRow">
        <strong>
          {external.length
            ? external.length + ' external ' + (external.length === 1 ? 'change' : 'changes')
            : 'No new file events'}
        </strong>
        {pending && (
          <button className="right" onClick={restart}>
            <RefreshCw />
            Restart review
          </button>
        )}
      </div>
      <div className="teamScroll">
        {external.length > 0 && (
          <details open={!pending}>
            <summary>Files changed since opening</summary>
            {external.map((path) => (
              <div className="historyPath" key={path}>
                <code>{path}</code>
              </div>
            ))}
          </details>
        )}
        {!pending ? (
          <p>Reload to refresh the map and source index. This clears map undo history.</p>
        ) : (
          <>
            <p>
              Compare the open baseline, your map draft and the latest files. Independent changes are
              combined. Saving reloads the project and clears map undo history.
            </p>
            {stale && (
              <div className="teamNote">
                Files changed during review. Restart to compare the latest versions.
              </div>
            )}
            {error && (
              <p role="alert" className="teamError">
                {error}
              </p>
            )}
            {!review && !error && <p>Reading the latest files…</p>}
            {!!incoming?.length && (
              <details open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
                <summary>
                  Incoming map changes · {incoming.length} {incoming.length === 1 ? 'square' : 'squares'}
                </summary>
                {expanded && diff(incoming)}
              </details>
            )}
            {review?.problems.map((problem) => (
              <p key={problem} className="teamError" role="alert">
                {problem}
              </p>
            ))}
            {result?.error && (
              <p role="alert" className="teamError">
                {result.error}
              </p>
            )}
            {result?.conflicts?.map((c) => (
              <fieldset key={c.id} className="mergeConflict">
                <legend>
                  {c.file} · {c.tile}
                </legend>
                {c.ambiguous && <p>Duplicate rows · Choose the entire stack.</p>}
                <div>
                  {(['base', 'local', 'incoming'] as const).map((side) => (
                    <section key={side}>
                      {side === 'base' ? (
                        <strong>Base</strong>
                      ) : (
                        <button
                          className={choices[c.id] === side ? 'active' : ''}
                          aria-pressed={choices[c.id] === side}
                          onClick={() => choose({ ...choices, [c.id]: side })}
                        >
                          {side === 'local' ? 'Use local' : 'Use incoming'}
                        </button>
                      )}
                      <pre>{c[side].join('\n') || 'Empty'}</pre>
                    </section>
                  ))}
                </div>
              </fieldset>
            ))}
            {unresolved ? (
              <p>
                Choose a side for {unresolved} remaining {unresolved === 1 ? 'conflict' : 'conflicts'} to
                review the result.
              </p>
            ) : (
              changed && (
                <>
                  <strong>Result compared with disk</strong>
                  {changed.length ? (
                    diff(changed)
                  ) : (
                    <p>The result matches the latest files. Accept to drop the local changes.</p>
                  )}
                </>
              )
            )}
          </>
        )}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        {pending ? (
          <button
            className="primary"
            disabled={!result?.patches || !!unresolved || stale}
            onClick={() => saveMerge(result!.patches!, restart)}
          >
            <Save />
            {!unresolved && changed?.length === 0 ? 'Accept disk version' : 'Save merged changes'}
          </button>
        ) : (
          <button className="primary" onClick={() => open('reload')}>
            Reload project
          </button>
        )}
      </footer>
    </>
  )
}
