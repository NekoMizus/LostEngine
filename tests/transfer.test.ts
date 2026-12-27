import { afterEach, expect, test } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { MapTransfer } from '../packages/core/transfer.ts'
import { Workspace } from '../packages/core/project.ts'
import { saveHistory, restore } from '../packages/core/backups.ts'
import { idMap } from '../packages/packer/build.ts'

const sourceText = [
  '==== MAP ====',
  '0 0 0: h0 o2;11;3 f5 u1',
  '0 0 1: u1 h255',
  '1 1 1: f1',
  '==== LOC ====',
  '1 01 2: 0 22 3',
  '1 1 2: 9',
  '1 1 2: 0 3 2',
  '==== NPC ====',
  '2 1 2: 0',
  '2 1 2: 3',
  '==== OBJ ====',
  '3 1 2: 0 255',
  '3 1 2: 7 0',
].join('\r\n')
const original = '==== MAP ====\n0 3 4: h123\n==== LOC ====\n'
const src = { flo: '0=grass\n1=water', loc: '0=tree\n9=gate', npc: '0=hans\n3=cook', obj: '0=rock\n7=egg' }
const dest = { flo: '0=water\n7=grass', loc: '0=gate\n7=tree', npc: '0=cook\n8=hans', obj: '0=egg\n9=rock' }
const roots: string[] = [],
  workspaces: Workspace[] = []
afterEach(() => {
  for (const ws of workspaces.splice(0)) ws.index.close()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})
function setup(from = 289, to = 291, packs = dest, sourcePacks = src) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-')))
  roots.push(tmp)
  const [source, target, stage, db] = ['source', 'target', 'temporary', 'saves.db'].map((n) =>
    path.join(tmp, n),
  )
  fs.mkdirSync(stage)
  function make(root: string, rev: number, idLists: Record<string, string>, name: string, text: string) {
    for (const dir of ['maps', '.git', 'pack', 'scripts'])
      fs.mkdirSync(path.join(root, dir), { recursive: true })
    fs.writeFileSync(path.join(root, '.git/HEAD'), 'ref: refs/heads/' + rev + '\n')
    fs.writeFileSync(path.join(root, 'scripts/example.rs2'), '[proc,example]')
    for (const [kind, ids] of Object.entries(idLists))
      fs.writeFileSync(path.join(root, 'pack', kind + '.pack'), ids)
    if (rev !== 225) fs.writeFileSync(path.join(root, 'pack/map.pack'), '2=' + name + '\n3=l' + name.slice(1))
    fs.writeFileSync(path.join(root, 'maps', name + '.jm2'), text)
  }
  make(source, from, sourcePacks, 'm1_1', sourceText)
  make(target, to, packs, 'm5_6', original)
  const ws = new Workspace(target, undefined, db)
  workspaces.push(ws)
  const tx = new MapTransfer(ws, source)
  const file = path.join(target, 'maps/m5_6.jm2')
  const compare = () => tx.compare('m1_1', 'm5_6')
  return { source, target, stage, db, ws, tx, file, compare }
}
function files(root: string) {
  return Object.fromEntries(
    fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const file = path.join(e.parentPath, e.name)
        return [path.relative(root, file), fs.readFileSync(file, 'utf8')]
      }),
  )
}

