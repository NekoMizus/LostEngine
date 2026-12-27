import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import { bossError, bossLife, lastRangedHp, newBoss, type Boss } from '../packages/core/boss.ts'
import { pulse } from './art-fixtures.ts'
import { foot, hinge } from './rig-fixture.ts'

const g = { ...newBoss(), name: 'North Gate', message: 'Say "hello" \\ captain!' }
it('only crosses below a strict percentage, latches through healing and skips lethal hits', () => {
  expect(bossLife(g, 50).ranged).toBe(false)
  const phase = bossLife(g, 49)
  expect(phase.ranged).toBe(true)
  expect(bossLife(g, 100, phase.ranged).ranged).toBe(true)
  expect(bossLife(g, 100).ranged).toBe(false)
  expect(bossLife(g, 0).ranged).toBe(false)
  for (const hp of [3, 9, 10, 29, 41, 99, 100, 101, 109, 4999, 5000]) {
    for (let threshold = 1; threshold < 100; threshold++) {
      const draft = { ...g, hp, threshold }
      const edge = lastRangedHp(draft)
      if (edge === 0) expect(bossError(draft)).toMatch(/living/)
      else {
        expect(bossError(draft)).toBe('')
        expect(edge * 100).toBeLessThan(hp * threshold)
        expect((edge + 1) * 100).toBeGreaterThanOrEqual(hp * threshold)
      }
    }
  }
})

it('rejects forged presets, script syntax, unreachable thresholds and invalid tick counts', () => {
  for (const patch of [
    { name: '../replace' },
    { message: '<p,hello>' },
    { message: 'one\ntwo' },
    { message: '  ' },
    { message: 'a'.repeat(81) },
    { threshold: 0 },
    { threshold: 100 },
    { threshold: 0.5 },
    { hp: 5001 },
    { hp: 2, threshold: 50 },
    { hp: NaN },
    { meleeTicks: 0 },
    { rangedTicks: 101 },
    { respawn: Infinity },
    { range: 11 },
    { ranged: -2 },
    { base: '[guard]' },
    { projectile: 'constructor' },
    { style: 'toString' },
    { shoot: 'x);npc_del;' },
    { strike: 'one,two' },
    { shoot: 'null' },
  ])
    expect(bossError({ ...g, ...patch } as Boss)).toBeTruthy()
})

