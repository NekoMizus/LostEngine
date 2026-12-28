import fs from 'node:fs'
import { Jimp } from 'jimp'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { restore, saveHistory } from '../packages/core/backups.ts'
import { AssetLibrary } from '../packages/core/import/library.ts'
import { Catalog, Progress, model, definition, graphic } from '../packages/core/import/catalog.ts'
import { Comparison } from '../packages/core/import/matching.ts'
import { Selection } from '../packages/core/import/selection.ts'
import { Dictionary } from '../packages/core/import/dictionary.ts'
import { content, widgets } from '../packages/core/import/content.ts'
import { detail } from '../packages/core/import/view.ts'
import { layers } from '../packages/core/import/maps.ts'
import { snapshot } from '../packages/core/import/prepare.ts'
import { sourceProfiles } from '../packages/revisions/index.ts'
import { parseObj, encodeMesh } from '../packages/formats/mesh.ts'
import { setBytes } from '../packages/formats/import/animation.ts'
import { toPng } from '../packages/formats/import/graphic.ts'
import { pulse, pyramid, silentMidi } from './art-fixtures.ts'
import { compactModel, hdCache, hdModel, hdSprite, materialTable } from './hd-fixture.ts'
import { sampleCache } from './cache-fixture.ts'
import { decodeModel } from '../packages/formats/model.ts'
import { readSet } from '../packages/formats/animation.ts'

let tmp: string, source: string, root: string, library: AssetLibrary, backups: string
const progress = new Progress()
const pyramidBytes = Buffer.from(encodeMesh(parseObj(pyramid)))
function write(root: string, file: string, data: string | Uint8Array) {
  fs.writeFileSync(path.join(root, file), data)
}
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

function project(dir: string) {
  for (const folder of [
    'models',
    'scripts',
    'maps',
    'pack',
    'sprites/meta',
    'textures',
    'synth',
    'songs',
    'jingles',
    'binary',
    'title',
    'fonts/meta',
  ]) {
    fs.mkdirSync(path.join(dir, folder), { recursive: true })
  }
  for (const pack of [
    'model',
    'anim',
    'animset',
    'base',
    'midi',
    'synth',
    'obj',
    'npc',
    'seq',
    'loc',
    'flo',
    'map',
    'interface',
    'texture',
  ]) {
    write(dir, 'pack/' + pack + '.pack', '')
    if (['model', 'base', 'anim', 'synth', 'interface'].includes(pack))
      write(dir, 'pack/' + pack + '.order', '')
  }
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'asset-import-')))
  root = path.join(tmp, 'project')
  source = path.join(tmp, 'incoming')
  backups = path.join(tmp, 'history.sqlite')
  project(root)
  project(source)
  // Keep these tests independent of the production dictionary and local compilers.
  fs.mkdirSync(path.join(tmp, 'names'))
  write(tmp, 'names/js5.tsv', '8\tgroup\t42\tsample\tRuneStar\n')
  write(tmp, 'names/377.tsv', '1\tbody\t1234\n')
  library = new AssetLibrary(tmp, tmp, tmp)
})
afterEach(() => {
  vi.restoreAllMocks()
  library.shutdown()
  fs.rmSync(tmp, { recursive: true, force: true })
})
async function open(revision = 289) {
  const destination = { root, revision }
  const { id } = await library.open('folder', 'import', source, destination, progress)
  await library.scan(id, 289, progress)
  const selection = library.selection(id)
  return { id, selection, destination }
}
function character() {
  write(source, 'pack/model.pack', '19=costume\n')
  write(source, 'models/costume.ob2', pyramidBytes)
  write(source, 'pack/base.pack', '11=pose\n')
  write(source, 'pack/animset.pack', '11=wave\n')
  write(source, 'pack/anim.pack', '21=wave_hand\n')
  const frame = { id: 21, delay: 2, base: Buffer.of(1, 1, 1, 0), mask: Buffer.of(1), values: Buffer.of(69) }
  write(source, 'models/wave.anim', setBytes([frame]))
  write(source, 'pack/seq.pack', '11=greet\n')
  write(source, 'scripts/emotes.seq', '[greet]\nframe1=wave_hand\ndelay1=3\n')
  write(source, 'pack/npc.pack', '71=guide\n')
  write(
    source,
    'scripts/people.npc',
    '[guide]\nname=Guide\nmodel1=costume\nreadyanim=greet\nparam=secret,100\n',
  )
}

it.each(sourceProfiles.map((p) => p.revision))(
  'imports a dependency chain for %s and restores all new files and IDs',
  async (revision) => {
    character()
    write(root, 'pack/model.pack', '4=prior\r\n')
    write(root, 'pack/npc.pack', '5=prior\r\n')
    write(root, 'pack/anim.pack', '14=old\r\n')
    write(root, 'pack/model.order', '4\n')
    const original = await snapshot(root, progress)
    const { id, selection: s, destination } = await open(revision)
    expect(s.summary().added).toBe(0)
    expect(s.page({ query: 'guide #71' }, 0).rows[0]).toMatchObject({ status: 'new', key: 'npc:71' })
    await expect(library.review(id, progress)).rejects.toThrow(/Select/)
    library.choose(id, { key: 'npc:71', choice: { action: 'add' } })
    expect(s.summary()).toMatchObject({ added: 4, required: 3, issues: 0 })
    expect(s.describe('model:19').required).toBe(true)
    library.choose(id, { key: 'model:19', choice: { action: 'skip' } })
    expect(s.summary().issues).toBeGreaterThan(0)
    library.choose(id, { filter: { query: '', kind: 'model' }, action: 'add' })
    expect(s.describe('model:19').choice?.action).toBe('skip')
    library.choose(id, { key: 'model:19' })
    const batch = await library.review(id, progress)
    expect(library.files(batch.id, 0).files.some((f) => f.file === 'pack/npc.pack')).toBe(true)
    expect(await snapshot(root, progress)).toBe(original)
    await library.apply(batch.id, destination, backups, progress)
    expect(read('pack/model.pack')).toBe('4=prior\r\n5=costume\r\n')
    expect(read('pack/npc.pack')).toBe('5=prior\r\n6=guide\r\n')
    expect(read('scripts/import_289.npc')).toBe('[guide]\nname=Guide\nmodel1=costume\nreadyanim=greet\n')
    expect(read('scripts/import_289.seq')).toContain('frame1=anim_15')
    if (revision === 225) {
      expect(read('pack/model.order')).toBe('4\n5\n')
      expect(read('pack/anim.order')).toBe('15\n')
      expect(fs.existsSync(path.join(root, 'models/wave.base'))).toBe(true)
    }
    const result = await content(root, revision, progress)
    expect(result.frames.get(15)?.index).toBe(0)
    const history = saveHistory(backups, destination)
    expect(history).toHaveLength(1)
    expect(history[0].paths).toHaveLength(batch.files)
    const again = await open(revision)
    expect(again.selection.describe('npc:71').status).toBe('same')
    restore(backups, destination, history[0].id)
    expect(await snapshot(root, progress)).toBe(original)
  },
)

it('requires an explicit choice for conflicting geometry and supports a separate model, a match, and reuse', async () => {
  character()
  write(root, 'pack/model.pack', '19=costume\n')
  const previous = Buffer.from(encodeMesh(parseObj(pyramid.replace('v 0 1 0', 'v 0 0.5 0'))))
  write(root, 'models/costume.ob2', previous)
  const { id, selection: s, destination } = await open()
  const model = 'model:19'
  expect(s.describe(model)).toMatchObject({ status: 'ambiguous', confidence: 'Suggested' })
  const view = await detail(s, model)
  expect(view.candidates.map((x) => x.key)).toContain(model)
  expect(s.comparison.candidates(s.comparison.get(model), '#19')).toEqual(view.candidates)
  expect(s.comparison.candidates(s.comparison.get(model), '#1')).toEqual([])
  expect(view.target).toBeUndefined()
  expect((await detail(s, model, model)).current?.mesh?.models.part0).toBeDefined()
  library.choose(id, { filter: { query: '', kind: 'npc' }, action: 'add' })
  library.choose(id, { filter: { query: '' }, action: 'update' })
  expect(s.issues.has(model)).toBe(true)
  expect(s.page({ query: 'required', issues: true }, 0).rows.map((row) => row.key)).toContain(model)
  s.change({ key: 'seq:11', choice: { action: 'add' } })
  s.change({ action: 'deselectBlocked' })
  expect(s.summary()).toMatchObject({ issues: 0, added: 2, required: 1 })
  expect(s.choices.has('npc:71')).toBe(false)
  s.change({ key: 'npc:71', choice: { action: 'add' } })
  await expect(library.review(id, progress)).rejects.toThrow(/Resolve/)
  library.choose(id, { key: model, choice: { action: 'reuse', target: model } })
  expect(s.summary().issues).toBe(0)
  expect(s.binding(model)?.symbol).toBe('costume')
  library.choose(id, { key: model, choice: { action: 'update', target: model } })
  const updated = await library.review(id, progress)
  expect(library.files(updated.id, 0).files.find((f) => f.file === 'models/costume.ob2')?.before).toBe(
    previous.length,
  )
  expect(() => library.choose(id, { key: model, choice: { action: 'add', symbol: '../outside' } })).toThrow()
  library.choose(id, { key: model, choice: { action: 'add', symbol: 'guest' } })
  expect(() => library.files(updated.id, 0)).toThrow(/again/)
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read('scripts/import_289.npc')).toContain('model1=guest')
  expect(read('pack/model.pack')).toBe('19=costume\n20=guest\n')
  expect(fs.readFileSync(path.join(root, 'models/costume.ob2'))).toEqual(previous)
  expect(fs.readFileSync(path.join(root, 'models/guest.ob2'))).toEqual(pyramidBytes)
})

