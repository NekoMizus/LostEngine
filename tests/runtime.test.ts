import { afterEach, expect, test } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {
  capabilities,
  checkClient,
  checkEngine,
  compilerDigest,
  type Integration,
} from '../packages/packer/runtime.ts'
import { clientFiles } from '../packages/packer/inventory.ts'
import { MapBuild, verifyStore } from '../packages/packer/build.ts'
import { fullBuild } from '../packages/packer/full.ts'
import { detect } from '../packages/revisions/detect.ts'
import { runtimeAdapter } from '../packages/revisions/index.ts'

const folders: string[] = []
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adapters-')))
  folders.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})
function write(root: string, file: string, text: string) {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
}
function content() {
  const root = folder()
  write(root, 'maps/m1_1.jm2', '==== MAP ====\n0 0 0: u2\n==== LOC ====\n')
  for (const kind of ['loc', 'npc', 'obj']) write(root, 'pack/' + kind + '.pack', '')
  write(root, 'pack/map.pack', '0=m1_1\n1=l1_1')
  write(root, 'engine291.mjs', 'throw Error("Executed untrusted Content")')
  return root
}
function adapterFixture(dist: string, revision: number, code = '// fake compiler') {
  const adapter = runtimeAdapter(revision)!
  const directory = path.join(dist, adapter.directory)
  write(directory, adapter.compiler, code)
  for (const file of ['bzip2.wasm', 'wordenc']) write(directory, file, 'data')
  const info: Integration = {
    revision,
    version: adapter.version,
    compiler: compilerDigest(directory, adapter),
    playIssue: 'Missing matching client.',
  }
  const publish = (patch: Partial<Integration> = {}) =>
    write(directory, 'integration.json', JSON.stringify({ ...info, ...patch }))
  publish()
  return { adapter, directory, publish }
}

test('Map codecs do not opt into compilation, and 225 packs independently', () => {
  const root = content()
  for (const rev of [225, 244, 245.2, 254, 274]) {
    expect(runtimeAdapter(detect(root, rev))).toBeUndefined()
    expect(capabilities(root, rev)).toMatchObject({
      canCompile: false,
      canPlay: false,
      compileReason: 'Revision ' + rev + ' supports map packing only.',
    })
  }
  fs.unlinkSync(path.join(root, 'pack/map.pack'))
  const result = new MapBuild(root, 225).run(['m1_1'], folder())
  expect(result.streams).toBe(4)
  expect(fs.existsSync(path.join(result.output!, 'm1_1.gz'))).toBe(false)
  expect(() => verifyStore(root, path.join(result.output!, 'server/maps'), 225)).toThrow(
    /Unsupported map store/,
  )
})

test('Reject wrong Engine and client even when all input names exist', () => {
  const root = folder()
  write(root, 'tools/pack/core/Packer.ts', 'packer')
  write(root, 'src/util/WorldConfig.ts', 'engine: { revision: 289 }')
  expect(() => checkEngine(runtimeAdapter(291)!, root)).toThrow(/found 289/)
  write(root, 'src/util/WorldConfig.ts', 'engine: { revision: 291 }')
  for (const f of ['package.json', 'tsconfig.json', 'data/raw/wordenc']) write(root, f, 'file')
  expect(() => checkEngine(runtimeAdapter(291)!, root)).toThrow(/verified 291/)
  expect(() => checkClient(root, 291)).toThrow(/client.ejs/)
  for (const f of [...clientFiles, 'data/config/private.pem']) write(root, f, 'fixture')
  write(root, 'public/client/client.js', 'this.p.p1(255),this.p.p2(289)')
  expect(() => checkClient(root, 291)).toThrow(/login revision 289/)
  expect(() => checkClient(root, 289)).toThrow(/matching private key/)
})

test('Missing client only disables Play. Stale, mismatched or damaged compilers disable both', () => {
  const dist = folder()
  const { adapter, directory, publish } = adapterFixture(dist, 291)
  expect(capabilities(dist, 289).canCompile).toBe(false)
  expect(capabilities(dist, 291)).toMatchObject({
    canCompile: true,
    canPlay: false,
    playReason: 'Missing matching client.',
  })
  for (const patch of [{ revision: 289 }, { version: 2 }, { compileIssue: 'Standalone' }]) {
    publish(patch)
    expect(capabilities(dist, 291)).toMatchObject({ canCompile: false, canPlay: false })
  }
  publish()
  write(directory, adapter.compiler, 'changed')
  expect(capabilities(dist, 291).compileReason).toMatch(/Compiler mismatch/)
})

test('Private stages match canonical path, revision, adapter and compiler. Bad streams fail closed', async () => {
  const root = content()
  const another = content()
  const dist = folder()
  const stages = folder()
  const map = new MapBuild(root, 291).run(['m1_1'], folder())
  const file = path.join(map.output!, 'server/maps')
  const code = [
    "import fs from 'node:fs'",
    "fs.mkdirSync('data/pack/server',{recursive:true})",
    "fs.mkdirSync('data/pack/.build',{recursive:true})",
    "fs.writeFileSync('data/pack/.build/state','ok')",
    'fs.copyFileSync(' + JSON.stringify(file) + ",'data/pack/server/maps')",
    "fs.writeFileSync('revision.txt',process.env.ENGINE_REVISION)",
  ].join('\n')
  adapterFixture(dist, 289, code)
  adapterFixture(dist, 291, code)
  const saved = await fullBuild(root, stages, dist, 291)
  expect(saved).toMatchObject({
    verified: 4,
    revision: 291,
    log: expect.stringMatching(/^Clean project build/),
  })
  expect(fs.readFileSync(path.join(saved.output!, 'revision.txt'), 'utf8')).toBe('291')
  const alias = path.join(folder(), 'alias')
  fs.symlinkSync(root, alias, 'junction')
  const build = (project = root, revision = 291) => fullBuild(project, stages, dist, revision, saved.output)
  expect((await build(alias)).log).toMatch(/^Incremental/)
  expect((await build(another)).log).toMatch(/^Clean/)
  const switched = await build(root, 289)
  expect(switched.log).toMatch(/^Clean project build/)
  expect(fs.readFileSync(path.join(switched.output!, 'revision.txt'), 'utf8')).toBe('289')
  adapterFixture(dist, 291, code + '\n// new compiler')
  expect((await build()).log).toMatch(/^Clean/)
  const store = fs.readFileSync(file)
  fs.writeFileSync(file, store.subarray(0, store.length - 1))
  await expect(build()).rejects.toThrow(/Invalid map store/)
  store[15] ^= 1
  fs.writeFileSync(file, store)
  const before = fs.readdirSync(stages)
  await expect(build()).rejects.toThrow(/Map store mismatch/)
  expect(fs.readdirSync(stages)).toEqual(before)
  expect(fs.existsSync(path.join(root, 'data'))).toBe(false)
})
