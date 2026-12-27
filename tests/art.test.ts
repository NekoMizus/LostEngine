import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Jimp } from 'jimp'
import { Workspace } from '../packages/core/project.ts'
import { pickedAsset } from '../packages/core/media.ts'
import { replacement } from '../packages/core/images.ts'
import { decodeModel } from '../packages/formats/model.ts'
import { record } from '../packages/formats/records.ts'
import { frameItem } from '../packages/formats/item.ts'
import { iconSettings, inventoryIcon } from '../packages/renderer/icon.ts'
import {
  componentAtLine,
  interfaceLayout,
  layoutEdit,
  layoutAt,
  dragBounds,
} from '../packages/formats/interface.ts'
import { editableMesh, editMesh, encodeMesh, objDefaults, parseObj } from '../packages/formats/mesh.ts'
import { encodeSet, readSet, decodeSet, pose, type AnimationSet } from '../packages/formats/animation.ts'
import { moveKey, keyframe, timeline } from '../packages/formats/timeline.ts'
import {
  flood,
  framePixels,
  pencil,
  transparent,
  layout,
  replaceFrame,
  matchPalette,
} from '../packages/formats/pixels.ts'
import { readMidi, midiPreview } from '../packages/formats/midi.ts'
import { readSynth, synthPreview, sampleRate } from '../packages/formats/synth.ts'
import { pulse, pyramid, silentMidi } from './art-fixtures.ts'

const original = parseObj(pyramid)
const draft = { kind: 'import', text: pyramid, options: objDefaults, symbol: 'pyramid' } as const
const skeleton: AnimationSet['skeleton'] = [0, 2, 1, 3].map((type) => ({ type, labels: new Uint8Array([1]) }))
const set: AnimationSet = {
  skeleton,
  frames: [
    {
      id: 12,
      delay: 0,
      masks: [0, 4],
      values: [
        [0, 0, 0],
        [0, 0, 64],
      ],
    },
  ],
}

let root: string, ws: Workspace
const file = (name: string) => path.join(root, name)
const write = (name: string, data: string | Uint8Array) => fs.writeFileSync(file(name), data)
const read = (name: string) => fs.readFileSync(file(name), 'utf8')

function fixture(revision = 289) {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'art-')))
  for (const dir of [
    'models',
    'synth',
    'jingles',
    'songs',
    'maps',
    'pack',
    'sprites/meta',
    'textures',
    'scripts/general/configs',
  ])
    fs.mkdirSync(file(dir), { recursive: true })
  for (const k of ['loc', 'npc', 'obj', 'flo', 'model', 'seq', 'texture', 'animset', 'midi'])
    write('pack/' + k + '.pack', '4=old\r\n')
  write('pack/anim.pack', '12=old')
  write('pack/synth.pack', '2=beep\r\n0=snap')
  write('pack/synth.order', '2\r\n0')
  write('maps/m1_1.jm2', '==== MAP ====\n==== LOC ====\n')
  write('maps/labels.txt', '')
  write('scripts/old.seq', '[old]\nframe1=old\ndelay1=2\n')
  write('scripts/old.npc', '[old]\nmodel1=old\nreadyanim=old\nparam=attack_sound, snap // comment\n')
  write('scripts/effect.param', '[attack_sound]\ntype=synth\n')
  write('scripts/effect.dbtable', '[effect]\ncolumn=voice,obj,synth,LIST\n')
  write('scripts/effect.dbrow', '[item]\ntable=effect\ndata=voice,beep,snap\ndata=voice,other,beep\n')
  write(
    'scripts/shop.if',
    '[a]\ngraphic=magicon,1\n[b]\nactivegraphic=magicon,1\ngraphic=magicon,10\n//graphic=magicon,1\n',
  )
  write(
    'scripts/music.dbrow',
    '[track]\ntable=music\ndata=track,silence\n[area]\ntable=musicregion\ndata=mapsquare,0_1_1_0_0\ndata=musicdata,track\n',
  )
  write(
    'scripts/sounds.rs2',
    [
      'midi_song("silence");',
      'sound_synth(beep, 1, 0);',
      'mes("A beep broke the silence.");',
      'mes("beep");',
      'def_int $beep = 4; // sound_synth(beep, 1, 0);',
      'sound_synth(beep_twice, 1, 0);',
      '~music_jingle("a quiet song");',
    ].join('\n'),
  )
  const bytes = encodeMesh(original)
  bytes[bytes.length - 9] = 1
  const off = original.vertices.length + original.faces.length
  write(
    'models/old.ob2',
    Buffer.concat([bytes.subarray(0, off), new Uint8Array(5).fill(1), bytes.subarray(off)]),
  )
  write('models/old.anim', encodeSet(set))
  ws = new Workspace(root, revision)
}

