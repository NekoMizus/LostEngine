import { useState } from 'react'
import { FolderOpen, Database } from 'lucide-react'
import { task, useStudio } from '../core/store.ts'
import { SearchBar } from '../ui/widgets.tsx'
import type { CacheFile, CacheInfo, CacheGroup } from '../cache/disk.ts'
export function CacheBrowser() {
  const latest = useStudio((s) => s.result)
  const [info, setInfo] = useState<CacheInfo>(),
    [archive, setArchive] = useState(-1)
  const [groups, setGroups] = useState<CacheGroup[]>([]),
    [group, setGroup] = useState(-1)
  const [files, setFiles] = useState<CacheFile[]>([]),
    [index, select] = useState(0)
  const [query, filter] = useState('')
  const [limit, setLimit] = useState(500)
  const matches = groups.filter((g) => String(g.id).includes(query))
  const file = files[index]
  function open(last = false) {
    void task('Reading cache', async () => {
      const result = await window.studio.cacheOpen(last)
      if (!result) return
      setInfo(result)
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
      setGroup(-1)
      filter('')
      setLimit(500)
    })
  }
  function inspect(id: number) {
    void task('Unpacking group', async () => {
      setFiles([])
      setGroup(id)
      select(0)
      setFiles(await window.studio.inspect(archive, id))
    })
  }
  return (
    <>
      <div className="cacheTools">
        <button className="primary" onClick={() => open()}>
          <FolderOpen />
          Open cache
        </button>
        {latest?.full && (
          <button onClick={() => open(true)}>
            <Database />
            Latest build
          </button>
        )}
        <span className="right">
          {info
            ? info.revision === 500
              ? 'JS5 · 500 profile'
              : 'Legacy · 289 profile'
            : 'Legacy 289 / JS5 500'}{' '}
          · Read only
        </span>
      </div>
      {!info ? (
        <p>
          Choose the directory containing main_file_cache.dat or main_file_cache.dat2 and its index files.
        </p>
      ) : (
        <>
          <code className="filepath">{info.root}</code>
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
                    : a === 16
                      ? 'Scenery'
                      : a === 19
                        ? 'Items'
                        : ''}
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
              {files.map((f, i) => (
                <button
                  key={f.id}
                  className={'listRow ' + (index === i ? 'current' : '')}
                  onClick={() => select(i)}
                >
                  {f.id}
                  <span className="ellipsis">{f.definition?.name}</span>
                </button>
              ))}
            </div>
            <div>
              <h4>Details</h4>
              {file && (
                <>
                  <strong>{file.definition?.name || file.definition?.symbol}</strong>
                  <p>
                    {file.size} bytes · CRC {file.crc.toString(16)}
                  </p>
                  <code>{file.preview.match(/../g)?.join(' ')}</code>
                  <p>{file.error}</p>
                  {file.definition &&
                    Object.entries({ ID: String(file.definition.id), ...file.definition.fields }).map(
                      ([k, v]) => (
                        <div className="property" key={k}>
                          <span>{k}</span>
                          <code>{v}</code>
                        </div>
                      ),
                    )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
