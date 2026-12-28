import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Palette, RotateCcw } from 'lucide-react'
import type { AssetDetail, ConversionRequest, LibraryInfo } from '../../core/import/api.ts'
import { message } from './format.ts'

type Props = {
  detail: AssetDetail
  info: LibraryInfo
  locked: boolean
  convert: (request: ConversionRequest) => void
}

export function ConversionPanel({ detail: d, info, locked, convert }: Props) {
  const report = d.conversion
  const [reference, select] = useState(report?.reference ?? '')
  const [search, query] = useState('')
  const [results, show] = useState<AssetDetail['candidates']>([])
  const [error, fail] = useState('')
  const canChoose = ['model', 'animset', 'sprite', 'texture', 'font', 'title'].includes(d.row.kind)
  useEffect(() => {
    select(report?.reference ?? '')
    query('')
  }, [report?.reference])
  useEffect(() => {
    if (!search.trim()) {
      show([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      window.studio.libraryTargets(info.id, d.row.key, search).then(
        (rows) => {
          if (live) {
            show(rows)
            fail('')
          }
        },
        (e) => {
          if (live) fail(message(e))
        },
      )
    }, 120)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [search, info.id, d.row.key])
  const changed = (report?.reference ?? '') !== reference
  const choices = results.slice()
  if (reference && !choices.some((row) => row.key === reference))
    choices.unshift({
      key: reference,
      label: reference === report?.reference ? report.style : reference,
    })
  return (
    <section className={'libConversion' + (report ? ' ready' : '')} aria-label="Project style conversion">
      <div>
        {report ? <Check /> : <AlertTriangle />}
        <b>
          {report ? 'Converted for Content ' : 'Incompatible with Content '}
          {info.destination}
        </b>
        {report && (
          <button disabled={locked} onClick={() => convert({ key: d.row.key, discard: true })}>
            <RotateCcw /> Discard conversion
          </button>
        )}
      </div>
      {report ? (
        <>
          <p>{report.notes[0]}</p>
          {report.notes.length > 1 ? (
            <details className="libConversionNotes">
              <summary>Conversion details · {report.style}</summary>
              <ul>
                {report.notes.slice(1).map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </details>
          ) : (
            <small>{report.style}</small>
          )}
        </>
      ) : (
        <p>{d.features?.join(' · ')}. Conversion can lose detail. Review the result before importing.</p>
      )}
      <div>
        {canChoose && (
          <details>
            <summary>Style reference{reference ? ' · ' + reference : ''}</summary>
            <div className="libMatch">
              <input
                aria-label="Find style reference"
                maxLength={100}
                value={search}
                onChange={(e) => query(e.target.value)}
                placeholder="Search project by name or #ID"
              />
              <select aria-label="Style reference" value={reference} onChange={(e) => select(e.target.value)}>
                <option value="">Comparable project assets</option>
                {choices.map((row) => (
                  <option key={row.key} value={row.key}>
                    {row.label}
                  </option>
                ))}
              </select>
            </div>
            <small>
              {error ||
                (search && !results.length
                  ? 'No matches'
                  : 'This guides appearance only. It never selects a replacement.')}
            </small>
          </details>
        )}
        {(!report || changed) && (
          <button
            className="primary"
            disabled={locked}
            onClick={() => convert({ key: d.row.key, reference: reference || undefined })}
          >
            <Palette />
            {report ? 'Reconvert' : 'Convert to project style'}
          </button>
        )}
      </div>
      {d.conversionIssue && (
        <p className="libWarn" role="alert">
          {d.conversionIssue}
          {report && ' The previous conversion is still in use.'}
        </p>
      )}
    </section>
  )
}

export function MotionPanel({
  detail: d,
  locked,
  target,
}: {
  detail: AssetDetail
  locked: boolean
  target: (key: string) => void
}) {
  const motion = d.motion!
  const options = motion.candidates.slice()
  if (d.target && !options.some((r) => r.key === d.target))
    options.unshift({ key: d.target, label: d.current?.title ?? d.target })
  return (
    <section className="libConversion" aria-label="Replacement motion">
      <div>
        <AlertTriangle />
        <b>Incompatible animation rig</b>
      </div>
      <p>
        Preview a project sequence on {motion.subject ?? 'the incoming model'} and approve it to replace this
        motion. The original rig stays in the source.
      </p>
      <select
        aria-label="Compatible project animations"
        value={d.target ?? ''}
        disabled={locked || !options.length}
        onChange={(e) => target(e.target.value)}
      >
        <option value="" disabled>
          Choose a compatible animation
        </option>
        {options.map((row) => (
          <option key={row.key} value={row.key}>
            {row.label}
          </option>
        ))}
      </select>
      {motion.issue && <p className="libWarn">{motion.issue}</p>}
    </section>
  )
}