afterEach(() => {
  vi.restoreAllMocks()
  if (root) {
    ws.index.close()
    fs.rmSync(root, { recursive: true, force: true })
    root = ''
  }
})

it('quantizes OBJ positions and preserves triangle winding, colors and selection edits through OB2', () => {
  const bytes = encodeMesh(original)
  const model = decodeModel(bytes)
  expect(model.vertices[4]).toEqual([0, 1, 0])
  expect(model.vertices[0][2]).toBe(0.5)
  expect(original.faces[1]).toMatchObject({ a: 1, b: 4, c: 2 })
  expect(editableMesh(bytes)).toEqual(original)
  expect(editableMesh(Buffer.from(bytes))).toEqual(original)
  expect(parseObj(pyramid, { ...objDefaults, reverse: true }).faces[1]).toMatchObject({ a: 1, c: 4, b: 2 })
  expect(parseObj(pyramid, { ...objDefaults, up: 'Z', ground: false }).vertices[4]).toEqual([0, 0, 128])
  expect(parseObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nvt .5 .5\nvn 0 0 -1\nf 1/1/1 2/1/1 3//1').faces).toHaveLength(1)
  const raised = editMesh(original, { kind: 'vertex', index: 4 }, { axis: 1, delta: 15, snap: 8 })
  const first = editMesh(raised, { kind: 'face', index: 0 }, { colour: 42 })
  const second = editMesh(first, { kind: 'face', index: 1 }, { colour: 19 })
  expect(second.faces[1].colour).toBe(19)
  expect(first.faces[1].colour).toBe(original.faces[1].colour)
  expect(editableMesh(encodeMesh(first))).toEqual(first)
  expect(first.vertices[4][1]).toBe(144)
  expect(original.vertices[4][1]).toBe(128)
  expect(() => editMesh(original, { kind: 'vertex', index: 0 }, { axis: 0, delta: 128, snap: 1 })).toThrow(
    /Collapsed/,
  )
  const flags = bytes.slice()
  flags[0] |= 8
  expect(() => editableMesh(flags)).toThrow(/vertex flags/)
  for (let i = 9; i <= 14; i++) {
    const unsupported = bytes.slice()
    unsupported[bytes.length - i] = i === 12 ? 255 : 1
    expect(() => editableMesh(unsupported)).toThrow(/Read-only/)
  }
})

it('rejects malformed OBJ, overflow, invalid indices and collapsed geometry', () => {
  for (const bad of [
    'v 1 two 3',
    'v 1 2',
    'l 1 2',
    'f 1 2 3 4',
    'f 0 1 2',
    'f -7 -1 2',
    'f 1/1 2 3',
    'f 1 1 2',
  ])
    expect(() => parseObj(pyramid + '\n' + bad)).toThrow(/line 14/)
  expect(() => parseObj(pyramid, { ...objDefaults, scale: 0.1 })).toThrow(/line 8/)
  expect(() => parseObj(pyramid, { ...objDefaults, scale: 50000 })).toThrow(/delta/)
  expect(() => parseObj(' '.repeat(2 ** 20 + 1))).toThrow(/MiB/)
  expect(() => encodeMesh({ ...original, faces: [{ a: -1, b: 0, c: 1, colour: 1 }] })).toThrow(/index/)
  expect(() => encodeMesh({ ...original, faces: [{ a: 1, b: 2, c: 3, colour: 65536 }] })).toThrow(/colour/)
})

it('round-trips explicit masks, infers a shared multipart pivot and preserves zero-delay fallback', () => {
  const bytes = encodeSet(set)
  expect(readSet(bytes)).toEqual(set)
  expect(encodeSet(readSet(Buffer.from(bytes)))).toEqual(bytes)
  const frame = decodeSet(bytes)[0]
  expect(frame.steps.map((s) => s.type)).toEqual([0, 2])
  const part = (x: number) => ({ vertices: [[x, 0, 0]], labels: new Uint8Array([1]), faces: [], axes: [] })
  const parts = [part(0), part(2)]
  const posed = pose(parts, frame)
  // Pix3D's sinTable[512] is 65535, so +128 rounds down to +127.
  expect(posed.map((p) => p.vertices[0][1])).toEqual([-127 / 128, 1])
  expect(parts[0].vertices[0]).toEqual([0, 0, 0])
  const key = { frame: 12, delay: 1, override: 0, changes: [{ group: 3, axis: 2, value: 150 }] }
  const changed = keyframe(set, key, new Set([1]))
  expect(changed.masks).toEqual([0, 4, 0, 4])
  expect(changed.values[3]).toEqual([128, 128, 150])
  expect(() => keyframe(set, key, new Set([0]))).toThrow(/linked/)
  expect(() =>
    keyframe(set, { ...key, changes: [{ group: 3, axis: 2, value: 16384 }] }, new Set([1])),
  ).toThrow(/Channel/)
  expect(() => encodeSet({ ...set, skeleton: [...skeleton, { type: 5, labels: new Uint8Array() }] })).toThrow(
    /alpha/,
  )
  expect(() => readSet(bytes.slice(0, -1))).toThrow()
  const keys = moveKey([key], 0, 'duplicate')
  keys[1].delay = 3
  expect(moveKey(keys, 1, 'previous')[0].delay).toBe(3)
  expect(moveKey(keys, 1, 'delete')).toEqual([key])
})

it('reviews, cancels and reopens a separate mesh copy without changing the source', async () => {
  fixture()
  const canceled = await ws.previewArt(draft)
  expect(fs.existsSync(file(canceled.file))).toBe(false)
  const review = await ws.previewArt(draft)
  await expect(ws.saveArt(canceled.reviewId)).rejects.toThrow(/again/)
  expect(review.patches[0].after).toBe('4=old\r\n5=pyramid\r\n')
  review.patches[0].after = 'forged'
  await ws.saveArt(review.reviewId)
  const bytes = ws.project().models.pyramid
  expect(editableMesh(bytes)).toEqual(original)
  const mesh = editMesh(original, { kind: 'face', index: 3 }, { colour: 99 })
  const copy = await ws.previewArt({ kind: 'mesh', symbol: 'spire', from: 'pyramid', mesh })
  await ws.saveArt(copy.reviewId)
  const project = ws.project()
  expect(project.models.pyramid).toEqual(bytes)
  expect(editableMesh(project.models.spire)).toEqual(mesh)
  await expect(ws.previewArt(draft)).rejects.toThrow(/Duplicate/)
})

it('rejects stale and occupied targets, invalid paths and other revisions', async () => {
  fixture()
  const review = await ws.previewArt(draft)
  write('pack/model.pack', '4=old\n5=new\n')
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/changed/)
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/again/)
  expect(fs.existsSync(file(review.file))).toBe(false)
  for (const symbol of ['bad\npath', '../foo', 'nul', 'a/b'])
    await expect(ws.previewArt({ ...draft, symbol })).rejects.toThrow()
  const retry = await ws.previewArt(draft)
  write(retry.file, 'competitor')
  await expect(ws.saveArt(retry.reviewId)).rejects.toThrow(/Duplicate/)
  expect(read(retry.file)).toBe('competitor')
  ws.index.close()
  ws = new Workspace(root, 291)
  await expect(ws.previewArt(draft)).rejects.toThrow(/289/)
})

