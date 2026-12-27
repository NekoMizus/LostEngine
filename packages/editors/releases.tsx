import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import type { ReleaseFolders, ReleaseAction, ReleaseStatus } from '../packer/releases.ts'
import { report, task } from '../core/store.ts'

const labels = { installation: 'Choose runtime', operator: 'Choose operator', releases: 'Choose releases' }
const size = (n: number) => (n / 1048576).toFixed(1) + ' MiB'
const short = (id?: string) => id?.slice(0, 12) ?? 'None'
export function Releases({ close }: { close: () => void }) {
  const [paths, choose] = useState<Partial<ReleaseFolders>>({})
  const [status, show] = useState<ReleaseStatus>()
  const [note, say] = useState('')
  const candidate = status?.candidate
  const run = (action: ReleaseAction) =>
    task(
      action.kind === 'preview'
        ? 'Compiling a clean release'
        : action.kind === 'stage' || action.kind === 'activate' || action.kind === 'rollback'
          ? 'Checking the release in an isolated world'
          : 'Inspecting releases',
      async () => {
        say('')
        const result = await window.studio.release(action)
        show(result)
        if (action.kind === 'stage') say('Loopback check passed. Staged without changing the active release.')
        if (action.kind === 'activate' || action.kind === 'rollback')
          say('Loopback check passed. Active release is now ' + short(result.active) + '.')
      },
    )
  useEffect(
    () => () => {
      void window.studio.closeReleases().catch(report)
    },
    [],
  )
  function pick(field: keyof ReleaseFolders) {
    task('Choosing folder', async () => {
      const folder = await window.studio.pickRelease(field)
      if (folder) {
        choose({ ...paths, [field]: folder })
        show(undefined)
        say('')
      }
    })
  }
  const ready = paths.releases && paths.installation && paths.operator
  return (
    <>
      <div className="projectForm">
        <p>
          Use a matching 289 local game export, a separate operator folder with server.json and an existing
          releases folder. Only game data enters a release.
        </p>
        {(Object.keys(labels) as (keyof ReleaseFolders)[]).map((field) => (
          <div key={field} className="projectPicker">
            <button onClick={() => pick(field)}>
              <FolderOpen />
              {labels[field]}
            </button>
            <code>{paths[field] ?? 'No folder chosen'}</code>
          </div>
        ))}
        <div className="teamRow">
          <button disabled={!ready} onClick={() => run({ kind: 'inspect' })}>
            Check releases
          </button>
          <button disabled={!ready} onClick={() => run({ kind: 'preview' })}>
            Review saved build
          </button>
          {status && !!status.staged.length && (
            <select
              aria-label="Review staged release"
              value={candidate?.staged ? candidate.id : ''}
              onChange={(e) => run({ kind: 'select', id: e.target.value })}
            >
              <option value="" disabled>
                Review staged release
              </option>
              {status.staged.map((id) => (
                <option key={id} value={id}>
                  {short(id)}
                  {id === status.active ? ' · active' : id === status.previous ? ' · previous' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
        {status && (
          <>
            <div className="projectSummary">
              <strong>Active · {short(status.active)}</strong>
              <span>Previous · {short(status.previous)}</span>
              <span>{status.members ? 'Members' : 'Free world'}</span>
              <span>{size(status.available)} free</span>
            </div>
            {status.running && (
              <div className="teamNote">
                Stop the managed service and check releases again before switching.
              </div>
            )}
            {note && <p role="status">{note}</p>}
            {candidate && (
              <div>
                <strong>
                  {candidate.staged ? 'Staged' : 'Dry run'} · {short(candidate.id)} · {size(candidate.bytes)}
                </strong>
                <p>
                  {candidate.changes.length} added or changed · {candidate.unchanged} unchanged
                </p>
                <div className="diff" style={{ maxHeight: '24vh' }}>
                  {candidate.changes.map(({ file, before, after }) => (
                    <div key={file}>
                      {file} · {before === undefined ? 'New' : before.toLocaleString()} →{' '}
                      {after.toLocaleString()} B
                    </div>
                  ))}
                  {!candidate.changes.length && 'Matches the active release.'}
                </div>
                {!candidate.staged && status.staged.includes(candidate.id) && (
                  <p>Already staged. Select this release above to verify it.</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <footer>
        <button onClick={close}>Close</button>
        {status?.previous && (
          <button
            disabled={status.running}
            onClick={() => run({ kind: 'rollback', reviewId: status.reviewId })}
          >
            Roll back to {short(status.previous)}
          </button>
        )}
        {status && candidate && !candidate.staged && (
          <button
            className="primary"
            disabled={status.staged.includes(candidate.id)}
            onClick={() => run({ kind: 'stage', reviewId: status.reviewId })}
          >
            Stage and test
          </button>
        )}
        {status && candidate?.staged && candidate.id !== status.active && (
          <button
            className="primary"
            disabled={status.running}
            onClick={() => run({ kind: 'activate', reviewId: status.reviewId })}
          >
            Activate release
          </button>
        )}
      </footer>
    </>
  )
}
