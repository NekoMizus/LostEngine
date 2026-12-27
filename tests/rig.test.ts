import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import { pose, decodeSet } from '../packages/formats/animation.ts'
import { editableMesh, encodeMesh, rigMesh } from '../packages/formats/mesh.ts'
import { rigCoverage, rigParts, rigSet } from '../packages/formats/rig.ts'
import { arm, foot, hinge } from './rig-fixture.ts'

const source = encodeMesh(arm)
const { model } = rigMesh(source)
const parts = rigParts(model, 'arm', ['foot'], () => foot)
const [rotate, translate] = decodeSet(hinge)
const labels = [0, 1, 2, 255]
const draft = { kind: 'rig' as const, from: 'arm', set: 'hinge', parts: ['foot'], symbol: 'wave', labels }

let ws: Workspace
let root: string
const file = (name: string) => path.join(root, name)
const write = (name: string, data: string | Uint8Array) => fs.writeFileSync(file(name), data)

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rig-')))
  for (const dir of ['maps', 'models', 'pack', 'scripts', 'textures']) fs.mkdirSync(file(dir))
  for (const kind of ['npc', 'loc', 'obj', 'flo', 'texture', 'seq']) write('pack/' + kind + '.pack', '')
  write('maps/m1_1.jm2', '==== MAP ====\n==== LOC ====\n')
  write('maps/labels.txt', '')
  write('pack/model.pack', '0=arm\n2=foot\n')
  write('pack/animset.pack', '1=hinge\n')
  write('pack/anim.pack', '11229=lift\n11230=slide\n')
  write('models/arm.ob2', source)
  write('models/foot.ob2', foot)
  write('models/hinge.anim', hinge)
  ws = new Workspace(root, 289)
})
afterEach(() => {
  ws.index.close()
  fs.rmSync(root, { recursive: true, force: true })
})

it('poses multiple labels around an inferred pivot across parts and skips unassigned vertices', () => {
  const pivots = new Map<number, number[]>()
  const [a, b] = pose(parts, rotate, labels, (i, point) => pivots.set(i, point))
  expect(pivots.get(0)).toEqual([32, 0, 0])
  expect(a.vertices).toEqual([
    [0, -0, 0],
    [32 / 128, 96 / 128, 0],
    [0, 96 / 128, 0],
    [0, 32 / 128, 0],
  ])
  expect(b.vertices).toEqual(parts[1].vertices)
  expect(model.labels).toHaveLength(0)
  expect(model.vertices[1]).toEqual([1, -0, 0])
  const incomplete = [0, 1, null, null]
  const [moved] = pose(parts, translate, incomplete)
  expect(moved.vertices[0][0]).toBe(0.25)
  expect(moved.vertices.slice(1)).toEqual(model.vertices.slice(1))
  expect(pose(parts, rotate, [null, 1, null, null])[0].vertices[1][0]).toBe(0.5)
  const coverage = rigCoverage(rigSet(hinge), parts, incomplete)
  expect(coverage).toMatchObject({ unassigned: 2, missing: [2, 3] })
  expect(coverage.groups.map((g) => g.used)).toEqual([true, true, true, false])
  expect(coverage.counts.get(0)).toBe(1)
})

it('joins coincident points once in face order before calculating a multipart pivot', () => {
  const support = structuredClone(parts[1])
  support.vertices[1] = model.vertices[0].slice()
  support.labels[1] = 0
  // An unreferenced point would also bias the mean if it were included.
  support.vertices.push([9, 3, 1])
  support.labels = Uint8Array.from([...support.labels, 0])
  const joined = [model, support]
  const [limb] = pose(joined, rotate, labels)
  expect(limb.vertices[1][0]).toBe(32 / 128)
  support.labels[1] = 3
  const [moved, other] = pose(joined, translate, labels)
  expect(other.vertices[1]).toEqual(moved.vertices[0])
  expect(other.vertices[1][0]).toBe(0.25)
  expect(other.vertices[4]).toEqual(support.vertices[4])
  expect(rigCoverage(rigSet(hinge), joined, labels)).toMatchObject({ merged: 2, missing: [3] })
})

it('saves and reopens a labeled copy with unchanged faces, coordinates, priority and identical poses', async () => {
  const canceled = await ws.previewArt(draft)
  expect(fs.existsSync(file(canceled.file))).toBe(false)
  const review = await ws.previewArt(draft)
  expect(review.patches).toEqual([
    { file: 'pack/model.pack', before: '0=arm\n2=foot\n', after: '0=arm\n2=foot\n3=wave\n' },
  ])
  await expect(ws.saveArt(canceled.reviewId)).rejects.toThrow(/again/)
  await ws.saveArt(review.reviewId)
  const project = ws.project()
  expect(project.models.arm).toEqual(source)
  expect(project.models.foot).toEqual(foot)
  expect(project.animations.hinge).toEqual(hinge)
  const saved = rigMesh(project.models.wave)
  expect(saved.mesh).toEqual(arm)
  expect([...saved.model.labels]).toEqual(labels)
  expect(() => editableMesh(project.models.wave)).toThrow(/vertex labels/)
  for (const f of [rotate, translate]) {
    const actual = pose([saved.model, parts[1]], f)
    expect(actual.map((m) => m.vertices)).toEqual(pose(parts, f, labels).map((m) => m.vertices))
  }
  const next = await ws.previewArt({ ...draft, from: 'wave', symbol: 'second', labels: [0, 2, 1, 255] })
  await ws.saveArt(next.reviewId)
  expect([...rigMesh(ws.project().models.second).model.labels]).toEqual([0, 2, 1, 255])
})

it('rejects invalid assignment streams, missing attachments and incompatible models or sets', async () => {
  for (const bad of [
    [],
    Array(4),
    [0, 1, 2, null],
    [0, 1, 2, -1],
    [0, 1, 2, 256],
    [0, 1, 2, 2.5],
    [0, 1, 2, NaN],
    [255, 255, 255, 255],
  ])
    await expect(ws.previewArt({ ...draft, labels: bad })).rejects.toThrow(/label|unassigned/i)
  expect(() => pose(parts, rotate, [0, 1, 2, 256])).toThrow(/label/)
  expect(() => pose(parts, rotate, [0, 1, 2])).toThrow(/one label/)
  for (const extra of [['arm'], ['missing'], ['foot', 'foot']])
    await expect(ws.previewArt({ ...draft, parts: extra })).rejects.toThrow()
  for (let i = 9; i <= 14; i++) {
    const bad = source.slice()
    bad[bad.length - i] = i === 9 ? 2 : i === 12 ? 255 : 1
    expect(() => rigMesh(bad)).toThrow(/Read-only/)
  }
  const unsupported = hinge.slice()
  unsupported[unsupported.length - 8 - 14 + 1] = 5
  expect(() => rigSet(unsupported)).toThrow(/alpha/)
  expect(fs.existsSync(file('models/wave.ob2'))).toBe(false)
})

it.each(['models/arm.ob2', 'models/foot.ob2', 'models/hinge.anim', 'pack/animset.pack', 'pack/model.pack'])(
  'rechecks %s between review and save',
  async (name) => {
    const review = await ws.previewArt(draft)
    fs.appendFileSync(file(name), name.endsWith('pack') ? '8=more\n' : '!')
    await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/changed/)
    expect(fs.existsSync(file(review.file))).toBe(false)
  },
)