it('restores the pack after an exclusive publication failure', async () => {
  fixture()
  const review = await ws.previewArt(draft)
  vi.spyOn(fs, 'linkSync').mockImplementationOnce(() => {
    throw Error('link failure')
  })
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/link failure/)
  expect(read('pack/model.pack')).toBe('4=old\r\n')
  expect(fs.readdirSync(file('models')).sort()).toEqual(['old.anim', 'old.ob2'])
})

it('rejects scenery family links introduced outside the editor after review', async () => {
  fixture()
  const review = await ws.previewArt({ ...draft, symbol: 'pyramid_1' })
  write('scripts/used.loc', '[wall]\nmodel=pyramid\n')
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/scenery model family/)
  expect(fs.existsSync(file(review.file))).toBe(false)
  expect(read('pack/model.pack')).toBe('4=old\r\n')
})

it('publishes three fresh frames and one sequence, preserving source timing and registration', async () => {
  fixture()
  const p = ws.project()
  const motion = timeline(p.catalog.seq[0], p.animations, p.animationIds)
  const key = motion.keys[0]
  const input = {
    kind: 'motion' as const,
    symbol: 'gesture',
    sequence: 'old',
    target: { kind: 'npc', symbol: 'old' },
    keys: [
      { ...key, override: 0 },
      { ...key, delay: 6, override: 0, changes: [{ group: 2, axis: 0, value: 80 }] },
      key,
    ],
  }
  write('pack/anim.pack', '14=old')
  await expect(ws.previewArt(input)).rejects.toThrow(/Registration.*anim.pack/)
  write('pack/anim.pack', '12=old')
  const stale = await ws.previewArt(input)
  write('pack/npc.pack', '5=old')
  await expect(ws.saveArt(stale.reviewId)).rejects.toThrow(/Registration.*npc.pack/)
  expect(fs.existsSync(file(stale.file))).toBe(false)
  write('pack/npc.pack', '4=old\r\n')
  const review = await ws.previewArt(input)
  expect(review.patches.map((p) => p.file)).toEqual([
    'pack/animset.pack',
    'pack/anim.pack',
    'pack/seq.pack',
    'scripts/general/configs/motion_gesture.seq',
  ])
  write('pack/anim.pack', '12=old\n13=reserved')
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/changed/)
  const retry = await ws.previewArt(input)
  await ws.saveArt(retry.reviewId)
  const next = ws.project()
  const edited = timeline(
    next.catalog.seq.find((d) => d.symbol === 'gesture')!,
    next.animations,
    next.animationIds,
  )
  expect(edited.keys.map((k) => k.frame)).toEqual([14, 15, 16])
  expect(edited.keys.map((k) => k.override || k.delay || 1)).toEqual([1, 6, 2])
  expect(edited.set.frames[1].values[2][0]).toBe(80)
  expect(next.animations.old).toEqual(p.animations.old)
  expect(read('scripts/old.npc')).toContain('readyanim=old')
})