it('preserves server fields, unaffected sections and inline comments when updating just one field', async () => {
  const file = 'scripts/test.npc'
  const before =
    '[guide]\r\nname=Guide // old name\r\ndesc=Keeps its job\r\nparam=private,1\r\nparam=job,1\r\n\r\n[other]\r\nname=Other\r\n'
  write(root, file, before)
  write(root, 'pack/npc.pack', '0=guide\n1=other\n')
  write(source, 'pack/npc.pack', '33=guide\n')
  write(source, file, '[guide]\nname=Scout\ndesc=New job\nparam=job,2\n')
  const { id, selection: s, destination } = await open()
  const row = s.describe('npc:33')
  expect(row).toMatchObject({ status: 'updated', target: 'npc:0' })
  const d = await detail(s, row.key)
  expect(d.changes.map((c) => c.field)).toEqual(['name', 'desc'])
  library.choose(id, { key: row.key, choice: { action: 'update', target: row.target, fields: ['name'] } })
  library.choose(id, { filter: { query: 'Scout' }, action: 'update' })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toBe(before.replace('name=Guide', 'name=Scout'))
  const history = saveHistory(backups, destination)
  write(root, file, '[guide]\nname=Edited after import\n')
  expect(() => restore(backups, destination, history[0].id)).toThrow(/changed outside/)
})

it('rejects stale sources and projects, cancelled scans, wrong workspaces and reused approvals', async () => {
  character()
  const { id, destination } = await open()
  library.choose(id, { key: 'model:19', choice: { action: 'add' } })
  const batch = await library.review(id, progress)
  await expect(library.apply(batch.id, { ...destination }, backups, progress)).rejects.toThrow(/open project/)
  write(root, 'scripts/new.rs2', '// Outside edit')
  await expect(library.apply(batch.id, destination, backups, progress)).rejects.toThrow(/project changed/)
  fs.unlinkSync(path.join(root, 'scripts/new.rs2'))
  await expect(library.apply(batch.id, destination, backups, progress)).rejects.toThrow(/Review/)
  write(source, 'scripts/new.rs2', '// Outside edit')
  await expect(library.review(id, progress)).rejects.toThrow(/source changed/)
  expect(read('pack/model.pack')).toBe('')
  expect(fs.existsSync(backups)).toBe(false)
  await expect(library.scan(id, 289, new Progress(AbortSignal.abort()))).rejects.toThrow()
  expect(() => library.selection(id)).toThrow(/Scan/)
})

it('rolls back earlier binary files and registrations if publication fails mid-batch', async () => {
  character()
  const { id, destination } = await open()
  const original = await snapshot(root, progress)
  library.choose(id, { key: 'npc:71', choice: { action: 'add' } })
  const batch = await library.review(id, progress)
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((src, dest) => {
    if (String(dest).endsWith('npc.pack')) throw Error('Cannot publish pack')
    return rename(src, dest)
  })
  await expect(library.apply(batch.id, destination, backups, progress)).rejects.toThrow(/Cannot publish pack/)
  expect(await snapshot(root, progress)).toBe(original)
  expect(saveHistory(backups, destination)[0].state).toBe('failed')
})

it('maps dependency IDs, mixes recolours with textures and leaves unchecked spawns intact', async () => {
  const file = 'maps/m1_1.jm2'
  write(root, 'pack/map.pack', '0=m1_1\n1=l1_1\n')
  write(root, 'pack/loc.pack', '0=existing\n')
  write(root, 'pack/npc.pack', '17=local\n')
  write(root, 'pack/texture.pack', '1=wood\n2=stone\n')
  const texture = async (value: number) =>
    toPng({
      width: 64,
      height: 64,
      count: 1,
      data: Buffer.alloc(64 * 64 * 4, Buffer.of(value, value, value, 255)),
      reason: '',
    })
  for (const [name, n] of [
    ['wood', 50],
    ['stone', 60],
  ] as const) {
    const image = await texture(n)
    for (const dir of [source, root]) write(dir, 'textures/' + name + '.png', image)
  }
  const spawns = '==== NPC ====\n0 0 0: 17\n'
  write(root, file, '==== MAP ====\n==== LOC ====\n' + spawns)
  write(source, 'pack/texture.pack', '4=wood\n7=stone\n')
  write(source, 'pack/loc.pack', '37=roof\n')
  write(
    source,
    'scripts/house.loc',
    '[roof]\nname=Roof\nretex1s=wood\nretex1d=stone\nrecol2s=300\nrecol2d=500\n',
  )
  write(source, file, '==== MAP ====\n0 0 0: h8\n==== LOC ====\n0 1 1: 37 10 2\n==== NPC ====\n0 0 0: 71\n')
  const { id, selection: s, destination } = await open()
  const key = 'map:m1_1'
  const d = await detail(s, key)
  expect(d.changes.find((f) => f.field === 'NPC')?.enabled).toBe(false)
  library.choose(id, { key, choice: { action: 'update', target: key } })
  expect(s.summary()).toMatchObject({ added: 1, updated: 1, required: 1, issues: 0 })
  const batch = await library.review(id, progress)
  expect(batch.validation).toContain('packed 1 map square')
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toBe('==== MAP ====\n0 0 0: h8\n==== LOC ====\n0 1 1: 1 10 2\n' + spawns)
  expect(read('scripts/import_289.loc')).toContain('retex1d=stone\nrecol2s=300')
  expect(read('pack/loc.pack')).toBe('0=existing\n1=roof\n')
  const again = (await open()).selection
  const diff = await detail(again, key)
  expect(diff.changes.map((c) => c.field)).toEqual(['NPC'])
  expect(diff.incoming.map?.differences?.[65]).toBe(0)
  expect(diff.incoming.map?.differences?.[0]).toBe(4)
  expect(diff.row).toMatchObject({ manual: true, status: 'updated' })
  again.change({ action: 'update', filter: { query: '' } })
  expect(again.summary().choices).toBe(0)
})

it('uses an equivalent scenery placement only for comparison and still requires a choice to write it', async () => {
  write(root, 'pack/loc.pack', '10=west\n12=east\n')
  write(root, 'scripts/structures.loc', '[west]\nname=Gate\n[east]\nname=Gate\n')
  const cache = new Catalog('468')
  cache.add({ kind: 'loc', id: '88', ...definition('loc', { name: 'Gate' }) })
  for (const [id, angle] of [
    ['m1_1', 0],
    ['m1_2', 1],
  ] as const) {
    write(root, 'maps/' + id + '.jm2', '==== MAP ====\n==== LOC ====\n0 1 1: 10 10 0\n')
    cache.add({ kind: 'map', id, ...layers(id, { l: Buffer.of(89, 66, 40 + angle, 0, 0) }, '468') })
  }
  const dictionary = new Dictionary(':memory:', path.join(tmp, 'names'))
  try {
    const target = await content(root, 289, progress)
    await cache.index(dictionary, progress)
    await target.index(dictionary, progress)
    const comparison = new Comparison(cache, target)
    await comparison.compare(progress)
    const s = new Selection(comparison)
    expect(s.describe('loc:88').status).toBe('ambiguous')
    expect(s.binding('loc:88')).toBeUndefined()
    const same = await detail(s, 'map:m1_1')
    expect(same.row.status).toBe('same')
    expect(same.incoming.map?.differences?.[65]).toBe(0)
    expect(same.changes).toEqual([])
    expect(s.describe('map:m1_2').status).toBe('updated')
    s.change({ key: 'map:m1_2', choice: { action: 'update', target: 'map:m1_2' } })
    expect(s.issues.get('loc:88')).toContain('Choose a match')
    s.change({ key: 'loc:88', choice: { action: 'reuse', target: 'loc:12' } })
    expect(s.issues.size).toBe(0)
    expect((await detail(s, 'map:m1_1')).incoming.map?.differences?.[65]).toBe(2)
  } finally {
    dictionary.close()
  }
})

