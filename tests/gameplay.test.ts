import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import {
  coord,
  gameplayError,
  newShot,
  patrolLegs,
  sceneFrame,
  sceneLength,
  type Gameplay,
} from '../packages/core/gameplay.ts'
import { readMap } from '../packages/formats/map.ts'

let ws: Workspace
let root: string
const full = (file: string) => path.join(root, file)
const read = (file: string) => fs.readFileSync(full(file), 'utf8')
function write(file: string, body: string) {
  fs.mkdirSync(path.dirname(full(file)), { recursive: true })
  fs.writeFileSync(full(file), body)
}
const map = 'maps/m1_1.jm2',
  dest = 'maps/m2_1.jm2'
const p = (x: number, z: number, level = 0) => ({ x, z, level })
const travel: Gameplay = {
  kind: 'travel',
  name: 'Night Boat',
  coins: 3,
  members: true,
  points: [p(80, 80), p(81, 80), p(128, 80), p(129, 80)],
}
const patrol: Gameplay = {
  kind: 'patrol',
  name: 'Guard',
  mode: 'loop',
  spawn: { line: 5, id: 1, symbol: 'guard' },
  points: [p(70, 70), p(73, 70), p(73, 73)],
  waits: [0, 2, 0],
}
const scene: Gameplay = {
  kind: 'cutscene',
  name: 'Watch',
  shots: [
    { ...newShot(), duration: 2, line: 'Say "hi"' },
    { ...newShot(), delay: 1, duration: 1 },
  ],
  points: [p(80, 80), p(75, 78), p(81, 80), p(81, 78), p(80, 80)],
}
const course: Gameplay = {
  kind: 'course',
  name: 'Race',
  checkpoints: 2,
  limit: 12,
  message: 'Well done!',
  points: [p(80, 80), p(82, 80), p(83, 83), p(85, 80), p(84, 80)],
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gameplay-')))
  write(map, '==== MAP ====\r\n0 7 6: f1\r\n==== LOC ====\r\n==== NPC ====\r\n0 6 6: 1\r\n0 9 8: 1\r\n')
  write(dest, '==== MAP ====\n==== LOC ====\n')
  write('maps/labels.txt', '')
  for (const k of ['flo', 'texture', 'anim', 'seq']) write('pack/' + k + '.pack', '0=normal\n')
  write('pack/model.pack', '0=body\n1=marker\n')
  write('models/body.ob2', 'body')
  write('models/marker.ob2', 'marker')
  write('pack/npc.pack', '0=seaman_lorris\r\n1=guard\r\n9=island_ferryman')
  write('pack/loc.pack', '2=agility_ticketpillar\n3=wall\n')
  write('pack/obj.pack', '1=coins\n')
  write('pack/varp.pack', '5=lastcombat\n')
  write('pack/inv.pack', '0=inv\n')
  write(
    'scripts/general/configs/base.npc',
    '[seaman_lorris]\nmodel1=body\ncategory=sailor\nop1=Talk-to\n[guard]\nmodel1=body\nwalkanim=normal\nwanderrange=0\n[island_ferryman]\nop1=Travel',
  )
  write('scripts/base.loc', '[agility_ticketpillar]\nmodel=marker\nop1=Tag\n[wall]\nwidth=2\n')
  write('scripts/base.obj', '[coins]\nstackable=yes\n')
  write('scripts/base.inv', '[inv]\nsize=28\n')
  write('scripts/base.varn', '[npc_lastcombat]\n[npc_poison]\n')
  write('scripts/base.varp', '[lastcombat]\n')
  write(
    'scripts/general/scripts/sailors.rs2',
    '[opnpc1,island_ferryman]\nreturn;\n[proc,npc_poison_timer]\nreturn;\n',
  )
  ws = new Workspace(root, 289)
})
afterEach(() => {
  vi.restoreAllMocks()
  ws.index.close()
  fs.rmSync(root, { recursive: true, force: true })
})