it('validates synth structure and duration and renders a short audible pulse', () => {
  const bytes = pulse()
  const synth = readSynth(bytes)
  expect(synth.duration).toBe(0.18)
  expect(synthPreview(synth).some((n) => Math.abs(n) > 0.1)).toBe(true)
  for (let i = 0; i < bytes.length; i++) expect(() => readSynth(bytes.slice(0, i))).toThrow()
  const long = bytes.slice()
  long[45] = 255
  expect(() => readSynth(long)).toThrow(/length/)
  expect(() => readSynth(new Uint8Array(65536))).toThrow()
  expect(() => readSynth(new Uint8Array([...bytes, 1]))).toThrow(/trailing/)
})

it('keeps ID and order distinct and rolls back binary, parameter and packs on failed indexing', async () => {
  fixture()
  const npc = { symbol: 'old', parameter: 'attack_sound' }
  const draft = { kind: 'synth' as const, bytes: pulse(), npc, symbol: 'bell' }
  const review = await ws.previewArt(draft)
  expect(review.patches[0].after).toBe('2=beep\r\n0=snap\r\n3=bell\r\n')
  expect(review.patches[1].after).toBe('2\r\n0\r\n3\r\n')
  const before = read('scripts/old.npc')
  expect(review.patches[2].after).toBe(before.replace('snap', 'bell'))
  ws.index.exec(
    "CREATE TRIGGER conflict BEFORE INSERT ON sources BEGIN SELECT RAISE(ABORT,'index failed'); END",
  )
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/index failed/)
  ws.index.exec('DROP TRIGGER conflict')
  expect(read('scripts/old.npc')).toBe(before)
  expect(read('pack/synth.pack')).toBe('2=beep\r\n0=snap')
  expect(read('pack/synth.order')).toBe('2\r\n0')
  expect(fs.existsSync(file(review.file))).toBe(false)
  const retry = await ws.previewArt(draft)
  await ws.saveArt(retry.reviewId)
  expect(ws.project().catalog.synth.find((d) => d.symbol === 'bell')?.fields.path).toBe(review.file)
  expect(ws.audio('synth', review.file).bytes).toEqual(draft.bytes)
  expect(ws.references('synth', 'bell')).toHaveLength(1)
  await expect(ws.previewArt(draft)).rejects.toThrow(/Duplicate/)
  await expect(
    ws.previewArt({ ...draft, symbol: 'horn', npc: { ...npc, parameter: 'unrelated' } }),
  ).rejects.toThrow()
  write('synth/BELL.synth', draft.bytes)
  write('synth/other.synth', '')
  const list = ws.media('synth')
  expect(list.find((m) => m.symbol === 'bell')?.issues).toContain('Duplicate basename')
  expect(list.find((m) => m.symbol === 'other')?.issues).toContain('Unregistered')
  expect(list.find((m) => m.symbol === 'beep')?.issues).toContain('Missing file')
  expect(() => ws.audio('synth', 'synth/../songs/secret.synth')).toThrow()
})

