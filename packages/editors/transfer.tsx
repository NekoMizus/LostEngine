import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, FolderOpen } from 'lucide-react'
import { structuredPatch } from 'diff'
import type { Matches, TransferRow, TransferReview, TransferSource } from '../core/transfer.ts'
import { saveTransfer } from '../core/team.ts'
import { report, task, useStudio } from '../core/store.ts'

const kinds = { loc: 'Scenery', npc: 'NPC', obj: 'Item', underlay: 'Underlay', overlay: 'Overlay' }
function transferLabel(row: TransferRow) {
  return kinds[row.kind] + ' · ' + (row.symbol || 'Unknown') + ' #' + row.id
}

function Symbols({
  matches,
  choices,
  choose,
}: {
  matches: Matches
  choices: Record<string, number>
  choose: (choices: Record<string, number>) => void
}) {
  const [active, select] = useState(matches.rows[0])
  const [query, search] = useState('')
  const [filter, find] = useState('')
  const [issues, only] = useState(matches.rows.some((row) => row.issue))
  const rows = matches.rows.filter(
    (row) => (!issues || row.issue) && transferLabel(row).toLowerCase().includes(filter.toLowerCase()),
  )
  const row = rows.includes(active) ? active : rows[0]
  const options = matches.options[row?.kind] ?? []
  const filtered = options.filter((a) =>
    (a.symbol + ' #' + a.id).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const target = row && options.find((a) => a.id === choices[row.key])
  return (
    <div className="transferSymbols">
      <div>
        <div className="teamRow">
          <input
            aria-label="Find source symbol"
            placeholder="Find source symbol or ID"
            value={filter}
            onChange={(e) => find(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={issues} onChange={(e) => only(e.target.checked)} /> Conflicts only
          </label>
        </div>
        <div className="transferList" aria-label="Source references">
          {!rows.length && (
            <p>
              {matches.rows.length
                ? 'No references match this filter.'
                : 'This square has no asset references.'}
            </p>
          )}
          {rows.map((r) => (
            <button
              key={r.key}
              aria-pressed={r === row}
              className={r === row ? 'active' : ''}
              onClick={() => {
                select(r)
                search('')
              }}
            >
              <span>
                {transferLabel(r)}
                <small>{r.issue ?? 'Matched to #' + r.target}</small>
              </span>
              <span>
                {r.count.toLocaleString()} {r.count === 1 ? 'use' : 'uses'}
              </span>
              {(!r.issue || choices[r.key] !== undefined) && <Check />}
            </button>
          ))}
        </div>
      </div>
      <div>
        {row && (
          <>
            <strong>{transferLabel(row)}</strong>
            {row.issue ? (
              <>
                <p className="teamNote">
                  {row.issue} ·{' '}
                  {target
                    ? 'Using ' + target.symbol + ' #' + target.id
                    : row.count === 1
                      ? 'Choose a replacement.'
                      : 'Choose one replacement for all ' + row.count.toLocaleString() + ' uses.'}
                </p>
                <input
                  aria-label="Find replacement"
                  placeholder="Find destination symbol or ID"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="transferList" aria-label="Replacement options">
                  {filtered.slice(0, 100).map((asset) => (
                    <button
                      key={asset.id}
                      aria-pressed={target === asset}
                      onClick={() => choose({ ...choices, [row.key]: asset.id })}
                    >
                      <span>{asset.symbol}</span>
                      <code>#{asset.id}</code>
                      {target === asset && <Check />}
                    </button>
                  ))}
                  {!filtered.length && <p>No compatible destination symbols found.</p>}
                  {filtered.length > 100 && <p>Showing 100 of {filtered.length}. Narrow your search.</p>}
                </div>
              </>
            ) : (
              <p>Exact symbol match · Destination #{row.target}</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Review({
  review,
  matches,
  choices,
}: {
  review: TransferReview
  matches: Matches
  choices: Record<string, number>
}) {
  const overrides = matches.rows.filter((row) => row.issue)
  const { before, after, file } = review.patch
  const diff = useMemo(
    () => structuredPatch('', '', before, after, '', '', { context: 2, maxEditLength: 1200, timeout: 160 }),
    [before, after],
  )
  return (
    <>
      <div className="projectSummary">
        <strong>{file}</strong>
        <span>
          {review.streams} streams packed · {review.bytes.toLocaleString()} bytes
        </span>
      </div>
      {!!overrides.length && (
        <details className="transferOverrides" open={overrides.length <= 3}>
          <summary>Manual replacements · {overrides.length}</summary>
          {overrides.map((row) => {
            const target = matches.options[row.kind]!.find((asset) => asset.id === choices[row.key])!
            return (
              <div key={row.key}>
                {transferLabel(row)} → {target.symbol} #{target.id} × {row.count.toLocaleString()}
              </div>
            )
          })}
        </details>
      )}
      {before === after ? (
        <p>These squares are already identical. Nothing to save.</p>
      ) : diff ? (
        <div className="diff" aria-label="Replacement diff">
          {diff.hunks.map((h, i) => (
            <div key={i}>
              <code>@@ line {h.oldStart}</code>
              {h.lines.map((line, j) => (
                <pre key={j} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : ''}>
                  {line}
                </pre>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="transferFull">
          <section>
            <strong>Remove entire square</strong>
            <pre className="del">{before}</pre>
          </section>
          <section>
            <strong>Replace with</strong>
            <pre className="add">{after}</pre>
          </section>
        </div>
      )}
    </>
  )
}

export function Transfer({ close }: { close: () => void }) {
  const project = useStudio((s) => s.project)!
  const current = useStudio((s) => s.map)
  const [source, pick] = useState<TransferSource>()
  const [from, start] = useState('')
  const [to, end] = useState(current)
  const [matches, show] = useState<Matches>()
  const [choices, choose] = useState<Record<string, number>>({})
  const [review, preview] = useState<TransferReview>()
  const unresolved = matches?.rows.filter((row) => row.issue && choices[row.key] === undefined).length
  const step = review ? 2 : matches ? 1 : 0
  useEffect(
    () => () => {
      void window.studio.closeTransfer().catch(report)
    },
    [],
  )
  function select() {
    return task('Reading source maps', async () => {
      const next = await window.studio.pickTransfer()
      if (!next) return
      pick(next)
      start(next.maps.includes(to) ? to : next.maps[0])
    })
  }
  function compare() {
    return task('Matching map symbols', async () => {
      const result = await window.studio.matchTransfer(from, to)
      choose({})
      show(result)
    })
  }
  function validate() {
    return task('Packing the replacement in a temporary folder', async () => {
      preview(await window.studio.previewTransfer(matches!.id, choices))
    })
  }
  return (
    <>
      <div className="transferSteps">
        {['Squares', 'Symbols', 'Review'].map((name, i) => (
          <strong key={i} aria-current={i === step ? 'step' : undefined}>
            {i + 1} · {name}
          </strong>
        ))}
      </div>
      {!matches ? (
        <div className="projectForm">
          <div className="projectPair">
            <section>
              <strong>Read-only source{source && ' · ' + source.revision}</strong>
              <code>{source?.root ?? 'Choose another Content project.'}</code>
              <button onClick={select}>
                <FolderOpen />
                {source ? 'Change source' : 'Choose source'}
              </button>
              {source && (
                <label>
                  Source square
                  <select value={from} onChange={(e) => start(e.target.value)}>
                    {source.maps.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
              )}
            </section>
            <section>
              <strong>Destination · {project.revision}</strong>
              <code>{project.root}</code>
              <label>
                Destination square
                <select value={to} onChange={(e) => end(e.target.value)}>
                  {project.maps.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            </section>
          </div>
          <p className="teamNote">
            Replaces all four planes of the destination square. Scripts, labels and ID tables stay unchanged.
          </p>
        </div>
      ) : (
        <>
          <div className="teamRow transferRoute">
            <code>
              {source!.revision} · {from}
            </code>
            <ArrowRight />
            <code>
              {project.revision} · {to}
            </code>
            <span className="right">
              {matches.rows.length} references · {unresolved ? unresolved + ' unresolved' : 'All resolved'}
            </span>
          </div>
          {review ? (
            <Review review={review} matches={matches} choices={choices} />
          ) : (
            <Symbols matches={matches} choices={choices} choose={choose} />
          )}
        </>
      )}
      <footer>
        <button onClick={close}>Cancel</button>
        {matches && <button onClick={() => (review ? preview(undefined) : show(undefined))}>Back</button>}
        {review ? (
          <button
            className="primary"
            disabled={review.patch.before === review.patch.after}
            onClick={() => saveTransfer(review.id)}
          >
            Replace {to}
          </button>
        ) : matches ? (
          <button className="primary" disabled={!!unresolved} onClick={validate}>
            Pack &amp; review
          </button>
        ) : (
          <button className="primary" disabled={!source} onClick={compare}>
            Match symbols
          </button>
        )}
      </footer>
    </>
  )
}
