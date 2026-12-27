import fs from 'node:fs'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copyProfile, createProject, inspectTemplate, rememberProfile } from '../packages/core/new-project.ts'
import { coveragePlan, projectName } from '../packages/core/landscape.ts'
import { landscapeIssues, playerStart } from '../packages/core/landscape-check.ts'
import { Workspace } from '../packages/core/project.ts'
import { origin } from '../packages/formats/map.ts'
import { idMap } from '../packages/packer/build.ts'
import { projectFixture, exampleMap, mapFile } from './team-fixture.ts'

let f: ReturnType<typeof projectFixture>
beforeEach(() => {
  f = projectFixture()
})
afterEach(() => {
  vi.restoreAllMocks()
  f.close()
})
const name = 'Moon Bay'
const blank = { x: 12, z: 23, size: 1, terrain: 'ocean', startX: 800, startZ: 1504 } as const

it('validates and publishes only independent Content inputs and notices', async () => {
  for (const dir of ['.git', 'dist', 'scripts/.vscode', 'scripts/build']) {
    fs.mkdirSync(f.full(dir))
    f.write(dir + '/junk', 'private')
  }
  for (const file of [
    '.env',
    'scripts/key.pem',
    'scripts/.env.local',
    'scripts/credentials.json',
    'scripts/id_rsa',
    'models/settings.json',
    'scripts/access.token',
    'scripts/personal.txt',
    'pack/dev.ini',
    'LICENSE.pem',
  ])
    f.write(file, 'private')
  f.write('THIRD_PARTY_NOTICES.txt', 'Notice')
  const template = inspectTemplate(f.root)
  expect(template).toMatchObject({ maps: 1, revision: 289 })
  expect(template.bytes).toBeGreaterThan(10)
  const { project, workspace } = await createProject(template, f.tmp, { name })
  try {
    const files = fs.readdirSync(project.root, { recursive: true })
    expect(files).toEqual(expect.arrayContaining(['LICENSE', 'THIRD_PARTY_NOTICES.txt', 'scripts/old.rs2']))
    expect(files.join(' ')).not.toMatch(
      /junk|\.git|\.env|\.pem|credentials|id_rsa|\.vscode|\.ini|settings|token|personal/,
    )
    workspace.save({ file: mapFile, before: exampleMap, after: exampleMap.replace('u1', 'u2') })
    expect(f.read(mapFile)).toBe(exampleMap)
    expect(workspace.region('m1_1').m1_1.land.get(65)?.u).toBe(2)
  } finally {
    workspace.index.close()
  }
  await expect(createProject(template, f.tmp, { name })).rejects.toThrow(/exists/)
  expect(f.ws.source('scripts/old.rs2')).toBe('// Original')
})

it('remembers a custom fractional revision without copying Git metadata or overriding a new checkout', async () => {
  fs.mkdirSync(f.full('.git'))
  f.write('.git/HEAD', 'ref: refs/heads/245.2\n')
  const template = inspectTemplate(f.root)
  expect(template.revision).toBe(245.2)
  const { workspace } = await createProject(template, f.tmp, { name })
  const { root } = workspace
  try {
    expect(workspace.revision).toBe(245.2)
    rememberProfile(f.tmp, workspace)
    expect(fs.existsSync(path.join(root, '.git'))).toBe(false)
    expect(copyProfile(f.tmp, root)).toBe(245.2)
    fs.mkdirSync(path.join(root, '.git'))
    expect(copyProfile(f.tmp, root)).toBeUndefined()
  } finally {
    workspace.index.close()
  }
})

