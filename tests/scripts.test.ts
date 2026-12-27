import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { Patch } from '../packages/core/api.ts'
import { Workspace } from '../packages/core/project.ts'
import { applyDraft } from '../apps/desktop/play-build.ts'
import { sourceProfiles } from '../packages/revisions/index.ts'

let root: string, ws: Workspace
const folder = 'scripts/drop tables/scripts'
const options = { folder, filename: 'practice', template: 'procedure', name: 'practice_proc' } as const
const existing = { file: 'scripts/old.rs2', before: '// before', after: '// after' }
const full = (file: string) => path.join(root, file)
const read = (file: string) => fs.readFileSync(full(file), 'utf8')
function setup(revision = 289) {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'script-')))
  for (const dir of ['maps', folder, 'pack']) fs.mkdirSync(full(dir), { recursive: true })
  for (const kind of ['loc', 'obj', 'npc', 'model', 'texture', 'anim', 'flo'])
    fs.writeFileSync(full('pack/' + kind + '.pack'), '0=old\n')
  fs.writeFileSync(full('maps/m1_1.jm2'), '==== MAP ====\n==== LOC ====\n')
  fs.writeFileSync(full('maps/labels.txt'), '')
  fs.writeFileSync(full(existing.file), existing.before)
  ws = new Workspace(root, revision)
  return ws.project()
}
afterEach(() => {
  vi.restoreAllMocks()
  ws.index.close()
  fs.rmSync(root, { recursive: true, force: true })
})

it.each(sourceProfiles.map((p) => p.revision))('creates and indexes both templates on %s', (revision) => {
  const project = setup(revision)
  expect(!!project.dialogueIndex).toBe(revision === 289)
  expect(ws.scriptFolders()).toEqual(['scripts', 'scripts/drop tables', folder])
  const draft = ws.prepareScript(options)
  const empty = ws.prepareScript({ folder: 'scripts', filename: 'blank.rs2', template: 'blank' })
  expect(draft.after).toBe('[proc,practice_proc]\nreturn;\n')
  expect(fs.readdirSync(full(folder))).toEqual([])
  expect(ws.find(options.name)).toEqual([])
  expect(() => ws.source(draft.file)).toThrow()
  ws.save([draft, empty, existing])
  expect(ws.files).toEqual([empty.file, draft.file, existing.file])
  expect(ws.source(empty.file)).toBe('')
  expect(ws.source(draft.file)).toBe(draft.after)
  expect(ws.find(options.name)).toEqual([{ file: draft.file, line: 1, preview: '[proc,practice_proc]' }])
  ws.save({ file: empty.file, before: '', after: '// saved' })
  expect(ws.find('saved')[0].file).toBe(empty.file)
  expect(project.files).toContain(empty.file)
})

it('indexes complete dialogue expressions and refreshes label locations on reload', () => {
  setup()
  fs.writeFileSync(
    full('scripts/faces.mesanim'),
    '[neutral]\nlen1=a\nlen2=b\nlen3=c\nlen4=d\n[partial]\nlen1=e',
  )
  fs.writeFileSync(full(existing.file), '// [label,ignored]\n[label,shop_talk]\nreturn;')
  ws.index.close()
  ws = new Workspace(root, 289)
  expect(ws.project().dialogueIndex).toEqual({
    expressions: new Set(['neutral']),
    labels: [{ trigger: 'label', target: 'shop_talk', file: existing.file, line: 2 }],
  })
})

it('plays a new script in an empty folder exclusively in the private copy', () => {
  setup()
  const patch = ws.prepareScript(options)
  const draft = { patches: [patch], files: [patch.file] }
  const copy = full('stage')
  fs.mkdirSync(copy)
  expect(() => applyDraft(ws, root, draft)).toThrow(/private copy/)
  applyDraft(ws, copy, draft)
  expect(read('stage/' + patch.file)).toBe(patch.after)
  expect(ws.files).not.toContain(patch.file)
  expect(fs.existsSync(full(patch.file))).toBe(false)
  fs.writeFileSync(full(patch.file), '// external')
  expect(() => applyDraft(ws, copy, draft)).toThrow(/exists/)
})