it('round trips sprite metadata, audio, and static interface references in a single batch', async () => {
  write(
    source,
    'sprites/icons.png',
    await toPng({
      width: 1,
      height: 2,
      count: 2,
      data: Buffer.of(10, 20, 30, 255, 0, 0, 0, 0, 5, 6, 7, 255, 7, 8, 9, 255),
      reason: '',
    }),
  )
  write(source, 'sprites/meta/icons.opt', '1x2\n')
  write(source, 'pack/interface.pack', '0=overlay\n1=overlay:icon\n')
  write(source, 'scripts/overlay.if', '[icon]\ntype=graphic\ngraphic=icons,1\nwidth=1\nheight=2\n')
  write(source, 'pack/synth.pack', '13=beep\n')
  write(source, 'synth/beep.synth', pulse())
  write(source, 'pack/midi.pack', '5=quiet\n')
  write(source, 'songs/quiet.mid', silentMidi())
  const { id, selection: s, destination } = await open(225)
  expect((await detail(s, 'sprite:icons')).incoming.graphic).toMatchObject({ count: 2, width: 1, height: 2 })
  expect((await detail(s, 'synth:13')).incoming.audio?.kind).toBe('synth')
  expect((await detail(s, 'song:5')).incoming.audio?.duration).toBeGreaterThan(0)
  for (const kind of ['interface', 'synth', 'song'] as const)
    library.choose(id, { filter: { query: '', kind }, action: 'add' })
  expect(s.summary()).toMatchObject({ added: 4, required: 1, issues: 0 })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read('pack/interface.order')).toBe('0\n1\n')
  expect(read('sprites/meta/icons.opt')).toBe('1x2\n')
  expect(read('scripts/overlay.if')).toContain('graphic=icons,1')
  expect(read('pack/synth.order')).toBe('0\n')
  const result = await content(root, 225, progress)
  expect(result.items.get('synth:0')?.bytes).toEqual(Buffer.from(pulse()))
  expect(result.items.get('sprite:icons')?.digest).toBe(s.source.items.get('sprite:icons')?.digest)
})

it('requires both new map layers, keeps spawns opt-in and highlights stacked or rotated placements', async () => {
  const file = 'maps/m1_2.jm2',
    key = 'map:m1_2'
  const terrain = '==== MAP ====\n0 0 0: h8\n==== LOC ====\n'
  const scenery = '0 1 1: 37 0 2\n0 1 1: 37 10 2\n'
  const spawns = '==== NPC ====\n0 5 5: 71\n==== OBJ ====\n0 5 5: 90 4\n'
  write(source, 'pack/loc.pack', '37=roof\n')
  write(source, 'scripts/house.loc', '[roof]\nname=Roof\n')
  write(source, file, terrain + scenery + spawns)
  const { id, selection: s, destination } = await open()
  const initial = await detail(s, key)
  expect(initial.changes.filter((c) => c.enabled).map((c) => c.field)).toEqual(['MAP', 'LOC'])
  s.change({ key, choice: { action: 'add', fields: ['MAP'] } })
  expect(s.issues.get(key)).toMatch(/terrain and scenery/)
  s.change({ key, choice: { action: 'add' } })
  expect(s.summary()).toMatchObject({ issues: 0, added: 2 })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toBe(terrain + scenery.replaceAll('37', '0'))
  write(source, file, terrain + scenery.replace('37 0 2', '37 0 1') + spawns)
  const again = (await open()).selection
  const d = await detail(again, key)
  expect(d.incoming.map?.differences?.[65]).toBe(2)
  expect(d.current?.map?.locs.get(65)).toHaveLength(2)
  expect(d.incoming.map?.spawns.get(325)).toHaveLength(2)
  expect(d.incoming.map?.differences?.[325]).toBe(4)
})

it('leaves protected-only changes out of bulk updates and keeps unsupported fields locked', async () => {
  const file = 'scripts/items.obj'
  for (const dir of [root, source]) write(dir, 'pack/obj.pack', '1=helmet\n2=shield\n')
  write(root, file, '[helmet]\nname=Helmet\nmembers=true\nweight=1kg\n2dxof=-1\n[shield]\nname=Shield\n')
  write(
    source,
    file,
    '[helmet]\nname=Helmet\nmembers=yes\nweight=2kg\n2dxof=65535\n[shield]\nname=Heavy shield\nteam=4\n',
  )
  const { id, selection: s, destination } = await open(225)
  const helmet = await detail(s, 'obj:1')
  expect(helmet.row).toMatchObject({ status: 'updated', manual: true })
  expect(helmet.changes).toEqual([
    { field: 'weight', before: '1kg', after: '2kg', enabled: false, locked: undefined },
  ])
  expect((await detail(s, 'obj:2')).changes.find((c) => c.field === 'team')?.locked).toMatch(/225/)
  expect(s.page({ query: '' }, 0).updates).toBe(1)
  s.change({ action: 'update', filter: { query: '' } })
  expect(s.summary().updated).toBe(1)
  s.change({ key: 'obj:1', choice: { action: 'update', target: 'obj:1', fields: ['weight'] } })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toBe(
    '[helmet]\nname=Helmet\nmembers=true\nweight=2kg\n2dxof=-1\n[shield]\nname=Heavy shield\n',
  )
})

it('compares cache weights in grams while keeping real weight changes opt-in', async () => {
  write(root, 'pack/obj.pack', '2=barrel\n3=bucket\n4=coin\n')
  write(
    root,
    'scripts/items.obj',
    '[barrel]\nname=Barrel\nweight=16kg\n[bucket]\nname=Bucket\nweight=2kg\n[coin]\nname=Coin\nweight=3oz\n',
  )
  const cache = new Catalog('os217')
  cache.add({ kind: 'obj', id: '2', ...definition('obj', { name: 'Barrel', weight: '16000g' }) })
  cache.add({ kind: 'obj', id: '3', ...definition('obj', { name: 'Bucket', weight: '2001g' }) })
  cache.add({ kind: 'obj', id: '4', ...definition('obj', { name: 'Coin', weight: '85g' }) })
  const comparison = new Comparison(cache, await content(root, 289, progress))
  await comparison.compare(progress)
  const s = new Selection(comparison)
  expect(s.describe('obj:2').status).toBe('same')
  expect(s.describe('obj:4').status).toBe('same')
  expect(s.describe('obj:3')).toMatchObject({ status: 'updated', manual: true })
  expect(s.page({ query: '' }, 0).updates).toBe(0)
})

it('shows the raw edit that changes a pair from RGB to direct colour values', async () => {
  const file = 'scripts/items.obj'
  for (const dir of [root, source]) write(dir, 'pack/obj.pack', '1=dart\n')
  write(root, file, '[dart]\nname=Dart\nrecol1s=21140\nrecol1d=33\n')
  write(source, file, '[dart]\nname=Dart\nrecol1s=82\nrecol1d=33\n')
  const { id, selection, destination } = await open()
  expect((await detail(selection, 'obj:1')).changes).toEqual([
    { field: 'recol1s', before: '21140', after: '82', enabled: true, locked: undefined },
  ])
  selection.change({ key: 'obj:1', choice: { action: 'update', target: 'obj:1' } })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toContain('recol1s=82\nrecol1d=33')
  expect((await open()).selection.describe('obj:1').status).toBe('same')
})

it('validates conflicting substitutions, numeric ranges and missing array slots before publication', async () => {
  write(source, 'pack/obj.pack', '0=one\n1=two\n2=three\n3=four\n')
  write(
    source,
    'scripts/items.obj',
    '[one]\ncost=2e3\n[two]\n2dzoom=9999999\n[three]\nrecol1s=123\n[four]\nrecol2s=123\nrecol2d=456\n',
  )
  const { id, selection: s } = await open()
  for (const n of [0, 1, 2]) expect(s.describe('obj:' + n).status).toBe('incompatible')
  s.change({ key: 'obj:3', choice: { action: 'add' } })
  expect(s.issues.get('obj:3')).toMatch(/slot/)
  await expect(library.review(id, progress)).rejects.toThrow(/Resolve/)
})

