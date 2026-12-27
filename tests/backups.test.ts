import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { backedSave, saveHistory, previewRestore, restore } from '../packages/core/backups.ts'
import { Workspace } from '../packages/core/project.ts'
import { exampleMap, mapFile, projectFixture } from './team-fixture.ts'

let f: ReturnType<typeof projectFixture>
beforeEach(() => {
  f = projectFixture()
})
afterEach(() => {
  vi.restoreAllMocks()
  f.close()
})
const map = { file: mapFile, before: exampleMap, after: exampleMap.replace('u1', 'u2') }
const script = { file: 'scripts/old.rs2', before: '// Original', after: '// Changed' }

it('checks accepted disk versions without generating empty or unrelated restore points', () => {
  const same = { ...map, after: map.before }
  f.ws.save(same)
  expect(saveHistory(f.storage, f.ws)).toEqual([])
  f.ws.save([same, script])
  const [point] = saveHistory(f.storage, f.ws)
  expect(point.paths).toEqual([script.file])
  f.write(mapFile, map.after)
  expect(() => f.ws.save(same)).toThrow(/changed/)
  restore(f.storage, f.ws, point.id)
  expect(f.read(mapFile)).toEqual(map.after)
})

it('reports an inaccessible database before writing any Content', () => {
  fs.mkdirSync(f.storage)
  expect(() => f.ws.save(script)).toThrow(/backup database/)
  expect(f.read(script.file)).toBe(script.before)
})

it('rolls back Content if the backup cannot be finalized and never restores an interrupted snapshot', () => {
  const { ws, storage, read } = f
  saveHistory(storage, ws)
  const db = new DatabaseSync(storage)
  try {
    db.exec(
      "CREATE TRIGGER stop BEFORE UPDATE OF state ON batches WHEN NEW.state='saved' BEGIN SELECT RAISE(ABORT,'interrupted'); END",
    )
    expect(() => ws.save([script, map])).toThrow(/interrupted/)
    expect(read(mapFile)).toBe(map.before)
    expect(read(script.file)).toBe(script.before)
    expect(saveHistory(storage, ws)[0].state).toBe('failed')
    db.exec("UPDATE batches SET state='pending'")
    const [pending] = saveHistory(storage, ws)
    expect(pending.state).toBe('pending')
    expect(() => previewRestore(storage, ws, pending.id)).toThrow(/unavailable/)
    expect(() => restore(storage, ws, pending.id)).toThrow(/unavailable/)
  } finally {
    db.close()
  }
})

it('journals one linked batch across restart and restores each original byte, including chained allocations', () => {
  const { ws, read, root, storage } = f
  const file = 'scripts/old.npc',
    before = read(file)
  const label = 'maps/labels.txt'
  const paths = [file, label, mapFile, script.file, 'pack/npc.pack']
  const originals = paths.map(read)
  ws.save([
    { file, before, after: before + '[one]', allocate: { symbol: 'one', id: 1 } },
    { file, before: before + '[one]', after: before + '[one]\n[two]', allocate: { symbol: 'two', id: 2 } },
    { file: label, before: read(label), after: read(label) + '=Island,96,96,1\r\n' },
    map,
    script,
  ])
  const saved = paths.map(read)
  ws.index.close()
  const scope = { root, revision: 289 }
  const points = saveHistory(storage, scope)
  expect(points).toHaveLength(1)
  const [{ id }] = points
  expect(points[0].paths).toEqual(paths.toSorted())
  expect(previewRestore(storage, scope, id).patches).toContainEqual({
    file: mapFile,
    before: map.after,
    after: map.before,
  })
  restore(storage, scope, id)
  expect(paths.map(read)).toEqual(originals)
  const [reverse] = saveHistory(storage, scope)
  expect(reverse.restored).toBe(id)
  restore(storage, scope, reverse.id)
  expect(paths.map(read)).toEqual(saved)
})

