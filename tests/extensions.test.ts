import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { editExtension, extensions, installExtension, inspector } from '../packages/core/extensions.ts'
import { projectFixture } from './team-fixture.ts'

const example = path.resolve('examples/extensions/npc-stats.json')
const manifest = JSON.parse(fs.readFileSync(example, 'utf8'))
let f: ReturnType<typeof projectFixture>, folder: string
beforeEach(() => {
  f = projectFixture()
  folder = path.join(f.tmp, 'extensions')
})
afterEach(() => f.close())

it('installs a private copy, persists toggles, skips corrupt entries and removes layouts', () => {
  const file = path.join(f.tmp, 'layout.json')
  fs.copyFileSync(example, file)
  const { id } = manifest
  const list = installExtension(folder, file, 289)
  expect(list.entries).toEqual([{ manifest, enabled: true }])
  expect(() => installExtension(folder, file, 289)).toThrow(/already/)
  fs.unlinkSync(file)
  editExtension(folder, { kind: 'disable', id })
  expect(extensions(folder).entries[0].enabled).toBe(false)
  expect(editExtension(folder, { kind: 'enable', id })).toEqual(list)
  fs.writeFileSync(path.join(folder, 'other.json'), 'bad')
  expect(extensions(folder).entries).toEqual(list.entries)
  expect(extensions(folder).warnings).toHaveLength(1)
  expect(editExtension(folder, { kind: 'remove', id }).entries).toEqual([])
  expect(fs.readdirSync(folder)).toEqual(['other.json'])
})

it('rejects unknown controls, injected properties, traversal, incompatible versions, invalid and oversized files', () => {
  const group = manifest.groups[0]
  const invalid = [
    null,
    [],
    { ...manifest, id: '../evil' },
    { ...manifest, version: 2 },
    { ...manifest, revisions: [500] },
    { ...manifest, target: 'loc' },
    { ...manifest, script: 'alert(1)' },
    { ...manifest, groups: [group, group] },
    { ...manifest, groups: [{ ...group, fields: [{ name: 'attack', control: 'html' }] }] },
  ]
  for (const value of invalid) expect(() => inspector(value)).toThrow()
  expect(() => installExtension(folder, example, 245.2)).toThrow(/incompatible/)
  for (const text of ['{', ' '.repeat(65537)]) {
    f.write('file.json', text)
    expect(() => installExtension(folder, f.full('file.json'), 289)).toThrow(/JSON/)
  }
  expect(() => editExtension(folder, { kind: 'remove', id: '../Content/file' })).toThrow(/ID/)
  expect(extensions(folder).entries).toEqual([])
})