it('replaces and restores fixed title and font slots only when their layouts match', async () => {
  const image = (width: number, r: number) =>
    toPng({
      width,
      height: 2,
      count: 1,
      data: Buffer.alloc(width * 2 * 4, Buffer.of(r, 33, 44, 255)),
      reason: '',
    })
  const paths = ['title/logo.png', 'fonts/p11.png', 'binary/title.jpg']
  for (const dir of [root, source]) {
    const r = dir === root ? 100 : 200
    for (const file of paths.slice(0, 2)) write(dir, file, await image(3, r))
    write(
      dir,
      paths[2],
      await new Jimp({ width: 4, height: 2, color: r * 0x1000000 + 255 }).getBuffer('image/jpeg'),
    )
    write(dir, 'fonts/p12.png', await image(dir === root ? 4 : 5, r))
  }
  const { id, selection: s, destination } = await open()
  const original = await snapshot(root, progress)
  expect(s.describe('font:p12').status).toBe('ambiguous')
  expect(() => s.change({ key: 'font:p12', choice: { action: 'update', target: 'font:p12' } })).toThrow(
    /dimensions/,
  )
  expect(() => s.change({ key: 'font:p11', choice: { action: 'add' } })).toThrow(/fixed/)
  s.change({ action: 'update', filter: { query: '' } })
  const batch = await library.review(id, progress)
  expect(batch.files).toBe(3)
  await library.apply(batch.id, destination, backups, progress)
  for (const file of paths)
    expect(fs.readFileSync(path.join(root, file))).toEqual(fs.readFileSync(path.join(source, file)))
  restore(backups, destination, saveHistory(backups, destination)[0].id)
  expect(await snapshot(root, progress)).toBe(original)
})

it('names unknown models from their uses and avoids redundant copies for new wall shapes', async () => {
  const dictionary = new Dictionary(':memory:', path.join(tmp, 'names'))
  const from = new Catalog('468')
  from.add({ kind: 'model', id: '88', ...model(pyramidBytes) })
  from.add({ kind: 'loc', id: '125', ...definition('loc', { name: 'Balcony' }, [{ id: '88', shape: 0 }]) })
  try {
    const destination = await content(root, 289, progress)
    await from.index(dictionary, progress)
    await destination.index(dictionary, progress)
    const comparison = new Comparison(from, destination)
    await comparison.compare(progress)
    const s = new Selection(comparison)
    expect(s.page({ kind: 'model', query: 'Balcony' }, 0).rows[0]).toMatchObject({
      confidence: 'Suggested',
      status: 'new',
    })
    s.change({ key: 'loc:125', choice: { action: 'add' } })
    expect(s.summary()).toMatchObject({ added: 2, required: 1, issues: 0 })
    expect(s.registrations.filter((r) => r.pack === 'model')).toEqual([
      { pack: 'model', id: 0, symbol: 'imp_468_loc_125_1' },
    ])
    expect(s.binding('model:88')?.symbol).toBe('imp_468_loc_125_1')
    s.change({ key: 'model:88', choice: { action: 'add', symbol: 'custom' } })
    expect(s.summary()).toMatchObject({ added: 3, required: 1, issues: 0 })
    expect(s.binding('model:88')?.symbol).toBe('custom')
    expect(s.copies).toEqual([{ source: 'model:88', symbol: 'imp_468_loc_125_1' }])
  } finally {
    dictionary.close()
  }
})

it('recognizes imported scenery copies on a rescan and leaves independent duplicates ambiguous', async () => {
  const dictionary = new Dictionary(':memory:', path.join(tmp, 'names'))
  const cache = new Catalog('468')
  cache.add({ kind: 'model', id: '88', ...model(pyramidBytes) })
  cache.add({ kind: 'loc', id: '125', ...definition('loc', { name: 'Balcony' }, [{ id: '88', shape: 0 }]) })
  const pack = '1=custom\n2=imp_468_loc_125_1\n'
  write(root, 'pack/model.pack', pack)
  write(root, 'models/custom.ob2', pyramidBytes)
  write(root, 'models/imp_468_loc_125_1.ob2', pyramidBytes)
  write(root, 'pack/loc.pack', '4=balcony\n')
  write(root, 'scripts/building.loc', '[balcony]\nname=Balcony\nmodel=imp_468_loc_125\n')
  async function compare() {
    const target = await content(root, 289, progress)
    await target.index(dictionary, progress)
    const comparison = new Comparison(cache, target)
    await comparison.compare(progress)
    return new Selection(comparison)
  }
  try {
    await cache.index(dictionary, progress)
    const s = await compare()
    expect(s.describe('model:88')).toMatchObject({ status: 'same', target: 'model:1' })
    expect(s.describe('loc:125')).toMatchObject({ status: 'same', target: 'loc:4' })
    expect((await detail(s, 'loc:125')).changes).toEqual([])
    s.change({ key: 'model:88', choice: { action: 'add', symbol: 'alternative' } })
    expect((await detail(s, 'loc:125')).changes[0]).toMatchObject({ field: 'models', after: '0=alternative' })
    write(root, 'pack/model.pack', pack + '3=another\n')
    write(root, 'models/another.ob2', pyramidBytes)
    expect((await compare()).describe('model:88').status).toBe('ambiguous')
  } finally {
    dictionary.close()
  }
})

it('compares equivalent visual references without implicitly binding duplicate models for new assets', async () => {
  const dictionary = new Dictionary(':memory:', path.join(tmp, 'names'))
  const cache = new Catalog('468')
  cache.add({ kind: 'model', id: '88', ...model(pyramidBytes) })
  cache.add({ kind: 'npc', id: '90', ...definition('npc', { name: 'Guard', model1: '88' }) })
  cache.add({ kind: 'npc', id: '91', ...definition('npc', { name: 'Scout', model1: '88' }) })
  cache.add({
    kind: 'interface',
    id: '99',
    ...widgets([{ name: 'head', fields: { type: 'model', model: '88' } }]),
  })
  write(root, 'pack/model.pack', '1=first\n2=second\n')
  for (const name of ['first', 'second']) write(root, 'models/' + name + '.ob2', pyramidBytes)
  write(root, 'pack/interface.pack', '0=panel\n1=panel:head\n')
  write(root, 'scripts/panel.if', '[head]\ntype=model\nmodel=second\n')
  write(root, 'pack/npc.pack', '6=guard\n')
  write(root, 'scripts/people.npc', '[guard]\nname=Guard\nmodel1=second\n')
  try {
    const target = await content(root, 289, progress)
    await cache.index(dictionary, progress)
    await target.index(dictionary, progress)
    const comparison = new Comparison(cache, target)
    await comparison.compare(progress)
    const s = new Selection(comparison)
    expect(s.describe('model:88').status).toBe('ambiguous')
    expect(s.binding('model:88')).toBeUndefined()
    expect(s.describe('npc:90')).toMatchObject({ status: 'same', target: 'npc:6' })
    expect((await detail(s, 'npc:90')).changes).toEqual([])
    expect(s.describe('interface:99')).toMatchObject({ status: 'same', target: 'interface:0' })
    s.change({ key: 'npc:91', choice: { action: 'add' } })
    expect(s.issues.get('model:88')).toContain('Choose a match')
    s.change({ key: 'model:88', choice: { action: 'reuse', target: 'model:1' } })
    expect(s.issues.size).toBe(0)
    expect((await detail(s, 'npc:90')).changes[0]).toMatchObject({
      field: 'model1',
      before: 'second',
      after: 'first',
    })
  } finally {
    dictionary.close()
  }
})

it('budgets the shared media index and guards reserved names before file review', async () => {
  const dictionary = new Dictionary(':memory:', path.join(tmp, 'names'))
  const from = new Catalog('468')
  const data = Buffer.alloc(16 * 16 * 4)
  for (let n = 1; n < 255; n++) data.writeUInt32BE(n * 256 + 255, n * 4)
  const picture = graphic('sprite', () => ({ width: 16, height: 16, count: 1, data, reason: '' }))
  for (let i = 0; i < 100; i++) from.add({ kind: 'sprite', id: String(i), ...picture })
  try {
    const destination = await content(root, 289, progress)
    await from.index(dictionary, progress)
    await destination.index(dictionary, progress)
    const comparison = new Comparison(from, destination)
    await comparison.compare(progress)
    const s = new Selection(comparison)
    s.change({ key: 'sprite:0', choice: { action: 'add', symbol: 'index' } })
    expect(s.issues.get('sprite:0')).toMatch(/Reserved/)
    s.change({ key: 'sprite:0' })
    s.change({ action: 'add', filter: { query: '' } })
    // Each sheet has a 5 byte header, 254 colours and one set of frame bounds.
    const count = Math.floor(65535 / (5 + 254 * 3 + 7))
    expect(s.issues.size).toBe(100 - count)
    expect(s.issues.get('sprite:99')).toMatch(/shared sprite index/)
    s.change({ action: 'deselectBlocked' })
    expect(s.summary()).toMatchObject({ added: count, issues: 0 })
  } finally {
    dictionary.close()
  }
})