it('reads PPQN and tempo, rejects malformed tracks, unsupported timing and resource exhaustion', () => {
  const bytes = silentMidi()
  const midi = readMidi(bytes)
  expect(midi).toMatchObject({ duration: 0.5, tracks: 1, notes: [] })
  expect(midiPreview(midi, sampleRate).every((n) => !n)).toBe(true)
  for (let i = 0; i < bytes.length; i++) expect(() => readMidi(bytes.slice(0, i))).toThrow()
  const tempo = new Uint8Array([...bytes.slice(0, 21), 11, 0, 255, 81, 3, 15, 66, 64, ...bytes.slice(22)])
  expect(readMidi(tempo).duration).toBe(1)
  for (const [i, value] of [
    [0, 0],
    [9, 2],
    [11, 2],
    [12, 255],
    [13, 0],
    [21, 255],
    [24, 0],
    [25, 1],
  ]) {
    const bad = bytes.slice()
    bad[i] = value
    expect(() => readMidi(bad)).toThrow()
  }
  expect(() => readMidi(new Uint8Array(2 ** 20 + 1))).toThrow()
})

it('distinguishes media references from dialogue, other tuple columns and local variables', () => {
  fixture()
  const previews = (kind: 'synth' | 'midi', name: string) => ws.references(kind, name).map((m) => m.preview)
  expect(previews('synth', 'beep')).toEqual(['data=voice,other,beep', 'sound_synth(beep, 1, 0);'])
  expect(previews('synth', 'snap')).toEqual(['data=voice,beep,snap', 'param=attack_sound, snap'])
  expect(previews('midi', 'silence')).toHaveLength(3)
  expect(previews('midi', 'a quiet song')).toEqual(['~music_jingle("a quiet song");'])
})

it('uses one MIDI namespace, preserves bytes and resolves area and direct references', async () => {
  fixture()
  const song = { kind: 'midi' as const, category: 'song' as const, symbol: 'silence', bytes: silentMidi() }
  const pending = await ws.previewArt(song)
  expect(fs.readdirSync(file('songs'))).toEqual([])
  write('pack/midi.pack', '4=old\n9=other')
  await expect(ws.saveArt(pending.reviewId)).rejects.toThrow(/changed/)
  expect(fs.readdirSync(file('songs'))).toEqual([])
  const review = await ws.previewArt(song)
  await ws.saveArt(review.reviewId)
  await expect(ws.previewArt({ ...song, category: 'jingle' })).rejects.toThrow(/Duplicate/)
  await ws.saveArt((await ws.previewArt({ ...song, category: 'jingle', symbol: 'quiet' })).reviewId)
  expect(ws.media('midi').slice(-2)).toMatchObject([
    { id: 10, category: 'song', tracks: 1, duration: 0.5 },
    { id: 11, category: 'jingle', tracks: 1, duration: 0.5 },
  ])
  expect(ws.audio('midi', 'jingles/quiet.mid').bytes).toEqual(song.bytes)
  const matches = ws.references('midi', 'silence')
  expect(matches.some((m) => m.preview.includes('Map square'))).toBe(true)
  expect(matches.some((m) => m.preview.includes('midi_song'))).toBe(true)
  write('jingles/silence.mid', silentMidi())
  expect(ws.media('midi').filter((m) => m.issues.includes('Duplicate basename'))).toHaveLength(2)
  await expect(pickedAsset('midi', file('jingles/quiet.mid'))).resolves.toMatchObject({ bytes: song.bytes })
})

it('paints a middle frame with a continuous stroke, fill and transparent edge without disturbing neighbors', async () => {
  fixture()
  const source = new Jimp({ width: 12, height: 4, color: 0x337799ff })
  source.setPixelColor(0x12121200, 0, 0)
  const bytes = await source.getBuffer('image/png')
  write('sprites/magicon.png', bytes)
  write('sprites/meta/magicon.opt', '4x4\n')
  write('sprites/back.png', bytes)
  write('sprites/unknown.png', bytes)
  const sheet = await ws.sheet('sprite', 'magicon')
  expect(sheet.layout.count).toBe(3)
  const part = framePixels(sheet.image, sheet.layout, 1)
  pencil(part, 0, 15, transparent)
  flood(part, 3, 0x222222)
  expect(part.pixels[12]).toBe(0x337799)
  expect(part.pixels[5]).toBe(transparent)
  const draft = { kind: 'sprite' as const, symbol: 'magicon', frame: 1, part, version: sheet.version }
  const review = await ws.previewArt(draft)
  expect(review.palette).toMatchObject({ changed: 10, neighbors: [] })
  expect(fs.readFileSync(file(sheet.file))).toEqual(bytes)
  expect(ws.references('sprite', 'magicon', 1).map((m) => m.line)).toEqual([2, 4])
  await ws.saveArt(review.reviewId)
  const next = await ws.sheet('sprite', 'magicon')
  expect(next.image).toEqual(replaceFrame(sheet.image, sheet.layout, 1, part))
  expect((await Jimp.read(file(sheet.file))).getPixelColor(0, 0)).toBe(0x12121200)
  expect((await ws.sheet('sprite', 'back')).reason).toContain('Split')
  expect((await ws.sheet('sprite', 'unknown')).reason).toContain('Unknown')
  await expect(ws.previewArt(draft)).rejects.toThrow(/changed/)
  expect(() => layout(7, 5, '3x5')).toThrow()
  expect(() => layout(7, 5, 'bad')).toThrow()
})