it('registers both ends, leaves island ownership alone and groups a second route on one square', () => {
  const island = read('scripts/general/scripts/sailors.rs2')
  const review = ws.previewGameplay(travel)
  expect(review.warnings.length).toBeGreaterThan(0)
  expect(review.patches.map((p) => p.file)).toContain(dest)
  const file = ws.createGameplay(review.reviewId)
  expect(read(file)).toContain('$dest = 0_2_1_1_16;')
  expect(read(file).indexOf('map_members')).toBeLessThan(read(file).indexOf('inv_del'))
  expect(read('pack/npc.pack')).toMatch(/\r?\n10=travel_night_boat\r?\n$/)
  expect(ws.region('m1_1').m2_1.spawns[0].id).toBe(10)
  expect(() => ws.previewGameplay({ ...travel, name: 'Night-Boat' })).toThrow(/exists/)
  const local = {
    ...travel,
    name: 'Day',
    coins: 0,
    members: false,
    points: [p(82, 82), p(83, 82), p(84, 82), p(85, 82)],
  }
  const second = ws.previewGameplay(local)
  expect(second.patches.filter((p) => p.file === map)).toHaveLength(1)
  expect(read(ws.createGameplay(second.reviewId))).not.toMatch(/coins|map_members/)
  expect(readMap(read(map)).spawns.map((r) => r.id)).toEqual([1, 1, 10, 11, 11])
  expect(read('scripts/general/scripts/sailors.rs2')).toBe(island)
})

it('refuses blocked, reserved, occupied, overlapping and nonadjacent endpoints', () => {
  for (const pair of [
    [p(70, 70), p(70, 71)],
    [p(71, 70), p(72, 70)],
    [p(80, 80), p(80, 80)],
    [p(80, 80), p(80, 82)],
    [p(3027, 3210), p(3027, 3211)],
    [p(80, 80), p(81, 80, 1)],
  ])
    expect(() => ws.previewGameplay({ ...travel, points: [...pair, ...travel.points.slice(2)] })).toThrow()
  expect(() =>
    ws.previewGameplay({ ...travel, points: [p(80, 80, 1), p(81, 80, 1), ...travel.points.slice(2)] }),
  ).toThrow(/no floor/)
  write(dest, read(dest) + '0 2 16: 3 10 1\n')
  expect(() =>
    ws.previewGameplay({ ...travel, points: [...travel.points.slice(0, 2), p(131, 81), p(130, 81)] }),
  ).toThrow(/blocked/)
  write(dest, '==== MAP ====\n==== LOC ====\n0 0 16: 3 0 2\n')
  expect(() => ws.previewGameplay(travel)).toThrow()
})

it('rechecks even an arrival-only square and consumes a failed review', () => {
  const r = ws.previewGameplay({ ...travel, points: [...travel.points.slice(0, 2), p(127, 80), p(128, 80)] })
  expect(r.patches.some((p) => p.file === dest)).toBe(false)
  write(dest, read(dest) + '\n')
  expect(() => ws.createGameplay(r.reviewId)).toThrow(/changed outside/)
  expect(() => ws.createGameplay(r.reviewId)).toThrow(/again/)
  for (const item of r.patches)
    if (item.create) expect(fs.existsSync(full(item.file))).toBe(false)
    else expect(read(item.file)).toBe(item.before)
})

it('rolls back a crossing if a read-only landing changes during publication', () => {
  const r = ws.previewGameplay({ ...travel, points: [...travel.points.slice(0, 2), p(127, 80), p(128, 80)] })
  const external = read(dest) + '\n'
  const link = fs.linkSync
  vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
    link(from, to)
    if (to === full(r.file)) write(dest, external)
  })
  expect(() => ws.createGameplay(r.reviewId)).toThrow(/m2_1.jm2 changed during save/)
  expect(read(dest)).toBe(external)
  expect(ws.files).not.toContain(r.file)
  for (const item of r.patches) {
    if (item.create) expect(fs.existsSync(full(item.file))).toBe(false)
    else expect(read(item.file)).toBe(item.before)
  }
})

it('checks large footprints anchored on another map and protects an earlier landing', () => {
  write(map, read(map).replace('==== NPC ====', '0 63 16: 3 10 0\n==== NPC ===='))
  write('scripts/base.loc', read('scripts/base.loc').replace('width=2', 'width=16'))
  expect(() =>
    ws.previewGameplay({ ...travel, points: [...travel.points.slice(0, 2), p(140, 81), p(140, 80)] }),
  ).toThrow(/Arrival.*blocked/)
  write('scripts/base.loc', read('scripts/base.loc').replace('width=16', 'width=1'))
  ws.createGameplay(ws.previewGameplay(travel).reviewId)
  expect(() =>
    ws.previewGameplay({ ...travel, name: 'Other', points: [p(81, 80), p(82, 80), p(80, 92), p(81, 92)] }),
  ).toThrow(/arrival tile/)
})