it('indexes a reference Content folder by payload across revisions and confines numeric suggestions to its profile', async () => {
  character()
  write(root, 'pack/model.pack', '100=unidentified\n')
  write(root, 'models/unidentified.ob2', pyramidBytes)
  const before = await snapshot(source, progress)
  const { id } = await library.open('folder', 'browse', root, undefined, progress)
  expect(library.install(id, source, 291)).toBeGreaterThan(1)
  await library.scan(id, 291, progress)
  const selection = library.selection(id)
  expect(selection.page({ query: 'costume' }, 0).rows[0].key).toBe('model:100')
  expect((await detail(selection, 'model:100')).aliases).toContainEqual({
    name: 'costume',
    source: 'Reference · incoming · 289',
    confidence: 'Exact',
  })
  expect(await snapshot(source, progress)).toBe(before)
  const names = new Dictionary(':memory:', path.join(tmp, 'names'))
  try {
    names.install(source, '291')
    expect(names.aliases('289', { kind: 'npc', id: '71' })[0]).toMatchObject({
      name: 'guide',
      confidence: 'Suggested',
    })
    expect(names.aliases('291', { kind: 'npc', id: '71' })).toEqual([])
  } finally {
    names.close()
  }
})

it('compares repeated identical item models as one binding and preserves both comments when replacing it', async () => {
  const file = 'scripts/axes.obj'
  const original = '[axe]\nmodel=hatchet // first\nname=Axe\nmodel=hatchet // second\n'
  for (const dir of [source, root]) {
    write(dir, 'pack/obj.pack', '1=axe\n')
    write(dir, 'pack/model.pack', '2=hatchet\n')
    write(dir, 'models/hatchet.ob2', pyramidBytes)
    write(dir, file, original)
  }
  expect((await open()).selection.describe('obj:1').status).toBe('same')
  write(source, file, original.replace('model=hatchet', 'model=replacement'))
  expect((await open()).selection.describe('obj:1').status).toBe('incompatible')
  write(source, file, original.replaceAll('model=hatchet', 'model=replacement'))
  write(source, 'pack/model.pack', '2=hatchet\n3=replacement\n')
  write(source, 'models/replacement.ob2', encodeMesh(parseObj(pyramid.replace('v 0 1 0', 'v 0 0.9 0'))))
  const { id, selection: s, destination } = await open()
  s.change({ action: 'update', filter: { kind: 'obj', query: '' } })
  expect(s.summary()).toMatchObject({ issues: 0, updated: 1, required: 1 })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read(file)).toBe(original.replaceAll('model=hatchet', 'model=replacement'))
})

async function openHd(revision = 289) {
  const dir = path.join(tmp, 'disk')
  hdCache(dir)
  const destination = { root, revision }
  const { id } = await library.open('folder', 'import', dir, destination, progress)
  await library.scan(id, '681', progress)
  return { id, destination, s: library.selection(id) }
}

it.each(sourceProfiles.map((p) => p.revision))(
  'converts JS5 art only after approval and restores a %s import',
  async (revision) => {
    const stamp = await snapshot(root, progress)
    const { id, destination, s } = await openHd(revision)
    expect(s.summary()).toMatchObject({ choices: 0, converted: 0 })
    expect(s.describe('model:4')).toMatchObject({ status: 'incompatible', conversion: 'available' })
    expect(s.describe('model:1').conversion).toBeUndefined()
    expect(s.describe('model:3').conversion).toBeUndefined()
    const key = 'obj:0'
    expect(() => library.choose(id, { key, choice: { action: 'add' } })).toThrow(/priority/)
    await library.convert(id, { key }, progress)
    const item = await detail(s, key)
    expect(item.incoming.digest).not.toBe(item.original!.digest)
    expect(s.summary().choices).toBe(0)
    library.choose(id, { key, choice: { action: 'add', symbol: 'hood' } })
    expect(s.issues.has('model:4')).toBe(true)
    await library.convert(id, { key: 'model:4' }, progress)
    expect(s.describe('model:4')).toMatchObject({ required: true, conversion: 'converted' })
    expect(s.issues.size).toBe(0)
    const part = await detail(s, 'model:4')
    expect(part.original?.warning).toContain('Sub-unit')
    const original = part.original!.mesh!
    expect(decodeModel(original.models.part0, original.fractions?.part0).vertices[1][0] * 128).toBe(64.25)
    expect(part.incoming.mesh?.fractions?.part0).toBeUndefined()
    expect(part.incoming.warning).toBeUndefined()
    const preview = part.incoming.mesh!.models.part0
    const decoded = decodeModel(preview)
    expect([...decoded.labels]).toEqual([1, 1, 1, 1, 1])
    expect(decoded.vertices[4][0] * 128).toBe(1)
    library.choose(id, { key: 'seq:0', choice: { action: 'add', symbol: 'move' } })
    expect(s.issues.has('animset:0')).toBe(true)
    for (const key of ['animset:0', 'sprite:0']) await library.convert(id, { key }, progress)
    library.choose(id, { key: 'sprite:0', choice: { action: 'add', symbol: 'light' } })
    const motion = readSet(s.comparison.get('animset:0').bytes!)
    expect(motion.frames[0]).toMatchObject({ values: [[1, 0, 0]], masks: [1] })
    const clip = await detail(s, 'seq:0', undefined, 'model:4')
    expect(clip.original?.mesh?.clips[0].frames[0].steps[0].values[0]).toBe(1.25)
    expect(clip.incoming.mesh?.clips[0].frames[0].steps[0].values[0]).toBe(1)
    const image = await detail(s, 'sprite:0')
    expect(image.original?.graphic?.data[3]).toBe(180)
    expect(image.incoming.graphic?.data[3]).toBe(255)
    expect(image.incoming.graphic?.data[11]).toBe(0)
    expect(image.incoming.graphic?.data.slice(0, 3)).not.toEqual(Uint8Array.of(255, 0, 255))
    const modelName = s.assigned.get('model:4')!.symbol
    const batch = await library.review(id, progress)
    expect(batch.summary).toMatchObject({ added: 5, converted: 4, required: 2, issues: 0 })
    expect(batch.conversions).toHaveLength(4)
    expect(await snapshot(root, progress)).toBe(stamp)
    await library.apply(batch.id, destination, backups, progress)
    expect(fs.readFileSync(path.join(root, 'models', modelName + '.ob2'))).toEqual(Buffer.from(preview))
    const saved = await content(root, revision, progress)
    expect(saved.resolve('obj', 'hood')?.fields?.model).toBe(modelName)
    expect(saved.resolve('seq', 'move')?.fields?.delay1).toBe('3')
    expect(saved.resolve('sprite', 'light')?.image?.digest).toBe(image.incoming.digest)
    expect(saved.frames.has(0)).toBe(true)
    const [backup] = saveHistory(backups, destination)
    restore(backups, destination, backup.id)
    expect(await snapshot(root, progress)).toBe(stamp)
  },
)