it('rejects unsafe names, paths, malformed create requests and collisions before writing', () => {
  setup()
  for (const filename of [
    '',
    '.',
    '../a',
    'a/b',
    'a\\b',
    'bad.npc',
    'a.RS2',
    'a.rs2.rs2',
    'a:stream',
    'COM2.rs2',
    'nUl',
    'aux',
    'prn',
    'con',
    'lpt9',
    'a.',
    'a ',
    'a\0',
  ])
    expect(() => ws.prepareScript({ ...options, filename })).toThrow()
  for (const name of ['', '1abc', 'two words', 'a]\nreturn;'])
    expect(() => ws.prepareScript({ ...options, name })).toThrow()
  const draft = ws.prepareScript(options)
  for (const dir of [
    'scripts/..',
    'maps',
    'scripts/../scripts',
    'scripts//',
    'scripts/.',
    'scripts/missing',
    'scripts/old.rs2',
    'scripts\\bad',
    full(folder),
  ]) {
    expect(() => ws.prepareScript({ ...options, folder: dir })).toThrow()
    expect(() => ws.save({ ...draft, file: dir + '/new.rs2' })).toThrow()
  }
  for (const change of [
    { create: false },
    { create: undefined },
    { create: 'true' },
    { file: 'scripts/new.npc' },
    { file: 'scripts/OLD.rs2' },
    { file: 'scripts/aux.rs2' },
    { before: 'x' },
    { allocate: { symbol: 'x', id: 1 } },
    { after: 'a\0' },
    { after: '\ud800' },
  ])
    expect(() => ws.save({ ...draft, ...change } as Patch)).toThrow()
  expect(() => ws.save([draft, draft])).toThrow()
  fs.mkdirSync(full(draft.file))
  const rename = vi.spyOn(fs, 'renameSync')
  expect(() => ws.save([existing, draft])).toThrow(/already exists/)
  expect(rename).not.toHaveBeenCalled()
})

it.skipIf(process.platform === 'win32')(
  'excludes linked folders and rechecks ancestors and dangling targets at save',
  () => {
    setup()
    const draft = ws.prepareScript(options)
    fs.symlinkSync('drop tables', full('scripts/alias'))
    expect(ws.scriptFolders()).not.toContain('scripts/alias')
    expect(() => ws.prepareScript({ ...options, folder: 'scripts/alias/scripts' })).toThrow()
    fs.symlinkSync('missing', full(draft.file))
    expect(() => ws.save(draft)).toThrow(/already exists/)
    fs.renameSync(full('scripts/drop tables'), full('scripts/original'))
    fs.symlinkSync('original', full('scripts/drop tables'))
    expect(() => ws.save(draft)).toThrow(/links/)
  },
)

it.each(['unchanged', 'edited', 'replaced'])(
  'guards rollback after a late competing creation (%s)',
  (mode) => {
    setup()
    const first = ws.prepareScript(options)
    const second = ws.prepareScript({ ...options, filename: 'other' })
    const link = fs.linkSync
    vi.spyOn(fs, 'linkSync').mockImplementation((tmp, target) => {
      if (target === full(second.file)) {
        expect(read(existing.file)).toBe(existing.after)
        expect(read(first.file)).toBe(first.after)
        if (mode === 'edited') fs.writeFileSync(full(first.file), '// edited')
        if (mode === 'replaced') {
          fs.renameSync(full(first.file), full('moved'))
          fs.writeFileSync(full(first.file), first.after)
        }
        fs.writeFileSync(target, '// external')
      }
      link(tmp, target)
    })
    expect(() => ws.save([existing, first, second])).toThrow(mode === 'unchanged' ? /EEXIST/ : /practice.rs2/)
    expect(read(existing.file)).toBe(existing.before)
    expect(read(second.file)).toBe('// external')
    if (mode === 'unchanged') expect(fs.existsSync(full(first.file))).toBe(false)
    else expect(read(first.file)).toBe(mode === 'edited' ? '// edited' : first.after)
    expect(ws.files).toEqual([existing.file])
    expect(ws.find('before')).toHaveLength(1)
    expect(ws.find(options.name)).toEqual([])
    expect(fs.readdirSync(full(folder)).some((f) => f.endsWith('.tmp'))).toBe(false)
  },
)

it('rolls back disk and search together if indexing the new script fails', () => {
  const project = setup()
  const draft = ws.prepareScript(options)
  ws.index.exec(`CREATE TRIGGER conflict BEFORE INSERT ON sources
    WHEN NEW.file != 'scripts/old.rs2' BEGIN SELECT RAISE(ABORT, 'index conflict'); END`)
  expect(() => ws.save([existing, draft])).toThrow(/index conflict/)
  expect(read(existing.file)).toBe(existing.before)
  expect(fs.existsSync(full(draft.file))).toBe(false)
  expect(ws.find('before')).toHaveLength(1)
  expect(ws.find('after')).toEqual([])
  expect(project.files).toEqual([existing.file])
})
