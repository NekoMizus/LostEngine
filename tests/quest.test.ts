import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Workspace } from '../packages/core/project.ts'
import { handIn, questScript, replies, stackLimit, type QuestOptions } from '../packages/formats/quest.ts'

const q: QuestOptions = {
  title: 'Fresh Baking',
  symbol: 'bake',
  npc: 'seth',
  folder: 'scripts/general/scripts',
  required: [
    { symbol: 'egg', count: 2 },
    { symbol: 'pot_flour', count: 1 },
  ],
  reward: { symbol: 'coins', count: 100 },
  journal: true,
  description: 'Bring eggs and flour.',
  dialogue: replies,
}
const list = 'scripts/player/interfaces/questlist.if'
const progress = q.folder + '/quests.rs2'
const config = 'scripts/general/configs/quest_bake.varp'
let ws: Workspace
let root: string
const full = (file: string) => path.join(root, file)
function write(file: string, body: string) {
  fs.mkdirSync(path.dirname(full(file)), { recursive: true })
  fs.writeFileSync(full(file), body)
}
const read = (file: string) => fs.readFileSync(full(file), 'utf8')
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'quest-')))
  for (const k of ['loc', 'model', 'texture', 'anim', 'flo']) write('pack/' + k + '.pack', '0=old\n')
  write('maps/m1_1.jm2', '==== MAP ====\n==== LOC ====\n')
  write('maps/labels.txt', '')
  write('pack/npc.pack', '0=seth\n1=jo\n')
  write('pack/obj.pack', '0=egg\n1=coins\n2=pot_flour\n3=dummy\n4=cert_egg\n')
  write('pack/varp.pack', '3=existing\r\n7=last')
  write('pack/interface.pack', '0=questlist\n1=questlist:com_0\n2=questlist:cook\n3=other\n')
  write('pack/interface.order', '0\n1\n2\n3\n')
  write(
    list,
    'type=overlay\r\n[com_0]\r\ntype=layer\r\nwidth=168\r\nscroll=100\r\n[cook]\r\ntype=text\r\nlayer=com_0\r\ny=10\r\nheight=14\r\n',
  )
  write(
    progress,
    '[proc,update_questlist]\r\n~update_questpoints;\r\nif_settab(questlist, ^tab_quest_journal);\r\n[proc,next]\r\nreturn;\r\n',
  )
  write('scripts/general/configs/people.npc', '[seth]\nop1=Talk-to\ncategory=town\n[jo]\nop1=Talk-to')
  write(
    'scripts/things.obj',
    '[egg]\n[coins]\nstackable=yes\n[pot_flour]\n[dummy]\ndummyitem=inv_only\n[cert_egg]\n',
  )
  write('scripts/player.inv', '[inv]\nsize=28\n')
  write('scripts/face.mesanim', '[neutral]\nlen1=a\nlen2=b\nlen3=c\nlen4=d')
  write(
    'scripts/lib.rs2',
    '// [opnpc1,seth]\n[proc,p_choice2]\n[proc,chatnpc]\n[proc,send_quest_progress]\n[proc,quest_journal]\n[proc,send_quest_progress_colour]\n',
  )
  ws = new Workspace(root, 289)
  ws.project()
})
afterEach(() => {
  vi.restoreAllMocks()
  ws.index.close()
  fs.rmSync(root, { recursive: true, force: true })
})

it('guards the delivery and only grants a reward before the next pause', () => {
  const text = questScript({ ...q, dialogue: { ...replies, offer: 'Say "hello" \\ friend.' } }, {})
  expect(text).toContain('Say \\"hello\\" \\\\ friend.')
  expect(text).toContain('if (%quest_bake ! 1)')
  expect(text).toContain('inv_total(inv, pot_flour) < 1')
  expect(text.indexOf('inv_itemspace(inv, coins, 100, inv_size(inv))')).toBeGreaterThan(0)
  expect(text.indexOf('inv_itemspace')).toBeLessThan(text.indexOf('inv_del'))
  expect(text).toContain(
    'inv_del(inv, egg, 2);\ninv_del(inv, pot_flour, 1);\ninv_add(inv, coins, 100);\n%quest_bake = 2;',
  )
  expect(text.match(/inv_add/g)).toHaveLength(1)
  expect(handIn(q, 0, [2, 1], 1, 0, true)).toBe('offer')
  expect(handIn(q, 1, [2, 0], 1, 0, true)).toBe('missing')
  expect(handIn(q, 1, [2, 1], 0, 0, true)).toBe('full')
  expect(handIn(q, 1, [2, 1], 0, 1, true)).toBe('success')
  expect(handIn(q, 1, [2, 1], 1, stackLimit - 99, true)).toBe('full')
  expect(handIn(q, 1, [2, 1], 1, 0, false)).toBe('full')
  expect(handIn(q, 2, [2, 1], 1, 0, true)).toBe('complete')
})

it('rejects unsupported inputs, inventory overflow and malformed dialogue', () => {
  for (const change of [
    { npc: 'missing' },
    { symbol: 'bad\nname' },
    { folder: 'scripts/../maps' },
    { required: [] },
    { required: [...q.required, q.required[0]] },
    { reward: q.required[0] },
    { description: '<bad>' },
    { dialogue: { ...replies, full: 'bad\nline' } },
    ...['dummy', 'cert_egg', 'unknown'].map((symbol) => ({ reward: { symbol, count: 1 } })),
    ...[0, -1, 1.5, NaN, stackLimit + 1].map((count) => ({ reward: { symbol: 'coins', count } })),
    { required: [{ symbol: 'egg', count: 28 }] },
  ])
    expect(() => ws.previewQuest({ ...q, ...change })).toThrow()
  ws.revision = 225
  expect(() => ws.previewQuest(q)).toThrow(/289/)
})

