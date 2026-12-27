import { useEffect, useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { report } from '../core/store.ts'
import type { Js5Profile } from '../cache/definitions.ts'
import type { CacheIssue, ScanProgress, ScanResult } from '../cache/scan.ts'

export function archiveName(profile: Js5Profile, archive: number) {
  if (archive === 2) return 'Configs'
  if (profile === '468' || profile === 'os217') return ''
  if (archive === 16) return 'Scenery'
  if (archive === 18) return 'NPCs'
  if (archive === 19) return 'Items'
  if (archive === 17 && profile === '500') return 'Enums'
  if (archive === 20) return 'Sequences'
  if (archive === 21) return 'Spot effects'
  if (archive === 22) return 'Varbits'
  return ''
}

export function CoveragePanel({
  archives,
  profile,
  inspect,
  running,
  setRunning,
}: {
  archives: number[]
  profile: Js5Profile
  inspect: (issue: CacheIssue) => void
  running: boolean
  setRunning: (v: boolean) => void
}) {
  const [chosen, setChosen] = useState(() => archives.filter((a) => archiveName(profile, a)))
  const [result, setResult] = useState<ScanResult>()
  const [progress, setProgress] = useState<ScanProgress>()
  const [focus, setFocus] = useState<number>()
  const current = result?.archives.find((a) => a.archive === focus)
  const total = result?.archives.reduce((sum, a) => sum + a.decoded + a.unsupported + a.damaged, 0) ?? 0
  const decoded = result?.archives.reduce((sum, a) => sum + a.decoded, 0) ?? 0
  useEffect(() => {
    const unsub = window.studio.onScan(setProgress)
    return () => {
      unsub()
      void window.studio.cancelScan().catch(report)
    }
  }, [])
  async function start() {
    setRunning(true)
    setResult(undefined)
    setProgress(undefined)
    try {
      const data = await window.studio.scanCache(chosen, profile)
      setResult(data)
      setFocus((data.archives.find((a) => a.issues.length) ?? data.archives[0])?.archive)
    } catch (e) {
      report(e)
    } finally {
      setRunning(false)
    }
  }
  return (
    <div className="cacheGrid coverageGrid">
      <div>
        <h4>Archives · {chosen.length}</h4>
        <button
          disabled={running}
          onClick={() => setChosen(chosen.length === archives.length ? [] : archives)}
        >
          {chosen.length === archives.length ? 'Clear all' : 'Select all'}
        </button>
        {archives.map((a) => (
          <label key={a}>
            <input
              disabled={running}
              type="checkbox"
              checked={chosen.includes(a)}
              onChange={(e) =>
                setChosen(
                  e.target.checked ? [...chosen, a].sort((a, b) => a - b) : chosen.filter((id) => id !== a),
                )
              }
            />
            {a} {archiveName(profile, a)}
          </label>
        ))}
      </div>
      <div>
        <h4 className="cacheTools">
          {running ? (
            <button onClick={() => window.studio.cancelScan().catch(report)}>Cancel scan</button>
          ) : (
            <button className="primary" disabled={!chosen.length} onClick={start}>
              <ScanSearch />
              Scan selected
            </button>
          )}
          {running && (
            <span role="status">
              {progress
                ? 'Archive ' +
                  progress.archive +
                  ' · ' +
                  progress.groups +
                  ' / ' +
                  progress.total +
                  ' groups · ' +
                  (progress.decoded + progress.unsupported + progress.damaged) +
                  ' records'
                : 'Starting scan…'}
            </span>
          )}
          {result && (
            <span role="status">
              {result.cancelled ? 'Cancelled · partial results' : 'Scan complete'} · {decoded} of {total}{' '}
              records decoded{total > 0 ? ' (' + ((100 * decoded) / total).toFixed(1) + '%)' : ''}
            </span>
          )}
        </h4>
        {!result && (
          <>
            <p>Choose archives to check against this profile. The cache stays read only.</p>
            <p>
              Counts include every file in readable groups. Files without a definition layout count as
              unsupported. Failed groups and indexes are listed separately.
            </p>
          </>
        )}
        {result && (
          <>
            <div className="coverageLine muted">
              <span>Archive</span>
              <span>Groups</span>
              <span>Decoded</span>
              <span>Unsupported</span>
              <span>Damaged</span>
              <span>Container errors</span>
            </div>
            {result.archives.map((a) => (
              <button
                key={a.archive}
                className={'listRow coverageLine ' + (a.archive === focus ? 'current' : '')}
                onClick={() => setFocus(a.archive)}
              >
                <span>
                  {a.archive} {archiveName(profile, a.archive)}
                </span>
                <span>
                  {a.groups} / {a.total}
                </span>
                <span>{a.decoded}</span>
                <span>{a.unsupported}</span>
                <span>{a.damaged}</span>
                <span>{a.unsupportedContainers + a.damagedContainers}</span>
              </button>
            ))}
            {current && (
              <>
                <p>
                  Archive {current.archive} · Containers · {current.unsupportedContainers} unsupported ·{' '}
                  {current.damagedContainers} unreadable
                </p>
                <strong>
                  {current.issues.length
                    ? 'Failure samples · select a file to inspect'
                    : 'No failures recorded'}
                </strong>
                {current.issues.map((issue, i) => (
                  <div className="cacheIssue" key={i}>
                    <div className="cacheTools">
                      {issue.file !== undefined ? (
                        <button onClick={() => inspect(issue)}>
                          Group {issue.group} · File {issue.file}
                        </button>
                      ) : (
                        <strong>{issue.group === undefined ? 'Index' : 'Group ' + issue.group}</strong>
                      )}
                      <span className={issue.status === 'damaged' ? 'danger' : 'muted'}>
                        {issue.status === 'damaged' && issue.file === undefined ? 'unreadable' : issue.status}{' '}
                        · {issue.error}
                      </span>
                    </div>
                    {issue.preview && (
                      <code>
                        Byte {issue.previewOffset ?? 0} · {issue.preview.match(/../g)?.join(' ')}
                      </code>
                    )}
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