it('rejects missing roots and nested destinations, cleans only its staging area on cancel and invalid maps', async () => {
  expect(() => inspectTemplate(f.tmp)).toThrow(/Missing/)
  for (const n of ['', '../ok', '/abs', 'a/b', 'a\\b', 'con', 'a:', 'ok.', 'ok '])
    expect(() => projectName(n)).toThrow()
  const template = inspectTemplate(f.root)
  await expect(createProject(template, f.full('maps'), { name })).rejects.toThrow(/outside/)
  fs.mkdirSync(path.join(f.tmp, '.lostengine-other'))
  const cancelled = new AbortController()
  const job = createProject(template, f.tmp, { name }, cancelled.signal)
  cancelled.abort()
  await expect(job).rejects.toThrow(/abort/)
  const race = createProject(template, f.tmp, { name: 'Race' })
  await setImmediate()
  fs.mkdirSync(path.join(f.tmp, 'Race'))
  await expect(race).rejects.toThrow(/exists/)
  f.write(mapFile, 'bad')
  await expect(createProject(template, f.tmp, { name })).rejects.toThrow(/record/)
  expect(fs.readdirSync(f.tmp).sort()).toEqual(['.lostengine-other', 'Content', 'Race'])
})

it.skipIf(process.platform === 'win32')(
  'rejects symlink and hardlink inputs, linked destinations and dangling targets',
  async () => {
    const template = inspectTemplate(f.root)
    fs.symlinkSync(f.root, path.join(f.tmp, name))
    await expect(createProject(template, path.join(f.tmp, name), { name })).rejects.toThrow(/links/)
    fs.symlinkSync('missing', path.join(f.tmp, 'Occupied'))
    await expect(createProject(template, f.tmp, { name: 'Occupied' })).rejects.toThrow(/exists/)
    fs.symlinkSync('../maps', f.full('scripts/linked'))
    expect(() => inspectTemplate(f.root)).toThrow(/Linked/)
    fs.unlinkSync(f.full('scripts/linked'))
    fs.linkSync(f.full(mapFile), f.full('scripts/linked'))
    await expect(createProject(template, f.tmp, { name: 'Unused' })).rejects.toThrow(/Linked/)
  },
)

it('leaves a replacement staging directory untouched and cleans a failed publish', async () => {
  const template = inspectTemplate(f.root)
  const copying = createProject(template, f.tmp, { name })
  const stage = path.join(
    f.tmp,
    fs.readdirSync(f.tmp).find((entry) => entry.startsWith('.lostengine-'))!,
  )
  fs.renameSync(stage, stage + '-moved')
  fs.mkdirSync(stage)
  const other = path.join(stage, 'important')
  fs.writeFileSync(other, 'separate work')
  await expect(copying).rejects.toThrow(/Staging folder changed/)
  expect(fs.readFileSync(other, 'utf8')).toBe('separate work')
  const entries = fs.readdirSync(f.tmp)
  vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
    throw Error('publish failed')
  })
  await expect(createProject(template, f.tmp, { name })).rejects.toThrow(/publish failed/)
  expect(fs.readdirSync(f.tmp)).toEqual(entries)
})