it('offers early client appearance defaults only for incompatible JS5 definitions', async () => {
  const dir = path.join(tmp, 'lighting')
  sampleCache(dir, false, {
    18: [Buffer.of(103, 0, 16, 0)],
    19: [
      [
        Buffer.of(110, 0, 144, 113, 7, 114, 4, 12, 0, 0, 0, 55, 0),
        Buffer.of(113, 3, 96, 1, 0),
        Buffer.of(115, 1, 0),
      ],
    ],
  })
  for (const revision of [225, 244, 254, 289]) {
    const destination = { root, revision }
    const { id } = await library.open('folder', 'import', dir, destination, progress)
    await library.scan(id, '681', progress)
    const s = library.selection(id)
    const key = 'obj:0'
    expect(s.describe('obj:2').conversion).toBeUndefined()
    expect(s.describe('npc:0').conversion).toBe(revision < 254 ? 'available' : undefined)
    expect(s.describe(key).conversion).toBe(revision === 225 ? 'available' : undefined)
    const before = (await detail(s, key)).incoming.fields
    expect(before).toMatchObject({ ambient: '7', contrast: '4', resizex: '144', cost: '55' })
    if (revision === 225) {
      expect((await detail(s, key)).features?.join(' ')).toContain('resizex, ambient, contrast')
      expect(() => library.choose(id, { key, choice: { action: 'add' } })).toThrow(/resizex/)
    }
    await library.convert(id, { filter: { query: '' } }, progress)
    const converted = await detail(s, key)
    if (revision === 225) {
      expect(converted.original?.fields).toEqual(before)
      expect(converted.incoming.fields).toEqual({ cost: '55' })
      expect(s.comparison.get('obj:1').fields?.ambient).toBeUndefined()
      library.choose(id, { key, choice: { action: 'add' } })
      expect(s.issues.size).toBe(0)
      await library.convert(id, { key, discard: true }, progress)
      expect(s.describe(key).status).toBe('incompatible')
      expect(s.choices.size).toBe(0)
    } else {
      expect(converted.incoming.fields).toEqual(before)
      expect(s.comparison.get('obj:1').fields?.ambient).toBe('3')
    }
    expect(s.comparison.get('obj:2').fields?.team).toBe('1')
    library.close(id)
  }
})

it('isolates unrepresentable colour keys in the selected model copies, including scenery shapes', async () => {
  const dir = path.join(tmp, 'paint')
  const paint = (to: number) => [40, 1, 5917 >> 8, 5917, to >> 8, to, 0]
  sampleCache(dir, false, {
    7: [hdModel()],
    16: [Buffer.of(1, 1, 10, 1, 0, 0, ...paint(22334))],
    19: [[Buffer.of(1, 0, 0, ...paint(34567)), Buffer.of(1, 0, 0, ...paint(45678))]],
  })
  write(root, 'pack/model.pack', '0=base\n')
  write(root, 'models/base.ob2', pyramidBytes)
  write(root, 'pack/obj.pack', '0=old\n1=shared\n')
  write(root, 'scripts/old.obj', '[old]\nmodel=base\nrecol1s=200\nrecol1d=300\n\n[shared]\nmodel=base\n')
  const stamp = await snapshot(root, progress)
  const destination = { root, revision: 289 }
  const { id } = await library.open('folder', 'import', dir, destination, progress)
  await library.scan(id, '681', progress)
  const s = library.selection(id)
  const row = 'obj:0'
  expect((await detail(s, row)).features?.join(' ')).toContain('private model')
  for (const key of ['obj:0', 'obj:1', 'loc:0']) await library.convert(id, { key }, progress)
  expect(s.describe(row).status).toBe('ambiguous')
  library.choose(id, { key: row, choice: { action: 'update', target: row } })
  expect(s.issues.has('model:0')).toBe(true)
  await library.convert(id, { key: 'model:0' }, progress)
  library.choose(id, { key: row, choice: { action: 'update', target: row, fields: ['model'] } })
  expect(s.issues.get(row)).toContain('colour and texture')
  library.choose(id, { key: row, choice: { action: 'update', target: row } })
  library.choose(id, { key: 'obj:1', choice: { action: 'add', symbol: 'second' } })
  library.choose(id, { key: 'loc:0', choice: { action: 'add', symbol: 'painted' } })
  expect(s.issues).toEqual(new Map())
  expect(s.copies).toHaveLength(3)
  expect(s.decisions.has('model:0')).toBe(false)
  const parts = s.copies.map((c) => c.symbol)
  expect(decodeModel((await detail(s, row)).incoming.mesh!.models.part0).faces[0].colour).toBe(34567)
  library.choose(id, { key: 'model:0', choice: { action: 'skip' } })
  expect(s.issues.has(row)).toBe(true)
  library.choose(id, { key: 'model:0' })
  const batch = await library.review(id, progress)
  expect(batch.summary).toMatchObject({ converted: 6, required: 3 })
  await library.apply(batch.id, destination, backups, progress)
  const model = (name: string) => decodeModel(fs.readFileSync(path.join(root, 'models', name + '.ob2')))
  expect(parts.map((p) => model(p).faces[0].colour)).toEqual([34567, 45678, 22334])
  expect(model('base').faces[0].colour).toBe(5917)
  expect(read('scripts/old.obj')).toContain('[shared]\nmodel=base')
  expect(read('scripts/old.obj')).toContain('model=' + parts[0])
  expect(read('scripts/old.obj')).not.toContain('recol')
  expect(read('scripts/import_681.obj')).toContain('model=' + parts[1])
  const saved = await content(root, 289, progress)
  expect(saved.resolve('loc', 'painted')?.fields?.model).toBe(parts[2].split('_10')[0])
  restore(backups, destination, saveHistory(backups, destination)[0].id)
  expect(await snapshot(root, progress)).toBe(stamp)
})

it('switches surviving baked material faces and remaps ordinary texture IDs on private copies', async () => {
  const dir = path.join(tmp, 'switch')
  const table = Buffer.concat([
    Buffer.of(0, 2, 1, 1),
    Buffer.alloc(14),
    Buffer.of(0x22, 0x43, 0x73, 0x3a),
    Buffer.alloc(28),
  ])
  const item = (model: number, to = 1, from = 0) => Buffer.of(1, 0, model, 41, 1, 0, from, to >> 8, to, 0)
  sampleCache(dir, false, {
    7: [hdModel({ material: 0 }), hdModel({ material: 0, precise: true })],
    9: [Buffer.of(0), Buffer.of(0)],
    19: [[item(0), item(1), item(0, 65535), item(1, 65535), item(0, 1, 23)]],
    26: [table],
  })
  write(root, 'pack/texture.pack', '4=project_tile\n')
  write(
    root,
    'textures/project_tile.png',
    await toPng({
      width: 64,
      height: 64,
      count: 1,
      data: Buffer.alloc(64 * 64 * 4, Buffer.of(80, 90, 100, 255)),
      reason: '',
    }),
  )
  const destination = { root, revision: 289 }
  const { id } = await library.open('folder', 'import', dir, destination, progress)
  await library.scan(id, '681', progress)
  const s = library.selection(id)
  expect(s.comparison.get('model:1').error).toBeUndefined()
  expect((await library.convert(id, { filter: { query: '' } }, progress)).failed).toBe(0)
  expect((await detail(s, 'obj:0')).dependencies.map((d) => d.key)).toEqual(['model:0'])
  expect((await detail(s, 'obj:1')).dependencies.map((d) => d.key)).toEqual(['model:1', 'texture:1'])
  const base = s.comparison.get('model:0')
  const preview = (await detail(s, 'obj:0')).incoming.mesh!.models.part0
  const faces = decodeModel(preview).faces
  expect(faces[0].colour).toBe(0x733a)
  expect(faces.slice(1)).toEqual(decodeModel(base.bytes!).faces.slice(1))
  for (const key of ['obj:2', 'obj:3']) {
    const d = await detail(s, key)
    expect(d.dependencies).toHaveLength(1)
    expect(d.dependencies[0].privateCopy).toBe(true)
    expect(decodeModel(d.incoming.mesh!.models.part0).faces[0]).toMatchObject({ colour: 5917, texture: -1 })
  }
  expect((await detail(s, 'obj:4')).conversion?.notes[0]).toContain('unused substitutions')
  expect(s.comparison.get('obj:4').baked).toBeUndefined()
  for (const key of ['obj:0', 'obj:1', 'obj:2', 'obj:3'])
    library.choose(id, { key, choice: { action: 'add' } })
  expect(s.issues.has('texture:1')).toBe(true)
  library.choose(id, { key: 'texture:1', choice: { action: 'reuse', target: 'texture:4' } })
  expect(s.issues).toEqual(new Map())
  const mapped = (await detail(s, 'obj:1')).incoming.mesh!
  expect(mapped.textures.map((texture) => texture.id)).toEqual([4])
  expect(mapped.partial).toBe(false)
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  const [a, b, c, d] = s.copies.map((copy) =>
    fs.readFileSync(path.join(root, 'models', copy.symbol + '.ob2')),
  )
  expect(a).toEqual(Buffer.from(preview))
  expect(b).toEqual(Buffer.from(mapped.models.part0))
  expect(decodeModel(b).faces[0]).toMatchObject({ colour: 4, texture: 0 })
  for (const data of [c, d]) expect(decodeModel(data).faces[0]).toMatchObject({ colour: 5917, texture: -1 })
  expect(read('pack/texture.pack')).toBe('4=project_tile\n')
})

