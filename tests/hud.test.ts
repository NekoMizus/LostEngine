import fs from 'node:fs'
import path from 'node:path'
import { Jimp } from 'jimp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyDraft } from '../apps/desktop/play-build.ts'
import { restore, saveHistory } from '../packages/core/backups.ts'
import { compileHud } from '../packages/core/create-hud.ts'
import type { HudDraft } from '../packages/core/hud.ts'
import { createProject, inspectTemplate } from '../packages/core/new-project.ts'
import { Workspace } from '../packages/core/project.ts'
import {
  checkPrayerSet,
  hudFile,
  hudPanel,
  hudPreferences,
  maxActions,
  maxOrbs,
  meterRatio,
  orbBounds,
  positionOrb,
  prefName,
  starterHud,
  validateHud,
  type HudOrb,
} from '../packages/formats/hud.ts'
import { orbNumber, orbText } from '../packages/ui/hud.ts'
import { projectFixture } from './team-fixture.ts'

it('keeps the entire orb and number inside the native panel, including odd diameters and snapped corners', () => {
  validateHud(starterHud())
  const { width, height, cx, cy, radius } = hudPanel
  const hp = starterHud().orbs[0]
  for (const size of [20, 29, 48]) {
    for (const number of ['value', 'percent', 'hidden'] as const) {
      for (const snap of [false, true]) {
        for (const x of [-50, cx, 250]) {
          for (const y of [-1, cy, 190]) {
            const o = positionOrb({ ...hp, size, number }, x, y, snap)
            const b = orbBounds(o)
            expect(b.height).toBe(size)
            expect(b.x).toBeGreaterThanOrEqual(0)
            expect(b.y).toBeGreaterThanOrEqual(0)
            expect(b.x + b.width).toBeLessThanOrEqual(width)
            expect(b.y + b.height).toBeLessThanOrEqual(height)
            validateHud({ version: 1, orbs: [o] })
          }
        }
      }
    }
  }
  for (const [x, y] of [
    [96, 52],
    [0, cy],
    [100, 162],
    [175, 44],
  ]) {
    const o = positionOrb(hp, x, y, true)
    expect(Math.abs(Math.hypot(o.x - cx, o.y - cy) - radius)).toBeLessThan(1)
  }
})

it('clamps only the fill and percent, preserves raw boosted values in tooltips and formats small numbers', () => {
  const hp = starterHud().orbs[0]
  const state = { value: 126, maximum: 99, active: false, primary: 0, prayers: 0 }
  expect(meterRatio(22, 88)).toBe(0.25)
  expect(meterRatio(-1, 100)).toBe(0)
  expect(meterRatio(126, 99)).toBe(1)
  expect(meterRatio(8, 0)).toBe(0)
  expect(orbNumber(hp, state)).toBe('126')
  expect(orbNumber({ ...hp, number: 'percent' }, state)).toBe('100%')
  for (let value = 0; value <= 100; value++)
    expect(orbNumber({ ...hp, number: 'percent' }, { ...state, value, maximum: 100 })).toBe(value + '%')
  expect(orbNumber({ ...hp, number: 'percent' }, { ...state, maximum: 0 })).toBe('–')
  expect(orbNumber({ ...hp, metric: null }, state)).toBe('')
  expect(orbNumber(hp, { ...state, value: 2345000 })).toBe('2m')
  expect(orbText({ ...hp, tooltip: 'Health' }, state)).toBe('Health · 126 / 99')
})

