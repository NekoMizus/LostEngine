import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import { gameplayScript } from '../packages/core/gameplay-scripts.ts'
import {
  gameSymbol,
  gameplayError,
  maxSkillXp,
  newGameplay,
  skillProgress,
  type Skill,
} from '../packages/core/gameplay.ts'
import { readMap } from '../packages/formats/map.ts'
import { foot } from './rig-fixture.ts'

const g: Skill = {
  ...(newGameplay('skill') as Skill),
  symbol: 'wayfinder',
  points: [{ x: 80, z: 80, level: 0 }],
}
it('previews cumulative thresholds, exact unlocks, jumps and the cap independently of the display name', () => {
  expect(gameplayError(g)).toBe('')
  expect(gameSymbol({ ...g, name: 'Surveying Two' })).toBe('skill_wayfinder')
  expect(skillProgress(g, 0)).toMatchObject({ level: 1, next: 10, unlocked: false })
  expect(skillProgress(g, 19)).toMatchObject({ level: 2, next: 20, unlocked: false })
  expect(skillProgress(g, 20)).toMatchObject({ level: 3, next: 35, unlocked: true })
  expect(skillProgress(g, 20 + g.advancedXp)).toMatchObject({ level: 5, next: undefined, unlocked: true })
  const thresholds = Array.from({ length: 99 }, (_, i) => (i === 98 ? maxSkillXp : i * 100))
  const big = { ...g, thresholds, ticks: 100, unlock: 99, xp: maxSkillXp }
  expect(gameplayError(big)).toBe('')
  for (const [i, xp] of thresholds.entries()) {
    expect(skillProgress(big, xp).level).toBe(i + 1)
    if (i) expect(skillProgress(big, xp - 1).level).toBe(i)
  }
  expect(skillProgress(big, 10 + maxSkillXp)).toMatchObject({ level: 99, xp: maxSkillXp, unlocked: true })
})

it('rejects invalid content syntax, hidden or duplicate actions, unusable unlocks and noninteger XP', () => {
  for (const patch of [
    { symbol: 'a'.repeat(25) },
    { symbol: '_foo' },
    { symbol: 'A' },
    { symbol: '../bad' },
    { symbol: 'a\nx' },
    { symbol: 42 },
    { name: 'abc\nop1=bad' },
    { name: 'bad"' },
    { training: 'hidden' },
    { training: 'Progress' },
    { advanced: 'EXAMINE' },
    { advanced: 'survey' },
    { advanced: 'Mark ' },
    { training: 'bad|label' },
    { advanced: '<script>' },
    { training: 'a'.repeat(17) },
    { advanced: undefined },
    { thresholds: null },
    { thresholds: [0] },
    { thresholds: [1, 2, 3] },
    { thresholds: [0, 5, 5] },
    { thresholds: [0, 10, 9] },
    { thresholds: [0, , 99] },
    { thresholds: [0, 1, 1.5] },
    { thresholds: [0, 1, maxSkillXp + 1] },
    { thresholds: Array.from({ length: 100 }, (_, i) => i) },
    { unlock: 1 },
    { unlock: 6 },
    { unlock: 2.5 },
    { ticks: 0 },
    { ticks: 101 },
    { ticks: NaN },
    { xp: 0 },
    { xp: -1 },
    { xp: 1.5 },
    { xp: '3' },
    { advancedXp: Infinity },
    { advancedXp: maxSkillXp + 1 },
    { advancedXp: 0 },
    { points: [] },
    { points: [...g.points, ...g.points] },
  ])
    expect(gameplayError({ ...g, ...patch } as Skill)).toBeTruthy()
})

