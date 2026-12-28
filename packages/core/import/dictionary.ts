import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { check, jagHash } from '../../cache/checks.ts'
import { fingerprint } from '../backups.ts'
import { filePath, readAsset, readText, walk } from '../files.ts'
import { detect } from '../../revisions/detect.ts'
import { packIds } from './content.ts'
import { categories, type AssetKind, type Alias } from './api.ts'

const gamevals: Record<string, AssetKind> = {
  AnimationID: 'seq',
  ItemID: 'obj',
  NpcID: 'npc',
  ObjectID: 'loc',
  ObjectID1: 'loc',
  InterfaceID: 'interface',
  InventoryID: 'inv',
  SpotanimID: 'spotanim',
  SpriteID: 'sprite',
  VarPlayerID: 'varp',
  VarbitID: 'varbit',
}
function valid(name: string) {
  return name.trim().length > 0 && name.length <= 192 && !/[\x00-\x1f\x7f]/.test(name)
}

export type Identity = {
  kind: AssetKind
  id: string
  digest?: string
  archive?: number
  groupHash?: number
  fileHash?: number
  symbol?: string
  title?: string
}

// A lookup key contains the nature of the evidence. A matching ID in a
// different revision must never masquerade as a matching payload.
export class Dictionary {
  private db: DatabaseSync
  private index = new Map<string, Alias[]>()
  constructor(file: string, folder: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`CREATE TABLE IF NOT EXISTS names (
      lookup TEXT NOT NULL, name TEXT NOT NULL, source TEXT NOT NULL, confidence TEXT NOT NULL,
      PRIMARY KEY(lookup,name,source)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS version (digest TEXT NOT NULL) STRICT;`)
    const table = (name: string) => fs.readFileSync(path.join(folder, name), 'utf8').replaceAll('\r\n', '\n')
    const js = table('js5.tsv')
    const models = table('377.tsv')
    const digest = fingerprint(js + models)
    if (!this.db.prepare('SELECT 1 FROM version WHERE digest=?').get(digest)) {
      this.transaction((add) => {
        this.db.exec(
          "DELETE FROM names WHERE source IN ('Joshua-F','RuneStar','Lost City 377');DELETE FROM version",
        )
        for (const line of js.trimEnd().split('\n')) {
          const [archive, scope, hash, name, source] = line.split('\t')
          add(scope + ':' + archive + ':' + hash, name, source, 'High')
        }
        for (const line of models.trimEnd().split('\n')) {
          const [id, name, hash] = line.split('\t')
          add('exact:model:' + hash, name, 'Lost City 377', 'Exact')
          add('id:377:model:' + id, name, 'Lost City 377', 'Suggested')
        }
        this.db.prepare('INSERT INTO version VALUES(?)').run(digest)
      })
    } else this.refresh()
  }
  close() {
    this.db.close()
  }
  private refresh() {
    this.index.clear()
    for (const row of this.db.prepare('SELECT * FROM names ORDER BY lookup,source,name').iterate()) {
      const key = String(row.lookup),
        list = this.index.get(key) ?? []
      if (list.length < 32)
        list.push({
          name: String(row.name),
          source: String(row.source),
          confidence: row.confidence as Alias['confidence'],
        })
      this.index.set(key, list)
    }
  }
  private transaction(
    run: (add: (key: string, name: string, source: string, confidence: Alias['confidence']) => void) => void,
  ) {
    const insert = this.db.prepare('INSERT OR IGNORE INTO names VALUES(?,?,?,?)')
    let count = 0
    this.db.exec('BEGIN IMMEDIATE')
    try {
      run((key, name, source, confidence) => {
        check(valid(name), 'Invalid dictionary name')
        check(++count <= 500000, 'Too many names in dictionary')
        insert.run(key, name, source, confidence)
      })
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    this.refresh()
    return count
  }
  install(file: string, profile: string) {
    const stat = fs.lstatSync(file)
    check(fs.realpathSync(file) === file, 'Choose an unlinked dictionary.')
    return this.transaction((add) => {
      if (stat.isDirectory()) {
        const rev = fs.existsSync(path.join(file, 'pack/model.pack')) ? String(detect(file)) : profile
        const source = 'Reference · ' + path.basename(file) + ' · ' + rev
        for (const kind of Object.keys(categories)) {
          const rel = 'pack/' + kind + '.pack'
          if (fs.existsSync(path.join(file, rel)))
            for (const [name, id] of packIds(readText(file, rel), kind)) {
              add('id:' + rev + ':' + kind + ':' + id, name, source, 'Suggested')
            }
        }
        let count = 0
        for (const rel of walk(file, 'models')) {
          if (!rel.endsWith('.ob2')) continue
          const name = path.basename(rel, '.ob2')
          const hash = fingerprint(readAsset(filePath(file, rel)))
          add('exact:model:' + hash, name, source, 'Exact')
          count++
        }
        check(count > 0, 'No reference models found in this Content folder.')
        return
      }
      check(stat.isFile() && stat.size <= 16 * 1024 ** 2, 'Choose a dictionary up to 16 MiB.')
      const name = path.basename(file),
        source = 'Local · ' + name
      const text = fs.readFileSync(file, 'utf8')
      let found = 0
      if (name.endsWith('.java')) {
        const kind = gamevals[path.basename(name, '.java')]
        check(kind, 'Choose a RuneLite gameval class such as AnimationID.java.')
        for (const [, symbol, id] of text.matchAll(/^\s*public static final int (\w+)\s*=\s*(\d+);/gm)) {
          add('id:os:' + kind + ':' + id, symbol.toLowerCase(), source, 'Suggested')
          found++
        }
      } else if (name.endsWith('.pack')) {
        const kind = path.basename(name, '.pack')
        check(Object.hasOwn(categories, kind), 'Unsupported asset pack.')
        for (const [symbol, id] of packIds(text, kind)) {
          add('id:' + profile + ':' + kind + ':' + id, symbol, source, 'Suggested')
          found++
        }
      } else
        for (const line of text.split(/\r?\n/)) {
          if (!line.trim() || line.startsWith('#')) continue
          const [a, b, c, d, ...names] = line.split('\t')
          if (Object.hasOwn(categories, b) && c && d) {
            add('id:' + a + ':' + b + ':' + c, d, source, 'Suggested')
            found++
          } else if (/^\d+$/.test(a) && /^\d+$/.test(b) && /^-?\d+$/.test(c) && /^-?\d+$/.test(d)) {
            for (const alias of names)
              if (alias.trim()) {
                add((c === '-1' ? 'group:' : 'file:') + a + ':' + (+d | 0), alias.trim(), source, 'High')
                found++
              }
          } else if (/^-?\d+$/.test(a) && b && !c) {
            add('any:' + (+a | 0), b, source, 'Suggested')
            found++
          } else throw Error('Expected RuneStar TSV or revision, kind, ID and name separated by tabs.')
        }
      check(found, 'No names found in this dictionary.')
    })
  }
  legacyGraphics() {
    const names = new Map<number, string>()
    for (const [key, list] of this.index)
      if (key.startsWith('group:8:')) {
        for (const { name } of list) {
          const base = name.split(',')[0]
          if (!/^[\w-]+$/.test(base)) continue
          const hash = jagHash(base + '.dat')
          names.set(hash, names.has(hash) && names.get(hash) !== base ? '' : base)
        }
      }
    return names
  }
  private manual(profile: string, row: Identity) {
    return ['manual', profile, row.kind, row.id, row.digest ?? ''].join(':')
  }
  identify(profile: string, row: Identity, name: string) {
    const key = this.manual(profile, row)
    this.transaction((add) => {
      this.db.prepare('DELETE FROM names WHERE lookup=?').run(key)
      if (name.trim()) add(key, name.trim(), 'Manual', 'Confirmed')
    })
  }
  aliases(profile: string, row: Identity) {
    const result: Alias[] = []
    const append = (key: string) => {
      const matches = this.index.get(key)
      if (!matches) return
      for (const entry of matches)
        if (!result.some((e) => e.name === entry.name)) {
          const collision = matches.some((other) => other.name !== entry.name)
          result.push(
            collision && entry.confidence !== 'Confirmed' ? { ...entry, confidence: 'Suggested' } : entry,
          )
        }
    }
    append(this.manual(profile, row))
    if (row.symbol && row.symbol !== result[0]?.name)
      result.push({ name: row.symbol, source: 'Content symbol', confidence: 'Confirmed' })
    if (row.title && !result.some((e) => e.name === row.title))
      result.push({ name: row.title, source: 'Definition', confidence: 'High' })
    if (row.digest) append('exact:' + row.kind + ':' + row.digest)
    if (row.groupHash) append('group:' + row.archive + ':' + row.groupHash)
    if (row.fileHash) append('file:' + row.archive + ':' + row.fileHash)
    if (row.groupHash) append('any:' + row.groupHash)
    if (row.fileHash) append('any:' + row.fileHash)
    append('id:' + profile + ':' + row.kind + ':' + row.id)
    if (profile.startsWith('os')) append('id:os:' + row.kind + ':' + row.id)
    return result
  }
}