it('rejects malformed layouts, paths, unsupported metrics, invisible orbs and unbound actions', () => {
  const { orbs } = starterHud()
  const o = orbs[2],
    a = o.actions[0]
  const bad = [
    { id: '../orb' },
    { name: ' ' },
    { tooltip: '\n' },
    { id: 'x'.repeat(21) },
    { x: 0 },
    { size: 49 },
    { x: 39.5 },
    { fill: '#red' },
    { low: -1 },
    { metric: 'stat:bogus' },
    { maximum: NaN },
    { metric: 'varp:../key' },
    { icon: { symbol: '../back', frame: 1 } },
    { icon: { symbol: 'valid', frame: -1 } },
    { metric: null, icon: null },
    { meter: false, icon: null, number: 'hidden' },
    { actions: [a, a] },
    { primary: 2 },
    { actions: [{ ...a, kind: 'command' }] },
    { actions: [{ ...a, label: '' }] },
    { actions: [{ ...a, kind: 'script', procedure: 'hud_bad]()' }] },
    { actions: [{ ...a, kind: 'script', procedure: 'not_hud' }] },
    { actions: Array.from({ length: maxActions + 1 }, (_, i) => ({ ...a, id: i + 1 })) },
    { file: hudFile },
  ]
  for (const patch of bad)
    expect(() => validateHud({ version: 1, orbs: [{ ...o, ...patch } as HudOrb] })).toThrow()
  expect(() => validateHud({ version: 1, orbs: [o, o] })).toThrow(/unique/)
  expect(() => validateHud({ version: 1, orbs: Array(maxOrbs + 1).fill(o) })).toThrow(/at most/)
})

const variablePack = 'pack/varp.pack'
const starter = 'scripts/general/scripts/hud_hello.rs2'
const script = 'scripts/general/scripts/base.rs2'
const icon = 'sprites/staticons.png'
const controls = '[if_button,controls:com_4]\nreturn;\n[if_button,controls:com_5]\nreturn;\n'
const config = 'scripts/general/configs/stats.varp'
const baseVars =
  '[option_run]\n[charge]\ntype=int\n[object]\ntype=obj\n[flag]\ntype=boolean\n[prayer0]\n[prayer1]\n'
const identifiers = '0=option_run\r\n1=charge\r\n2=object\r\n3=flag\r\n4=prayer0\r\n5=prayer1'
const pack = '0=controls:com_4\n1=controls:com_5\n2=null:null\n3=null:null\n4=prayer:first\n5=prayer:second\n'

function custom(): HudDraft {
  const o = starterHud().orbs[0]
  o.metric = 'varbit:bonus'
  o.maximum = 'varp:charge'
  o.icon = { symbol: 'staticons', frame: 1 }
  o.actions = [
    { id: 20, kind: 'script', procedure: 'hud_hello', label: 'Greet' },
    { id: 21, kind: 'run', label: 'Run' },
  ]
  o.primary = 21
  o.selectable = true
  return { base: null, design: { version: 1, orbs: [o] }, starters: ['hud_hello'] }
}