describe('reviewed custom skills', () => {
  let root: string, ws: Workspace
  const file = (name: string) => path.join(root, name)
  function write(name: string, data: string | Uint8Array) {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true })
    fs.writeFileSync(file(name), data)
  }
  const read = (name: string) => fs.readFileSync(file(name), 'utf8')
  const map = 'maps/m1_1.jm2'
  const loc = 'scripts/general/configs/skill_wayfinder.loc'
  const script = 'scripts/general/scripts/skill_wayfinder.rs2'
  const chat = 'scripts/chat/message4.if'
  const engine = 'scripts/general/scripts/base.rs2'
  const xp = 'pack/varp.pack'
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'landmark-')))
    write(map, '==== MAP ====\r\n0 2 2: f1\r\n==== LOC ====\r\n')
    write('pack/npc.pack', '')
    write('pack/obj.pack', '')
    write('pack/loc.pack', '0=rock\r\n6=agility_ticketpillar')
    write('pack/model.pack', '1=foot')
    write(xp, '0=other\r\n2=lastcombat')
    write(
      'pack/interface.pack',
      '0=message4\n' + Array.from({ length: 5 }, (_, i) => i + 1 + '=message4:com_' + i).join('\n'),
    )
    write('models/foot.ob2', foot)
    write('scripts/general/configs/base.loc', '[agility_ticketpillar]\nmodel=foot\nop1=Tag\ncategory=other')
    write('scripts/base.varp', '[lastcombat]\nprotect=no')
    write(
      chat,
      Array.from({ length: 5 }, (_, i) => '[com_' + i + ']\ntype=text').join('\n') + '\nbuttontype=pause',
    )
    const commands =
      'weakqueue* clearqueue coord coordx coordy coordz distance map_clock loc_coord loc_find add sub min max mes tostring'
    write(
      engine,
      '[proc,mesbox]\n[proc,mesbox_page]\n' +
        commands
          .split(' ')
          .map((c) => '[command,' + c + ']')
          .join('\n'),
    )
    ws = new Workspace(root, 289)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    ws.index.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  it('protects both travel arrivals from landmarks at review and again before saving', () => {
    const route = 'scripts/general/scripts/travel_swift.rs2'
    const points = [79, 80, 89, 88].map((x) => ({ x, z: 80, level: 0 }))
    const text = gameplayScript({ kind: 'travel', name: 'Swift', coins: 0, members: false, points }, [])
    const original = read(map)
    write(route, '// $dest = 0_1_1_16_16;\nmes("$dest = 0_1_1_16_16;");\n$dest = 1_1_1_16_16;')
    const review = ws.previewGameplay(g)
    write(route, text)
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/arrival tile/)
    expect(read(map)).toBe(original)
    expect(fs.existsSync(file(script))).toBe(false)
    expect(read(xp)).toBe('0=other\r\n2=lastcombat')
    write(route, text.replaceAll('$dest = ', '$dest/* stop */=\n'))
    for (const index of [1, 3])
      expect(() => ws.previewGameplay({ ...g, points: [points[index]] })).toThrow(/arrival tile/)
    expect(ws.previewGameplay({ ...g, points: [{ ...points[1], z: 81 }] }).file).toBe(script)
  })
  it('reviews one atomic batch and refuses regeneration even after the script is edited', () => {
    const opts = {
      ...g,
      thresholds: [0, 1],
      ticks: 1,
      unlock: 2,
      training: 'Record',
      advanced: 'Plot',
      advancedXp: maxSkillXp,
    }
    const review = ws.previewGameplay(opts)
    expect(review.patches.map((p) => p.file)).toEqual([
      xp,
      loc.replace('.loc', '.varp'),
      'pack/loc.pack',
      loc,
      map,
      script,
    ])
    expect(fs.existsSync(file(script))).toBe(false)
    expect(read(xp)).toBe('0=other\r\n2=lastcombat')
    review.patches[0].after = 'tampered'
    opts.thresholds[1] = 9
    expect(ws.createGameplay(review.reviewId)).toBe(script)
    expect(read(xp)).toBe('0=other\r\n2=lastcombat\r\n3=skill_wayfinder_xp\r\n')
    expect(read('pack/loc.pack')).toMatch(/7=skill_wayfinder\r\n$/)
    expect(read(loc)).toContain('op1=Record\nop2=Plot\nop3=Progress')
    expect(read(loc)).not.toContain('category')
    expect(readMap(read(map)).locs[0]).toMatchObject({ x: 16, z: 16, level: 0, id: 7, shape: 10 })
    expect(read(script)).toContain('weakqueue*(skill_wayfinder_complete, 0)')
    expect(read(script)).toContain('if ($xp < 1) return(1, 1);')
    expect(read(script)).not.toMatch(/stat_(add|heal)|give.*xp|setstat|stat_advance/)
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/again/)
    write(script, '// edited script')
    expect(() => ws.previewGameplay({ ...g, name: 'New title' })).toThrow(/exists/)
    expect(read(script)).toBe('// edited script')
  })
  it('checks all action slots, global approaches, helpers and variable namespaces outside the old index', () => {
    const extra = 'scripts/extra.rs2'
    for (const header of [
      'oploc1,skill_wayfinder',
      'oploc2,skill_wayfinder',
      'aploc3,skill_wayfinder',
      'oploc3,_',
      'aploc1,_',
      'aploc2,_',
      'aploc3,_',
      'proc,skill_wayfinder_progress',
      'proc,skill_wayfinder_award',
      'proc,skill_wayfinder_level',
      'queue,skill_wayfinder_complete',
      'label,skill_wayfinder_begin',
    ]) {
      write(extra, '/* note */ [ ' + header + ' ]\nreturn;')
      expect(() => ws.previewGameplay(g)).toThrow(/Conflicting/)
    }
    write(extra, '// [oploc3,skill_wayfinder]\n[oploc2,_other]\nreturn;')
    for (const kind of ['varp', 'varn', 'varbit', 'vars']) {
      const target = 'scripts/extra.' + kind
      write(target, '[skill_wayfinder_xp]')
      expect(() => ws.previewGameplay(g)).toThrow(/declared/)
      write(target, '')
    }
    write('pack/varbit.pack', '123=skill_wayfinder_xp')
    expect(() => ws.previewGameplay(g)).toThrow(/registered/)
    write('pack/varbit.pack', '')
    write('pack/loc.pack', read('pack/loc.pack') + '\n7=skill_wayfinder')
    expect(() => ws.previewGameplay(g)).toThrow(/registered/)
  })
  it('blocks broken references, unavailable IDs, occupied tiles and other revisions', () => {
    for (const [name, value, reason] of [
      ['scripts/base.varp', '', /lastcombat/],
      [engine, read(engine).replace('[proc,mesbox]', ''), /mesbox/],
      [engine, read(engine).replace('[command,weakqueue*]', ''), /weakqueue/],
      [chat, read(chat).replace('pause', 'none'), /dialogue/],
      ['pack/interface.pack', '0=message4', /dialogue/],
      ['models/foot.ob2', 'bad', /model/],
      ['pack/model.pack', '', /model/],
      ['scripts/general/configs/base.loc', '', /agility_ticketpillar/],
      [xp, '32766=lastcombat', /available varp/],
      ['pack/loc.pack', '32766=agility_ticketpillar', /available loc/],
    ] as const) {
      const original = fs.readFileSync(file(name))
      write(name, value)
      expect(() => ws.previewGameplay(g)).toThrow(reason)
      write(name, original)
    }
    expect(() => ws.previewGameplay({ ...g, points: [{ x: 66, z: 66, level: 0 }] })).toThrow(/blocked/)
    ws.revision = 291
    expect(() => ws.previewGameplay(g)).toThrow(/289/)
  })
  it('requires a walkable side for operating the marker and allows one clear approach', () => {
    const square = (blocked: string[]) =>
      '==== MAP ====\n' + blocked.map((at) => '0 ' + at + ': f1\n').join('') + '==== LOC ====\n'
    const sides = ['16 15', '16 17', '15 16', '17 16']
    write(map, square(sides))
    expect(() => ws.previewGameplay(g)).toThrow(/walkable side/)
    write(map, square(sides.slice(1)))
    expect(ws.previewGameplay(g).patches).toHaveLength(6)
  })
  it('checks references, new handlers, edited files and IDs again before writing', () => {
    const initial = read(map)
    for (const name of [chat, engine, xp, 'pack/loc.pack', map]) {
      const original = read(name)
      const review = ws.previewGameplay(g)
      write(name, original + '\n')
      expect(() => ws.createGameplay(review.reviewId)).toThrow(/changed/)
      write(name, original)
      expect(fs.existsSync(file(script))).toBe(false)
    }
    const review = ws.previewGameplay(g)
    write('scripts/addition.rs2', '[proc,skill_wayfinder_progress]')
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/Conflicting/)
    write('scripts/addition.rs2', '')
    const fresh = ws.previewGameplay(g)
    write(loc, '// edited')
    expect(() => ws.createGameplay(fresh.reviewId)).toThrow(/exists/)
    expect(read(loc)).toBe('// edited')
    expect(read(map)).toBe(initial)
  })
  it('rolls back the landmark, scripts, definitions and both ID registrations together', () => {
    const review = ws.previewGameplay(g)
    const link = fs.linkSync
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      link(from, to)
      if (to === file(script)) write(chat, read(chat) + '\n')
    })
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/message4.if changed during save/)
    for (const p of review.patches) {
      if (p.create) expect(fs.existsSync(file(p.file))).toBe(false)
      else expect(read(p.file)).toEqual(p.before)
    }
    expect(ws.find('skill_wayfinder')).toEqual([])
  })
})
