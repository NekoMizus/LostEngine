import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { backedSave, saveHistory, previewRestore, restore, publish } from '../packages/core/backups.ts'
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
    { ...map, after: map.after.replace('==== OBJ', '0 4 4: 2\r\n==== OBJ') },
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
    before: read(mapFile),
    after: map.before,
  })
  restore(storage, scope, id)
  expect(paths.map(read)).toEqual(originals)
  const [reverse] = saveHistory(storage, scope)
  expect(reverse.restored).toBe(id)
  restore(storage, scope, reverse.id)
  expect(paths.map(read)).toEqual(saved)
})

it.each(['npc', 'loc', 'obj'])('protects later %s placements on preview, restore and reversal', (kind) => {
  const { root, read, write, storage } = f
  const file = 'scripts/old.' + kind
  if (kind !== 'npc') write(file, '[old]\r\n')
  const ws = new Workspace(root, 289, storage)
  try {
    const before = read(file)
    const symbol = 'new_' + kind
    ws.save({ file, before, after: before + '[' + symbol + ']\r\n', allocate: { symbol, id: 1 } })
    const [definition] = saveHistory(storage, ws)
    previewRestore(storage, ws, definition.id)
    const header = '==== ' + kind.toUpperCase() + ' ====\r\n'
    const row = '0 4 4: 01' + (kind === 'obj' ? ' 3' : '') + '\r\n'
    const after = exampleMap.replace(header, header + row)
    ws.save({ ...map, after })
    const points = saveHistory(storage, ws)
    const saved = definition.paths.map(read)
    const conflict = new RegExp('m1_1.jm2.*' + kind.toUpperCase() + ' ID 1')
    expect(() => restore(storage, ws, definition.id)).toThrow(conflict)
    expect(() => previewRestore(storage, ws, definition.id)).toThrow(conflict)
    expect(definition.paths.map(read)).toEqual(saved)
    expect(read(mapFile)).toBe(after)
    expect(saveHistory(storage, ws)).toEqual(points)
    restore(storage, ws, points[0].id)
    const [removed] = saveHistory(storage, ws)
    restore(storage, ws, definition.id)
    expect(read(file)).toBe(before)
    expect(() => restore(storage, ws, removed.id)).toThrow(conflict)
    expect(read(mapFile)).toBe(exampleMap)
  } finally {
    ws.index.close()
  }
})

it('rechecks new squares for dependencies and protects placements from reassigned IDs', () => {
  const { storage, ws, read, write } = f
  const file = 'pack/npc.pack'
  const before = read(file)
  const after = '0=replacement\r\n'
  backedSave(storage, ws, [{ file, before, after }], undefined, (finish) => {
    write(file, after)
    finish()
  })
  const [point] = saveHistory(storage, ws)
  previewRestore(storage, ws, point.id)
  write('maps/m5_5.jm2', exampleMap.replace('==== OBJ', '0 4 4: 0\r\n==== OBJ'))
  expect(() => restore(storage, ws, point.id)).toThrow(/m5_5.jm2.*NPC ID 0/)
  expect(read(file)).toBe(after)
})

it('will not bring back a spawn as a different NPC after the same numeric ID is reused', () => {
  const { storage, ws, root, read } = f
  const file = 'scripts/old.npc'
  const before = read(file)
  const definition = (symbol: string) => ({
    file,
    before,
    after: before + '[' + symbol + ']\n',
    allocate: { symbol, id: 1 },
  })
  ws.save(definition('first_npc'))
  const [first] = saveHistory(storage, ws)
  const after = exampleMap.replace('==== OBJ', '0 4 4: 1\r\n==== OBJ')
  ws.save({ ...map, after })
  restore(storage, ws, saveHistory(storage, ws)[0].id)
  const [spawn] = saveHistory(storage, ws)
  restore(storage, ws, first.id)
  const reopened = new Workspace(root, 289, storage)
  try {
    reopened.save(definition('replacement'))
    const points = saveHistory(storage, reopened)
    for (const action of [previewRestore, restore])
      expect(() => action(storage, reopened, spawn.id)).toThrow(/m1_1.jm2.*NPC ID 1.*first_npc/)
    expect(read(mapFile)).toBe(exampleMap)
    expect(saveHistory(storage, reopened)).toEqual(points)
    restore(storage, reopened, points[0].id)
    restore(storage, reopened, points[1].id)
    restore(storage, reopened, spawn.id)
    expect(read(mapFile)).toBe(after)
    expect(read('pack/npc.pack')).toContain('1=first_npc')
  } finally {
    reopened.index.close()
  }
})