describe('reviewed HUD files', () => {
  let f: ReturnType<typeof projectFixture>
  beforeEach(async () => {
    f = projectFixture()
    for (const dir of ['sprites/meta', 'scripts/general/scripts', 'scripts/general/configs'])
      fs.mkdirSync(f.full(dir), { recursive: true })
    f.write(variablePack, identifiers)
    f.write('pack/varbit.pack', '12=bonus\n')
    f.write('pack/interface.pack', pack)
    f.write(config, baseVars)
    f.write('scripts/bonus.varbit', '[bonus]\nbasevar=charge\nstartbit=0\nendbit=3\n')
    f.write(
      script,
      controls +
        '[proc,hud_old]\nreturn;\n[proc,hud_empty]()\nreturn;\n[proc,hud_value]()(int)\nreturn(1);\n[proc,hud_args]\n(int $n)\nreturn;\n',
    )
    const image = new Jimp({ width: 8, height: 4, color: 0x117799ff })
    image.setPixelColor(0x554433ff, 4, 0)
    const bytes = await image.getBuffer('image/png')
    for (const name of ['staticons', 'prayeron']) {
      f.write('sprites/' + name + '.png', bytes)
      f.write('sprites/meta/' + name + '.opt', '4x4')
    }
    f.write(
      'scripts/prayer.if',
      '[first]\nbuttontype=toggle\nscript1op1=pushvar,prayer0\n[second]\nbuttontype=toggle\nscript1op1=pushvar,prayer1\n',
    )
    f.write(
      'scripts/prayers.dbrow',
      '[alpha]\ntable=prayers\ndata=name,First\ndata=level,1\ndata=prayer,^first\ndata=prayer_deactivate,^second\n[beta]\ntable=prayers\ndata=name,Second\ndata=level,5\ndata=members,^true\ndata=prayer,^second\n',
    )
    f.write('scripts/prayers.constant', '^first=4\n^second=9\n')
    f.write(
      'scripts/prayer.rs2',
      '[proc,prayer_checks](dbrow $row)(boolean)\nreturn(true);\n[if_button,prayer:first]\nreturn;\n[if_button,prayer:second]\nreturn;\n',
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    f.close()
  })
  it('lists integer metrics, frame sheets and callable HUD procedures on every source profile', async () => {
    for (const rev of [225, 244, 245.2, 254, 274, 289, 291]) {
      const ws = new Workspace(f.root, rev)
      try {
        const info = ws.readHud()
        expect(info.design).toBeNull()
        expect(info.base).toBeNull()
        expect(info.varps).toContain('charge')
        expect(info.varps).toContain('flag')
        expect(info.varps).not.toContain('object')
        expect(info.varbits).toEqual(['bonus'])
        expect(info.maxima).toEqual({ 'varp:flag': 1, 'varbit:bonus': 15 })
        expect(info.sprites).toEqual(['prayeron', 'staticons'])
        expect(info.procedures.map((p) => p.name)).toEqual(['hud_old', 'hud_empty'])
        expect(info.issues).toEqual({ special: expect.stringContaining('sa_attack') })
        expect((await ws.sheet('sprite', 'staticons')).layout.count).toBe(2)
        expect((await ws.previewHud(custom())).patches).toHaveLength(4)
      } finally {
        ws.index.close()
      }
    }
    expect(await compileHud(f.root)).toBeUndefined()
  })

  it('uses inclusive bit widths and allows boolean meters without treating a flag as a saved preference', async () => {
    const { ws, write, read } = f
    const draft = custom()
    draft.design.orbs[0].maximum = 'varp:flag'
    write('scripts/bonus.varbit', '[bonus]\nbasevar=charge\nstartbit=5\nendbit=4\n')
    await expect(ws.previewHud(draft)).rejects.toThrow(/bit range/)
    write('scripts/bonus.varbit', '[bonus]\nbasevar=charge\nstartbit=5\nendbit=5\n')
    expect(ws.readHud().maxima['varbit:bonus']).toBe(1)
    await ws.saveHud((await ws.previewHud(draft)).reviewId)
    write(hudPreferences, read(hudPreferences).replace('type=int', 'type=boolean'))
    await expect(compileHud(f.root)).rejects.toThrow(/Invalid HUD preference/)
  })

  it('isolates a reviewed draft, records one restorable save and reuses settings after a rename', async () => {
    const { ws, root, storage, full, read } = f
    const draft = custom()
    const review = await ws.previewHud(draft)
    expect(review.patches.map((p) => p.file)).toEqual([starter, variablePack, hudPreferences, hudFile])
    expect(review.warnings).toEqual([])
    const copy = path.join(f.tmp, 'play')
    fs.cpSync(root, copy, { recursive: true })
    expect(() => applyDraft(ws, root, { hudReviewId: review.reviewId })).toThrow(/private copy/)
    await applyDraft(ws, copy, { hudReviewId: review.reviewId })
    expect((await compileHud(copy))?.icons['staticons,1'].pixels[0]).toBe(0x554433)
    expect(fs.existsSync(full(hudFile))).toBe(false)
    expect(saveHistory(storage, ws)).toEqual([])
    // Neither the caller's draft nor the returned review can modify the worker's saved batch.
    draft.design.orbs[0].name = 'Tampered'
    review.patches[0].after = 'bad'
    await expect(ws.saveHud('stale')).rejects.toThrow(/Review/)
    expect(await ws.saveHud(review.reviewId)).toBe(hudFile)
    await expect(ws.saveHud(review.reviewId)).rejects.toThrow(/Review/)
    expect(read(starter)).toContain('[proc,hud_hello]')
    expect(read(variablePack)).toBe(identifiers + '\r\n6=hud_hp_default\r\n')
    expect(read(hudPreferences)).toBe('[hud_hp_default]\ntype=int\nscope=perm\n')
    expect(ws.source(hudFile)).toBe(read(hudFile))
    const { base, design } = ws.readHud()
    expect(design).toEqual(custom().design)
    expect((await ws.previewHud({ base, design: design!, starters: [] })).patches).toEqual([])
    const [batch] = saveHistory(storage, ws)
    expect(batch.paths.sort()).toEqual([starter, variablePack, hudPreferences, hudFile].sort())
    design!.orbs[0].name = 'Charge'
    design!.orbs[0].actions.reverse()
    const update = await ws.previewHud({ base, design: design!, starters: [] })
    expect(update.patches.map((p) => p.file)).toEqual([hudFile])
    await ws.saveHud(update.reviewId)
    await expect(ws.previewHud({ base, design: design!, starters: [] })).rejects.toThrow(/changed outside/)
    restore(storage, ws, saveHistory(storage, ws)[0].id)
    expect(ws.readHud().design).toEqual(custom().design)
    restore(storage, ws, batch.id)
    expect(read(variablePack)).toBe(identifiers)
    for (const file of [starter, hudPreferences, hudFile]) expect(fs.existsSync(full(file))).toBe(false)
  })

  it('copies HUD sources, rejects raw settings patches, and disables a HUD without recycling variables', async () => {
    const { ws, root, tmp, write, read } = f
    await ws.saveHud((await ws.previewHud(custom())).reviewId)
    write('scripts/other.json', '{}')
    const { workspace: copy } = await createProject(inspectTemplate(root), tmp, { name: 'HUD copy' })
    try {
      expect(copy.readHud().design).toEqual(custom().design)
      expect(fs.existsSync(path.join(copy.root, 'scripts/other.json'))).toBe(false)
      expect(await compileHud(copy.root)).toEqual(await compileHud(root))
      for (const file of [hudPreferences, hudFile])
        expect(() => copy.save({ file, before: read(file), after: '' })).toThrow(/HUD Designer/)
      const empty = await copy.previewHud({
        base: copy.readHud().base,
        design: { version: 1, orbs: [] },
        starters: [],
      })
      await copy.saveHud(empty.reviewId)
      expect(await compileHud(copy.root)).toBeUndefined()
      expect(copy.source(hudPreferences)).toEqual(read(hudPreferences))
      expect(copy.source(starter)).toEqual(read(starter))
    } finally {
      copy.index.close()
    }
  })

  it('uses independent prayer masks and defaults, symmetric conflicts, membership and level requirements', async () => {
    const { ws, root, read } = f
    const o = starterHud().orbs[1]
    o.icon = null
    o.selectable = true
    const other = { ...o, id: 'second' }
    const review = await ws.previewHud({ base: null, starters: [], design: { version: 1, orbs: [o, other] } })
    expect(review.warnings).toEqual(['Prayer may cover Prayer.'])
    await ws.saveHud(review.reviewId)
    const packed = await compileHud(root)
    expect(Object.keys(packed!.icons)).toEqual(['prayeron,0', 'prayeron,1'])
    for (const orb of [o, other]) {
      for (const kind of ['default', 'prayers'] as const)
        expect(read(hudPreferences)).toContain('[' + prefName(orb, kind) + ']')
    }
    const { prayers } = packed!
    expect(prayers.map((p) => p.conflicts)).toEqual([2, 1])
    expect(checkPrayerSet(prayers, 0, 1, false)).toBe('')
    expect(checkPrayerSet(prayers, 1, 1, false)).toBe('')
    expect(checkPrayerSet(prayers, 2, 1, true)).toContain('level 5')
    expect(checkPrayerSet(prayers, 2, 5, false)).toContain('members')
    expect(checkPrayerSet(prayers, 3, 5, true)).toContain('Incompatible')
    for (const mask of [4, 5, -1, 1.2, Infinity])
      expect(checkPrayerSet(prayers, mask, 99, true)).toContain('Invalid')
  })

  it('invalidates reviews on stale assets, registrations, scripts, dependencies and copy drift', async () => {
    const { ws, root, read, write, full, tmp } = f
    for (const file of [config, script, variablePack, 'sprites/meta/staticons.opt', 'pack/interface.pack']) {
      const plan = await ws.previewHud(custom())
      const before = read(file)
      write(file, before + '\n')
      await expect(ws.saveHud(plan.reviewId)).rejects.toThrow(/changed outside/)
      write(file, before)
    }
    const plan = await ws.previewHud(custom())
    const copy = path.join(tmp, 'play')
    fs.cpSync(root, copy, { recursive: true })
    fs.appendFileSync(path.join(copy, script), '\n// drift')
    await expect(applyDraft(ws, copy, { hudReviewId: plan.reviewId })).rejects.toThrow(/changed outside/)
    write(icon, await new Jimp({ width: 8, height: 4, color: 0x113344ff }).getBuffer('image/png'))
    await expect(ws.saveHud(plan.reviewId)).rejects.toThrow(/changed outside/)
    expect(fs.existsSync(full(starter))).toBe(false)
    expect(read(variablePack)).toBe(identifiers)
  })

  it('prevents missing or invalid script bindings, overwrites, preference collisions and stale IDs', async () => {
    const { ws, root, write, read } = f
    await expect(ws.previewHud({ ...custom(), starters: ['hud_other'] })).rejects.toThrow(/bound/)
    for (const name of ['hud_value', 'hud_args', 'hud_missing']) {
      const draft = custom()
      draft.design.orbs[0].actions = [{ kind: 'script', id: 21, label: 'Cannot call', procedure: name }]
      draft.starters = []
      await expect(ws.previewHud(draft)).rejects.toThrow(/parameterless/)
    }
    const action = custom()
    action.design.orbs[0].maximum = 'varp:object'
    await expect(ws.previewHud(action)).rejects.toThrow(/integer/)
    action.design.orbs[0].maximum = 'varbit:unknown'
    await expect(ws.previewHud(action)).rejects.toThrow(/varbit/)
    write('scripts/other.varn', '[hud_hp_default]')
    await expect(ws.previewHud(custom())).rejects.toThrow(/already registered/)
    write('scripts/other.varn', '')
    const r = await ws.previewHud(custom())
    write(starter, '// Other author')
    await expect(ws.saveHud(r.reviewId)).rejects.toThrow(/exists/)
    expect(read(starter)).toBe('// Other author')
    write(hudFile, JSON.stringify(custom().design))
    await expect(compileHud(root)).rejects.toThrow(/parameterless/)
    write(starter, '[proc,hud_hello]\nreturn;')
    await expect(compileHud(root)).rejects.toThrow(/Missing HUD preference/)
    write(hudPreferences, '[hud_hp_default]\ntype=int\nscope=temp\n')
    write(variablePack, identifiers + '\n6=hud_hp_default\n')
    await expect(compileHud(root)).rejects.toThrow(/Invalid HUD preference/)
    write(hudFile, '{"version":2,"orbs":[]}')
    expect(() => ws.readHud()).toThrow(/hud.json/)
  })

  it('rolls back new procedures, IDs, and settings if the last write loses a race', async () => {
    const { ws, full, write, read } = f
    const plan = await ws.previewHud(custom())
    const link = fs.linkSync
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      if (to === full(hudFile)) write(hudFile, 'competing file')
      link(from, to)
    })
    await expect(ws.saveHud(plan.reviewId)).rejects.toThrow()
    expect(read(hudFile)).toBe('competing file')
    expect(read(variablePack)).toBe(identifiers)
    expect(fs.existsSync(full(hudPreferences))).toBe(false)
    expect(fs.existsSync(full(starter))).toBe(false)
  })
})
