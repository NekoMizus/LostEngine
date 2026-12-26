import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import { checkOcean, defaults, generateIsland, islandTerrain } from '../packages/core/island.ts'
import { emptyTile } from '../packages/formats/map.ts'
import { sourceProfiles } from '../packages/revisions/index.ts'

const land = { x: 0, z: 255, preset: 'grass' } as const
const ocean = { x: 2, z: 3, preset: 'ocean', label: 'West Bay' } as const
const pack = '3=m1_1\r\n7=l1_1'
const labels = '=Old/Town,66,67,1\r\n'
const mapFile = 'maps/m2_3.jm2'
let root: string, ws: Workspace
const write = (file: string, text: string) => fs.writeFileSync(path.join(root, file), text)
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

function fixture(revision = 289) {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'create-square-')))
  for (const dir of ['maps', 'scripts', 'pack']) fs.mkdirSync(path.join(root, dir))
  for (const kind of ['loc', 'obj', 'npc', 'model', 'texture', 'anim'])
    write('pack/' + kind + '.pack', '0=old\n')
  write('maps/m1_1.jm2', '==== MAP ====\n==== LOC ====\n')
  write('maps/labels.txt', labels)
  write('pack/flo.pack', '8=grassland\n2=water\n13=sand\n')
  write('scripts/terrain.flo', '[grassland]\n[water]\noverlay=yes\n[sand]\n')
  if (revision !== 225) write('pack/map.pack', pack)
  ws = new Workspace(root, revision)
}

afterEach(() => {
  vi.restoreAllMocks()
  ws.index.close()
  fs.rmSync(root, { recursive: true, force: true })
})

it.each(sourceProfiles.map((p) => p.revision))(
  'creates and packs both presets on revision %s',
  (revision) => {
    fixture(revision)
    const grass = ws.previewSquare(land)
    expect(grass.patches).toHaveLength(revision === 225 ? 1 : 2)
    expect(ws.createSquare(grass.reviewId)).toBe('m0_255')
    expect(read('maps/labels.txt')).toBe(labels)
    const review = ws.previewSquare(ocean)
    expect(review.patches.at(-1)?.after).toBe(labels + '=West Bay,160,224,1\r\n')
    expect(read('maps/labels.txt')).toBe(labels)
    expect(fs.existsSync(path.join(root, mapFile))).toBe(false)
    ws.createSquare(review.reviewId)
    expect(read(mapFile)).toBe(review.patches[0].after)
    const project = ws.project()
    expect(project.labels.at(-1)).toEqual({ name: 'West Bay', x: 160, z: 224 })
    const { m0_255: dry, m2_3: wet } = ws.squares(['m0_255', 'm2_3'])
    for (const square of [dry, wet]) {
      expect(square.land.size).toBe(4096)
      expect(square.source).toContain('==== LOC ====\n\n==== NPC ====\n\n==== OBJ ====\n')
      expect(new Set([...square.land.values()].map((t) => JSON.stringify(t)))).toEqual(
        new Set([
          JSON.stringify({ ...emptyTile, h: 1, u: 9, ...(square === wet ? { flags: 1, o: 3 } : {}) }),
        ]),
      )
    }
    checkOcean(wet, 3)
    expect(
      islandTerrain(wet, project.catalog, generateIsland({ ...defaults, ferry: false })).length,
    ).toBeGreaterThan(0)
    const result = ws.build('', root)
    expect(result.streams).toBe(12)
    const out = result.output!
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'))
    for (const [name, bytes] of [
      ['m0_255', [90, 1, 1]],
      ['m2_3', [2, 3, 50, 90, 1, 1]],
    ] as const) {
      expect([...fs.readFileSync(path.join(out, name)).subarray(0, bytes.length)]).toEqual(bytes)
      expect(fs.existsSync(path.join(out, name + '.gz'))).toBe(revision !== 225)
    }
    if (revision === 225) {
      expect(fs.existsSync(path.join(root, 'pack/map.pack'))).toBe(false)
      expect(manifest.m2_3.archiveId).toBeUndefined()
    } else {
      expect(read('pack/map.pack')).toBe(pack + '\r\n8=m0_255\r\n9=l0_255\r\n10=m2_3\r\n11=l2_3\r\n')
      expect(manifest.m2_3.archiveId).toBe(10)
      expect(manifest.l2_3.archiveId).toBe(11)
    }
  },
)