it('refuses external changes, late competing file creation and modified additions', () => {
  const { ws, storage, read, write } = f
  const create = ws.prepareScript({ folder: 'scripts', filename: 'other', template: 'blank' })
  ws.save([map, create, script])
  const [{ id }] = saveHistory(storage, ws)
  previewRestore(storage, ws, id)
  write(script.file, 'external')
  expect(() => restore(storage, ws, id)).toThrow(/old.rs2/)
  write(script.file, script.after)
  write(create.file, 'external')
  expect(() => restore(storage, ws, id)).toThrow(/other.rs2/)
  expect(read(mapFile)).toBe(map.after)
  write(create.file, '')
  restore(storage, ws, id)
  expect(fs.existsSync(f.full(create.file))).toBe(false)
  write(create.file, 'external')
  expect(() => restore(storage, ws, saveHistory(storage, ws)[0].id)).toThrow(/other.rs2/)
  expect(read(create.file)).toBe('external')
})

it('fails closed on interrupted snapshot, distinguishes failed writes and rolls back a failed restore', () => {
  const { ws, storage, read, full } = f
  saveHistory(storage, ws)
  const db = new DatabaseSync(storage)
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON originals BEGIN SELECT RAISE(ABORT,'full'); END")
  expect(() => ws.save([map, script])).toThrow(/Backup failed/)
  expect(read(mapFile)).toBe(map.before)
  expect(saveHistory(storage, ws)).toEqual([])
  db.exec('DROP TRIGGER fail')
  db.close()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
    if (b === full(script.file)) throw Error('interrupted')
    rename(a, b)
  })
  expect(() => ws.save([map, script])).toThrow(/interrupted/)
  expect(read(mapFile)).toBe(map.before)
  const [failed] = saveHistory(storage, ws)
  expect(failed.state).toBe('failed')
  expect(() => restore(storage, ws, failed.id)).toThrow(/unavailable/)
  vi.restoreAllMocks()
  ws.save([script, map])
  const [saved] = saveHistory(storage, ws)
  vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
    if (b === full(script.file)) throw Error('interrupted')
    rename(a, b)
  })
  expect(() => restore(storage, ws, saved.id)).toThrow(/interrupted/)
  expect(read(mapFile)).toBe(map.after)
  expect(read(script.file)).toBe(script.after)
  expect(saveHistory(storage, ws).map((p) => p.state)).toEqual(['failed', 'saved', 'failed'])
})

it('limits successful points per canonical project and exact revision', () => {
  const { ws, storage, root } = f
  for (let i = 0; i < 23; i++) ws.save({ ...script, before: f.read(script.file), after: String(i) })
  const points = saveHistory(storage, ws)
  expect(points).toHaveLength(20)
  expect(points.at(-1)?.id).toBe(4)
  for (const scope of [
    { root, revision: 245.2 },
    { root: root + '-other', revision: 289 },
  ]) {
    expect(saveHistory(storage, scope)).toEqual([])
    expect(() => restore(storage, scope, points[0].id)).toThrow(/unavailable/)
  }
})

it('restores a square, registrations and labels and can bring back the deleted map', () => {
  const { storage, ws, root, read } = f
  const labels = read('maps/labels.txt'),
    pack = read('pack/map.pack')
  const review = ws.previewSquare({ x: 3, z: 2, preset: 'grass', label: 'Fresh' })
  ws.createSquare(review.reviewId)
  const [saved] = saveHistory(storage, ws)
  restore(storage, ws, saved.id)
  expect(read('maps/labels.txt')).toBe(labels)
  expect(read('pack/map.pack')).toBe(pack)
  expect(fs.existsSync(f.full(review.patches[0].file))).toBe(false)
  restore(storage, ws, saveHistory(storage, ws)[0].id)
  const next = new Workspace(root)
  try {
    expect(next.maps).toContain('m3_2')
  } finally {
    next.index.close()
  }
})

it('preserves raw binary data and provides a byte summary', () => {
  const { storage, ws, write, full } = f
  const file = 'textures/old.png',
    before = Buffer.from([0, 255, 233]),
    after = Buffer.from([128, 0])
  write(file, before)
  backedSave(storage, ws, [], { file, before, after }, (finish) => {
    write(file, after)
    finish()
  })
  const [saved] = saveHistory(storage, ws)
  expect(previewRestore(storage, ws, saved.id)).toEqual({
    files: [{ file, binary: true, from: 2, to: 3 }],
    patches: [],
  })
  restore(storage, ws, saved.id)
  expect(fs.readFileSync(full(file))).toEqual(before)
})
