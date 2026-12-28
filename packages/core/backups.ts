import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { filePath, readText, withStagedFile, type BinaryPatch } from './files.ts'
import { idMap, mapNames, parseIds } from '../packer/build.ts'
import { origin, type Ids } from '../formats/map.ts'
import { mapCodec } from '../revisions/index.ts'
import type { Patch } from './api.ts'

export type SavePoint = {
  id: number
  time: number
  state: 'pending' | 'failed' | 'saved'
  paths: string[]
  restored?: number
}
export type RestoreReview = {
  patches: Patch[]
  files: { file: string; from: number | null; to: number | null; binary: boolean }[]
}
type Binding = { kind: keyof Ids; id: number; symbol: string }
export type Change = { file: string; before: Buffer | null; after: Buffer | null; bindings?: Binding[] }
type Project = { root: string; revision: number }
const mapFile = /^maps\/m\d+_\d+\.jm2$/
const kinds = ['loc', 'npc', 'obj'] as const
const limit = 16 * 1024 * 1024
const scope = 'root=? AND revision=?'

export function fingerprint(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

function matches(a: Buffer | null, b: Buffer | null) {
  return a === null ? b === null : b !== null && a.equals(b)
}

// Even paths read back from editor storage must stay inside the original source roots.
function target(root: string, file: string) {
  if (
    (!/^(?:scripts|pack|maps|models|textures|sprites|synth|songs|jingles|fonts|title)\//.test(file) &&
      file !== 'binary/title.jpg') ||
    file.split('/').some((part) => !part || /[\\:\0]|[. ]$/.test(part))
  )
    throw Error('Invalid backup path.')
  const full = path.join(root, file)
  if (fs.realpathSync(path.dirname(full)) !== path.dirname(full)) throw Error('Linked backup path.')
  return full
}
function current(root: string, file: string) {
  const name = target(root, file)
  const stat = fs.lstatSync(name, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size > limit) throw Error('Cannot back up ' + file)
  return fs.readFileSync(filePath(root, file))
}
function check(root: string, file: string, expected: Buffer | null) {
  if (!matches(current(root, file), expected)) throw Error(file + ' changed outside LostEngine.')
}

function replace(root: string, { file, before, after }: Change) {
  const full = target(root, file)
  check(root, file, before)
  if (after === null) {
    fs.unlinkSync(full)
    return
  }
  withStagedFile(
    full,
    after,
    (tmp) => {
      check(root, file, before)
      if (before === null) fs.linkSync(tmp, full)
      else fs.renameSync(tmp, full)
    },
    before === null ? undefined : fs.statSync(full).mode,
  )
}

function database<T>(file: string, run: (db: DatabaseSync) => T) {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file)
    db.exec(`PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT, root TEXT NOT NULL, revision REAL NOT NULL,
        time INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','failed','saved')),
        restored INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS project_batches ON batches(root,revision,state,id);
      CREATE TABLE IF NOT EXISTS originals (
        batch INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
        file TEXT NOT NULL, bytes BLOB, digest TEXT, expected TEXT, PRIMARY KEY(batch,file)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS removed_ids (
        batch INTEGER NOT NULL, file TEXT NOT NULL, kind TEXT NOT NULL, id INTEGER NOT NULL, symbol TEXT NOT NULL,
        PRIMARY KEY(batch,file,kind,id),
        FOREIGN KEY(batch,file) REFERENCES originals(batch,file) ON DELETE CASCADE
      ) STRICT;`)
  } catch (e) {
    db?.close()
    throw Error('Could not open the backup database. ' + (e as Error).message)
  }
  try {
    return run(db)
  } finally {
    db.close()
  }
}

export function saveHistory(storage: string, { root, revision }: Project) {
  return database(storage, (db) => {
    const points = new Map<number, SavePoint>()
    for (const row of db
      .prepare(
        `SELECT id,time,state,restored,file FROM batches
      JOIN originals ON batch=id WHERE ${scope} ORDER BY id DESC,file`,
      )
      .iterate(root, revision)) {
      const id = Number(row.id)
      if (!points.has(id))
        points.set(id, {
          id,
          time: Number(row.time),
          state: row.state as SavePoint['state'],
          paths: [],
          ...(row.restored !== null && { restored: Number(row.restored) }),
        })
      points.get(id)!.paths.push(String(row.file))
    }
    return [...points.values()]
  })
}

function emptyIds(): Ids {
  return { loc: new Set(), npc: new Set(), obj: new Set() }
}

