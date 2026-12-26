import { useState } from 'react'
import { dropEdits, dropPreview, type DropEdit, type DropTable } from '../formats/drops.ts'

export function DropEditor({
  table,
  items,
  draft,
  update,
  apply,
  source,
}: {
  table: DropTable
  items: Set<string>
  draft?: DropEdit[]
  update: (edits?: DropEdit[]) => void
  apply: () => void
  source: (line: number) => void
}) {
  const [query, search] = useState('')
  const initial = dropEdits(table)
  const edits = draft ?? initial
  const { ranges, error } = dropPreview(table, edits, items)
  const { total, branches, reason } = table
  const editable = !!total && !reason
  function field(i: number, key: keyof DropEdit, label: string) {
    return (
      <input
        aria-label={label + ' ' + (i + 1)}
        value={edits[i][key]}
        spellCheck={false}
        inputMode={key === 'item' ? 'text' : 'numeric'}
        list={key === 'item' ? 'drop-items' : undefined}
        onFocus={() => {
          if (key === 'item') search(edits[i].item)
        }}
        onChange={(e) => {
          const next = edits.slice()
          next[i] = { ...next[i], [key]: e.target.value }
          if (key === 'item') search(e.target.value)
          update(JSON.stringify(next) === JSON.stringify(initial) ? undefined : next)
        }}
      />
    )
  }
  function link(line: number) {
    return (
      <button className="npcLink" disabled={!!draft} onClick={() => source(line)}>
        Line {line}
      </button>
    )
  }
  return (
    <>
      <div className="dropBody">
        {reason && <div className="npcWarning">Read-only · {reason}</div>}
        {!table.rollLine && <p>No weighted roll in this handler.</p>}
        {(['Guaranteed', 'Configured', 'Independent', 'Special', 'Unresolved'] as const).map((kind) => {
          const notes = table.notes.filter((n) => n.kind === kind)
          if (!notes.length) return null
          return (
            <div className="dropNotes" key={kind}>
              <strong>{kind}</strong>
              <div>
                {notes.map((n, i) => (
                  <div key={i}>
                    {link(n.line)} <code>{n.text}</code>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
        {total && (
          <>
            <div className="dropSummary">
              <strong>Roll 0–{total - 1}</strong>
              {link(table.rollLine!)}
              <small>Odds when this roll is reached</small>
            </div>
            <div className="dropBar" aria-hidden="true">
              {ranges.map((r, i) => (
                <span
                  key={i}
                  title={branches[i].item ? edits[i].item : branches[i].label}
                  style={{
                    flex: r.weight,
                    background:
                      branches[i].label === 'Unassigned'
                        ? 'var(--border)'
                        : 'hsl(' + ((i * 137 + 162) % 360) + ' 52% 63%)',
                  }}
                />
              ))}
            </div>
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Item</th>
                  <th>Quantity</th>
                  <th>Weight</th>
                  <th>Range</th>
                  <th>Odds</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b, i) => {
                  const r = ranges[i]
                  return (
                    <tr key={i}>
                      <td>{link(b.line)}</td>
                      <td>
                        {editable && b.item ? field(i, 'item', 'Item') : <code>{b.label}</code>}
                        {b.item && !b.threshold && <small>Fallback</small>}
                      </td>
                      <td>
                        {editable && b.quantity
                          ? field(i, 'quantity', 'Quantity')
                          : (b.quantity?.value ?? '—')}
                      </td>
                      <td>{editable && b.threshold ? field(i, 'weight', 'Weight') : (r?.weight ?? '—')}</td>
                      <td>{r?.weight ? r.start + '–' + (r.start + r.weight - 1) : '—'}</td>
                      <td>
                        {r ? (
                          <>
                            {r.weight}/{total}
                            <small>{Number(((100 * r.weight) / total).toPrecision(4))}%</small>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {editable && (
              <datalist id="drop-items">
                {[...items]
                  .filter((s) => s.includes(query))
                  .slice(0, 60)
                  .map((s) => (
                    <option key={s} value={s} />
                  ))}
              </datalist>
            )}
          </>
        )}
      </div>
      {editable && (
        <div className="dropActions">
          {error ? (
            <span role="alert" className="npcWarning">
              {error}
            </span>
          ) : (
            <small>
              {draft
                ? 'Apply or reset before leaving this table.'
                : 'The final row receives the remaining weight.'}
            </small>
          )}
          <button className="right" disabled={!draft} onClick={() => update()}>
            Reset
          </button>
          <button className="active" disabled={!draft || !!error} onClick={apply}>
            Apply changes
          </button>
        </div>
      )}
    </>
  )
}