it('rejects malformed, oversized and mismatched PNGs and previews the packed palette at its boundary', async () => {
  fixture()
  const source = new Jimp({ width: 64, height: 64, color: 0xff00ffff })
  for (let i = 0; i < 253; i++) source.setPixelColor(((i + 1) * 256 + 255) >>> 0, i % 64, Math.floor(i / 64))
  const bytes = await source.getBuffer('image/png')
  write('textures/old.png', bytes)
  const s = await ws.sheet('texture', 'old')
  const part = framePixels(s.image, s.layout, 0)
  const draft = { kind: 'texture' as const, symbol: 'old', version: s.version, frame: 0, part }
  await expect(ws.previewArt({ ...draft, part: { ...part, height: 128 } })).rejects.toThrow(/64/)
  part.pixels[255] = 0x555555
  const exact = await ws.previewArt(draft)
  expect(exact.palette).toMatchObject({ colors: 255, packedColors: 255 })
  part.pixels[260] = 0x555556
  const lossy = await ws.previewArt(draft)
  expect(lossy.palette?.colors).toBe(256)
  expect(lossy.palette?.packedColors).toBeLessThan(256)
  const reduced = matchPalette(part, s.image)
  expect(new Set(reduced.pixels).size).toBeLessThanOrEqual(254)
  expect(reduced.pixels[254]).toBe(transparent)
  expect(reduced.pixels[255]).not.toBe(transparent)
  expect(part.pixels[255]).toBe(0x555555)
  expect(() => flood(reduced, -1, 0)).toThrow()
  write('textures/old.png', await new Jimp({ width: 64, height: 64, color: 0 }).getBuffer('image/png'))
  await expect(ws.saveArt(lossy.reviewId)).rejects.toThrow(/changed/)
  expect(read('pack/texture.pack')).toBe('4=old\r\n')
  for (const invalid of [Buffer.alloc(20), Buffer.alloc(2 ** 20 + 1), bytes.subarray(0, -2)])
    await expect(replacement(invalid)).rejects.toThrow()
  const huge = Buffer.from(bytes)
  huge.writeUInt32BE(99999, 16)
  await expect(replacement(huge)).rejects.toThrow(/dimensions/)
  write('textures/old.png', huge)
  const project = ws.project()
  expect(project.diagnostics.some((d) => d.includes('textures/old.png'))).toBe(true)
  expect(project.textures.old).toBeUndefined()
  await expect(ws.sheet('texture', 'old')).rejects.toThrow(/dimensions/)
  write('large.obj', new Uint8Array(2 ** 20 + 1))
  await expect(pickedAsset('obj', file('large.obj'))).rejects.toThrow(/MiB/)
})

it('restores the original PNG when frame metadata changes during replacement', async () => {
  fixture()
  const source = await new Jimp({ width: 8, height: 4, color: 0x123456ff }).getBuffer('image/png')
  const png = 'sprites/magicon.png',
    meta = 'sprites/meta/magicon.opt'
  write(png, source)
  write(meta, '4x4\n')
  const sheet = await ws.sheet('sprite', 'magicon')
  const part = framePixels(sheet.image, sheet.layout, 1)
  part.pixels[0] = transparent
  const review = await ws.previewArt({
    kind: 'sprite',
    symbol: 'magicon',
    version: sheet.version,
    frame: 1,
    part,
  })
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementationOnce((from, to) => {
    rename(from, to)
    write(meta, '8x4\n')
  })
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/changed during save/)
  expect(fs.readFileSync(file(png))).toEqual(source)
  expect(read(meta)).toBe('8x4\n')
  expect(fs.readdirSync(file('sprites')).sort()).toEqual(['magicon.png', 'meta'])
})