test.each([
  [289, 291],
  [245.2, 289],
  [291, 245.2],
  [289, 225],
])('Transfer %s to %s using shuffled symbols, real ID zero and absent floor layers', (from, to) => {
  const { source, target, stage, db, ws, tx, file, compare } = setup(from, to)
  expect(tx.source.revision).toBe(from)
  expect(ws.revision).toBe(to)
  const before = files(source),
    destination = files(target)
  const plan = compare()
  expect(plan.rows.filter((r) => r.issue)).toEqual([])
  expect(plan.rows).toHaveLength(8)
  expect(plan.rows.find((r) => r.kind === 'underlay')).toMatchObject({ id: 0, target: 7, count: 2 })
  expect(plan.rows.find((r) => r.kind === 'overlay')).toMatchObject({ id: 1, target: 0, count: 1 })
  expect(plan.rows.find((r) => r.key === 'loc-0')).toMatchObject({ symbol: 'tree', count: 2 })
  const review = tx.preview(plan.id, {}, stage)
  expect(review).toMatchObject({ streams: 4, patch: { file: 'maps/m5_6.jm2', before: original } })
  expect(review.patch.after).toContain('0 0 0: h0 o1;11;3 f5 u8\r\n0 0 1: u8 h255\r\n1 1 1: f1\r\n')
  expect(review.patch.after).toContain('1 01 2: 7 22 3\r\n1 1 2: 0\r\n1 1 2: 7 3 2')
  expect(review.patch.after.endsWith('3 1 2: 0 0')).toBe(true)
  expect(fs.readdirSync(stage)).toHaveLength(0)
  expect(files(target)).toEqual(destination)
  const approved = review.patch.after
  review.patch.after = 'tampered'
  tx.save(review.id)
  expect(() => tx.save(review.id)).toThrow(/Review/)
  expect(files(target)).toEqual({ ...destination, 'maps/m5_6.jm2': approved })
  const fresh = new Workspace(target)
  workspaces.push(fresh)
  const square = fresh.squares(['m5_6']).m5_6
  const identity = (kind: string, id: number) => [...idMap(target, kind)].find(([, n]) => n === id)![0]
  expect(square.locs.map((p) => identity('loc', p.id))).toEqual(['tree', 'gate', 'tree'])
  expect(square.spawns.map((p) => [identity(p.type.toLowerCase(), p.id), p.count])).toEqual([
    ['hans', 1],
    ['cook', 1],
    ['rock', 255],
    ['egg', 0],
  ])
  const saved = saveHistory(db, ws)
  expect(saved[0].paths).toEqual(['maps/m5_6.jm2'])
  restore(db, ws, saved[0].id)
  expect(fs.readFileSync(file, 'utf8')).toBe(original)
  expect(files(source)).toEqual(before)
})

test('Missing, ambiguous and unencodable references require explicit compatible replacements', () => {
  const { tx, compare, stage } = setup(
    289,
    291,
    {
      flo: '0=stone\n1=water\n174=grass\n255=too_high',
      loc: '0=bush\n5=Tree\n8=TREE\n11=gate\n32767=too_high',
      npc: '0=cook\n65535=smith\n65536=too_high',
      obj: dest.obj,
    },
    { ...src, flo: '0=grass\n1=missing', npc: '3=cook', obj: '0=stone\n0=rock\n7=egg' },
  )
  const plan = compare()
  expect(Object.fromEntries(plan.rows.filter((r) => r.issue).map((r) => [r.key, r.issue]))).toEqual({
    'loc-0': 'Ambiguous symbol',
    'npc-0': 'Missing source ID',
    'obj-0': 'Ambiguous source',
    'overlay-1': 'Missing symbol',
    'underlay-0': 'Outside ID range',
  })
  expect(plan.options.underlay).not.toContainEqual({ id: 174, symbol: 'grass' })
  const replacements = { 'underlay-0': 0, 'overlay-1': 1, 'loc-0': 5, 'npc-0': 65535, 'obj-0': 9 }
  const preview = (choices: Record<string, number>) => tx.preview(plan.id, choices, stage)
  expect(() => preview({})).toThrow(/unresolved/)
  for (const [key, id] of [
    ['underlay-0', 174],
    ['overlay-1', 255],
    ['loc-0', 32767],
    ['npc-0', 65536],
    ['npc-0', 3.5],
    ['obj-0', 6],
  ] as const)
    expect(() => preview({ ...replacements, [key]: id })).toThrow(/Invalid/)
  expect(() => preview({ ...replacements, 'loc-9': 0 })).toThrow(/Unexpected/)
  const result = preview(replacements)
  expect(result.patch.after).toContain('2 1 2: 65535\r\n2 1 2: 0')
  expect(result.patch.after).toContain('0 0 0: h0 o2;11;3 f5 u1')
})