describe('boss creation', () => {
  let root: string, ws: Workspace
  const file = (name: string) => path.join(root, name)
  function write(name: string, body: string | Uint8Array) {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true })
    fs.writeFileSync(file(name), body)
  }
  const read = (name: string) => fs.readFileSync(file(name), 'utf8')
  const npc = 'scripts/general/configs/guard.npc',
    script = 'scripts/general/scripts/base.rs2'
  const table = 'scripts/drop tables/scripts/guard.rs2'
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'encounter-')))
    write('maps/m1_1.jm2', '==== MAP ====\n==== LOC ====\n')
    write('pack/npc.pack', '0=guard1\r\n8=neighbor')
    write('pack/obj.pack', '0=bones')
    write('pack/loc.pack', '')
    write('pack/seq.pack', '0=human_sword_stab\n1=human_crossbow')
    write('pack/anim.pack', '11229=strike\n11230=shoot')
    write('pack/animset.pack', '1=hinge')
    write('pack/model.pack', '0=foot')
    write('pack/synth.pack', '0=crossbow')
    write('pack/synth.order', '0')
    write('pack/spotanim.pack', '0=crossbowbolt_launch\n1=crossbowbolt_travel')
    write('pack/varp.pack', '0=death\n1=com_defendanim')
    write('models/foot.ob2', foot)
    write('models/hinge.anim', hinge)
    write('synth/crossbow.synth', pulse())
    write('scripts/base.obj', '[bones]\nname=Bones')
    write('scripts/base.seq', '[human_sword_stab]\nframe1=strike\n[human_crossbow]\nframe1=shoot')
    write(
      'scripts/base.spotanim',
      '[crossbowbolt_launch]\nmodel=foot\nanim=human_crossbow\n[crossbowbolt_travel]\nmodel=foot',
    )
    write('scripts/base.varp', '[death]\n[com_defendanim]')
    write(
      'scripts/base.varn',
      '[npc_action_delay]\n[npc_attacking_uid]\n[npc_aggressive_player]\n[npc_poison]',
    )
    write('scripts/base.constant', '^true = 1\n^stab_style = 0\n^ranged_style = 3')
    const types: Record<string, string> = {
      int: 'attackrate damagetype attackbonus strengthbonus rangeattack rangebonus stabdefence slashdefence crushdefence rangedefence magicdefence combat_xp_multiplier poison_severity npc_forcemulti',
      seq: 'attack_anim rangeattack_anim defend_anim death_anim',
      synth: 'attack_sound defend_sound death_sound rangeattack_sound',
      spotanim: 'proj_launch proj_travel',
      namedobj: 'death_drop',
    }
    write(
      'scripts/base.param',
      Object.entries(types)
        .flatMap(([type, names]) => names.split(' ').map((name) => '[' + name + ']\ntype=' + type))
        .join('\n') + '\ndefault=bones',
    )
    write(
      npc,
      '[guard1]\nname=Guard\ncategory=guard\nmodel1=foot\nop2=Attack\nop3=Pickpocket\nparam=retreat,20\nparam=attackrate,6\nparam=strengthbonus,5\n[neighbor]\ncategory=guard',
    )
    const procs =
      'npc_default_retaliate npc_default_retaliate_ap npc_default_damage npc_default_death npc_default_attack npc_meleeattack npc_poison_timer npc_player_hit_roll npc_ranged_maxhit npc_check_notcombat npc_check_notcombat_self playerhit_n_ranged npc_poison_player player_projectile npc_death'
    write(
      script,
      '[ai_spawn,_]\n[ai_queue3,_]\n[opnpc2,_]\n[apnpc2,_]\n// [ai_queue2,guard1]\n' +
        procs
          .split(' ')
          .map((name) => '[proc,' + name + ']')
          .join('\n'),
    )
    write(table, '[ai_queue3,_guard]\n~npc_death;')
    ws = new Workspace(root, 289)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    ws.index.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  it('allocates only a new NPC and per-instance flag and preserves category ownership', () => {
    const before = [npc, table, script, 'maps/m1_1.jm2'].map(read)
    const review = ws.previewGameplay(g)
    expect(review).not.toHaveProperty('inputs')
    expect(review.patches).toHaveLength(4)
    expect(review.links?.join('\n')).toContain('[ai_queue3,_guard]')
    expect(review.links?.join('\n')).toContain('bones · #0')
    expect(read('pack/npc.pack')).not.toContain('boss')
    const generated = read(ws.createGameplay(review.reviewId))
    expect([npc, table, script, 'maps/m1_1.jm2'].map(read)).toEqual(before)
    expect(read('pack/npc.pack')).toBe('0=guard1\r\n8=neighbor\r\n9=boss_north_gate\r\n')
    expect(read('scripts/general/configs/boss_north_gate.varn')).toBe('[boss_north_gate_phase]\ntype=int\n')
    const def = read('scripts/general/configs/boss_north_gate.npc')
    expect(def).toContain('category=guard')
    expect(def).toContain('param=strengthbonus,5')
    expect(def).not.toMatch(/retreat|attackrate,6|Pickpocket/)
    expect(generated).toContain('npc_say("Say \\"hello\\" \\\\ captain!");')
    expect(generated).toContain('~npc_default_damage(last_int);')
    expect(generated).toContain('~npc_player_hit_roll(^ranged_style)')
    expect(generated).not.toMatch(/\[ai_queue3,|\[ai_spawn,|obj_add|npc_del|npc_heropoints/)
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/Review/)
    expect(() => ws.previewGameplay(g)).toThrow(/exists/)
  })
  it('copies only effective combat overrides and sequences from repeated rows', () => {
    write(
      npc,
      read(npc).replace(
        'param=strengthbonus,5',
        'param=strengthbonus,5\nparam=strengthbonus,8\nreadyanim=unused\nreadyanim=human_crossbow',
      ),
    )
    const config = ws.previewGameplay(g).patches.find((p) => p.file.endsWith('.npc'))!.after
    expect(config).not.toMatch(/strengthbonus,5|readyanim=unused/)
    expect(config).toContain('param=strengthbonus,8')
    expect(config).toContain('readyanim=human_crossbow')
  })
  it('resolves base symbols with spaces without using them as generated identifiers', () => {
    write(npc, read(npc).replace('[guard1]', '[test guard]'))
    write('pack/npc.pack', read('pack/npc.pack').replace('guard1', 'test guard'))
    const review = ws.previewGameplay({ ...g, base: 'test guard' })
    expect(review.links?.[0]).toContain('test guard')
    expect(review.patches.find((p) => p.file === review.file)?.after).not.toContain('test guard')
    write('scripts/conflict.rs2', '[ai_queue1,test guard]')
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/Conflicting/)
  })
  it('rolls back all four files if a linked model changes during publication', () => {
    const review = ws.previewGameplay(g)
    const link = fs.linkSync
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      link(from, to)
      if (to === file(review.file)) write('models/foot.ob2', Uint8Array.of(0))
    })
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/foot.ob2 changed during save/)
    for (const p of review.patches) {
      if (p.create) expect(fs.existsSync(file(p.file))).toBe(false)
      else expect(read(p.file)).toBe(p.before)
    }
    expect(ws.find('boss_north_gate')).toEqual([])
  })
  it('rejects direct, category, variable and generated symbol conflicts even outside the editor index', () => {
    const other = 'scripts/extra.rs2'
    for (const header of [
      'ai_queue3,guard1',
      'ai_spawn,guard1',
      'ai_queue1,_guard',
      'ai_timer,_guard',
      'opnpc2,_guard',
      'ai_applayer2,guard1',
      'proc,boss_north_gate_shot',
      'ai_opplayer2,boss_north_gate',
    ]) {
      write(other, '/* test */ [ ' + header + ' ]\nreturn;')
      expect(() => ws.previewGameplay(g)).toThrow(/Conflicting/)
    }
    write(other, '// [ai_timer,_guard]')
    write('scripts/extra.varp', '[boss_north_gate_phase]')
    expect(() => ws.previewGameplay(g)).toThrow(/declared/)
    write('scripts/extra.varp', '')
    write('pack/npc.pack', read('pack/npc.pack') + '\n2047=last')
    expect(() => ws.previewGameplay(g)).toThrow(/available/)
  })
  it('checks linked sequences, effects, models, sounds, frames, drops and procedures', () => {
    for (const [name, match] of [
      ['scripts/base.spotanim', /spotanim/],
      ['scripts/base.seq', /seq/],
      ['models/foot.ob2', /model/],
      ['synth/crossbow.synth', /synth/],
      ['pack/synth.order', /order/],
      ['models/hinge.anim', /frame/],
      ['scripts/base.obj', /bones/],
      ['scripts/base.constant', /constant/],
      ['scripts/base.varn', /varn/],
    ] as const) {
      const saved = fs.readFileSync(file(name))
      if (name.endsWith('.order')) write(name, '')
      else fs.unlinkSync(file(name))
      expect(() => ws.previewGameplay(g)).toThrow(match)
      write(name, saved)
    }
    write(script, read(script).replace('[proc,npc_player_hit_roll]', ''))
    expect(() => ws.previewGameplay(g)).toThrow(/npc_player_hit_roll/)
  })
  it('invalidates stale reviews on binary, death table or ownership changes without publishing', () => {
    const pack = read('pack/npc.pack')
    const review = ws.previewGameplay(g)
    const bytes = pulse()
    bytes[4]++
    write('synth/crossbow.synth', bytes)
    expect(() => ws.createGameplay(review.reviewId)).toThrow(/changed/)
    const retry = ws.previewGameplay(g)
    write(table, read(table) + '\n// Modified')
    expect(() => ws.createGameplay(retry.reviewId)).toThrow(/changed/)
    const last = ws.previewGameplay(g)
    write('scripts/other.rs2', '[ai_queue1,boss_north_gate]')
    expect(() => ws.createGameplay(last.reviewId)).toThrow(/Conflicting/)
    expect(read('pack/npc.pack')).toBe(pack)
    expect(fs.existsSync(file(review.file))).toBe(false)
  })
})
