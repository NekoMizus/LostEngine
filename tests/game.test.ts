import { afterEach, expect, test } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { exportGame, reviewGame } from '../packages/packer/game.ts'
import { clientFiles, operatorFiles, packedFiles, verifyGame } from '../packages/packer/inventory.ts'
const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
})

function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'game-'))
  folders.push(tmp)
  const build = path.join(tmp, 'build')
  const target = path.join(tmp, 'export')
  const dist = path.join(tmp, 'dist')
  const write = (file: string, content = 'bytes') => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  for (const file of [
    ...packedFiles,
    'data/raw/wordenc',
    'data/players/main/test.sav',
    'data/pack/.build/state',
    'data/config/private.pem',
    'build.log',
    'content/scripts/login.rs2',
    'data/pack/server/secret.dat',
  ])
    write(path.join(build, file))
  write(path.join(build, 'content/maps/multiway.csv'), '// secret\n0_50_50_0_8\n')
  const runtime = [
    'dist/runtime/engine/World.js',
    'dist/runtime/web.js',
    'dist/start.mjs',
    'dist/START.txt',
    'LICENSE',
    'THIRD_PARTY_NOTICES.txt',
  ]
  for (const file of runtime) write(path.join(tmp, file))
  write(path.join(dist, 'game-files.json'), JSON.stringify(runtime))
  return { tmp, build, target, dist, write, review: reviewGame(build, dist) }
}

test('Local game includes only reviewed data, runtime, launch instructions and notices', () => {
  const { build, target, review } = fixture()
  expect(() => exportGame(review, path.join(build, 'export'), [build])).toThrow(/outside/)
  expect(exportGame(review, target, [build])).toBe(target)
  expect(verifyGame(target)).toEqual(review.manifest)
  const files = fs.readdirSync(target, { recursive: true }).map(String)
  expect(files.join(' ')).not.toMatch(/\.sav|\.pem|\.log|secret|\.rs2|\.build|content/)
  expect(fs.readFileSync(path.join(target, 'data/zones/maps/multiway.csv'), 'utf8')).toBe('0_50_50_0_8\n')
  expect(() => exportGame(review, target, [build])).toThrow(/already exists/)
  const file = path.join(target, 'manifest.json')
  fs.writeFileSync(file, JSON.stringify({ ...review.manifest, revision: 291 }))
  expect(() => verifyGame(target)).toThrow(/Invalid/)
})

test('Changed or linked files abort the export without leaving a partial folder', () => {
  const { build, target, dist, review } = fixture()
  const maps = path.join(build, 'data/pack/server/maps')
  fs.writeFileSync(maps, 'other')
  expect(() => exportGame(review, target, [build])).toThrow(/checksum/)
  expect(fs.existsSync(target)).toBe(false)
  fs.unlinkSync(maps)
  fs.symlinkSync(path.join(build, 'build.log'), maps)
  expect(() => reviewGame(build, dist)).toThrow(/linked/)
})

test('A stray credential or editor file in the build list cannot enter a game', () => {
  const { dist, build } = fixture()
  fs.writeFileSync(
    path.join(dist, 'game-files.json'),
    JSON.stringify(['.ai/LostCity/Engine/data/config/private.pem']),
  )
  expect(() => reviewGame(build, dist)).toThrow(/Unexpected runtime file/)
})

test('Operator files must be present and have a compatible key', () => {
  const { tmp, write } = fixture()
  for (const file of clientFiles) write(path.join(tmp, file))
  expect(() => operatorFiles(tmp)).toThrow(/private.pem/)
  write(path.join(tmp, 'data/config/private.pem'), 'not a key')
  expect(() => operatorFiles(tmp)).toThrow(/matching private key/)
})