it('uses checked turns around a blocker, reverses along stops and only changes the chosen row', () => {
  const region = ws.region('m1_1')
  const legs = patrolLegs(
    { ...patrol, mode: 'reverse' },
    region,
    {
      definitions: new Map(),
      names: new Set(),
    },
    [],
  )
  expect(legs.map((l) => [l.from, l.to])).toEqual([
    [0, 1],
    [1, 2],
    [2, 1],
    [1, 0],
  ])
  expect(legs[0].warning).toMatch(/blocked/)
  expect(legs[0].path).not.toContainEqual(p(71, 70))
  const r = ws.previewGameplay(patrol)
  expect(r.warnings.join()).toMatch(/blocked/)
  const script = read(ws.createGameplay(r.reviewId))
  expect(script).toMatch(/npc_settimer\(2\)/)
  expect(script).toMatch(/lineofwalk/)
  expect(script).not.toContain('npc_tele')
  expect(readMap(read(map)).spawns.map((s) => s.id)).toEqual([10, 1])
  expect(read('scripts/general/configs/base.npc')).not.toContain('timer')
})

it('rejects unknown patrol territory, conflicting handlers, changed spawns and trapped turns', () => {
  const unknown = { ...patrol, points: [p(70, 70), p(63, 70)], waits: [0, 0] }
  expect(
    patrolLegs(unknown, ws.region('m1_1'), { definitions: new Map(), names: new Set() }, [])[0].error,
  ).toMatch(/Unknown/)
  write('scripts/other.rs2', '[ai_timer,guard]\nreturn;')
  expect(() => ws.previewGameplay(patrol)).toThrow(/conflicting/)
  write('scripts/other.rs2', '[ai_timer,patrol_guard]\nreturn;')
  expect(() => ws.previewGameplay(patrol)).toThrow(/Conflicting/)
  write('scripts/other.rs2', '// [ai_timer,patrol_guard]')
  expect(() => ws.previewGameplay({ ...patrol, spawn: { ...patrol.spawn!, line: 6 } })).toThrow(/changed/)
  const blocked = read(map).replace('==== LOC ====', '0 5 6: f1\n0 6 5: f1\n0 6 7: f1\n==== LOC ====')
  write(map, blocked)
  expect(() => ws.previewGameplay({ ...patrol, spawn: { ...patrol.spawn!, line: 8 } })).toThrow(/Unreachable/)
})

it('routes around a stationary twin and never crosses a gap between upper floors', () => {
  const catalog = { definitions: new Map(), names: new Set<string>() }
  const npcs = ws.project().catalog.npc
  const region = ws.region('m1_1')
  const legs = patrolLegs(patrol, region, catalog, npcs)
  expect(legs[1].warning).toMatch(/blocked/)
  expect(legs[1].path).not.toContainEqual(p(73, 72))
  expect(legs[2].path.at(-1)).toEqual(p(70, 70))
  expect(region.m1_1.land.size).toBe(1)
  const upper = { ...patrol, points: [p(70, 70, 1), p(72, 70, 1)], waits: [0, 0] }
  write(map, '==== MAP ====\n1 6 6: u1\n1 8 6: u1\n==== LOC ====\n')
  expect(patrolLegs(upper, ws.region('m1_1'), catalog, npcs)[0].error).toMatch(/Unreachable/)
})

it('refuses shadowing approach handlers and NPC IDs outside the 289 client packet', () => {
  write('scripts/overrides.rs2', '[apnpc1,_]\nreturn;\n')
  expect(() => ws.previewGameplay(scene)).toThrow(/approach/)
  write('scripts/overrides.rs2', '[aploc2,_]\nreturn;\n')
  expect(() => ws.previewGameplay(course)).toThrow(/approach/)
  write('pack/npc.pack', read('pack/npc.pack') + '\n2047=last_slot\n')
  expect(() => ws.previewGameplay(travel)).toThrow(/available npc IDs/)
})