it.each([1, 3] as const)(
  'reopens a %d-square-wide 289 sandbox with rebuilt registrations and a clear start',
  async (size) => {
    const tables = ['free2play.csv', 'multiway.csv', 'ignore.csv']
    for (const file of tables) f.write('maps/' + file, '0_1_1_8_8\n')
    f.write(
      'scripts/login.rs2',
      '[login,_]\np_teleport(0_51_60_2_1);\n[queue,player_death]\np_teleport(map_findsquare(0_50_50_21_18, 0, 2, 0));',
    )
    const landscape = {
      ...blank,
      size,
      startX: size === 3 ? 768 : blank.startX,
      terrain: size === 3 ? ('ocean' as const) : ('grass' as const),
    }
    const created = await createProject(inspectTemplate(f.root), f.tmp, { name, landscape })
    created.workspace.index.close()
    const ws = new Workspace(created.project.root)
    try {
      const project = ws.project({ level: 0, x: 3094, z: 3106 })
      expect(project.maps).toHaveLength(size * size)
      expect(project.start).toEqual(coveragePlan(landscape).start)
      expect(project.labels).toHaveLength(1)
      const area = (file: string) => fs.readFileSync(path.join(ws.root, 'maps', file), 'utf8')
      expect(area('multiway.csv')).toBe('')
      expect(area('ignore.csv')).toBe('')
      const zones = area('free2play.csv').trim().split('\n')
      expect(zones).toHaveLength(ws.maps.length * 64)
      const free = new Set(zones)
      for (const map of ws.maps)
        for (let x = 0; x < 64; x += 8)
          for (let z = 0; z < 64; z += 8) expect(free.has(`0_${map.slice(1)}_${x}_${z}`)).toBe(true)
      for (const file of tables) expect(f.read('maps/' + file)).toBe('0_1_1_8_8\n')
      expect(project.playIssues?.join('\n')).toMatch(
        /login.*m48_48[\s\S]*Login .*m51_60[\s\S]*Respawn .*m50_50/,
      )
      expect(idMap(ws.root, 'map').size).toBe(size * size * 2)
      expect(ws.build('', f.tmp).streams).toBe(size * size * 4)
      for (const file of fs.readdirSync(f.full('pack')).filter((n) => n !== 'map.pack'))
        expect(fs.readFileSync(path.join(ws.root, 'pack', file), 'utf8')).toBe(f.read('pack/' + file))
      for (const [key, square] of Object.entries(ws.squares(ws.maps))) {
        expect(square.locs).toEqual([])
        expect(square.spawns).toEqual([])
        expect(square.land.size).toBe(4096)
        const o = origin(key)
        for (const [i, t] of square.land) {
          const clear =
            Math.abs(o.x + (i >> 6) - landscape.startX) <= 3 &&
            Math.abs(o.z + (i & 63) - landscape.startZ) <= 3
          const wet = landscape.terrain === 'ocean' && !clear
          if (t.flags !== Number(wet) || t.o !== (wet ? 2 : 0) || t.u !== 1)
            throw Error('Incorrect terrain at ' + key + ' ' + i)
        }
      }
      expect(f.read(mapFile)).toBe(exampleMap)
    } finally {
      ws.index.close()
    }
  },
)

it('rejects invalid starts, boundaries and non-289 sandboxes', async () => {
  for (const changes of [{ x: 0, size: 3 as const }, { startX: 2 }, { x: 100 }, { startZ: 1504.1 }])
    expect(() => coveragePlan({ ...blank, ...changes })).toThrow()
  await expect(
    createProject({ ...inspectTemplate(f.root), revision: 291 }, f.tmp, { name, landscape: blank }),
  ).rejects.toThrow(/289/)
})

it('checks the runtime player origin and saved login and death targets before enabling Play', () => {
  const login = playerStart('constructor(name) {\n super(\n 0,\n 65, 65, 1, 1) }')
  expect(login).toEqual({ x: 65, z: 65, level: 0 })
  expect(playerStart('constructor(name) { super(0, fx(), 65, 1, 1) }')).toBeUndefined()
  const file = 'scripts/old.rs2'
  const src =
    '[login,_]\n// p_teleport(0_50_50_2_1);\nmes("0_60_60_1_1");\np_teleport(0_1_1_1_1);\n[queue,player_death]\np_teleport(map_findsquare(0_1_1_1_1, 0, 2, 1));'
  f.write(file, src)
  const issues = () => landscapeIssues(f.root, undefined, login)
  expect(issues()).toEqual([])
  expect(landscapeIssues(f.root)[0]).toContain('could not be verified')
  f.write(file, src.replace('0_1_1_1_1);', '$dynamic);'))
  expect(issues().join(' ')).toMatch(/Login .*unresolved teleport/)
  f.write(file, src)
  f.write(mapFile, exampleMap.replace('u1', 'f1 u1'))
  expect(issues()).toHaveLength(3)
  expect(issues().join(' ')).toMatch(/login.*walkable.*Login .*walkable.*Respawn .*walkable/)
})
