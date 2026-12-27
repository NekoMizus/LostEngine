import { useEffect, useState } from 'react'
import { Check, File, FolderOpen } from 'lucide-react'
import type { CacheCopyReview, LegacySource, CacheCopyResult } from '../cache/copy.ts'
import { report, task } from '../core/store.ts'
import { SearchBar } from '../ui/widgets.tsx'

const names = ['JAG', 'Models', 'Animations', 'Music', 'Maps']
function number(value: number) {
  return value.toLocaleString('en-US')
}
function crc(value: number) {
  return value.toString(16).padStart(8, '0')
}
function Comparison({ review }: { review: CacheCopyReview }) {
  const { before, after } = review
  return (
    <>
      <div className="projectSummary">
        <strong>Version {review.version} preserved</strong>
        {number(review.groups)} sector chains checked
      </div>
      <table>
        <thead>
          <tr>
            <th>Group {review.group}</th>
            <th>Original</th>
            <th>Proposed</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Payload bytes</td>
            <td>{number(before.size)}</td>
            <td>{number(after.size)}</td>
          </tr>
          <tr>
            <td>Payload CRC32</td>
            <td>{crc(before.crc)}</td>
            <td>{crc(after.crc)}</td>
          </tr>
          <tr>
            <td>Packed bytes</td>
            <td>{number(before.packed)}</td>
            <td>{number(after.packed)}</td>
          </tr>
          <tr>
            <td>Gzip CRC32</td>
            <td>{crc(before.gzipCrc)}</td>
            <td>{crc(after.gzipCrc)}</td>
          </tr>
          <tr>
            <td>Sectors</td>
            <td>{number(before.sectors)}</td>
            <td>{number(after.sectors)}</td>
          </tr>
        </tbody>
      </table>
      <small>Packed sizes include the two-byte version. Gzip checksums exclude it.</small>
    </>
  )
}
export function CacheCopy({ close }: { close: () => void }) {
  const [source, setSource] = useState<LegacySource>()
  const [archive, selectArchive] = useState(-1)
  const [group, selectGroup] = useState(-1)
  const [query, filter] = useState('')
  const [review, setReview] = useState<CacheCopyReview>()
  const [saved, setSaved] = useState<CacheCopyResult>()
  useEffect(
    () => () => {
      void window.studio.closeCacheCopy().catch(report)
    },
    [],
  )
  function chooseArchive(id: number) {
    selectArchive(id)
    selectGroup(-1)
    setReview(undefined)
    filter('')
  }
  function open() {
    void task('Reading legacy indexes', async () => {
      const result = await window.studio.pickCacheSource()
      if (!result) return
      setSource(result)
      chooseArchive(result.groups[0].archive)
    })
  }
  function replace() {
    void task(
      'Checking the payload and all sector chains',
      async () => {
        setReview(undefined)
        const result = await window.studio.previewCacheCopy(archive, group)
        if (result) setReview(result)
      },
      { cancelCacheCopy: true },
    )
  }
  function save() {
    if (!review) return
    void task(
      'Copying the cache and comparing every group',
      async () => {
        const result = await window.studio.exportCacheCopy(review.id)
        if (result) setSaved(result)
      },
      { cancelCacheCopy: true },
    )
  }
  const matches =
    source?.groups.filter((g) => g.archive === archive && String(g.id).includes(query.trim())) ?? []
  return (
    <>
      <div className="projectForm">
        <div>
          <strong className="teamAlert">Advanced · Offline 289 export</strong>
          <p>
            Replace one gzip group in a new folder. Only cache data and indexes are copied. Clients may still
            require a full build to update version lists and checksums.
          </p>
        </div>
        {saved ? (
          <div className="projectForm">
            <div className="teamRow">
              <Check />
              Verified archive {archive}, group {group} · {number(saved.unchanged)} other groups unchanged
            </div>
            <code className="filepath">{saved.destination}</code>
          </div>
        ) : (
          <>
            <div className="projectPicker">
              <button onClick={open}>
                <FolderOpen />
                Choose original
              </button>
              {source ? (
                <code>{source.root}</code>
              ) : (
                <span className="muted">
                  Select a folder with main_file_cache.dat and its numbered indexes.
                </span>
              )}
            </div>
            {source && (
              <div className="copyColumns">
                <div>
                  <select
                    aria-label="Legacy archive"
                    value={archive}
                    onChange={(e) => chooseArchive(Number(e.target.value))}
                  >
                    {Array.from(new Set(source.groups.map((g) => g.archive))).map((id) => (
                      <option value={id} key={id}>
                        {id} · {names[id]}
                      </option>
                    ))}
                  </select>
                  <SearchBar value={query} change={filter} hint="Group ID" />
                  <div className="transferList">
                    {matches.slice(0, 200).map((g) => (
                      <button
                        key={g.id}
                        aria-pressed={g.id === group}
                        onClick={() => {
                          if (group !== g.id) setReview(undefined)
                          selectGroup(g.id)
                        }}
                      >
                        <span>Group {g.id}</span>
                        <small>{number(g.size)} B</small>
                      </button>
                    ))}
                    {!matches.length && <p>No matching groups.</p>}
                    {matches.length > 200 && <p>Showing 200 of {number(matches.length)}. Filter by ID.</p>}
                  </div>
                </div>
                <div>
                  {group === -1 ? (
                    <p>Select a group to review a replacement. Archive 0 (JAG) is read only.</p>
                  ) : (
                    <>
                      <div className="teamRow">
                        <strong>
                          {names[archive]} · Group {group}
                        </strong>
                        <button className="right" onClick={replace}>
                          <File />
                          Choose payload
                        </button>
                      </div>
                      {review ? (
                        <>
                          <code>{review.payload}</code>
                          <Comparison review={review} />
                        </>
                      ) : (
                        <p>
                          Choose uncompressed data up to 32 MiB. LostEngine adds gzip compression and
                          preserves the group version. The packed group must fit in 2,000,000 bytes.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <footer>
        <button onClick={close}>{saved ? 'Done' : 'Cancel'}</button>
        {!saved && (
          <button className="primary" disabled={!review} onClick={save}>
            Export to new folder
          </button>
        )}
      </footer>
    </>
  )
}