it('orders shot delays, holds the previous view and generates cleanup on interruption', () => {
  expect(sceneLength(scene.shots)).toBe(4)
  expect(sceneFrame(scene, 2)).toMatchObject({ index: 0, line: '' })
  expect(sceneFrame(scene, 3)).toMatchObject({ index: 1, progress: 0 })
  expect(sceneFrame(scene, 4)).toBeUndefined()
  const script = read(ws.createGameplay(ws.previewGameplay(scene).reviewId))
  expect(script).toContain('Say \\"hi\\"')
  expect(script.indexOf('cam_moveto(' + coord(scene.points[1]))).toBeLessThan(
    script.indexOf('cam_moveto(' + coord(scene.points[3])),
  )
  expect(script).toContain('cam_reset;')
  expect(script).not.toContain('p_teleport')
})

it('validates camera bounds, time and script fields before allocating files', () => {
  expect(gameplayError({ ...scene, points: [p(125, 80), ...scene.points.slice(1)] })).toMatch(/14/)
  expect(gameplayError({ ...scene, points: [p(80, 80), p(81, 80), ...scene.points.slice(2)] })).toMatch(
    /different/,
  )
  for (const shot of [{ line: '<bad>' }, { height: -1 }, { delay: 51 }, { duration: 0 }]) {
    expect(gameplayError({ ...scene, shots: [{ ...newShot(), ...shot }, newShot()] })).toBeTruthy()
  }
  for (const options of [
    { ...travel, name: 'a\nname' },
    { ...travel, coins: -1 },
    { ...course, message: '<bad>' },
    { ...course, limit: 0 },
    { ...course, points: [...course.points.slice(0, -1), p(71, 70)] },
  ])
    expect(() => ws.previewGameplay(options)).toThrow()
  ws.revision = 225
  expect(() => ws.previewGameplay(course)).toThrow(/289/)
})

it('requires registered assets, available variables and an unclaimed target', () => {
  write('scripts/existing.varn', '[course_race_next]')
  expect(() => ws.previewGameplay(course)).toThrow(/declared/)
  write('scripts/existing.varn', '')
  write('scripts/existing.rs2', '[aploc1,course_race]')
  expect(() => ws.previewGameplay(course)).toThrow(/handler/)
  write('scripts/existing.rs2', '[oploc2,course_race_check_2]')
  expect(() => ws.previewGameplay(course)).toThrow(/handler/)
  write('scripts/existing.rs2', '')
  fs.unlinkSync(full('models/marker.ob2'))
  expect(() => ws.previewGameplay(course)).toThrow(/model/)
})

it('places named course markers across two squares and keeps the return tile clear', () => {
  const r = ws.previewGameplay({
    ...course,
    points: [p(120, 80), p(127, 80), p(129, 80), p(132, 80), p(134, 80)],
  })
  expect(r.patches.filter((p) => p.file.startsWith('maps/'))).toHaveLength(2)
  const script = read(ws.createGameplay(r.reviewId))
  expect(script).toContain('if (loc_coord = 0_2_1_1_16) ~course_race_tag(2);')
  expect(read('scripts/general/configs/course_race.loc')).toContain('name=Race - Finish')
  expect(read('pack/loc.pack')).toContain(
    '4=course_race\n5=course_race_check_1\n6=course_race_check_2\n7=course_race_finish',
  )
  const region = ws.region('m1_1')
  expect(region.m1_1.locs.map((l) => l.id)).toEqual([4, 5])
  expect(region.m2_1.locs.map((l) => [l.id, l.x])).toEqual([
    [6, 1],
    [7, 4],
  ])
})

it('rolls back every course placement, allocation and definition when script publication fails', () => {
  const r = ws.previewGameplay(course)
  const link = fs.linkSync
  vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
    if (to === full(r.file)) throw Error('late conflict')
    link(from, to)
  })
  expect(() => ws.createGameplay(r.reviewId)).toThrow(/late conflict/)
  for (const item of r.patches) {
    if (item.create) expect(fs.existsSync(full(item.file))).toBe(false)
    else expect(read(item.file)).toBe(item.before)
  }
  expect(ws.find('course_race')).toEqual([])
  expect(ws.files).not.toContain(r.file)
})
