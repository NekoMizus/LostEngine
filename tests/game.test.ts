import { unlockTestReleases } from './release-fixture.ts'
import { generateKeyPairSync } from 'node:crypto'
import { previewRelease, stageRelease, switchRelease } from '../packages/packer/releases.ts'
import { readActive, releasePath, serviceLock } from '../packages/packer/managed.ts'
import { afterEach, expect, test, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { exportGame, reviewGame } from '../packages/packer/game.ts'
import { clientFiles, operatorFiles, packedFiles, verifyGame } from '../packages/packer/inventory.ts'
const folders: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const folder of folders.splice(0)) {
    unlockTestReleases(path.join(folder, 'releases'))
    fs.rmSync(folder, { recursive: true, force: true })
  }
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
    'data/hud.json',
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

function releaseFixture() {
  const { tmp, build, dist, write, review, target } = fixture()
  exportGame(review, target, [])
  const [operator, players, releases] = ['operator', 'players', 'releases'].map((dir) => path.join(tmp, dir))
  for (const dir of [operator, players, releases]) fs.mkdirSync(dir)
  for (const file of clientFiles) write(path.join(operator, file))
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const { n, e } = publicKey.export({ format: 'jwk' })
  const number = (s: string) => BigInt('0x' + Buffer.from(s, 'base64url').toString('hex')).toString()
  write(
    path.join(operator, 'public/client/client.js'),
    'this.packet.p1(255),this.packet.p2(289),BigInt("' + number(n!) + '"),BigInt("' + number(e!) + '")',
  )
  write(
    path.join(operator, 'data/config/private.pem'),
    privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  )
  write(path.join(operator, 'server.json'), JSON.stringify({ revision: 289, members: true, players }))
  write(path.join(players, 'main/hero.sav'), 'saved')
  const env = { installation: target, operator, releases, dist, excluded: [build] }
  return { env, build, players, write }
}

const managed = test.skipIf(process.platform !== 'linux' || process.arch !== 'x64')
managed('Managed releases compare hashes, preserve saves and reverse the active pointer', async () => {
  const { env, build, write, players } = releaseFixture()
  const probe = vi.fn(async () => {})
  const first = previewRelease(env, { build })
  expect(fs.readdirSync(env.releases)).toEqual([])
  const a = await stageRelease(first, probe)
  const id = a.candidate!.id
  const folder = releasePath(env.releases, id)
  expect(fs.readdirSync(folder, { recursive: true }).join(' ')).not.toMatch(
    /player|\.sav|\.pem|private|log|\.build|secret/,
  )
  expect(fs.statSync(folder).mode & 0o222).toBe(0)
  expect(fs.statSync(path.join(folder, 'release.json')).mode & 0o222).toBe(0)
  await expect(stageRelease(first, probe)).rejects.toThrow(/already exists/)
  await switchRelease(a, false, probe)
  expect(readActive(env.releases).active).toBe(id)
  write(path.join(build, 'data/pack/server/maps'), 'other')
  const b = previewRelease(env, { build })
  expect(b.status.candidate!.changes).toEqual([{ file: 'data/pack/server/maps', before: 5, after: 5 }])
  const staged = await stageRelease(b, probe)
  expect(readActive(env.releases).active).toBe(id)
  const unlock = serviceLock(env.releases)
  await expect(switchRelease(staged, false, probe)).rejects.toThrow(/Stop the managed/)
  unlock()
  const second = await switchRelease(staged, false, probe)
  await expect(switchRelease(staged, false, probe)).rejects.toThrow(/changed/)
  expect(second.status.previous).toBe(id)
  const restored = await switchRelease(previewRelease(env), true, probe)
  expect(restored.status.active).toBe(id)
  expect(restored.status.previous).toBe(staged.candidate!.id)
  expect(fs.readFileSync(path.join(players, 'main/hero.sav'), 'utf8')).toBe('saved')
  expect(probe).toHaveBeenCalledTimes(5)
})

managed(
  'Failed readiness, mismatched installations and manifest tampering never switch a release',
  async () => {
    const { env, build, write } = releaseFixture()
    const pass = async () => {}
    const fail = async () => {
      throw Error('No cache response')
    }
    const a = await stageRelease(previewRelease(env, { build }), pass)
    await switchRelease(a, false, pass)
    const initial = readActive(env.releases)
    write(path.join(build, 'data/pack/server/maps'), 'second')
    const dry = previewRelease(env, { build })
    const stat = fs.statfsSync(env.releases)
    vi.spyOn(fs, 'statfsSync').mockReturnValueOnce({ ...stat, bavail: 0 } as ReturnType<typeof fs.statfsSync>)
    await expect(stageRelease(dry, pass)).rejects.toThrow(/free space/)
    await expect(stageRelease(dry, fail)).rejects.toThrow(/No cache response/)
    expect(fs.readdirSync(env.releases)).toHaveLength(2)
    const b = await stageRelease(dry, pass)
    await expect(switchRelease(b, false, fail)).rejects.toThrow(/No cache response/)
    const manifest = path.join(releasePath(env.releases, b.candidate!.id), 'release.json')
    fs.chmodSync(manifest, 0o600)
    write(manifest, JSON.stringify({ ...b.candidate, revision: 291 }))
    await expect(switchRelease(b, false, pass)).rejects.toThrow(/Invalid release manifest/)
    write(path.join(env.dist, 'runtime/web.js'), 'incompatible')
    expect(() => previewRelease(env)).toThrow(/matching 289/)
    expect(readActive(env.releases)).toEqual(initial)
    expect(fs.existsSync(path.join(env.releases, 'service.lock'))).toBe(false)
  },
)

managed('Only an external operator configuration with a dedicated save directory is accepted', () => {
  const { env, write } = releaseFixture()
  write(
    path.join(env.operator, 'server.json'),
    JSON.stringify({ revision: 289, members: true, players: env.releases }),
  )
  expect(() => previewRelease(env)).toThrow(/separate/)
  write(
    path.join(env.operator, 'server.json'),
    JSON.stringify({ revision: 291, members: true, players: env.releases }),
  )
  expect(() => previewRelease(env)).toThrow(/revision 289/)
  write(
    path.join(env.operator, 'server.json'),
    JSON.stringify({ revision: 289, members: true, players: env.releases, password: 'secret' }),
  )
  expect(() => previewRelease(env)).toThrow(/server.json/)
})
