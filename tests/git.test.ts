import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gitChanges, gitDiff } from '../packages/core/git.ts'
import { projectFixture } from './team-fixture.ts'

let f: ReturnType<typeof projectFixture>
beforeEach(() => {
  f = projectFixture()
})
afterEach(() => {
  vi.unstubAllEnvs()
  f.close()
})
function git(...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args],
    { cwd: f.tmp, encoding: 'utf8' },
  )
}
it('scopes status, history, renames, deletions and both diffs to nested Content without changing Git state', () => {
  const { root, write, read } = f
  const unusual = process.platform === 'win32' ? 'weird [*]'.replace('*', 'x') : '  --odd\t[*]\n☆'
  write('scripts/' + unusual, 'old\n')
  write('textures/bytes.png', Buffer.from([0, 255]))
  git('init', '-qb', 'practice')
  expect(gitChanges(root)).toMatchObject({ initial: true, branch: 'practice', commits: [] })
  git('add', 'Content')
  git('commit', '-qm', 'Start here')
  fs.writeFileSync(path.join(f.tmp, 'other'), 'not Content')
  git('add', 'other')
  git('commit', '-qm', 'Outside')
  const file = 'scripts/' + unusual
  write(file, 'stage\n')
  git('add', 'Content/' + file)
  write(file, 'unstaged\n')
  write('textures/bytes.png', Buffer.from([0, 254]))
  git('mv', 'Content/scripts/old.rs2', 'Content/scripts/renamed file.rs2')
  fs.unlinkSync(f.full('maps/labels.txt'))
  write('maps/m2_2.jm2', 'text')
  write('maps/asset', Buffer.from([0, 10]))
  fs.writeFileSync(path.join(f.tmp, 'other'), 'outside change')
  git('config', 'diff.external', 'false')
  const index = fs.readFileSync(path.join(f.tmp, '.git/index'))
  const changes = gitChanges(root)
  expect(changes.commits.map((c) => c.subject)).toEqual(['Start here'])
  expect(changes.files).toHaveLength(7)
  const diff = (group: string, target = file) =>
    gitDiff(
      root,
      changes.files.find((e) => e.group === group && e.file === target)!,
    )
  expect(diff('Staged').text).toContain('-old\n+stage')
  expect(diff('Unstaged').text).toContain('-stage\n+unstaged')
  expect(diff('Staged', 'scripts/renamed file.rs2').text).toContain('rename from scripts/old.rs2')
  expect(diff('Unstaged', 'maps/labels.txt').notice).toMatch(/Deleted/)
  expect(diff('Unstaged', 'textures/bytes.png').notice).toMatch(/Binary/)
  expect(diff('Untracked', 'maps/asset').notice).toMatch(/Binary/)
  expect(diff('Untracked', 'maps/m2_2.jm2').text).toBe('+text')
  expect(() => gitDiff(root, { file: '../other', group: 'Untracked', status: '?' })).toThrow(/Refresh/)
  expect(read(file)).toBe('unstaged\n')
  expect(git('branch', '--show-current')).toBe('practice\n')
  expect(fs.readFileSync(path.join(f.tmp, '.git/index'))).toEqual(index)
  git('checkout', '-q', '--detach')
  expect(gitChanges(root).branch).toContain('Detached HEAD')
})
it('reports unavailable Git and does not follow untracked links', () => {
  git('init', '-q')
  if (process.platform !== 'win32') {
    fs.symlinkSync('../LICENSE', f.full('scripts/linked'))
    expect(gitDiff(f.root, { file: 'scripts/linked', group: 'Untracked', status: '?' }).notice).toContain(
      'linked',
    )
  }
  vi.stubEnv('PATH', f.root)
  expect(() => gitChanges(f.root)).toThrow(/unavailable/)
})

it('bounds file previews, treats non-UTF-8 as binary and suppresses configured conversions', () => {
  const { write, root } = f
  const file = 'scripts/old.rs2'
  git('init', '-q')
  write('.gitattributes', file + ' filter=demo diff=demo\n')
  write('textures/binary.png', Buffer.from([255, 254]))
  write('notes', 'first\n')
  git('add', 'Content')
  git('commit', '-qm', 'Inputs')
  git('config', 'filter.demo.clean', 'echo CONVERTED')
  git('config', 'filter.demo.required', 'true')
  git('config', 'diff.demo.textconv', 'echo CONVERTED')
  write(file, '// Plain text\n')
  write('textures/binary.png', Buffer.from([255, 253]))
  write('notes', 'x'.repeat(2 * 1024 * 1024))
  write('new file', 'x'.repeat(1024 * 1024 + 1))
  const changes = gitChanges(root)
  const diff = (name: string) =>
    gitDiff(
      root,
      changes.files.find((e) => e.file === name)!,
    )
  expect(diff(file).text).toContain('+// Plain text')
  expect(diff(file).text).not.toContain('CONVERTED')
  expect(diff('textures/binary.png').notice).toContain('Binary')
  expect(diff('new file').notice).toContain('Large file')
  expect(() => diff('notes')).toThrow(/exceeds 2 MiB/)
})