// Once the last use of an ID disappears from a map it can be freed and reused.
// Record its symbol when saving or restoring so the inverse operation is safe.
function recordRemovedIds(db: DatabaseSync, batch: number, project: Project, changes: Change[]) {
  const insert = db.prepare('INSERT INTO removed_ids VALUES(?,?,?,?,?)')
  const names = new Map<keyof Ids, Map<number, string>>()
  function used(text: Buffer | null): Ids {
    const ids = emptyIds()
    if (!text) return ids
    const square = mapCodec(project.revision).parse(text.toString())
    for (const row of square.locs) ids.loc.add(row.id)
    for (const row of square.spawns) ids[row.type === 'NPC' ? 'npc' : 'obj'].add(row.id)
    return ids
  }
  for (const { file, before, after } of changes) {
    if (!before || !mapFile.test(file)) continue
    let old
    try {
      old = used(before)
    } catch {
      // A repair may replace an unreadable source. Its exact bytes remain in
      // originals, and restore must still parse them before writing anything.
      continue
    }
    const next = used(after)
    for (const kind of kinds) {
      for (const id of old[kind]) {
        if (next[kind].has(id)) continue
        if (!names.has(kind))
          names.set(kind, new Map([...idMap(project.root, kind)].map(([symbol, value]) => [value, symbol])))
        const symbol = names.get(kind)!.get(id)
        if (symbol) insert.run(batch, file, kind, id, symbol)
      }
    }
  }
}

// Commit the complete snapshot before the first Content write. A process interrupted
// between the two database transactions leaves a visible, non-restorable pending batch.
function journal(
  storage: string,
  project: Project,
  changes: Change[],
  write: (finish: () => void) => void,
  restored?: number,
) {
  const { root, revision } = project
  database(storage, (db) => {
    let id: number
    try {
      db.exec('BEGIN IMMEDIATE')
      id = Number(
        db
          .prepare("INSERT INTO batches(root,revision,time,state,restored) VALUES(?,?,?,'pending',?)")
          .run(root, revision, Date.now(), restored ?? null).lastInsertRowid,
      )
      const insert = db.prepare('INSERT INTO originals VALUES(?,?,?,?,?)')
      for (const { file, before, after } of changes) {
        check(root, file, before)
        if ((after?.length ?? 0) > limit) throw Error('File too large.')
        insert.run(id, file, before, before && fingerprint(before), after && fingerprint(after))
      }
      recordRemovedIds(db, id, project, changes)
      db.exec('COMMIT')
    } catch (e) {
      throw Error('Backup failed before saving. ' + (e as Error).message)
    }
    try {
      write(() => {
        for (const { file, after } of changes) check(root, file, after)
        db.exec('BEGIN IMMEDIATE')
        if (!db.prepare("UPDATE batches SET state='saved' WHERE id=? AND state='pending'").run(id).changes)
          throw Error('Backup interrupted.')
        // An inverse already backs up the step just restored. Retire reversed
        // entries first so working backwards cannot evict the next needed save.
        db.prepare(
          `WITH saved AS (SELECT id,restored FROM batches WHERE ${scope} AND state='saved')
          DELETE FROM batches WHERE id IN (
            SELECT id FROM saved
            ORDER BY id IN (SELECT restored FROM saved WHERE restored IS NOT NULL), id DESC
            LIMIT -1 OFFSET 20
          )`,
        ).run(root, revision)
        db.exec('COMMIT')
      })
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK')
      db.prepare("UPDATE batches SET state='failed' WHERE id=?").run(id)
      throw e
    }
  })
}

export function backedSave(
  storage: string | undefined,
  project: Project,
  patches: Patch[],
  asset: BinaryPatch | undefined,
  write: (finish: () => void) => void,
) {
  if (!storage) return write(() => {})
  const changes: Change[] = patches.map(({ file, create, before, after }) => ({
    file,
    before: create ? null : Buffer.from(before),
    after: Buffer.from(after),
  }))
  if (asset)
    changes.push({
      file: asset.file,
      before: asset.before ? Buffer.from(asset.before) : null,
      after: Buffer.from(asset.after),
    })
  // An accepted incoming tile still participates in the optimistic checks, but
  // an unchanged file must not block a later restore of the actual edits.
  const changed = changes.filter((c) => !matches(c.before, c.after))
  if (!changed.length) return write(() => {})
  journal(storage, project, changed, write)
}