it('restores compact JS5 face tints when removing textures from a private scenery model', async () => {
  const dir = path.join(tmp, 'tree')
  sampleCache(dir, false, {
    2: [...Array(6).fill(Buffer.of(0)), Buffer.of(5, 1, 0, 0, 41, 1, 0, 8, 255, 255, 0)],
    7: [compactModel(8)],
  })
  write(root, 'pack/loc.pack', '0=tree\n')
  write(root, 'scripts/tree.loc', '[tree]\nname=Tree\nretex1s=leaves\nretex1d=bark\n')
  const destination = { root, revision: 289 }
  const { id } = await library.open('folder', 'import', dir, destination, progress)
  await library.scan(id, 'os217', progress)
  const s = library.selection(id)
  const key = 'loc:0'
  expect((await library.convert(id, { key }, progress)).changed).toBe(1)
  const d = await detail(s, key)
  expect(d.dependencies.map((l) => l.key)).toEqual(['model:0'])
  const preview = d.incoming.mesh!.models.part0
  expect(decodeModel(preview).faces[0]).toMatchObject({ colour: 127, texture: -1 })
  const fields = ['retex1s', 'retex1d']
  library.choose(id, { key, choice: { action: 'update', target: key, fields } })
  expect(s.issues.get(key)).toContain('colour and texture')
  library.choose(id, { key, choice: { action: 'update', target: key, fields: ['models', ...fields] } })
  expect(s.issues).toEqual(new Map())
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read('scripts/tree.loc')).not.toContain('retex')
  const file = path.join(root, 'models', s.copies[0].symbol + '.ob2')
  expect(fs.readFileSync(file)).toEqual(Buffer.from(preview))
})

it('diagnoses only the frame chunk with a precision loss in a mixed JS5 group', async () => {
  const dir = path.join(tmp, 'frames')
  sampleCache(dir, false, {
    0: [[Buffer.of(1, 0, 0, 1, 1, 69), Buffer.of(1, 0, 1, 1, 1, 80), Buffer.of(1, 0, 2, 1, 1, 65)]],
    1: [
      Buffer.of(1, 1, 0, 255, 255, 1, 1),
      Buffer.of(1, 2, 0, 255, 255, 1, 1),
      Buffer.of(1, 7, 0, 255, 255, 1, 1),
    ],
    20: [[Buffer.of(1, 0, 1, 0, 3, 0, 1, 0, 0, 0), Buffer.of(1, 0, 1, 0, 3, 0, 2, 0, 0, 0)]],
  })
  const { id } = await library.open('folder', 'import', dir, { root, revision: 289 }, progress)
  await library.scan(id, '681', progress)
  const s = library.selection(id)
  const compatible = s.comparison.get('animset:0_1')
  expect(compatible.frames).toEqual([1])
  expect(compatible.hd).toBeUndefined()
  expect(compatible.error).toBeUndefined()
  expect(s.comparison.get('seq:0').error).toBeUndefined()
  expect(s.comparison.get('seq:1').unsupportedMotion).toBe(true)
  expect(s.source.frames.get(2)).toEqual({ key: 'animset:0_rig', index: 0 })
  expect((await detail(s, 'animset:0_rig')).needsSequence).toBe(true)
  expect(s.describe('animset:0').conversion).toBe('available')
  await library.convert(id, { filter: { query: '' } }, progress)
  expect(s.comparison.get('animset:0_1')).toBe(compatible)
  expect(s.source.frames.get(1)).toEqual({ key: 'animset:0_1', index: 0 })
})

it('prefers a similar subject for project colours and changes the preview when a reference is chosen', async () => {
  write(root, 'pack/model.pack', '1=override\n8=custom_body\n')
  const sample = (colour: number) => {
    const mesh = parseObj(pyramid)
    for (const face of mesh.faces) face.colour = colour
    return encodeMesh(mesh)
  }
  write(root, 'models/custom_body.ob2', sample(5918))
  write(root, 'models/override.ob2', sample(5915))
  write(root, 'pack/npc.pack', '1=other\n8=custom_npc\n')
  write(
    root,
    'scripts/custom.npc',
    '[other]\nname=Crane\nmodel1=override\n\n[custom_npc]\nname=Red dragon\nmodel1=custom_body\n',
  )
  const dir = path.join(tmp, 'subjects')
  sampleCache(dir, false, {
    7: [hdModel()],
    18: [Buffer.concat([Buffer.of(1, 1, 0, 0, 2), Buffer.from('Golden dragon'), Buffer.of(0, 0)])],
  })
  const { id } = await library.open('folder', 'import', dir, { root, revision: 289 }, progress)
  await library.scan(id, '681', progress)
  const s = library.selection(id)
  const key = 'model:0'
  await library.convert(id, { key }, progress)
  const auto = await detail(s, key)
  expect(auto.conversion?.notes.join(' ')).toContain('Red dragon (custom_body')
  expect(decodeModel(auto.incoming.mesh!.models.part0).faces[0].colour).toBe(5918)
  await library.convert(id, { key, reference: 'model:1' }, progress)
  const chosen = await detail(s, key)
  expect(decodeModel(chosen.incoming.mesh!.models.part0).faces[0].colour).toBe(5915)
  expect(chosen.incoming.digest).not.toBe(auto.incoming.digest)
  expect(chosen.original?.digest).toBe(auto.original?.digest)
  expect(s.choices.size).toBe(0)
})

it('keeps original evidence, requires explicit matching and discards stale conversion approvals', async () => {
  write(root, 'pack/model.pack', '0=old_pyramid\n12=reference\n')
  write(root, 'models/old_pyramid.ob2', pyramidBytes)
  write(
    root,
    'models/reference.ob2',
    Buffer.from(encodeMesh(parseObj(pyramid.replace('v 0 1 0', 'v 0 2 0')))),
  )
  const { id, s, destination } = await openHd()
  const key = 'model:0'
  const initial = await detail(s, key)
  expect(initial.dependencies.map((l) => l.key)).toEqual(['texture:0'])
  await expect(library.convert(id, { key: 'model:1' }, progress)).rejects.toThrow(/incompatible/)
  await expect(library.convert(id, { key, reference: 'model:43' }, progress)).rejects.toThrow(/project asset/)
  await library.convert(id, { key, reference: 'model:12' }, progress)
  const d = await detail(s, key)
  expect(d.conversion).toMatchObject({ reference: 'model:12' })
  expect(d.conversion!.notes.join(' ')).toContain('material')
  expect(s.describe(key).status).toBe('ambiguous')
  expect(d.original?.digest).toBe(initial.incoming.digest)
  expect(d.dependencies).toEqual([])
  expect(s.source.referrers.get('texture:0')?.has(key)).toBe(false)
  library.choose(id, { filter: { query: '', conversion: 'converted' }, action: 'update' })
  expect(s.choices.size).toBe(0)
  library.identify(id, key, 'new_pyramid')
  library.choose(id, { key, choice: { action: 'update', target: 'model:0' } })
  const review = await library.review(id, progress)
  await library.convert(id, { key, discard: true }, progress)
  await expect(library.apply(review.id, destination, backups, progress)).rejects.toThrow(/Review/)
  expect(s.choices.size).toBe(0)
  expect(s.describe(key).name).toBe('new_pyramid')
  expect(s.source.referrers.get('texture:0')?.has(key)).toBe(true)
  await library.convert(id, { key, reference: 'model:12' }, progress)
  expect((await detail(s, key)).incoming.digest).toBe(d.incoming.digest)
  expect(read('pack/model.pack')).toBe('0=old_pyramid\n12=reference\n')
})

it('converts only eligible rows across filtered pages and leaves unrecognized materials blocked', async () => {
  const { id, s } = await openHd()
  library.choose(id, { key: 'model:4', choice: { action: 'skip' } })
  const filter = { query: '', kind: 'model', conversion: 'available' } as const
  expect(s.page(filter, 0)).toMatchObject({ total: 3, convertible: 2 })
  const report = await library.convert(id, { filter }, progress)
  expect(report).toMatchObject({ changed: 1, failed: 1 })
  expect((await detail(s, 'model:2')).conversionIssue).toMatch(/material 42/)
  expect(s.describe('model:2').status).toBe('incompatible')
  expect(s.describe('model:4').choice?.action).toBe('skip')
  expect(s.summary().added).toBe(0)
  await library.convert(id, { filter: { query: '', conversion: 'converted' }, discard: true }, progress)
  expect(s.page(filter, 0).total).toBe(3)
})

