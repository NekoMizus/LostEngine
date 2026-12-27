import { useEffect, useState } from 'react'
import { GitBranch, RefreshCw, ArrowUpRight } from 'lucide-react'
import type { GitChanges, GitDiff, GitFile } from '../core/git.ts'
import { dirty, review, useStudio } from '../core/store.ts'
import { jumpToChange } from '../core/team.ts'

function FileDiff({ entry }: { entry: GitFile }) {
  const [patch, load] = useState<GitDiff>()
  const project = useStudio((s) => s.project)!
  useEffect(() => {
    let live = true
    window.studio.gitDiff(entry).then(
      (data) => {
        if (live) load(data)
      },
      (e) => {
        if (live) load({ text: '', notice: e.message.replace(/^.*?Error: /, '') })
      },
    )
    return () => {
      live = false
    }
  }, [entry])
  const { file } = entry
  const lines = patch?.text.split('\n', 4001)
  const known =
    project.files.includes(file) ||
    (/^maps\/m\d+_\d+\.jm2$/.test(file) && project.maps.includes(file.slice(5, -4)))
  return (
    <section className="teamDetail">
      <div className="teamRow">
        <code>{file}</code>
        {known && entry.status !== 'D' && (
          <button className="right" onClick={() => jumpToChange(file)}>
            Open file
            <ArrowUpRight />
          </button>
        )}
      </div>
      <small>
        {entry.group} ·{' '}
        {entry.group === 'Staged'
          ? 'HEAD to index'
          : entry.group === 'Untracked'
            ? 'New on disk'
            : 'Index to disk'}
      </small>
      {patch?.notice && <p>{patch.notice}</p>}
      {lines && lines.length > 4000 && <small>First 4,000 lines shown. Open the full diff in Git.</small>}
      {!patch ? (
        <p>Loading diff…</p>
      ) : (
        patch.text && (
          <div className="diff">
            {lines?.slice(0, 4000).map((line, i) => (
              <pre className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : ''} key={i}>
                {line}
              </pre>
            ))}
          </div>
        )
      )}
    </section>
  )
}

export function GitView() {
  const [revision, refresh] = useState(0)
  const [changes, show] = useState<GitChanges>()
  const [current, select] = useState<GitFile>()
  const [error, fail] = useState('')
  const pending = useStudio(dirty)
  useEffect(() => {
    let live = true
    window.studio.gitChanges().then(
      (result) => {
        if (!live) return
        show(result)
        select(
          (old) => result.files.find((f) => f.file === old?.file && f.group === old.group) ?? result.files[0],
        )
      },
      (e) => {
        if (live) fail(e.message.replace(/^.*?Error: /, ''))
      },
    )
    return () => {
      live = false
    }
  }, [revision])
  return (
    <>
      <div className="teamRow">
        <GitBranch />
        <strong>{changes?.branch}</strong>
        {changes?.initial && <span>New repository · No commits yet</span>}
        {pending && (
          <button className="active" onClick={() => review()}>
            Review unsaved editor changes
          </button>
        )}
        <button
          className="right"
          onClick={() => {
            show(undefined)
            fail('')
            refresh(revision + 1)
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </div>
      {changes ? (
        <div className="teamSplit">
          <div className="teamRail">
            {(['Staged', 'Unstaged', 'Untracked'] as const).map((group) => {
              const files = changes.files.filter((f) => f.group === group)
              return (
                <section key={group} aria-label={group}>
                  <strong>
                    {group} · {files.length}
                  </strong>
                  {files.map((f) => (
                    <button key={f.file} className={f === current ? 'active' : ''} onClick={() => select(f)}>
                      <code>
                        <b>{f.status}</b> {f.previous && f.previous + ' → '}
                        {f.file}
                      </code>
                    </button>
                  ))}
                </section>
              )
            })}
            <section aria-label="Committed history">
              <strong>Recent commits</strong>
              {changes.commits.map((c) => (
                <p key={c.hash}>
                  <code>
                    {c.hash} · {c.date}
                  </code>
                  <br />
                  {c.subject}
                </p>
              ))}
            </section>
          </div>
          {current ? (
            <FileDiff key={revision + current.group + current.file} entry={current} />
          ) : (
            <p>No saved changes in this folder.</p>
          )}
        </div>
      ) : (
        <p>{error || 'Reading Content repository…'}</p>
      )}
      <small>Read-only · Use Git to stage, commit and push. Unsaved editor drafts are separate.</small>
    </>
  )
}