// Validate the world that would remain after the entire batch. A map saved
// separately can depend on a registration without changing its pack file.
function checkRestoreMaps({ root, revision }: Project, changes: Change[]) {
  const maps = changes.filter((c) => mapFile.test(c.file))
  const files = new Map(changes.map((c) => [c.file, c]))
  if (!maps.length && !kinds.some((kind) => files.has('pack/' + kind + '.pack'))) return
  const codec = mapCodec(revision)
  const ids = emptyIds()
  const removed = emptyIds()
  for (const kind of kinds) {
    const pack = files.get('pack/' + kind + '.pack')
    const next = pack ? parseIds(pack.after?.toString() ?? '', kind) : idMap(root, kind)
    for (const map of maps) {
      const conflict = map.bindings?.find((b) => b.kind === kind && next.get(b.symbol) !== b.id)
      if (conflict)
        throw Error(
          `${map.file} needs ${kind.toUpperCase()} ID ${conflict.id} for ${conflict.symbol}. ` +
            'Restore that registration before restoring this map.',
        )
    }
    ids[kind] = new Set(next.values())
    if (!pack) continue
    for (const [name, id] of parseIds(pack.before?.toString() ?? '', kind))
      if (next.get(name) !== id) removed[kind].add(id)
  }
  for (const { file, after } of maps) {
    if (!after) continue
    try {
      codec.parse(after.toString(), ids)
    } catch (e) {
      throw Error(
        file + ' — ' + (e as Error).message + '. Check the map and its ID registrations before restoring.',
      )
    }
  }
  const candidates = kinds.flatMap((kind) => [...removed[kind]].map(String))
  if (!candidates.length) return
  for (const name of mapNames(root)) {
    const file = 'maps/' + name + '.jm2'
    if (files.has(file)) continue
    const text = readText(root, file)
    // Skip most squares without parsing terrain. Padded IDs still contain the digits.
    if (candidates.length < 32 && !candidates.some((id) => text.includes(id))) continue
    let square
    try {
      square = codec.parse(text)
    } catch (e) {
      throw Error('Cannot check ' + file + ' before restoring. ' + (e as Error).message)
    }
    const row =
      square.locs.find((p) => removed.loc.has(p.id)) ??
      square.spawns.find((p) => (p.type === 'NPC' ? removed.npc : removed.obj).has(p.id))
    if (row) {
      const kind = 'type' in row ? row.type : 'LOC'
      const base = origin(name)
      throw Error(
        `${file} line ${row.line} still uses ${kind} ID ${row.id} at ${base.x + row.x}, ${base.z + row.z} on plane ${row.level}. ` +
          'Remove or replace the placement, or restore the newer map save first.',
      )
    }
  }
}

function reverse(storage: string, { root, revision }: Project, id: number, previewFile?: string) {
  return database(storage, (db) => {
    const changes: Change[] = []
    const bindings = db.prepare('SELECT kind,id,symbol FROM removed_ids WHERE batch=? AND file=?')
    const rows = db.prepare(`SELECT file,bytes,digest,expected FROM batches JOIN originals ON batch=id
      WHERE ${scope} AND id=? AND state='saved' ${previewFile === undefined ? '' : 'AND file=?'}
      ORDER BY originals.rowid DESC`)
    for (const row of rows.iterate(root, revision, id, ...(previewFile === undefined ? [] : [previewFile]))) {
      const file = String(row.file)
      const before = current(root, file)
      if ((before && fingerprint(before)) !== row.expected)
        throw Error(file + ' changed outside this save. Restore cancelled.')
      const after = row.bytes === null ? null : Buffer.from(row.bytes as Uint8Array)
      if ((after && fingerprint(after)) !== row.digest || (!before && !after))
        throw Error('Damaged backup for ' + file)
      const change: Change = { file, before, after }
      if (after && mapFile.test(file)) change.bindings = bindings.all(id, file) as Binding[]
      changes.push(change)
    }
    if (!changes.length) throw Error('Restore point unavailable for this project and revision.')
    if (previewFile === undefined) checkRestoreMaps({ root, revision }, changes)
    return changes
  })
}

export function previewRestore(
  storage: string,
  project: Project,
  id: number,
  previewFile?: string,
): RestoreReview {
  const patches: Patch[] = []
  // Large imports can touch tens of thousands of files. Validate the whole
  // batch up front, then return text on demand for one journaled path.
  const changes = reverse(storage, project, id, previewFile)
  const files = changes.map(({ file, before, after }) => {
    const binary = !/^(scripts|maps|pack)\/|\.opt$/.test(file)
    if (!binary && changes.length <= 20 && (before?.length ?? 0) + (after?.length ?? 0) <= 512 * 1024)
      patches.push({ file, before: before?.toString() ?? '', after: after?.toString() ?? '' })
    return { file, binary, from: before?.length ?? null, to: after?.length ?? null }
  })
  return { patches, files }
}

export function restore(storage: string, project: Project, id: number) {
  publish(storage, project, reverse(storage, project, id), id)
}

// Publish a worker-generated batch only after its originals are committed.
// Import and restore use the same stale-file guards and reverse-order rollback.
export function publish(storage: string, project: Project, changes: Change[], id?: number) {
  if (!changes.length) throw Error('There are no changes to save.')
  journal(
    storage,
    project,
    changes,
    (finish) => {
      const written: Change[] = []
      try {
        for (const change of changes) {
          replace(project.root, change)
          written.push(change)
        }
        // A separately saved map or pack could have changed during publication.
        checkRestoreMaps(project, changes)
        finish()
      } catch (e) {
        const failed: string[] = []
        for (const { file, before, after } of written.reverse()) {
          try {
            replace(project.root, { file, before: after, after: before })
          } catch {
            failed.push(file)
          }
        }
        if (failed.length) throw Error((id ? 'Restore' : 'Import') + ' failed. Check ' + failed.join(', '))
        throw e
      }
    },
    id,
  )
}