it('opens older save databases and checks restored rows against the available IDs', () => {
  const { storage, ws, read, write } = f
  ws.save({ ...map, after: exampleMap.replace('0 2 2: 0\r\n', '') })
  const [point] = saveHistory(storage, ws)
  const db = new DatabaseSync(storage)
  try {
    db.exec('DROP TABLE removed_ids')
  } finally {
    db.close()
  }
  write('pack/loc.pack', '')
  expect(() => previewRestore(storage, ws, point.id)).toThrow(/m1_1.jm2.*LOC ID 0/)
  write('pack/loc.pack', '0=old\r\n')
  restore(storage, ws, point.id)
  expect(read(mapFile)).toBe(exampleMap)
})

it('does not require old symbols for an unrelated terrain restore', () => {
  const { storage, ws, read, write } = f
  ws.save(map)
  const [point] = saveHistory(storage, ws)
  write('pack/loc.pack', '0=renamed\r\n')
  restore(storage, ws, point.id)
  expect(read(mapFile)).toBe(exampleMap)
  expect(read('pack/loc.pack')).toBe('0=renamed\r\n')
})

it('allows a map repair but refuses to restore unreadable JM2 over it', () => {
  const { storage, ws, read, write } = f
  write(mapFile, 'partial')
  ws.save({ file: mapFile, before: 'partial', after: exampleMap })
  const [point] = saveHistory(storage, ws)
  expect(() => restore(storage, ws, point.id)).toThrow(/m1_1.jm2.*Unsupported map record/)
  expect(read(mapFile)).toBe(exampleMap)
})

it('rolls back a registration restore if a placement appears during the write', () => {
  const { storage, ws, read, write, full } = f
  const file = 'scripts/old.npc'
  const before = read(file)
  ws.save({ file, before, after: before + '[one]', allocate: { symbol: 'one', id: 1 } })
  const [point] = saveHistory(storage, ws)
  const saved = point.paths.map(read)
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
    rename(a, b)
    if (b === full('pack/npc.pack')) write(mapFile, exampleMap.replace('==== OBJ', '0 4 4: 1\r\n==== OBJ'))
  })
  expect(() => restore(storage, ws, point.id)).toThrow(/m1_1.jm2.*NPC ID 1/)
  expect(point.paths.map(read)).toEqual(saved)
  expect(saveHistory(storage, ws)[0].state).toBe('failed')
  expect(ws.region('m1_1').m1_1.spawns[0].id).toBe(1)
})

it('rolls back a map and its linked edits if a pack reassigns an ID during save', () => {
  const { storage, ws, read, write, full } = f
  const pack = 'pack/npc.pack'
  const after = exampleMap.replace('==== OBJ', '0 4 4: 0\r\n==== OBJ')
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
    rename(a, b)
    if (b === full(mapFile)) write(pack, '0=replacement\n')
  })
  expect(() => ws.save([script, { ...map, after }])).toThrow(/npc.pack changed/)
  expect(read(mapFile)).toBe(exampleMap)
  expect(read(script.file)).toBe(script.before)
  expect(read(pack)).toBe('0=replacement\n')
  expect(saveHistory(storage, ws)[0].state).toBe('failed')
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

it('keeps all 20 steps reachable when undoing and redoing a full save history', () => {
  const { storage, ws, read } = f
  const versions = [script.before]
  for (let i = 1; i <= 20; i++) {
    const after = '// Change ' + i
    ws.save({ file: script.file, before: versions[i - 1], after })
    versions.push(after)
  }
  for (const expected of [versions.slice(0, -1).reverse(), versions.slice(1)]) {
    const points = saveHistory(storage, ws)
    expect(points).toHaveLength(20)
    for (const [i, point] of points.entries()) {
      restore(storage, ws, point.id)
      expect(read(script.file)).toBe(expected[i])
    }
  }
  expect(saveHistory(storage, ws)).toHaveLength(20)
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

it('reads large import diffs on demand but rechecks every path for the actual restore', () => {
  const { ws, storage, write, full } = f
  const changes = Array.from({ length: 22 }, (_, i) => ({
    file: 'scripts/new' + i + '.obj',
    before: null,
    after: Buffer.from('[item_' + i + ']\n'),
  }))
  publish(storage, ws, changes)
  const [batch] = saveHistory(storage, ws)
  const preview = previewRestore(storage, ws, batch.id)
  expect(preview.files.length).toBe(22)
  expect(preview.patches).toEqual([])
  expect(previewRestore(storage, ws, batch.id, changes[9].file).patches).toEqual([
    { file: changes[9].file, before: '[item_9]\n', after: '' },
  ])
  expect(() => previewRestore(storage, ws, batch.id, 'scripts/old.rs2')).toThrow(/unavailable/)
  write(changes[5].file, 'changed')
  expect(() => restore(storage, ws, batch.id)).toThrow(/changed outside/)
  expect(fs.existsSync(full(changes[9].file))).toBe(true)
  write(changes[5].file, changes[5].after)
  restore(storage, ws, batch.id)
  for (const c of changes) expect(fs.existsSync(full(c.file))).toBe(false)
})
