import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { filePath, withStagedFile, type BinaryPatch } from './files.ts'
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
type Change = { file: string; before: Buffer | null; after: Buffer | null }
type Project = { root: string; revision: number }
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
    !/^(?:scripts|pack|maps|models|textures|sprites|synth|songs|jingles)\//.test(file) ||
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

// Commit the complete snapshot before the first Content write. A process interrupted
// between the two database transactions leaves a visible, non-restorable pending batch.
function journal(
  storage: string,
  { root, revision }: Project,
  changes: Change[],
  write: (finish: () => void) => void,
  restored?: number,
) {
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
        db.prepare(
          `DELETE FROM batches WHERE id IN (
          SELECT id FROM batches WHERE ${scope} AND state='saved' ORDER BY id DESC LIMIT -1 OFFSET 20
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

function reverse(storage: string, { root, revision }: Project, id: number) {
  return database(storage, (db) => {
    const changes: Change[] = []
    const rows = db.prepare(`SELECT file,bytes,digest,expected FROM batches JOIN originals ON batch=id
      WHERE ${scope} AND id=? AND state='saved' ORDER BY originals.rowid DESC`)
    for (const row of rows.iterate(root, revision, id)) {
      const file = String(row.file)
      const before = current(root, file)
      if ((before && fingerprint(before)) !== row.expected)
        throw Error(file + ' changed outside this save. Restore cancelled.')
      const after = row.bytes === null ? null : Buffer.from(row.bytes as Uint8Array)
      if ((after && fingerprint(after)) !== row.digest || (!before && !after))
        throw Error('Damaged backup for ' + file)
      changes.push({ file, before, after })
    }
    if (!changes.length) throw Error('Restore point unavailable for this project and revision.')
    return changes
  })
}

export function previewRestore(storage: string, project: Project, id: number): RestoreReview {
  const patches: Patch[] = []
  const files = reverse(storage, project, id).map(({ file, before, after }) => {
    const binary = !/^(scripts|maps|pack)\//.test(file)
    if (!binary) patches.push({ file, before: before?.toString() ?? '', after: after?.toString() ?? '' })
    return { file, binary, from: before?.length ?? null, to: after?.length ?? null }
  })
  return { patches, files }
}

export function restore(storage: string, project: Project, id: number) {
  const changes = reverse(storage, project, id)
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
        if (failed.length) throw Error('Restore failed. Check ' + failed.join(', '))
        throw e
      }
    },
    id,
  )
}