it('uses the packer palette for a small sheet and reports affected adjacent frames', async () => {
  fixture()
  const image = new Jimp({ width: 16, height: 16, color: 0xff00ffff })
  for (let i = 1; i < 255; i++) image.setPixelColor((i * 0x1010100 + 255) >>> 0, i % 16, i >> 4)
  write('sprites/magicon.png', await image.getBuffer('image/png'))
  write('sprites/meta/magicon.opt', '8x8')
  const sheet = await ws.sheet('sprite', 'magicon')
  const part = framePixels(sheet.image, sheet.layout, 3)
  part.pixels[63] = 0xffffff
  const draft = { kind: 'sprite' as const, symbol: 'magicon', version: sheet.version, frame: 3, part }
  const { palette } = await ws.previewArt(draft)
  const expected = image.setPixelColor(0xffffffff, 15, 15).quantize({ colors: 255 })
  const rgb = Uint32Array.from({ length: 256 }, (_, i) => expected.getPixelColor(i % 16, i >> 4) >>> 8)
  expect(palette?.packed.pixels).toEqual(rgb)
  expect(palette?.neighbors.sort()).toEqual([0, 1, 2])
  expect((await ws.previewArt(draft)).palette).toEqual(palette)
})

it('rejects sprite trim offsets that cannot fit in the packed one-byte fields', async () => {
  fixture()
  const image = new Jimp({ width: 300, height: 1, color: 0xff00ffff })
  write('sprites/chatback.png', await image.getBuffer('image/png'))
  const sheet = await ws.sheet('sprite', 'chatback')
  const part = framePixels(sheet.image, sheet.layout, 0)
  const draft = { kind: 'sprite' as const, symbol: 'chatback', version: sheet.version, frame: 0, part }
  part.pixels[256] = 1
  await expect(ws.previewArt(draft)).rejects.toThrow(/offset/)
  part.pixels[255] = 1
  expect((await ws.previewArt(draft)).palette?.changed).toBe(2)
})

it('projects a bounded inventory icon and restores only the framing rows', () => {
  const bytes = encodeMesh(original)
  const models = { pyramid: bytes }
  const fields = { model: 'pyramid', '2dzoom': '4400', '2dyan': '204', '2dxan': '156' }
  const icon = inventoryIcon(models, fields)
  expect(icon.image).toMatchObject({ width: 32, height: 32 })
  expect(icon.image.pixels).toHaveLength(1024)
  expect(icon.empty || icon.clipped).toBe(false)
  expect(icon.image.pixels).toContain(transparent)
  expect(inventoryIcon(models, { ...fields, '2dzan': '130' }).image).not.toEqual(icon.image)
  expect(inventoryIcon(models, { ...fields, '2dzoom': '750' }).clipped).toBe(true)
  expect(inventoryIcon(models, { ...fields, '2dxof': '32767' }).empty).toBe(true)
  expect(iconSettings({ '2dyof': '65535' }).y).toBe(-1)
  expect(() => inventoryIcon(models, { model: 'absent' })).toThrow(/Missing inventory model/)
  expect(() => inventoryIcon(models, { ...fields, '2dxan': '2048' })).toThrow(/2047/)
  expect(() => inventoryIcon(models, { ...fields, '2dzoom': '1e999' })).toThrow(/65535/)
  const text =
    '[weapon]\r\nmodel=pyramid\r\n  2dxan = 156 // inline\r\nmanwear=sword,-1\r\niop2=Wield\r\n\r\n[next]\r\n2dxan=3\r\n'
  const draft = frameItem(text, 1, { '2dxan': '300', '2dyof': '-1', '2dzoom': '2300', manwear: 'different' })
  expect(record(draft, 1)?.fields).toHaveLength(6)
  expect(frameItem(draft, 1, { '2dxan': '156', '2dyof': undefined, '2dzoom': undefined })).toBe(text)
  expect(frameItem(text, 1, { '2dxan': '0' })).toBe(text.replace('156', '0'))
})