it('reviews and registers twice, preserving IDs, order, newline style and the refresh boundary', () => {
  const first = ws.previewQuest(q)
  expect(first.patches).toHaveLength(7)
  expect(ws.find('quest_bake')).toEqual([])
  expect(() => ws.save(first.patches.find((p) => p.file === config)!)).toThrow()
  expect(fs.existsSync(full(config))).toBe(false)
  first.patches[0].after = 'tamper'
  expect(ws.createQuest(first.reviewId)).toEqual(first.file)
  expect(() => ws.createQuest(first.reviewId)).toThrow(/again/)
  expect(read('pack/varp.pack')).toBe('3=existing\r\n7=last\r\n8=quest_bake\r\n')
  expect(read(config)).toBe('[quest_bake]\nscope=perm\n')
  expect(ws.source(first.file)).toBe(questScript(q, {}))
  expect(ws.find('quest_bake').map((m) => m.file)).toContain(config)
  expect(read(progress)).toContain(
    '~send_quest_progress_colour(questlist:quest_bake, %quest_bake, 2);\r\nif_settab',
  )
  expect(read(list)).toContain('scroll=136\r\n')
  const second = ws.previewQuest({ ...q, title: 'Next Quest', npc: 'jo', symbol: 'next' })
  ws.createQuest(second.reviewId)
  expect(read(list).match(/CUSTOM QUESTS:/g)).toHaveLength(1)
  expect(read(list)).toContain('scroll=154\r\n')
  expect(read('pack/interface.order')).toBe('0\n1\n2\n4\n5\n6\n3\n')
  expect(read('pack/interface.pack')).toContain('5=questlist:quest_bake\n6=questlist:quest_next\n')
})

it('requires explicit dialogue-only mode on an incompatible layout', () => {
  write(list, '[unexpected]')
  expect(() => ws.previewQuest(q)).toThrow(/Dialogue only/)
  const review = ws.previewQuest({ ...q, journal: false, description: '' })
  expect(review.patches).toHaveLength(3)
  ws.createQuest(review.reviewId)
  expect(read(review.file)).toContain('|Please bring me:|2 x egg|1 x pot flour')
  expect(read(review.file)).not.toMatch(/questlist|quest_journal/)
  expect(read(list)).toBe('[unexpected]')
})

it.each(['[opnpc1,seth]', '[apnpc1,_town]', '[opnpc1,_]', '[if_button,questlist:quest_bake]'])(
  'rechecks new ownership for %s',
  (header) => {
    const r = ws.previewQuest(q)
    write('scripts/new.rs2', header)
    expect(() => ws.createQuest(r.reviewId)).toThrow(/owns|occupied/i)
    expect(read('pack/varp.pack')).not.toContain('bake')
  },
)

it('rejects changed packs, linked destinations and colliding variable namespaces', () => {
  const r = ws.previewQuest(q)
  write('pack/varp.pack', '7=changed\n')
  expect(() => ws.createQuest(r.reviewId)).toThrow(/changed/)
  write('scripts/new.varbit', '[quest_bake]')
  expect(() => ws.previewQuest(q)).toThrow(/already declared/)
  write('scripts/new.varbit', '')
  write('pack/varn.pack', '1=quest_bake')
  expect(() => ws.previewQuest(q)).toThrow(/registered/)
  write('pack/varn.pack', '')
  if (process.platform !== 'win32') {
    fs.symlinkSync('missing', full(config))
    expect(() => ws.previewQuest(q)).toThrow(/exists/)
  }
})

it.each(['script', 'index'])('restores the entire batch on a late %s conflict', (mode) => {
  const r = ws.previewQuest(q)
  const link = fs.linkSync
  if (mode === 'script')
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      if (to === full(r.file)) write(r.file, '// external')
      link(from, to)
    })
  else
    ws.index.exec(
      "CREATE TRIGGER conflict BEFORE INSERT ON sources BEGIN SELECT RAISE(ABORT, 'index conflict'); END",
    )
  expect(() => ws.createQuest(r.reviewId)).toThrow(/EEXIST|index conflict/)
  for (const patch of r.patches) {
    if (!patch.create) expect(read(patch.file)).toBe(patch.before)
    else if (mode === 'script' && patch.file === r.file) expect(read(r.file)).toBe('// external')
    else expect(fs.existsSync(full(patch.file))).toBe(false)
  }
  expect(ws.find('quest_bake')).toEqual([])
  expect(ws.files).not.toContain(config)
})

it('rejects comment-only journal anchors and inconsistent component registrations', () => {
  const script = read(progress)
  write(progress, '/*\n' + script + '*/')
  expect(() => ws.previewQuest(q)).toThrow(/refresh/)
  write(progress, script)
  write('pack/interface.order', '0\n1\n1\n3\n')
  expect(() => ws.previewQuest(q)).toThrow(/order/)
  write('pack/varp.pack', '32766=last\n')
  expect(() => ws.previewQuest(q)).toThrow(/available IDs/)
})

it('checks the current NPC and item definitions again before creating anything', () => {
  const first = ws.previewQuest(q)
  write('scripts/general/configs/people.npc', '[seth]\nop1=Attack')
  expect(() => ws.createQuest(first.reviewId)).toThrow(/Talk-to/)
  write('scripts/general/configs/people.npc', '[seth]\nop1=Talk-to')
  const second = ws.previewQuest(q)
  write('scripts/things.obj', '[egg]\n[pot_flour]\n[coins]\nstackable=no')
  expect(() => ws.createQuest(second.reviewId)).toThrow(/fit together/)
  expect(fs.existsSync(full(config))).toBe(false)
})
