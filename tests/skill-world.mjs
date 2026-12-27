// Use normal scenery clicks, the weak queue and actual save packets in a compiled 289 world.
import assert from 'node:assert/strict'
import { writeSync } from 'node:fs'
import '../dist/play.mjs'
const { default: World } = await import('../dist/runtime/engine/World.js')
const { PlayerLoading } = await import('../dist/runtime/engine/entity/PlayerLoading.js')
const { default: Packet } = await import('../dist/runtime/io/Packet.js')
const { default: LocType } = await import('../dist/runtime/cache/config/LocType.js')
const { default: VarPlayerType } = await import('../dist/runtime/cache/config/VarPlayerType.js')
const { default: IfSetText } = await import('../dist/runtime/network/game/server/model/IfSetText.js')
const { default: OpLocHandler } = await import('../dist/runtime/network/game/client/handler/OpLocHandler.js')
const { default: MoveClickHandler } =
  await import('../dist/runtime/network/game/client/handler/MoveClickHandler.js')
const { default: ResumePauseButtonHandler } =
  await import('../dist/runtime/network/game/client/handler/ResumePauseButtonHandler.js')

World.currentTick += 50
const loc = LocType.getId('skill_surveying')
const xp = VarPlayerType.getId('skill_surveying_xp')
const combat = VarPlayerType.getId('lastcombat')
assert.ok(loc >= 0 && xp >= 0 && combat >= 0)
assert.deepEqual(LocType.get(loc).op.slice(0, 3), ['Survey', 'Triangulate', 'Progress'])
assert.equal(VarPlayerType.get(xp).scope, VarPlayerType.SCOPE_PERM)
assert.equal(VarPlayerType.get(xp).transmit, false)
const stats = (player) => [player.stats.slice(), player.baseLevels.slice(), player.levels.slice()]
const x = 3221,
  z = 3218
function load(user, packet = new Uint8Array()) {
  const p = PlayerLoading.load(user, new Packet(packet), null)
  p.originX = p.x = x
  p.originZ = p.z = z + 1
  p.level = 0
  const lines = [],
    messages = []
  p.messageGame = (s) => messages.push(s)
  p.write = (m) => {
    if (m instanceof IfSetText) lines.push(m.text)
  }
  function click(op) {
    assert.ok(new OpLocHandler().handle({ x, z, loc, op }, p))
    p.processInteraction()
  }
  return {
    p,
    messages,
    click,
    xp: () => p.getVar(xp),
    progress() {
      lines.length = 0
      click(3)
      assert.ok(new ResumePauseButtonHandler().handle({}, p))
      return lines
    },
    login: () => load(user, p.save()),
  }
}
let a = load('explorer'),
  b = load('guide')
const initial = stats(a.p)
assert.equal(initial[0].length, 21)
function ticks(count) {
  for (let i = 0; i < count; i++) {
    World.currentTick++
    for (const { p } of [a, b]) {
      p.resetEntity(false)
      p.processQueues()
    }
  }
}
assert.deepEqual(a.progress(), [
  'Surveying - Level 1',
  '0 / 50 XP',
  '10 XP to the next level at 10 XP.',
  'Triangulate unlocks at level 3.',
])
a.click(2)
assert.match(a.messages.at(-1), /need level 3/)
ticks(3)
assert.equal(a.xp(), 0)
a.click(1)
ticks(2)
assert.equal(a.xp(), 0)
assert.ok(new MoveClickHandler().handle({ path: [{ x, z: z + 2 }], ctrlHeld: 0 }, a.p))
ticks(2)
assert.equal(a.xp(), 0)
a.p.stopAction()
a.click(1)
a.p.x++
ticks(3)
assert.equal(a.xp(), 0)
a.p.x--
a.click(1)
a.p.setVar(combat, World.currentTick)
ticks(9)
assert.equal(a.xp(), 0)
a.click(1)
b.click(1)
ticks(1)
b = b.login()
ticks(1)
assert.equal(a.xp(), 0)
ticks(1)
assert.equal(a.xp(), 10)
assert.equal(b.xp(), 0)
assert.match(a.progress()[0], /Level 2/)
a.click(1)
ticks(2)
a.click(1)
ticks(2)
assert.equal(a.xp(), 10)
ticks(1)
assert.equal(a.xp(), 20)
assert.match(a.messages.at(-1), /unlock Triangulate/)
assert.equal(b.xp(), 0)
a = a.login()
assert.deepEqual(a.progress(), [
  'Surveying - Level 3',
  '20 / 50 XP',
  '15 XP to the next level at 35 XP.',
  'Triangulate unlocked.',
])
// Opening Progress cancels the pending advanced action.
a.click(2)
ticks(2)
assert.equal(a.progress()[1], '20 / 50 XP')
ticks(1)
assert.equal(a.xp(), 20)
a.click(1)
ticks(3)
assert.equal(a.xp(), 30)
// Only 20 of the configured 30 XP fit. Cross both remaining thresholds.
a.click(2)
ticks(2)
assert.equal(a.xp(), 30)
ticks(1)
assert.deepEqual(a.messages.slice(-4), [
  'Landmark: X 3221, Z 3218, plane 0.',
  'You gain 20 Surveying XP.',
  'Surveying level 3 to 5.',
  'You have reached the maximum Surveying level.',
])
a.click(1)
assert.match(a.messages.at(-1), /maximum/)
a.click(2)
ticks(3)
assert.equal(a.xp(), 50)
assert.match(a.messages.at(-1), /Landmark/)
a = a.login()
assert.equal(a.xp(), 50)
assert.equal(a.progress()[2], 'Maximum level reached.')
b.click(1)
ticks(3)
assert.equal(b.xp(), 10)
b.click(1)
World.removeLoc(World.getLoc(x, z, 0, loc), 10)
ticks(3)
assert.equal(b.xp(), 10)
assert.equal(a.xp(), 50)
for (const { p } of [a, b]) assert.deepEqual(stats(p), initial)
writeSync(1, 'Surveying passed training, interruption, progress and login.\n')
process.exit(0)
