import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Project } from './api.ts'
import { validateDesign, type Library, type PrefabChange } from './prefabs.ts'

function encode(change: Extract<PrefabChange, { kind: 'create' }>) {
  const text = JSON.stringify(change.design)
  if (!text || Buffer.byteLength(text) > 16 * 1024 * 1024) throw Error('Invalid or oversized prefab')
  validateDesign(JSON.parse(text))
  return text
}

// Open on demand so a broken library cannot prevent loading or saving Content.
export function prefabLibrary(
  file: string,
  project: Pick<Project, 'root' | 'revision'>,
  change?: PrefabChange,
): Library {
  const scope = [project.root, project.revision] as const
  const db = new DatabaseSync(file)
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS prefabs (
      root TEXT NOT NULL, revision REAL NOT NULL, id TEXT NOT NULL,
      name TEXT NOT NULL, folded TEXT NOT NULL, design TEXT NOT NULL,
      PRIMARY KEY (root,revision,id), UNIQUE (root,revision,folded)
    ) STRICT`)
    const where = ' WHERE root=? AND revision=?'
    if (change) {
      db.exec('BEGIN IMMEDIATE')
      if (change.kind !== 'create' && typeof change.id !== 'string') throw Error('Invalid prefab ID')
      if (change.kind === 'delete') {
        if (!db.prepare('DELETE FROM prefabs' + where + ' AND id=?').run(...scope, change.id).changes)
          throw Error('Prefab no longer exists')
      } else {
        const name = typeof change.name === 'string' ? change.name.trim() : ''
        if (!name || name.length > 80 || /[\r\n\0]/.test(name))
          throw Error('Enter a name of 1–80 characters.')
        const folded = name.toLowerCase()
        const existing = db.prepare('SELECT id FROM prefabs' + where + ' AND folded=?').get(...scope, folded)
        if (existing && !(change.kind === 'rename' && existing.id === change.id))
          throw Error('A prefab with this name already exists.')
        if (change.kind === 'rename') {
          if (
            !db
              .prepare('UPDATE prefabs SET name=?, folded=?' + where + ' AND id=?')
              .run(name, folded, ...scope, change.id).changes
          )
            throw Error('Prefab no longer exists')
        } else {
          let design: string
          if (change.kind === 'create') design = encode(change)
          else if (change.kind === 'duplicate') {
            const original = db
              .prepare('SELECT design FROM prefabs' + where + ' AND id=?')
              .get(...scope, change.id)
            if (!original) throw Error('Prefab no longer exists')
            design = String(original.design)
            validateDesign(JSON.parse(design))
          } else throw Error('Invalid prefab action')
          db.prepare('INSERT INTO prefabs VALUES (?,?,?,?,?,?)').run(
            ...scope,
            randomUUID(),
            name,
            folded,
            design,
          )
        }
      }
    }
    const result: Library = { entries: [], warnings: [] }
    for (const row of db
      .prepare('SELECT id,name,design FROM prefabs' + where + ' ORDER BY folded')
      .iterate(...scope)) {
      const name = String(row.name)
      try {
        const design = JSON.parse(String(row.design))
        validateDesign(design)
        result.entries.push({ id: String(row.id), name, design })
      } catch (e) {
        result.warnings.push(
          'Skipped ' + name + ' — ' + (e instanceof SyntaxError ? 'Unreadable prefab' : (e as Error).message),
        )
      }
    }
    if (change) db.exec('COMMIT')
    return result
  } finally {
    db.close()
  }
}