it('resolves nested client coordinates, clipping, tree selection, snap and precise line edits', () => {
  const text = [
    'width=512',
    'height=334',
    '[window]',
    'type=layer',
    'x=10',
    'y=5',
    'width=250',
    'height=100',
    '[frame]',
    'type=layer',
    'layer=window',
    'x=30',
    'width=60',
    'height=70',
    '[picture]',
    'type=graphic',
    'graphic=missing,0',
    'layer=frame',
    ' x = 12  // local offset',
    'width=36',
    'height=16',
    '[sibling]',
    'type=text',
    'layer=window',
    'width=30',
    'height=30',
    'x=5',
    'y=40',
    'text=Shop',
  ].join('\r\n')
  const scene = interfaceLayout(text, 'shop.if')
  expect(scene.warnings).toEqual([])
  const picture = scene.components[2]
  expect(picture).toMatchObject({
    depth: 2,
    bounds: { x: 52, y: 5, width: 36, height: 16 },
    parent: { x: 40, y: 5 },
    clipped: false,
  })
  expect(layoutAt(scene.components, 52, 5)).toBe(picture)
  expect(componentAtLine([...scene.components].reverse(), picture.definition.line + 2)).toBe(picture)
  expect(layoutAt(scene.components, 100, 5)).toBe(scene.components[0])
  const edit = layoutEdit(text, picture.definition, dragBounds(picture.local, 5, 0, false, 4))
  expect(edit).toBe(text.replace('12  //', '16  //'))
  const resize = layoutEdit(edit, picture.definition, dragBounds(picture.local, 16, 0, true, 4))
  expect(interfaceLayout(resize, 'shop.if').components[2].clipped).toBe(true)
  expect(() => layoutEdit(text, picture.definition, { x: 32768 })).toThrow()
  expect(() => layoutEdit(text, picture.definition, { height: 0 })).toThrow()
  expect(() => layoutEdit('\n' + text, picture.definition, { x: 1 })).toThrow(/moved/)
  const invalid = interfaceLayout(
    text
      .replace('layer=window', 'layer=frame')
      .replace('x=30', 'x=-99999')
      .replace('layer=window', 'layer=missing'),
    'shop.if',
  )
  expect(invalid.components).toHaveLength(4)
  expect(invalid.warnings.join(' ')).toMatch(/cycle/)
  expect(invalid.warnings.join(' ')).toMatch(/missing parent/)
  expect(invalid.warnings.join(' ')).toMatch(/invalid x/)
})

it('measures inventory outlines in client pixels and resizes them in whole slots', () => {
  const scene = interfaceLayout('[stock]\ntype=inv\nx=76\ny=65\nwidth=8\nheight=5\nmargin=15,15', 'shop.if')
  const grid = scene.components[0]
  expect(grid.bounds).toEqual({ x: 76, y: 65, width: 361, height: 220 })
  expect(layoutAt(scene.components, 436, 284)).toBe(grid)
  expect(layoutAt(scene.components, 437, 285)).toBeUndefined()
  expect(dragBounds(grid.local, 46, -46, true, 4, grid.stride)).toEqual({ width: 9, height: 4 })
  expect(dragBounds(grid.local, 4, 0, false, 4, grid.stride)).toEqual({ x: 80, y: 65 })
})

it('keeps hidden tooltip layers out of hit-testing until selected in the tree', () => {
  const text = [
    '[button]',
    'type=graphic',
    'width=20',
    'height=20',
    '[tip]',
    'type=layer',
    'hide=yes',
    'width=40',
    'height=40',
    '[caption]',
    'layer=tip',
    'type=text',
    'width=30',
    'height=20',
  ].join('\n')
  const { components } = interfaceLayout(text, 'test.if')
  expect(layoutAt(components, 10, 10)).toBe(components[0])
  expect(layoutAt(components, 10, 10, components[1])).toBe(components[2])
  expect(layoutAt(components, 35, 30, components[2])).toBe(components[1])
})

it('detects conflicting embedded IDs and rolls back animation registration, binary and sequence', async () => {
  fixture()
  const p = ws.project()
  const { keys } = timeline(p.catalog.seq[0], p.animations, p.animationIds)
  const input = {
    kind: 'motion' as const,
    symbol: 'wave',
    sequence: 'old',
    target: { kind: 'npc', symbol: 'old' },
    keys,
  }
  write('models/unused.anim', encodeSet({ ...set, frames: [{ ...set.frames[0], id: 13 }] }))
  await expect(ws.previewArt(input)).rejects.toThrow(/Frame ID 13/)
  fs.unlinkSync(file('models/unused.anim'))
  const review = await ws.previewArt(input)
  ws.index.exec(
    "CREATE TRIGGER conflict BEFORE INSERT ON sources BEGIN SELECT RAISE(ABORT,'index failed'); END",
  )
  await expect(ws.saveArt(review.reviewId)).rejects.toThrow(/index failed/)
  for (const patch of review.patches) {
    if (patch.create) expect(fs.existsSync(file(patch.file))).toBe(false)
    else expect(read(patch.file)).toBe(patch.before)
  }
  expect(fs.existsSync(file(review.file))).toBe(false)
})