it.each(['468', '500', '681', 'os217'] as const)(
  'stages and cancels paged conversions for %s without changing compatible assets',
  async (profile) => {
    const dir = path.join(tmp, 'art')
    sampleCache(dir, false, { 8: Array.from({ length: 105 }, () => hdSprite) })
    const { id } = await library.open('folder', 'import', dir, { root, revision: 289 }, progress)
    await library.scan(id, profile, progress)
    const s = library.selection(id),
      filter = { query: '', conversion: 'available' } as const
    expect(s.page(filter, 100).rows).toHaveLength(5)
    const abort = new AbortController()
    class CancelDuringBatch extends Progress {
      override async tick(stage: string, n?: number, total?: number) {
        if (stage.startsWith('Converting') && n === 103) abort.abort()
        return super.tick(stage, n, total)
      }
    }
    const p = new CancelDuringBatch(abort.signal)
    await expect(library.convert(id, { filter }, p)).rejects.toThrow()
    expect(abort.signal.aborted).toBe(true)
    expect(s.page(filter, 0).total).toBe(105)
    await library.convert(id, { filter }, progress)
    expect(s.page({ query: '', conversion: 'converted' }, 0).total).toBe(105)
    expect(s.choices.size).toBe(0)
    library.close(id)
    const view = await library.open('folder', 'browse', dir, undefined, progress)
    await library.scan(view.id, profile, progress)
    expect(library.selection(view.id).page(filter, 0).total).toBe(0)
    await expect(library.convert(view.id, { filter }, progress)).rejects.toThrow(/import/)
  },
)

it('uses the colour table and a chosen project texture for a procedural material without a base sprite', async () => {
  const dir = path.join(tmp, 'materials')
  const graph = Buffer.of(3, 0, 0, 1, 0, 1, 1, 1, 0, 2, 0, 1, 0, 0, 1, 2, 0, 0, 1, 1, 0, 0, 0, 34, 0, 0)
  sampleCache(dir, false, { 9: [graph, Buffer.of(1)], 26: [materialTable] })
  write(root, 'pack/texture.pack', '1=even\n2=striped\n')
  for (const [name, n] of [
    ['even', 125],
    ['striped', 255],
  ] as const) {
    const data = Buffer.alloc(64 * 64 * 4, Buffer.of(125, 125, 125, 255, n, n, n, 255))
    write(
      root,
      'textures/' + name + '.png',
      await toPng({ count: 1, width: 64, height: 64, data, reason: '' }),
    )
  }
  const destination = { root, revision: 289 }
  const { id } = await library.open('folder', 'import', dir, destination, progress)
  await library.scan(id, '681', progress)
  const s = library.selection(id)
  const key = 'texture:0'
  expect(s.describe('texture:1').conversion).toBeUndefined()
  expect((await detail(s, key)).incoming.materialColour).toBeDefined()
  await library.convert(id, { key, reference: 'texture:1' }, progress)
  const flat = await detail(s, key)
  expect(flat.incoming.graphic?.width).toBe(64)
  expect(flat.conversion?.notes.join(' ')).toContain('average colour')
  await library.convert(id, { key, reference: 'texture:2' }, progress)
  const stripe = await detail(s, key)
  expect(stripe.incoming.digest).not.toBe(flat.incoming.digest)
  expect(stripe.original?.digest).toBe(flat.original?.digest)
  expect(stripe.incoming.graphic?.data[4]).toBeGreaterThan(stripe.incoming.graphic!.data[0])
  expect(s.choices.size).toBe(0)
  library.choose(id, { key, choice: { action: 'add', symbol: 'painted' } })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect((await content(root, 289, progress)).resolve('texture', 'painted')?.digest).toBe(
    stripe.incoming.digest,
  )
})

it('checks native sequence playback on the selected subject and requires explicit motion approval', async () => {
  write(root, 'pack/model.pack', '8=substitute\n')
  write(
    root,
    'models/substitute.ob2',
    encodeMesh(parseObj(pyramid.replace('v 0 1 0', 'v 0 2 0')), undefined, [1, 1, 1, 1, 1]),
  )
  write(root, 'pack/animset.pack', '0=idle\n1=wave\n2=stretch\n')
  write(root, 'pack/anim.pack', '0=idle_pose\n1=hand_raise\n2=stretched_pose\n')
  write(root, 'pack/base.pack', '0=idle_base\n1=wave_base\n2=stretch_base\n')
  write(root, 'pack/seq.pack', '0=idle\n1=wave\n2=stretch\n')
  write(
    root,
    'scripts/motion.seq',
    '[idle]\nframe1=idle_pose\n\n[wave]\nframe1=hand_raise\ndelay1=3\n\n[stretch]\nframe1=stretched_pose\n',
  )
  write(
    root,
    'models/stretch.anim',
    setBytes([
      { id: 2, delay: 1, base: Buffer.of(1, 3, 1, 1), mask: Buffer.of(1), values: Buffer.of(0xc4, 0) },
    ]),
  )
  for (const [id, name] of ['idle', 'wave'].entries())
    write(
      root,
      'models/' + name + '.anim',
      setBytes([{ id, delay: 2, base: Buffer.of(1, 1, 1, id), mask: Buffer.of(1), values: Buffer.of(70) }]),
    )
  const { id, s, destination } = await openHd()
  const key = 'seq:128'
  library.choose(id, { key: 'npc:0', choice: { action: 'add', symbol: 'visitor' } })
  expect(s.issues.has(key)).toBe(true)
  expect((await detail(s, key)).motion?.issue).toContain('models first')
  await library.convert(id, { key: 'model:4' }, progress)
  expect(() =>
    library.choose(id, { key, choice: { action: 'reuse', target: 'seq:1', subject: 'npc:0' } }),
  ).toThrow(/Preview/)
  expect((await detail(s, key, 'seq:2', 'npc:0')).motion?.issue).toContain('distorts')
  expect((await detail(s, 'animset:1')).needsSequence).toBe(true)
  expect(() =>
    library.choose(id, { key: 'animset:1', choice: { action: 'reuse', target: 'animset:0' } }),
  ).toThrow(/approve/)
  const motion = (await detail(s, key, 'seq:1', 'npc:0')).motion!
  expect(motion.candidates.map((c) => c.key)).toEqual(['seq:1'])
  expect(motion.preview?.mesh?.clips[0].frames[0].delay).toBe(3)
  expect(() => library.choose(id, { key, choice: { action: 'reuse', target: 'seq:1' } })).toThrow(/approve/)
  expect(() =>
    library.choose(id, { key, choice: { action: 'reuse', target: 'seq:0', subject: 'npc:0' } }),
  ).toThrow(/vertex groups/)
  library.choose(id, { key, choice: { action: 'reuse', target: 'seq:1', subject: 'npc:0' } })
  expect(s.summary()).toMatchObject({ issues: 0, replacements: 1 })
  library.choose(id, { key: 'npc:0' })
  expect(s.summary()).toMatchObject({ issues: 0, replacements: 0 })
  library.choose(id, { key: 'npc:0', choice: { action: 'add', symbol: 'visitor' } })
  library.choose(id, { key: 'model:4', choice: { action: 'reuse', target: 'model:8' } })
  expect(s.issues.get(key)).toContain('subject changed')
  await detail(s, key, 'seq:1', 'npc:0')
  library.choose(id, { key, choice: { action: 'reuse', target: 'seq:1', subject: 'npc:0' } })
  expect(s.issues.size).toBe(0)
  // A different selection can overwrite the model this approval relies on.
  library.choose(id, { key: 'model:1', choice: { action: 'update', target: 'model:8' } })
  expect(s.issues.get(key)).toContain('subject changed')
  const preview = (await detail(s, key, 'seq:1', 'npc:0')).motion!.preview!
  expect(Buffer.from(preview.mesh!.models.part0)).toEqual(s.comparison.get('model:1').bytes)
  library.choose(id, { key: 'model:1' })
  library.choose(id, { key: 'model:4' })
  await detail(s, key, 'seq:1', 'npc:0')
  library.choose(id, { key, choice: { action: 'reuse', target: 'seq:1', subject: 'npc:0' } })
  await library.convert(id, { key: 'animset:0' }, progress)
  library.choose(id, { key: 'animset:0', choice: { action: 'update', target: 'animset:1' } })
  expect(s.issues.get(key)).toContain('approved animation')
  expect((await detail(s, key)).motion?.candidates).toEqual([])
  library.choose(id, { key: 'animset:0' })
  expect(s.issues.size).toBe(0)
  const batch = await library.review(id, progress)
  await library.apply(batch.id, destination, backups, progress)
  expect(read('scripts/import_681.npc')).toContain('readyanim=wave')
  expect(read('pack/seq.pack')).toBe('0=idle\n1=wave\n2=stretch\n')
})