it('rejects invalid inputs, reserved IDs, missing dependencies and occupied paths', () => {
  fixture()
  for (const x of [-1, 0.1, NaN, Infinity, 256])
    expect(() => ws.previewSquare({ ...land, x })).toThrow(/coordinates/)
  for (const label of ['a,b', 'x\ny', 'old town'])
    expect(() => ws.previewSquare({ ...ocean, label })).toThrow()
  expect(() => ws.previewSquare({ ...land, x: 1, z: 1 })).toThrow(/already exists/)
  expect(() => ws.save({ file: mapFile, before: '', after: '' })).toThrow(/Unknown map/)
  write('pack/map.pack', pack + '\n8=l2_3')
  expect(() => ws.previewSquare(ocean)).toThrow(/assigned/)
  write('pack/map.pack', pack + '\n65534=l4_4')
  expect(ws.previewSquare(land).patches[1].after).toContain('0=m0_255\r\n1=l0_255')
  write('scripts/terrain.flo', '[grassland]')
  expect(() => ws.previewSquare(ocean)).toThrow(/water/)
  expect(ws.previewSquare(land).name).toBe('m0_255')
  write('pack/flo.pack', '174=grassland')
  expect(() => ws.previewSquare(land)).toThrow(/underlay/)
  write('maps/m02_003.jm2', 'external')
  expect(() => ws.previewSquare(ocean)).toThrow(/already exists on disk/)
  expect(read('maps/m02_003.jm2')).toBe('external')
})

it.skipIf(process.platform === 'win32')('refuses dangling destinations and linked maps directories', () => {
  fixture()
  fs.symlinkSync('missing', path.join(root, mapFile))
  expect(() => ws.previewSquare(ocean)).toThrow(/already exists/)
  fs.renameSync(path.join(root, 'maps'), path.join(root, 'real'))
  fs.symlinkSync('real', path.join(root, 'maps'))
  expect(() => ws.previewSquare(land)).toThrow(/Invalid maps/)
})

it('rejects replaced reviews, stale packs, labels, floor IDs and competing files', () => {
  fixture()
  const first = ws.previewSquare(land)
  const second = ws.previewSquare(ocean)
  expect(() => ws.createSquare(first.reviewId)).toThrow(/Review/)
  write('pack/map.pack', pack + '\n')
  expect(() => ws.createSquare(second.reviewId)).toThrow(/changed outside/)
  expect(read('maps/labels.txt')).toBe(labels)
  const third = ws.previewSquare(ocean)
  write('maps/labels.txt', labels + '\n')
  expect(() => ws.createSquare(third.reviewId)).toThrow(/changed outside/)
  const fourth = ws.previewSquare(ocean)
  write('pack/flo.pack', '9=grassland\n2=water')
  expect(() => ws.createSquare(fourth.reviewId)).toThrow(/changed outside/)
  const last = ws.previewSquare(ocean)
  write(mapFile, 'external')
  expect(() => ws.createSquare(last.reviewId)).toThrow(/already exists/)
  expect(read(mapFile)).toBe('external')
  expect(read('pack/map.pack')).toBe(pack + '\n')
  expect(read('maps/labels.txt')).toBe(labels + '\n')
})

it.each([false, true])(
  'rolls back only its own writes on a late collision (concurrent edit %s)',
  (changed) => {
    fixture()
    const review = ws.previewSquare(ocean)
    const link = fs.linkSync
    vi.spyOn(fs, 'linkSync').mockImplementationOnce((tmp, target) => {
      expect(read('pack/map.pack')).toContain('8=m2_3')
      expect(read('maps/labels.txt')).toContain('West Bay')
      if (changed) write('pack/map.pack', 'changed concurrently')
      write(mapFile, 'other creator')
      link(tmp, target)
    })
    expect(() => ws.createSquare(review.reviewId)).toThrow(changed ? /pack\/map.pack/ : /EEXIST/)
    expect(read('pack/map.pack')).toBe(changed ? 'changed concurrently' : pack)
    expect(read('maps/labels.txt')).toBe(labels)
    expect(read(mapFile)).toBe('other creator')
    expect(ws.maps).toEqual(['m1_1'])
    expect(fs.readdirSync(path.join(root, 'maps')).sort()).toEqual(['labels.txt', 'm1_1.jm2', 'm2_3.jm2'])
  },
)

it('restores the pack and cleans staged files when publishing the label fails', () => {
  fixture()
  const review = ws.previewSquare(ocean)
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === path.join(root, 'maps/labels.txt')) {
      expect(read('pack/map.pack')).toContain('8=m2_3')
      throw Error('Label write failed')
    }
    rename(from, to)
  })
  expect(() => ws.createSquare(review.reviewId)).toThrow('Label write failed')
  expect(read('pack/map.pack')).toBe(pack)
  expect(read('maps/labels.txt')).toBe(labels)
  expect(fs.readdirSync(path.join(root, 'maps')).sort()).toEqual(['labels.txt', 'm1_1.jm2'])
  expect(() => ws.createSquare(review.reviewId)).toThrow(/Review/)
})
