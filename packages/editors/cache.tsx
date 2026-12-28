import { useState } from 'react'
import { FolderOpen, Database } from 'lucide-react'
import { task, useStudio, openLibrary } from '../core/store.ts'
import { SearchBar } from '../ui/widgets.tsx'
import type { Js5Profile } from '../cache/definitions.ts'
import { archiveName, CoveragePanel } from './coverage.tsx'
import type { CacheFile, CacheInfo, CacheGroup } from '../cache/disk.ts'
export function CacheBrowser() {
  const project = useStudio((s) => s.project)
  const latest = useStudio((s) => s.result)
  const [info, setInfo] = useState<CacheInfo>(),
    [archive, setArchive] = useState(-1)
  const [groups, setGroups] = useState<CacheGroup[]>([]),
    [group, setGroup] = useState(-1)
  const [files, setFiles] = useState<CacheFile[]>([]),
    [index, select] = useState(0)
  const [opened, setOpened] = useState(0)
  const [profile, setProfile] = useState<Js5Profile>('500')
  const [coverage, showCoverage] = useState(false)
  const [running, setRunning] = useState(false)
  const [fileFilter, filterFiles] = useState('')
  const [fileLimit, limitFiles] = useState(500)
  const [query, filter] = useState('')
  const [limit, setLimit] = useState(500)
  const matches = groups.filter((g) => String(g.id).includes(query))
  const file = files[index]
  const def = file?.definition ?? file?.partial
  const filtered = files.filter(
    (f) =>
      String(f.id).includes(fileFilter) ||
      (f.definition ?? f.partial)?.name.toLowerCase().includes(fileFilter.toLowerCase()),
  )
  const modern = info?.revision === 500
  // Configs and texture groups have individually addressable files.
  // Frames, widgets and map layers are viewed as assembled assets.
  const individual = modern && (archive === 2 || archive === 9 || (archive >= 16 && archive <= 22))
  const assetQuery = group < 0 ? '' : archive + '/' + group + (file && individual ? '/' + file.id : '')
  function open(last = false) {
    void task('Reading cache', async () => {
      const result = await window.studio.cacheOpen(last)
      if (!result) return
      setInfo(result)
      setOpened((n) => n + 1)
      setProfile('500')
      showCoverage(false)
      filterFiles('')
      filter('')
      setFiles([])
      setArchive(-1)
      setGroup(-1)
      setGroups([])
    })
  }
  function load(a: number) {
    void task('Reading index', async () => {
      const data = await window.studio.groups(a)
      setGroups(data)
      setArchive(a)
      setFiles([])
      filterFiles('')
      setGroup(-1)
      filter('')
      setLimit(500)
    })
  }
  function inspect(id: number, a = archive, fileId?: number) {
    void task('Unpacking group', async () => {
      const data = await window.studio.inspect(a, id, profile)
      const selected = fileId === undefined ? 0 : data.findIndex((f) => f.id === fileId)
      if (selected < 0) throw Error('File no longer in this group. Scan the cache again.')
      if (fileId !== undefined) {
        setGroups(await window.studio.groups(a))
        setArchive(a)
        filter(String(id))
        showCoverage(false)
      }
      setGroup(id)
      limitFiles(500)
      select(selected)
      filterFiles(selected >= 500 ? String(fileId) : '')
      setFiles(data)
    })
  }
  return (
    <>
      <div className="cacheTools">
        <button className="primary" disabled={running} onClick={() => open()}>
          <FolderOpen />
          Open cache
        </button>
        <button
          disabled={running}
          onClick={() =>
            openLibrary({
              mode: 'browse',
              fromCache: true,
              source: info ? 'cache' : undefined,
              profile: modern ? profile : undefined,
              query: assetQuery,
            })
          }
        >
          Asset viewer
        </button>
        {project && info && (
          <button
            disabled={running}
            onClick={() =>
              openLibrary({
                mode: 'import',
                fromCache: true,
                source: 'cache',
                profile: modern ? profile : undefined,
                query: assetQuery,
              })
            }
          >
            Import assets
          </button>
        )}
        {latest?.full && (
          <button disabled={running} onClick={() => open(true)}>
            <Database />
            Latest build
          </button>
        )}
        {modern && (
          <>
            <button disabled={running} onClick={() => showCoverage(!coverage)}>
              {coverage ? 'Browse groups' : 'Scan coverage'}
            </button>
            <select
              aria-label="JS5 profile"
              disabled={running}
              value={profile}
              onChange={(e) => {
                setProfile(e.target.value as Js5Profile)
                setGroup(-1)
                filterFiles('')
                setFiles([])
              }}
            >
              <option value="500">JS5 · 500 profile</option>
              <option value="468">JS5 · 468</option>
              <option value="681">JS5 · 681/682</option>
              <option value="os217">JS5 · OS 217</option>
            </select>
          </>
        )}
        <span className="right">
          {modern ? 'Revision unverified' : info ? 'Legacy · 289 profile' : 'Legacy / JS5'} · Read only
        </span>
      </div>
      {!info ? (
        <p>
          Choose the directory containing main_file_cache.dat or main_file_cache.dat2 and its index files.
        </p>
      ) : (
        <>
          <code className="filepath">{info.root}</code>
          {modern && (
            <div className="cacheCoverage" hidden={!coverage}>
              <CoveragePanel
                key={opened + ':' + profile}
                archives={info.archives}
                profile={profile}
                running={running}
                setRunning={setRunning}
                inspect={(issue) => inspect(issue.group!, issue.archive, issue.file)}
              />
            </div>
          )}
          {!coverage && (
            <div className="cacheGrid">
              <div>
                <h4>Archives</h4>
                {info.archives.map((a) => (
                  <button
                    className={'listRow ' + (a === archive ? 'current' : '')}
                    key={a}
                    onClick={() => load(a)}
                  >
                    {a}{' '}
                    {info.revision === 289
                      ? ['JAG', 'Models', 'Animations', 'Music', 'Maps'][a]
                      : archiveName(profile, a)}
                  </button>
                ))}
              </div>
              <div>
                <h4>Groups · {matches.length}</h4>
                <SearchBar
                  value={query}
                  change={(value) => {
                    filter(value)
                    setLimit(500)
                  }}
                  hint="ID"
                />
                {matches.slice(0, limit).map((g) => (
                  <button
                    className={'listRow ' + (g.id === group ? 'current' : '')}
                    key={g.id}
                    onClick={() => inspect(g.id)}
                  >
                    {g.id}
                    <small>{g.size} B</small>
                  </button>
                ))}
                {matches.length > limit && (
                  <button onClick={() => setLimit(limit + 500)}>Show more groups</button>
                )}
              </div>
              <div>
                <h4>Files · {files.length}</h4>
                {modern && files.length > 0 && (
                  <SearchBar
                    value={fileFilter}
                    change={(s) => {
                      filterFiles(s)
                      limitFiles(500)
                    }}
                    hint="File ID or name"
                  />
                )}
                {filtered.slice(0, fileLimit).map((f) => (
                  <button
                    key={f.id}
                    className={'listRow ' + (file === f ? 'current' : '')}
                    onClick={() => select(files.indexOf(f))}
                  >
                    {f.id}
                    <span className="ellipsis">{(f.definition ?? f.partial)?.name}</span>
                    {f.status && (
                      <small className={'right ' + (f.status === 'damaged' ? 'danger' : '')}>
                        {f.status}
                      </small>
                    )}
                  </button>
                ))}
                {filtered.length > fileLimit && (
                  <button onClick={() => limitFiles(fileLimit + 500)}>Show more files</button>
                )}
              </div>
              <div className="cacheDetails" key={group + '-' + index}>
                <h4>Details</h4>
                {file && (
                  <>
                    {modern && (
                      <p>
                        Archive {archive} · Group {group} · File {file.id}
                      </p>
                    )}
                    <strong>{def?.name || def?.symbol}</strong>
                    <p>
                      {file.size} bytes · CRC {file.crc.toString(16)}
                    </p>
                    <code>
                      {file.previewOffset !== undefined ? 'Byte ' + file.previewOffset + ' · ' : ''}
                      {file.preview.match(/../g)?.join(' ')}
                    </code>
                    {file.error && <p className="danger">{file.error}</p>}
                    {file.partial && <strong>Partial fields</strong>}
                    {def &&
                      Object.entries({ ID: String(def.id), ...def.fields }).map(([k, v]) => (
                        <div className="property" key={k}>
                          <span>{k}</span>
                          <code>{v}</code>
                        </div>
                      ))}
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}
