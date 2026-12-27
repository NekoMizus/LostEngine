import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { devNull } from 'node:os'
import { filePath } from './files.ts'

export type GitFile = {
  group: 'Staged' | 'Unstaged' | 'Untracked'
  status: string
  file: string
  previous?: string
}
export type GitChanges = {
  branch: string
  initial: boolean
  files: GitFile[]
  commits: { hash: string; date: string; subject: string }[]
}
export type GitDiff = { text: string; notice?: string }
const output = 2 * 1024 * 1024

function repository(root: string) {
  const options = [
    '--no-pager',
    '--no-optional-locks',
    '--literal-pathspecs',
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.untrackedCache=false',
    '-c',
    'color.ui=false',
  ]
  const run = (...args: string[]) => {
    try {
      return execFileSync('git', [...options, ...args], {
        cwd: root,
        timeout: 10000,
        maxBuffer: output,
        windowsHide: true,
        shell: false,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          LC_ALL: 'C',
          GIT_CONFIG_GLOBAL: devNull,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_TERMINAL_PROMPT: '0',
          GIT_NO_LAZY_FETCH: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      const error = e as NodeJS.ErrnoException & { stderr?: Buffer }
      if (error.code === 'ENOENT') throw Error('Git is unavailable. Install Git and restart the editor.')
      if (error.code === 'ENOBUFS') throw Error('Git output exceeds 2 MiB. Review this change in Git.')
      if (error.code === 'ETIMEDOUT') throw Error('Git did not respond within ten seconds.')
      const reason = error.stderr?.toString().trim()
      if (reason?.includes('not a git repository'))
        throw Error('This Content folder is outside a Git repository.')
      throw Error(reason?.slice(0, 400) || error.message)
    }
  }
  const git = (...args: string[]) => {
    const data = run(...args)
    const text = data.toString()
    if (!Buffer.from(text).equals(data)) throw Error('Git returned non-UTF-8 paths or text.')
    return text
  }
  const prefix = git('rev-parse', '--show-prefix').replace(/\n$/, '')
  // A repository can configure external clean filters even for status. Do not
  // launch helpers from a selected Content tree.
  for (const key of git('config', '--name-only', '--list', '-z').split('\0')) {
    if (/^filter\..+\.(?:clean|process)$/.test(key)) {
      const name = key.slice(0, key.lastIndexOf('.'))
      options.push('-c', key + '=', '-c', name + '.required=false')
    }
  }
  function pathInProject(file: string) {
    if (!file.startsWith(prefix)) throw Error('Git returned a path outside the open project.')
    const relative = file.slice(prefix.length)
    if (relative.split('/').some((p) => !p || p === '.' || p === '..')) throw Error('Invalid Git path.')
    return relative
  }
  function status() {
    const raw = git(
      'status',
      '--porcelain=v2',
      '--branch',
      '--untracked-files=all',
      '--ignore-submodules=all',
      '--renames',
      '-z',
      '--',
      '.',
    )
    const rows = raw.split('\0')
    const files: GitFile[] = []
    let branch = '',
      oid = ''
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (row.startsWith('# branch.head ')) branch = row.slice(14)
      if (row.startsWith('# branch.oid ')) oid = row.slice(13)
      if (!row || row.startsWith('#')) continue
      if (row.startsWith('? ')) {
        files.push({ group: 'Untracked', status: '?', file: pathInProject(row.slice(2)) })
        continue
      }
      // Porcelain v2, NUL-delimited. Consume only the fixed-width field count;
      // the filename can itself start with spaces or contain line breaks.
      const count = ({ '1': 8, '2': 9, u: 10 } as Record<string, number>)[row[0]]
      if (!count) throw Error('Unrecognized Git status.')
      let start = 0
      for (let n = 0; n < count; n++) {
        start = row.indexOf(' ', start) + 1
        if (!start) throw Error('Incomplete Git status.')
      }
      const file = pathInProject(row.slice(start))
      const previous = row[0] === '2' ? pathInProject(rows[++i]) : undefined
      const add = (group: GitFile['group'], status: string) => {
        if (status !== '.')
          files.push({ group, status, file, ...(previous && 'RC'.includes(status) && { previous }) })
      }
      if (row[0] === 'u') add('Unstaged', 'U')
      else {
        add('Staged', row[2])
        add('Unstaged', row[3])
      }
    }
    if (branch === '(detached)') branch = 'Detached HEAD · ' + oid.slice(0, 10)
    return { branch, initial: oid === '(initial)', files }
  }
  return { git, run, status }
}

export function gitChanges(root: string): GitChanges {
  const { git, status } = repository(root)
  const changes = status()
  const commits: GitChanges['commits'] = []
  if (!changes.initial) {
    const log = git('log', '-20', '--no-show-signature', '--format=%h%x00%cs%x00%s', '-z', '--', '.').split(
      '\0',
    )
    for (let i = 0; i + 2 < log.length; i += 3)
      commits.push({ hash: log[i], date: log[i + 1], subject: log[i + 2] })
  }
  return { ...changes, commits }
}

export function gitDiff(root: string, selection: GitFile): GitDiff {
  const { run, status } = repository(root)
  const entry = status().files.find((e) => e.file === selection.file && e.group === selection.group)
  if (!entry) throw Error('File status changed. Refresh Git Changes.')
  const { file, group, previous } = entry
  if (group === 'Untracked') {
    let full: string
    try {
      full = filePath(root, file)
    } catch {
      return { text: '', notice: 'Unavailable or linked file. No preview.' }
    }
    const size = fs.statSync(full).size
    if (size > output / 2) return { text: '', notice: 'Large file · ' + size + ' bytes. Review in Git.' }
    const data = fs.readFileSync(full)
    const text = data.toString()
    if (text.includes('\0') || !Buffer.from(text).equals(data))
      return { text: '', notice: 'Binary file · ' + data.length + ' bytes' }
    return {
      text: text ? '+' + text.replace(/\r?\n$/, '').replaceAll('\n', '\n+') : '',
      notice: text ? 'New file' : 'Empty file',
    }
  }
  const bytes = run(
    'diff',
    ...(group === 'Staged' ? ['--cached'] : []),
    '--relative',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--ignore-submodules=all',
    '--find-renames',
    '--',
    ...(previous ? [previous] : []),
    file,
  )
  const text = bytes.toString()
  if (text.includes('\0') || !Buffer.from(text).equals(bytes))
    return {
      text: '',
      notice: entry.status === 'D' ? 'Deleted binary file' : 'Binary or non-UTF-8 file changed',
    }
  const notice =
    entry.status === 'D'
      ? 'Deleted file'
      : entry.status === 'U'
        ? 'Unmerged in Git'
        : /^Binary files /m.test(text)
          ? 'Binary file changed'
          : undefined
  return { text, notice }
}