test('Refuse wrong projects, paths, outdated reviews and edited inputs without overwriting either project', () => {
  const { ws, tx, file, source, target, stage, compare } = setup()
  expect(() => new MapTransfer(ws, target)).toThrow(/separate/)
  expect(() => new MapTransfer(ws, path.dirname(target))).toThrow(/separate/)
  expect(() => tx.compare('../m1_1', 'm5_6')).toThrow(/existing/)
  expect(() => tx.compare('m1_1', 'm2_2')).toThrow(/existing/)
  const old = compare()
  const first = tx.preview(old.id, {}, stage)
  compare()
  expect(() => tx.preview(old.id, {}, stage)).toThrow(/Compare/)
  expect(() => tx.save(first.id)).toThrow(/Review/)
  for (const pathName of [
    file,
    path.join(source, 'maps/m1_1.jm2'),
    path.join(source, 'pack/flo.pack'),
    path.join(target, 'pack/loc.pack'),
  ]) {
    const review = tx.preview(compare().id, {}, stage)
    const text = fs.readFileSync(pathName, 'utf8')
    fs.appendFileSync(pathName, '\n')
    expect(() => tx.save(review.id)).toThrow(/changed outside/)
    expect(fs.readFileSync(pathName, 'utf8')).toBe(text + '\n')
    fs.writeFileSync(pathName, text)
  }
  const plan = compare()
  fs.appendFileSync(file, '\n')
  expect(() => tx.preview(plan.id, {}, stage)).toThrow(/changed outside/)
  expect(fs.readFileSync(file, 'utf8')).toBe(original + '\n')
  expect(fs.readdirSync(stage)).toEqual([])
})

test('Bad archive IDs cannot reach save and a failed pack leaves no staged files', () => {
  const { stage, source, target, db, file } = setup()
  fs.writeFileSync(path.join(target, 'pack/map.pack'), '0=m5_6\n65535=l5_6')
  const ws = new Workspace(target, undefined, db)
  workspaces.push(ws)
  const tx = new MapTransfer(ws, source)
  const plan = tx.compare('m1_1', 'm5_6')
  expect(() => tx.preview(plan.id, {}, stage)).toThrow(/map ID l5_6/)
  expect(() => tx.save(plan.id)).toThrow(/Review/)
  expect(fs.readFileSync(file, 'utf8')).toBe(original)
  expect(fs.readdirSync(stage)).toEqual([])
})

test('An identical replacement creates no history entry and cannot reuse an older review', () => {
  const { tx, compare, file, stage, db, ws } = setup()
  const initial = tx.preview(compare().id, {}, stage)
  fs.writeFileSync(file, initial.patch.after)
  const same = tx.preview(compare().id, {}, stage)
  expect(same.patch.before).toEqual(same.patch.after)
  expect(() => tx.save(initial.id)).toThrow(/Review/)
  expect(() => tx.save(same.id)).toThrow(/identical/)
  expect(saveHistory(db, ws)).toEqual([])
})

test('A linked input cannot redirect the transfer out of its selected source', () => {
  const { tx, source, file, stage, compare } = setup()
  const review = tx.preview(compare().id, {}, stage)
  const input = path.join(source, 'pack/loc.pack')
  const outside = path.join(path.dirname(source), 'outside')
  fs.renameSync(input, outside)
  fs.symlinkSync(outside, input)
  expect(() => tx.save(review.id)).toThrow(/Invalid project file/)
  expect(() => compare()).toThrow(/Invalid project file/)
  expect(fs.readFileSync(file, 'utf8')).toBe(original)
  expect(fs.readFileSync(outside, 'utf8')).toBe(src.loc)
})
